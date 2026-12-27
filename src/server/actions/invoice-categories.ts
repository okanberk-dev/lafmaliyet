"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { DELETED_BILLS_KEY } from "@/app/panel/faturalar/rules";
import { ayarListesiMetin } from "@/lib/ayar-listesi-metin";
import { dilli, hataKaydet, ikiDilde, zMetin } from "@/lib/dil/hata";
import {
  canDeactivateCategory,
  categoryNameIssue,
  cleanCategoryName,
  foldCategoryName,
  INVOICE_CATEGORY_ROLE_LABEL,
  invoiceCategoryRoleLabel,
  isBuiltInCategory,
  NEW_CATEGORY_ROLES,
  type InvoiceCategory,
  type InvoiceCategoryRole,
} from "@/lib/invoice-categories";
import { adoptedValue, firstNameOwner, isWholeList, orderChanged, repeatedName, sameList, unlistedByName, type UnlistedValues } from "@/lib/named-list";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { lockInvoiceCategoriesForChange } from "@/server/invoice-categories";
import { writeNamedList, type Tx } from "@/server/named-list";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ayarlar › Fatura kategorileri (P6a; docs/PARASUT.md › 4a): ekleme, ad değiştirme, sıralama, pasife alma ve kullanılmayanı
 * silme. Kayıtlardaki değer (`key`) hiçbir eylemde değişmez: ad değişince eski faturalar raporda aynı satırda kalır.
 * Var olan kategorinin rolü de değişmez (geçmiş ayların gelir-gideri oynamasın); formdan gelse de yok sayılır.
 */

const ret = (f: (m: (typeof ayarListesiMetin)["tr"]) => string) => new UserError(dilli(ayarListesiMetin, f));

const zName = z.string({ message: hataKaydet(ikiDilde((dil) => categoryNameIssue("", dil)!)) }).transform((v, ctx) => {
  const issue = categoryNameIssue(v, "tr");
  if (issue) ctx.addIssue({ code: "custom", message: hataKaydet({ tr: issue, en: categoryNameIssue(v, "en") ?? issue }) });
  return cleanCategoryName(v);
});
const rowSchema = z.object({
  /** Boş: yeni kategori; anahtarı yazılan addır */
  key: z.string().min(1).nullable(),
  name: zName,
  role: z.enum(NEW_CATEGORY_ROLES as [InvoiceCategoryRole, ...InvoiceCategoryRole[]], { message: zMetin(ayarListesiMetin, (m) => m.yerSecin) }).nullable(),
  active: z.boolean(),
});
export type InvoiceCategoryInput = z.input<typeof rowSchema>;

/** Form bayat: sayfa kendiliğinden yenilenir, formda yazılanlar durur (invoice-category-rows.ts) */
const staleList = () => {
  refresh();
  return ret((m) => m.bayat.kategori);
};
/** Dayandığı listeyi göndermeyen sayfa (eski sürüm) */
const STALE_PAGE = zMetin(ayarListesiMetin, (m) => m.bayat.kategoriSayfasi);
/** Formun dayandığı liste: düzenlemeye başlarken (ya da sunucudan son gelen listede) sıra, ad ve aktiflik */
const seenSchema = z.array(z.object({ key: z.string(), name: z.string(), active: z.boolean() }), { message: STALE_PAGE });
export type InvoiceCategorySeen = z.input<typeof seenSchema>;

/**
 * Listede olmayan kategori değerleri, sade adıyla: `records` kayıtlarda duranlar (faturalar, Aylık harcamalar'ın bağları,
 * Paraşüt kuralları; gider sayılıyorlar), `copies` yalnız silinen Paraşüt faturalarının geri alınabilir kopyalarında duranlar
 * (hiçbir toplama girmiyorlar)
 */
