/**
 * Mağaza stok belgesinin saf kuralları (KP-46a; docs/MAGAZA-STOK.md, sözleşme docs/MAGAZA-STOK-SOZLESME.md): belge türleri ve
 * durumları, durum makinesi (izinli geçişler, her geçişin yetkisi, sürümün değişip değişmediği), okutmanın belgeye kabulü
 * (normal, geç gelen ya da kapalı), okutma ve belge açma şemaları, olayın panel saatine çevrilmesi ve olaylardan satır özeti
 * (sayılan, ilk okutma anı t*, son okutma).
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de (KP-48a okutma ekranı) içe aktarabilir. Veri katmanı
 * src/server/perakende/stok-belgesi.ts bu kurallarla yazar; tests/stok-belgesi.test.ts bütün geçişleri dolaşır.
 */

import { z } from "zod";

import type { Capability } from "../roles";
import { ACILIS_DEPODA, DEPO_YOK, TRANSFER_AYNI_YER } from "./ic-depo";
import { aramaMetni, barkodYaz, denetimKarakteriVar, kategoriYoluCoz, kategoriYoluHatasi, kategoriYoluYaz, metinYaz } from "./katalog";

// ---------------------------------------------------------------- Türler ve durumlar (sözleşmeyle aynı adlar)

/**
 * Belge türü: sayım, mal kabul, stok çıkışı, depo transferi (iç depolar arasında; ürünün toplam stoğunu değiştirmez, sözleşme
 * seviyesi 3: src/lib/perakende/stok-kasa.ts `depoSeviyede`)
 */
export const BELGE_TURLERI = ["sayim", "mal_kabul", "cikis", "transfer"] as const;
export type BelgeTuru = (typeof BELGE_TURLERI)[number];

/** Sayımın durumları: sayılıyor → kasada (kasa farkı hesaplar) → incelemede → onaylandı → uygulandı; iptal ve geri çekildi */
export const SAYIM_DURUMLARI = ["sayiliyor", "kasada", "incelemede", "onaylandi", "uygulandi", "iptal", "geri_cekildi"] as const;
/** Mal kabulün, çıkışın ve transferin durumları: taslak → onaylandı (tamamlandı) → uygulandı; iptal ve geri çekildi */
export const FIS_DURUMLARI = ["taslak", "onaylandi", "uygulandi", "iptal", "geri_cekildi"] as const;
export const BELGE_DURUMLARI = ["sayiliyor", "taslak", "kasada", "incelemede", "onaylandi", "uygulandi", "iptal", "geri_cekildi"] as const;
export type BelgeDurumu = (typeof BELGE_DURUMLARI)[number];

/** Türün geçerli durumları */
export function turunDurumlari(tur: BelgeTuru): readonly BelgeDurumu[] {
  return tur === "sayim" ? SAYIM_DURUMLARI : FIS_DURUMLARI;
}

/** Yeni belgenin durumu */
export function ilkDurum(tur: BelgeTuru): BelgeDurumu {
  return tur === "sayim" ? "sayiliyor" : "taslak";
}

/** Şubede aynı anda tek olabilen sayımın durumları (veritabanının kısmi tekil dizini aynı listeyle) */
export const ACIK_SAYIM_DURUMLARI = ["sayiliyor", "kasada", "incelemede", "onaylandi"] as const satisfies readonly BelgeDurumu[];
/** Kasanın işi olan durumlar (belge listesine girer): `kasada` sayım ve `onaylandi` her belge */
export const KASAYA_GIDEN_DURUMLAR = ["kasada", "onaylandi"] as const satisfies readonly BelgeDurumu[];
/** Okutmanın normal yazıldığı durumlar */
export const OKUTMAYA_ACIK_DURUMLAR = ["sayiliyor", "taslak"] as const satisfies readonly BelgeDurumu[];
/** Okutmanın "geç gelen" yazıldığı durumlar (bitirilmiş, henüz onaylanmamış sayım): belge yeniden kasaya gider */
export const GEC_OKUTMA_DURUMLARI = ["kasada", "incelemede"] as const satisfies readonly BelgeDurumu[];

export const KAPSAMLAR = ["tam", "bolum"] as const;
export type SayimKapsami = (typeof KAPSAMLAR)[number];

/** Onayda sayılmayanlar için zorunlu seçim (varsayılan yok) */
export const SAYILMAYANLAR_KARARLARI = ["degistirme", "sifirla"] as const;
export type SayilmayanlarKarari = (typeof SAYILMAYANLAR_KARARLARI)[number];

/** Mal kabulün kaynağı: ithalat beyanı, tedarikçi faturası, düzeltme (nedeni notta) */
export const KAYNAK_TURLERI = ["ithalat", "tedarikci", "duzeltme"] as const;
export type KaynakTuru = (typeof KAYNAK_TURLERI)[number];

