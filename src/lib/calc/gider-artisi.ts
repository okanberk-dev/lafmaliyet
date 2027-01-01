/**
 * İçgörülerin harcama artışı (docs/ICGORULER.md): değerlendirilen ayda kendi önceki üç ayının ortalamasını en çok aşan harcama
 * kategorisi. Yeni hesap yok: her ayın tutarı Gelir-gider'in kendi hücresidir (`expense:<kategori>`, modelin `pnlValue`'su;
 * Türk lirası tablosu da yabancı şubenin sade görünümü de onu yazar). Eşikler `ICGORU_ESIK.giderArtisi`, cümle
 * `giderArtisiIcgorusu` (./icgoruler.ts). Saf; yükleyici src/server/data/icgoruler.ts, testi
 * tests/icgoruler-yeni-turler.test.ts.
 *
 * Kıyas sessiz kalır (null) üç aydan birinin tutarı ya da cirosu yoksa (girilmemiş ay sıfır harcama değildir), şube ilk
 * kıyas ayının ilk gününden sonra açıldıysa, kıyaslanan bir ay çok kapalıysa.
 */

import type { Dil } from "@/lib/dil";
import { kayitliKategori, panelinKategorisi } from "@/lib/harcama-kayit-metin";
import { aramaKatla } from "@/lib/islem-gecmisi";
import { shiftMonth } from "@/lib/reminders";

import type { Model } from "./engine";
import { degerlendirmeAyi, ICGORU_ESIK, type GiderArtisi } from "./icgoruler";
import type { ExpenseCategory } from "./types";

/** Ücretle ilgili sözcüklerin başları (katlanmış; "maaşı", "primler", "haftalığı", "wages" da tutar). "odenen" ve "elden": "Derya'ya ödenen" */
const UCRET_SOZCUGU =
  /^(maas|ucret|bordro|avans|yevmiye|yovmiye|gundeli[kg]|haftali[kg]|aylikl|ayligi|ikramiye|hakedis|huzur|bahsis|prim|mesai|tazminat|kidem|ihbar|harcli[kg]|odenen|elden|sgk|personel|calisan|isci|eleman|garson|barista|asci|temizlikci|bulasikci|stajyer|ekstra|parttime|part$|salar|wage|payroll|staff|employee|labou?r|casual|crew|waiter|waitress|chef|cleaner|tips|bonus|overtime|severance|allowance|nssf)/;

/**
 * Adı başka bir şey olan kayıtta açıkça yazan kişi ödemesi (katlanmış, sözcükleri boşlukla ayrılmış yazıda): türü yanlışlıkla fatura
 * seçilmiş hatırlatıcı, tedarikçinin ya da yerin adı. "Avansas" bir tedarikçi, "Huzur Apartmanı" bir binadır. "Prim" yoktur: sigorta
 * priminin faturası da öyle yazılır
 */
export const KISI_ODEMESI = /(^| )(maas|ucret|avans(?!as)|bordro|yevmiye|yovmiye|gundeli[kg]|haftaligi|ayligi|harcli[kg]|ikramiye|mesai|kidem|tazminat|huzur hak(ki|lari)|salar|wage|payroll)/;

/** "Aylık" yalnız sonda ya da ödemenin önünde ücrettir ("Derya aylık", "Aylık ödemesi"); "Aylık bakım" değildir */
export const AYLIK_UCRET = /(^| )aylik( odeme\p{L}*)?$/u;
/** Görev adları (katlanmış): kendisi ya da ek almış hâli ("Şefin payı"); "Komisyon" komi, "Şeffaf" şef değildir */
const GOREVLER = ["komi", "sef", "mudur", "kasiyer", "barmen", "usta"] as const;

/**
 * Adın cümledeki eki (katlanmış): bitişik unvan ("Alibey"), çoğul, hâl ekleri ("Aliye", "Nurun", "Eceden", "Selinle"), İngilizce
 * "s". Yalnız gerçek ekler: "Temizlik", "Ulaşım", "Güvenlik" ve "Canlı", adı Temiz, Ulaş, Güven ya da Can olan kişinin değildir
 */
const AD_EKI = /^(bey|hanim|abi|abla|usta|hoca)?(l[ae]r)?(y?[aeiu]|n?[iu]n|[dt][ae]n?|y?l[ae]|s)?$/;
/** Ünlüyle başlayan ekte yumuşayan son harf: "Mehmet" → "Mehmede", "Recep" → "Recebe", "Burak" → "Burağa" */
const YUMUSAK: Readonly<Record<string, string>> = { t: "d", p: "b", k: "g" };

/** Sözcük kişinin adı mı: kendisi ya da ek almış hâli. Üç harften kısa adda son harf yumuşatılmaz ("Ak" → "Ağ" başka sözcüktür) */
export function adTasir(sozcuk: string, ad: string): boolean {
  const yumusak = ad.length > 2 && YUMUSAK[ad.slice(-1)];
  return [ad, ...(yumusak ? [ad.slice(0, -1) + yumusak] : [])].some((k) => sozcuk.startsWith(k) && AD_EKI.test(sozcuk.slice(k.length)));
}

