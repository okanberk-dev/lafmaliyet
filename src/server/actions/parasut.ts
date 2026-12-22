"use server";

import { eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { splitSupplier, supplierMatchKey } from "@/app/panel/faturalar/rules";
import { categoryName } from "@/lib/invoice-categories";
import { PARASUT_SETTING_KEYS, parasutSettingsInput, planParasutSettings, settingsLogText, type ParasutSettingKey } from "@/lib/parasut/settings";
import { NOT_INGREDIENT_REASONS, REASON_LABEL, type NotIngredientReason } from "@/lib/invoice-split";
import { addIgnored, addIgnoredSupplier, removeIgnored, removeIgnoredSupplier } from "@/lib/product-ignore";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { lockedInvoiceCategories } from "@/server/invoice-categories";
import { companyClash, type ParasutInvoiceScope } from "@/lib/parasut/accounts";
import { taxConfirmCopy, type TaxQuestion } from "@/lib/parasut/company";
import { listBranches } from "@/server/branches";
import { loadParasutAccounts, parasutAccountInput } from "@/server/parasut/accounts";
import { forgetParasutToken, ParasutClient } from "@/server/parasut/client";
import { configFrom, envOf, hasParasutInvoices, loadInvoiceScope, loadPanelSettings, loadParasutSettings, writeInvoiceScope, writePanelSettings, type ParasutConfig } from "@/server/parasut/config";
import { confirmParasutConnect, dropParasutConnect, forgetParasutConnect, ParasutConnectError } from "@/server/parasut/connect";
import { suggestNextBatch } from "@/server/parasut/ai-match";
import { readEInvoiceLines } from "@/server/parasut/lines";
import { dismissReturn, type ReturnEntry } from "@/server/parasut/returns";
import { applyProductLinks, parasutStateKeys, parasutSyncRunning, syncParasut, updateIgnoredProducts, updateIgnoredSuppliers, updateReturnLog } from "@/server/parasut/sync";

import { logActivity } from "./log";
import { attempt, UserError, zDate, zText } from "./util";
import { ekranAcikOlmali } from "@/server/ekran-tipi";

/*
 * Şube başına Paraşüt hesabı (docs/PARASUT.md › Şube başına Paraşüt hesabı): bağlantı eylemleri ekranın gösterdiği
 * hesabı (`account`: sahibi şubenin kimliği) alır; verilmezse seçili şubenin hesabı. Hesap sunucuda doğrulanır
 * (parasutAccountInput): açık şubelerin kullandığı hesaplardan biri olmalı.
 */

/** Hesabın bağlantı ayarları (panel + varsayılanda ortam); eksikse kullanıcıya hangisinin eksik olduğu söylenir */
async function configured(account: string): Promise<ParasutConfig> {
  const { resolved } = await loadParasutSettings(account);
  try {
    return configFrom(resolved, account);
  } catch (e) {
    throw new UserError((e as Error).message);
  }
}

/** İşlem geçmişine hesabın adı (birden çok hesap varken; tek hesapta boş) */
async function accountLabel(account: string): Promise<string> {
  const accounts = await loadParasutAccounts();
  if (accounts.length < 2) return "";
  return `${accounts.find((a) => a.id === account)?.name ?? account} hesabı · `;
}

export async function testParasutConnection(accountRaw?: string) {
  return attempt(async () => {
    await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const cfg = await configured(await parasutAccountInput(accountRaw));
    try {
      const r = await new ParasutClient(cfg).ping();
      return r;
    } catch (e) {
      throw new UserError((e as Error).message);
    }
  });
}

export async function runParasutSync(from: string | null, accountRaw?: string) {
  return attempt(async () => {
    await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const account = await parasutAccountInput(accountRaw);
    await configured(account);
    const r = await syncParasut("manual", { account, ...(from ? { from: zDate.parse(from) } : {}) });
    if (!r.ok) throw new UserError(r.error);
    refresh();
    return { summary: r.summary, partial: r.partial };
  });
}

const dismissSchema = z.object({ id: z.string().min(1).max(200), dismissed: z.boolean() });

/**
 * Tedarikçiden gelen iade e-faturası için "Bu iade için bir şey yapılmayacak" (Paraşüt sayfası, EA-9.4): uyarının
 * listesinden kalkar; `dismissed: false` geri alır. Kayıt iade girdisinde (integration_state › parasut.returns), göç
 * yok; hiçbir tutar yazılmaz. Yalnız yönetici; işlem geçmişine yazılır
 */
export async function dismissSupplierReturn(input: z.input<typeof dismissSchema>, accountRaw?: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const { id, dismissed } = dismissSchema.parse(input);
    const account = await parasutAccountInput(accountRaw);
    let entry: ReturnEntry | null = null;
    await updateReturnLog(account, (log) => {
      const r = dismissReturn(log, id, dismissed ? { name: me.name, at: new Date().toISOString() } : null);
      entry = r?.entry ?? null;
      return r?.log ?? null;
    });
    const e = entry as ReturnEntry | null;
    if (!e) throw new UserError("İade listede bulunamadı; sayfayı yenileyin");
    const what = [e.supplier ?? "Tedarikçi", e.invoiceNo, `${e.amount.toLocaleString("tr-TR")} ₺`].filter(Boolean).join(" · ");
    await logActivity(
      me,
      dismissed ? "Tedarikçiden gelen iade e-faturası kapatıldı" : "Tedarikçiden gelen iade e-faturası yeniden listede",
      `${await accountLabel(account)}${what}${dismissed ? " · bir şey yapılmayacak" : ""}`,
    );
    refresh();
    return { dismissed };
  });
}

