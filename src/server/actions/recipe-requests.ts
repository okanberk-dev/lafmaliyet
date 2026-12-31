"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { BRANCH_ID_MAX, tillBranches } from "@/lib/branches";
import { evaluateExpression } from "@/lib/calc/expr";
import { formulNedeni } from "@/lib/calc/formul-nedeni";
import { PACKAGING_CATEGORY } from "@/lib/constants";
import { cleanName, countItemLogDetail, nameKey } from "@/lib/count-item";
import { bicim } from "@/lib/dil/bicim";
import { ikiDilde, dilli, zMetin } from "@/lib/dil/hata";
import { listName } from "@/lib/named-list";
import {
  diffRecipe,
  EMPTY_SNAPSHOT,
  genitive,
  inactiveIngredientsIssue,
  malzemelerDegisti,
  negativeQtyIssue,
  NEW_PRODUCT_NAME_MAX,
  NEW_PRODUCT_NAME_MIN,
  newProductIssue,
  pairedName,
  productSizeLabel,
  PROPOSED_PRICE_MAX,
  sameRecipe,
  summarizeDiff,
  type RecipeSnapshot,
} from "@/lib/recipe-change";
import { resolveNewProductBranches } from "@/lib/menu/branches";
import { onayMetin } from "@/lib/onaylar-metin";
import { adminActor } from "@/lib/roles";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { kafeIsiKapisi } from "@/server/branch-features";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { CountItemExists, countItemSchema, createCountItem } from "@/server/data/count-item";
import { loadSettings } from "@/server/data/dataset";
import { withPassiveRelist } from "@/server/data/ingredient-usage";
import { insertProduct } from "@/server/data/product-create";
import { recordRecipeVersion } from "@/server/data/recipe-versions";
import { approvedNewPairs, lockNewProducts } from "@/server/data/recipe-requests";
import { currentSnapshot } from "@/server/data/recipe-snapshot";
import { getDb, schema as s } from "@/server/db";
import { loadIngredientCategories } from "@/server/ingredient-lists";
import { lockMenu } from "@/server/site-menu/sync";

import { logActivity } from "./log";
import { attempt, UserError, zMoney, zOptText } from "./util";
import { ekranAcikOlmali } from "@/server/ekran-tipi";

/** İşlem geçmişinin tutarı: kayıt herkesindir, işlemi yapanın dilinde yazılmaz (docs/DIL.md) */
const { money: gecmisTutari } = bicim("tr");

const zId = z.number().int().positive();

const lineSchema = z.object({
  ingredientId: z.number().int().positive(zMetin(onayMetin, (m) => m.malzemeSecin)),
  qty: z.number().finite().min(0, zMetin(onayMetin, (m) => m.miktarNegatifOlamaz)),
  qtyExpr: z
    .string()
    .trim()
    .max(80, zMetin(onayMetin, (m) => m.formulCokUzun))
    .nullish()
    .transform((v) => (v ? v.replace(/^=/, "").trim() || null : null)),
  note: zOptText(300),
});

const proposalSchema = z.object({
  message: zOptText(500),
  changes: z
    .array(z.object({ productId: zId, note: zOptText(1000), items: z.array(lineSchema).max(40, zMetin(onayMetin, (m) => m.enFazla40Malzeme)) }))
    .min(1, zMetin(onayMetin, (m) => m.degisiklikYok))
    .max(10, zMetin(onayMetin, (m) => m.birSeferdeEnCok)),
});

/** "Latte · M" */
const productLabel = (p: { name: string; size: string }) => `${p.name} · ${p.size}`;

/**
 * Personel (yönetici de olabilir) reçete defterinden değişiklik önerir; reçete değişmez, yöneticinin onayına düşer.
 * Formüllü miktar sunucuda yeniden hesaplanır (tarayıcının gönderdiği sayıya güvenilmez). Aynı kişinin aynı ürün için
 * bekleyen önerisi varsa o güncellenir. Bugünkü reçeteyle aynı olan boy atlanır.
 */
