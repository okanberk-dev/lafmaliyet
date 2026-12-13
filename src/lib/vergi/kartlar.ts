/**
 * Vergi ekranının görünüm modeli (saf): beş kart, ekranın başındaki not ve şirket tipi. Her kart rakamını (100 ₺'ye
 * yuvarlanmış), son gününü (VUK 18'e göre), ikinci satırlarını ve tek satırlık "Nasıl hesaplandı"sını taşır; kartın
 * altında aynı not durur: "Tahmin; kesin rakam muhasebecinizde." Şirket tipi seçilmemişken kâr vergisi ve geçici vergi
 * kartları rakam göstermez ("Şirket tipini seçin"); KDV ve maaş kartları tipten bağımsızdır. Veriyi sunucu kurar
 * (src/server/data/vergi.ts loadVergiEkrani: Türk lirasıyla çalışan şubeler birlikte, yurt dışı şube yok). Saf modül;
 * tests/vergi-sade.test.ts.
 */

import { tl } from "../format";
import { monthEnd, monthTitleTR, type ReminderRow, shiftMonth } from "../reminders";

import { asgariDurumu, beyandaKalan, geciciDonemler, gelirVergisi, ikiTaksit, karPayiStopaji, type KdvAyi, kdvZinciri, oranliVergi, yuzlukYuvarla } from "./hesap";
import { tahminiYilNotu, vergiKurallari } from "./kurallar";
import type { VergiKurallari } from "./kurallar-2026";
import { kurulusYiliOf, kurumMu, SECILMEDI, SIRKET_TIPI_ADLARI, type SirketAyari, type SirketTipi } from "./sirket";
import { aylikGun, ceyrekSonAyi, geciciGun, sonBitenCeyrek, type TakvimSatiri, vergiTakvimi, vukSonGun, yasalGunMetni, yillikGun } from "./takvim";

export const FIRMA_NOTU = "Firma geneli: Türk lirasıyla çalışan şubeler birlikte; yurt dışı şube dahil değil.";
export const TAHMIN_NOTU = "Tahmin; kesin rakam muhasebecinizde.";
export const SIRKET_TIPINI_SECIN = "Şirket tipini seçin";
/** Takvimin ufku (gün) */
export const TAKVIM_GUN = 60;

export interface VergiGirdisi {
  /** Bugün (YYYY-MM-DD, Türkiye) */
  today: string;
  sirket: SirketAyari;
  /** Hesap döneminin başı (bordro ayarı; YYYY-MM-DD) */
  periodStart: string;
  /** KDV zincirinin ayları, sıralı: zincirin başından (yıl başı ya da hesap döneminin başı) geçen aya; `tevkifat` KDV-2 */
  kdvAylari: readonly (KdvAyi & { tevkifat: number })[];
  /** Gelir-gider'in ay ay kârı: ciro girilmiş aylar (bu ay dahil), geçen yıldan bu yıla */
  karAylari: readonly { month: string; profit: number }[];
  /** Gideri olup cirosu girilmemiş aylar (kâra girmedi) */
  eksikAylar?: readonly string[];
  /** Geçen ayın bordrosu ve sabit giderlerin stopajı; personel ve stopaj yoksa null */
  maas: { gv: number; dv: number; sgk: number; kisi: number; stopaj: number } | null;
  /** Bordro kurallarının notu (yılın bordro değerleri girilmediyse) */
  maasNotlari?: readonly string[];
  hatirlaticilar: readonly Pick<ReminderRow, "kind" | "title" | "dueDate" | "repeat" | "active">[];
}

export interface KartSatiri {
  etiket: string;
  /** 100 ₺'ye yuvarlanmış; null: tutarsız satır (yalnız not) */
  tutar: number | null;
  not?: string;
}

export interface SonGun {
  etiket: string;
  /** Yasal son gün (YYYY-MM-DD) */
  tarih: string;
  /** "28 Aralık Pazartesi (26 Aralık Cumartesi yerine)" */
  metin: string;
}

export type KartKey = "kdv" | "kar" | "gecici" | "maas";

