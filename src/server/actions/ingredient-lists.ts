"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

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

const TEXT: Record<
  IngredientListKind,
  { list: string; each: string; missing: string; log: { changed: string; added: string; deleted: string }; inUse: (name: string, n: number) => string; oldRecords: (name: string) => string; firstName: (name: string, owner: string) => string }
> = {
  kategori: {
    list: "Kategori listesi",
    each: "her kategorinin adı farklı olmalı",
    missing: "Kategori bulunamadı; sayfayı yenileyin",
    log: { changed: "Hammadde kategorileri güncellendi", added: "Hammadde kategorisi eklendi", deleted: "Hammadde kategorisi silindi" },
    inUse: (name, n) => `“${name}” kategorisinde ${n} hammadde var; silmek yerine pasif yapın`,
    oldRecords: (name) => `“${name}” adıyla kayıtlı hammaddeler var; başka bir ad yazın`,
    firstName: (name, owner) => `“${name}”, “${owner}” kategorisinin ilk adı; başka bir ad yazın`,
  },
  "sayim-grubu": {
    list: "Sayım grubu listesi",
    each: "her grubun adı farklı olmalı",
    missing: "Sayım grubu bulunamadı; sayfayı yenileyin",
    log: { changed: "Sayım grupları güncellendi", added: "Sayım grubu eklendi", deleted: "Sayım grubu silindi" },
    inUse: (name, n) => `“${name}” grubunda ${n} hammadde var; silmek yerine pasif yapın`,
    oldRecords: (name) => `“${name}” adıyla kayıtlı hammadde ya da eski sayım var; başka bir ad yazın`,
    firstName: (name, owner) => `“${name}”, “${owner}” grubunun ilk adı; başka bir ad yazın`,
  },
};

const zKind = z.enum(INGREDIENT_LIST_KINDS);
/** Satır: `key` boşsa yeni; anahtarı yazılan addır */
const rowSchema = z.object({ key: z.string().min(1).nullable(), name: z.string({ message: "Ad gerekli" }), active: z.boolean() });
export type IngredientListInput = z.input<typeof rowSchema>;

/** Form bayat: sayfa kendiliğinden yenilenir, formda yazılanlar durur (list-rows.ts) */
const staleList = (kind: IngredientListKind) => {
  refresh();
  return new UserError(`${TEXT[kind].list} siz düzenlerken değişti. Güncel liste yükleniyor, yazdıklarınız duruyor; kontrol edip yeniden kaydedin`);
};
/** Formun dayandığı liste: düzenlemeye başlarken (ya da sunucudan son gelen listede) sıra, ad ve aktiflik */
const seenSchema = z.array(z.object({ key: z.string(), name: z.string(), active: z.boolean() }), { message: "Liste siz düzenlerken değişti; sayfayı yenileyip yeniden deneyin" });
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
    const text = TEXT[k];
    const data = z
      .array(
        rowSchema.transform((r, ctx) => {
          const issue = ingredientListNameIssue(k, r.name);
          if (issue) ctx.addIssue({ code: "custom", message: issue });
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
      if (twice !== undefined) throw new UserError(`“${twice}” iki kez yazılmış; ${text.each}`);
      // Listede olmayan eski değer ekranda kendi adıyla durur: başka satır onun adını almasın, yeni satır onu üstlensin
      const records = await unlistedRecordValues(tx, k, before);

      const changes: string[] = [];
      const added: string[] = [];
      const next = data.map((r, i) => {
        const was = r.key === null ? null : byKey.get(r.key)!;
        const f = foldListName(r.name);
        const owner = firstNameOwner(before, was, r.name);
        if (owner) throw new UserError(text.firstName(r.name, owner.name));
        if (!was) {
          added.push(r.name);
          return { key: adoptedValue(records, r.name) ?? r.name, name: r.name, active: r.active, sortOrder: i + 1 };
        }
        if (was.name !== r.name && foldListName(was.key) !== f && records.has(f)) throw new UserError(text.oldRecords(r.name));
        if (!r.active && was.active && !canDeactivateListItem(k, was.key)) throw new UserError(`“${r.name}” pasife alınamaz. ${builtInReason(k, was.key)}`);
        if (was.name !== r.name) changes.push(`“${was.name}” → “${r.name}”`);
        if (was.active !== r.active) changes.push(`“${r.name}” ${r.active ? "yeniden aktif" : "pasif"}`);
        return { key: was.key, name: r.name, active: r.active, sortOrder: i + 1 };
      });
      if (orderChanged(before, next)) changes.push("sıra değişti");
      if (!changes.length && !added.length) return { list: before, log: null };

      const table = ingredientListTable(k);
      await writeNamedList(tx, table, before, next, (r) => tx.insert(table).values(r));
      return {
        list: next.map(({ key, name, active }) => ({ key, name, active })),
        log: changes.length
          ? { action: text.log.changed, detail: [...changes, ...added.map((a) => `eklendi: ${a}`)].join(" · ") }
          : { action: text.log.added, detail: added.join(", ") },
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
    const text = TEXT[k];
    const name = await getDb().transaction(async (tx) => {
      const item = (await lockIngredientListForChange(tx, k)).find((c) => c.key === value);
      if (!item) throw new UserError(text.missing);
      const reason = builtInReason(k, value);
      if (reason) throw new UserError(`“${item.name}” silinemez. ${reason}${canDeactivateListItem(k, value) ? "; kullanmıyorsanız pasif yapın" : ""}`);
      const [used] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(s.ingredients).where(eq(ingredientListColumn(k), value));
      if (used.n) throw new UserError(text.inUse(item.name, used.n));
      if (k === "sayim-grubu" && (await ledgerGroups(tx)).includes(value)) throw new UserError(`“${item.name}” grubu geçmiş stok dönemlerinde duruyor; silmek yerine pasif yapın`);
      const table = ingredientListTable(k);
      await tx.delete(table).where(eq(table.key, value));
      return item.name;
    });
    await logActivity(me, text.log.deleted, name, { branchId: null });
    refresh();
    return null;
  });
}