export async function proposeRecipeChanges(input: z.input<typeof proposalSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "isletme"));
    await kafeIsiKapisi();
    await ekranAcikOlmali("/panel/receteler");
    const data = proposalSchema.parse(input);
    const ids = [...new Set(data.changes.map((c) => c.productId))];
    if (ids.length !== data.changes.length) throw new UserError(dilli(onayMetin, (m) => m.ayniBoyIkiKez));
    const settings = await loadSettings();
    const db = getDb();
    const result = await db.transaction(async (tx) => {
      const products = new Map(
        (await tx.select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active }).from(s.products).where(inArray(s.products.id, ids))).map(
          (p) => [p.id, p],
        ),
      );
      const ingredientIds = [...new Set(data.changes.flatMap((c) => c.items.map((i) => i.ingredientId)))];
      const ingredients = new Map(
        ingredientIds.length
          ? (
              await tx
                .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, active: s.ingredients.active })
                .from(s.ingredients)
                .where(inArray(s.ingredients.id, ingredientIds))
            ).map((i) => [i.id, i])
          : [],
      );
      let submitted = 0;
      let unchanged = 0;
      const summaries: string[] = [];
      for (const change of data.changes) {
        const product = products.get(change.productId);
        if (!product || !product.active) throw new UserError(dilli(onayMetin, (m) => m.urunBulunamadiSayfayiYenileyin));
        const before = await currentSnapshot(product.id, tx);
        if (!before) throw new UserError(dilli(onayMetin, (m) => m.urunBulunamadiSayfayiYenileyin));
        const inRecipe = new Set(before.items.map((i) => i.ingredientId));
        const after: RecipeSnapshot = {
          note: change.note,
          items: change.items.map((line, idx) => {
            const ing = ingredients.get(line.ingredientId);
            // Pasif malzeme yeni satıra seçilemez; reçetede zaten duruyorsa kalabilir
            if (!ing || (!ing.active && !inRecipe.has(ing.id))) throw new UserError(dilli(onayMetin, (m) => m.satirdakiMalzemeListedeYok(productLabel(product), idx + 1)));
            let qty = line.qty;
            if (line.qtyExpr) {
              try {
                qty = evaluateExpression(line.qtyExpr, settings);
              } catch (e) {
                throw new UserError(ikiDilde((dil) => onayMetin(dil).formulHatasi(productLabel(product), ing.name, line.qtyExpr ?? "", formulNedeni(e, dil))));
              }
              if (qty < 0) throw new UserError(dilli(onayMetin, (m) => m.miktarNegatifOlamaz2(productLabel(product), ing.name)));
            }
            return { ingredientId: ing.id, name: ing.name, unit: ing.unit, qty, qtyExpr: line.qtyExpr, note: line.note };
          }),
        };
        const diff = diffRecipe(before, after);
        if (diff.empty) {
          unchanged++;
          continue;
        }
        const [pending] = await tx
          .select({ id: s.recipeChangeRequests.id })
          .from(s.recipeChangeRequests)
          .where(and(eq(s.recipeChangeRequests.productId, product.id), eq(s.recipeChangeRequests.requestedBy, me.id), eq(s.recipeChangeRequests.status, "pending")))
          .limit(1);
        // Güncellenen öneri yeni bir sürüm: yönetici eskisini görüp onaylayamaz (reviewRecipeChange seenVersion ister).
        // Koşullu: öneri bu arada karara bağlandıysa güncellenmez, yenisi açılır
        const [updated] = pending
          ? await tx
              .update(s.recipeChangeRequests)
              .set({ before, after, message: data.message, requestedByName: me.name, version: sql`${s.recipeChangeRequests.version} + 1`, updatedAt: new Date() })
              .where(and(eq(s.recipeChangeRequests.id, pending.id), eq(s.recipeChangeRequests.status, "pending")))
              .returning({ id: s.recipeChangeRequests.id })
          : [];
        if (!updated) {
          await tx.insert(s.recipeChangeRequests).values({ productId: product.id, requestedBy: me.id, requestedByName: me.name, before, after, message: data.message });
        }
        submitted++;
        summaries.push(`${productLabel(product)}: ${summarizeDiff(diff, 160)}`);
      }
      return { submitted, unchanged, summaries };
    });
    if (result.submitted) {
      await logActivity(me, "Reçete değişikliği önerildi", result.summaries.join(" · "));
      refresh();
    }
    return { submitted: result.submitted, unchanged: result.unchanged };
  });
}