export interface VergiKarti {
  key: KartKey;
  baslik: string;
  /** "Kasım 2026", "2026 yılı", "2026/3. dönem" */
  donem: string;
  tutarEtiketi: string;
  /** Ana rakam (100 ₺'ye yuvarlanmış); rakamsız kartta null */
  tutar: number | null;
  /** Rakamsız kartın metni ("Şirket tipini seçin"); rakamlı kartta null */
  rakamsiz: string | null;
  satirlar: KartSatiri[];
  sonGunler: SonGun[];
  notlar: string[];
  /** "Nasıl hesaplandı" (tek satır) */
  nasil: string;
}

export interface TakvimKarti {
  baslik: string;
  gun: number;
  satirlar: TakvimSatiri[];
  notlar: string[];
}

export interface VergiEkrani {
  bugun: string;
  firmaNotu: string;
  tahminNotu: string;
  /** Şirket tipi; `ayar` kayıtlı hâli (ekrandaki seçim kutusunun başlangıcı) */
  sirket: { tip: SirketTipi | null; ad: string; kurum: boolean; ayar: SirketAyari };
  kartlar: VergiKarti[];
  takvim: TakvimKarti;
  /** Yılın vergi değerleri girilmediyse uyarı; yoksa null */
  uyari: string | null;
}