/**
 * Stok çıkışının nedeni (sözleşmenin listesi; kasa bilmediği nedenli belgeyi `seviye` ile bekletir). `numune` (S-14) sözleşme
 * seviyesi 2'den: yalnız seviyesi 2 ve üstü olan kasaya sunulur ve gönderilir (src/lib/perakende/stok-kasa.ts `numuneSeviyede`)
 */
export const CIKIS_NEDENLERI = ["hasar", "kayip", "tedarikciye_iade", "ic_kullanim", "numune", "diger"] as const;
export type CikisNedeni = (typeof CIKIS_NEDENLERI)[number];

/** Kasanın `durum` bildiriminin nedenleri (sözleşme › Bildirimler; `depo_yok` seviye 3: belgedeki depo kasada tanımlı değil) */
export const KASA_DURUM_NEDENLERI = ["yeniden_hesap", "egitim_degisti", "urun_yok", "onceki_belge", "seviye", "bicim", "depo_yok"] as const;
export type KasaDurumNedeni = (typeof KASA_DURUM_NEDENLERI)[number];
/** Onaylı sayımı yeniden kasaya düşüren nedenler (farkı yeniden hesaplanır, yetkili yeniden onaylar) */
export const YENIDEN_HESAP_NEDENLERI = ["yeniden_hesap", "egitim_degisti"] as const satisfies readonly KasaDurumNedeni[];

/** Kasanın uygulamadığı satırın nedeni: kasada karşılığı yok, kasada hizmet ürünü */
export const UYGULANMAMA_NEDENLERI = ["urun_yok", "hizmet"] as const;

/** Belgenin en çok satırı (sözleşme › Sınırlar: `satirlar` ve `sifirla` toplamı) */
export const BELGE_SATIR_EN_COK = 12_000;
/** Bir gönderimde en çok olay */
export const OLAY_TOPLU_EN_COK = 200;
/** Bir olayın adedi (eksi yalnız geri almada) */
export const OLAY_ADET_EN_COK = 100_000;
/**
 * Belgede bir ürünün (bilinmeyen barkodda barkodun) okutmalarının toplamı: aşan olay reddedilir. Satırın `sayilan`'ı ve
 * okumadaki toplamlar tam sayı sütununa sığsın diye (olay başına sınır tek başına toplamı tutmaz)
 */
export const SATIR_TOPLAM_EN_COK = 1_000_000;
/** Okutmanın barkodu (ham ve normalleştirilmiş; veritabanının kısıtıyla aynı) */
export const BARKOD_EN_COK = 80;
/** Bölüm etiketinin uzunluğu ("Raf A3", "Depo") */
export const BOLUM_EN_COK = 40;
/** Bölüm sayımının en çok kategori yolu */
export const KAPSAM_KATEGORI_EN_COK = 50;
/** Kasaya giden kişi adının uzunluğu (sözleşme: `onaylayan`, `kisi`) */
export const KISI_ADI_EN_COK = 60;

/** Adetle sayılan satış birimleri: kesirli birim (metre, kg) belgeye girmez (sözleşme › Birim) */
export const ADETLI_BIRIMLER = ["adet", "cift", "takim", "paket"] as const;
export function adetleSayilir(birim: string | null | undefined): boolean {
  return (ADETLI_BIRIMLER as readonly string[]).includes(birim ?? "adet");
}

// ---------------------------------------------------------------- Durum makinesi

/**
 * Belgenin eylemleri. Mağazanın: bitir (sayım), tamamla (mal kabul ve çıkış), saymaya devam, onayla, iptal, geri çek. Kasanın
 * (KP-46b'nin uçları; yetkisi imzalı şube anahtarı): sonuç (sayımın farkı), yeniden hesap (onaylı sayımın farkı tutmadı ya da
 * eğitim kipi değişti), uygulandı. Okutma ayrı kuraldır (`okutmaKabulu`)
 */
export const EYLEMLER = ["bitir", "tamamla", "devam", "onayla", "iptal", "geri_cek", "kasa_sonucu", "kasa_yeniden", "kasa_uyguladi"] as const;
export type BelgeEylemi = (typeof EYLEMLER)[number];

interface Gecis {
  turler: readonly BelgeTuru[];
  kaynaklar: readonly BelgeDurumu[];
  hedef: BelgeDurumu;
  /** Belge yeni sürüm alır mı (şubenin işareti değişir; kasa listeyi yeniden çeker) */
  surum: boolean;
}

/**
 * İzinli geçişler. Sürüm (sözleşme › Panelde): belge kasanın işini gerektiren duruma geçince (`kasada`, `onaylandi`) ve kasanın
 * işi kalkınca (iptal, geri çekme, saymaya devam, geç gelen okutma) değişir; `incelemede` ve `uygulandi` geçişi değiştirmez
 */
