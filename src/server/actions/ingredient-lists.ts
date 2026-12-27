"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { ayarListesiMetin } from "@/lib/ayar-listesi-metin";
import { dilli, hataKaydet, ikiDilde, zMetin } from "@/lib/dil/hata";
import { builtInReason, canDeactivateListItem, INGREDIENT_LIST_KINDS, ingredientListNameIssue, type IngredientListKind } from "@/lib/ingredient-lists";
import { adoptedValue, cleanListName, firstNameOwner, foldListName, isWholeList, listIndex, orderChanged, repeatedName, sameList, type NamedItem } from "@/lib/named-list";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { ingredientListColumn, ingredientListTable, ledgerGroups, lockIngredientListForChange, unlistedRecordValues } from "@/server/ingredient-lists";
import { writeNamedList } from "@/server/named-list";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ayarlar › Hammadde kategorileri ve Sayım grupları (P6b; docs/AYARLAR.md): ekleme, ad değiştirme, sıralama, pasife alma ve
 * kullanılmayanı silme. Hammaddedeki değer (`key`) hiçbir eylemde değişmez: ad değişince hammaddeler aynı satırda kalır.
 */

/** Ekrana giden retler ayar-listesi-metin.ts'te. dil-sabit-blok: işlem geçmişi, kaydedenin dili ne olursa olsun Türkçe */
const LOG: Record<IngredientListKind, { changed: string; added: string; deleted: string }> = {
  kategori: { changed: "Hammadde kategorileri güncellendi", added: "Hammadde kategorisi eklendi", deleted: "Hammadde kategorisi silindi" },
  "sayim-grubu": { changed: "Sayım grupları güncellendi", added: "Sayım grubu eklendi", deleted: "Sayım grubu silindi" },
};
/** Listenin katalogdaki adı */
const TUR = { kategori: "kategori", "sayim-grubu": "grup" } as const satisfies Record<IngredientListKind, string>;
const ret = (f: (m: (typeof ayarListesiMetin)["tr"]) => string) => new UserError(dilli(ayarListesiMetin, f));

const zKind = z.enum(INGREDIENT_LIST_KINDS);
/** Satır: `key` boşsa yeni; anahtarı yazılan addır */
const rowSchema = z.object({ key: z.string().min(1).nullable(), name: z.string({ message: zMetin(ayarListesiMetin, (m) => m.ad.satirda) }), active: z.boolean() });
export type IngredientListInput = z.input<typeof rowSchema>;

/** Form bayat: sayfa kendiliğinden yenilenir, formda yazılanlar durur (list-rows.ts) */
const staleList = (kind: IngredientListKind) => {
  refresh();
  return ret((m) => m.bayat[TUR[kind]]);
};
/** Formun dayandığı liste: düzenlemeye başlarken (ya da sunucudan son gelen listede) sıra, ad ve aktiflik */
const seenSchema = z.array(z.object({ key: z.string(), name: z.string(), active: z.boolean() }), { message: zMetin(ayarListesiMetin, (m) => m.bayat.sayfa) });
export type IngredientListSeen = z.input<typeof seenSchema>;

/**
 * Bütün liste tek kayıtta: sıra satırların sırasıdır, anahtarsız satır yenidir. `seen` formun dayandığı listedir: bu arada
 * başkası ad, aktiflik, sıra değiştirdiyse ya da satır ekleyip sildiyse kayıt reddedilir (form bütün listeyi yazar, başkasının
 * değişikliğini sessizce geri alırdı). Dönen: kayıttan sonraki liste; form sayfanın yenilenmesini beklemeden ona dayanır
 */