const Y = yuzlukYuvarla;
const yuzde = (v: number) => `%${(v * 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
const son = (etiket: string, nominal: string): SonGun => {
  const g = vukSonGun(nominal);
  return { etiket, tarih: g.tarih, metin: yasalGunMetni(g) };
};

/**
 * Kâr vergisi kartının yılı: 30 Nisan Y'ye kadar geçen yıl (beyanı yaklaşıyor) hesap dönemindeyse Y−1, değilse Y (eski
 * modülün varsayılan yılı)
 */
export function karYiliOf(today: string, periodStart: string): number {
  const y = Number(today.slice(0, 4));
  return today <= `${y}-04-30` && `${y - 1}-12-31` >= periodStart ? y - 1 : y;
}

/** Yılın hesap dönemindeki ay sayısı: yılbaşından ya da hesap döneminin başının ayından Aralık'a (kıst dönem) */
export function donemAySayisi(yil: number, periodStart: string): number {
  const bas = Number(periodStart.slice(0, 4));
  if (bas > yil) return 0;
  return bas < yil ? 12 : 13 - Number(periodStart.slice(5, 7));
}

/** Yılın kârı (verilen aya kadar, o ay dahil) */
const karToplam = (g: VergiGirdisi, yil: number, sonAy = `${yil}-12`) =>
  g.karAylari.filter((a) => a.month.startsWith(`${yil}-`) && a.month <= sonAy).reduce((s, a) => s + a.profit, 0);

/** Şirket tipine göre yıllık kâr vergisi */
function yillikVergi(tip: SirketTipi, kar: number, k: VergiKurallari): number {
  return tip === "sahis" ? gelirVergisi(kar, k.gelirTarifesi.deger) : oranliVergi(kar, k.kurumlarOrani.deger);
}

/** Tipin geçici vergi oranı */
const geciciOrani = (tip: SirketTipi, k: VergiKurallari) => (tip === "sahis" ? k.geciciSahis.deger : k.geciciKurum.deger);

/** Yılın dört (ya da verilen sayıda) çeyreğinin geçici vergisi, kümülatif */
function yilinGecicileri(g: VergiGirdisi, tip: SirketTipi, yil: number, ceyrekSayisi: number, k: VergiKurallari) {
  const kumulatif = Array.from({ length: ceyrekSayisi }, (_, i) => karToplam(g, yil, ceyrekSonAyi(yil, i + 1)));
  return geciciDonemler(kumulatif, geciciOrani(tip, k));
}

// ---------------------------------------------------------------- 1. KDV

function kdvKarti(g: VergiGirdisi, k: VergiKurallari): { kart: VergiKarti; tevkifat: number } {
  const gecen = shiftMonth(g.today.slice(0, 7), -1);
  const zincir = kdvZinciri(g.kdvAylari);
  const ay = zincir.find((z) => z.month === gecen) ?? null;
  const tevkifat = g.kdvAylari.find((a) => a.month === gecen)?.tevkifat ?? 0;
  const satirlar: KartSatiri[] = [];
  const sonGunler: SonGun[] = [son("KDV beyanı ve ödemesi", aylikGun(gecen, k.gunler.kdv1.deger))];
  if (ay) {
    satirlar.push({ etiket: "Satışların KDV'si", tutar: Y(ay.satis) }, { etiket: "Alışların KDV'si (fatura ve harcama)", tutar: Y(ay.alis) });
    if (ay.devredenOnceki > 0) satirlar.push({ etiket: "Önceki aydan devreden", tutar: Y(ay.devredenOnceki) });
    if (ay.devreden > 0) satirlar.push({ etiket: "Sonraki aya devreden", tutar: Y(ay.devreden) });
  }
  if (tevkifat > 0) {
    const kdv2 = son("KDV-2 (tevkifat)", aylikGun(gecen, k.gunler.kdv2.deger));
    satirlar.push({ etiket: "KDV-2 (tevkifat)", tutar: Y(tevkifat), not: `Ayrı beyan; son gün ${kdv2.metin}` });
    sonGunler.push(kdv2);
  }
  return {
    tevkifat,
    kart: {
      key: "kdv",
      baslik: "KDV",
      donem: monthTitleTR(gecen),
      tutarEtiketi: "Ödenecek KDV",
      tutar: ay ? Y(ay.odenecek) : null,
      rakamsiz: ay ? null : "Geçen ay hesap döneminden önce; KDV hesabı yok.",
      satirlar,
      sonGunler,
      notlar: [],
      nasil:
        "Geçen ayın satış KDV'si (kasa cirosu ve online satış) − faturaların ve harcamaların KDV'si − önceki aydan devreden; eksi çıkarsa sonraki aya devreder. Devreden yıl başından zincirlenir; karaoke box ve ortak adına alınan faturalar dahil değil.",
    },
  };
}

// ---------------------------------------------------------------- 2. Yılın kâr vergisi

function rakamsizKart(key: KartKey, baslik: string, donem: string, tutarEtiketi: string, nasil: string): VergiKarti {
  return { key, baslik, donem, tutarEtiketi, tutar: null, rakamsiz: SIRKET_TIPINI_SECIN, satirlar: [], sonGunler: [], notlar: [], nasil };
}

function karKarti(g: VergiGirdisi, tip: SirketTipi | null): { kart: VergiKarti; tutarlar: Record<string, number> } {
  const yil = karYiliOf(g.today, g.periodStart);
  const { kurallar: k, tahmini } = vergiKurallari(yil);
  const donem = `${yil} yılı`;
  const baslik = "Yılın kâr vergisi";
  if (!tip) return { kart: rakamsizKart("kar", baslik, donem, "Tahmini vergi", "Şahıs şirketinde gelir vergisi tarifesi, limited ve anonimde %25 kurumlar vergisi; tip seçilince hesaplanır."), tutarlar: {} };
  const buAy = g.today.slice(0, 7);
  const bitti = yil < Number(g.today.slice(0, 4));
  const kar = karToplam(g, yil);
  const vergi = yillikVergi(tip, kar, k);
  const ayAdedi = g.karAylari.filter((a) => a.month.startsWith(`${yil}-`)).length;
  const satirlar: KartSatiri[] = [{ etiket: bitti ? "Yılın kârı (Gelir-gider)" : "Bugüne kadarki kâr (Gelir-gider)", tutar: Y(kar), not: `${ayAdedi} ay` }];
  const tutarlar: Record<string, number> = {};
  const notlar: string[] = [];

  if (!bitti) {
    // Bu hızla yıl sonunda: biten ayların ortalaması × yılın hesap dönemindeki ay sayısı
    const biten = g.karAylari.filter((a) => a.month.startsWith(`${yil}-`) && a.month < buAy);
    if (biten.length) {
      const yilSonu = (biten.reduce((s, a) => s + a.profit, 0) / biten.length) * donemAySayisi(yil, g.periodStart);
      satirlar.push({ etiket: "Bu hızla yıl sonunda", tutar: Y(yillikVergi(tip, yilSonu, k)), not: `yıl sonu kârı ${tl(Y(yilSonu))} (biten ${biten.length} ayın ortalamasıyla)` });
    }
  } else {
    // Biten yıl: yıl içinde ödenen geçici vergiler (tahmini) düşülür; şahısta kalan iki taksit
    const gecici = yilinGecicileri(g, tip, yil, 4, k).reduce((s, d) => s + d.odenecek, 0);
    const kalan = beyandaKalan(vergi, gecici);
    satirlar.push({ etiket: "Geçici vergilerle ödenen (tahmini)", tutar: Y(gecici) }, { etiket: "Beyanda kalan", tutar: Y(kalan) });
    if (tip === "sahis") {
      // İki taksidin yuvarlanmışı kalanın yuvarlanmışını tutsun (41.250 + 41.250 → 41.300 + 41.200)
      const t1 = Y(ikiTaksit(kalan)[0]);
      const t2 = Y(kalan) - t1;
      satirlar.push({ etiket: "1. taksit (Mart sonu)", tutar: t1 }, { etiket: "2. taksit (Temmuz sonu)", tutar: t2 });
      tutarlar[`gelir1:${yil}`] = t1;
      tutarlar[`gelir2:${yil}`] = t2;
    } else tutarlar[`kurumlar:${yil}`] = Y(kalan);
  }

  const sonGunler: SonGun[] = [];
  if (tip === "sahis") {
    const { beyan, taksitler } = k.gunler.gelirAylari.deger;
    sonGunler.push(son("Beyan ve 1. taksit", yillikGun(yil, Math.max(beyan, taksitler[0]))), son("2. taksit", yillikGun(yil, taksitler[1])));
    notlar.push("Ortaklıkta kâr ortaklara payları oranında bölünür ve her ortak kendi beyanını verir; bu tahmin tek sahip içindir.");
  } else {
    sonGunler.push(son("Beyan ve ödeme", yillikGun(yil, k.gunler.kurumlarAyi.deger)));
    const { oran, muafDonem } = k.asgariKurumlar.deger;
    const a = asgariDurumu(yil, g.sirket.firstActivity, kurulusYiliOf(g.sirket, g.periodStart), muafDonem);
    const asgari = oranliVergi(kar, oran);
    const etiket = `Asgari kurumlar vergisi (${yuzde(oran)})`;
    if (a.durum === "muaf") satirlar.push({ etiket, tutar: null, not: `Muaf: ilk ${muafDonem} hesap dönemi (${a.muafSon! - muafDonem + 1}–${a.muafSon})` });
    else {
      const bagi = `bu veriyle bağlamaz (${yuzde(k.kurumlarOrani.deger)}'lik vergi daha yüksek); indirim ve istisna varsa muhasebeciniz bakar`;
      satirlar.push({ etiket, tutar: Y(asgari), not: a.durum === "bilinmiyor" ? `Muafiyet bilinmiyor (ilk kuruluş sorusu yanıtsız); ${bagi}` : bagi });
    }
    const stopajOrani = k.karPayiStopaji.deger;
    notlar.push(
      kar > vergi
        ? `Kâr dağıtılırsa ortağa ${yuzde(stopajOrani)} stopaj: vergi sonrası kârın tamamı (${tl(Y(kar - vergi))}) dağıtılırsa ${tl(Y(karPayiStopaji(kar - vergi, stopajOrani)))}.`
        : `Kâr dağıtılırsa ortağa ${yuzde(stopajOrani)} stopaj kesilir.`,
    );
  }
  notlar.push("Gelir-gider'in kârıdır (kasa cirosu, yönetim verisi): beyandaki matrah mali Z'ye, demirbaşın amortismanına ve indirilemeyen giderlere göre farklı olabilir.");
  const eksik = (g.eksikAylar ?? []).filter((m) => m.startsWith(`${yil}-`));
  if (eksik.length) notlar.push(`${eksik.map(monthTitleTR).join(", ")}: ciro girilmedi; ${eksik.length > 1 ? "bu ayların" : "o ayın"} gideri kâra girmedi.`);
  if (tahmini) notlar.push(tahminiYilNotu(yil)!);
  return {
    tutarlar,
    kart: {
      key: "kar",
      baslik,
      donem,
      tutarEtiketi: bitti ? "Yılın vergisi" : "Bugüne kadarki kârın vergisi",
      tutar: Y(vergi),
      rakamsiz: null,
      satirlar,
      sonGunler,
      notlar,
      nasil:
        tip === "sahis"
          ? `${yil} kârı × ${k.yil} gelir vergisi tarifesi (ücret dışı; ${yuzde(k.gelirTarifesi.deger[0].rate)}–${yuzde(k.gelirTarifesi.deger.at(-1)!.rate)} dilimli).`
          : `${yil} kârı × ${yuzde(k.kurumlarOrani.deger)} kurumlar vergisi.`,
    },
  };
}