export const GECISLER: Readonly<Record<BelgeEylemi, Gecis>> = {
  bitir: { turler: ["sayim"], kaynaklar: ["sayiliyor"], hedef: "kasada", surum: true },
  tamamla: { turler: ["mal_kabul", "cikis", "transfer"], kaynaklar: ["taslak"], hedef: "onaylandi", surum: true },
  devam: { turler: ["sayim"], kaynaklar: ["kasada", "incelemede"], hedef: "sayiliyor", surum: true },
  onayla: { turler: ["sayim"], kaynaklar: ["incelemede"], hedef: "onaylandi", surum: true },
  iptal: { turler: BELGE_TURLERI, kaynaklar: ["sayiliyor", "taslak", "kasada", "incelemede"], hedef: "iptal", surum: true },
  geri_cek: { turler: BELGE_TURLERI, kaynaklar: ["onaylandi"], hedef: "geri_cekildi", surum: true },
  kasa_sonucu: { turler: ["sayim"], kaynaklar: ["kasada"], hedef: "incelemede", surum: false },
  kasa_yeniden: { turler: ["sayim"], kaynaklar: ["onaylandi"], hedef: "kasada", surum: true },
  // Geri çekme kasanın uygulamasından sonra vardıysa uygulama geçerlidir (sözleşme › Geri çekme)
  kasa_uyguladi: { turler: BELGE_TURLERI, kaynaklar: ["onaylandi", "geri_cekildi"], hedef: "uygulandi", surum: false },
};

const ACILIS_TAM = "Açılış sayımı tam sayımdır";
/** Açılış sayımına çevrilebilen durumlar: henüz onaylanmamış sayım */
const ACILISA_CEVRILEN_DURUMLAR = ["sayiliyor", "kasada", "incelemede"] as const satisfies readonly BelgeDurumu[];

/**
 * Sayım açılış sayımına çevrilebilir mi (belge açarkenki kuralla aynı: tam sayım, yalnız Mağaza'da): çevrilemezse nedeni, çevrilirse
 * null. Kasanın deneme kipinde hesapladığı sayım çevrilmez: deneme bitince silinir, açılış sayımı ondan sonra yapılır (sözleşme ›
 * Eğitim). Mağazada uygulanmış sayım olmaması ve yetki (`stok.onay`) veri katmanında. Tek açık sayım kuralı ayrıca bakılmaz: çevrilen
 * belge şubenin açık sayımıdır, ikincisi veritabanında olamaz
 */
export function acilisaCevirmeHatasi(b: { tur: BelgeTuru; durum: BelgeDurumu; kapsam: string | null; acilis: boolean; depoId: number | null; egitim: boolean | null }): string | null {
  if (b.tur !== "sayim") return "Yalnız sayım açılış sayımına çevrilir";
  if (b.acilis) return "Bu zaten açılış sayımı";
  if (!(ACILISA_CEVRILEN_DURUMLAR as readonly BelgeDurumu[]).includes(b.durum)) return `Sayım ${DURUM_ADI[b.durum]}: açılış sayımına çevrilemez`;
  if (b.kapsam !== "tam") return ACILIS_TAM;
  if (b.depoId !== null) return ACILIS_DEPODA;
  return b.egitim === true ? "Kasa deneme kipinde: açılış sayımı deneme bitince yapılır" : null;
}

/**
 * Açılış sayımı olmayan, onaylanmamış sayım (uygulanmış sayım yokken yetkili uyarılır); bölüm ve depo sayımı da açılışı kapatır.
 * Deneme kipinde hesaplanan sayım kapatmaz: uyarılmaz (ekranda deneme kipi uyarısı var)
 */
export function acilisUyarisiGerekir(b: { tur: BelgeTuru; durum: BelgeDurumu; acilis: boolean; egitim: boolean | null }): boolean {
  return b.tur === "sayim" && !b.acilis && b.egitim !== true && (ACILISA_CEVRILEN_DURUMLAR as readonly BelgeDurumu[]).includes(b.durum);
}

/**
 * Eylemin yetkisi (src/lib/roles.ts): sayan `stok.say` (belge açar, okutur, sayımı bitirir, mal kabulü ve depo transferini
 * tamamlar: transfer toplam stoğu değiştirmez); yetkili
 * `stok.onay` (onay, sayılmayanlar kararı, saymaya devam, iptal, geri çekme, stok çıkışının tamamlanması). Kasanın eylemi
 * oturumla yapılmaz: null
 */
