/*
 * Bir kişinin ücretini gösterebilecek kalemler (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici), saf. Asistan bir kişinin ücretini
 * şubelerle sınırlı yöneticiye söylemez: ödeme listesinde ve kasadan çıkanlarda böyle kalem TOPLAMLARDAN ÖNCE düşer (toplam farkı da
 * söylemesin) ve yanıt bunu her zaman aynı cümleyle yazar. Kuşkulu ad elenir (kisiKategorisi'nin kuralı): eksik satır, sızan maaştan
 * iyidir. `adlar`: kişinin kendi şubelerinin personeli, hesapları ve vardiyası; başka şubenin personeli yanıtı değiştirmez (kişi kendi
 * şubesine ad yazıp o adda çalışan olup olmadığını yoklayamaz). Adı listede olmayana ödenecek para yalnız yazının kendisinden tanınır
 * (BIRINE_ODENECEK). Bilinen sınır: listede olmayan kişinin kalıpsız kalemi ("Berk 5000") kalır
 */

import { adTasir, AYLIK_UCRET, KISI_ODEMESI } from "@/lib/calc/gider-artisi";
import { hatirlaticiKisinin, kisiSozcukleri, kisiSozu as sozKisinin } from "@/lib/calc/kisi-kalemi";
import type { CashOutKind } from "@/lib/cash-outs";
import { aramaKatla } from "@/lib/islem-gecmisi";
import { foldName } from "@/lib/mcp/answers/common";
import { reminderCategory, type ReminderKind, type ReminderRow, type UpcomingItem } from "@/lib/reminders";

export const KISISEL_ODEME_NOTU = "Personel ödemeleri ve adı bir çalışanı ya da ücreti çağrıştıran kalemler bu listede ve toplamlarda yoktur; tam liste Ödemeler ekranında.";
export const KISISEL_CIKIS_NOTU = "Personele verilen ve adı ya da açıklaması bir çalışanı veya ücreti çağrıştıran satırlar burada ve toplamlarda yoktur; tam liste Kasa ekranında.";

const parcalar = (ad: string) => foldName(ad).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Adın art arda iki parçasının bitişik yazımı: kayıtta "Ayşe Nur Kaya", kalemde "Ayşenur". Tersi (kayıtta bitişik, kalemde ayrı) tanınmaz */
const bitisik = (ad: string) => parcalar(ad).flatMap((x, i, p) => (i ? [p[i - 1] + x] : []));
const kisiler = (adlar: readonly string[]) => kisiSozcukleri([...adlar, ...adlar.flatMap(bitisik)]);

/** Kenya'da ücretin ve ondan kesilenin yerel adları (katlanmış, yalnız tam sözcük); asıl yöneticinin gider sınıflaması bunlara bakmaz */
const KENYA_UCRETI = /(^| )(mshahara|paye|shif|nhif|nssf|kibarua|posho)( |$)/;

/**
 * Ücretin, kesintisinin ve avansın asistanda ayrıca tanınan adları (katlanmış, tam sözcük): "Ekip ödemesi", "İzin parası", "BES
 * kesintisi", "SSK", "Bağ-Kur", "Advance", "Personnel". Yalnız burada durur: gider sınıflaması (gider-artisi.ts) asıl yöneticinin çıktısını da değiştirir
 */
const EK_UCRET = /(^| )(ssk|bag ?kur|advance|personnel|(ekip|kadro|bes) (odeme|kesinti|primi|katki)\p{L}*|izin (para|ucret)\p{L}*)( |$)/u;
const ekUcret = (soz: string) => EK_UCRET.test(parcalar(soz).join(" "));

/** Kişinin yazdığı söz ücret, görev ya da çalışan adı taşıyor mu */
const kisiSozu = (soz: string | null, adlar: readonly string[]) => !!soz && (KENYA_UCRETI.test(parcalar(soz).join(" ")) || ekUcret(soz) || sozKisinin(soz, kisiler(adlar)));

/** Ödeyenin parayı verdiği kişi olmayan yer ya da zaman, yönelme ve tamlama ekiyle (kesmesi atılmış): "Bankaya", "Kredi kartına", "Haftaya" */
const KISI_DEGIL =
  /^(banka(si)?|kart(i|lari)?|belediye(si)?|daire(si)?|maliye|kurumu?|sirketi?|noteri?|yonetimi?|hafta|sene|kira|aidat|fatura|vergi|kdv|elektrik|dogalgaz|internet|telefon)([yn]?[ae]|n?[iu]n)$/;

/**
 * Birine ödenecek para: "Berk'e ödenecek", "Berk'e ay sonu 5.000 verilecek", "Berke ödenecek", "Berk'in alacağı". Ad sorulmaz, kalemin
 * kendi yazısı yeter. Kesmeli adla fiilin arasında en çok üç sözcük olabilir ("15 Ocak'a kadar" bir gündür); kesmesiz adda hiç
 */