// ---------------------------------------------------------------- 3. Geçici vergi

function geciciKarti(g: VergiGirdisi, tip: SirketTipi | null): { kart: VergiKarti; key: string; tutar: number | null } {
  const { yil, ceyrek } = sonBitenCeyrek(g.today);
  const { kurallar: k, tahmini } = vergiKurallari(yil);
  const donem = `${yil}/${ceyrek}. dönem`;
  const key = `gecici:${yil}-${ceyrek}`;
  if (!tip) return { key, tutar: null, kart: rakamsizKart("gecici", "Geçici vergi", donem, "Bu dönemin tahmini", "Şahısta %15, limited ve anonimde %25; tip seçilince hesaplanır.") };
  const oran = geciciOrani(tip, k);
  const d = yilinGecicileri(g, tip, yil, ceyrek, k)[ceyrek - 1];
  const tutar = Y(d.odenecek);
  const notlar: string[] = [];
  if (tahmini) notlar.push(tahminiYilNotu(yil)!);
  // Oran kaynakla doğrulanmadıysa kesin gibi yazılmaz (şahsın %15'i: harita §3 "muhtemel")
  if ((tip === "sahis" ? k.geciciSahis : k.geciciKurum).dogrulama !== "doğrulandı") notlar.push(`${yuzde(oran)} oranı resmî metinden doğrulanmadı; muhasebecinize teyit ettirin.`);
  return {
    key,
    tutar,
    kart: {
      key: "gecici",
      baslik: "Geçici vergi",
      donem,
      tutarEtiketi: "Bu dönemin tahmini",
      tutar,
      rakamsiz: null,
      satirlar: [
        { etiket: "Yıl başından dönem sonuna kâr", tutar: Y(d.kumulatifKar) },
        { etiket: `Hesaplanan (${yuzde(oran)})`, tutar: Y(d.hesaplanan) },
        { etiket: "Önceki dönemlerin tahmini", tutar: Y(d.onceki) },
      ],
      sonGunler: [son("Beyan ve ödeme", geciciGun(yil, ceyrek, k.gunler.gecici.deger))],
      notlar,
      nasil: `${yil} başından ${ceyrek}. dönemin sonuna kâr × ${yuzde(oran)} − önceki dönemlerin tahmini; eksi çıkarsa 0.`,
    },
  };
}