export function eylemYetkisi(eylem: BelgeEylemi, tur: BelgeTuru): Capability | null {
  switch (eylem) {
    case "bitir":
      return "stok.say";
    case "tamamla":
      return tur === "cikis" ? "stok.onay" : "stok.say";
    case "devam":
    case "onayla":
    case "iptal":
    case "geri_cek":
      return "stok.onay";
    default:
      return null;
  }
}

/** Belgenin türünün ve durumunun adı (cümle içinde) */
export const TUR_ADI: Readonly<Record<BelgeTuru, string>> = { sayim: "Sayım", mal_kabul: "Mal kabul", cikis: "Stok çıkışı", transfer: "Depo transferi" };
export const DURUM_ADI: Readonly<Record<BelgeDurumu, string>> = {
  sayiliyor: "sayılıyor",
  taslak: "taslak",
  kasada: "kasada (fark hesaplanıyor)",
  incelemede: "incelemede",
  onaylandi: "onaylandı",
  uygulandi: "kasada uygulandı",
  iptal: "iptal edildi",
  geri_cekildi: "geri çekildi",
};

/** Geçişin sonucu: yeni durum ve sürüm, ya da kullanıcıya gidecek doğal cümle */
export type GecisSonucu = { ok: true; hedef: BelgeDurumu; surum: boolean } | { ok: false; hata: string };

/** Eylemin bu belgede yapılıp yapılamayacağı; yapılamıyorsa nedeni (yetki ayrıca denetlenir: `eylemYetkisi`) */
export function gecis(eylem: BelgeEylemi, tur: BelgeTuru, durum: BelgeDurumu): GecisSonucu {
  const g = GECISLER[eylem];
  if (!g.turler.includes(tur)) return { ok: false, hata: turHatasi(eylem, tur) };
  if (g.kaynaklar.includes(durum)) return { ok: true, hedef: g.hedef, surum: g.surum };
  return { ok: false, hata: durumHatasi(eylem, tur, durum) };
}

function turHatasi(eylem: BelgeEylemi, tur: BelgeTuru): string {
  if (eylem === "bitir" || eylem === "devam" || eylem === "onayla") return `${TUR_ADI[tur]} belgesi sayım gibi bitirilmez: Tamamla ile kapanır`;
  if (eylem === "tamamla") return "Sayım Tamamla ile değil, Bitir ile kasaya gider";
  return `${TUR_ADI[tur]} belgesinde bu işlem yok`;
}

function durumHatasi(eylem: BelgeEylemi, tur: BelgeTuru, durum: BelgeDurumu): string {
  const ad = TUR_ADI[tur];
  if (durum === "iptal") return `${ad} iptal edilmiş`;
  if (durum === "geri_cekildi") return `${ad} geri çekilmiş`;
  if (durum === "uygulandi") {
    if (eylem === "geri_cek") return `${ad} kasada uygulandı: geri çekilmez, düzeltmeyi yeni sayımla ya da stok çıkışıyla yapın`;
    return `${ad} kasada uygulandı: değiştirilemez`;
  }
  switch (eylem) {
    case "bitir":
      return durum === "kasada" ? "Sayım zaten bitirildi: fark kasada hesaplanıyor" : `Sayım ${DURUM_ADI[durum]}: bitirilemez`;
    case "tamamla":
      return `${ad} zaten tamamlandı`;
    case "devam":
      return durum === "onaylandi" ? "Sayım onaylandı: saymaya devam edilemez" : "Sayım zaten sürüyor";
    case "onayla":
      if (durum === "onaylandi") return "Sayım zaten onaylandı";
      if (durum === "kasada") return "Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın";
      return "Sayım henüz bitirilmedi: önce Bitir'e basın";
    case "iptal":
      return `${ad} onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin`;
    case "geri_cek":
      return `${ad} henüz onaylanmadı: geri çekmek yerine iptal edin`;
    default:
      return `${ad} ${DURUM_ADI[durum]}: bu işlem yapılamaz`;
  }
}

/** Okutmanın belgeye kabulü: açık belgede normal, bitirilmiş onaysız sayımda geç gelen (belge yeniden kasaya), sonrasında red */
export type OkutmaKabulu = { kabul: "normal" } | { kabul: "gec"; hedef: "kasada" } | { kabul: "red"; hata: string };

export const BELGE_KAPALI = "Belge okutmaya kapalı (onaylandı, uygulandı ya da iptal edildi): bu okutmalar yazılmadı";

export function okutmaKabulu(durum: BelgeDurumu): OkutmaKabulu {
  if ((OKUTMAYA_ACIK_DURUMLAR as readonly string[]).includes(durum)) return { kabul: "normal" };
  if ((GEC_OKUTMA_DURUMLARI as readonly string[]).includes(durum)) return { kabul: "gec", hedef: "kasada" };
  return { kabul: "red", hata: BELGE_KAPALI };
}

