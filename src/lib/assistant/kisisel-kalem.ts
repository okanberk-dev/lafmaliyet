/*
 * Bir kişinin ücretini gösterebilecek kalemler (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici), saf. Asistan bir kişinin ücretini
 * şubelerle sınırlı yöneticiye söylemez: ödeme listesinde ve kasadan çıkanlarda böyle kalem TOPLAMLARDAN ÖNCE düşer (toplam farkı da
 * söylemesin) ve yanıt bunu her zaman aynı cümleyle yazar. Kuşkulu ad elenir (kisiKategorisi'nin kuralı): eksik satır, sızan maaştan
 * iyidir. `adlar`: kişinin kendi şubelerinin personeli, hesapları ve vardiyası; başka şubenin personeli yanıtı değiştirmez (kişi kendi
 * şubesine ad yazıp o adda çalışan olup olmadığını yoklayamaz). Adı listede olmayana ödenecek para yalnız yazının kendisinden tanınır
 * (BIRINE_ODENECEK). Bilinen sınır: listede olmayan kişinin kalıpsız kalemi ("Berk 5000") kalır
 */

import { KISI_ODEMESI, kisiKategorisi } from "@/lib/calc/gider-artisi";
import type { CashOutKind } from "@/lib/cash-outs";
import { aramaKatla } from "@/lib/islem-gecmisi";
import { foldName } from "@/lib/mcp/answers/common";
import { reminderCategory, type ReminderKind, type UpcomingItem } from "@/lib/reminders";

export const KISISEL_ODEME_NOTU = "Personel ödemeleri ve adı bir çalışanı ya da ücreti çağrıştıran kalemler bu listede ve toplamlarda yoktur; tam liste Ödemeler ekranında.";
export const KISISEL_CIKIS_NOTU = "Personele verilen ve adı ya da açıklaması bir çalışanı veya ücreti çağrıştıran satırlar burada ve toplamlarda yoktur; tam liste Kasa ekranında.";

const parcalar = (ad: string) => foldName(ad).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Adın art arda iki parçasının bitişik yazımı: kayıtta "Ayşe Nur Kaya", kalemde "Ayşenur". Tersi (kayıtta bitişik, kalemde ayrı) tanınmaz */
const bitisik = (ad: string) => parcalar(ad).flatMap((x, i, p) => (i ? [p[i - 1] + x] : []));

/** Kişinin yazdığı söz ücret, görev ya da çalışan adı taşıyor mu */
const kisiSozu = (soz: string | null, adlar: readonly string[]) =>
  !!soz && kisiKategorisi({ name: soz, section: "genel", panelGroup: "diger" }, [...adlar, ...adlar.flatMap(bitisik)]);

/** Birine ödenecek para (katlanmış yazıda): "Berk'e ödenecek", "Berke verilecek", "Berk'in alacağı". Ad sorulmaz, kalemin kendi yazısı yeter */
const BIRINE_ODENECEK = /\p{L}['’](?:(?:y|n)?[ae] (?:odenecek|verilecek|odeme|borc)|n?[iu]n (?:borcu|alacagi|parasi|kalani|odemesi))|(?:^| )\p{L}{2,}[ae] (?:odenecek|verilecek)/u;

/** Kalıp yalnız ödeme ve diğer türünde: kira, fatura, vergi ve aboneliğin alacaklısı dükkân sahibi ya da kurumdur ("Fatura ödenecek") */
const birineOdenecek = (soz: string | null, tur: ReminderKind = "diger") =>
  !!soz && ["odeme", "diger"].includes(reminderCategory(tur, soz)) && BIRINE_ODENECEK.test(aramaKatla(soz));

/**
 * Yerin ya da tedarikçinin adı: kişi ödemesi açıkça yazılı ("Personel servisi", "Avans"; "Avansas" ve "Ekstra Gıda" değil) ya da
 * çalışanın bütün adını, üç ve daha çok parçalı adda ilk adı ile soyadını içeren ("Derya Yılmaz"). Tek ad yetmez: "Güneş Süt" tedarikçidir
 */
function kisiYeri(yer: string | null, adlar: readonly string[]): boolean {
  if (!yer) return false;
  const sozcukler = parcalar(yer);
  if (KISI_ODEMESI.test(sozcukler.join(" ")) || sozcukler.some((x) => x.startsWith("personel"))) return true;
  return adlar.some((a) => {
    const p = parcalar(a);
    return foldName(a) === foldName(yer) || (p.length > 1 && (p.length > 2 ? [p[0], p[p.length - 1]] : p).every((x) => sozcukler.includes(x)));
  });
}

/** Ödeme kalemi bir kişinin ücretiyle ilgili olabilir mi: maaş ve SGK hatırlatıcısı, muhtasar (ücret stopajı), birine ödenecek para, adında ücret ya da çalışan geçen */
export function kisiselOdeme(i: Pick<UpcomingItem, "source" | "kind" | "title">, adlar: readonly string[]): boolean {
  if (i.source !== "reminder") return kisiYeri(i.title, adlar);
  return i.kind === "maas" || ["maas", "sgk"].includes(reminderCategory(i.kind, i.title)) || /muhtasar|stopaj/.test(foldName(i.title)) || birineOdenecek(i.title, i.kind) || kisiSozu(i.title, adlar);
}

export interface KasaCikisi {
  kind: CashOutKind;
  store: string | null;
  description: string | null;
  categoryId?: number | null;
  categoryName?: string | null;
}

/** Kasadan çıkan satır bir kişinin ücreti olabilir mi: personel kategorisi, açıklaması ya da (teslimde) verildiği kişi. `personel`: personel bölümündeki kategoriler */
export function kisiselCikis(r: KasaCikisi, adlar: readonly string[], personel: ReadonlySet<number>): boolean {
  if (r.categoryId != null && personel.has(r.categoryId)) return true;
  const sozler = [r.categoryName ?? null, r.description, ...(r.kind === "teslim" ? [r.store] : [])];
  return sozler.some((x) => birineOdenecek(x) || kisiSozu(x, adlar)) || (r.kind !== "teslim" && kisiYeri(r.store, adlar));
}
