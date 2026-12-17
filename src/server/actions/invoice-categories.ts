"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { DELETED_BILLS_KEY } from "@/app/panel/faturalar/rules";
import {
  canDeactivateCategory,
  categoryNameIssue,
  cleanCategoryName,
  foldCategoryName,
  INVOICE_CATEGORY_ROLE_LABEL,
  isBuiltInCategory,
  NEW_CATEGORY_ROLES,
  type InvoiceCategory,
  type InvoiceCategoryRole,
} from "@/lib/invoice-categories";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s, type DB } from "@/server/db";
import { lockInvoiceCategoriesForChange } from "@/server/invoice-categories";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ayarlar › Fatura kategorileri (P6a; docs/PARASUT.md › 4a): ekleme, ad değiştirme, sıralama, pasife alma ve kullanılmayanı
 * silme. Kayıtlardaki değer (`key`) hiçbir eylemde değişmez: ad değişince eski faturalar raporda aynı satırda kalır.
 * Var olan kategorinin rolü de değişmez (geçmiş ayların gelir-gideri oynamasın); formdan gelse de yok sayılır.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

const zName = z.string({ message: "Kategori adı gerekli" }).transform((v, ctx) => {
  const issue = categoryNameIssue(v);
  if (issue) ctx.addIssue({ code: "custom", message: issue });
  return cleanCategoryName(v);
});
const rowSchema = z.object({
  /** Boş: yeni kategori; anahtarı yazılan addır */
  key: z.string().min(1).nullable(),
  name: zName,
  role: z.enum(NEW_CATEGORY_ROLES as [InvoiceCategoryRole, ...InvoiceCategoryRole[]], { message: "Kategorinin gelir-giderdeki yerini seçin" }).nullable(),
  active: z.boolean(),
});
export type InvoiceCategoryInput = z.input<typeof rowSchema>;

/** Form bayat: sayfa kendiliğinden yenilenir, formda yazılanlar durur (invoice-category-rows.ts) */
const STALE = "Kategori listesi siz düzenlerken değişti. Güncel liste yükleniyor, yazdıklarınız duruyor; kontrol edip yeniden kaydedin";
const staleList = () => {
  refresh();
  return new UserError(STALE);
};
/** Dayandığı listeyi göndermeyen sayfa (eski sürüm) */
const STALE_PAGE = "Kategori listesi siz düzenlerken değişti; sayfayı yenileyip yeniden deneyin";
/** Formun dayandığı liste: düzenlemeye başlarken (ya da sunucudan son gelen listede) sıra, ad ve aktiflik */
const seenSchema = z.array(z.object({ key: z.string(), name: z.string(), active: z.boolean() }), { message: STALE_PAGE });
export type InvoiceCategorySeen = z.input<typeof seenSchema>;

/**
 * Listede olmayan kategori değerleri, sade adıyla: `records` kayıtlarda duranlar (faturalar, Aylık harcamalar'ın bağları,
 * Paraşüt kuralları; gider sayılıyorlar), `copies` yalnız silinen Paraşüt faturalarının geri alınabilir kopyalarında duranlar
 * (hiçbir toplama girmiyorlar)
 */
async function unlistedValues(tx: Tx, listed: ReadonlyMap<string, unknown>): Promise<{ records: Map<string, string>; copies: Map<string, string> }> {
  const invoices = await tx.selectDistinct({ v: s.invoices.category }).from(s.invoices);
  const links = await tx.selectDistinct({ v: s.expenseCategories.invoiceCategory }).from(s.expenseCategories);
  const rules = await tx.selectDistinct({ v: s.parasutCategoryRules.category }).from(s.parasutCategoryRules);
  const [state] = await tx.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, DELETED_BILLS_KEY)).limit(1);
  const deleted = Array.isArray(state?.value) ? (state.value as { row?: { category?: unknown } | null }[]).map((e) => ({ v: e?.row?.category })) : [];
  const byName = (rows: { v: unknown }[]) =>
    new Map(rows.flatMap(({ v }) => (typeof v === "string" && v && !listed.has(v) ? [[foldCategoryName(v), v] as const] : [])));
  return { records: byName([...invoices, ...links, ...rules]), copies: byName(deleted) };
}