// ---------------------------------------------------------------- 4. Maaş vergileri ve SGK

function maasKarti(g: VergiGirdisi, k: VergiKurallari): VergiKarti {
  const gecen = shiftMonth(g.today.slice(0, 7), -1);
  const m = g.maas;
  const muhtasar = m ? m.gv + m.dv + m.stopaj : 0;
  const satirlar: KartSatiri[] = [];
  const notlar = [...(g.maasNotlari ?? [])];
  if (m) {
    satirlar.push({ etiket: "Ücretin gelir vergisi", tutar: Y(m.gv) }, { etiket: "Ücretin damga vergisi", tutar: Y(m.dv) });
    if (m.stopaj > 0) satirlar.push({ etiket: "Stopaj (kira, serbest meslek, reklam)", tutar: Y(m.stopaj) });
    // SGK'nın günü doğrulanmadıysa gün yazılmaz
    const sgkGun = k.gunler.sgk.dogrulama === "doğrulandı" ? `son gün ${son("SGK", monthEnd(`${shiftMonth(gecen, 1)}-01`)).metin}` : "son günü muhasebecinize sorun";
    satirlar.push({ etiket: "SGK primi (ayrı ödeme)", tutar: Y(m.sgk), not: `${m.kisi} kişi; ${sgkGun}` });
  } else notlar.push("Geçen ay bordrolu personel ve stopajlı sabit gider yok.");
  return {
    key: "maas",
    baslik: "Maaş vergileri ve SGK",
    donem: monthTitleTR(gecen),
    tutarEtiketi: "Muhtasarla ödenecek",
    tutar: Y(muhtasar),
    rakamsiz: null,
    satirlar,
    sonGunler: [son("Muhtasar ve prim hizmet", aylikGun(gecen, k.gunler.muhtasar.deger))],
    notlar,
    nasil: "Personel bordrosundan (netten brüt, yılın bordro kuralları): ücretin gelir ve damga vergisi + sabit giderlerdeki stopaj. SGK dört pay; asgari ücret desteği açıksa düşülmüş.",
  };
}

