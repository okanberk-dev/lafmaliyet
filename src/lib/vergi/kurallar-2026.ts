/**
 * Sade Vergi bölümünün 2026 değerleri (tek dosya; 13 Aralık 2026'da derlendi). Değerler ve doğrulama işaretleri vergi
 * haritasının §3'ündendir: "doğrulandı" resmî kaynak ve en az bir güvenilir kaynak aynı değeri verdi; "muhtemel" yalnız
 * ikincil kaynak; "doğrulanamadı" teyit edilemedi. Doğrulanamayan gün ekranda kesin gibi yazılmaz (SGK prim ödemesi: kart
 * "muhasebecinize sorun" der). Muhtemel ya da doğrulanamayan değer docs/VERGI.md'de "kaynak bekliyor" diye listelenir
 * (kaynakBekleyenler). Ücretin tarifesi, damga ve SGK bordronun kendi kural dosyasındadır (src/lib/bordro/rules-2026.ts).
 *
 * Yeni yıl: kurallar-2027.ts eklenir ve VERGI_KURALLARI'na yazılır (bordronun rules-2027.ts emsali); eklenmezse o yıl bu
 * değerlerle "tahmini" hesaplanır (src/lib/vergi/kurallar.ts vergiKurallari). Saf modül; tests/vergi-sade.test.ts.
 */

import type { Bracket } from "../bordro/rules";

/** Haritadaki doğrulama işareti */
export type Dogrulama = "doğrulandı" | "muhtemel" | "doğrulanamadı";

/** Kaynak: kısa ad ve https adresi; resmî olan önce */
export interface VergiKaynagi {
  ad: string;
  url: string;
}

export interface VergiDegeri<T> {
  deger: T;
  /** Kanun maddesi, tebliğ, karar (haritada geçiyorsa) */
  dayanak?: string;
  kaynaklar: readonly VergiKaynagi[];
  dogrulama: Dogrulama;
  not?: string;
}

export interface VergiKurallari {
  /** Değerlerin yılı */
  yil: number;
  /** Gelir vergisi tarifesi, ücret dışı (şahıs şirketinin ticari kazancı) */
  gelirTarifesi: VergiDegeri<readonly Bracket[]>;
  /** Kurumlar vergisi oranı (limited ve anonim) */
  kurumlarOrani: VergiDegeri<number>;
  /** Asgari kurumlar vergisi: oran ve ilk kez kurulan şirketin muaf hesap dönemi sayısı */
  asgariKurumlar: VergiDegeri<{ oran: number; muafDonem: number }>;
  /** Geçici vergi oranı: kurum */
  geciciKurum: VergiDegeri<number>;
  /** Geçici vergi oranı: şahıs (tarifenin ilk dilim oranı) */
  geciciSahis: VergiDegeri<number>;
  /** Kâr payı stopajı (gerçek kişi ortağa dağıtılan kâr) */
  karPayiStopaji: VergiDegeri<number>;
  /** Beyan ve ödeme günleri */
  gunler: {
    /** KDV-1: izleyen ayın günü */
    kdv1: VergiDegeri<number>;
    /** KDV-2 (sorumlu sıfatıyla, tevkifat): izleyen ayın günü */
    kdv2: VergiDegeri<number>;
    /** Muhtasar ve prim hizmet: izleyen ayın günü */
    muhtasar: VergiDegeri<number>;
    /** Geçici vergi: dönemi izleyen ikinci ayın günü */
    gecici: VergiDegeri<number>;
    /** Kurumlar vergisi: izleyen yılın bu ayının son günü */
    kurumlarAyi: VergiDegeri<number>;
    /** Yıllık gelir vergisi: beyan ayı ve iki taksidin ayları (izleyen yıl, ayın son günü) */
    gelirAylari: VergiDegeri<{ beyan: number; taksitler: readonly [number, number] }>;
    /** SGK prim ödemesi: izleyen ayın son günü (doğrulanamadı: ekranda gün yazılmaz) */
    sgk: VergiDegeri<"ay-sonu">;
  };
}