/** Personel kendi bekleyen önerisini geri çeker */
export async function withdrawRecipeChange(id: number) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "isletme"));
    await ekranAcikOlmali("/panel/receteler");
    const rid = zId.parse(id);
    const [row] = await getDb()
      .update(s.recipeChangeRequests)
      .set({ status: "withdrawn", updatedAt: new Date() })
      .where(and(eq(s.recipeChangeRequests.id, rid), eq(s.recipeChangeRequests.requestedBy, me.id), eq(s.recipeChangeRequests.status, "pending")))
      .returning({ productId: s.recipeChangeRequests.productId });
    if (!row) throw new UserError(dilli(onayMetin, (m) => m.oneriBulunamadiYaDa));
    await logActivity(me, "Reçete önerisi geri çekildi", `#${rid}`);
    refresh();
    return null;
  });
}

const reviewSchema = z.object({
  id: zId,
  /** Yöneticinin ekranda gördüğü öneri sürümü: öneri arada güncellendiyse karar verilmez */
  seenVersion: z.number().int().positive(),
  decision: z.enum(["approve", "reject"]),
  note: zOptText(500),
  /** Reçete öneriden sonra değiştiyse yönetici yine de uygulamayı seçti */
  force: z.boolean().optional(),
});

export type ReviewResult = { conflict: false; /** Siteye bağlı ürünün malzemeleri değişti: sitedeki alerjen bilgisine bakılmalı */ alerjenBak?: boolean } | { conflict: true; current: RecipeSnapshot };

/**
 * Yönetici onaylar ya da reddeder; yalnız ekranda gördüğü sürümü (seenVersion: personel öneriyi arada güncellediyse
 * karar verilmez). Onayda reçete önerilen hâline getirilir (satırlar ve hazırlama notu); fiyat, ad, fire ve diğer
 * alanlara dokunulmaz. Reçete öneri anından sonra değiştiyse (`before` ≠ bugünkü) önce bugünkü hâl
 * döner (`conflict`), yönetici farkı görüp `force` ile uygular. Formüller bugünkü ayarlarla yeniden hesaplanır.
 */
