"use server";

import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { validateExpression } from "@/lib/calc/expr";
import type { Dil } from "@/lib/dil";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { tl } from "@/lib/format";
import { kararHata } from "@/lib/karar-hata-metin";
import { productDeleteBlocker } from "@/lib/product-delete";
import { EMPTY_SNAPSHOT, malzemelerDegisti, pendingProposalIssue } from "@/lib/recipe-change";
import type { PriceAck } from "@/lib/calc/price-impact";
import { LINK_CHANGED_TEXT, priceMovedText, priceRefusedText, seenPriceDecision } from "@/lib/prices/seen";
import { isStaleFailure } from "@/lib/site-menu/push";
import { panelIsActive } from "@/lib/site-menu/slot";
import { keepSeen } from "@/lib/site-menu/sold-out";
import { kodlu } from "@/lib/uyari/cumle";
import { BRANCH_ID_MAX, tillBranches } from "@/lib/branches";
import { resolveNewProductBranches } from "@/lib/menu/branches";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { currentBranchScope } from "@/server/branch-scope";
import { loadModel, loadSettings } from "@/server/data/dataset";
import { withPassiveRelist } from "@/server/data/ingredient-usage";
import { PRICE_ACK_KEY } from "@/server/data/price-alerts";
import { insertProduct } from "@/server/data/product-create";
import { recordRecipeVersion } from "@/server/data/recipe-versions";
import { currentSnapshot } from "@/server/data/recipe-snapshot";
import { productHistoryCounts } from "@/server/data/product-history";
import { lockNewProducts, pendingNewProposalRows } from "@/server/data/recipe-requests";
import { loadTillScope } from "@/server/data/till-scope";
import { getDb, schema as s } from "@/server/db";
import { recordPriceChange } from "@/server/prices/record";
import { PriceChangedError, writePushedSale, writeSalePrice } from "@/server/prices/write";
import { applyPushed, pushSaleChange } from "@/server/site-menu/push";
import { keepLoneLPrices, retireEmptySaleItems, syncSaleItems, touchCategoryMenus, touchSaleItems } from "@/server/menu/sale-items";
import { lockMenu, SITE_ACTOR } from "@/server/site-menu/sync";

import { logActivity } from "./log";
import { attempt, beklenmeyenHata, UserError, zMoney, zOptText, zText } from "./util";

const zSize = z.enum(["M", "L", "Tek"], { message: "Boy seçin" });

/**
 * `ackAlert`: zam uyarısındaki "zammın payı" önerisi uygulandı. Öneri o anki fiyattan hesaplandığı için yeni
 * fiyattan yeniden artardı (85 → 90 → …); bu maliyet ve fiyatta uyarı kapanır. Fiyat geri alınır ya da düşürülürse,
 * maliyet daha da artarsa uyarı geri gelir (isAcknowledged).
 *
 * Ürün laffogato.net menüsüne bağlıysa fiyat önce siteye yazılır (docs/SITE-MENU.md); site kabul etmezse fiyat
 * değişmez ve hata döner. Dönen `price` yazılan fiyattır (sitenin kuruşu), `site` fiyatın sitede de değiştiği,
 * `posPending` kasada (ModPOS) değiştirilecek fiyat kaldığı (Fiyatlar › Kasaya işle; docs/FIYATLAR.md), `kasa` bugünün
 * kasası (geçiş gününden itibaren AsilPOS: siteye bağlı ürünün fiyatını siteden alır; src/lib/asilpos/kasa.ts).
 *
 * `source`: fiyat geçmişindeki kaynak. Hammadde zamları kartındaki "Fiyatı X yap" iki dayanakta da "suggestion"
 * gönderir: `ackAlert` yalnız "zammın payı"nda verilir, hedef orana çekilen fiyat da öneridir. Fiyat hücresi ve
 * önerinin Geri al'ı elle ("manual").
 *
 * `seenPrice`: hücrenin ya da önerinin gördüğü (yazılmadan önceki) fiyat. Bu arada başka yerde değiştiyse (sitenin
 * çekmesi, toplu Fiyatlar, başka sekme) hiçbir şey yazılmaz, hata güncel fiyatı söyler (denetim E-11). Eski sekmedeki
 * istemci göndermez: bugünkü gibi yazılır. Yazım toplu değişikliğin tek ürün yoluyla aynı (writeSalePrice): bağlı
 * üründe önce site, fiyat, fiyat geçmişi ve kasanın durumu tek işlemde, yerel yazım koşullu.
 */