const K = {
  gibTarife: {
    ad: "GİB · Gelir vergisi tarifesi 2026",
    url: "https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2Fgelir-vergisi-tarifeleri%2Fgelir-vergisi-tarifesi-2026.pdf",
  },
  alomaliyeDilim: { ad: "Alomaliye · 2026 vergi dilimleri", url: "https://www.alomaliye.com/2025/12/31/2026-yili-vergi-dilimleri/" },
  yontemYmm: {
    ad: "Yöntem YMM · 2026 tarifesi",
    url: "https://www.yontemymm.com.tr/mali-aciklamalar/2026-001-2026-yilinda-uygulanacak-gelir-vergisi-tarifesi-belli-oldu",
  },
  gibKvOran: {
    ad: "GİB · Kurumlar vergisi oranı 2026",
    url: "https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=DUYURU%2FUNIVERSAL%2F2026%2F2026_KurumlarVergisiOran.pdf",
  },
  rg7582: { ad: "Resmî Gazete 04.06.2026 · 7582 s. K.", url: "https://www.resmigazete.gov.tr/eskiler/2026/06/20260604-1.htm" },
  gibAsgari: {
    ad: "GİB · Yurt içi asgari kurumlar vergisi rehberi 2026",
    url: "https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fonceki-dokumanlar%2F2026_YurtIci_Asgari_KurumlarVergisiRehberi.pdf",
  },
  kpmgAsgari: { ad: "KPMG · Yurt içi asgari kurumlar vergisi", url: "https://kpmgvergi.com/blog/yurt-ici-asgari-kurumlar-vergisi-uygulamasi/1331" },
  gvk: { ad: "Mevzuat · GVK (193)", url: "https://www.mevzuat.gov.tr/mevzuatmetin/1.4.193.pdf" },
  uyumsoftGecici: {
    ad: "Uyumsoft · 4. dönem geçici vergi",
    url: "https://www.uyumsoft.com/blog/4-donem-gecici-vergi-beyannamesi-geri-geldi-2026da-kimler-ne-zaman-verecek",
  },
  ismmmo7566: { ad: "İSMMMO · 7566 s. K. açıklaması", url: "https://ismmmo.org.tr/dosya/5801/Mevzuat-Dosya/13122025-7566-sayili-kanun-aciklamasi.pdf" },
  gibSureler: {
    ad: "GİB · Beyanname verme ve ödeme süreleri",
    url: "https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FBeyannameVermeveOdemeSureleri.pdf",
  },
  gibGvDuyuru: {
    ad: "GİB · 2025 yılı gelir vergisi beyan dönemi",
    url: "https://gib.gov.tr/duyuru-arsivi/guncel/16875_2025_takvim_yili_gelir_vergisi_beyan_donemi_basladi",
  },
  gibKvBeyan: {
    ad: "GİB · Kurumlar vergisi beyan rehberi 2026",
    url: "https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=DUYURU%2FUNIVERSAL%2F2026%2F2026_Kurumlar_Vergisi_Beyan_Rehberi.pdf",
  },
  kpmg9286: {
    ad: "KPMG · 9286 s. CBK (kâr payı %15)",
    url: "https://kpmgvergi.com/yayinlar/mali-bultenler/vergi/9286-sayili-cumhurbaskani-karari-ile-kar-payi-stopaj-orani-15-e-cikarildi/2893",
  },
  pwc9286: {
    ad: "PwC · Kâr payı stopajı %15",
    url: "https://www.pwc.com.tr/tr/hizmetlerimiz/vergi/bultenler/2024/kar-payi-stopaj-oranini-15e-cikartan-cumhurbaskani-karari.html",
  },
  eyTakvim: { ad: "EY · Vergi takvimi", url: "https://www.ey.com/tr_tr/services/tax/vergi-takvimi" },
  pwcTakvim: { ad: "PwC · Mali takvim", url: "https://www.pwc.com.tr/mali-takvim" },
  sgkSss: {
    ad: "SGK · Muhtasar ve prim hizmet beyannamesi SSS",
    url: "http://eski.sgk.gov.tr/wps/wcm/connect/SGK+Internet/sigortalilik/sikca_sorulan_sorular/muhtasar_ve_prim_hizmet_beyannamesi/",
  },
  sgkKanun: { ad: "Mevzuat · 5510 sayılı Kanun", url: "https://www.mevzuat.gov.tr/MevzuatMetin/1.5.5510.pdf" },
} satisfies Record<string, VergiKaynagi>;