export async function saveIngredientList(kind: IngredientListKind, rows: IngredientListInput[], seen: IngredientListSeen) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const k = zKind.parse(kind);
    const tur = TUR[k];
    const data = z
      .array(
        rowSchema.transform((r, ctx) => {
          const issue = ingredientListNameIssue(k, r.name, "tr");
          if (issue) ctx.addIssue({ code: "custom", message: hataKaydet({ tr: issue, en: ingredientListNameIssue(k, r.name, "en") ?? issue }) });
          return { ...r, name: cleanListName(r.name) };
        }),
      )
      .min(1)
      .max(200)
      .parse(rows);
    const base = seenSchema.parse(seen);
    const { list, log } = await getDb().transaction(async (tx): Promise<{ list: NamedItem[]; log: { action: string; detail: string } | null }> => {
      const before = await lockIngredientListForChange(tx, k);
      const byKey = listIndex(before);
      if (!sameList(base, before)) throw staleList(k);
      if (!isWholeList(data.flatMap((r) => (r.key === null ? [] : [r.key])), before)) throw staleList(k);
      const twice = repeatedName(data.map((r) => r.name));
      if (twice !== undefined) throw ret((m) => m.ikiKez[tur](twice));
      // Listede olmayan eski değer ekranda kendi adıyla durur: başka satır onun adını almasın, yeni satır onu üstlensin
      const records = await unlistedRecordValues(tx, k, before);

      const changes: string[] = [];
      const added: string[] = [];
      const next = data.map((r, i) => {
        const was = r.key === null ? null : byKey.get(r.key)!;
        const f = foldListName(r.name);
        const owner = firstNameOwner(before, was, r.name);
        if (owner) throw ret((m) => m.ilkAdi[tur](r.name, owner.name));
        if (!was) {
          added.push(r.name);
          return { key: adoptedValue(records, r.name) ?? r.name, name: r.name, active: r.active, sortOrder: i + 1 };
        }
        if (was.name !== r.name && foldListName(was.key) !== f && records.has(f)) throw ret((m) => m.eskiKayit[tur](r.name));
        if (!r.active && was.active && !canDeactivateListItem(k, was.key)) throw new UserError(ikiDilde((dil) => ayarListesiMetin(dil).pasifOlmaz(r.name, `${builtInReason(k, was.key, dil)}`)));
        if (was.name !== r.name) changes.push(`“${was.name}” → “${r.name}”`);
        if (was.active !== r.active) changes.push(`“${r.name}” ${r.active ? "yeniden aktif" : "pasif"}`); // dil-sabit: işlem geçmişi
        return { key: was.key, name: r.name, active: r.active, sortOrder: i + 1 };
      });
      if (orderChanged(before, next)) changes.push("sıra değişti"); // dil-sabit: işlem geçmişi
      if (!changes.length && !added.length) return { list: before, log: null };

      const table = ingredientListTable(k);
      await writeNamedList(tx, table, before, next, (r) => tx.insert(table).values(r));
      return {
        list: next.map(({ key, name, active }) => ({ key, name, active })),
        log: changes.length
          ? { action: LOG[k].changed, detail: [...changes, ...added.map((a) => `eklendi: ${a}`)].join(" · ") } // dil-sabit: işlem geçmişi
          : { action: LOG[k].added, detail: added.join(", ") },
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
 * Hiçbir hammaddede (sayım grubunda stok defterinin geçmiş dönemlerinde de) kullanılmayan satır silinir; kullanılan pasif
 * yapılır. Kodun anahtarıyla özel davrandığı satır da silinmez
 */
export async function deleteIngredientListItem(kind: IngredientListKind, key: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const k = zKind.parse(kind);
    const value = z.string().min(1).parse(key);
    const name = await getDb().transaction(async (tx) => {
      const item = (await lockIngredientListForChange(tx, k)).find((c) => c.key === value);
      if (!item) throw ret((m) => m.yok[TUR[k]]);
      if (builtInReason(k, value, "tr")) throw new UserError(ikiDilde((dil) => ayarListesiMetin(dil).silinemez(item.name, `${builtInReason(k, value, dil)}`, canDeactivateListItem(k, value))));
      const [used] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(s.ingredients).where(eq(ingredientListColumn(k), value));
      if (used.n) throw ret((m) => m.kullaniliyor[TUR[k]](item.name, used.n));
      if (k === "sayim-grubu" && (await ledgerGroups(tx)).includes(value)) throw ret((m) => m.kullaniliyor.donem(item.name));
      const table = ingredientListTable(k);
      await tx.delete(table).where(eq(table.key, value));
      return item.name;
    });
    await logActivity(me, LOG[k].deleted, name, { branchId: null });
    refresh();
    return null;
  });
}
