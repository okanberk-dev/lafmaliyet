/**
 * Mağazada mal kabul ve stok çıkışı ekranlarının saf kuralları (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı ekranları).
 * Belgenin geçişleri ve yetkisi src/lib/perakende/stok-belgesi.ts'te (GECISLER, eylemYetkisi); burada onların ekrana dönük
 * hali: Tamamla'yı durduran nedenler (veri katmanı belgeyiTamamla aynı işlevle denetler: ekranın söylediği ile sunucunun
 * reddettiği aynı kuraldan), aynı belge numarasının uyarısı, listedeki ve belgedeki durumun adı, yetkiye göre eylemler,
 * veri katmanının doğal cümlesinin ekranın koduna çevrilmesi.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır.
 */

import type { Role } from "../constants";
import { can } from "../roles";
import { sayimEylemHatasi, type SayimEylemHatasi } from "./sayim-onay";
import { BELGE_SATIR_EN_COK, belgeNoAnahtari, eylemYetkisi, gecis, type BelgeDurumu, type BelgeTuru, type CikisNedeni, type KaynakTuru } from "./stok-belgesi";

/** Mal kabul, stok çıkışı ve depo transferi (fiş): Tamamla ile kapanan belgeler */
export const FIS_TURLERI = ["mal_kabul", "cikis", "transfer"] as const satisfies readonly BelgeTuru[];
export type FisTuru = (typeof FIS_TURLERI)[number];

export function fisTuruMu(tur: unknown): tur is FisTuru {
  return typeof tur === "string" && (FIS_TURLERI as readonly string[]).includes(tur);
}

// ---------------------------------------------------------------- Tamamla'yı durduranlar

/** Tamamlamanın satırı: ürünün adı, belgedeki toplamı, arşivde mi, satış birimi adetle sayılıyor mu */
export interface TamamlamaSatiri {
  ad: string;
  sayilan: number;
  arsivde: boolean;
  adetli: boolean;
}

export type TamamlamaEngeli =
  | { kod: "bilinmeyen"; sayi: number }
  | { kod: "bos" }
  | { kod: "cok_satir" }
  | { kod: "arsiv"; ad: string; sayi: number }
  | { kod: "kesirli"; ad: string };

/**
 * Belgenin Tamamla'yı durduran nedenleri (sözleşme › Okutma kuralları: bilinmeyen barkod ve arşivdeki ürün mal kabulde ve
 * çıkışta tamamlamayı durdurur; o adet stoğa giremezdi). Sıra veri katmanının denetim sırası: bilinmeyen barkod, okutulmuş ürün
 * yok, satır sınırı, arşivdeki ürün, adetle sayılmayan ürün. Toplamı sıfır olan satır (okutulup geri alınan) belgeye girmez.
 * Satırlar ürün kimliğine göre sıralı verilir: adı yazılan ilk ürün odur
 */
export function tamamlamaEngelleri(g: { bilinmeyen: number; satirlar: readonly TamamlamaSatiri[] }): TamamlamaEngeli[] {
  const out: TamamlamaEngeli[] = [];
  if (g.bilinmeyen > 0) out.push({ kod: "bilinmeyen", sayi: g.bilinmeyen });
  const satirlar = g.satirlar.filter((x) => x.sayilan > 0);
  if (!satirlar.length) {
    out.push({ kod: "bos" });
    return out;
  }
  if (satirlar.length > BELGE_SATIR_EN_COK) out.push({ kod: "cok_satir" });
  const arsiv = satirlar.filter((x) => x.arsivde);
  if (arsiv.length) out.push({ kod: "arsiv", ad: arsiv[0].ad, sayi: arsiv.length });
  const kesirli = satirlar.find((x) => !x.adetli);
  if (kesirli) out.push({ kod: "kesirli", ad: kesirli.ad });
  return out;
}

/** Engelin veri katmanındaki doğal cümlesi (Türkçe; işlem geçmişi ve hata; ekran şubenin dilinde koddan yazar) */
export function tamamlamaEngeliMetni(e: TamamlamaEngeli): string {
  switch (e.kod) {
    case "bilinmeyen":
      return `Belgede bilinmeyen barkodlu okutma var (${e.sayi}): ürünü kataloğa ekleyin ya da barkodunu tanıtın, okutma kendiliğinden eşleşir; yanlış okutulduysa ya da ürün adetle satılmıyorsa (metre, kilo) geri alın`;
    case "bos":
      return "Belgede okutulmuş ürün yok: önce okutun ya da belgeyi iptal edin";
    case "cok_satir":
      return `Belge ${BELGE_SATIR_EN_COK.toLocaleString("tr-TR")} ürünü aşıyor: iki belgeye bölün`;
    case "arsiv":
      return `Belgede arşivdeki ürün var (${e.ad}): önce ürünü arşivden geri alın ya da okutmayı geri alın`;
    case "kesirli":
      return `Belgede adetle sayılmayan ürün var (${e.ad}): okutmasını geri alın`;
  }
}

