/**
 * Mal girişi formunun bu cihazdaki taslağı (docs/STOK-DEFTERI.md › Mal girişi › Yarım kalan mal girişi). Personel gelen
 * malı telefonda satır satır yazarken (10-20 kalem) telefon kilitlenir, başka uygulamaya geçer ya da sayfa yenilenirse
 * yazılanlar React durumunda kayboluyordu. Kasa raporunun (src/lib/cash-draft.ts) ve stok sayımının deseni: yazılanlar
 * localStorage'a yazılır, form açılınca "Geri yükle" bandı çıkar. Saf: tests/stok-defteri-mal-girisi.test.ts
 *
 * - **Anahtar kişi + şube + iş günü:** ortak telefonda bir kişinin taslağı ötekine, bir şubeninki öbür şubeye, dünkü
 *   bugüne önerilmez. İçerikte de üçü yazılır; okuma üçünü de denetler.
 * - **Yalnız mal girişi** tutar; düzeltme ve transfer taslak tutmaz.
 * - **Tutar taslağa hiç yazılmaz:** yöneticinin satıra yazdığı tutar alış tutarıdır (maliyet), ortak cihazın deposunda
 *   kalmaz. Yazım alanları tek tek seçer; satıra eklenmiş başka alan (tutar) JSON'a geçmez.
 * - **Gönderim anahtarı (clientKey) korunur:** yanıtı gelmeyen kayıttan sonra sayfa yenilenip taslak geri yüklenirse
 *   aynı anahtarla gider; sunucu "zaten yazılmıştı" der, mal iki kez yazılmaz.
 */
import { entryDayIssue, STOCK_ENTRY_MAX_LINES } from "./mal-girisi";
import type { Dil } from "@/lib/dil";
import { taslakDili, taslakDilIsareti, taslakMiktari } from "@/lib/dil/taslak-sayi";
import { defterMetin } from "./defter-metin";

const PREFIX = "laf:mal-girisi-taslak:";

/** Taslağın anahtarı: kişi (kullanıcı kimliği), şube ve iş günü */
export function entryDraftKey(o: { userId: number; branch: string; day: string }): string {
  return `${PREFIX}${o.userId}:${o.branch}:${o.day}`;
}

/** Taslağın satırı: formun metin kutuları (malzeme kimliği, miktar, birim); tutar yok */
export interface EntryDraftLine {
  ingredientId: string;
  qty: string;
  unit: string;
}

export interface EntryDraft {
  /** Yazan (kullanıcı kimliği) */
  userId: number;
  branch: string;
  /** İş günü (anahtarın günü) */
  day: string;
  /** Formun seçili günü (yönetici geçmiş gün seçebilir; personelde iş günü) */
  date: string;
  /** Dolu satırlar (malzeme ya da miktar yazılmış) */
  lines: EntryDraftLine[];
  supplier: string;
  note: string;
  /** Bağlı elle girilmiş fatura (yalnız yöneticinin formunda seçilir) */
  invoiceId: number | null;
  /** Formun gönderim anahtarı; okunamazsa null (geri yüklemede formunki kalır) */
  clientKey: string | null;
  /** Son yazılış (ISO) */
  at: string;
}

const SUPPLIER_MAX = 120;
const NOTE_MAX = 300;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const filled = (l: { ingredientId: string; qty: string }) => l.ingredientId !== "" || l.qty.trim() !== "";

/**
 * Formun hâlinden taslak (yazılacak bir şey yoksa null): yalnız mal girişinde; dolu satırlar, tedarikçi, not, bağlı fatura,
 * gönderim anahtarı. Satırın tutarı alınmaz. Fatura seçimi tek başına taslak açmaz (yeniden seçmesi kolay)
 */