function birinePara(soz: string): boolean {
  const s = soz.split(/\s+/).map((x) => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
  const ardinda = (i: number, fiil: RegExp, ara: number) => s.slice(i + 1, i + 2 + ara).some((x) => fiil.test(x));
  return s.some((x, i) => {
    if (KISI_DEGIL.test(x.replaceAll("'", ""))) return false;
    if (/\p{L}'[yn]?[ae]$/u.test(x)) return s[i + 1] !== "kadar" && ardinda(i, /^(odenecek|verilecek|odeme|borc)/, 3);
    if (/\p{L}'n?[iu]n$/u.test(x)) return ardinda(i, /^(borcu|alacagi|parasi|kalani|odemesi)/, 3);
    return /^\p{L}{2,}[ae]$/u.test(x) && ardinda(i, /^(odenecek|verilecek)/, 0);
  });
}

/**
 * Yalnız ödeme ve diğer türünde sorulur: kira, fatura, vergi ve aboneliğin alacaklısı dükkân sahibi ya da kurumdur ("Fatura ödenecek").
 * Tür başlıktan bulunurken kesmeli sözcüğe bakılmaz: "Bulut'a", "Kiraz'a" bir ad olabilir
 */
function birineOdenecek(soz: string | null, tur: ReminderKind = "diger"): boolean {
  if (!soz) return false;
  const yazi = aramaKatla(soz).replace(/[´`‘’]/g, "'");
  return ["odeme", "diger"].includes(reminderCategory(tur, yazi.replace(/\S*'\S*/g, " "))) && birinePara(yazi);
}

/** Yerin adında tek başına ücreti ya da çalışanı anlatan sözcükler, ekli hâlleriyle. "Ekstra", "prim", "usta", "şef", "huzur" ve "bonus" firma adında da geçer, yoktur */
const YERDE_UCRET = ["sgk", "haftalik", "elden", "iscilik", "calisan", "eleman", "garson", "temizlikci", "bulasikci", "stajyer", "staff"] as const;
const YERDE_UCRET_SOZU = /(^| )(sosyal guvenlik|part ?time|casuals?(?! dining)( |$))/;

/**
 * Yerin ya da tedarikçinin adı: kişi ödemesi açıkça yazılı ("Personel servisi", "Avans", "Selin aylık"; "Avansas", "Ekstra Gıda" ve
 * "Maaşallah Kebap" değil) ya da çalışanın bütün adını, üç ve daha çok parçalı adda ilk adı ile soyadını içeren ("Derya Yılmaz"); iki adı
 * bitişik de olsa ("Ayşenur Kaya"). Tek ad yetmez: "Güneş Süt" tedarikçidir
 */
function kisiYeri(yer: string | null, adlar: readonly string[]): boolean {
  if (!yer) return false;
  const sozcukler = parcalar(yer);
  const yazi = sozcukler.filter((x) => !/^(maasallah|kidemli)/.test(x)).join(" ");
  if ([KISI_ODEMESI, AYLIK_UCRET, KENYA_UCRETI, EK_UCRET, YERDE_UCRET_SOZU].some((r) => r.test(yazi))) return true;
  if (sozcukler.some((x) => x.startsWith("personel") || YERDE_UCRET.some((u) => adTasir(x, u)))) return true;
  return adlar.some((a) => {
    const p = parcalar(a);
    const gecer = (ad: readonly string[]) => ad.length > 1 && [ad[0], ad[ad.length - 1]].every((x) => sozcukler.includes(x));
    return p.join("") === sozcukler.join("") || gecer(p) || (p.length > 2 && p.some((x, i) => i > 0 && gecer([...p.slice(0, i - 1), p[i - 1] + x, ...p.slice(i + 1)])));
  });
}

/** Ödeme kalemi ve hatırlatıcıysa formda seçilmiş muhtasar rolü */
type Odeme = Pick<UpcomingItem, "source" | "kind" | "title"> & { muhtasarRolu?: ReminderRow["muhtasarRolu"] };

/** Ücret stopajını taşıyan hatırlatıcı: muhtasarın tamamı (başlığı ya da rolü) ve neyin olduğu yazmayan stopaj; kira stopajı değil */
function muhtasar({ title, muhtasarRolu }: Odeme): boolean {
  const ad = foldName(title);
  return muhtasarRolu === "muhtasar" || ad.includes("muhtasar") || (ad.includes("stopaj") && muhtasarRolu !== "kira_stopaji" && !ad.includes("kira"));
}

/**
 * Ödeme kalemi bir kişinin ücretiyle ilgili olabilir mi: maaş ve SGK hatırlatıcısı, muhtasar (ücret stopajı), birine ödenecek para,
 * adında ücret ya da çalışan geçen (türüne göre: hatirlaticiKisinin)
 */
export function kisiselOdeme(i: Odeme, adlar: readonly string[]): boolean {
  if (i.source !== "reminder") return kisiYeri(i.title, adlar);
  return i.kind === "maas" || ["maas", "sgk"].includes(reminderCategory(i.kind, i.title)) || muhtasar(i) || (i.kind !== "kira" && ekUcret(i.title)) || birineOdenecek(i.title, i.kind) || hatirlaticiKisinin(i, kisiler(adlar));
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
