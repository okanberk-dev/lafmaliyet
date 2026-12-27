/**
 * İçgörüler, Katman 1 (AI1-a; docs/ICGORULER.md): Genel bakış'ın (ve Bugün'ün kısa hâlinin) "İçgörüler" kartı. Hesap
 * motorunun ve kasa satırlarının var olan çıktılarından KURALLARLA çıkan kısa notlar; yapay zekâ çağrısı yok, maliyeti
 * sıfır. Saf modül (sunucu, veritabanı ve ağ bağımlılığı yok): yükleyici src/server/data/icgoruler.ts, kart
 * src/app/panel/icgoruler-card.tsx, testi tests/icgoruler.test.ts.
 *
 * Her içgörü: kısa başlık, rakam, neden (hesap tek cümle), "nereye bak" bağlantısı ve önem. Veri yoksa içgörü SESSİZCE
 * çıkmaz (null döner): sıfır uydurulmaz, "veri yok" gürültüsü yapılmaz. Şube şube hesaplanır: bir şubenin rakamı ötekinin
 * rakamına karışmaz; her içgörü bir şubenin (ya da, iki şubede de aynı çıkan ortak ürün maliyeti içgörüsü, "tüm
 * şubelerin") olur. Metne kişi adı ve maaş girmez: personel yalnız cironun yüzdesi olarak anılır.
 *
 * Dört tür (harcama artışı, nakit uyarısı, sık tükenen ürün, karaokenin boş saatleri) başka ekranların hesabından gelir:
 * olguları o hesapların yanındaki saf dosyalar kurar (src/lib/calc/gider-artisi.ts, src/lib/cash-plan.ts,
 * src/lib/site-menu/sik-tukenen.ts, src/lib/karaoke/bos-saat.ts), burada yalnız eşik, önem ve metin var. O dosyalar buraya
 * yalnız tür olarak girer: kart istemcide bu modülden eşikleri okur, hesapları tarayıcıya taşımaz.
 *
 * **Eşikler ve sıra tek yerde:** `ICGORU_ESIK` (sayılar), `ONEM_SIRASI` ve `TUR_SIRASI` (sıralama), `icgoruSirala`. Başka
 * yerde eşik yazılmaz; docs/ICGORULER.md tabloyu bu sabitlerden aktarır.
 *
 * Ciro kuralı ay rakamınınki (src/lib/cash-revenue.ts dayRevenue: KDV dahil, ödenmez ve ikram hariç); gün durumları
 * Kıyas'ınki (src/lib/kiyas.ts: veri yok sıfır sayılmaz, benzerle benzer eşlenir).
 *
 * **Asistanın önerisi** (Asistan 2, AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20): ürün maliyeti içgörüleri, ürünün fiyatı verilmişse,
 * `oneri` alanında ürün fiyatı kartının taslağını taşır (`fiyatOnerisi`; fiyat motorun önerdiği). Fiyat verilmeyen okumada
 * (yabancı para birimli şube, testler) alan yoktur, öteki alanlar aynıdır.
 *
 * **Dil** (docs/DIL.md): `dil` yalnız metin alanlarını (başlık, konu, rakam, neden, bak) ve sayıların yazılışını seçer; hangi
 * içgörünün çıkacağı, sırası, önemi, şiddeti, bağlantısı ve şubeler arası birleşmesi (`anahtar`) iki dilde aynıdır. Asistanın
 * önerisi hep Türkçe kurulur, gösterilirken çevrilir (`oneriMetni`).
 */

import { BRANCH_PARAM, DEFAULT_BRANCH_ID } from "@/lib/branches";
import { isAsilposDay } from "@/lib/asilpos/switch";
import type { TillRow } from "@/lib/cash-month";
import type { CashPlan } from "@/lib/cash-plan";
import { CASH_TOLERANCE } from "@/lib/cash-report";
import { dayRevenue } from "@/lib/cash-revenue";
import type { Dil } from "@/lib/dil";
import { boyluUrunAdi } from "@/lib/dil/birim";
import { ortakBicim, paraDilde } from "@/lib/dil/ortak-bicim";
import { paraEki, type ParaBicimi } from "@/lib/format";
import { icgoruMetin } from "@/lib/icgoru-metin";
import { kurus } from "@/lib/money";
import { cellReader, comparePairs, diffText, mondayOf, pickKiyasDay, type KiyasBranch, type KiyasInput } from "@/lib/kiyas";
import { switchDayFor, type SwitchDays } from "@/lib/pos/tills";
import { addDays, dayLocativeTR, dayMonthTR, daysBetween, shiftMonth } from "@/lib/reminders";

import type { Model, ProductStatus } from "./engine";

// ============================================================================
// Eşikler ve sıra (tek yer)
// ============================================================================

/**
 * Bütün eşikler. Oranlar 0,10 = %10. "orta": kartta Dikkat, "yuksek": Önemli. İyi haber (ciro ya da fiş artışı) hep en düşük
 * önemde ve sıranın sonunda.
 */
export const ICGORU_ESIK = {
  /** Ciro, bu hafta ↔ geçen hafta (aynı günler); en az `enAzGun` açık gün iki tarafta da bilinmeli */
  ciroHafta: { orta: 0.1, yuksek: 0.2, iyi: 0.15, enAzGun: 3 },
  /** Ciro, bu hafta ↔ geçen yılın aynı günleri (52 hafta önce, aynı haftanın günleri); veri yoksa çıkmaz */
  ciroYil: { orta: 0.15, yuksek: 0.3, iyi: 0.2, enAzGun: 3, gunFarki: 364 },
  /** Fiş sayısı ve ortalama fiş (ciro ÷ fiş), bu hafta ↔ geçen hafta */
  fis: { orta: 0.12, yuksek: 0.2, iyi: 0.15, ortalamaOrta: 0.1, ortalamaYuksek: 0.2 },
  /** Ödenmez / ikram oranı: son `gun` gün, en az `enAzGun` günün tutarı girilmiş olmalı */
  ikram: { gun: 14, enAzGun: 5, orta: 0.03, yuksek: 0.06 },
  /** Kasa farkı: art arda eksi rapor günü (eksik, `CASH_TOLERANCE` TL'den fazla); son rapor en çok `tazeGun` gün önce */
  kasaFarki: { orta: 3, yuksek: 5, tazeGun: 7 },
  /** Zayi maliyeti ÷ KDV hariç ciro (değerlendirilen ay: `enAzAyGunu`) */
  fire: { orta: 0.015, yuksek: 0.03 },
  /** Personel gideri ÷ KDV hariç ciro (Gelir-gider'in ayı; İşçilik / ciro raporuyla aynı): hedef ve önemli sınır */
  personelCiro: { hedef: 0.3, yuksek: 0.38 },
  /** Değerlendirilen ay: ayın bu kadar günü geçmişse o ay, değilse önceki (tam) ay */
  enAzAyGunu: 8,
  /** Ürün maliyet oranı artışı (puan: 0,03 = 3 puan) ve çok artan ürün / sayı sınırları */
  maliyetOrani: { enAzPuan: 0.03, ortaPuan: 0.05, yuksekPuan: 0.08, ortaSayi: 3, yuksekSayi: 5 },
  /**
   * Harcama kategorisi, değerlendirilen ay ↔ önceki `aySayisi` ayın ortalaması. Üç ay: tek ayın oynamasını eler, mevsim
   * değişince eskimez. %30'un altı aylık harcamada olağandır. `enYuksekAy`: tutar üç ayın en yükseğinden de %20 fazla olmalı;
   * bir ay düşük kalınca (geç girilen fatura) ortalama da düşer, öbür iki ayla aynı tutar artış görünürdü. Tutar eşiği lira
   * değil cironun payı: küçük şubede de yabancı para biriminde de aynı ağırlıkta (600.000 ₺ ciroda 3.000 ₺); önemli için iki
   * katı istenir, birkaç yüz liralık kalemin ikiye katlanması önemli sayılmasın. Kıyaslanan bir ayda `enCokKapaliGun` günden
   * çok kapanış varsa ortalama kapanış yüzünden düşüktür, not çıkmaz (bir hafta sıradan tatildir)
   */
  giderArtisi: { aySayisi: 3, orta: 0.3, yuksek: 0.6, enYuksekAy: 0.2, enAzCiroPayi: 0.005, yuksekCiroPayi: 0.01, enCokKapaliGun: 7 },
  /**
   * Nakit planının ilk eksi günü: `gun` gün içindeyse not, `yuksekGun` günden yakınsa önemli; bakiye `bakiyeYasi` günden eskiyse
   * plan güncel değildir, not çıkmaz. Gün ve bakiye yaşı pazartesi özetininkiyle aynı (src/lib/weekly/core.ts): kart ve
   * e-posta aynı uyarıyı verir
   */
  nakit: { gun: 14, yuksekGun: 7, bakiyeYasi: 7 },
  /** Son `gun` günde panelden "Tükendi" yapılan ürün: 3 ayrı gün rastlantı değildir, 6 gün haftada birden çok demektir */
  tukenen: { gun: 28, orta: 3, yuksek: 6 },
  /**
   * Karaokenin en boş saatleri (son 4 hafta): blok `enCokOran`'dan boş, oda genelinde `enAzGenel`'den dolu olmalı. Oda hep
   * boşsa "şu saatler boş" bir şey söylemez. Blok sınırı pazartesi özetininkiyle aynı (src/lib/weekly/core.ts)
   */
  karaokeBos: { enCokOran: 0.25, enAzGenel: 0.25 },
  /** Kartta ilk görünen sayı (kalanı "tümü" ile açılır) ve Bugün'deki kısa hâlin sayısı */
  kartta: 5,
  bugun: 3,
} as const;

