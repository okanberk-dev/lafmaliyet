/**
 * Yabancı para birimli şubenin raporları (P10a, 15 Aralık 2026; docs/PARA-BICIMI.md › P10a): Genel bakış, Satışlar ve
 * Gelir-gider o şubede şubenin para biriminde açıktır (src/lib/ekran-para.ts "hazir"), ama Türkiye'nin vergi ve bordro
 * kuralıyla ya da işletme geneli Türk lirası kayıtlarıyla kurulan içerik çizilmez. P10b (aynı gün; docs/PARA-BICIMI.md ›
 * P10b) Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme'yi aynı kuralla açar: notları `yabanciKayitNotu`,
 * eylemlerin ret metinleri aşağıda. Para dönüşümü YOK: lira şilin diye gösterilmez, toplanmaz.
 *
 * - Önceki gün iadeleri (PN05; docs/PARA-BICIMI.md › Önceki gün iadeleri): iadeli ayda KDV hariç ciro, KDV ve kâr iade
 *   düşülmüş (motorun posNet'i); POS cirosu (Z) değişmez, net ciro (Z − iade) ayrı satır. Kural Türkiye'dekiyle aynı.
 * - KDV hariç ciro (P11, aynı gün; docs/PARA-BICIMI.md › P11): Türk KDV'siyle değil kasanın gün dökümündeki matrahla,
 *   dökümsüz günde şubenin ülkesinin standart oranıyla (Kenya %16; src/lib/calc/engine.ts posNet, `Dataset.yabanciKdv`).
 *   Genel bakış'ta net satış, Gelir-gider'de "Aylık ciro (KDV hariç)" satırı. Kâr bu şubede "kayıtlı giderlerle" kârdır
 *   (`yabanciKar`): KDV hariç ciro − şubenin sabit giderleri ve aylık harcamaları; motorun kârı (Türk lirası mal maliyeti,
 *   stok devri ve Türkiye bordrosuyla) kullanılmaz. Ülkenin oranı bilinmiyorsa ikisi de hesaplanmaz, not P10a'daki gibi.
 * - Türkiye'nin bordrosu, ürün reçeteleri ve mal maliyetiyle kurulan rakamlar (motorun brüt kârı, başabaş, ay sonu tahmini
 *   ve kâr hedefi, maliyet oranları): düşer, yerine `kdvHaricNotu`.
 * - Brüt marj (PN12, 17 Aralık 2026; docs/PARA-BICIMI.md › PN12): mağazanın kendi kataloğunun alış fiyatıyla
 *   (src/lib/yabanci-brut-marj.ts `yabanciBrutMarj`): maliyeti bilinen satışın KDV hariç cirosu − alış fiyatı × satılan adet; maliyeti bilinmeyen satış
 *   ayrı sayılır, brüt kâra maliyetsiz girmez. Kâr / zarar (kayıtlı giderlerle) değişmez.
 * - Bordroya bağlı rakamlar (maaş, SGK, yemek kartı, part-time) ve kira stopajı: düşer.
 * - İşletme geneli Türk lirası kayıtlar (ödemeler, cari, faturalar, nakit planı, elle yazılan Gelir-gider hücreleri):
 *   düşer. Ürün kataloğu ve reçeteler Türk lirası fiyatlıdır: ürün eşleştirme, maliyet ve kâr düşer (P7).
 * - Kalan: şubenin kendi kaydı, şubenin para biriminde (kasa raporlarının cirosu, açık gün, satış satırlarının adet ve
 *   cirosu, şubenin kendi sabit giderleri ve aylık harcamaları, kasa içgörüleri).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import { type BranchRow, type BranchScope, tumuMu } from "./branches";
import { anaParaBiriminde } from "./ekran-para";
import { pct } from "./format";
import type { PosCommission } from "./calc/engine";
import { sumKurus } from "./money";
import { bolumTipteAcik, PARA_BIRIMI_GRUP_ADI, PARA_BIRIMLERI, ulkeOf, type ParaBirimi } from "./sube-tipi";

/** Seçimin para birimi ana para biriminden başka mı (yabancı şube): "Tümü", online kanal ve Türk lirası şubesinde false */
export function yabanciParada(birim: string | null | undefined): boolean {
  return !anaParaBiriminde(birim);
}