export async function updateProductPrice(id: number, price: number, ackAlert = false, source: "manual" | "suggestion" = "manual", seenPrice?: number | null) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const p = zMoney.min(0, "Fiyat negatif olamaz").parse(price);
    const ack = z.boolean().parse(ackAlert);
    // Zammın payı her zaman öneridir
    const from = ack ? "suggestion" : z.enum(["manual", "suggestion"]).parse(source);
    const seen = zMoney.min(0).nullish().parse(seenPrice) ?? undefined;
    const [before] = await getDb().select().from(s.products).where(eq(s.products.id, z.number().int().positive().parse(id)));
    if (!before) throw new UserError(dilli(kararHata, (m) => m.urunBulunamadi));
    const written = await writeSalePrice(me, before, p, { source: from, consequence: "fiyat değişmedi", expectFrom: seen }).catch((e: unknown) => {
      // Fiyat bu arada değişti (panelde ya da sitede): liste yenilenir, hücre güncel fiyatı alır
      if (e instanceof PriceChangedError) {
        refresh();
        throw new UserError(ikiDilde((dil) => priceRefusedText(e.current, dil)));
      }
      if (isStaleFailure(e)) refresh();
      throw e;
    });
    const posPending = written.posPending;
    if (ack) {
      // Maliyet fiyata bağlı değil: güncellemeden sonra okunması fark etmez
      const cost = (await loadModel()).products.find((x) => x.product.id === id)?.cost;
      if (cost !== undefined) {
        await updatePriceAck((a) => {
          a[String(id)] = { cost, at: new Date().toISOString(), price: written.price };
        });
      }
    }
    await logActivity(
      me,
      "Satış fiyatı",
      `${before.name} ${before.size}: ${tl(before.price)} → ${tl(written.price)}${from === "suggestion" ? " (zam önerisi)" : ""}${written.site ? " (sitede de)" : ""}`,
    );
    refresh();
    // Bugünün kasası: bildirim "ModPOS'ta" ya da (geçiş gününden itibaren) "AsilPOS siteden alır" der (denetim E-39)
    const { kasa } = await loadTillScope();
    return { price: written.price, site: written.site, posPending, kasa };
  });
}

/** Zam uyarısı onaylarını satır kilidiyle günceller (aynı anda iki onay birbirini silmesin) */
async function updatePriceAck(change: (ack: PriceAck) => void) {
  await getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, PRICE_ACK_KEY)).for("update");
    const ack: PriceAck = { ...((row?.value as PriceAck | undefined) ?? {}) };
    change(ack);
    await tx
      .insert(s.integrationState)
      .values({ key: PRICE_ACK_KEY, value: ack })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value: ack, updatedAt: new Date() } });
  });
}

/**
 * Zam uyarısında "şimdilik böyle kalsın": ürünün bugünkü maliyeti saklanır, uyarı kalkar; maliyet bundan da
 * artarsa (yeni zam) yeniden uyarılır. `undo` saklananı siler (uyarı geri gelir).
 */
export async function acknowledgePriceAlert(productId: number, undo = false) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const id = z.number().int().positive().parse(productId);
    const model = await loadModel();
    const p = model.products.find((x) => x.product.id === id);
    if (!p) throw new UserError("Ürün bulunamadı");
    await updatePriceAck((ack) => {
      if (undo) delete ack[String(id)];
      else ack[String(id)] = { cost: p.cost, at: new Date().toISOString() };
    });
    await logActivity(me, undo ? "Zam uyarısı geri açıldı" : "Zam uyarısı: fiyat korunuyor", `${p.product.name} ${p.product.size} · ${tl(p.price)}`);
    refresh();
    return null;
  });
}