/** Kasaya giden durum mu (belge listesine girer) */
export function kasayaGider(durum: BelgeDurumu): boolean {
  return (KASAYA_GIDEN_DURUMLAR as readonly string[]).includes(durum);
}

// ---------------------------------------------------------------- Saat ve satır özeti

/**
 * Olayın panel saatindeki anı (sözleşme › Saat ve sıra): cihaz saatiyle okutma anı + (sunucuya varış − cihazın gönderim anı).
 * Kuyrukta bekleyen olay da cihazın saat farkı kadar düzelir. Varıştan sonraya düşmez (ileri saatli cihaz); `enErken`
 * verilirse (belgenin açılış anı) ondan önceye de düşmez: saati kuyruktayken düzelen cihazın eski olayı yıllar öncesine
 * gidip ilk okutma anını (t*) belgenin açılışından önceye çekmesin (kasa beklenen(t*)'ı o anda hesaplar)
 */
export function olayAni(istemci: Date, gonderim: Date, varis: Date, enErken?: Date): Date {
  const an = Math.min(istemci.getTime() + (varis.getTime() - gonderim.getTime()), varis.getTime());
  return new Date(enErken ? Math.max(an, Math.min(enErken.getTime(), varis.getTime())) : an);
}

export interface OzetOlayi {
  id: string;
  urunId: number | null;
  adet: number;
  zaman: Date;
  geriAlinan: string | null;
}

export interface SatirOzeti {
  urunId: number;
  /** Olayların toplamı (geri almalar dahil): sayımda sayılan, mal kabul ve çıkışta adet */
  sayilan: number;
  /** t*: geri alınmamış en eski olayın anı (geri alınan ve geri alan olay girmez) */
  ilkOkutma: Date | null;
  /** Geri alınmamış en yeni olay */
  sonOkutma: Date | null;
}

/**
 * Olaylardan ürün başına satır (sözleşme › İlk okutma anı): ürüne bağlanmamış olay (bilinmeyen barkod) girmez; toplamı sıfır
 * olup geri alınmamış olayı kalmayan ürün de girmez (okutulup geri alınan ürün sayılmamıştır). Sıra ürün kimliğine göre
 */
export function satirOzeti(olaylar: readonly OzetOlayi[]): SatirOzeti[] {
  const geriAlinan = new Set(olaylar.map((o) => o.geriAlinan).filter((x): x is string => !!x));
  const byUrun = new Map<number, SatirOzeti>();
  for (const o of olaylar) {
    if (o.urunId == null) continue;
    const s = byUrun.get(o.urunId) ?? { urunId: o.urunId, sayilan: 0, ilkOkutma: null, sonOkutma: null };
    s.sayilan += o.adet;
    if (!o.geriAlinan && !geriAlinan.has(o.id)) {
      if (!s.ilkOkutma || o.zaman < s.ilkOkutma) s.ilkOkutma = o.zaman;
      if (!s.sonOkutma || o.zaman > s.sonOkutma) s.sonOkutma = o.zaman;
    }
    byUrun.set(o.urunId, s);
  }
  return [...byUrun.values()].filter((s) => s.ilkOkutma !== null || s.sayilan !== 0).sort((a, b) => a.urunId - b.urunId);
}

// ---------------------------------------------------------------- Şemalar

/** Şemanın ilk hatasının metni (kullanıcıya giden) */
export function belgeSemaHatasi(e: z.ZodError): string {
  const i = e.issues[0];
  if (!i) return "Belge bilgisi geçersiz";
  if (i.code === "unrecognized_keys") return `Tanınmayan alan: ${i.keys.join(", ")}`;
  return i.message;
}

const serbestMetin = (ad: string, enCok: number) =>
  z
    .string({ message: `${ad} metin olmalı` })
    .transform(metinYaz)
    .pipe(
      z
        .string()
        .max(enCok, { message: `${ad} en çok ${enCok} karakter` })
        .refine((v) => !denetimKarakteriVar(v), { message: `${ad} yazdırılamayan karakter var` }),
    );
const istegeBagliMetin = (ad: string, enCok: number) =>
  z
    .union([serbestMetin(ad, enCok), z.null()])
    .optional()
    .transform((v) => v || null);

/** İptalin ve geri çekmenin nedeni: zorunlu, 3–300 karakter */
export const nedenSemasi = serbestMetin("Neden", 300).pipe(z.string().min(3, { message: "Nedenini yazın (en az 3 karakter)" }));