/** Para biriminin adı ("Kenya şilini"); tabloda yoksa kodu, kod da yoksa "şubenin para birimi" */
export function paraBirimiAdi(birim: string | null | undefined): string {
  if (birim && (PARA_BIRIMLERI as readonly string[]).includes(birim)) return PARA_BIRIMI_GRUP_ADI[birim as ParaBirimi];
  return birim || "şubenin para birimi";
}

/** Notların yeri: "Kenya şubesinde" (şubenin ülkesi); şube kütükte yoksa ya da "Tümü"yse "Bu şubede" */
export function subeYeri(scope: BranchScope, branches: readonly Pick<BranchRow, "id" | "country">[]): string {
  const b = tumuMu(scope) ? undefined : branches.find((x) => x.id === scope);
  return b?.country ? `${ulkeOf(b.country).ad.tr} şubesinde` : "Bu şubede";
}

/** Seçili şubenin Genel bakış ve Gelir-gider'i brüt marjı çizer mi (PN12; iş türü perakende): ekran dışındaki cevabın notu bunu sorar */
export function brutMarjEkranda(scope: BranchScope, branches: readonly Pick<BranchRow, "id" | "country" | "businessType">[]): boolean {
  const b = tumuMu(scope) ? undefined : branches.find((x) => x.id === scope);
  return b !== undefined && bolumTipteAcik("brutMarj", b);
}

export type YabanciRaporEkrani = "genel-bakis" | "satislar" | "gelir-gider";

/** Oranın yazısı: 0,16 → "%16" (kesirli oran bir ondalıkla: 0,165 → "%16,5") */
export function oranYazisi(oran: number): string {
  return pct(oran, Math.round(oran * 1000) % 10 === 0 ? 0 : 1);
}

/**
 * Yabancı şubede ekranın başındaki not (sade Türkçe; ekran ekran). `yer` `subeYeri`'nin metni, `birim` şubenin para
 * birimi, `oran` şubenin ülkesinin standart KDV oranı (`Dataset.yabanciKdv`). Oran biliniyorsa (P11) not KDV hariç
 * cironun nasıl bulunduğunu, kârın kayıtlı giderlerle olduğunu ve neyin dahil olmadığını söyler; bilinmiyorsa (vergi
 * tablosu olmayan ülke) KDV hariç rakamların neden olmadığını (P10a'nın notu, değişmedi). `brut` (PN12): ekran brüt marjı
 * çiziyor (ülkenin oranı biliniyor, görenin rolü alış maliyetini görür); Genel bakış'ta "brüt marj gösterilmez" cümlesi
 * brüt marjın nasıl bulunduğunu söyleyene, Gelir-gider'de kâr cümlesinin ardına brüt marjın yeri eklenir. Verilmezse not
 * bugünkü gibi
 */
