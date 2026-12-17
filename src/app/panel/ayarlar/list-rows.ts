import { cleanListName, type NamedItem } from "@/lib/named-list";

/**
 * Ayarlar'da düzenlenen listelerin (fatura kategorileri, hammadde kategorileri, sayım grupları) form satırları: hepsi tek
 * Kaydet'le yazılan ad, sıra ve aktif/pasif (saf; list-editor.tsx kullanır)
 */

/** Satır: kayıtlıysa `saved`, yeni eklendiyse boş; `id` yalnız ekranın anahtarı */
export interface ListRow<T extends NamedItem = NamedItem> {
  id: string;
  saved: T | null;
  name: string;
  active: boolean;
}

/** Formun durumu: dayandığı liste (kaydederken sunucuya da gider) ve ekrandaki satırlar */
export interface ListForm<T extends NamedItem, R extends ListRow<T>> {
  items: readonly T[];
  rows: readonly R[];
}

/** Ad değişti mi: sunucunun temizlediği hâliyle (sondaki boşluk, çift boşluk, görünmeyen karakter değişiklik değildir) */
export const nameChanged = (r: ListRow) => !r.saved || cleanListName(r.name) !== r.saved.name;
const rowChanged = (r: ListRow) => nameChanged(r) || r.active !== r.saved!.active;
export const rowsDirty = (rows: readonly ListRow[], items: readonly NamedItem[]): boolean =>
  rows.length !== items.length || rows.some((r, i) => rowChanged(r) || r.saved!.key !== items[i].key);

/** Satırın değişmeyen kimliği: kayıtlıysa listedeki anahtarı, değilse ekranın anahtarı */
const keyOf = (r: ListRow) => r.saved?.key ?? r.id;

/** Form işlemleri; düzenleyici (list-editor.tsx) yalnız bunları kullanır */
export interface ListFormOps<T extends NamedItem, R extends ListRow<T>, L extends NamedItem> {
  mergeRows: (rows: readonly R[], prev: readonly R[], items: readonly T[]) => R[];
  formOf: (items: readonly T[]) => ListForm<T, R>;
  syncForm: (f: ListForm<T, R>, items: readonly T[]) => ListForm<T, R>;
  savedForm: (f: ListForm<T, R>, sent: readonly R[], list: readonly L[]) => ListForm<T, R>;
  removedForm: (f: ListForm<T, R>, key: string) => ListForm<T, R>;
}

/**
 * Bir listenin form işlemleri. `rowOf`: kayıtlı satırın formdaki hâli; `fresh`: kaydın döndürdüğü ama sayfada henüz olmayan
 * satır (kullanım sayıları sıfır, sayfayla gelir)
 */
export function listFormOps<T extends NamedItem, R extends ListRow<T>, L extends NamedItem>(rowOf: (item: T) => R, fresh: (item: L) => T): ListFormOps<T, R, L> {
  /**
   * Sunucudan liste gelince yalnız kullanıcının `prev`den sonra yaptığını korur: o hâlden farklı olmayan ad, aktiflik ve sıra
   * sunucudaki yeni değeri alır (başkasının değişikliği kaydederken geri alınmasın). Kaydedilen yeni satır anahtarını alır,
   * silinen düşer. `prev`: sayfa yenilenince formun dayandığı listenin satırları, kayıt dönünce GÖNDERİLEN satırlar (kayıt
   * sürerken ilk hâline döndürülen değer de bir değişikliktir, uyarısız silinmesin)
   */
  function mergeRows(rows: readonly R[], prev: readonly R[], items: readonly T[]): R[] {
    const byKey = new Map(items.map((c) => [c.key, c]));
    const before = new Map(prev.map((r) => [keyOf(r), r]));
    const taken = new Set(rows.flatMap((r) => (r.saved && byKey.has(r.saved.key) ? [r.saved.key] : [])));
    const out: R[] = [];
    for (const r of rows) {
      const was = before.get(keyOf(r));
      const name = cleanListName(r.name);
      // Yeni satırın kaydı gönderilen adla aranır: ad o arada yeniden değiştirilmiş olabilir
      const wasName = cleanListName((was ?? r).name);
      const item = r.saved ? byKey.get(r.saved.key) : items.find((c) => !taken.has(c.key) && c.name === wasName);
      if (item) {
        taken.add(item.key);
        out.push({
          ...r,
          ...rowOf(item),
          id: r.id,
          name: name !== wasName && name !== item.name ? r.name : item.name,
          active: was && r.active === was.active ? item.active : r.active,
        });
      } else if (!r.saved) out.push(r);
    }
    for (const c of items) if (!taken.has(c.key)) out.push(rowOf(c));
    // Sıraya dokunulmadıysa (yeni satırlar sonda) sunucunun sırası; dokunulduysa kullanıcınınki
    const held = new Set(rows.map(keyOf));
    const moved = prev.filter((r) => held.has(keyOf(r))).some((r, i) => keyOf(rows[i]) !== keyOf(r));
    if (moved) return out;
    const at = new Map(items.map((c, i) => [c.key, i]));
    const place = (r: R) => (r.saved ? at.get(r.saved.key)! : items.length);
    return out.sort((a, b) => place(a) - place(b));
  }

  return {
    mergeRows,
    formOf: (items) => ({ items, rows: items.map(rowOf) }),
    /** Sayfa yeni listeyle geldi */
    syncForm: (f, items) => ({ items, rows: mergeRows(f.rows, f.items.map(rowOf), items) }),
    /**
     * Kayıt döndü: form kaydedilen listeye hemen dayanır. Eylemin sonucu sayfanın yeni hâlinden önce gelir (aradaki süre
     * sayfanın en yavaş kartı kadar uzar); eski listeye dayanan ikinci kayıt "siz düzenlerken değişti" diye reddedilirdi.
     * Kullanım sayıları sayfayla gelir, o zamana dek eskisi (yeni satırda sıfır; kullanılanın silinmesini sunucu da durdurur)
     */
    savedForm: (f, sent, list) => {
      const known = new Map(f.items.map((c) => [c.key, c]));
      const items = list.map((c): T => {
        const was = known.get(c.key);
        return was ? { ...was, ...c } : fresh(c);
      });
      return { items, rows: mergeRows(f.rows, sent, items) };
    },
    /** Satır silindi: dayanılan listeden de düşer (sayfa yenilenmeden yapılan kayıt reddedilmesin) */
    removedForm: (f, key) => ({ items: f.items.filter((c) => c.key !== key), rows: f.rows.filter((r) => r.saved?.key !== key) }),
  };
}