/**
 * Bütün liste tek kayıtta: sıra satırların sırasıdır, anahtarsız satır yeni kategoridir. `seen` formun dayandığı listedir:
 * bu arada başkası ad, aktiflik, sıra değiştirdiyse ya da kategori ekleyip sildiyse kayıt reddedilir (form bütün listeyi
 * yazar, başkasının değişikliğini sessizce geri alırdı). Dönen: kayıttan sonraki liste; form sayfanın yenilenmesini
 * beklemeden ona dayanır
 */
export async function saveInvoiceCategories(rows: InvoiceCategoryInput[], seen: InvoiceCategorySeen) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = z.array(rowSchema).min(1).max(200).parse(rows);
    const base = seenSchema.parse(seen);
    const { list, log } = await getDb().transaction(async (tx): Promise<{ list: InvoiceCategory[]; log: { action: string; detail: string } | null }> => {
      const before = await lockInvoiceCategoriesForChange(tx);
      const byKey = new Map(before.map((c) => [c.key, c]));
      if (base.length !== before.length || base.some((c, i) => c.key !== before[i].key || c.name !== before[i].name || c.active !== before[i].active)) throw staleList();
      const sent = data.filter((r) => r.key !== null).map((r) => r.key!);
      // Form bütün listeyi gönderir: eksik ya da tanınmayan anahtarla liste yarım yazılmaz
      if (sent.length !== before.length || new Set(sent).size !== sent.length || sent.some((k) => !byKey.has(k))) throw staleList();

      const names = new Map<string, string>();
      for (const r of data) {
        const f = foldCategoryName(r.name);
        if (names.has(f)) throw new UserError(`“${r.name}” iki kez yazılmış; her kategorinin adı farklı olmalı`);
        names.set(f, r.name);
      }
      // Listede olmayan eski değer raporda kendi adıyla durur: başka kategori onun adını almasın
      const { records, copies } = await unlistedValues(tx, byKey);

      const changes: string[] = [];
      const added: string[] = [];
      const next = data.map((r, i) => {
        const was = r.key === null ? null : byKey.get(r.key)!;
        const f = foldCategoryName(r.name);
        // Ad, başka bir kategorinin kayıtlardaki değeri (ilk adı) olmasın: iki kategori birbirine karışır
        const owner = was?.name === r.name ? null : before.find((c) => c.key !== was?.key && foldCategoryName(c.key) === f);
        if (owner) throw new UserError(`“${r.name}”, “${owner.name}” kategorisinin ilk adı; başka bir ad yazın`);
        if (was) {
          if (was.name !== r.name && foldCategoryName(was.key) !== f) {
            if (records.has(f)) throw new UserError(`“${r.name}” adıyla kayıtlı eski faturalar var; başka bir ad yazın`);
            if (copies.has(f)) throw new UserError(`“${r.name}” kategorisinden silinmiş, geri alınabilir Paraşüt faturaları var; başka bir ad yazın`);
          }
          if (!r.active && was.active && !canDeactivateCategory(was.key)) throw new UserError(`“${r.name}” pasife alınamaz: yeni faturalar buraya yazılır`);
          if (was.name !== r.name) changes.push(`“${was.name}” → “${r.name}”`);
          if (was.active !== r.active) changes.push(`“${r.name}” ${r.active ? "yeniden aktif" : "pasif"}`);
          return { key: was.key, name: r.name, role: was.role, active: r.active, sortOrder: i + 1 };
        }
        if (!r.role) throw new UserError("Kategorinin gelir-giderdeki yerini seçin");
        // Bu adla kayıtlı eski değer varsa yeni kategori onu üstlenir; o kayıtlar bugüne kadar gider sayıldı, yeri değişmesin.
        // Yalnız silinmiş faturanın kopyasındaysa yer serbest: hiçbir toplamda değil, "geri al" yeniden çalışsın diye üstlenilir
        const old = records.get(f);
        if (old !== undefined && r.role !== "gider") throw new UserError(`“${r.name}” adıyla kayıtlı eski faturalar gider sayılıyor; yerini “${INVOICE_CATEGORY_ROLE_LABEL.gider}” seçin`);
        added.push(`${r.name} (${INVOICE_CATEGORY_ROLE_LABEL[r.role]})`);
        return { key: old ?? copies.get(f) ?? r.name, name: r.name, role: r.role, active: r.active, sortOrder: i + 1 };
      });
      const kept = next.filter((r) => byKey.has(r.key)).map((r) => r.key);
      if (kept.some((k, i) => k !== before[i].key)) changes.push("sıra değişti");
      if (!changes.length && !added.length) return { list: before, log: null };

      // Adlar yer değiştirirken (A ↔ B) tekil ad kısıtı yarı yolda takılmasın: değişenler önce geçici ada alınır
      for (const r of next) if (byKey.has(r.key) && byKey.get(r.key)!.name !== r.name) await tx.update(s.invoiceCategories).set({ name: `\u0001${r.key}` }).where(eq(s.invoiceCategories.key, r.key));
      for (const { key, name, role, active, sortOrder } of next) {
        if (byKey.has(key)) await tx.update(s.invoiceCategories).set({ name, active, sortOrder }).where(eq(s.invoiceCategories.key, key));
        else await tx.insert(s.invoiceCategories).values({ key, name, role, active, sortOrder });
      }
      return {
        list: next.map(({ key, name, role, active }) => ({ key, name, role, active })),
        log: changes.length
          ? { action: "Fatura kategorileri güncellendi", detail: [...changes, ...added.map((a) => `eklendi: ${a}`)].join(" · ") }
          : { action: "Fatura kategorisi eklendi", detail: added.join(", ") },
      };
    });
    if (log) {
      await logActivity(me, log.action, log.detail, { branchId: null });
      refresh();
    }
    return list;
  });
}