export async function reviewRecipeChange(input: z.input<typeof reviewSchema>) {
  return attempt(async (): Promise<ReviewResult> => {
    const me = await requireAdmin("isletme");
    const data = reviewSchema.parse(input);
    const db = getDb();
    const settings = data.decision === "approve" ? await loadSettings() : null;
    const outcome = await db.transaction(async (tx) => {
      // Aynı öneriyi iki yönetici aynı anda karara bağlamasın; personel aynı anda güncelleyemesin
      const [req] = await tx.select().from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, data.id)).for("update");
      if (!req) throw new UserError(dilli(onayMetin, (m) => m.oneriBulunamadiUrunSilinmis));
      if (req.status !== "pending") throw new UserError(dilli(onayMetin, (m) => m.buOneriZatenKarara));
      if (req.version !== data.seenVersion) throw new UserError(dilli(onayMetin, (m) => m.oneriSizBakarkenDegisti));
      const decided = { reviewNote: data.note, reviewedBy: me.id, reviewedByName: me.name, reviewedAt: new Date(), updatedAt: new Date() };
      if (req.kind === "new") {
        // Yeni ürün önerisi satış fiyatıyla onaylanır (approveNewProduct); burada yalnızca reddedilir, ürün açılmaz
        if (data.decision !== "reject" || !req.proposed) throw new UserError(dilli(onayMetin, (m) => m.yeniUrunOnerisiniSatis));
        await tx.update(s.recipeChangeRequests).set({ ...decided, status: "rejected" }).where(eq(s.recipeChangeRequests.id, req.id));
        return { kind: "rejected-new" as const, proposed: req.proposed, req };
      }
      if (req.productId === null) throw new UserError(dilli(onayMetin, (m) => m.urunBulunamadi));
      const [product] = await tx.select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId }).from(s.products).where(eq(s.products.id, req.productId)).limit(1);
      if (!product) throw new UserError(dilli(onayMetin, (m) => m.urunBulunamadi));
      if (data.decision === "reject") {
        await tx.update(s.recipeChangeRequests).set({ ...decided, status: "rejected" }).where(eq(s.recipeChangeRequests.id, req.id));
        return { kind: "rejected" as const, product, req, summary: summarizeDiff(diffRecipe(req.before, req.after)) };
      }
      const current = await currentSnapshot(product.id, tx);
      if (!current) throw new UserError(dilli(onayMetin, (m) => m.urunBulunamadi));
      if (!data.force && !sameRecipe(current, req.before)) return { kind: "conflict" as const, current };
      const ids = [...new Set(req.after.items.map((i) => i.ingredientId))];
      const found = ids.length ? await tx.select({ id: s.ingredients.id }).from(s.ingredients).where(inArray(s.ingredients.id, ids)) : [];
      const missing = req.after.items.filter((i) => !found.some((f) => f.id === i.ingredientId));
      if (missing.length) throw new UserError(dilli(onayMetin, (m) => m.artikHammaddelerdeYokOneriyi(missing.map((m) => m.name).join(", "))));
      const items = req.after.items.map((line) => {
        let qty = line.qty;
        if (line.qtyExpr && settings) {
          try {
            qty = evaluateExpression(line.qtyExpr, settings);
          } catch (e) {
            throw new UserError(ikiDilde((dil) => onayMetin(dil).formulHatasi2(line.name, line.qtyExpr ?? "", formulNedeni(e, dil))));
          }
        }
        // Formül bugünkü ayarlarla eksiye düşebilir (ayar öneriden sonra değişti; denetim E-55)
        const negative = negativeQtyIssue(line, qty, "tr");
        if (negative) throw new UserError(ikiDilde((dil) => negativeQtyIssue(line, qty, dil) ?? negative));
        return { ...line, qty };
      });
      // Onaylanan reçeteye pasif malzeme yazıldıysa (ürün aktifse) o malzeme sayım listesine bu aydan girer
      await withPassiveRelist(tx, [product.id], ids, async () => {
        await tx.delete(s.recipeItems).where(eq(s.recipeItems.productId, product.id));
        if (items.length) {
          await tx.insert(s.recipeItems).values(
            items.map((line, i) => ({ productId: product.id, ingredientId: line.ingredientId, qty: line.qty, qtyExpr: line.qtyExpr, note: line.note, sortOrder: i + 1 })),
          );
        }
      });
      await tx.update(s.products).set({ note: req.after.note, updatedAt: new Date() }).where(eq(s.products.id, product.id));
      // Reçete geçmişi: onaylayan yönetici, öneren personel (docs/DONEM-KAPANISI.md › Reçete geçmişi)
      await recordRecipeVersion(tx, { productId: product.id, before: current, source: "approval", by: me, requestedByName: req.requestedByName });
      await tx.update(s.recipeChangeRequests).set({ ...decided, status: "approved" }).where(eq(s.recipeChangeRequests.id, req.id));
      return { kind: "approved" as const, product, req, alerjenBak: !!product.siteMenuId && malzemelerDegisti(current, items), summary: summarizeDiff(diffRecipe(current, { note: req.after.note, items })) };
    });
    if (outcome.kind === "conflict") return { conflict: true, current: outcome.current };
    const who = outcome.req.requestedByName;
    const note = data.note ? ` · not: ${data.note}` : "";
    if (outcome.kind === "rejected-new") await logActivity(me, "Yeni ürün önerisi reddedildi", `${productLabel(outcome.proposed)} (${who} önerdi)${note}`);
    else
      await logActivity(
        me,
        outcome.kind === "approved" ? "Reçete değişikliği onaylandı" : "Reçete değişikliği reddedildi",
        `${productLabel(outcome.product)} (${who} önerdi): ${outcome.summary}${note}`,
      );
    refresh();
    return { conflict: false, ...(outcome.kind === "approved" && outcome.alerjenBak ? { alerjenBak: true } : {}) };
  });
}

// ---------------------------------------------------------------- Yeni ürün önerisi

const zSize = z.enum(["M", "L", "Tek"], { message: zMetin(onayMetin, (m) => m.boySecin) }); // dil-sabit: boyun kodu