// ---------------------------------------------------------------- Ekran

/** Vergi ekranının bütün kartları */
export function vergiEkrani(g: VergiGirdisi): VergiEkrani {
  const tip = g.sirket.companyType;
  const gecen = shiftMonth(g.today.slice(0, 7), -1);
  const gecenYil = Number(gecen.slice(0, 4));
  const { kurallar: k } = vergiKurallari(gecenYil);
  const kdv = kdvKarti(g, k);
  const kar = karKarti(g, tip);
  const gecici = geciciKarti(g, tip);
  const maas = maasKarti(g, k);
  const tutarlar: Record<string, number> = { ...kar.tutarlar };
  if (kdv.kart.tutar !== null) tutarlar[`kdv1:${gecen}`] = kdv.kart.tutar;
  if (kdv.tevkifat > 0) tutarlar[`kdv2:${gecen}`] = Y(kdv.tevkifat);
  tutarlar[`muhtasar:${gecen}`] = maas.tutar!;
  if (gecici.tutar !== null) tutarlar[gecici.key] = gecici.tutar;
  // KDV-2 satırları: son üç ayda tevkifatlı alış var
  const kdv2 = g.kdvAylari.filter((a) => a.month >= shiftMonth(gecen, -2)).some((a) => a.tevkifat > 0);
  const takvimNotlari = ["Hafta sonuna ya da resmî tatile düşen gün izleyen iş gününe kayar (VUK 18).", "SGK prim ödemesinin son günü burada yok: muhasebecinize sorun."];
  if (!tip) takvimNotlari.unshift("Şirket tipini seçince geçici vergi ve yıllık vergi günleri de burada görünür.");
  const bugunYil = Number(g.today.slice(0, 4));
  return {
    bugun: g.today,
    firmaNotu: FIRMA_NOTU,
    tahminNotu: TAHMIN_NOTU,
    sirket: { tip, ad: tip ? SIRKET_TIPI_ADLARI[tip] : SECILMEDI, kurum: kurumMu(tip), ayar: g.sirket },
    kartlar: [kdv.kart, kar.kart, gecici.kart, maas],
    takvim: {
      baslik: "Vergi takvimi",
      gun: TAKVIM_GUN,
      satirlar: vergiTakvimi({ today: g.today, gun: TAKVIM_GUN, sirketTipi: tip, kdv2, kurallar: vergiKurallari(bugunYil).kurallar, hatirlaticilar: g.hatirlaticilar, tutarlar }),
      notlar: takvimNotlari,
    },
    uyari: tahminiYilNotu(bugunYil),
  };
}