export type IcgoruOnem = "yuksek" | "orta" | "dusuk";
export type IcgoruTon = "kotu" | "iyi" | "bilgi";
export type IcgoruTuru =
  | "ciro-hafta"
  | "ciro-yil"
  | "fis"
  | "ikram"
  | "kasa-farki"
  | "fire"
  | "personel-ciro"
  | "maliyet-orani"
  | "marj-dusen"
  | "nakit"
  | "gider-artisi"
  | "tukenen"
  | "karaoke-bos";

/** Önem sırası (küçük önce) */
export const ONEM_SIRASI: Record<IcgoruOnem, number> = { yuksek: 0, orta: 1, dusuk: 2 };
/** Aynı önemde ve şiddette olanların sırası: para ve kasa önce, ürün sonra */
export const TUR_SIRASI: readonly IcgoruTuru[] = ["kasa-farki", "ciro-hafta", "fis", "ikram", "fire", "personel-ciro", "ciro-yil", "maliyet-orani", "marj-dusen", "nakit", "gider-artisi", "tukenen", "karaoke-bos"];

export interface IcgoruSube {
  id: string;
  name: string;
}

export interface Icgoru {
  /** `tur:şube` (ortak içgörüde `tur:hepsi`, işletmenin nakit uyarısında `nakit:isletme`) */
  id: string;
  tur: IcgoruTuru;
  /** Şube; iki şubede de aynı çıkan ortak ürün içgörüsünde ("tüm şubeler") ve işletmenin nakit uyarısında null */
  sube: IcgoruSube | null;
  /** Başlık: şube önekiyle ("Tuzla: …"); tek şubeli kapsamda önek yok */
  baslik: string;
  /** Başlığın önek taşımayan hâli (ortak içgörüyü kurmak için) */
  konu: string;
  /**
   * Günlük yapay zekâ özetine giden başlık (src/lib/icgoru-ozeti.ts summaryLines), karttakinden farklıysa: harcama kategorisinin
   * adını kişi yazar, özet dışarıdaki modele gider. Yoksa `baslik` gider
   */
  ozetBaslik?: string;
  /** Rakam: tek satır, tutarlar ve oranlar */
  rakam: string;
  /** Neden: hesap, tek cümle */
  neden: string;
  /** "Nereye bak" bağlantısı ve adı */
  href: string;
  bak: string;
  onem: IcgoruOnem;
  ton: IcgoruTon;
  /** Aynı önemdeki içgörüleri sıralar: değerin ilgili "orta" eşiğine oranı (büyük önce; harcama artışında ve sık tükenende hep 1) */
  siddet: number;
  /** Ortak ürün içgörüsünün şubeler arası eşlik anahtarı (içerik imzası); öteki türlerde yok */
  anahtar?: string;
  /**
   * Asistanın önerisi (Asistan 2, AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20): içgörüden bir işlem sözleşmesine bağlı girdi taslağı.
   * Yalnız sözleşmesi olan işleme bağlanır (bugün ürün maliyeti ve marj içgörülerinde `urun_fiyati_degistir`); yoksa alan yok
   */
  oneri?: IcgoruOnerisi;
}

/**
 * İçgörünün asistan önerisi: hangi sözleşme (src/lib/assistant/op-specs.ts) ve onun girdi taslağı. Öneri hiçbir şey yazmaz:
 * kullanıcı "Kartı aç"a basınca kart sözleşmenin kendi önizlemesiyle açılır (para etkisi motorla), yazım kartın Onayla'sında
 */
export interface IcgoruOnerisi {
  islem: "urun_fiyati_degistir";
  /** Sözleşmenin girdisi (aracın zod şeması; kart açılırken yeniden ayrıştırılır) */
  girdi: { urun: string; boy: "M" | "L" | "Tek"; yeniFiyat: number };
  /** Tek satır: "Latte M fiyatı 85 ₺ → 95 ₺" */
  metin: string;
  /** Taslağın dayanağı, tek cümle (motorun önerilen fiyatının hangi kuralla kurulduğu) */
  neden: string;
}

// ============================================================================
// Pencereler (Kıyas'ın kuralıyla)
// ============================================================================