export function kdvHaricNotu(ekran: YabanciRaporEkrani, yer: string, birim: string | null | undefined, oran?: number | null, iadeli = false, brut: boolean | "ekranda" = false): { title: string; text: string } {
  // "ekranda": görünümün kendisi brüt marjı vermez (asistanın cevabı, çalışma kitabı), ama şubenin ekranı verir: nerede olduğu söylenir
  const brutYeri = brut === "ekranda" ? YABANCI_BRUT_EKRANDA : YABANCI_BRUT_YERI;
  const ad = paraBirimiAdi(birim);
  if (oran !== null && oran !== undefined) {
    const kdv = `günün KDV'si kasanın KDV dökümünden, dökümü olmayan günde ülkenin standart oranıyla (${oranYazisi(oran)})`;
    // Önceki gün iadeli ay ya da yıl (PN05): cümle yalnız o zaman; iadesiz görünümün notu bugünkü gibi
    const iade = iadeli ? ` ${IADE_CIRO_NOTU}` : "";
    switch (ekran) {
      case "genel-bakis":
        return {
          title: `${yer} kâr kayıtlı giderlerle hesaplanır`,
          // Brüt marj (PN12) yalnız çizildiği görünümde söylenir; çizilmeyen görünümün notu bugünkü gibi
          text: `Tutarlar ${ad} ile. Net satış KDV hariçtir: ${kdv}.${iade} Kâr / zarar, KDV hariç cirodan şubenin sabit giderleri ve aylık harcamaları düşülerek bulunur. ${YABANCI_KAR_NOTU} ${
            brut
              ? `${brutYeri} Başabaş, ay sonu tahmini ve maliyet hedefi Türkiye'nin bordrosuyla ve Türk lirası ürün reçeteleriyle hesaplandığı için bu şubede gösterilmez.`
              : "Brüt marj, başabaş, ay sonu tahmini ve maliyet hedefi Türkiye'nin bordrosuyla ve Türk lirası ürün reçeteleriyle hesaplandığı için bu şubede gösterilmez."
          } Ödemeler, nakit planı ve faturalar işletme genelinin Türk lirası kayıtlarıdır; burada yok.`,
        };
      case "satislar":
        return {
          title: `${yer} satırlar KDV dahil`,
          text: `Satırlar ${ad} ile, KDV dahil; ayın KDV hariç cirosu Genel bakış'ta ve Gelir-gider'de. Ürün kataloğu ve reçeteler Türk lirası fiyatlı olduğu için bu şubenin satırları Türkiye ürünlerine bağlanmaz: maliyet, kâr ve net ciro ${
            // Mağazada (PN12) mal maliyeti ve brüt marj başka ekranda var: "bu şubede" değil, "satırlarda"
            brut === "ekranda" ? `satırlarda gösterilmez. ${YABANCI_BRUT_EKRANDA}` : "bu şubede gösterilmez."
          } ${KART_KOMISYONU_NOTU}`,
        };
      case "gelir-gider":
        return {
          title: `${yer} kâr kayıtlı giderlerle hesaplanır`,
          text: `Tutarlar ${ad} ile. KDV hariç ciroda ${kdv}.${iade} Kâr / zarar = KDV hariç ciro − şubenin sabit giderleri ve aylık harcamaları. ${YABANCI_KAR_NOTU}${brut ? ` ${brutYeri}` : ""} Mal alışı ve stok devri, personel (bordro) ve kira stopajı Türkiye'nin vergi ve bordro kuralıyla ya da Türk lirası faturalarla hesaplandığı için bu şubede gösterilmez. ${KART_KOMISYONU_YERI} İşletme geneli giderler ve elle yazılan tutarlar Türk lirasıdır; burada yok.`,
        };
    }
  }
  const title = `${yer} KDV hariç rakamlar henüz hesaplanmıyor`;
  switch (ekran) {
    case "genel-bakis":
      return {
        title,
        text: `Tutarlar ${ad} ile, kasa raporlarından (KDV dahil). Net satış, kâr, başabaş, ay sonu tahmini ve maliyet hedefi Türkiye'nin KDV oranlarıyla, bordrosuyla ve ürün reçeteleriyle hesaplandığı için bu şubede gösterilmez. Ödemeler, nakit planı ve faturalar işletme genelinin Türk lirası kayıtlarıdır; burada yok.`,
      };
    case "satislar":
      return {
        title,
        text: `Satırlar ${ad} ile, KDV dahil. Ürün kataloğu ve reçeteler Türk lirası fiyatlı olduğu için bu şubenin satırları Türkiye ürünlerine bağlanmaz: maliyet, kâr ve net ciro bu şubede gösterilmez. ${KART_KOMISYONU_NOTU}`,
      };
    case "gelir-gider":
      return {
        title,
        text: `Tutarlar ${ad} ile. Ciro KDV dahildir; KDV hariç ciro, mal maliyeti, personel (bordro), kira stopajı ve kâr / zarar Türkiye'nin vergi ve bordro kuralıyla hesaplandığı için bu şubede gösterilmez. ${KART_KOMISYONU_YERI} İşletme geneli giderler ve elle yazılan tutarlar Türk lirasıdır; burada yok.`,
      };
  }
}

/**
 * Gelir-gider'in yabancı şubede çizilen satırları (src/lib/calc/engine.ts pnlRowDefs anahtarları): kasanın cirosu
 * ("AYLIK CİRO (KDV dahil – POS)"), şubenin kendi sabit giderleri (`fixed:<id>`; şube görünümünde işletme geneli kalem
 * satır olmaz) ve aylık harcama kategorileri (`expense:<id>`). KDV hariç ciro (`revenueNet`) ve kâr bu tablonun altında
 * ayrı satırlardır (P11; ciro motorun ülkenin oranıyla bulduğu, kâr `yabanciKar`). Düşenler: online satış (`site:*`,
 * `revenue:total`), mal alışları ve devir (`purchase:*`, `stock:*`, mal maliyeti), personel (bordro), kira stopajı
 * (`stopaj:*`), komisyon, işletme geneli payı, motorun toplamları, kârı ve oranları, elle yazılan hücreler (`manual:*`)
 */