/**
 * Hiç kullanılmamış kategori silinir; faturası, bağlı Aylık harcamalar kategorisi ya da Paraşüt kuralı olan silinmez (pasif
 * yapılır: geçmiş aylar yerinde kalır). Kodun anahtarıyla bildiği yerleşik kategoriler de silinmez
 */
export async function deleteInvoiceCategory(key: string) {
  return attempt(async () => {
    const me = await requireAdmin();
    const k = z.string().min(1).parse(key);
    const name = await getDb().transaction(async (tx) => {
      const cat = (await lockInvoiceCategoriesForChange(tx)).find((c) => c.key === k);
      if (!cat) throw new UserError("Kategori bulunamadı; sayfayı yenileyin");
      if (isBuiltInCategory(k)) throw new UserError(`“${cat.name}” yerleşik bir kategori, silinemez${canDeactivateCategory(k) ? "; kullanmıyorsanız pasif yapın" : ""}`);
      const n = sql<number>`count(*)`.mapWith(Number);
      const [inv] = await tx.select({ n }).from(s.invoices).where(eq(s.invoices.category, k));
      const [exp] = await tx.select({ n }).from(s.expenseCategories).where(eq(s.expenseCategories.invoiceCategory, k));
      const [rule] = await tx.select({ n }).from(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.category, k));
      const used = [inv.n ? `${inv.n} fatura` : null, exp.n ? "bağlı bir Aylık harcamalar kategorisi" : null, rule.n ? `${rule.n} Paraşüt kuralı` : null].filter(Boolean);
      if (used.length) throw new UserError(`“${cat.name}” kategorisinde ${used.join(", ")} var; silmek yerine pasif yapın (geçmiş aylar korunur)`);
      await tx.delete(s.invoiceCategories).where(eq(s.invoiceCategories.key, k));
      return cat.name;
    });
    await logActivity(me, "Fatura kategorisi silindi", name, { branchId: null });
    refresh();
    return null;
  });
}