/**
 * E-fatura kalemlerini beklemeden okur (eşitleme her seferinde kalan süre kadarını okur; ilk kurulumda 80 küsur
 * fatura birkaç sabah sürerdi). Bir çağrı ~45 saniye çalışır; ekran `remaining` bitene kadar yeniden çağırır.
 */
export async function readParasutLines(accountRaw?: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const cfg = await configured(await parasutAccountInput(accountRaw));
    // Eşitleme de aynı kalemleri ve alım miktarlarını yazar: ikisi aynı anda çalışmasın
    if (await parasutSyncRunning()) throw new UserError("Paraşüt eşitlemesi sürüyor; bitince yeniden deneyin.");
    const started = Date.now();
    const client = new ParasutClient(cfg);
    // Sayfanın süre sınırı 60 sn: son istek en geç 43. saniyede başlar (istek başına 15 sn pay)
    client.setDeadline(started + 58_000);
    const r = await readEInvoiceLines(client, { until: started + 45_000 });
    // Okunan kalem (karar bekleyen kaydınki de; onun ayı `months`'a girmez) fiyat önerisini ve E-07 işaretini tetikler
    const applied = r.read ? await applyProductLinks() : null;
    const held = applied?.held ?? 0;
    // Okunan kalemler bağlı ürünü mal alışı sayılmayan faturaya getirdiyse fatura kontrole düşer (E-07)
    const flagged = applied?.flagged ?? 0;
    if (!r.read && !r.failed && r.stoppedBy) throw new UserError(r.stoppedBy);
    if (r.read || r.failed) {
      await logActivity(
        me,
        "E-fatura kalemleri okundu",
        `${await accountLabel(cfg.account)}${r.read} fatura, ${r.lines} kalem${r.corrected ? ` · ${r.corrected} tevkifatlı tutar düzeltildi` : ""}${r.remaining ? ` · ${r.remaining} sırada` : ""}${held ? ` · ${held} fiyat onayda` : ""}`,
      );
    }
    refresh();
    return { read: r.read, lines: r.lines, failed: r.failed, corrected: r.corrected, remaining: r.remaining, stoppedBy: r.stoppedBy, held, flagged };
  });
}

export async function disconnectParasut(accountRaw?: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const account = await parasutAccountInput(accountRaw);
    // Oturum, yarıda kalmış "bağla" isteği ve eşitleme durumu tek işlemde (yalnız bu hesabınkiler)
    await getDb().transaction(async (tx) => {
      await forgetParasutToken(account, tx);
      await forgetParasutConnect(account, tx);
      await tx.delete(s.integrationState).where(inArray(s.integrationState.key, parasutStateKeys(account)));
    });
    await logActivity(me, "Paraşüt bağlantısı sıfırlandı", `${await accountLabel(account)}Kayıtlı oturum ve eşitleme imleci silindi; yeniden bağlanması gerekir`);
    refresh();
    return null;
  });
}