export function yabanciPnlSatiriMi(key: string): boolean {
  return key === "revenue" || yabanciGiderSatiriMi(key);
}

/** Yabancı şubenin kârına giren gider satırı: şubenin kendi sabit gideri (`fixed:<id>`) ya da aylık harcaması (`expense:<id>`) */
export function yabanciGiderSatiriMi(key: string): boolean {
  return /^fixed:\d+$/.test(key) || /^expense:\d+$/.test(key);
}

/**
 * Önceki gün iadeleri (PN05; hesap sözleşmesi §5, src/lib/calc/engine.ts posNet ve IADE_NET_KEY): mağaza kasasının önceki
 * günlerin fişinden yaptığı iade, iadenin yapıldığı ayda cirodan düşülür. POS cirosu (Z) satışın cirosudur ve değişmez;
 * net ciro = Z − iade; KDV hariç ciro, KDV ve kayıtlı giderlerle kâr iade düşülmüş. Notlarda ve satırda yalnız iadeli
 * görünümde yazılır
 */
export const IADE_CIRO_NOTU =
  "Önceki günlerin fişinden yapılan iadeler iadenin yapıldığı ayda cirodan KDV'siyle düşülür (POS cirosu satışların cirosudur, değişmez); KDV hariç ciro ve kâr iade düşülmüştür.";

/** Gelir-gider'in yabancı tablosunda net ciro satırının adı ve alt yazısı (Türkiye tablosunun IADE_NET_KEY satırı) */
export const IADE_NET_ETIKETI = "Net ciro (KDV dahil – önceki gün iadeleri düşülmüş)";
export const IADE_NET_ALT = "Aylık ciro − önceki günlerin fişinden yapılan iadeler (iadenin yapıldığı ayda)";

/**
 * Satışlar'ın kart komisyonu notu (PN06): kartın komisyonu KDV'ye ve ürün kataloğuna bağlı değildir, ülkenin oranı bilinsin
 * bilinmesin yazılır. Kâra girmez (kayıtlı giderlerle kârın tanımı P11'deki gibi; Gelir-gider'in notu değişmedi)
 */
export const KART_KOMISYONU_NOTU =
  "Kart komisyonu kasa raporlarındaki kart × şubenin POS oranı (Şubeler); ciro ya da kartlı oran elle yazıldıysa kart tutarı kasa raporlarından alınmadığı için hesaplanmaz. Kâr / zarara girmez.";

/**
 * Gelir-gider notunda banka POS komisyonunun yeri (PN06): Türk kuralıyla gösterilmeyenlerden (bordro, stopaj) ayrı;
 * şubenin kendi kart komisyonu Satışlar'dadır ve kayıtlı giderlerle kâra girmez (P11'in tanımı)
 */
export const KART_KOMISYONU_YERI = "Kart komisyonu Satışlar'da; kâra girmez.";

/** Yabancı şubenin ayının kart komisyonu (PN06; yabanciKartKomisyonu) */
export interface YabanciKartKomisyonu {
  /** Kasa raporlarındaki banka kartı (KDV dahil, şubenin parasıyla) */
  kart: number;
  /** Şubenin POS oranı (Şubeler; o ayın sürümü). Parçaların oranı farklıysa null */
  oran: number | null;
  /** Komisyon: Σ kuruş(kart × oran) */
  tutar: number;
}

/**
 * Yabancı para birimli şubenin Satışlar'ındaki kart komisyonu (PN06, K-09; docs/PARA-BICIMI.md › Kart komisyonu): motorun
 * banka POS komisyonunun (engine.ts posCommission; hesap sözleşmesi §10, Gelir-gider ve Türkiye'nin Satışlar'ı aynı) kasa
 * kartlı parçaları: kasa raporlarındaki banka kartı × şubenin POS oranı, kuruşa, şubenin parasıyla. Para dönüşümü yok.
 *
 * Kasa kartı olmayan parça (ciro ya da kartlı oran elle yazılmış ay) Türkiye'de kartsız ay formülüyle sayılır: Ayarlar'ın
 * Türk komisyon oranı × kartlı oran. O oran yabancı şubeye uygulanmaz (Ayarlar'ın Türk oranları yabancı şubeye asla
 * uygulanmaz, P11'in kuralı): böyle bir parça varsa sonuç null (ekran "hesaplanmaz" der). Önceki gün iadeleri (PN05) kart
 * tutarından düşülmez: komisyon satışın kart işlemindendir, iadede bankanın komisyonu geri verip vermediği sözleşmeye bağlı
 * (Türkiye'de de aynı)
 */