/**
 * Personelin önerdiği satış fiyatı (KDV dahil, boy başına, isteğe bağlı): kuruşa yuvarlanır, 0'dan büyük ve en çok
 * 10.000 ₺ (öneri penceresindeki readProposedPrice ile aynı sınırlar). Yazılmadıysa null.
 */
const zProposedPrice = zMoney
  .transform((v) => Math.round(v * 100) / 100)
  .pipe(z.number().positive(zMetin(onayMetin, (m) => m.satisFiyati0Dan)).max(PROPOSED_PRICE_MAX, zMetin(onayMetin, (m) => m.satisFiyatiCokBuyuk)))
  .nullish()
  .transform((v) => v ?? null);

const newProductSchema = z.object({
  name: z.string({ message: zMetin(onayMetin, (m) => m.urunAdiniYazin) }).transform(cleanName),
  categoryId: z.number().int().positive(zMetin(onayMetin, (m) => m.kategoriSecin)),
  message: zOptText(500),
  sizes: z
    .array(z.object({ size: zSize, items: z.array(lineSchema).max(40, zMetin(onayMetin, (m) => m.enFazla40Malzeme)), price: zProposedPrice }))
    .min(1, zMetin(onayMetin, (m) => m.enAzBirBoy))
    .max(3, zMetin(onayMetin, (m) => m.enCokUcBoy)),
});

/**
 * Personel (yönetici de olabilir) menüde olmayan bir ürünü reçetesiyle önerir; boy başına bir öneri satırı açılır
 * (kind 'new', ürün yok). Ürün ancak yönetici Onaylar'da satış fiyatını yazıp onaylayınca açılır: fiyatı 0
 * bir ürün kârlılığı, uyarıları ve analizleri bozardı. Personelin yazdığı satış fiyatı (boy başına, isteğe bağlı)
 * öneride saklanır (`proposed.price`): onayda fiyat alanı onunla dolu gelir, yönetici değiştirebilir. Denetim sayfayla
 * aynı (newProductIssue): aynı ad + boyda ürün ya da bekleyen öneri varsa gönderilmez. Formüllü miktar sunucuda
 * yeniden hesaplanır.
 */
export async function proposeNewProduct(input: z.input<typeof newProductSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "isletme"));
    await kafeIsiKapisi();
    await ekranAcikOlmali("/panel/receteler");
    const data = newProductSchema.parse(input);
    if (new Set(data.sizes.map((x) => x.size)).size !== data.sizes.length) throw new UserError(dilli(onayMetin, (m) => m.ayniBoyIkiKez));
    const settings = await loadSettings();
    const db = getDb();
    await db.transaction(async (tx) => {
      await lockNewProducts(tx);
      const [category] = await tx.select({ id: s.categories.id }).from(s.categories).where(eq(s.categories.id, data.categoryId)).limit(1);
      if (!category) throw new UserError(dilli(onayMetin, (m) => m.kategoriBulunamadiSayfayiYenileyin));
      const [existing, pending] = await Promise.all([
        tx.select({ name: s.products.name, size: s.products.size }).from(s.products),
        tx
          .select({ proposed: s.recipeChangeRequests.proposed })
          .from(s.recipeChangeRequests)
          .where(and(eq(s.recipeChangeRequests.status, "pending"), eq(s.recipeChangeRequests.kind, "new"))),
      ]);
      const issue = newProductIssue(
        { name: data.name, categoryId: data.categoryId, sizes: data.sizes.map((x) => ({ size: x.size, lines: x.items.length })) },
        existing,
        pending.flatMap((p) => (p.proposed ? [p.proposed] : [])),
      );
      if (issue) throw new UserError(issue);
      const ingredientIds = [...new Set(data.sizes.flatMap((x) => x.items.map((i) => i.ingredientId)))];
      const ingredients = new Map(
        (
          await tx
            .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, active: s.ingredients.active })
            .from(s.ingredients)
            .where(inArray(s.ingredients.id, ingredientIds))
        ).map((i) => [i.id, i]),
      );
      for (const sz of data.sizes) {
        const label = productLabel({ name: data.name, size: sz.size });
        const after: RecipeSnapshot = {
          note: null,
          items: sz.items.map((line, idx) => {
            const ing = ingredients.get(line.ingredientId);
            // Yeni reçeteye pasif malzeme seçilemez
            if (!ing || !ing.active) throw new UserError(dilli(onayMetin, (m) => m.satirdakiMalzemeListedeYok(label, idx + 1)));
            let qty = line.qty;
            if (line.qtyExpr) {
              try {
                qty = evaluateExpression(line.qtyExpr, settings);
              } catch (e) {
                throw new UserError(ikiDilde((dil) => onayMetin(dil).formulHatasi(label, ing.name, line.qtyExpr ?? "", formulNedeni(e, dil))));
              }
              if (qty < 0) throw new UserError(dilli(onayMetin, (m) => m.miktarNegatifOlamaz2(label, ing.name)));
            }
            return { ingredientId: ing.id, name: ing.name, unit: ing.unit, qty, qtyExpr: line.qtyExpr, note: line.note };
          }),
        };
        await tx.insert(s.recipeChangeRequests).values({
          kind: "new",
          productId: null,
          proposed: { name: data.name, size: sz.size, categoryId: data.categoryId, price: sz.price },
          requestedBy: me.id,
          requestedByName: me.name,
          before: EMPTY_SNAPSHOT,
          after,
          message: data.message,
        });
      }
    });
    // "Çilekli Matcha · M (önerilen 185 ₺), L"
    const sizes = data.sizes.map((x) => (x.price !== null ? `${x.size} (önerilen ${gecmisTutari(x.price)})` : x.size)).join(", "); // dil-sabit: işlem geçmişi
    await logActivity(me, "Yeni ürün önerisi", `${data.name} · ${sizes}`);
    refresh();
    return { sizes: data.sizes.length };
  });
}