/** Onay penceresinin ve işlem geçmişinin metni (hesabın adıyla; tek hesapta şube adı yine yazılır) */
async function questionCopy(account: string, question: TaxQuestion) {
  const name = (await loadParasutAccounts()).find((a) => a.id === account)?.name ?? account;
  return taxConfirmCopy(question, name);
}

/**
 * "Aynı vergi numarası mı?" sorusuna onay (docs/PARASUT.md › Aynı vergi numarası): Paraşüt'ün dönüşünde bekletilen
 * belirteç hesaba yazılır. Yalnız bağlanmayı başlatan yönetici; onay tek kullanımlık, 10 dakika geçerli
 */
export async function confirmParasutConnection(accountRaw: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const account = await parasutAccountInput(accountRaw);
    let r: Awaited<ReturnType<typeof confirmParasutConnect>>;
    try {
      r = await confirmParasutConnect(account, me.id);
    } catch (e) {
      if (e instanceof ParasutConnectError) throw new UserError(e.message);
      throw e;
    }
    const copy = await questionCopy(account, r.question);
    await logActivity(me, "Paraşüt hesabı bağlandı", `${await accountLabel(account)}Authorization Code + PKCE ile yetkilendirildi · ${copy.log}`);
    refresh();
    return null;
  });
}

/** "Vazgeç": bekletilen belirteç silinir, hesap bağlanmaz (yeniden bağlamada eski oturum yerinde kalır) */
export async function cancelParasutConnection(accountRaw: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const account = await parasutAccountInput(accountRaw);
    let r: Awaited<ReturnType<typeof dropParasutConnect>>;
    try {
      r = await dropParasutConnect(account, me.id);
    } catch (e) {
      // Süresi dolmuş ya da zaten yanıtlanmış: yapılacak bir şey yok
      if (e instanceof ParasutConnectError) return null;
      throw e;
    }
    const reason = r.question.kind === "same" ? `aynı vergi numarası (${r.question.taxNumber}; ${r.question.others.join(", ")})` : `vergi numarası karşılaştırılamadı (${r.question.others.join(", ")})`;
    await logActivity(me, "Paraşüt hesabı bağlanmadı", `${await accountLabel(account)}Yönetici vazgeçti: ${reason}`);
    refresh();
    return null;
  });
}

/**
 * Bağlantı kartındaki ayarlar (client_id, client_secret, firma numarası, ilk eşitleme başlangıcı; kurallar
 * src/lib/parasut/settings.ts). Panelde şifreli saklanır; boş bırakılan client_secret değişmez. Sonuçları tek işlemde:
 * istemci değişince kayıtlı oturum ve yarım bağlanma isteği silinir (eski istemcinindi, hesap yeniden bağlanır), firma
 * değişince eşitleme imleci sıfırlanır ("Oturumu sıfırla" gibi). Paraşüt'ten fatura gelmişse firma değiştirilemez;
 * bu ikisi eşitleme sürerken yapılmaz. İşlem geçmişine secret'ın değeri yazılmaz.
 *
 * Hesap başına (`account`): ortam değişkenleri yalnız varsayılan hesabın yedeği. Başka hesabın firma numarası
 * girilemez (aynı firma iki hesaptan iki kez eşitlenip faturaları çiftlerdi; companyClash).
 */