export function entryDraftOf(form: {
  kind: string;
  userId: number;
  branch: string;
  day: string;
  date: string;
  lines: readonly { ingredientId: string; qty: string; unit: string }[];
  supplier: string;
  note: string;
  invoiceId: string;
  clientKey: string;
}): Omit<EntryDraft, "at"> | null {
  if (form.kind !== "giris") return null;
  const lines = form.lines.filter(filled).map((l) => ({ ingredientId: l.ingredientId, qty: l.qty, unit: l.unit }));
  if (!lines.length && !form.supplier.trim() && !form.note.trim()) return null;
  const invoiceId = /^\d+$/.test(form.invoiceId) ? Number(form.invoiceId) : null;
  return { userId: form.userId, branch: form.branch, day: form.day, date: form.date, lines, supplier: form.supplier, note: form.note, invoiceId, clientKey: form.clientKey };
}

/** Taslağın saklanan metni: alanlar tek tek seçilir (satıra eklenmiş tutar ya da başka alan geçmez) */
export function entryDraftJson(d: EntryDraft, dil: Dil = "tr"): string {
  return JSON.stringify({
    u: d.userId,
    s: d.branch,
    g: d.day,
    d: d.date,
    l: d.lines.map((l) => ({ i: l.ingredientId, q: l.qty, b: l.unit })),
    ted: d.supplier,
    not: d.note,
    f: d.invoiceId,
    k: d.clientKey,
    t: d.at,
    ...taslakDilIsareti(dil),
  });
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Taslağı okur ve doğrular. Başka kişinin, şubenin ya da iş gününün taslağı, okunamayan metin ve boş taslak null: yanlış
 * kişiye, şubeye ya da güne geri yüklenmez. Bozuk satır atılır; en çok bir kaydın satır sınırı kadar satır okunur.
 * `birim`: birimi seçilmemiş satırın malzemesine göre birimi (formun önerdiği)
 */
export function parseEntryDraft(json: string | null, expect: { userId: number; branch: string; day: string }, dil: Dil = "tr", birim: (ingredientId: string) => string = () => ""): EntryDraft | null {
  if (!json) return null;
  try {
    const o = JSON.parse(json) as unknown;
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const r = o as Record<string, unknown>;
    if (r.u !== expect.userId || r.s !== expect.branch || r.g !== expect.day) return null;
    const lines = (Array.isArray(r.l) ? r.l : [])
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
      .map((x) => ({ ingredientId: typeof x.i === "string" && /^\d+$/.test(x.i) ? x.i : "", qty: str(x.q, 32), unit: str(x.b, 12) }))
      .map((l) => ({ ...l, qty: taslakMiktari(l.qty, taslakDili(r.y), dil, l.unit || birim(l.ingredientId)) }))
      .filter(filled)
      .slice(0, STOCK_ENTRY_MAX_LINES);
    const supplier = str(r.ted, SUPPLIER_MAX);
    const note = str(r.not, NOTE_MAX);
    if (!lines.length && !supplier.trim() && !note.trim()) return null;
    return {
      userId: expect.userId,
      branch: expect.branch,
      day: expect.day,
      date: typeof r.d === "string" && DAY.test(r.d) ? r.d : expect.day,
      lines,
      supplier,
      note,
      invoiceId: Number.isInteger(r.f) && (r.f as number) > 0 ? (r.f as number) : null,
      clientKey: typeof r.k === "string" && r.k.length >= 8 && r.k.length <= 80 ? r.k : null,
      at: typeof r.t === "string" ? r.t : "",
    };
  } catch {
    return null;
  }
}

/**
 * Bayat taslakların anahtarları (temizlik; form açılınca): iş günü bugünden eski olan ya da anahtarı bozuk mal girişi
 * taslağı, kimin olursa olsun (artık hiçbir formda önerilmez). Öbür anahtarlara dokunulmaz
 */
export function staleEntryDraftKeys(keys: readonly string[], today: string): string[] {
  return keys.filter((k) => {
    if (!k.startsWith(PREFIX)) return false;
    const parts = k.slice(PREFIX.length).split(":");
    const day = parts[parts.length - 1];
    return parts.length < 3 || !/^\d+$/.test(parts[0]) || !DAY.test(day) || day < today;
  });
}

/** Geri yüklenecek form: düşen satırların sayısıyla */
export interface EntryDraftRestore {
  lines: EntryDraftLine[];
  /** Malzemesi artık listede olmadığı için gelmeyen satırlar */
  dropped: number;
  supplier: string;
  note: string;
  /** Yalnız yöneticide ve fatura hâlâ seçilebiliyorsa; yoksa null (formun seçimi kalır) */
  invoiceId: number | null;
  /** Yalnız yöneticide ve gün hâlâ yazılabiliyorsa; yoksa null (formun günü kalır) */
  date: string | null;
  clientKey: string | null;
}

/**
 * Taslaktan forma geri yüklenecekler: malzemesi artık listede olmayan (silinmiş, pasif) satır düşer ve sayılır; birim
 * malzemenin birimleri arasında yoksa boş kalır (form sayım birimini önerir). Fatura ve gün yalnız yöneticide, hâlâ
 * seçilebiliyorsa gelir. Geri yüklenecek bir şey kalmadıysa null
 */
export function restoreEntryDraft(
  draft: EntryDraft,
  o: { ingredients: ReadonlyMap<string, { units: readonly { unit: string }[] }>; invoices: readonly number[]; admin: boolean; today: string },
  dil: Dil = "tr",
): EntryDraftRestore | null {
  let dropped = 0;
  const lines: EntryDraftLine[] = [];
  for (const l of draft.lines) {
    if (l.ingredientId === "") {
      lines.push(l);
      continue;
    }
    const ing = o.ingredients.get(l.ingredientId);
    if (!ing) {
      dropped++;
      continue;
    }
    lines.push({ ...l, unit: ing.units.some((u) => u.unit === l.unit) ? l.unit : "" });
  }
  if (!lines.length && !draft.supplier.trim() && !draft.note.trim()) return null;
  const invoiceId = o.admin && draft.invoiceId !== null && o.invoices.includes(draft.invoiceId) ? draft.invoiceId : null;
  const date = o.admin && draft.date !== o.today && entryDayIssue(draft.date, o.today, undefined, dil) === null ? draft.date : null;
  return { lines, dropped, supplier: draft.supplier, note: draft.note, invoiceId, date, clientKey: draft.clientKey };
}

/** Geri yüklenmeyen satırların cümlesi (sonda nokta) */
export function droppedEntryLinesText(n: number, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return m.taslak.malzemesiArtikListedeOlmayan(n);
}

/** Bandın başlığı: geri yüklenecek dolu satır sayısıyla */
export function entryDraftTitle(lines: number, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return lines ? m.taslak.yarimKalanMalGirisi(lines) : m.taslak.yarimKalanMalGirisi2;
}

/** Taslağın tutmadığı tutarların cümlesi (yöneticiye; sonda nokta) */
export const entryDraftNoAmounts = (dil: Dil = "tr") => defterMetin(dil).taslak.tutarlarTaslaktaTutulmazGerekirse;
export const ENTRY_DRAFT_NO_AMOUNTS = entryDraftNoAmounts();

/**
 * Kayıt yapılmadan çıkış penceresinin metni: taslak bu cihazda duruyorsa kalır (yöneticinin yazdığı tutarlar hariç),
 * durmuyorsa (düzeltme, transfer, gizli pencere, dolu depolama) kaybolur
 */
export function entryLeaveText(kept: boolean, amounts = false, dil: Dil = "tr"): { description: string; confirmLabel: string; tone: "danger" | "primary" } {
  const m = defterMetin(dil);
  return kept
    ? {
        description: m.taslak.yazdiginizSatirlarHenuz(amounts ? ` ${entryDraftNoAmounts(dil)}` : ""),
        confirmLabel: m.taslak.sayfadanCik,
        tone: "primary",
      }
    : { description: m.taslak.yazdiginizSatirlarHenuz2, confirmLabel: m.taslak.kaydetmedenCik, tone: "danger" };
}

/**
 * Aynı gönderim anahtarıyla ikinci gönderimin bildirimi: sunucu ilk gönderimin satırlarını tutar, yenisini yazmaz. İlk
 * gönderimden sonra eklenen ya da değiştirilen satır varsa yazılmamıştır; kullanıcı listeden bakıp eksiği yeni giriş yazar
 */
export const repeatedEntryText = (dil: Dil = "tr") => defterMetin(dil).taslak.ayniMaliIkinciKez;
export const REPEATED_ENTRY_TEXT = repeatedEntryText();