/**
 * Reçete önerisindeki "Yeni malzeme" (Yeni ürün öner ve Değişiklik öner): aranıp listede bulunamayan malzeme formdan
 * çıkmadan açılır. Stok sayımı › Listeye ekle ile aynı çekirdek (createCountItem): aynı alanlar ve kurallar, kalem
 * sayım listesine de girer, paket fiyatı isteğe bağlı ve Tahmini. Aynı adlı aktif malzeme varsa hata yerine o döner
 * (`existing`): pencere "Onu seç" der. Dönen malzemede fiyat yok (personel yazdığı fiyatı bir daha görmez).
 */
export async function addProposalIngredient(input: z.input<typeof countItemSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "isletme"));
    await kafeIsiKapisi();
    await ekranAcikOlmali("/panel/receteler");
    const data = countItemSchema.parse(input);
    // Pencereye kategorinin ekrandaki adı gider (malzeme listesi o adla gruplanır)
    const categories = await loadIngredientCategories(getDb());
    const ref = (i: { id: number; name: string; unit: string; category: string }) => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      category: listName(categories, i.category),
      active: true,
      packaging: i.category === PACKAGING_CATEGORY,
    });
    try {
      const created = await createCountItem(me, data, "recete");
      await logActivity(me, "Sayım listesine eklendi", countItemLogDetail({ ...created, countUnit: data.countUnit, source: "recete" }));
      refresh();
      return { ingredient: ref(created), existing: false as const };
    } catch (e) {
      // Aynı ad: aktif malzeme seçilebilir (pencere sorar); pasif olanın metni olduğu gibi gösterilir
      if (e instanceof CountItemExists && e.existing.active && e.existing.id > 0) return { ingredient: ref(e.existing), existing: true as const };
      throw e;
    }
  });
}

const approveNewSchema = z.object({
  id: zId,
  /** Yönetici onaylarken adı ve kategoriyi düzeltebilir; boy önerideki gibi kalır */
  name: z.string({ message: zMetin(onayMetin, (m) => m.urunAdiniYazin) }).transform(cleanName),
  categoryId: z.number().int().positive(zMetin(onayMetin, (m) => m.kategoriSecin)),
  price: zMoney.positive(zMetin(onayMetin, (m) => m.satisFiyatiniYazin)),
  note: zOptText(500),
  /**
   * Hangi şubede satılacak (P3-kalan-b; Yeni ürün ile aynı kural, src/lib/menu/branches.ts › resolveNewProductBranches):
   * seçilen açık fiziksel şubelerin menüsüne girer, en az biri. Alanı göndermeyen eski istemcide ürün bugünkü gibi
   * şubesiz açılır (kartından seçilir)
   */
  branches: z.array(z.string().max(BRANCH_ID_MAX)).max(20).nullish(),
});