export async function saveParasutSettings(input: z.input<typeof parasutSettingsInput>, accountRaw?: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const data = parasutSettingsInput.parse(input);
    const account = await parasutAccountInput(accountRaw);
    const db = getDb();
    const [{ values, secretUnreadable }, invoices] = await Promise.all([loadPanelSettings(account, db), hasParasutInvoices(account, db)]);
    const plan = planParasutSettings(values, envOf(account), data, { hasParasutInvoices: invoices });
    if (!plan.ok) throw new UserError(plan.error);
    if (plan.changed.includes("companyId")) {
      const others = await Promise.all(
        (await loadParasutAccounts()).filter((a) => a.id !== account).map(async (a) => ({ id: a.id, name: a.name, companyId: (await loadParasutSettings(a.id)).resolved.companyId.value })),
      );
      const clash = companyClash(account, plan.after.companyId.value, others);
      if (clash) throw new UserError(clash);
    }
    const panelChanged = secretUnreadable || PARASUT_SETTING_KEYS.some((k) => (plan.next[k] ?? "") !== (values[k] ?? ""));
    if (!panelChanged) return { saved: false, changed: [] as ParasutSettingKey[], forgotSession: false, resetCursor: false };
    if ((plan.forgetSession || plan.resetCursor) && (await parasutSyncRunning())) {
      throw new UserError("Paraşüt eşitlemesi sürüyor; bitince yeniden kaydedin.");
    }
    await db.transaction(async (tx) => {
      await writePanelSettings(account, plan.next, me.name, tx);
      if (plan.forgetSession) {
        await forgetParasutToken(account, tx);
        await forgetParasutConnect(account, tx);
      }
      if (plan.resetCursor) await tx.delete(s.integrationState).where(inArray(s.integrationState.key, parasutStateKeys(account)));
    });
    const detail = settingsLogText(plan);
    await logActivity(me, "Paraşüt bağlantı ayarları", `${await accountLabel(account)}${detail || "panel kaydı yenilendi"}`);
    refresh();
    return { saved: true, changed: plan.changed, forgotSession: plan.forgetSession, resetCursor: plan.resetCursor };
  });
}

const invoiceScopeInput = z.enum(["branch", "shared"]);

/**
 * Ayrı Paraşüt hesabının faturaları şubenin mi, işletme geneli mi (sahibin kararı: ayrı hesabın faturaları o şubenin;
 * ayarlanabilir). Yalnız bundan sonra açılan faturaya uygulanır; var olan faturaların şubesi değişmez. Yalnız yönetici
 */
export async function setParasutInvoiceScope(scopeRaw: ParasutInvoiceScope, accountRaw?: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const scope = invoiceScopeInput.parse(scopeRaw);
    const account = await parasutAccountInput(accountRaw);
    const db = getDb();
    if ((await loadInvoiceScope(account, db)) === scope) return { changed: false };
    await writeInvoiceScope(account, scope, me.name, db);
    const branches = await listBranches();
    const name = branches.find((b) => b.id === account)?.name ?? account;
    await logActivity(me, "Paraşüt faturalarının şubesi", `${name} hesabı: yeni faturalar ${scope === "shared" ? "işletme geneli" : `${name} şubesinin`}`);
    refresh();
    return { changed: true };
  });
}

// ---------------------------------------------------------------- kategori kuralları
const ruleSchema = z.object({
  id: z.number().int().positive().nullable(),
  matchType: z.enum(["supplier", "parasut_category", "keyword"]),
  pattern: zText("Eşleşecek metin", 120),
  category: z.string({ message: "Kategori seçin" }).min(1, "Kategori seçin"),
  priority: z.number().int().min(0).max(1000),
});

/** Kural metni karşılaştırması (eşitlemedeki gibi büyük/küçük harf, Türkçe karakter ve noktalama duyarsız) */
const samePattern = (a: string, b: string) => {
  const n = (t: string) =>
    t
      .toLocaleLowerCase("tr-TR")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "i")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  return n(a) === n(b);
};

export async function saveCategoryRule(input: z.input<typeof ruleSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const { id, ...data } = ruleSchema.parse(input);
    const cats = await getDb().transaction(async (tx) => {
      const cats = await lockedInvoiceCategories(tx, [data.category], "Kategori seçin");
      const same = await tx.select().from(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.matchType, data.matchType));
      const dup = same.find((r) => r.id !== id && samePattern(r.pattern, data.pattern));
      if (dup) throw new UserError(`“${dup.pattern}” için zaten bir kural var (→ ${categoryName(cats, dup.category)}); onu düzenleyin`);
      if (id) await tx.update(s.parasutCategoryRules).set(data).where(eq(s.parasutCategoryRules.id, id));
      else await tx.insert(s.parasutCategoryRules).values(data);
      return cats;
    });
    await logActivity(me, "Paraşüt kategori kuralı", `“${data.pattern}” → ${categoryName(cats, data.category)}`);
    refresh();
    return null;
  });
}