/** Tamamla penceresinin özeti: ürün ve toplam adet (toplamı sıfır olan satır sayılmaz) */
export function tamamlamaOzeti(satirlar: readonly { sayilan: number }[]): { urun: number; adet: number } {
  const dolu = satirlar.filter((x) => x.sayilan > 0);
  return { urun: dolu.length, adet: dolu.reduce((t, x) => t + x.sayilan, 0) };
}

// ---------------------------------------------------------------- Aynı belge numarası

/** Uyarıya girmeyen durumlar: iptal edilmiş ve geri çekilmiş belge stoğa girmedi */
const UYARISIZ: readonly BelgeDurumu[] = ["iptal", "geri_cekildi"];

export interface BelgeNoAdayi {
  id: number;
  kaynakNo: string | null;
  durum: BelgeDurumu;
}

/**
 * Aynı belge numarasıyla açılmış öbür mal kabuller (KP-49): aynı faturanın ya da beyanın iki kez girilmesine karşı uyarı;
 * engellemez (bir faturanın kolileri iki günde gelebilir). Numara harf ve rakamlarıyla karşılaştırılır (`belgeNoAnahtari`);
 * iptal ve geri çekilmiş belge sayılmaz. `haric`: açık belgenin kendisi. Kimliğe göre sıralı
 */
export function ayniBelgeNolar<T extends BelgeNoAdayi>(no: string | null | undefined, adaylar: readonly T[], haric?: number): T[] {
  const k = belgeNoAnahtari(no);
  if (!k) return [];
  return adaylar.filter((a) => a.id !== haric && !UYARISIZ.includes(a.durum) && belgeNoAnahtari(a.kaynakNo) === k).sort((a, b) => a.id - b.id);
}

// ---------------------------------------------------------------- Durum ve eylemler

/**
 * Fişin listede ve belgede görünen durumu. Taslak mal kabul "okutuluyor"; taslak çıkış okutması varsa yetkiliye "onay
 * bekliyor" (personel hazırladı, Tamamla yetkilide), personele "hazırlanıyor" (yetkili tamamlayacak). Onaylandı "kasaya
 * gidiyor", uygulandı, iptal, geri çekildi. Kasa deneme kipinde uyguladıysa (`egitim`) "eğitimde uygulandı": gerçek stok
 * değişmedi, deneme bitince kasanın defteri silinir (docs/MAGAZA-STOK-SOZLESME.md › Eğitim)
 */
export type FisDurumu = "okutuluyor" | "onay_bekliyor" | "hazirlaniyor" | "kasaya_gidiyor" | "uygulandi" | "uygulandi_egitim" | "iptal" | "geri_cekildi";

export function fisDurumu(tur: FisTuru, durum: BelgeDurumu, o: { yetkili: boolean; urun: number; egitim?: boolean | null }): FisDurumu {
  switch (durum) {
    case "taslak":
      if (tur === "cikis" && o.urun > 0) return o.yetkili ? "onay_bekliyor" : "hazirlaniyor";
      return "okutuluyor";
    case "onaylandi":
      return "kasaya_gidiyor";
    case "uygulandi":
      return o.egitim === true ? "uygulandi_egitim" : "uygulandi";
    case "iptal":
      return "iptal";
    case "geri_cekildi":
      return "geri_cekildi";
    default:
      // Fişin durumu değil (sayımınki): okutma durumuyla aynı görünür
      return "okutuluyor";
  }
}

/** Kasa uyguladı mı (gerçekte ya da eğitimde): geri çekilemez */
export function fisUygulandi(d: FisDurumu): boolean {
  return d === "uygulandi" || d === "uygulandi_egitim";
}

/**
 * Tamamla penceresinde ek onay gerekir mi: başka telefon hâlâ okutuyor olabilir ya da bu telefonda gönderilmemiş okutma var.
 * Mal kabul ve çıkış Tamamla ile kapanır; sonradan gelen okutma `belge_kapali` ile reddedilir, belgeye yazılmaz (sayımdan
 * farklı: orada geç gelen okutma yazılır ve sayım yeniden kasaya gider)
 */
export function gecKalanOnayiGerekir(g: { geride: number; yerel: number }): boolean {
  return g.geride > 0 || g.yerel > 0;
}

export type FisEylemi = "tamamla" | "iptal" | "geri_cek";

/**
 * Kişinin belgede yapabileceği eylemler (sıra: tamamla, geri çek, iptal): geçiş tablosundan (GECISLER) ve yetkiden
 * (eylemYetkisi: mal kabulü `stok.say`, çıkışı `stok.onay` tamamlar; iptal ve geri çekme `stok.onay`). Sunucu yeniden denetler
 */
export function fisEylemleriOf(tur: FisTuru, durum: BelgeDurumu, role: Role | null | undefined): FisEylemi[] {
  return (["tamamla", "geri_cek", "iptal"] as const).filter((e) => {
    const cap = eylemYetkisi(e, tur);
    return gecis(e, tur, durum).ok && (!cap || can(role, cap));
  });
}