export function yabanciKartKomisyonu(
  model: { posCommission(month: string): PosCommission | null; ds: { branchRates?: readonly { id: string }[] } },
  month: string,
): YabanciKartKomisyonu | null {
  const pc = model.posCommission(month);
  if (!pc?.parts.length || pc.parts.some((p) => p.card === null)) return null;
  // Türk oranına düşme bekçisi: motor şubeyi oran tablosunda (Şubeler) bulamazsa Ayarlar'ın Türk komisyon oranına döner
  // (engine.ts posRateOf). Yabancı şubede o oran asla kullanılmaz: şube tabloda yoksa komisyon yok
  const tablo = new Set((model.ds.branchRates ?? []).map((b) => b.id));
  // yönetici-kapsamı: sube şubesiz parça yabancı tabloya hiç girmez
  if (pc.parts.some((p) => p.branchId === null || !tablo.has(p.branchId))) return null;
  const oranlar = new Set(pc.parts.map((p) => p.rate));
  return {
    kart: sumKurus(pc.parts.map((p) => p.card!)),
    oran: oranlar.size === 1 ? pc.parts[0].rate : null,
    tutar: sumKurus(pc.parts.map((p) => p.amount)),
  };
}

/** Yabancı şubenin kârının adı (P11): Genel bakış'ta, Gelir-gider'de ve dökümde aynı */
export const YABANCI_KAR_ETIKETI = "Kâr / zarar (kayıtlı giderlerle)";

/** Kârın yanındaki tek cümle: neyin dahil olmadığı */
export const YABANCI_KAR_NOTU = "Mal stoğunun değişimi ve bordro dahil değil; maaşlar Aylık harcamalar'a yazıldıysa girer.";

/** Yabancı şubenin ayının kârı ve girdileri (`yabanciKar`) */
export interface YabanciKar {
  /** KDV hariç ciro (motorun `revenueNet`'i; ciro yoksa ya da ülkenin oranı bilinmiyorsa null) */
  ciro: number | null;
  /** Şubenin sabit giderleri (`fixed:<id>` hücreleri) */
  sabit: number;
  /** Şubenin aylık harcamaları (`expense:<id>` hücreleri) */
  harcama: number;
  /** sabit + harcama */
  gider: number;
  /**
   * KDV hariç ciro − gider. Ciro yoksa 0 sayılır (Türkiye tablosundaki gibi; gider de yoksa null). Ciro var ama KDV hariç
   * tutarı hesaplanamadıysa (ülkenin oranı yok) null: Türk oranıyla tahmin edilmez
   */
  kar: number | null;
}

/**
 * Yabancı para birimli şubenin "kayıtlı giderlerle" kârı (P11; docs/PARA-BICIMI.md › P11): ayın KDV hariç cirosundan
 * Gelir-gider tablosunda o şube için gösterilen gider satırlarının (şubenin kendi sabit giderleri ve aylık harcamaları;
 * `yabanciGiderSatiriMi`) toplamı düşülür. Mal stoğunun değişimi (Türk lirası faturalar, reçeteler ve sayım) ve bordro
 * (Türkiye'nin SGK kuralı) dahil değil; maaşlar Aylık harcamalar'a yazıldıysa harcama olarak girer. Genel bakış'ın kartı ve
 * Gelir-gider'in kâr satırı bunu çağırır: iki ekran aynı ayda aynı sayıyı verir. Tutarlar tamsayı kuruşta toplanır.
 *
 * `pm`: motorun ayı (pnlMonth). Tablonun satırları motorun hücreleridir; satırı çizilmeyen hücre (ör. aralık dışındaki
 * kalemin boş hücresi) 0'dır. İşletme geneli kalemin hücresi (`pm.shared.keys`; şube seçiliyken satırı çizilmez, yabancı
 * şubenin veri kümesine zaten gelmez) sayılmaz
 */