export async function deleteCategoryRule(id: number) {
  return attempt(async () => {
    await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    await getDb().delete(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.id, z.number().int().positive().parse(id)));
    refresh();
    return null;
  });
}

// ---------------------------------------------------------------- ürün → hammadde bağlantıları
const linkSchema = z.object({
  productKey: z.string().min(2).max(300),
  productName: zText("Ürün adı", 300),
  ingredientId: z.number().int().positive({ message: "Hammadde seçin" }),
  factor: z.number().positive("Çarpan sıfırdan büyük olmalı").finite(),
  updatePrice: z.boolean(),
});

export async function saveProductLink(input: z.input<typeof linkSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const data = linkSchema.parse(input);
    const db = getDb();
    await db
      .insert(s.parasutProductLinks)
      .values(data)
      .onConflictDoUpdate({ target: s.parasutProductLinks.productKey, set: { ingredientId: data.ingredientId, factor: data.factor, updatePrice: data.updatePrice, productName: data.productName } });
    const res = await applyProductLinks();
    const [ing] = await db.select({ name: s.ingredients.name }).from(s.ingredients).where(eq(s.ingredients.id, data.ingredientId)).limit(1);
    await logActivity(me, "Paraşüt ürünü bağlandı", `${data.productName} → ${ing?.name ?? data.ingredientId} (×${data.factor})`);
    refresh();
    return res;
  });
}

/** Önerilen bağlantıları topluca kaydeder (Paraşüt sayfasında "Önerilenleri bağla"); hesap bir kez yapılır */
export async function saveProductLinks(input: z.input<typeof linkSchema>[]) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const items = z.array(linkSchema).min(1, "Bağlanacak ürün yok").max(200).parse(input);
    const db = getDb();
    await db.transaction(async (tx) => {
      for (const data of items) {
        await tx
          .insert(s.parasutProductLinks)
          .values(data)
          .onConflictDoUpdate({ target: s.parasutProductLinks.productKey, set: { ingredientId: data.ingredientId, factor: data.factor, updatePrice: data.updatePrice, productName: data.productName } });
      }
    });
    const res = await applyProductLinks();
    await logActivity(me, "Paraşüt ürünleri topluca bağlandı", `${items.length} ürün: ${items.slice(0, 5).map((i) => i.productName).join(", ")}${items.length > 5 ? "…" : ""}`);
    refresh();
    return { ...res, linked: items.length };
  });
}

/**
 * "AI ile öner" (docs/PARASUT.md § 5e): bekleyen ürünlerin bir partisini Claude'a sorar, doğrulanmış önerileri saklar.
 * **Bağlantı kurmaz**: öneriler ekranda görünür, yönetici "Uygula" / "Bağla" ya da toplu pencerede onaylar. Ekran
 * `remaining` bitene kadar yeniden çağırır (parti başına bir istek; sayfanın süresi 60 sn). Sayfayı eylem yenilemez
 * (`refresh()` bütün Paraşüt sayfasını bu isteğin 60 sn'sinde yeniden çizerdi): ekran partiler bitince
 * `router.refresh()` ile ayrı istekte yeniler. Yalnız yönetici
 */
export async function suggestProductLinksAi() {
  const startedAt = Date.now();
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const r = await suggestNextBatch(me, new Date(), startedAt);
    if (r.asked) {
      await logActivity(
        me,
        "Paraşüt ürünleri için AI önerisi",
        `${r.asked} ürün soruldu: ${r.link} bağlantı önerisi, ${r.notIngredient} hammadde değil, ${r.unsure} emin değil${r.rejected ? ` · ${r.rejected} uydurma hammadde reddedildi` : ""}${r.remaining ? ` · ${r.remaining} sırada` : ""}`,
      );
    }
    return r;
  });
}