const productSchema = z.object({
  name: zText("Ürün adı", 120),
  size: zSize,
  categoryId: z.number().int().positive("Kategori seçin"),
  price: zMoney.min(0),
});

export async function createProduct(input: z.input<typeof productSchema> & { copyFromId?: number | null; branches?: string[] | null }) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = productSchema.parse(input);
    const copyFromId = z.number().int().positive().nullish().parse(input.copyFromId) ?? null;
    // Denetim bütün şubelerin önerisine bakar (menü ortak); öbür şubenin önerisi önerenin adı olmadan (şube ayrımı)
    const scope = await currentBranchScope();
    // Hangi şubede satılacak (Ş-E4; docs/planlar/kasa-menu-panelden.md §2.5): seçilen şubelerin menüsüne girer, o
    // şubelerin kasaya giden menü işareti aynı işlemde oynar. "Tümü"de seçim zorunlu; eski istemci (alan yok) seçili
    // şubeyle açar, "Tümü"de şubesiz (src/lib/menu/branches.ts › resolveNewProductBranches)
    const selling = tillBranches(await listBranches());
    const chosen = resolveNewProductBranches(z.array(z.string().max(BRANCH_ID_MAX)).max(20).nullish().parse(input.branches), scope, selling);
    if (!chosen.ok) throw new UserError(chosen.error);
    // Aynı ad + boy denetimi, kopyalama, kategoriden zayi oranı, sıra ve fiyat geçmişinin ilk satırı: personelin yeni
    // ürün önerisinin onayıyla ortak yardımcıda (src/server/data/product-create.ts). Aynı ad + boyda bekleyen öneri
    // varsa ürün açılmaz: öneri onayda "zaten var"a takılır, reçetesi ürüne ulaşmazdı (denetim B14)
    const result = await getDb().transaction(async (tx) => {
      // Kilit sırası (src/server/menu/sale-items.ts): önce menü kilidi, sonra yeni ürün önerisinin kilidi; yeni satır
      // şubenin menüsüne girer ya da var olan kaleme katılır (kalemi ve şubelerin sayacını kilitler)
      await lockMenu(tx);
      await lockNewProducts(tx);
      const bekleyen = await pendingNewProposalRows(tx, scope, "adsiz");
      const pending = (dil: Dil) => pendingProposalIssue(data.name, [data.size], bekleyen, kararHata(dil).onceOnaylar, dil);
      if (pending("tr")) throw new UserError(ikiDilde((dil) => pending(dil) ?? ""));
      // Alanı göndermeyen istemcide (Ürünü kopyala, eski sürüm) var olan kaleme giren boy kalemin üyeliğini devralır
      const legacy = input.branches === undefined || input.branches === null;
      return insertProduct(tx, data, { copyFromId, changedBy: me.name, changedById: me.id, branches: chosen.branches, inheritIfJoined: legacy });
    });
    const applied = result.branches;
    const names = applied.map((id) => selling.find((b) => b.id === id)?.name ?? id);
    await logActivity(
      me,
      "Yeni ürün",
      `${data.name} ${data.size}${copyFromId ? ` (${result.lines} malzemelik reçete kopyalandı)` : ""}${names.length ? ` · satıldığı şube: ${names.join(", ")}` : ""}`,
      // Tek şubeyse kaydın şubesi o; birden çoksa işletme geneli (şubeler ayrıntıda)
      applied.length === 1 ? { branchId: applied[0] } : applied.length > 1 ? { branchId: null } : {},
    );
    refresh();
    /** Kopyalamada neyin geldiği, kopyasızda kategoriden gelen zayi oranı: bildirimde söylenir (sessizce taşınmasın) */
    return result;
  });
}