/**
 * Yönetici yeni ürün önerisini satış fiyatıyla onaylar: tek işlemde öneri kilitlenir, durumu ve aynı ad + boy kuralı
 * yeniden denetlenir, ürün Ürünler › Yeni ürün ile aynı kuralla açılır (insertProduct: kategoriden zayi oranı, sıra en
 * sonda, aktif) ve reçetesi yazılır; öneri ürüne bağlanır. Formüller bugünkü ayarlarla yeniden hesaplanır. Ürün
 * laffogato.net menüsüne bağlanmaz (Ürünler › Site menüsü).
 *
 * Denetim E-55: önerinin öteki boyu daha önce eklendiyse ad onunkidir (pairedName; başka ad reddedilir, yazım farkı
 * onun adına döner); öneriden sonra pasife alınan malzeme ve bugünkü ayarlarla eksiye düşen formül reddedilir. Dönen
 * `name` yazılan addır.
 */
export async function approveNewProduct(input: z.input<typeof approveNewSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = approveNewSchema.parse(input);
    if (data.name.length < NEW_PRODUCT_NAME_MIN) throw new UserError(dilli(onayMetin, (m) => m.urunAdiEnAz(NEW_PRODUCT_NAME_MIN)));
    if (data.name.length > NEW_PRODUCT_NAME_MAX) throw new UserError(dilli(onayMetin, (m) => m.urunAdiCokUzun));
    const settings = await loadSettings();
    // Şube seçimi verildiyse satılabilen şubelerde ve en az biri olmalı; verilmediyse (eski istemci) şubesiz
    const selling = tillBranches(await listBranches());
    let branches: string[] | undefined;
    if (data.branches !== undefined && data.branches !== null) {
      const chosen = resolveNewProductBranches(data.branches, await currentBranchScope(), selling);
      if (!chosen.ok) throw new UserError(chosen.error);
      branches = chosen.branches;
    }
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      // Kilit sırası (src/server/menu/sale-items.ts): önce menü kilidi, sonra yeni ürün önerisinin kilidi. Yeni satır
      // aynı adın var olan kalemine girerse o kalemin şubelerinin menü işaretini de kilitler
      await lockMenu(tx);
      await lockNewProducts(tx);
      const [req] = await tx.select().from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, data.id)).for("update");
      if (!req) throw new UserError(dilli(onayMetin, (m) => m.oneriBulunamadi));
      if (req.kind !== "new" || !req.proposed) throw new UserError(dilli(onayMetin, (m) => m.buBirYeniUrun));
      if (req.status !== "pending") throw new UserError(dilli(onayMetin, (m) => m.buOneriZatenKarara));
      const size = req.proposed.size;
      const [category] = await tx.select({ id: s.categories.id }).from(s.categories).where(eq(s.categories.id, data.categoryId)).limit(1);
      if (!category) throw new UserError(dilli(onayMetin, (m) => m.kategoriBulunamadiSayfayiYenileyin));
      // Önerinin öteki boyu (aynı kişi, aynı önerilen ad) daha önce eklendiyse bu boy da onun adını alır: M/L çifti
      // tek ürün olarak eşleşsin (denetim E-55). Kilit altında okunur: iki boyun onayı aynı anda koşamaz
      const pair = (await approvedNewPairs(tx, [{ id: req.id, requestedBy: req.requestedBy, requestedByName: req.requestedByName, name: req.proposed.name, size }])).get(req.id) ?? null;
      const paired = pairedName(data.name, size, pair, "tr");
      if (paired.error !== null) throw new UserError(ikiDilde((dil) => pairedName(data.name, size, pair, dil).error ?? paired.error));
      const name = paired.name;
      const sameSize = await tx.select({ name: s.products.name }).from(s.products).where(eq(s.products.size, size));
      if (sameSize.some((p) => nameKey(p.name) === nameKey(name))) throw new UserError(ikiDilde((dil) => onayMetin(dil).zatenVarAdiDegistirin(productSizeLabel(name, size, dil))));
      const ids = [...new Set(req.after.items.map((i) => i.ingredientId))];
      const found = ids.length ? await tx.select({ id: s.ingredients.id, active: s.ingredients.active }).from(s.ingredients).where(inArray(s.ingredients.id, ids)) : [];
      const missing = req.after.items.filter((i) => !found.some((f) => f.id === i.ingredientId));
      if (missing.length) throw new UserError(dilli(onayMetin, (m) => m.artikHammaddelerdeYokOneriyiReddedin(missing.map((m) => m.name).join(", "))));
      // Öneriden sonra pasife alınan malzeme yeni reçeteye yazılmaz (öneri penceresi de seçtirmez)
      const pasifler = req.after.items.filter((i) => found.some((f) => f.id === i.ingredientId && !f.active)).map((i) => i.name);
      if (pasifler.length) throw new UserError(ikiDilde((dil) => inactiveIngredientsIssue(pasifler, dil) ?? ""));
      const items = req.after.items.map((line) => {
        let qty = line.qty;
        if (line.qtyExpr) {
          try {
            qty = evaluateExpression(line.qtyExpr, settings);
          } catch (e) {
            throw new UserError(ikiDilde((dil) => onayMetin(dil).formulHatasi2(line.name, line.qtyExpr ?? "", formulNedeni(e, dil))));
          }
        }
        // Formül bugünkü ayarlarla eksiye düşebilir (ayar öneriden sonra değişti)
        const negative = negativeQtyIssue(line, qty, "tr");
        if (negative) throw new UserError(ikiDilde((dil) => negativeQtyIssue(line, qty, dil) ?? negative));
        return { ingredientId: line.ingredientId, qty, qtyExpr: line.qtyExpr, note: line.note };
      });
      // Önerinin öteki boyu (ya da aynı adın var olan boyu) önce açıldıysa yeni boy onun kalemine girer ve kalemin
      // şubelerini devralır (inheritIfJoined): seçim yalnız yeni kalemde uygulanır, var olan kalem sessizce başka şubeye
      // eklenmez (siteye bağlı kalemin şubeleri sitenin kuralıyla)
      const created = await insertProduct(tx, { name, size, categoryId: data.categoryId, price: data.price }, { items, note: req.after.note, changedBy: me.name, changedById: me.id, requestedByName: req.requestedByName, branches, inheritIfJoined: true });
      const now = new Date();
      await tx
        .update(s.recipeChangeRequests)
        .set({ productId: created.id, status: "approved", reviewNote: data.note, reviewedBy: me.id, reviewedByName: me.name, reviewedAt: now, updatedAt: now })
        .where(eq(s.recipeChangeRequests.id, req.id));
      return { productId: created.id, name, size, who: req.requestedByName, proposedPrice: req.proposed.price ?? null, branches: created.branches };
    });
    // Personelin önerdiği fiyat değiştirildiyse o da yazılır: "Çilekli Matcha M · 190 ₺ (önerilen 185 ₺) · Ayşe'nin önerisi"
    const proposed = outcome.proposedPrice !== null && Math.abs(outcome.proposedPrice - data.price) >= 0.005 ? ` (önerilen ${gecmisTutari(outcome.proposedPrice)})` : ""; // dil-sabit: işlem geçmişi
    const names = outcome.branches.map((id) => selling.find((b) => b.id === id)?.name ?? id);
    await logActivity(
      me,
      "Yeni ürün (öneriden)",
      `${outcome.name} ${outcome.size} · ${gecmisTutari(data.price)}${proposed} · ${genitive(outcome.who, "tr")} önerisi${names.length ? ` · satıldığı şube: ${names.join(", ")}` : ""}`,
      // Tek şubeyse kaydın şubesi o; birden çoksa işletme geneli (Yeni ürün ile aynı)
      outcome.branches.length === 1 ? { branchId: outcome.branches[0] } : outcome.branches.length > 1 ? { branchId: null } : {},
    );
    refresh();
    return { productId: outcome.productId, name: outcome.name, branches: names };
  });
}