const ignoreSchema = z.object({
  // Anahtar olduğu gibi saklanır (kırpılmaz): bekleyenler listesi aynı anahtarla eşleşir
  productKey: z.string().min(1, "Ürün gerekli").max(600),
  productName: zText("Ürün adı", 300),
  /**
   * Neden (src/lib/invoice-split.ts): kalemin gelir-giderde yazılacağı yer. Gönderilmezse (eski sekme, asistan) nedensiz:
   * kalem faturanın kategorisinde kalır
   */
  reason: z.enum(NOT_INGREDIENT_REASONS as [NotIngredientReason, ...NotIngredientReason[]]).optional(),
});

/**
 * Bekleyen bir ürünü "hammadde değil" diye işaretler (kargo, hizmet bedeli, ekipman, pompa…): bekleyenler
 * listesinden ve zildeki sayıdan çıkar. Faturadaki tutarına dokunulmaz; geri alınınca listeye döner.
 */
export async function ignoreProduct(input: z.input<typeof ignoreSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const data = ignoreSchema.parse(input);
    const { reason, ...rest } = data;
    await updateIgnoredProducts((list) => addIgnored(list, { ...rest, ...(reason ? { reason } : {}), at: new Date().toISOString(), by: me.name }));
    await logActivity(me, "Paraşüt ürünü hammadde değil işaretlendi", `${data.productName}${reason ? ` · ${REASON_LABEL[reason]}` : ""}`);
    // Kalemin payı yeniden sayılır (kalem kalem sınıflandırma okumada hesaplanır; alınan miktar değişmez)
    refresh();
    return { reason: reason ?? null };
  });
}

const supplierRuleSchema = z.object({
  supplier: zText("Tedarikçi", 300),
  /** null: kural kalkar */
  reason: z.enum(NOT_INGREDIENT_REASONS as [NotIngredientReason, ...NotIngredientReason[]]).nullable(),
});

/**
 * Tedarikçi bazlı "hep hammadde değil" kuralı (sahibin isteği, 25 Kasım 2026; src/lib/product-ignore.ts IgnoredSupplier):
 * kural açık tedarikçinin hammaddeye bağlı olmayan kalemleri bekleyenlere düşmez, nedeninin yerine yazılır. Bağlı kalem
 * (çay, soda) etkilenmez. Tedarikçi ekranından ve Paraşüt sayfasından açılıp kapanır
 */
export async function setSupplierIgnoreRule(input: z.input<typeof supplierRuleSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const { supplier, reason } = supplierRuleSchema.parse(input);
    const key = supplierMatchKey(supplier);
    if (!key) throw new UserError("Tedarikçi adı gerekli");
    const name = splitSupplier(supplier).base;
    const before = await updateIgnoredSuppliers((list) =>
      reason ? addIgnoredSupplier(list, { supplierKey: key, supplierName: name, reason, at: new Date().toISOString(), by: me.name }) : removeIgnoredSupplier(list, key),
    );
    const prev = before.find((e) => e.supplierKey === key)?.reason ?? null;
    if (prev !== reason) {
      await logActivity(me, "Tedarikçi kuralı: hep hammadde değil", `${name}: ${prev ? REASON_LABEL[prev] : "kapalı"} → ${reason ? REASON_LABEL[reason] : "kapalı"}`);
      refresh();
    }
    return { reason, previous: prev };
  });
}

/** "Hammadde değil" işaretini kaldırır; ürün bağlanmayı bekleyenlere döner */
export async function unignoreProduct(productKey: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const key = z.string().min(1).max(600).parse(productKey);
    const before = await updateIgnoredProducts((list) => removeIgnored(list, key));
    const name = before.find((e) => e.productKey === key)?.productName;
    if (name) await logActivity(me, "Paraşüt ürünü yeniden bekleyenlere alındı", name);
    refresh();
    return null;
  });
}

export async function deleteProductLink(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/parasut");
    const [d] = await getDb().delete(s.parasutProductLinks).where(eq(s.parasutProductLinks.id, z.number().int().positive().parse(id))).returning();
    await applyProductLinks();
    if (d) await logActivity(me, "Paraşüt ürün bağlantısı silindi", d.productName);
    refresh();
    return null;
  });
}