export const KURALLAR_2026: VergiKurallari = {
  yil: 2026,
  // GVK 103, ücret dışı: 190.000 %15 · 400.000 %20 (28.500) · 1.000.000 %27 (70.500) · 5.300.000 %35 (232.500) · üstü %40
  // (1.737.500). Kaynak: GİB tarife 2026, 332 Seri No GVGT. Doğrulama: doğrulandı
  gelirTarifesi: {
    deger: [
      { upTo: 190000, rate: 0.15 },
      { upTo: 400000, rate: 0.2 },
      { upTo: 1000000, rate: 0.27 },
      { upTo: 5300000, rate: 0.35 },
      { upTo: null, rate: 0.4 },
    ],
    dayanak: "GVK m.103; 332 Seri No GVGT (RG 31.12.2025, 33124 5. mük.)",
    kaynaklar: [K.gibTarife, K.alomaliyeDilim, K.yontemYmm],
    dogrulama: "doğrulandı",
    not: "Ücret dışı gelirlerin tarifesi; ücretinkinden yalnız üçüncü dilimin sınırı farklı (1.000.000).",
  },
  // Kurumlar vergisi %25. 7582 s. K.'nin %12,5'i yalnız sanayi sicilli üretim kazancına ve 2027'den. Kaynak: GİB KV oranı
  // 2026, RG 04.06.2026. Doğrulama: doğrulandı
  kurumlarOrani: {
    deger: 0.25,
    kaynaklar: [K.gibKvOran, K.rg7582],
    dogrulama: "doğrulandı",
    not: "Banka, finans ve sigortada %30; kafeye uygulanmaz.",
  },
  // Asgari kurumlar vergisi %10; ilk kez faaliyete başlayan şirket başladığı dönem dahil 3 hesap dönemi muaf (devir,
  // birleşme, tür değişikliği muaf değil). Kaynak: GİB rehberi 2026, KPMG. Doğrulama: doğrulandı
  asgariKurumlar: {
    deger: { oran: 0.1, muafDonem: 3 },
    dayanak: "KVK m.32/C (7524 s. K.)",
    kaynaklar: [K.gibAsgari, K.kpmgAsgari],
    dogrulama: "doğrulandı",
    not: "İndirim ve istisnalardan önceki kurum kazancının %10'u; şahıs şirketine uygulanmaz.",
  },
  // Geçici vergi, kurum %25. Kaynak: GVK mük. 120, Uyumsoft. Doğrulama: doğrulandı
  geciciKurum: {
    deger: 0.25,
    dayanak: "GVK mük. m.120",
    kaynaklar: [K.gvk, K.uyumsoftGecici],
    dogrulama: "doğrulandı",
  },
  // Geçici vergi, şahıs %15 (tarifenin ilk dilim oranı, kümülatif kâra). Kaynak: GVK mük. 120 ve ikincil kaynak; resmî
  // metin açılmadı. Doğrulama: muhtemel
  geciciSahis: {
    deger: 0.15,
    dayanak: "GVK mük. m.120",
    kaynaklar: [K.gvk, K.uyumsoftGecici],
    dogrulama: "muhtemel",
    not: "Tarifenin ilk dilim oranı; yıllık vergiden düşülür.",
  },
  // Kâr payı stopajı %15 (gerçek kişi ortağa dağıtılan kâr). Kaynak: 9286 s. CBK (RG 22.12.2024), KPMG, PwC. Doğrulama:
  // doğrulandı
  karPayiStopaji: {
    deger: 0.15,
    dayanak: "9286 s. CBK (RG 22.12.2024)",
    kaynaklar: [K.kpmg9286, K.pwc9286],
    dogrulama: "doğrulandı",
  },
  gunler: {
    // KDV-1 izleyen ayın 28'i (beyan ve ödeme). Kaynak: EY, PwC mali takvim. Doğrulama: doğrulandı
    kdv1: { deger: 28, kaynaklar: [K.eyTakvim, K.pwcTakvim], dogrulama: "doğrulandı" },
    // KDV-2 izleyen ayın 25'i. Kaynak: EY, PwC mali takvim (Kasım 2026 KDV-2: 25.12.2026). Doğrulama: doğrulandı
    kdv2: { deger: 25, kaynaklar: [K.eyTakvim, K.pwcTakvim], dogrulama: "doğrulandı" },
    // Muhtasar ve prim hizmet izleyen ayın 26'sı. Kaynak: SGK SSS, GİB süreler, PwC. Doğrulama: doğrulandı
    muhtasar: { deger: 26, kaynaklar: [K.gibSureler, K.sgkSss, K.pwcTakvim], dogrulama: "doğrulandı" },
    // Geçici vergi dönemi izleyen ikinci ayın 17'si (17 Mayıs, Ağustos, Kasım, Şubat; 4. dönem 7566 s. K. ile yeniden).
    // Kaynak: İSMMMO 7566, GİB süreler. Doğrulama: doğrulandı
    gecici: { deger: 17, dayanak: "GVK mük. m.120 (7566 s. K. m.2)", kaynaklar: [K.ismmmo7566, K.gibSureler], dogrulama: "doğrulandı" },
    // Kurumlar vergisi izleyen yılın Nisan ayının son günü, ödeme aynı sürede. Kaynak: GİB süreler, KV beyan rehberi 2026.
    // Doğrulama: doğrulandı
    kurumlarAyi: { deger: 4, kaynaklar: [K.gibSureler, K.gibKvBeyan], dogrulama: "doğrulandı" },
    // Yıllık gelir vergisi: beyan izleyen yılın Mart sonu; ödeme Mart ve Temmuz sonu iki taksit. Kaynak: GİB süreler, GİB
    // duyurusu. Doğrulama: doğrulandı
    gelirAylari: {
      deger: { beyan: 3, taksitler: [3, 7] },
      kaynaklar: [K.gibSureler, K.gibGvDuyuru],
      dogrulama: "doğrulandı",
    },
    // SGK prim ödemesi izleyen ayın son günü (5510 m.88; panelin şablonu). Bu oturumda resmî teyit bulunamadı. Doğrulama:
    // doğrulanamadı: ekranda gün yazılmaz
    sgk: {
      deger: "ay-sonu",
      dayanak: "5510 m.88",
      kaynaklar: [K.sgkKanun],
      dogrulama: "doğrulanamadı",
      not: "Resmî teyit bulunamadı; ekran günü yazmaz, muhasebeciye sorulmasını söyler.",
    },
  },
};