export function yabanciKar(pm: {
  revenue: number | null;
  revenueNet: number | null;
  cells: ReadonlyMap<string, { value: number | null }>;
  shared?: { keys: ReadonlySet<string> };
}): YabanciKar {
  const sabitler: number[] = [];
  const harcamalar: number[] = [];
  for (const [key, c] of pm.cells) {
    if (c.value === null || !yabanciGiderSatiriMi(key) || pm.shared?.keys.has(key)) continue;
    (key.startsWith("fixed:") ? sabitler : harcamalar).push(c.value);
  }
  const sabit = sumKurus(sabitler);
  const harcama = sumKurus(harcamalar);
  const gider = sumKurus([sabit, harcama]);
  const ciro = pm.revenueNet;
  const kar = ciro === null && (pm.revenue !== null || gider === 0) ? null : sumKurus([ciro ?? 0, -gider]);
  return { ciro, sabit, harcama, gider, kar };
}

// ---------------------------------------------------------------- PN12: brüt marj (alış fiyatıyla)

/**
 * Notlarda brüt marjın yeri (PN12; kdvHaricNotu `brut`). Hesap ve öbür metinler src/lib/yabanci-brut-marj.ts'te (istemci
 * bileşenleri bu dosyayı da içe aktarır: katalog kuralı oraya taşınmaz)
 */
export const YABANCI_BRUT_YERI =
  "Brüt marj mağazanın kataloğundaki alış fiyatlarıyla, maliyeti bilinen satıştan hesaplanır; maliyeti bilinmeyen satış ayrı söylenir, kâr / zarara girmez.";

/** Aynı yer, brüt marjı kendisi vermeyen cevap ve dosyada (kdvHaricNotu `brut` "ekranda"; ay_ozeti, PN10'un çalışma kitabı) */
export const YABANCI_BRUT_EKRANDA =
  "Brüt marj burada verilmez: mağazanın kataloğundaki alış fiyatlarıyla panelde Genel bakış'ta ve Gelir-gider'de, alış fiyatını gören rolde.";

/**
 * Gelir-gider'in elle hücresi (setPnlCell) yabancı para birimli şube seçiliyken: hücreler (pnl_entries) şubesiz ve Türk
 * lirasıdır, yabancı şubenin Gelir-gider'i salt okunurdur (P10a). Ekran "hazir" olduğu için para kapısı reddetmez; eylem
 * bu metinle reddeder
 */
export const YABANCI_PNL_HUCRESI =
  "Gelir-gider bu şubede salt okunur: elle yazılan tutarlar Türk lirasıyla, işletme geneli tutulur. Yazmak için şube seçiciden Türkiye şubesini ya da Tümü'yü seçin.";

/**
 * Kâr hedefi (saveProfitTarget) yabancı para birimli şubeye: hedef ay sonu tahminiyle karşılaştırılır, tahmin Türkiye'nin
 * bordrosuyla ve mal maliyetiyle (Türk lirası reçete ve faturalar) kurulur. P11'den beri şubenin KDV hariç cirosu ve
 * kayıtlı giderlerle kârı var, ama ay sonu tahmini yok: hedef yazılmaz. Genel bakış "hazir" olduğu için para kapısı
 * reddetmez; eylem bu metinle reddeder
 */
export const YABANCI_KAR_HEDEFI = "Ay sonu tahmini bu şubede henüz hesaplanmıyor; kâr hedefi yazılmaz.";

// ---------------------------------------------------------------- P10b: giderler, harcamalar, zayi, kayıp önleme

/**
 * P10b'nin ekranları (15 Aralık 2026; docs/PARA-BICIMI.md › P10b): Sabit giderler, Aylık harcamalar, Zayi & ikram ve
 * Kayıp önleme yabancı para birimli şubede o şubenin kendi kayıtlarıyla, şubenin para biriminde açıktır
 */
export type YabanciKayitEkrani = "giderler" | "harcamalar" | "zayi" | "kayip";

/**
 * Yabancı şubede ekranın başındaki not: tutarların neyle yazıldığı ve neyin düştüğü (sade Türkçe; ekran ekran). `yer`
 * `subeYeri`'nin metni, `birim` şubenin para birimi
 */