const recipeSchema = z.object({
  productId: z.number().int().positive(),
  name: zText("Ürün adı", 120),
  size: zSize,
  categoryId: z.number().int().positive("Kategori seçin"),
  price: zMoney.min(0, "Fiyat negatif olamaz"),
  fireOverride: z.number().min(0).max(1).nullable(),
  note: zOptText(),
  active: z.boolean(),
  showOnMenu: z.boolean(),
  /**
   * Kart açılırken görülen menü anahtarları. Kullanıcı anahtara dokunmadıysa (gönderilen = görülen) veritabanındaki
   * güncel değer yazılır: açık kalmış kart, personelin bu arada Tükendi yaptığı ürünü sessizce yeniden açmaz (dalga 10
   * §2.1; src/lib/site-menu/sold-out.ts › keepSeen). Eski istemci göndermez.
   */
  seenActive: z.boolean().optional(),
  seenShowOnMenu: z.boolean().optional(),
  /**
   * Kart açılırken görülen satış fiyatı (denetim E-11; src/lib/prices/seen.ts): dokunulmadıysa veritabanındaki güncel
   * fiyat kalır, siteye eski fiyat gitmez; dokunulduysa ve fiyat bu arada başka yerde de değiştiyse kayıt yapılmaz.
   * Eski istemci göndermez.
   */
  seenPrice: zMoney.min(0).optional(),
  items: z
    .array(
      z.object({
        ingredientId: z.number().int().positive("Malzeme seçin"),
        qty: z.number().finite().min(0, "Miktar negatif olamaz"),
        qtyExpr: z
          .string()
          .trim()
          .max(80)
          .nullish()
          .transform((v) => (v ? v : null)),
        note: zOptText(300),
      }),
    )
    .max(40, "En fazla 40 malzeme"),
});

const AYNI_URUN_VAR = "Aynı isim ve boyda başka bir ürün var";

/** Kart yazılamadıysa kişiye söylenecek neden; beklenmeyen hatada null */
function kartNedeni(e: unknown): string | null {
  if (e instanceof UserError) return e.message;
  const kisit = (e as { constraint_name?: string })?.constraint_name ?? (e as { cause?: { constraint_name?: string } })?.cause?.constraint_name;
  return kisit === "products_name_size_uq" ? AYNI_URUN_VAR : null;
}

/** Kaydın panel denetimleri (aynı ad + boy, malzemeler var mı); siteye yazmadan önce de çalışır */
async function checkRecipe(db: Pick<ReturnType<typeof getDb>, "select">, data: z.output<typeof recipeSchema>) {
  const [dup] = await db
    .select({ id: s.products.id })
    .from(s.products)
    .where(and(eq(s.products.name, data.name), eq(s.products.size, data.size), ne(s.products.id, data.productId)));
  if (dup) throw new UserError(AYNI_URUN_VAR);
  const ids = [...new Set(data.items.map((i) => i.ingredientId))];
  if (ids.length) {
    const found = await db.select({ id: s.ingredients.id }).from(s.ingredients).where(inArray(s.ingredients.id, ids));
    if (found.length !== ids.length) throw new UserError("Seçilen malzemelerden biri bulunamadı");
  }
}

/**
 * Reçete kartının kaydı. Ürün laffogato.net menüsüne bağlıysa ve fiyat ya da sitedeki menü durumu (active ve
 * showOnMenu birlikte) değişiyorsa önce siteye yazılır; site kabul etmezse kart hiç kaydedilmez. Panelin kendi
 * denetimleri siteye gitmeden önce yapılır (site kabul ettikten sonra kayıt düşmesin). Dönen değerler yazılan satış
 * alanlarıdır: site "Tükendi" derse QR menüde göster de kapanır (docs/SITE-MENU.md).
 *
 * Açık kalmış kart (denetim E-11): satış alanlarından yalnız kullanıcının dokunduğu yazılır. Dokunulmayan fiyat ve
 * anahtar veritabanındaki güncel değerde kalır (bu arada sitede, eşitlemede ya da toplu Fiyatlar'da yazılanı geri
 * almaz, siteye eski değeri göndermez, fiyat geçmişine sahte kayıt düşürmez). Dokunulan fiyat bu arada başka yerde de
 * değiştiyse kayıt yapılmaz: kart güncel fiyatı görür, kullanıcı hangisinin kalacağını seçer.
 *
 * Site kabul ettikten sonra kart yazılamazsa (o anda başka bir ürün bu adı aldı) sitenin aldığı fiyat ve menü durumu panele
 * de yazılır, ileti neyin kaydedildiğini söyler: site ile panel ayrışmaz.
 */