/** Çıkışı hazırlayan ama tamamlayamayan kişi mi (personel; Tamamla düğmesi yerine "yetkili tamamlar" yazılır) */
export function tamamlayamaz(tur: FisTuru, role: Role | null | undefined): boolean {
  const cap = eylemYetkisi("tamamla", tur);
  return !!cap && !can(role, cap);
}

// ---------------------------------------------------------------- Hata kodları

export type FisEylemHatasi =
  | SayimEylemHatasi
  | { kod: "bilinmeyen"; sayi: number }
  | { kod: "arsiv"; ad: string }
  | { kod: "zaten_tamamlandi" }
  | { kod: "tamamlanmadi" }
  | { kod: "bos" };

/**
 * Veri katmanının doğal cümlesi → ekranın kodu (metni şubenin dilinde: mal-kabul-metin.ts). Tamamla'nın engelleri önce, kalan
 * cümleler sayımın eşlemesinden (sürüm, iptal, geri çekme, yetki, kasaya sığmaz)
 */
export function fisEylemHatasi(metin: string): FisEylemHatasi {
  const m = metin ?? "";
  const b = /bilinmeyen barkodlu okutma var \((\d+)\)/.exec(m);
  if (b) return { kod: "bilinmeyen", sayi: Number(b[1]) };
  const a = /arşivdeki ürün var \((.*)\)/.exec(m);
  if (a) return { kod: "arsiv", ad: a[1] };
  if (/Belgede okutulmuş ürün yok/.test(m)) return { kod: "bos" };
  if (/zaten tamamlandı/.test(m)) return { kod: "zaten_tamamlandi" };
  if (/henüz onaylanmadı: geri çekmek yerine iptal edin/.test(m)) return { kod: "tamamlanmadi" };
  return sayimEylemHatasi(m);
}

// ---------------------------------------------------------------- Biçim

/** Kaynak türünde belge numarası zorunlu mu (ithalat ve tedarikçi); düzeltmede yerine neden notu zorunlu */
export function belgeNoZorunlu(k: KaynakTuru): boolean {
  return k !== "duzeltme";
}

/** Çıkış nedeninde not zorunlu mu (diğer ve kayıp; veri katmanının şeması da ister) */
export function nedenNotuZorunlu(n: CikisNedeni): boolean {
  return n === "diger" || n === "kayip";
}

// ---------------------------------------------------------------- Açma formu

/** Açma formunun hata kodu (veri katmanının şemasının cümlesinden; metni şubenin dilinde) */
export type FisAcmaHatasi = "ithalat_no" | "fatura_no" | "tedarikci" | "duzeltme_notu" | "kayip_notu" | "diger_notu" | "numune_kasa" | "sube_kapali" | "yetki_yok" | "genel";

export function fisAcmaHatasi(metin: string): FisAcmaHatasi {
  const m = metin ?? "";
  if (m === "İthalat beyanının numarasını yazın") return "ithalat_no";
  if (m === "Tedarikçi faturasının numarasını yazın") return "fatura_no";
  if (m === "Tedarikçinin adını yazın") return "tedarikci";
  if (m === "Düzeltmenin nedenini nota yazın") return "duzeltme_notu";
  if (m === "Kaybın ne olduğunu nota yazın") return "kayip_notu";
  if (m === "Çıkışın nedenini nota yazın") return "diger_notu";
  if (/^Kasanın sürümü numune nedenini bilmiyor/.test(m)) return "numune_kasa";
  if (/Kapalı şubede/.test(m)) return "sube_kapali";
  if (/yalnız yönetici, müdür ve personel|Hesabınızda şube yok/.test(m)) return "yetki_yok";
  return "genel";
}

/**
 * Formun istemcide denetlediği eksik (veri katmanının şemasıyla aynı kural, aynı sıra; sunucu yine denetler): ilk eksik ya da null
 */
export function fisFormEksigi(
  g: { tur: "mal_kabul"; kaynakTur: KaynakTuru | null; kaynakNo: string; tedarikciAdi: string; not: string } | { tur: "cikis"; neden: CikisNedeni | null; not: string },
): FisAcmaHatasi | "kaynak_sec" | "neden_sec" | null {
  if (g.tur === "mal_kabul") {
    if (!g.kaynakTur) return "kaynak_sec";
    if (g.kaynakTur !== "duzeltme" && !g.kaynakNo.trim()) return g.kaynakTur === "ithalat" ? "ithalat_no" : "fatura_no";
    if (g.kaynakTur === "duzeltme" && !g.not.trim()) return "duzeltme_notu";
    if (g.kaynakTur === "tedarikci" && !g.tedarikciAdi.trim()) return "tedarikci";
    return null;
  }
  if (!g.neden) return "neden_sec";
  if (nedenNotuZorunlu(g.neden) && !g.not.trim()) return g.neden === "kayip" ? "kayip_notu" : "diger_notu";
  return null;
}