/** Bölüm sayımının kategori yolları: en az bir, en çok 50; her biri katalogdaki gibi ("Bedroom > Bed Linen") */
const kategorilerSemasi = z
  .array(z.string({ message: "Kategori yolu metin olmalı" }), { message: "Bölüm sayımı için kategori seçin" })
  .min(1, { message: "Bölüm sayımı için en az bir kategori seçin" })
  .max(KAPSAM_KATEGORI_EN_COK, { message: `Bölüm sayımında en çok ${KAPSAM_KATEGORI_EN_COK} kategori` })
  .transform((liste, ctx) => {
    const out: string[] = [];
    for (const yol of liste) {
      const seviyeler = kategoriYoluCoz(yol);
      const hata = seviyeler.length ? kategoriYoluHatasi(seviyeler) : "Kategori yolu boş";
      if (hata) {
        ctx.addIssue({ code: "custom", message: hata });
        return z.NEVER;
      }
      const yaz = kategoriYoluYaz(seviyeler)!;
      if (!out.includes(yaz)) out.push(yaz);
    }
    return out;
  });

/** Belgenin yeri (iç depo kimliği); yoksa ya da null ise Mağaza (çıktıda null) */
const depoAlani = z
  .union([z.number({ message: DEPO_YOK }).int({ message: DEPO_YOK }).min(1, { message: DEPO_YOK }).max(2_147_483_647, { message: DEPO_YOK }), z.null()], { message: DEPO_YOK })
  .optional()
  .transform((v) => v ?? null);

/**
 * Yeni belge: sayım (tam ya da bölüm), mal kabul (kaynağıyla), stok çıkışı (nedeniyle) ya da depo transferi (Nereden, Nereye).
 * `depo`: mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda sayılan yer, transferde kaynak; `hedefDepo` yalnız transferde.
 * Yoksa Mağaza. Deponun şubesi, arşivi ve kasanın seviyesi veri katmanında (src/server/perakende/stok-belgesi.ts belgeAc)
 */
export const belgeAcmaSemasi = z.discriminatedUnion(
  "tur",
  [
    z
      .object({
        tur: z.literal("sayim"),
        kapsam: z.enum(KAPSAMLAR, { message: "Sayımın kapsamını seçin: tam ya da bölüm" }),
        kategoriler: kategorilerSemasi.optional(),
        acilis: z.boolean({ message: "Açılış sayımı evet ya da hayır olmalı" }).optional(),
        depo: depoAlani,
        not: istegeBagliMetin("Not", 500),
      })
      .strict()
      .superRefine((v, ctx) => {
        if (v.kapsam === "bolum" && !v.kategoriler?.length) ctx.addIssue({ code: "custom", message: "Bölüm sayımı için en az bir kategori seçin" });
        if (v.kapsam === "tam" && v.kategoriler?.length) ctx.addIssue({ code: "custom", message: "Tam sayımda kategori seçilmez" });
        if (v.acilis && v.kapsam !== "tam") ctx.addIssue({ code: "custom", message: ACILIS_TAM });
        if (v.acilis && v.depo != null) ctx.addIssue({ code: "custom", message: ACILIS_DEPODA });
      }),
    z
      .object({
        tur: z.literal("mal_kabul"),
        kaynakTur: z.enum(KAYNAK_TURLERI, { message: "Mal kabulün kaynağını seçin: ithalat beyanı, tedarikçi faturası ya da düzeltme" }),
        kaynakNo: istegeBagliMetin("Belge numarası", 60),
        tedarikciAdi: istegeBagliMetin("Tedarikçinin adı", 120),
        depo: depoAlani,
        not: istegeBagliMetin("Not", 500),
      })
      .strict()
      .superRefine((v, ctx) => {
        if (v.kaynakTur !== "duzeltme" && !v.kaynakNo) ctx.addIssue({ code: "custom", message: v.kaynakTur === "ithalat" ? "İthalat beyanının numarasını yazın" : "Tedarikçi faturasının numarasını yazın" });
        if (v.kaynakTur === "duzeltme" && !v.not) ctx.addIssue({ code: "custom", message: "Düzeltmenin nedenini nota yazın" });
        // Tedarikçi faturasında tedarikçinin adı serbest metin (KP-49; kafenin tedarikçi tablosuna bağlanmaz), ithalatta isteğe bağlı
        if (v.kaynakTur === "tedarikci" && v.kaynakNo && !v.tedarikciAdi) ctx.addIssue({ code: "custom", message: "Tedarikçinin adını yazın" });
      }),
    z
      .object({
        tur: z.literal("cikis"),
        neden: z.enum(CIKIS_NEDENLERI, { message: "Stok çıkışının nedenini seçin" }),
        depo: depoAlani,
        not: istegeBagliMetin("Not", 500),
      })
      .strict()
      .superRefine((v, ctx) => {
        // Diğer ve kayıpta ne olduğu notta yazılı olmalı (KP-49): "kayıp" tek başına neyin, nerede kaybolduğunu söylemez
        if ((v.neden === "diger" || v.neden === "kayip") && !v.not) ctx.addIssue({ code: "custom", message: v.neden === "kayip" ? "Kaybın ne olduğunu nota yazın" : "Çıkışın nedenini nota yazın" });
      }),
    z
      .object({
        tur: z.literal("transfer"),
        depo: depoAlani,
        hedefDepo: depoAlani,
        not: istegeBagliMetin("Not", 500),
      })
      .strict()
      .superRefine((v, ctx) => {
        // İkisi de Mağaza (ikisi de yok) dahil: transfer iki ayrı yer arasındadır
        if (v.depo === v.hedefDepo) ctx.addIssue({ code: "custom", message: TRANSFER_AYNI_YER });
      }),
  ],
  { message: "Belge türünü seçin: sayım, mal kabul, stok çıkışı ya da depo transferi" },
);
export type BelgeAcmaGirdisi = z.input<typeof belgeAcmaSemasi>;
export type BelgeAcma = z.output<typeof belgeAcmaSemasi>;