async function unlistedValues(tx: Tx, listed: ReadonlyMap<string, unknown>): Promise<{ records: UnlistedValues; copies: UnlistedValues }> {
  const invoices = await tx.selectDistinct({ v: s.invoices.category }).from(s.invoices);
  const links = await tx.selectDistinct({ v: s.expenseCategories.invoiceCategory }).from(s.expenseCategories);
  const rules = await tx.selectDistinct({ v: s.parasutCategoryRules.category }).from(s.parasutCategoryRules);
  const [state] = await tx.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, DELETED_BILLS_KEY)).limit(1);
  const deleted = Array.isArray(state?.value) ? (state.value as { row?: { category?: unknown } | null }[]).map((e) => ({ v: e?.row?.category })) : [];
  const byName = (rows: { v: unknown }[]) => unlistedByName(rows.map((r) => r.v), (v) => listed.has(v));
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
    const me = await requireAdmin("isletme");
    const data = z.array(rowSchema).min(1).max(200).parse(rows);
    const base = seenSchema.parse(seen);
    const { list, log } = await getDb().transaction(async (tx): Promise<{ list: InvoiceCategory[]; log: { action: string; detail: string } | null }> => {
      const before = await lockInvoiceCategoriesForChange(tx);
      const byKey = new Map(before.map((c) => [c.key, c]));
      if (!sameList(base, before)) throw staleList();
      if (!isWholeList(data.flatMap((r) => (r.key === null ? [] : [r.key])), before)) throw staleList();

      const twice = repeatedName(data.map((r) => r.name));
      if (twice !== undefined) throw ret((m) => m.ikiKez.kategori(twice));
      // Listede olmayan eski değer raporda kendi adıyla durur: başka kategori onun adını almasın
      const { records, copies } = await unlistedValues(tx, byKey);

      const changes: string[] = [];
      const added: string[] = [];
      const next = data.map((r, i) => {
        const was = r.key === null ? null : byKey.get(r.key)!;
        const f = foldCategoryName(r.name);
        const owner = firstNameOwner(before, was, r.name);
        if (owner) throw ret((m) => m.ilkAdi.kategori(r.name, owner.name));
        if (was) {
          if (was.name !== r.name && foldCategoryName(was.key) !== f) {
            if (records.has(f)) throw ret((m) => m.eskiKayit.fatura(r.name));
            if (copies.has(f)) throw ret((m) => m.eskiKayit.silinenFatura(r.name));
          }
          if (!r.active && was.active && !canDeactivateCategory(was.key)) throw ret((m) => m.pasifOlmazFatura(r.name));
          if (was.name !== r.name) changes.push(`“${was.name}” → “${r.name}”`);
          if (was.active !== r.active) changes.push(`“${r.name}” ${r.active ? "yeniden aktif" : "pasif"}`); // dil-sabit: işlem geçmişi
          return { key: was.key, name: r.name, role: was.role, active: r.active, sortOrder: i + 1 };
        }
        if (!r.role) throw ret((m) => m.yerSecin);
        // Bu adla kayıtlı eski değer varsa yeni kategori onu üstlenir; o kayıtlar bugüne kadar gider sayıldı, yeri değişmesin.
        // Yalnız silinmiş faturanın kopyasındaysa yer serbest: hiçbir toplamda değil, "geri al" yeniden çalışsın diye üstlenilir
        const old = adoptedValue(records, r.name);
        if (old !== undefined && r.role !== "gider") throw new UserError(ikiDilde((dil) => ayarListesiMetin(dil).giderSayiliyor(r.name, invoiceCategoryRoleLabel("gider", dil))));
        // dil-sabit: işlem geçmişi; yer Türkçe adıyla
        added.push(`${r.name} (${INVOICE_CATEGORY_ROLE_LABEL[r.role]})`);
        return { key: old ?? adoptedValue(copies, r.name) ?? r.name, name: r.name, role: r.role, active: r.active, sortOrder: i + 1 };
      });
      if (orderChanged(before, next)) changes.push("sıra değişti"); // dil-sabit: işlem geçmişi
      if (!changes.length && !added.length) return { list: before, log: null };

      await writeNamedList(tx, s.invoiceCategories, before, next, (r) => tx.insert(s.invoiceCategories).values(r));
      return {
        list: next.map(({ key, name, role, active }) => ({ key, name, role, active })),
        log: changes.length
          ? // dil-sabit: işlem geçmişi
            { action: "Fatura kategorileri güncellendi", detail: [...changes, ...added.map((a) => `eklendi: ${a}`)].join(" · ") }
          : { action: "Fatura kategorisi eklendi", detail: added.join(", ") }, // dil-sabit: işlem geçmişi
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
    const me = await requireAdmin("isletme");
    const k = z.string().min(1).parse(key);
    const name = await getDb().transaction(async (tx) => {
      const cat = (await lockInvoiceCategoriesForChange(tx)).find((c) => c.key === k);
      if (!cat) throw ret((m) => m.yok.kategori);
      if (isBuiltInCategory(k)) throw ret((m) => m.silinemezFatura(cat.name, canDeactivateCategory(k)));
      const n = sql<number>`count(*)`.mapWith(Number);
      const [inv] = await tx.select({ n }).from(s.invoices).where(eq(s.invoices.category, k));
      const [exp] = await tx.select({ n }).from(s.expenseCategories).where(eq(s.expenseCategories.invoiceCategory, k));
      const [rule] = await tx.select({ n }).from(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.category, k));
      if (inv.n || exp.n || rule.n) {
        throw ret((m) => {
          const neler = [inv.n ? m.kullanan.fatura(inv.n) : null, exp.n ? m.kullanan.harcama : null, rule.n ? m.kullanan.kural(rule.n) : null];
          return m.kullaniliyor.fatura(cat.name, neler.filter(Boolean).join(", "));
        });
      }
      await tx.delete(s.invoiceCategories).where(eq(s.invoiceCategories.key, k));
      return cat.name;
    });
    await logActivity(me, "Fatura kategorisi silindi", name, { branchId: null });
    refresh();
    return null;
  });
}