export async function saveRecipe(input: z.input<typeof recipeSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = recipeSchema.parse(input);
    const settings = await loadSettings();
    for (const it of data.items) {
      if (it.qtyExpr) {
        const err = validateExpression(it.qtyExpr, settings);
        if (err) throw new UserError(`Formül hatası (${it.qtyExpr}): ${err}`);
      }
    }
    const db = getDb();
    const [before] = await db.select().from(s.products).where(eq(s.products.id, data.productId));
    if (!before) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
    await checkRecipe(db, data);
    const price = seenPriceDecision(data.price, data.seenPrice, before.price);
    if (price.kind === "conflict") {
      // Kart sayfası yeniden çizilir: fiyat alanının altında güncel fiyat ve iki seçenek (recipe-editor.tsx)
      refresh();
      throw new UserError(priceMovedText(price.current, price.seen));
    }
    // Kullanıcının dokunduğu satış alanları (görülen gönderilmediyse eski istemci: hepsi dokunulmuş sayılır)
    const touched = {
      price: price.kind === "write",
      active: data.seenActive === undefined || data.active !== data.seenActive,
      showOnMenu: data.seenShowOnMenu === undefined || data.showOnMenu !== data.seenShowOnMenu,
    };
    const desired = {
      price: price.price,
      active: keepSeen(data.active, data.seenActive, before.active),
      showOnMenu: keepSeen(data.showOnMenu, data.seenShowOnMenu, before.showOnMenu),
    };
    const push = await pushSaleChange(me, before, desired, "değişiklikler kaydedilmedi").catch((e: unknown) => {
      // Site "bu arada değişti" dedi ve panel sitenin güncel menüsünü okudu: kart güncel değerleri görsün
      if (isStaleFailure(e)) refresh();
      throw e;
    });
    const now = new Date();
    const sale = await db.transaction(async (tx) => {
      // Menü kilidi ürün satırına dokunmadan önce (siteye giden yol zaten applyPushed'de alır): kayıt satış kalemini ve
      // şubelerin menü işaretini de kilitleyebilir; çok ürünlü yazımlarla (toplu değişiklik, sitenin çekmesi) ters sırada
      // kilitlenmesin (src/server/menu/sale-items.ts › Kilit sırası)
      await lockMenu(tx);
      await checkRecipe(tx, data);
      // Reçete geçmişi (docs/DONEM-KAPANISI.md › Reçete geçmişi): yazımdan önceki reçete, yazımdan sonra farkıyla
      const recipeBefore = (await currentSnapshot(data.productId, tx)) ?? EMPTY_SNAPSHOT;
      const pushed = push.kind === "pushed" ? await applyPushed(tx, push, before, desired, now) : null;
      // Site kabul ettiyse sitenin döndürdüğü satış alanları; değilse yalnız dokunulanlar (dokunulmayan, okumadan sonra
      // eşitlemenin ya da başka bir sekmenin yazdığını ezmesin)
      const saleSet = pushed ?? {
        ...(touched.price ? { price: desired.price } : {}),
        ...(touched.active ? { active: desired.active } : {}),
        ...(touched.showOnMenu ? { showOnMenu: desired.showOnMenu } : {}),
      };
      /** Satış alanlarından biri siteye gitmeden yalnız panele yazılıyor */
      const localSale = !pushed && Object.keys(saleSet).length > 0;
      // Ürün yeniden aktif olur ya da reçetesine pasif malzeme yazılırsa o malzeme sayım listesine bu aydan girer
      const ingredientIds = data.items.map((it) => it.ingredientId);
      const written = await withPassiveRelist(tx, [data.productId], ingredientIds, async () => {
        const [row] = await tx
          .update(s.products)
          .set({
            name: data.name,
            size: data.size,
            categoryId: data.categoryId,
            fireOverride: data.fireOverride,
            note: data.note,
            ...saleSet,
            updatedAt: now,
          })
          // Yerel yazım koşullu: okumadan sonra fiyat değiştiyse yazılmaz. Satış alanı yalnız panele yazılacaksa ürün bu
          // arada siteye bağlanmamış (ya da bağlantısı değişmemiş) olmalı; yoksa site ile panel ayrışır (writeSalePrice)
          .where(
            and(
              eq(s.products.id, data.productId),
              !pushed && touched.price ? sql`abs(${s.products.price} - ${before.price}) < 0.005` : undefined,
              localSale ? (before.siteMenuId ? eq(s.products.siteMenuId, before.siteMenuId) : isNull(s.products.siteMenuId)) : undefined,
            ),
          )
          .returning({ price: s.products.price, active: s.products.active, showOnMenu: s.products.showOnMenu });
        if (!row) {
          const [cur] = await tx.select({ price: s.products.price, siteMenuId: s.products.siteMenuId }).from(s.products).where(eq(s.products.id, data.productId));
          if (!cur) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
          if (localSale && cur.siteMenuId !== before.siteMenuId) {
            // Kart sayfası yeniden çizilir; yeniden kayıt bağlı ürün olarak siteye gider
            refresh();
            throw new UserError(LINK_CHANGED_TEXT);
          }
          // Okumadan bu yana başka bir yazım fiyatı değiştirdi: çakışma (kart güncel fiyatı ve iki seçeneği gösterir)
          refresh();
          throw new PriceChangedError(priceMovedText(cur.price, data.seenPrice ?? before.price), cur.price);
        }
        await tx.delete(s.recipeItems).where(eq(s.recipeItems.productId, data.productId));
        if (data.items.length) {
          await tx.insert(s.recipeItems).values(
            data.items.map((it, i) => ({
              productId: data.productId,
              ingredientId: it.ingredientId,
              qty: it.qty,
              qtyExpr: it.qtyExpr,
              note: it.note,
              sortOrder: i + 1,
            })),
          );
        }
        return row;
      });
      await recordRecipeVersion(tx, { productId: data.productId, before: recipeBefore, source: "edit", by: me });
      // Ad, boy ya da kategori değiştiyse satış kalemi eşitlenir (ekranda görünmez; docs/planlar/kasa-menu-panelden.md §2.3)
      await syncSaleItems(tx, [data.productId], { by: me.name, now });
      // Fiyat yazıldıysa ve değiştiyse geçmişe ve kasanın (ModPOS) listesine (kuruşu aynıysa yazılmaz). Dokunulmayan
      // fiyat yerelde yazılmadı: okumadan sonra başka yerde değişmişse o değişiklik kendi kaydını zaten yazdı. Yalnız
      // menü durumu siteye gittiyse ve sitenin yanıtı başka bir fiyat taşıdıysa o fiyat sitenindir ("laffogato.net")
      const pos =
        pushed || touched.price
          ? await recordPriceChange(
              tx,
              {
                productId: data.productId,
                before: before.price,
                after: written.price,
                ...(touched.price || (push.kind === "pushed" && push.price) ? { source: "manual" as const, changedBy: me.name } : { source: "site" as const, changedBy: SITE_ACTOR.name }),
                onSite: push.kind === "pushed" && push.price,
              },
              now,
            )
          : { posPending: false };
      return { ...written, posPending: pos.posPending, alerjenBak: !!before.siteMenuId && malzemelerDegisti(recipeBefore, data.items) };
    }).catch(async (e: unknown) => {
      if (push.kind !== "pushed") throw e;
      // Menü durumu siteye gitmediyse kartın "Menüde aktif" ve QR düğmeleri de yazılmayan "öbür değişiklikler"dendir
      const siteninAldigi = push.visibility ? desired : { ...desired, active: before.active, showOnMenu: before.showOnMenu };
      const yazilan = await writePushedSale(before, siteninAldigi, push, push.price ? { source: "manual", changedBy: me.name } : { source: "site", changedBy: SITE_ACTOR.name }).catch((yazim: unknown) => {
        // Kişi kartın kendi hatasını görür; site ile panelin ayrıştığı burada kalır (sitenin sonraki çekmesi onarır)
        console.error("[reçete kartı] sitenin aldığı satış alanları panele yazılamadı", before.id, yazim instanceof Error ? yazim.name : typeof yazim);
        return null;
      });
      if (!yazilan) throw e;
      const neden = kartNedeni(e);
      // attempt'in genel sözü ("yapılmış olabilir") neyin kaydedildiğini söylemezdi; kod, numara ve hata kaydı yine aynı
      const hata = neden === null ? beklenmeyenHata(e) : null;
      // Bağlantı tam onayda koptuysa kart yazılmış olabilir: "kaydedilmedi" denmez
      const kesin = hata?.kesinYazilmadi ?? true;
      const ne = push.price ? (push.visibility ? "Yeni fiyat ve menü durumu" : "Yeni fiyat") : "Menü durumu";
      await logActivity(
        me,
        push.price ? "Satış fiyatı" : "Menü durumu",
        `${before.name} ${before.size}: ${[push.price ? `${tl(before.price)} → ${tl(yazilan.price)}` : null, push.visibility ? (panelIsActive(yazilan) ? "Satışta" : "Tükendi") : null].filter(Boolean).join(", ")} (sitede de) · kartın öbür değişiklikleri ${kesin ? "kaydedilmedi" : "kaydedilmemiş olabilir"}`,
      );
      refresh();
      if (!hata) throw new UserError(`${ne} kaydedildi, öbür değişiklikler kaydedilmedi: ${neden}`);
      const cumle = kesin
        ? `${ne} kaydedildi, öbür değişiklikler kaydedilmedi; sayfayı yenileyip yeniden deneyin`
        : `${ne} kaydedildi; öbür değişiklikler de kaydedilmiş olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin`;
      throw new UserError(kodlu(cumle, hata.kod, hata.kayit, "tr"));
    });
    const site = push.kind === "pushed" ? { price: push.price, visibility: push.visibility } : null;
    /** Dokunulmayan fiyat kart açıldıktan sonra başka yerde değişmişti: o korundu (bildirim söyler) */
    const priceKept = price.kind === "keep" && price.moved ? { seen: data.seenPrice ?? before.price, now: sale.price } : null;
    await logActivity(
      me,
      "Reçete kaydedildi",
      `${data.name} ${data.size} (${data.items.length} malzeme, ${tl(sale.price)})${
        site ? ` · sitede de: ${[site.price ? "fiyat" : null, site.visibility ? (panelIsActive(sale) ? "Satışta" : "Tükendi") : null].filter(Boolean).join(", ")}` : ""
      }`,
    );
    refresh();
    const { kasa } = await loadTillScope();
    /**
     * Yazılan satış alanları (site "Tükendi" derse QR menüde göster de kapanır), sitede neyin değiştiği, kasada
     * (ModPOS) değiştirilecek fiyat kaldığı (posPending; bildirim "Kasaya işle" der) ve bugünün kasası (E-39)
     */
    return { ...sale, site, priceKept, kasa };
  });
}