/** Not zorunlu çıkış nedenleri (KP-49): diğer ve kayıp */
export const NOT_ZORUNLU_NEDENLER = ["kayip", "diger"] as const satisfies readonly CikisNedeni[];

/**
 * Mal kabulün belge numarasının karşılaştırılan hali (KP-49, aynı belge no uyarısı): harf ve rakam dışı karakterler (boşluk, tire,
 * eğik çizgi, nokta) atılır, büyük-küçük harf ayrılmaz ("C-2026/118" = "c 2026 118"). Gümrük beyanı ve fatura numaraları ASCII'dir;
 * ASCII olmayan harf de atılır (veritabanındaki karşılaştırma aynı kuralla). Boş kalırsa null (karşılaştırılmaz)
 */
export function belgeNoAnahtari(no: string | null | undefined): string | null {
  const k = (no ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
  return k || null;
}

/** Olayın ve cihazın kimliği: istemcinin ürettiği uuid */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const olayKimligi = z
  .string({ message: "Okutmanın kimliği yok" })
  .regex(UUID, { message: "Okutmanın kimliği geçersiz" })
  .transform((v) => v.toLowerCase());
/** Cihazın kimliği: sır olmayan rastgele kimlik (telefon) ya da `kasa:<kasa kimliği>` */
const CIHAZ = /^(kasa:)?[A-Za-z0-9_-]{8,64}$/;
/**
 * Cihazdan ve kasadan gelen anların makul aralığı (UTC yılı): dışındaki değer biçim hatasıdır, veritabanına gitmez (Postgres
 * 0000 yılını reddeder; yazım 500 dönüp kasayı ve telefonun kuyruğunu sonsuz yeniden denemeye sokardı)
 */
export const AN_YIL_ARALIGI = { en: 2000, son: 2100 } as const;
export const anMakul = (d: Date): boolean => !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= AN_YIL_ARALIGI.en && d.getUTCFullYear() <= AN_YIL_ARALIGI.son;
/**
 * Cihazın saatiyle gelen an (okutmanın `zaman`'ı, `gonderim`): yalnız veritabanının saklayabildiği aralık (UTC yılı 1–9999).
 * Saati sıfırlanmış telefonun (1970) okutması reddedilmez: an `zaman + (varış − gonderim)` ile panel saatine çevrilir, cihazın
 * saati ayrıca saklanır (sözleşme › İlk okutma anı). 2000–2100 aralığı (`anMakul`) yalnız kasanın kendi saatiyle yazdığı
 * anlarda (özet, uygulandı): imzası ±300 sn tutan kasanın saati doğrudur
 */
export const anSaklanabilir = (d: Date): boolean => !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1 && d.getUTCFullYear() <= 9999;
const isoAn = (ad: string) =>
  z
    .string({ message: `${ad} yok` })
    .datetime({ offset: true, message: `${ad} geçersiz` })
    .transform((v) => new Date(v))
    .refine(anSaklanabilir, { message: `${ad} geçersiz` });

/** Tek okutma olayı: barkod ya da ürün kimliği (elle seçim) zorunlu; adet sıfır olamaz, eksi yalnız geri almada */
export const okutmaSemasi = z
  .object({
    id: olayKimligi,
    barkod: z
      .union([z.string({ message: "Barkod metin olmalı" }).max(BARKOD_EN_COK, { message: `Barkod en çok ${BARKOD_EN_COK} karakter` }), z.null()])
      .optional()
      .transform((v) => (v == null ? null : aramaMetni(v) || null)),
    urunId: z.union([z.number().int().min(1).max(2_147_483_647), z.null()], { message: "Ürün kimliği geçersiz" }).optional().transform((v) => v ?? null),
    adet: z
      .number({ message: "Adet sayı olmalı" })
      .int({ message: "Adet tam sayı olmalı" })
      .min(-OLAY_ADET_EN_COK, { message: "Adet çok büyük" })
      .max(OLAY_ADET_EN_COK, { message: "Adet çok büyük" })
      .refine((v) => v !== 0, { message: "Adet sıfır olamaz" }),
    geriAlinan: z.union([olayKimligi, z.null()]).optional().transform((v) => v ?? null),
    bolum: istegeBagliMetin("Bölüm", BOLUM_EN_COK),
    not: istegeBagliMetin("Not", 200),
    zaman: isoAn("Okutmanın anı"),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.barkod && v.urunId == null) ctx.addIssue({ code: "custom", message: "Okutmada barkod ya da ürün yok" });
    if (v.adet < 0 && !v.geriAlinan) ctx.addIssue({ code: "custom", message: "Eksi adet yalnız geri almada olur" });
    if (v.geriAlinan && v.geriAlinan === v.id) ctx.addIssue({ code: "custom", message: "Okutma kendisini geri alamaz" });
  });
