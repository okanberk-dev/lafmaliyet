/**
 * Yabancı para birimli şubenin raporları (P10a, 15 Aralık 2026; docs/PARA-BICIMI.md › P10a): Genel bakış, Satışlar ve
 * Gelir-gider o şubede şubenin para biriminde açıktır (src/lib/ekran-para.ts "hazir"), ama Türkiye'nin vergi ve bordro
 * kuralıyla ya da işletme geneli Türk lirası kayıtlarıyla kurulan içerik çizilmez. Para dönüşümü YOK: lira şilin diye
 * gösterilmez, toplanmaz.
 *
 * - Türk KDV'siyle hesaplanan rakamlar (KDV hariç ciro, net satış, brüt ve net kâr, başabaş, ay sonu tahmini, maliyet
 *   oranları): düşer, yerine `kdvHaricNotu`. KDV hariç ciro ve ona bağlı kâr P11'in işi (kasanın gün dökümündeki matrah;
 *   dökümsüz günde ülkenin oranı).
 * - Bordroya bağlı rakamlar (maaş, SGK, yemek kartı, part-time) ve kira stopajı: düşer.
 * - İşletme geneli Türk lirası kayıtlar (ödemeler, cari, faturalar, nakit planı, elle yazılan Gelir-gider hücreleri):
 *   düşer. Ürün kataloğu ve reçeteler Türk lirası fiyatlıdır: ürün eşleştirme, maliyet ve kâr düşer (P7).
 * - Kalan: şubenin kendi kaydı, şubenin para biriminde (kasa raporlarının cirosu, açık gün, satış satırlarının adet ve
 *   cirosu, şubenin kendi sabit giderleri ve aylık harcamaları, kasa içgörüleri).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import { ALL_BRANCHES, type BranchRow, type BranchScope } from "./branches";
import { anaParaBiriminde } from "./ekran-para";
import { PARA_BIRIMI_GRUP_ADI, PARA_BIRIMLERI, ulkeOf, type ParaBirimi } from "./sube-tipi";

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
  const b = scope === ALL_BRANCHES ? undefined : branches.find((x) => x.id === scope);
  return b?.country ? `${ulkeOf(b.country).ad.tr} şubesinde` : "Bu şubede";
}

export type YabanciRaporEkrani = "genel-bakis" | "satislar" | "gelir-gider";

/**
 * Yabancı şubede ekranın başındaki not: KDV hariç rakamların neden olmadığı ve neyin düştüğü (sade Türkçe; ekran ekran).
 * `yer` `subeYeri`'nin metni, `birim` şubenin para birimi
 */
export function kdvHaricNotu(ekran: YabanciRaporEkrani, yer: string, birim: string | null | undefined): { title: string; text: string } {
  const ad = paraBirimiAdi(birim);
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
        text: `Satırlar ${ad} ile, KDV dahil. Ürün kataloğu ve reçeteler Türk lirası fiyatlı olduğu için bu şubenin satırları Türkiye ürünlerine bağlanmaz: maliyet, kâr, net ciro ve POS komisyonu bu şubede gösterilmez.`,
      };
    case "gelir-gider":
      return {
        title,
        text: `Tutarlar ${ad} ile. Ciro KDV dahildir; KDV hariç ciro, mal maliyeti, personel (bordro), kira stopajı, komisyon ve kâr / zarar Türkiye'nin vergi ve bordro kuralıyla hesaplandığı için bu şubede gösterilmez. İşletme geneli giderler ve elle yazılan tutarlar Türk lirasıdır; burada yok.`,
      };
  }
}

/**
 * Gelir-gider'in yabancı şubede çizilen satırları (src/lib/calc/engine.ts pnlRowDefs anahtarları): kasanın cirosu
 * ("AYLIK CİRO (KDV dahil – POS)"), şubenin kendi sabit giderleri (`fixed:<id>`; şube görünümünde işletme geneli kalem
 * satır olmaz) ve aylık harcama kategorileri (`expense:<id>`). Düşenler: KDV hariç ciro ve online satış (`revenueNet`,
 * `site:*`, `revenue:total`), mal alışları ve devir (`purchase:*`, `stock:*`, mal maliyeti), personel (bordro), kira
 * stopajı (`stopaj:*`), komisyon, işletme geneli payı, toplamlar, kâr ve oranlar, elle yazılan hücreler (`manual:*`)
 */
export function yabanciPnlSatiriMi(key: string): boolean {
  return key === "revenue" || /^fixed:\d+$/.test(key) || /^expense:\d+$/.test(key);
}

/**
 * Gelir-gider'in elle hücresi (setPnlCell) yabancı para birimli şube seçiliyken: hücreler (pnl_entries) şubesiz ve Türk
 * lirasıdır, yabancı şubenin Gelir-gider'i salt okunurdur (P10a). Ekran "hazir" olduğu için para kapısı reddetmez; eylem
 * bu metinle reddeder
 */
export const YABANCI_PNL_HUCRESI =
  "Gelir-gider bu şubede salt okunur: elle yazılan tutarlar Türk lirasıyla, işletme geneli tutulur. Yazmak için şube seçiciden Türkiye şubesini ya da Tümü'yü seçin.";

/**
 * Kâr hedefi (saveProfitTarget) yabancı para birimli şubeye: hedef ay sonu tahminiyle karşılaştırılır, tahmin Türkiye'nin
 * KDV'si ve bordrosuyla kurulur (P11). Genel bakış "hazir" olduğu için para kapısı reddetmez; eylem bu metinle reddeder
 */
export const YABANCI_KAR_HEDEFI = "Ay sonu tahmini bu şubede henüz hesaplanmıyor; kâr hedefi yazılmaz.";