export async function deleteProduct(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const db = getDb();
    const [p] = await db.select().from(s.products).where(eq(s.products.id, z.number().int().positive().parse(id)));
    if (!p) throw new UserError("Ürün bulunamadı");
    // Satışı, zayi kaydı, fiyat geçmişi ya da online satışı olan ürün silinmez: kapanmış ayların maliyeti ve kârı
    // değişirdi (eşleşmesiz satır ortalama maliyet oranıyla hesaplanır), fiyat geçmişi kaybolurdu. Pasif yapılır.
    const blocker = productDeleteBlocker(await productHistoryCounts(p));
    if (blocker) throw new UserError(blocker);
    const gone = await db.transaction(async (tx) => {
      // Önce menü kilidi: silme kalemi ve şubelerin menü işaretini kilitler (src/server/menu/sale-items.ts › Kilit sırası)
      await lockMenu(tx);
      // Satırın kalemi ve boyu kilidin içinde, silinen satırdan: işlemden önce okunan `p` eskimiş olabilir (aynı anda adı ya
      // da boyu değişip başka kaleme geçti; o eşitleme L'yi zaten çevirdi, ikinci çevrim L'nin fiyatını silerdi; KALANLAR §4 11b N4)
      const cols = { name: s.products.name, size: s.products.size, saleItemId: s.products.saleItemId, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot };
      const [row] = await tx.delete(s.products).where(eq(s.products.id, p.id)).returning(cols);
      if (!row) throw new UserError("Ürün bulunamadı");
      // İki boylu bağsız kalemin M'si gitti: kalan L'nin şube fiyatları L'nin değerine çevrilir (M'ninki L'ye geçmez)
      if (row.saleItemId !== null && row.size !== "L") await keepLoneLPrices(tx, [row.saleItemId]);
      // Satırı kalmayan satış kalemi arşivlenir (kimliği bir daha verilmez)
      await retireEmptySaleItems(tx, [row.saleItemId]);
      // Kasanın menü işareti: kalem arşivlendi ya da bir boyu gitti (L'siz kaldı)
      await touchSaleItems(tx, [row.saleItemId]);
      return row;
    });
    // Sitedeki kalem kalır; yalnız panelin bağlantısı ürünle birlikte gider
    await logActivity(me, "Ürün silindi", `${gone.name} ${gone.size}${gone.siteMenuId ? ` (site bağlantısı da kaldırıldı: ${gone.siteMenuId} ${gone.siteMenuSlot})` : ""}`);
    refresh();
    return null;
  });
}