export function yabanciKayitNotu(ekran: YabanciKayitEkrani, yer: string, birim: string | null | undefined): { title: string; text: string } {
  const ad = paraBirimiAdi(birim);
  switch (ekran) {
    case "giderler":
      return {
        title: `${yer} yalnız şubenin kendi sabit giderleri`,
        text: `Tutarlar ${ad} ile, girildiği gibi. Maaşlar (Türkiye bordrosu), kira stopajı, başabaş ve işletme geneli giderler Türkiye'nin vergi ve bordro kuralıyla ya da Türk lirasıyla tutulduğu için bu şubede gösterilmez. Kirada ev sahibi türü, faturadaki KDV ve ödemeden kesilen stopaj sorulmaz.`,
      };
    case "harcamalar":
      return {
        title: `${yer} yalnız şubenin kendi harcamaları`,
        text: `Tutarlar ${ad} ile, ödendiği gibi. Faturalar, tedarikçi borçları ve işletme geneli harcamalar Türk lirasıyla tutulduğu için bu şubede gösterilmez.`,
      };
    case "zayi":
      return {
        title: `${yer} zayi ve ikramın maliyeti henüz hesaplanmıyor`,
        text: `Kayıtlar adetiyle. Malzeme maliyeti ve panelde girilen ikramın menü değeri Türk lirası reçete ve ürün fiyatlarıyla hesaplandığı için bu şubede gösterilmez; AsilPOS satırlarının menü değeri ve kasanın ödenmez tutarı ${ad} ile.`,
      };
    case "kayip":
      return {
        title: `${yer} zayi ve ikramın maliyeti henüz hesaplanmıyor`,
        text: `Kasa farkı, kör sayım, ikram ve indirim ${ad} ile, şubenin kasa raporlarından. Zayi ve ikram kayıtlarının malzeme maliyeti Türk lirası reçetelerle hesaplandığı için bu şubede gösterilmez; kayıt sayısı kalır.`,
      };
  }
}

/**
 * Tutar yazan eylemin kaydı başka para biriminde (P10b; src/server/para.ts ayniParaKaydi): ekran tutarı seçili kapsamın
 * para biriminde gösterir ve yazdırır. Tuzla ya da "Tümü" seçiliyken (Türk lirası) yabancı para birimli şubenin kaydına,
 * yabancı şube seçiliyken Türkiye şubesinin kaydına yazılmaz
 */
export const BASKA_PARA_KAYDI =
  "Bu kayıt başka bir para biriminde tutuluyor; tutar burada yazılmaz. Yazmak için şube seçiciden kaydın şubesini seçin.";

/**
 * İşletme geneli (şubesiz) kayıt yabancı para birimli şube seçiliyken: işletme geneli kayıtlar Türk lirasıyla tutulur,
 * yabancı şubenin ekranı şilinle yazar
 */
export const YABANCI_ISLETME_GENELI =
  "İşletme geneli kayıtlar Türk lirasıyla tutulur; bu şubede yazılmaz. Yazmak için şube seçiciden Tümü'yü seçin.";

/**
 * Sabit giderin Türkiye'ye özgü alanı (ev sahibi türü, resmi kira ve stopajı, faturadaki KDV, ödemeden kesilen stopaj)
 * yabancı para birimli şubenin kaydına: bu alanlar Türkiye'nin vergisi ve nakit planı içindir
 */
export const YABANCI_GIDER_ALANI =
  "Ev sahibi türü, resmi kira, faturadaki KDV ve ödemeden kesilen stopaj Türkiye'nin vergi kuralıdır; bu şubenin giderine yazılmaz.";

/**
 * Zayi isteği (geç kayıt ya da silme) yabancı para birimli şubede: istek Onaylar'da karara bağlanır, Onaylar o şubenin
 * para biriminde henüz açık değil (istek bekleyip kalırdı; Kasa raporunun CASH_REQUEST_TEXT.foreignCurrency kuralı)
 */
export const YABANCI_ZAYI_ISTEGI = "Bu şubede zayi isteği henüz gönderilemiyor; kaydı yöneticiniz girer ya da siler.";

/**
 * Gelir-gider'in elle hücresi yabancı para birimli şubenin sabit giderine (`fixed:<id>`, `stopaj:<id>`; P10b): elle
 * hücreler şubesiz ve Türk lirasıdır (pnl_entries), yabancı şubenin sabit gideri şilinle. Tuzla ya da "Tümü" seçiliyken
 * de yazılmaz (yazılan lira, o şube seçiliyken şilin diye sayılırdı); yabancı şube seçiliyken Gelir-gider zaten salt okunur
 */
export const YABANCI_SABIT_HUCRESI =
  "Bu sabit gider Türk lirası dışında bir para biriminde tutuluyor; Gelir-gider'de elle tutar yazılmaz. Tutarı Sabit giderler'de, şube seçiciden giderin şubesini seçerek düzeltin.";