function range(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface Pencere {
  gunler: string[];
  mod: "hafta" | "son-7";
  /** "bu haftanın", "geçen haftanın", "son 7 günün" (cümlede "…cirosu") */
  ad: string;
  /** "Bu hafta", "Geçen hafta", "Son 7 gün" (cümle başında) */
  adi: string;
  /** "geçen haftaya", "önceki haftaya", "önceki 7 güne" (cümlede "…göre") */
  oncekine: string;
  /** "geçen hafta", "önceki hafta", "önceki 7 gün" (rakam satırında) */
  onceki: string;
}

/**
 * Karşılaştırılan günler: gösterilen günün haftası (pazartesiden gösterilen güne) en az `enAzGun` gün sürdüyse o; değilse (pazartesi,
 * salı) son 7 gün. Gösterilen gün Kıyas'ın günüdür (bugün kapandıysa bugün, değilse dün); pazartesi sabahı gösterilen pazar
 * geçen haftanındır ("Geçen hafta").
 */
export function pencereOf(date: string, today: string, dil: Dil = "tr"): Pencere {
  const m = icgoruMetin(dil).pencere;
  const week = range(mondayOf(date), date);
  if (week.length >= ICGORU_ESIK.ciroHafta.enAzGun) {
    const thisWeek = mondayOf(date) === mondayOf(today);
    return { gunler: week, mod: "hafta", ...(thisWeek ? m.buHafta : m.gecenHafta) };
  }
  return { gunler: range(addDays(date, -6), date), mod: "son-7", ...m.son7 };
}

/** Önem ve ton: yön kötüyse (düşüş) eşiklere göre, iyiyse (artış) yalnız en düşük önemde */
function onemOf(buyukluk: number, kotu: boolean, orta: number, yuksek: number, iyi: number): { onem: IcgoruOnem; ton: IcgoruTon } | null {
  if (kotu) {
    if (buyukluk >= yuksek) return { onem: "yuksek", ton: "kotu" };
    if (buyukluk >= orta) return { onem: "orta", ton: "kotu" };
    return null;
  }
  return buyukluk >= iyi ? { onem: "dusuk", ton: "iyi" } : null;
}

/** Başlık: şube önekiyle; öneksiz İngilizce başlık büyük harfle başlar (Türkçesi bugünkü gibi) */
const basHarf = (konu: string, dil: Dil) => (dil === "en" ? konu.charAt(0).toUpperCase() + konu.slice(1) : konu);
const prefix = (sube: IcgoruSube, onek: boolean, konu: string, dil: Dil) => (onek ? `${sube.name}: ${konu}` : basHarf(konu, dil));
const pctText = (v: number, dil: Dil) => ortakBicim(dil).pct(Math.abs(v), Math.abs(v) < 0.1 ? 1 : 0);
const aralik = (from: string, to: string, dil: Dil) => `${dayMonthTR(from, dil)} – ${dayMonthTR(to, dil)}`;

// ============================================================================
// Ciro, fiş, ödenmez / ikram (kasa satırlarından)
// ============================================================================

/** Bir şubenin kasa tarafı girdisi */
export interface CiroGirdisi {
  sube: KiyasBranch;
  /** Birden çok şubede başlığa şube adı öneki gelir */
  onek: boolean;
  /** Bugünün iş günü (05:00 kuralı) */
  today: string;
  /** Kasa satırları (tillRows; başka şubelerin satırı olabilir, okuyucu süzer) */
  rows: readonly TillRow[];
  switchDays: SwitchDays;
  /** Kasa raporlarının fiş sayısı, `şube|gün` anahtarıyla */
  receipts?: ReadonlyMap<string, number | null>;
  isClosed?: (branchId: string, date: string) => boolean;
}

const kiyasInput = (g: CiroGirdisi): KiyasInput => ({
  rows: g.rows,
  branches: [g.sube],
  today: g.today,
  switchDays: g.switchDays,
  ...(g.receipts ? { receipts: g.receipts } : {}),
  ...(g.isClosed ? { isClosed: g.isClosed } : {}),
});

type DonemKiyasi = ReturnType<typeof comparePairs>;

/** İki dönemin ciro içgörüsü (hafta ya da yıl); kıyas yapılamıyorsa, tarafların açık günü azsa ya da değişim eşik altındaysa null */
export function ciroIcgorusu(tur: "ciro-hafta" | "ciro-yil", g: Pick<CiroGirdisi, "sube" | "onek">, k: DonemKiyasi, p: Pencere, onceki: { from: string; to: string }, para: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const e = tur === "ciro-hafta" ? ICGORU_ESIK.ciroHafta : ICGORU_ESIK.ciroYil;
  if (k.state !== "ok" || k.change === null || k.diff === null || !k.cur || !k.prev) return null;
  if (k.cur.openDays < e.enAzGun || k.prev.openDays < e.enAzGun) return null;
  const kotu = k.change < 0;
  const o = onemOf(Math.abs(k.change), kotu, e.orta, e.yuksek, e.iyi);
  if (!o) return null;
  const yil = tur === "ciro-yil";
  const from = p.gunler[0];
  const to = p.gunler[p.gunler.length - 1];
  const hepsi = k.cur.days < p.gunler.length || k.prev.days < p.gunler.length;
  const m = icgoruMetin(dil);
  const { tl } = paraDilde(para, dil);
  const konu = m.ciro.konu(p.ad, yil ? m.ciro.gecenYil : p.oncekine, pctText(k.change, dil), kotu);
  return {
    id: `${tur}:${g.sube.id}`,
    tur,
    sube: { id: g.sube.id, name: g.sube.name },
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: m.ciro.rakam(tl(k.cur.revenue), tl(k.prev.revenue), diffText(k.diff, para, dil)),
    neden: m.ciro.neden(aralik(from, to, dil), `${aralik(onceki.from, onceki.to, dil)}${yil ? ` ${onceki.to.slice(0, 4)}` : ""}`, hepsi),
    href: "/panel/kasa",
    bak: m.bak.kasa,
    onem: o.onem,
    ton: o.ton,
    siddet: Math.abs(k.change) / e.orta,
  };
}

/** Fiş sayısı ve ortalama fiş içgörüsü (haftalık kıyastan); ikisinden biri bilinmiyorsa ya da değişim eşik altındaysa null */
export function fisIcgorusu(g: Pick<CiroGirdisi, "sube" | "onek">, k: DonemKiyasi, p: Pencere, para: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const m = icgoruMetin(dil);
  const e = ICGORU_ESIK.fis;
  if (k.state !== "ok" || !k.cur || !k.prev) return null;
  if (k.cur.openDays < ICGORU_ESIK.ciroHafta.enAzGun || k.prev.openDays < ICGORU_ESIK.ciroHafta.enAzGun) return null;
  const sayi = k.receiptsChange;
  const ort = k.avgReceiptChange;
  if (sayi === null || ort === null || k.cur.receipts === null || k.prev.receipts === null || k.cur.avgReceipt === null || k.prev.avgReceipt === null) return null;
  // Kötü: fiş sayısı düştü ya da (fiş sayısı artmadıysa) ortalama fiş düştü; hangisi eşiği geçtiyse, ikisi de geçtiyse büyük olan
  // başlığı söyler. Fiş sayısı arttı ama ortalama fiş düştüyse bilgi (daha çok müşteri, daha küçük sepet); ikisi de iyiyse iyi haber
  const sayiDus = sayi < 0 ? -sayi / e.orta : 0;
  const ortDus = ort < 0 ? -ort / e.ortalamaOrta : 0;
  let baslik: string | null = null;
  let onem: IcgoruOnem = "orta";
  let ton: IcgoruTon = "kotu";
  let siddet = 0;
  if (sayiDus >= 1 || (ortDus >= 1 && sayi < e.iyi)) {
    const sayiBaskin = sayiDus >= ortDus;
    baslik = sayiBaskin ? m.fis.azaldi(pctText(sayi, dil)) : m.fis.ortalamaDustu(pctText(ort, dil));
    onem = sayi <= -e.yuksek || ort <= -e.ortalamaYuksek ? "yuksek" : "orta";
    siddet = Math.max(sayiDus, ortDus);
  } else if (sayi >= e.iyi) {
    onem = "dusuk";
    siddet = sayi / e.orta;
    if (ortDus >= 1) {
      baslik = m.fis.arttiOrtalamaDustu(pctText(sayi, dil), pctText(ort, dil));
      ton = "bilgi";
    } else {
      baslik = m.fis.artti(pctText(sayi, dil));
      ton = "iyi";
    }
  }
  if (!baslik) return null;
  const { num } = ortakBicim(dil);
  const { tl } = paraDilde(para, dil);
  return {
    id: `fis:${g.sube.id}`,
    tur: "fis",
    sube: { id: g.sube.id, name: g.sube.name },
    konu: baslik,
    baslik: prefix(g.sube, g.onek, baslik, dil),
    rakam: m.fis.rakam(num(k.prev.receipts), num(k.cur.receipts), tl(k.prev.avgReceipt), tl(k.cur.avgReceipt)),
    neden: m.fis.neden(p.adi, p.onceki),
    href: "/panel/kasa",
    bak: m.bak.kasa,
    onem,
    ton,
    siddet,
  };
}

const KAYNAK_ONCELIK = { undefined: 0, asilpos: 1, modpos: 2 } as const;
const rankOf = (r: TillRow) => KAYNAK_ONCELIK[String(r.source) as keyof typeof KAYNAK_ONCELIK] ?? 3;

export interface IkramOzeti {
  /** Ödenmez / ikram tutarı (KDV dahil) ve oranı: ÷ (ciro + ödenmez / ikram) */
  tutar: number;
  oran: number;
  /** Tutarı girilmiş gün sayısı ve pencerenin ilk / son günü */
  gun: number;
  from: string;
  to: string;
}

/**
 * Son `ICGORU_ESIK.ikram.gun` günün ödenmez / ikram oranı (şubenin kasa satırları, günde bir satır: rapor > AsilPOS > eski
 * kasa). Tutarı girilmemiş (null) gün orana girmez (sıfır sayılmaz); `enAzGun`'den az günün tutarı varsa ya da satış yoksa null.
 */
export function ikramOzeti(rows: readonly TillRow[], sube: KiyasBranch, switchDays: SwitchDays, date: string): IkramOzeti | null {
  const e = ICGORU_ESIK.ikram;
  const from = addDays(date, -(e.gun - 1));
  const best = new Map<string, TillRow>();
  for (const r of rows) {
    if ((r.branchId ?? DEFAULT_BRANCH_ID) !== sube.id || r.date < from || r.date > date) continue;
    if (sube.openedOn !== null && r.date < sube.openedOn) continue;
    // Geçiş gününden önceki AsilPOS gün sonu deneme günüdür: hiçbir hesaba girmez
    if (r.source === "asilpos" && !isAsilposDay(r.date, switchDayFor(switchDays, sube.id))) continue;
    const had = best.get(r.date);
    if (!had || rankOf(r) < rankOf(had)) best.set(r.date, r);
  }
  let off = 0;
  let gross = 0;
  let gun = 0;
  for (const r of best.values()) {
    if (r.offRevenue === null || !(r.zTotal > 0)) continue;
    const rev = dayRevenue({ zTotal: r.zTotal, offRevenue: r.offRevenue, payments: r.payments ?? null });
    const o = Math.max(0, r.offRevenue);
    off += o;
    gross += rev.revenue + o;
    gun += 1;
  }
  if (gun < e.enAzGun || !(gross > 0)) return null;
  return { tutar: kurus(off), oran: off / gross, gun, from, to: date };
}

/** Ödenmez / ikram oranı içgörüsü */
export function ikramIcgorusu(g: Pick<CiroGirdisi, "sube" | "onek">, o: IkramOzeti | null, para: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.ikram;
  if (!o || o.oran < e.orta) return null;
  const m = icgoruMetin(dil);
  const { pct } = ortakBicim(dil);
  const konu = m.ikram.konu(pct(o.oran, 1));
  return {
    id: `ikram:${g.sube.id}`,
    tur: "ikram",
    sube: { id: g.sube.id, name: g.sube.name },
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: m.ikram.rakam(paraDilde(para, dil).tl(o.tutar), o.gun),
    neden: m.ikram.neden(aralik(o.from, o.to, dil), pct(e.orta, 0), pct(e.yuksek, 0)),
    href: "/panel/zayi",
    bak: m.bak.zayi,
    onem: o.oran >= e.yuksek ? "yuksek" : "orta",
    ton: "kotu",
    siddet: o.oran / e.orta,
  };
}

/** Bir şubenin ciro, fiş ve ödenmez / ikram içgörüleri (kasa satırlarından) */
export function kasaIcgoruleri(g: CiroGirdisi, para: ParaBicimi, dil: Dil = "tr"): Icgoru[] {
  const input = kiyasInput(g);
  const read = cellReader(input);
  const date = pickKiyasDay(input, read);
  const p = pencereOf(date, g.today, dil);
  const ilk = p.gunler[0];
  const son = p.gunler[p.gunler.length - 1];
  const out: (Icgoru | null)[] = [];

  const hafta = comparePairs(read, [g.sube], p.gunler.map((d) => [d, addDays(d, -7)] as const));
  out.push(ciroIcgorusu("ciro-hafta", g, hafta, p, { from: addDays(ilk, -7), to: addDays(son, -7) }, para, dil));
  out.push(fisIcgorusu(g, hafta, p, para, dil));

  const fark = ICGORU_ESIK.ciroYil.gunFarki;
  const yil = comparePairs(read, [g.sube], p.gunler.map((d) => [d, addDays(d, -fark)] as const));
  out.push(ciroIcgorusu("ciro-yil", g, yil, p, { from: addDays(ilk, -fark), to: addDays(son, -fark) }, para, dil));

  out.push(ikramIcgorusu(g, ikramOzeti(g.rows, g.sube, g.switchDays, date), para, dil));
  return out.filter((x): x is Icgoru => x !== null);
}

// ============================================================================
// Kasa farkı eğilimi
// ============================================================================

export interface KasaFarkiGunu {
  date: string;
  /** Sayılan − olması gereken nakit (eksik eksi, fazla artı; kasa raporunun cashDiff'i) */
  cashDiff: number;
}

export interface KasaFarkiSerisi {
  /** Art arda eksi rapor günü sayısı (son rapordan geriye) */
  gun: number;
  /** Bu günlerin toplamı (eksi) */
  toplam: number;
  son: string;
}

/**
 * Son rapor gününden geriye art arda eksi (`CASH_TOLERANCE` TL'den fazla eksik) rapor günleri. Rapor girilmeyen gün (kapalı ya da
 * unutulmuş) seriyi bozmaz ve saymaz; sıfır ya da fazla gün seriyi keser. Son rapor `tazeGun` günden eskiyse null.
 */
export function kasaFarkiSerisi(gunler: readonly KasaFarkiGunu[], today: string): KasaFarkiSerisi | null {
  const sorted = [...gunler].sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted.at(-1);
  if (!last || last.date < addDays(today, -ICGORU_ESIK.kasaFarki.tazeGun)) return null;
  let n = 0;
  let toplam = 0;
  for (let i = sorted.length - 1; i >= 0 && sorted[i].cashDiff < -CASH_TOLERANCE; i--) {
    n += 1;
    toplam += sorted[i].cashDiff;
  }
  return n ? { gun: n, toplam: kurus(toplam), son: last.date } : null;
}

export function kasaFarkiIcgorusu(g: { sube: IcgoruSube; onek: boolean }, s: KasaFarkiSerisi | null, para: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.kasaFarki;
  if (!s || s.gun < e.orta) return null;
  const m = icgoruMetin(dil);
  const konu = m.kasaFarki.konu(s.gun);
  const esik = dil === "tr" ? `${ortakBicim(dil).num(CASH_TOLERANCE)} ${paraEki(para, "den")}` : paraDilde(para, dil).tl(CASH_TOLERANCE);
  return {
    id: `kasa-farki:${g.sube.id}`,
    tur: "kasa-farki",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: m.kasaFarki.rakam(diffText(s.toplam, para, dil), dayMonthTR(s.son, dil)),
    neden: m.kasaFarki.neden(s.gun, esik, e.orta, e.yuksek),
    href: "/panel/raporlar/kayip",
    bak: m.bak.kayip,
    onem: s.gun >= e.yuksek ? "yuksek" : "orta",
    ton: "kotu",
    siddet: s.gun / e.orta,
  };
}

// ============================================================================
// Hesap motorundan: zayi, personel / ciro, ürün maliyeti
// ============================================================================

/** Değerlendirilen ay: ayın `enAzAyGunu`. günü geçmişse bu ay (bugüne kadar), değilse önceki ay (süren ayın ilk günleri gürültü olur) */
export function degerlendirmeAyi(today: string): string {
  return Number(today.slice(8, 10)) >= ICGORU_ESIK.enAzAyGunu ? today.slice(0, 7) : shiftMonth(today.slice(0, 7), -1);
}

/** Maliyeti zamdan etkilenen bir ürün (price-impact.ts ProductImpact'in dar hâli) */
export interface UrunEtkisi {
  /** Ekrandaki ad ("Latte Medium") */
  ad: string;
  oncekiOran: number;
  sonrakiOran: number;
  oncekiMarj: number;
  sonrakiMarj: number;
  oncekiDurum: ProductStatus;
  sonrakiDurum: ProductStatus;
  /** "Şimdilik böyle kalsın" denmiş: içgörüye girmez */
  kapali: boolean;
  /**
   * Ürünün fiyatı ve motorun önerdiği fiyat (price-impact.ts productImpacts; AS1-7 öneri modu). Yalnız menüsü panelin ana
   * para biriminde olan şubenin okumasında verilir (ürün fiyatı kartı Türkiye'nin menüsünü değiştirir); yoksa öneri çıkmaz
   */
  fiyat?: UrunFiyati;
}

/** Ürünün bugünkü (taban) fiyatı ve motorun önerdiği fiyat */
export interface UrunFiyati {
  /** Ürünün adı ve boyu (kartın girdisi: menüdeki ad) */
  urun: string;
  boy: "M" | "L" | "Tek";
  /** Bugünkü satış fiyatı (KDV dahil) */
  fiyat: number;
  /** Motorun önerdiği fiyat (hedef fiyat ile zammı yansıtan fiyatın küçüğü, 5'e yukarı) */
  onerilen: number;
  /** Önerinin dayanağı: hedef maliyet oranı ya da zammın fiyata yansıması */
  dayanak: "target" | "keep";
  /** Maliyet oranı hedefin üstünde ve fiyat önerilenin altında (zam uyarısının "fiyata bakın"ı) */
  gerekli: boolean;
}

const BOYLAR = new Set<string>(["M", "L", "Tek"]);

/**
 * price-impact.ts ProductImpact (+ onay) → dar hâl; reçete adı "Latte|Medium" → "Latte Medium". `fiyatli`: ürünün fiyatı ve
 * motorun önerdiği fiyat da alınır (asistanın önerisi için; yalnız ana para birimindeki şubenin okumasında)
 */
export function urunEtkisiOf(
  i: {
    key: string;
    ratioBefore: number;
    ratioAfter: number;
    marginBefore: number;
    marginAfter: number;
    statusBefore: ProductStatus;
    statusAfter: ProductStatus;
    acknowledged?: boolean;
    name?: string;
    size?: string;
    price?: number;
    suggestedPrice?: number;
    basis?: "target" | "keep";
    needsPrice?: boolean;
  },
  fiyatli = false,
): UrunEtkisi {
  const fiyat =
    fiyatli && typeof i.name === "string" && typeof i.size === "string" && BOYLAR.has(i.size) && Number.isFinite(i.price) && Number.isFinite(i.suggestedPrice)
      ? { urun: i.name, boy: i.size as UrunFiyati["boy"], fiyat: i.price!, onerilen: i.suggestedPrice!, dayanak: i.basis === "keep" ? ("keep" as const) : ("target" as const), gerekli: i.needsPrice === true }
      : null;
  return {
    ad: i.key.replace("|", " "),
    oncekiOran: i.ratioBefore,
    sonrakiOran: i.ratioAfter,
    oncekiMarj: i.marginBefore,
    sonrakiMarj: i.marginAfter,
    oncekiDurum: i.statusBefore,
    sonrakiDurum: i.statusAfter,
    kapali: i.acknowledged === true,
    ...(fiyat ? { fiyat } : {}),
  };
}

/**
 * Ürünün fiyat önerisi (AS1-7): fiyatı motorun önerdiğinin altında kalan ürün için ürün fiyatı kartının taslağı. Fiyat
 * motorun kendisinin (`suggestedPrice`; reçete kartındaki önerilen fiyat ya da zammın payı); burada hesap yok. Fiyat bilgisi
 * yoksa, "böyle kalsın" denmişse ya da fiyat zaten önerilenin üstündeyse null
 */
export function fiyatOnerisi(u: UrunEtkisi, para: ParaBicimi): IcgoruOnerisi | null {
  const f = u.fiyat;
  if (!f || u.kapali || !f.gerekli || !(f.onerilen > f.fiyat)) return null;
  return {
    islem: "urun_fiyati_degistir",
    girdi: { urun: f.urun, boy: f.boy, yeniFiyat: f.onerilen },
    metin: `${u.ad} fiyatı ${para.money(f.fiyat)} → ${para.money(f.onerilen)}`,
    neden:
      f.dayanak === "keep"
        ? "Önerilen fiyat zammı fiyata yansıtır: zamdan önceki maliyet oranını korur."
        : "Önerilen fiyat hedef maliyet oranını tutturan fiyattır (ürün kartındaki önerilen fiyat).",
  };
}

/** Listedeki ilk önerisi olan ürünün önerisi (listenin kendi sırasıyla: en çok etkilenen önce) */
function ilkOneri(urunler: readonly UrunEtkisi[], para: ParaBicimi | undefined): { oneri: IcgoruOnerisi } | Record<string, never> {
  if (!para) return {};
  for (const u of urunler) {
    const o = fiyatOnerisi(u, para);
    if (o) return { oneri: o };
  }
  return {};
}

/** Bir şubenin hesap motorundan çıkan olguları (modelOlgulari) */
export interface ModelOlgulari {
  /** Değerlendirilen ay (YYYY-MM) */
  ay: string;
  /** KDV hariç ciro (ModPOS + online; Gelir-gider'in cirosu); girilmemişse null */
  netCiro: number | null;
  /** Kayıtlı zayi maliyeti (malzeme; ikram değil) */
  zayiMaliyeti: number;
  /** Personel gideri ÷ netCiro'nun payı olan tutar; ücret girilmemişse null. Metne tutar girmez, yalnız oran */
  personelOrani: number | null;
  /** Son 30 günde maliyeti artan ürünler */
  urunler: readonly UrunEtkisi[];
}

/**
 * Hesap motorundan olgular: değerlendirilen ayın (degerlendirmeAyi) Gelir-gider hücreleri ve zayi özeti. Personel için yalnız
 * oran çıkar (Gelir-gider'in personel bölümü ÷ ciro; İşçilik / ciro raporundaki ayın oranı): ne kişi adı ne maaş taşınır.
 */
export function modelOlgulari(model: Model, today: string, urunler: readonly UrunEtkisi[] = []): ModelOlgulari {
  const ay = degerlendirmeAyi(today);
  const c = model.pnlMonth(ay);
  const netCiro = c.revenueTotalNet !== null && c.revenueTotalNet > 0 ? c.revenueTotalNet : null;
  const personel = c.sections.personel;
  return {
    ay,
    netCiro,
    zayiMaliyeti: model.wasteSummary(ay).zayi.cost,
    personelOrani: netCiro !== null && personel > 0 ? personel / netCiro : null,
    urunler,
  };
}

/** Zayi (fire) maliyetinin ciroya oranı */
export function fireIcgorusu(g: { sube: IcgoruSube; onek: boolean }, o: Pick<ModelOlgulari, "ay" | "netCiro" | "zayiMaliyeti">, para: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.fire;
  if (o.netCiro === null || !(o.zayiMaliyeti > 0)) return null;
  const oran = o.zayiMaliyeti / o.netCiro;
  if (oran < e.orta) return null;
  const m = icgoruMetin(dil);
  const { monthLabel, pct } = ortakBicim(dil);
  const konu = m.fire.konu(pct(oran, 1));
  return {
    id: `fire:${g.sube.id}`,
    tur: "fire",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: `${paraDilde(para, dil).tl(o.zayiMaliyeti)} · ${monthLabel(o.ay)}`,
    neden: m.fire.neden(monthLabel(o.ay), pct(e.orta, 1), pct(e.yuksek, 0)),
    href: "/panel/zayi",
    bak: m.bak.zayi,
    onem: oran >= e.yuksek ? "yuksek" : "orta",
    ton: "kotu",
    siddet: oran / e.orta,
  };
}

/** Personel giderinin ciroya oranı hedefin üstündeyse (yalnız oran; kişi adı ve maaş metne girmez) */
export function personelCiroIcgorusu(g: { sube: IcgoruSube; onek: boolean }, o: Pick<ModelOlgulari, "ay" | "personelOrani">, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.personelCiro;
  if (o.personelOrani === null || o.personelOrani <= e.hedef) return null;
  const m = icgoruMetin(dil);
  const { monthLabel, pct } = ortakBicim(dil);
  const konu = m.personel.konu(pct(o.personelOrani, 1));
  return {
    id: `personel-ciro:${g.sube.id}`,
    tur: "personel-ciro",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: m.personel.rakam(pct(e.hedef, 0), monthLabel(o.ay)),
    neden: m.personel.neden(monthLabel(o.ay), pct(e.yuksek, 0)),
    href: "/panel/raporlar/iscilik",
    bak: m.bak.iscilik,
    onem: o.personelOrani >= e.yuksek ? "yuksek" : "orta",
    ton: "kotu",
    siddet: o.personelOrani / e.hedef,
  };
}

/** Ürün içgörüsünün konusu ve rakamı; imzası (`anahtar`) hep Türkçesinden, birleşme iki dilde aynı olsun */
const urunMetni = (tur: "maliyet" | "marj", n: number, ad: string, once: number, sonra: number, dil: Dil) => {
  const { num, pct } = ortakBicim(dil);
  const m = icgoruMetin(dil)[tur];
  return { konu: m.konu(num(n)), rakam: m.rakam(boyluUrunAdi(ad, dil), pct(once, 0), pct(sonra, 0)) };
};

/**
 * Maliyet oranı artan ürünler (zam penceresinde; "böyle kalsın" denenler hariç). `para` verilirse ve ürünlerden birinin
 * fiyatı motorun önerdiğinin altındaysa asistanın önerisi de (AS1-7; öteki alanlar aynı)
 */
export function maliyetOraniIcgorusu(g: { sube: IcgoruSube; onek: boolean }, urunler: readonly UrunEtkisi[], para?: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.maliyetOrani;
  const artan = urunler.filter((u) => !u.kapali && u.sonrakiOran - u.oncekiOran >= e.enAzPuan).sort((a, b) => b.sonrakiOran - b.oncekiOran - (a.sonrakiOran - a.oncekiOran));
  if (!artan.length) return null;
  const top = artan[0];
  const puan = top.sonrakiOran - top.oncekiOran;
  const m = icgoruMetin(dil);
  const metni = (d: Dil) => urunMetni("maliyet", artan.length, top.ad, top.oncekiOran, top.sonrakiOran, d);
  const { konu, rakam } = metni(dil);
  const imza = metni("tr");
  const yuksek = puan >= e.yuksekPuan || artan.length >= e.yuksekSayi;
  const orta = puan >= e.ortaPuan || artan.length >= e.ortaSayi;
  return {
    id: `maliyet-orani:${g.sube.id}`,
    tur: "maliyet-orani",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam,
    neden: m.maliyet.neden(ortakBicim(dil).num(e.enAzPuan * 100)),
    href: "/panel/urunler#zamlar",
    bak: m.bak.zamlar,
    onem: yuksek ? "yuksek" : orta ? "orta" : "dusuk",
    ton: "kotu",
    siddet: puan / e.ortaPuan,
    anahtar: `maliyet-orani|${imza.konu}|${imza.rakam}`,
    ...ilkOneri(artan, para),
  };
}

/**
 * Marjı hedefin altına inen ürünler: zamdan önce "İyi" olup şimdi "Dikkat" ya da "Düşük kâr" olanlar. `para` verilirse
 * asistanın önerisi de (maliyetOraniIcgorusu gibi)
 */
export function marjDusenIcgorusu(g: { sube: IcgoruSube; onek: boolean }, urunler: readonly UrunEtkisi[], para?: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const dusen = urunler
    .filter((u) => !u.kapali && u.oncekiDurum === "İyi" && (u.sonrakiDurum === "Dikkat" || u.sonrakiDurum === "Düşük kâr"))
    .sort((a, b) => b.oncekiMarj - b.sonrakiMarj - (a.oncekiMarj - a.sonrakiMarj));
  if (!dusen.length) return null;
  const top = dusen[0];
  const m = icgoruMetin(dil);
  const metni = (d: Dil) => urunMetni("marj", dusen.length, top.ad, top.oncekiMarj, top.sonrakiMarj, d);
  const { konu, rakam } = metni(dil);
  const imza = metni("tr");
  return {
    id: `marj-dusen:${g.sube.id}`,
    tur: "marj-dusen",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam,
    neden: m.marj.neden,
    href: "/panel/urunler#zamlar",
    bak: m.bak.zamlar,
    onem: dusen.some((u) => u.sonrakiDurum === "Düşük kâr") ? "yuksek" : "orta",
    ton: "kotu",
    // Öbür içgörüler gibi eşiğe oranla (ürün sayısı değil): en çok düşen marj puanı ÷ maliyet oranının "orta" puanı (marjın
    // düşüşü maliyet oranının artışıdır). Sayı şiddet olsaydı 12 ürünlük küçük bir düşüş aynı önemdeki kasa farkının önüne geçerdi
    siddet: (top.oncekiMarj - top.sonrakiMarj) / ICGORU_ESIK.maliyetOrani.ortaPuan,
    anahtar: `marj-dusen|${imza.konu}|${imza.rakam}`,
    ...ilkOneri(dusen, para),
  };
}

// ============================================================================
// Harcama artışı, nakit uyarısı, sık tükenen ürün, karaokenin boş saatleri
// ============================================================================

/**
 * Harcama artışının ve sık tükenenin şiddeti: dikkat eşiği (1), oran ne olursa olsun. Kasa, ciro, fiş, ikram, zayi ve personel
 * notlarınınki 1'den küçük olmaz (eşitlikte TUR_SIRASI onları öne alır): küçük tabanın on katı ya da her gün biten ürün aynı
 * önemdeki kasa eksiğinin önüne geçmez
 */
const SONRAKI_SIDDET = 1;

/** Yeni türlerin ortak girdisi; `adreste`: bağlantı şubeyi taşır ("Tümü"nden açılan ekran notun şubesiyle açılsın) */
interface SubeNotu {
  sube: IcgoruSube;
  onek: boolean;
  adreste?: boolean;
}
const subeParametresi = (g: SubeNotu): string => (g.adreste ? `&${BRANCH_PARAM}=${encodeURIComponent(g.sube.id)}` : "");

/** Önceki aylara göre en çok artan harcama kategorisi (src/lib/calc/gider-artisi.ts giderArtisiOf) */
export interface GiderArtisi {
  /** Değerlendirilen ay (YYYY-MM) */
  ay: string;
  /** Kategorinin okuyanın dilindeki adı; kişiyle ya da ücretle ilgili kategori buraya hiç gelmez (kisiKategorisi) */
  ad: string;
  /** Gelir-gider'de o ayın hücresi ve kıyaslanan ayların ortalaması */
  tutar: number;
  ortalama: number;
  /** Kıyaslanan aylar, eskiden yeniye */
  aylar: readonly string[];
  /** Ay sürüyor: tutar ayın bugüne kadarki kısmı, not "şimdiden" der */
  suren: boolean;
  /** Artış cironun `yuksekCiroPayi` kadarını geçti (geçmediyse oran ne olursa olsun önemli sayılmaz) */
  onemli: boolean;
  /** Şubenin görünümünden: işletme geneli kayıtlar tutarda yok (neden bunu söyler) */
  ortakHaric: boolean;
}

/** Bir harcama kategorisi kendi önceki aylarının belirgin üstünde */
export function giderArtisiIcgorusu(g: SubeNotu, o: GiderArtisi, para: ParaBicimi, dil: Dil = "tr"): Icgoru {
  const e = ICGORU_ESIK.giderArtisi;
  const m = icgoruMetin(dil);
  const { monthLabel, num, pct } = ortakBicim(dil);
  const p = paraDilde(para, dil);
  const oran = o.tutar / o.ortalama - 1;
  // İki kattan sonra yüzde okunmaz ("%160 üstünde"): "2,6 katı"
  const olcu = oran >= 1 ? m.gider.kati(num(oran + 1, 1)) : m.gider.ustunde(pct(oran, 0));
  const konuOf = (kim: string) => m.gider.konu(kim, olcu, e.aySayisi, o.suren);
  const konu = konuOf(m.gider.kim(o.ad));
  // Geçen yılın ayı yılıyla: bağlantının açtığı tabloda (değerlendirilen ayın yılı) o ay yoktur
  const ayAdi = (ay: string) => (ay.slice(0, 4) === o.ay.slice(0, 4) ? monthLabel(ay).replace(/ \d{4}$/, "") : monthLabel(ay));
  return {
    id: `gider-artisi:${g.sube.id}`,
    tur: "gider-artisi",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    ozetBaslik: prefix(g.sube, g.onek, konuOf(m.gider.adsiz), dil),
    rakam: m.gider.rakam(p.tl(o.tutar), monthLabel(o.ay), e.aySayisi, p.tl(o.ortalama), diffText(o.tutar - o.ortalama, para, dil)),
    neden: m.gider.neden(m.gider.aylar(o.aylar.map(ayAdi)), o.ortakHaric),
    href: `/panel/gelir-gider?yil=${o.ay.slice(0, 4)}&ay=${o.ay}${subeParametresi(g)}`,
    bak: m.bak.gelirGider,
    onem: oran >= e.yuksek && o.onemli ? "yuksek" : "orta",
    ton: "kotu",
    siddet: SONRAKI_SIDDET,
  };
}

/**
 * Nakit uyarısı: Nakit planı ekranının planındaki ilk eksi gün (src/lib/cash-plan.ts; burada hesap yok). İşletmenindir, şubenin
 * değil: bakiye tektir. Plan dayanaksızsa susar: bakiye girilmemiş ya da eski, satış tahmini kurulamamış ya da satışlar plandan
 * çıkarılmış (o zaman her plan eksiye düşer). O günün gider adları (`top`: maaş, kişi) metne girmez. `coklu`: birden çok şube
 * varsa başlık işletme geneli olduğunu söyler
 */
export function nakitIcgorusu(plan: CashPlan, coklu: boolean, para: ParaBicimi, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.nakit;
  const { opening, firstNegative: eksi } = plan;
  if (!opening || opening.staleDays > e.bakiyeYasi || !eksi || !(eksi.balance < 0)) return null;
  if (plan.basis.sales.kind === "none" || plan.excluded.includes("sales")) return null;
  const kalan = daysBetween(plan.today, eksi.date);
  if (kalan < 0 || kalan >= e.gun) return null;
  const m = icgoruMetin(dil);
  const { tl } = paraDilde(para, dil);
  const konu = m.nakit.konu(dayLocativeTR(eksi.date, dil));
  return {
    id: "nakit:isletme",
    tur: "nakit",
    sube: null,
    konu,
    baslik: coklu ? m.nakit.isletme(konu) : basHarf(konu, dil),
    rakam: m.nakit.rakam(`−${tl(-eksi.balance)}`, tl(opening.amount), opening.staleDays),
    neden: m.nakit.neden,
    href: "/panel/hatirlaticilar/nakit",
    bak: m.bak.nakit,
    onem: kalan < e.yuksekGun ? "yuksek" : "orta",
    ton: "kotu",
    // Uzak gün 1 (dikkat eşiği), her yakınlaşan hafta 1 artar: bugün 2,9
    siddet: 1 + (e.gun - 1 - kalan) / e.yuksekGun,
  };
}

/** Son 4 haftada en çok ayrı günde "Tükendi" yapılan ürün (src/lib/site-menu/sik-tukenen.ts sikTukenen) */
export interface TukenenOlgusu {
  urun: string;
  /** Ayrı gün sayısı (İşlem geçmişi'nin takvim günü) */
  gun: number;
  /** Son işaretin günü */
  son: string;
  /** Bağlantının arattığı söz ve sayılan pencerenin iki ucu: İşlem geçmişi'nin "Daha eski kayıtlar"ı aynı satırlarla açılır */
  ara: string;
  bas: string;
  bit: string;
  /** "Tümü" seçiliyken yapılmış (şubesiz) işaretler de sayıldı: ekran onları yalnız "Tümü"de gösterir, bağlantı şubeyi taşımaz */
  subesiz?: boolean;
}

/** Sık tükenen ürün: yalnız panelin kartındaki işaretler (kasanın ve sitenin kapatması panelde iz bırakmaz; neden bunu söyler) */
export function tukenenIcgorusu(g: SubeNotu, o: TukenenOlgusu, dil: Dil = "tr"): Icgoru | null {
  const e = ICGORU_ESIK.tukenen;
  if (o.gun < e.orta) return null;
  const m = icgoruMetin(dil);
  const konu = m.tukenen.konu(o.urun, e.gun / 7, o.gun);
  return {
    id: `tukenen:${g.sube.id}`,
    tur: "tukenen",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: m.tukenen.rakam(o.gun, dayMonthTR(o.son, dil)),
    neden: m.tukenen.neden(o.subesiz ?? false),
    href: `/panel/ayarlar?ara=${encodeURIComponent(o.ara)}&bas=${o.bas}&bit=${o.bit}${o.subesiz ? "" : subeParametresi(g)}#gecmis`,
    bak: m.bak.gecmis,
    onem: o.gun >= e.yuksek ? "yuksek" : "orta",
    ton: "kotu",
    siddet: SONRAKI_SIDDET,
  };
}

/** Karaoke odasının son 4 haftadaki en boş saatleri (src/lib/karaoke/bos-saat.ts bosSaatOlgusu); yazılar Doluluk ekranınınki */
export interface KaraokeBosOlgusu {
  /** "Salı–Perşembe 14–17" */
  nerede: string;
  oran: number;
  /** Bloğun ve odanın genel doluluğu, ekrandaki yazılışıyla ("%8") */
  oranYazi: string;
  genelYazi: string;
}

/** Karaokenin boş saatleri: fırsat notu (kötü haber değil), hep en düşük önemde */
export function karaokeBosIcgorusu(g: SubeNotu, o: KaraokeBosOlgusu, dil: Dil = "tr"): Icgoru {
  const m = icgoruMetin(dil);
  const konu = m.karaoke.konu(o.nerede, o.oranYazi);
  return {
    id: `karaoke-bos:${g.sube.id}`,
    tur: "karaoke-bos",
    sube: g.sube,
    konu,
    baslik: prefix(g.sube, g.onek, konu, dil),
    rakam: m.karaoke.rakam(o.oranYazi, o.genelYazi),
    neden: m.karaoke.neden,
    href: "/panel/karaoke/doluluk",
    bak: m.bak.doluluk,
    onem: "dusuk",
    ton: "bilgi",
    siddet: 1 - o.oran / ICGORU_ESIK.karaokeBos.enCokOran,
  };
}

// ============================================================================
// Şube şube birleştirme ve sıralama
// ============================================================================

export interface SubeGirdisi extends Omit<CiroGirdisi, "onek"> {
  /** Şubenin kasa raporları (kasa farkı eğilimi için); okunamadıysa verilmez */
  kasaFarklari?: readonly KasaFarkiGunu[];
  /** Hesap motorundan olgular; yüklenmediyse (hafif kip, okunamadı) verilmez */
  model?: ModelOlgulari | null;
  /** Harcama artışı, sık tükenen ürün ve karaokenin boş saatleri; yoksa (hafif kip, veri az, okunamadı) verilmez */
  gider?: GiderArtisi | null;
  tukenen?: TukenenOlgusu | null;
  karaoke?: KaraokeBosOlgusu | null;
  /** Harcama artışının ve tükenenin bağlantısı şubeyi taşısın ("Tümü"nden açılınca) */
  adresteSube?: boolean;
}

/** Bir şubenin bütün içgörüleri (sıralanmamış); tutarlar şubenin para biriminde (`para`: subeParasi(şube)) */
export function subeIcgoruleri(g: SubeGirdisi, onek: boolean, para: ParaBicimi, dil: Dil = "tr"): Icgoru[] {
  const sube: IcgoruSube = { id: g.sube.id, name: g.sube.name };
  const out: (Icgoru | null)[] = [...kasaIcgoruleri({ ...g, onek }, para, dil)];
  if (g.kasaFarklari) out.push(kasaFarkiIcgorusu({ sube, onek }, kasaFarkiSerisi(g.kasaFarklari, g.today), para, dil));
  if (g.model) {
    out.push(fireIcgorusu({ sube, onek }, g.model, para, dil));
    out.push(personelCiroIcgorusu({ sube, onek }, g.model, dil));
    out.push(maliyetOraniIcgorusu({ sube, onek }, g.model.urunler, para, dil));
    out.push(marjDusenIcgorusu({ sube, onek }, g.model.urunler, para, dil));
  }
  const not: SubeNotu = { sube, onek, adreste: g.adresteSube };
  if (g.gider) out.push(giderArtisiIcgorusu(not, g.gider, para, dil));
  if (g.tukenen) out.push(tukenenIcgorusu(not, g.tukenen, dil));
  if (g.karaoke) out.push(karaokeBosIcgorusu(not, g.karaoke, dil));
  return out.filter((x): x is Icgoru => x !== null);
}

/**
 * Sıra: önem (yüksek, orta, düşük), sonra şiddet (eşiğine oranı, büyük önce), sonra tür sırası, sonra şubelerin verilme
 * sırası (ekrandaki şube sırası). İyi haber hep düşük önemde, yani sonda.
 */
export function icgoruSirala(list: readonly Icgoru[]): Icgoru[] {
  const sira = new Map(list.map((x, i) => [x, i]));
  return [...list].sort(
    (a, b) =>
      ONEM_SIRASI[a.onem] - ONEM_SIRASI[b.onem] ||
      b.siddet - a.siddet ||
      TUR_SIRASI.indexOf(a.tur) - TUR_SIRASI.indexOf(b.tur) ||
      (sira.get(a) ?? 0) - (sira.get(b) ?? 0),
  );
}

/**
 * Şubelerin içgörülerini birleştirir ve sıralar. Reçete ve hammadde şubeler arasında ortaktır: ürün maliyeti içgörüsü bütün
 * şubelerde aynı çıkıyorsa (aynı içerik imzası) tek içgörü olur ("Tüm şubeler: …"); şubenin kendi fiyatıyla farklı çıkıyorsa
 * her şubenin kendisi kalır. Öteki içgörüler şube şube ayrıdır. `isletme`: şubenin değil işletmenin notları (nakit uyarısı);
 * yalnız sıraya girer.
 */
export function icgoruBirlestir(perSube: readonly (readonly Icgoru[])[], dil: Dil = "tr", isletme: readonly Icgoru[] = []): Icgoru[] {
  const hepsi = [...perSube.flat(), ...isletme];
  const subeSayisi = perSube.length;
  if (subeSayisi < 2) return icgoruSirala(hepsi);
  const gruplar = new Map<string, Icgoru[]>();
  // Asistanın önerisi de eşlikte (AS1-7): aynı metinli içgörü farklı taslak taşıyorsa her şubenin kendisi kalır
  const eslik = (x: Icgoru) => (x.oneri ? `${x.anahtar}|${JSON.stringify(x.oneri)}` : x.anahtar!);
  for (const x of hepsi) if (x.anahtar) gruplar.set(eslik(x), [...(gruplar.get(eslik(x)) ?? []), x]);
  const birlesen = new Set<Icgoru>();
  const ortak: Icgoru[] = [];
  for (const [, grup] of gruplar) {
    if (grup.length !== subeSayisi) continue;
    for (const x of grup) birlesen.add(x);
    const ilk = grup[0];
    ortak.push({ ...ilk, id: `${ilk.tur}:hepsi`, sube: null, baslik: icgoruMetin(dil).tumSubeler(ilk.konu) });
  }
  return icgoruSirala([...hepsi.filter((x) => !birlesen.has(x)), ...ortak]);
}

/** Kartın ilk görünen kısmı: en önemli `n` içgörü (sıralı listeden) */
export const ilkIcgoruler = (list: readonly Icgoru[], n: number): Icgoru[] => list.slice(0, n);