export async function saveCategories(rows: { id: number | null; name: string }[]) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = z.array(z.object({ id: z.number().int().nullable(), name: zText("Kategori adı", 60) })).parse(rows);
    const db = getDb();
    await db.transaction(async (tx) => {
      await lockMenu(tx);
      // Adı ya da sırası gerçekten değişen kategori kasaya da gider (`categories[]`): o kategorideki kalemlerin
      // şubelerinin menü işareti aynı işlemde oynar (docs/ASILPOS.md › Kasanın menü ucu). Yeni kategorinin kalemi yoktur
      const before = new Map((await tx.select().from(s.categories)).map((c) => [c.id, c]));
      const changed: number[] = [];
      for (const [i, r] of data.entries()) {
        if (r.id) {
          await tx.update(s.categories).set({ name: r.name, sortOrder: i + 1 }).where(eq(s.categories.id, r.id));
          const was = before.get(r.id);
          if (was && (was.name !== r.name || was.sortOrder !== i + 1)) changed.push(r.id);
        } else await tx.insert(s.categories).values({ name: r.name, sortOrder: i + 1 });
      }
      await touchCategoryMenus(tx, changed);
    });
    await logActivity(me, "Kategoriler güncellendi", data.map((r) => r.name).join(", "));
    refresh();
    return null;
  });
}

export async function deleteCategory(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const db = getDb();
    const used = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.categoryId, id)).limit(1);
    if (used.length) throw new UserError(dilli(kararHata, (m) => m.kategoriDolu));
    // İşlem geçmişinde numara değil ad görünsün
    const [cat] = await db.select({ name: s.categories.name }).from(s.categories).where(eq(s.categories.id, id)).limit(1);
    await db.transaction(async (tx) => {
      await lockMenu(tx);
      // Emniyet: ürünü olan kategori silinemez, kalemin kategorisi de ana satırınınkidir; yine de bir kalem bu
      // kategoride kaldıysa silinince kategorisi boşalır ve kasada "Diğer"e düşer. İşaret silmeden önce, aynı işlemde
      await touchCategoryMenus(tx, [id]);
      await tx.delete(s.categories).where(eq(s.categories.id, id));
    });
    await logActivity(me, "Kategori silindi", cat?.name ?? String(id));
    refresh();
    return null;
  });
}