export type OkutmaGirdisi = z.input<typeof okutmaSemasi>;
export type Okutma = z.output<typeof okutmaSemasi>;

/** Bir cihazın toplu gönderimi: cihaz, adı, gönderim anı (cihazın saatiyle) ve en çok 200 olay */
export const okutmaGonderimiSemasi = z
  .object({
    cihaz: z.string({ message: "Cihazın kimliği yok" }).regex(CIHAZ, { message: "Cihazın kimliği geçersiz" }),
    cihazAdi: istegeBagliMetin("Cihazın adı", KISI_ADI_EN_COK),
    gonderim: isoAn("Gönderim anı"),
    olaylar: z
      .array(okutmaSemasi, { message: "Okutmalar liste olmalı" })
      .min(1, { message: "Gönderilecek okutma yok" })
      .max(OLAY_TOPLU_EN_COK, { message: `Bir gönderimde en çok ${OLAY_TOPLU_EN_COK} okutma` }),
  })
  .strict()
  .superRefine((v, ctx) => {
    const ids = new Set<string>();
    for (const o of v.olaylar) {
      if (ids.has(o.id)) {
        ctx.addIssue({ code: "custom", message: "Aynı okutma gönderimde iki kez var" });
        return;
      }
      ids.add(o.id);
    }
  });
export type OkutmaGonderimiGirdisi = z.input<typeof okutmaGonderimiSemasi>;
export type OkutmaGonderimi = z.output<typeof okutmaGonderimiSemasi>;

/**
 * Ürün tanıtılınca (yeni ürün, barkod ya da birim değişikliği, içe aktarma) bekleyen okutmaların sonucu: ürüne bağlanan okutma,
 * belge ve ürün sayısı; `kapali` kapanmış (onaylandı, uygulandı) belgede kalıp stoğa girmeyen kodlar (`kapaliFazla`: listeye
 * sığmayanlar); `adetsiz` ürünü adetle satılmadığı (metre, kilo) için eşleşmeyip açık belgede bekleyen kodlar (yoksa alan
 * yok). Adet, beklenen ve stok yoktur (kör sayım)
 */
export interface EslesmeSonucu {
  okutma: number;
  belge: number;
  urun: number;
  kapali: { barkod: string; belgeId: number; tur: BelgeTuru }[];
  kapaliFazla: number;
  adetsiz?: string[];
  adetsizFazla?: number;
}

/** Okutmanın normalleştirilmiş barkodu (katalogla eşleşen hal; kasanın `barkodYaz`'ı) */
export function okutmaBarkodu(ham: string | null | undefined): string | null {
  return barkodYaz(aramaMetni(ham));
}

/** Okutmanın yazılmama nedeni (olay başına; gönderimin kalanı yazılır) */
export const OKUTMA_RED_NEDENLERI = {
  adetle_sayilmiyor: "Bu ürün adetle sayılmıyor (metre ya da kilo): belgeye okutulmaz",
  urun_yok: "Seçilen ürün bu mağazanın kataloğunda yok",
  geri_alinan_yok: "Geri alınan okutma bu belgede yok",
  geri_alinan_tutmuyor: "Geri alma, geri alınan okutmanın adedinin eksisi olmalı",
  zaten_geri_alindi: "Bu okutma zaten geri alındı",
  geri_alma_geri_alinmaz: "Geri alma geri alınmaz: ürünü yeniden okutun",
  barkod_uzun: `Barkod çok uzun (en çok ${BARKOD_EN_COK} karakter): bu okutma yazılmadı`,
  toplam_cok: `Bu ürünün belgedeki toplamı ${SATIR_TOPLAM_EN_COK.toLocaleString("tr-TR")} adedi aşıyor: bu okutma yazılmadı`,
} as const;
export type OkutmaRedNedeni = keyof typeof OKUTMA_RED_NEDENLERI;
