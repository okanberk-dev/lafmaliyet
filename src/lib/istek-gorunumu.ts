import { cashOutOpLabel, cashOutRequestTitle, photoRemovalTitle, type CashOutOp, type RemovablePhotoKind } from "./cash-out-requests";
import type { Dil } from "./dil";
import { geriOku } from "./dil/geri-oku";
import { asilposKanitiMetin, istekBaslikMetin, istekNotuMetin, zBosluguMetin } from "./istek-notu-metin";
import { kasaRaporuMetin } from "./kasa-raporu-metin";
import { istekTuruMetin } from "./personel-istek-metin";
import { photoKindLabel } from "./photo-rules";
import { dayMonthTR } from "./reminders";
import type { StaffRequestKind, StaffRequestStatus } from "./staff-requests";

/*
 * Personelin kendi isteğinin ekrandaki metni (İsteklerim, Kapalı gün bildirimlerim, geç rapor): başlık ve sistemin notu
 * veritabanında Türkçe durur (zil, işlem geçmişi, eski kayıtlar), okuyanın dilinde burada kurulur. İstek yükü okunmaz:
 * tür ve gün yeter, kasadan çıkanın işi ve fotoğrafın türü saklanan başlıktan bulunur. Test: tests/dil-istek-gorunumu.test.ts.
 */

const ISLEMLER: readonly CashOutOp[] = ["ekle", "duzelt", "sil"];
const FOTOGRAFLAR: readonly RemovablePhotoKind[] = ["kasa-z", "kasa-pos", "kasa-okc"];

/** İsteğin başlığı: Türkçede saklanan başlık, İngilizcede tür ve gün */
export function istekBasligi(r: { kind: StaffRequestKind; title: string; day: string | null }, dil: Dil): string {
  if (dil === "tr") return r.title;
  const m = istekBaslikMetin(dil);
  let ad = istekTuruMetin(dil)[r.kind];
  if (r.day && r.kind === "kasa-cikan") {
    const op = ISLEMLER.find((o) => cashOutRequestTitle(o, r.day!) === r.title);
    if (op) ad = m.kasadanCikan(cashOutOpLabel(dil)[op]);
  }
  if (r.day && r.kind === "foto-kaldir") {
    const tur = FOTOGRAFLAR.find((k) => photoRemovalTitle(k, r.day!) === r.title);
    if (tur) ad = m.fotograf(photoKindLabel(dil)[tur]);
  }
  return r.day ? `${ad} · ${dayMonthTR(r.day, dil)}` : ad;
}

const ANAHTAR = new Map(Object.entries(istekNotuMetin.tr).map(([k, v]) => [v, k as keyof typeof istekNotuMetin.tr]));
const KANIT = /^AsilPOS gün sonu geldi \(Z (.*?)(?: · (\d+) fiş)?\)$/;

/** Saklanan gün ("19 Aralık") okuyanın dilinde; tanınmayan yazım null */
export function gunAyi(metin: string, dil: Dil): string | null {
  const gun = String(Number.parseInt(metin, 10)).padStart(2, "0");
  for (let ay = 1; ay <= 12; ay++) {
    const d = `2000-${String(ay).padStart(2, "0")}-${gun}`;
    if (dayMonthTR(d) === metin) return dayMonthTR(d, dil);
  }
  return null;
}

/** Z boşluğunun cümlesi (zGapOf): iki Z no, iki gün ve boşluk saklanan cümleden okunur; tanınmayan yazım null */
export function zBoslukCumlesi(cumle: string, dil: Dil): string | null {
  const p = geriOku(kasaRaporuMetin.tr.closedDays.zNoIleArasinda, cumle);
  const [once, sonra] = p ? [gunAyi(p[1], dil), gunAyi(p[3], dil)] : [null, null];
  return p && once && sonra ? kasaRaporuMetin(dil).closedDays.zNoIleArasinda(p[0], once, p[2], sonra, p[4]) : null;
}

/** Z boşluğunun notu */
function zBoslugu(not: string, dil: Dil): string | null {
  const [cumle] = geriOku(zBosluguMetin.tr.kalkti, not) ?? [];
  const cevrilen = cumle === undefined ? null : zBoslukCumlesi(cumle, dil);
  return cevrilen && zBosluguMetin(dil).kalkti(cevrilen);
}

/** Sistemin yazdığı not okuyanın dilinde; sistemin cümlesi değilse null */
export function sistemNotu(not: string, dil: Dil): string | null {
  const k = ANAHTAR.get(not);
  if (k) return istekNotuMetin(dil)[k];
  const z = KANIT.exec(not);
  return z ? asilposKanitiMetin(dil).geldi(z[1], Number(z[2] ?? 0)) : zBoslugu(not, dil);
}

/** Sistemin notu okuyanın dilinde; tanınmayan not (yöneticinin elle yazdığı) olduğu gibi */
export const istekNotu = (not: string, dil: Dil): string => (dil === "tr" ? not : (sistemNotu(not, dil) ?? not));

/** Karar yöneticinin mi: onayın ve reddin notunu yönetici yazar, çevrilmez; ötekilerin notu sistemin */
export const kararNotu = (status: StaffRequestStatus): boolean => status === "approved" || status === "rejected";

/** İsteğin altındaki not: yöneticininki yazıldığı gibi, sisteminki okuyanın dilinde */
export const istekNotuMetni = (r: { status: StaffRequestStatus; reviewNote: string }, dil: Dil): string => (kararNotu(r.status) ? r.reviewNote : istekNotu(r.reviewNote, dil));