const sozcukleri = (metin: string): string[] => aramaKatla(metin).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Kategori ya da sabit gider personelin mi: personel bölümü ya da panelin personel grubu. Tutarı bir kişinin ücreti olabilir;
 * asistanın kartları da bununla bakar (docs/ASISTAN-ISLEMLER.md § 2.6)
 */
export const personelKalemi = (x: { section: string; panelGroup?: string | null }): boolean => x.section === "personel" || x.panelGroup === "personel";

/**
 * Kategori bir kişinin ücretiyle ilgili olabilir mi: adını kişi yazar ("Selin'e ödenen"), tutarı o kişinin maaşı olur. Böyle
 * kategori içgörüye hiç girmez. Personel bölümü ve panelin personel grubu; adında ücret sözcüğü ya da görev adı geçen; `kisiAdlari`ndan birinin
 * (personel ve panel hesapları) adını ya da soyadını ekiyle de olsa taşıyan. Kuşkulu ad elenir: susan not, sızan maaştan iyidir
 */
export function kisiKategorisi(cat: Pick<ExpenseCategory, "name" | "section" | "panelGroup">, kisiAdlari: readonly string[]): boolean {
  if (personelKalemi(cat)) return true;
  const ad = sozcukleri(cat.name);
  if (AYLIK_UCRET.test(ad.join(" ")) || ad.some((x) => UCRET_SOZCUGU.test(x) || GOREVLER.some((g) => adTasir(x, g)))) return true;
  // Tek harf ("M.") ad değil kısaltmadır
  return kisiAdlari.flatMap(sozcukleri).some((k) => k.length > 1 && ad.some((x) => adTasir(x, k)));
}

/**
 * En çok artan (tutarca) kategori; eşiği geçen yoksa null. `model` şubenin görünümüdür. `kisiAdlari`: personelin ve panel
 * hesaplarının adları, yalnız elemek için. `yalnizPanelinki`: Maaşlar ekranı kapalı şube (yabancı ülke); ücret orada Aylık
 * harcamalar'a yazılır ve kişinin adı panelde yoktur, elenemez: kişinin açtığı kategoriye hiç bakılmaz. `ortakHaric`: modelde
 * işletme geneli kayıt yok (şube görünümü); yalnız cümleye gider
 */
export function giderArtisiOf(
  model: Model,
  today: string,
  o: { openedOn: string | null; kisiAdlari: readonly string[]; yalnizPanelinki?: boolean; ortakHaric: boolean; dil?: Dil },
): GiderArtisi | null {
  const e = ICGORU_ESIK.giderArtisi;
  const ay = degerlendirmeAyi(today);
  const aylar = Array.from({ length: e.aySayisi }, (_, i) => shiftMonth(ay, i - e.aySayisi));
  if (o.openedOn !== null && o.openedOn > `${aylar[0]}-01`) return null;
  const cirolar = aylar.map((m) => model.monthInfo.get(m)?.posRevenue ?? 0);
  if (cirolar.some((c) => !(c > 0)) || aylar.some((m) => model.closedDaysOf(m).length > e.enCokKapaliGun)) return null;
  const ortalamaCiro = cirolar.reduce((t, c) => t + c, 0) / e.aySayisi;

  let enCok: { cat: ExpenseCategory; tutar: number; ortalama: number; artis: number } | null = null;
  for (const cat of model.expenseCategories) {
    // Ürün malzemesi satırının (mal) kendi hücresi yok: alışların içindedir
    if (cat.section === "mal" || (o.yalnizPanelinki && !panelinKategorisi(cat.name)) || kisiKategorisi(cat, o.kisiAdlari)) continue;
    const hucre = (m: string) => model.pnlValue(model.pnlMonth(m), `expense:${cat.id}`).value ?? 0;
    const onceki = aylar.map(hucre);
    if (onceki.some((t) => !(t > 0))) continue;
    const tutar = hucre(ay);
    const ortalama = onceki.reduce((t, x) => t + x, 0) / e.aySayisi;
    const artis = tutar - ortalama;
    // Üç ayın en yükseğini belirgin geçmeyen tutar o satırın olağan oynamasıdır (biri düşük kalmışsa ortalama yanıltır)
    if (artis / ortalama < e.orta || tutar < Math.max(...onceki) * (1 + e.enYuksekAy) || artis < ortalamaCiro * e.enAzCiroPayi) continue;
    if (!enCok || artis > enCok.artis) enCok = { cat, tutar, ortalama, artis };
  }
  if (!enCok) return null;
  return {
    ay,
    ad: kayitliKategori(enCok.cat.name, o.dil ?? "tr"),
    tutar: enCok.tutar,
    ortalama: enCok.ortalama,
    aylar,
    suren: ay === today.slice(0, 7),
    onemli: enCok.artis >= ortalamaCiro * e.yuksekCiroPayi,
    ortakHaric: o.ortakHaric,
  };
}
