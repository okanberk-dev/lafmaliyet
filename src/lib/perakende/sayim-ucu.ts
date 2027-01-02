/**
 * Telefonun okutma ucunun sabit sözleşmesi (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu): adresler, sınırlar, hata
 * kodları, zarfın ve olayın denetimi, yanıtın biçimi. Sunucu (src/app/api/magaza/sayim) ve telefonun kuyruğu
 * (src/lib/perakende/sayim-kuyruk.ts) aynı dosyayı okur.
 *
 * Sürümler arası uyum: eski sayfanın kuyruğu yeni dağıtımdan sonra da aynı adrese gider ve kabul edilir. Zarfa ve olaya alan
 * EKLEMEK uyumludur (tanınmayan alan atılır, hata değildir); alan SİLMEK, adını ya da anlamını değiştirmek yasaktır. Yanıta
 * alan eklemek de uyumludur: telefon tanımadığı alanı okumaz.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import { z } from "zod";

import { bolumKimligiMi } from "./depo-bolumu";
import { BARKOD_EN_COK, BOLUM_EN_COK, OKUTMA_RED_NEDENLERI, OLAY_ADET_EN_COK, OLAY_TOPLU_EN_COK, okutmaSemasi, type OkutmaGirdisi } from "./stok-belgesi";

// ---------------------------------------------------------------- Adresler ve sınırlar

export const SAYIM_OLAY_UCU = "/api/magaza/sayim/olaylar";
export const SAYIM_BELGE_UCU = "/api/magaza/sayim/belge";
export const SAYIM_SOZLUK_UCU = "/api/magaza/sayim/sozluk";
/** Belgenin yalnız durumu (sayım, mal kabul, çıkış, transfer): kasayı bekleyen sayfa kendini buradan yeniler */
export const SAYIM_DURUM_UCU = "/api/magaza/sayim/durum";

/** Sözleşmenin sürümü (zarfın `v`'si). Eksik `v` 1 sayılır; bilinmeyen büyük sürüm de 1 gibi okunur (alan eklemek uyumlu) */
export const SAYIM_SOZLESME_SURUMU = 1;
/** Bir gönderimde en çok olay (veri katmanının toplu sınırı) */
export const SAYIM_TOPLU_EN_COK = OLAY_TOPLU_EN_COK;
/** Gövdenin en büyük boyu (bayt): 200 olay × en uzun alanlar ~70 KB; pay bırakıldı */
export const SAYIM_GOVDE_EN_COK = 256 * 1024;
/** Sayım ekranının ilk yüklemesindeki son okutma sayısı */
export const SAYIM_SON_OKUTMA = 30;

// ---------------------------------------------------------------- Hata kodları

/** İsteğin tamamını reddeden kodlar ve HTTP durumları */
export const SAYIM_ISTEK_HATALARI = {
  /** Oturum yok ya da süresi doldu: kuyruk bekler, yeniden girişten sonra gönderilir */
  oturum_yok: 401,
  /** Kişinin `stok.say` yetkisi yok ya da istek başka siteden geldi */
  yetki_yok: 403,
  /** Zarf okunamadı (JSON değil, alan eksik ya da türü yanlış) */
  gecersiz: 400,
  /** Gövde çok büyük ya da 200'den çok olay */
  cok_buyuk: 413,
  /** Şube seçilmedi ya da "Tümü" seçili */
  sube_yok: 400,
  /** Şube perakende değil (kafe): mağaza tablolarına hiç gidilmez */
  perakende_degil: 409,
  /** Mağazada stok özelliği kapalı */
  stok_kapali: 409,
  /** Şube kapalı (yazılmaz) */
  sube_kapali: 409,
  /** Belge yok, sayım değil, başka şubenin ya da kişinin erişemediği belge */
  belge_yok: 404,
  /** Kuyruk başka bir hesabın (aynı telefonda başka kişi girmiş): o kişinin adına yazılmaz */
  baska_kullanici: 409,
} as const;
export type SayimIstekHatasi = keyof typeof SAYIM_ISTEK_HATALARI;

/**
 * Olay başına red kodları: veri katmanının nedenleri (OKUTMA_RED_NEDENLERI) ve uçta denetlenenler. Yeni kod eklemek uyumludur
 * (telefon tanımadığı kodu "yazılmadı" diye gösterir); kod silinmez
 */
export const SAYIM_OLAY_REDLERI = [
  ...(Object.keys(OKUTMA_RED_NEDENLERI) as (keyof typeof OKUTMA_RED_NEDENLERI)[]),
  /** Belge okutmaya kapalı (onaylandı, uygulandı, iptal, geri çekildi) */
  "belge_kapali",
  /** Okutmanın kimliği uuid değil */
  "kimlik_gecersiz",
  /** Barkod yok */
  "barkod_yok",
  /** Adet tam sayı değil, sıfır, çok büyük ya da geri alma olmadan eksi */
  "adet_gecersiz",
  /** Bölümün adı çok uzun */
  "bolum_uzun",
  /** Okutmanın anı okunamadı */
  "zaman_gecersiz",
  /** Başka bir biçim hatası */
  "gecersiz",
] as const;
export type SayimOlayRedKodu = (typeof SAYIM_OLAY_REDLERI)[number];

// ---------------------------------------------------------------- İstek

/** Telefonun gönderdiği olay (sözleşmenin alanları; başka alan atılır) */
export interface SayimOlayi {
  /** Telefonun ürettiği uuid: aynı kimlik bir kez yazılır */
  id: string;
  barkod: string | null;
  /** Artı tam sayı; geri almada geri alınanın eksisi */
  adet: number;
  /** Geri alınan okutmanın kimliği */
  geriAlinan: string | null;
  /** Raf notu ("Raf 3") ya da seçilen bölümün adı */
  bolum: string | null;
  /**
   * İsteğe bağlı (geriye uyumlu; docs/MAGAZA-STOK.md › Depo bölümleri): seçilen bölüm, null bölümsüz seçildi. Eski sayfa
   * göndermez: belgenin varsayılan bölümü geçer. Bozuk değer yok sayılır, okutma reddedilmez
   */
  bolumId?: number | null;
  /**
   * İsteğe bağlı (geriye uyumlu): `bolumId` listeden seçildi, sayıma daha katılmamıştı; okutma bölümünü sayıma da katar. Katma isteği
   * gitmeden sayım başka telefondan bitirilebilir. Başka değer yok sayılır
   */
  sayimaKat?: true;
  /** Okutmanın anı, telefonun saatiyle (ISO 8601, saat dilimli) */
  zaman: string;
}

/** Elle adet düzeltmesi: geri al + yeni olay tek gönderimde (adetDuzelt) */
export interface SayimDuzeltmesi {
  /** Düzeltilen okutma */
  olayId: string;
  /** Yeni adet (0: yalnız geri alınır) */
  yeniAdet: number;
  /** Geri alma olayının kimliği */
  geriAlmaId: string;
  /** Yeni olayın kimliği (yeni adet 0 ise yok) */
  yeniOlayId: string | null;
  zaman: string;
}

/** İsteğin zarfı */
export interface SayimGonderimi {
  v: number;
  /** Şube (müdür ve personelde kendi şubesi; yöneticide seçili şube) */
  sube: string;
  belge: number;
  /** Kuyruğun sahibi: oturumun kullanıcısı olmalı (değilse `baska_kullanici`) */
  kisi: number;
  /** Telefonun kimliği (sır değil, rastgele) */
  cihaz: string;
  cihazAdi: string | null;
  /** Gönderimin anı, telefonun saatiyle */
  gonderim: string;
  /**
   * İsteğe bağlı (KP-48b, geriye uyumlu): bu gönderimden sonra telefonun kuyruğunda kalan okutma. Bitir geride kalan cihazı
   * adıyla söyler. Eski telefon göndermez; bozuk değer yok sayılır (gönderim reddedilmez)
   */
  kuyrukta?: number;
  /** Olaylar (en çok 200) ya da düzeltme: ikisinden biri */
  olaylar?: SayimOlayi[];
  duzeltme?: SayimDuzeltmesi;
}

const metinVeyaNull = z.union([z.string(), z.null()]).optional().transform((v) => v ?? null);

/** Zarf: tanınmayan alan atılır (ileri uyum); olaylar tek tek denetlenir (bozuk olay ötekileri düşürmez) */
export const sayimZarfiSemasi = z.object({
  v: z.number().int().optional().transform((v) => v ?? 1),
  sube: z.string().min(1).max(64),
  belge: z.number().int().min(1).max(2_147_483_647),
  kisi: z.number().int().min(1),
  cihaz: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  cihazAdi: metinVeyaNull,
  gonderim: z.string().min(1).max(40),
  kuyrukta: z.number().int().min(0).max(1_000_000).optional().catch(undefined),
  olaylar: z.array(z.unknown()).min(1).max(SAYIM_TOPLU_EN_COK).optional(),
  duzeltme: z
    .object({
      olayId: z.string().max(40),
      yeniAdet: z.number(),
      geriAlmaId: z.string().max(40),
      yeniOlayId: metinVeyaNull,
      zaman: z.string().max(40),
    })
    .optional(),
});
export type SayimZarfi = z.output<typeof sayimZarfiSemasi>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuidMi = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export type OlayDenetimi = { ok: true; olay: OkutmaGirdisi } | { ok: false; id: string | null; kod: SayimOlayRedKodu };

/**
 * Tek olayın denetimi (uçta, veri katmanından önce): sözleşmenin alanları seçilir, başkası atılır; hatalı olay kendi koduyla
 * reddedilir, gönderimin kalanı yazılır. Geçen olay veri katmanının şemasına (okutmaSemasi) uyar
 */
export function olayDenetle(ham: unknown): OlayDenetimi {
  const o = (ham && typeof ham === "object" ? ham : {}) as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id : null;
  if (!uuidMi(id)) return { ok: false, id, kod: "kimlik_gecersiz" };
  const barkod = typeof o.barkod === "string" ? o.barkod : null;
  const geriAlinan = o.geriAlinan == null ? null : o.geriAlinan;
  const adet = o.adet;
  // Geri almada da barkod gider (geri alınanınki): veri katmanının şeması barkodsuz okutmayı almaz
  if (!barkod?.trim()) return { ok: false, id, kod: "barkod_yok" };
  if (barkod && barkod.length > BARKOD_EN_COK) return { ok: false, id, kod: "barkod_uzun" };
  if (typeof adet !== "number" || !Number.isInteger(adet) || adet === 0 || Math.abs(adet) > OLAY_ADET_EN_COK || (adet < 0 && !geriAlinan)) return { ok: false, id, kod: "adet_gecersiz" };
  if (geriAlinan !== null && !uuidMi(geriAlinan)) return { ok: false, id, kod: "gecersiz" };
  const bolum = o.bolum == null ? null : o.bolum;
  if (bolum !== null && (typeof bolum !== "string" || bolum.trim().length > BOLUM_EN_COK)) return { ok: false, id, kod: "bolum_uzun" };
  const girdi: OkutmaGirdisi = { id, barkod: barkod ?? null, adet, geriAlinan: geriAlinan as string | null, bolum: bolum as string | null, ...(o.bolumId === null || bolumKimligiMi(o.bolumId) ? { bolumId: o.bolumId } : {}), ...(o.sayimaKat === true ? { sayimaKat: true } : {}), zaman: o.zaman as string };
  const p = okutmaSemasi.safeParse(girdi);
  if (!p.success) {
    const yol = p.error.issues[0]?.path?.[0];
    return { ok: false, id, kod: yol === "zaman" ? "zaman_gecersiz" : yol === "bolum" ? "bolum_uzun" : yol === "barkod" ? "barkod_uzun" : "gecersiz" };
  }
  return { ok: true, olay: girdi };
}

// ---------------------------------------------------------------- Yanıt

export type SayimOlayDurumu = "yazildi" | "yinelenen" | "bilinmeyen" | "reddedildi";

/** Olayın sonucu: yazıldı (ürünle eşlendi), yinelenen (önceden yazılmıştı), bilinmeyen (barkod katalogda yok; yine de yazıldı), reddedildi (kod ve metinle) */
export interface SayimOlaySonucu {
  id: string;
  durum: SayimOlayDurumu;
  kod?: SayimOlayRedKodu | string;
  /** Türkçe açıklama (telefon kodu şubenin dilinde gösterir) */
  metin?: string;
  /**
   * Olayın eşlendiği perakende ürünü (yazıldı ve yinelenende; bilinmeyende ve eşlenmemiş olayda null, reddedilende yok). Sonradan
   * eklenen alan (geriye uyumlu): telefon sözlüğünde olmayan bir ürün görünce sözlüğü yeniden doğrular
   */
  urunId?: number | null;
}

/** Sayılan toplamlar: yalnız sayılan (kör sayım: beklenen, fark ve stok yok) */
export interface SayimOzeti {
  urun: number;
  adet: number;
  okutma: number;
  bilinmeyen: number;
}

/** Olay ucunun başarılı yanıtı (200) */
export interface SayimOlayYaniti {
  v: number;
  sonuclar: SayimOlaySonucu[];
  ozet: SayimOzeti;
  /** Gönderimin dokunduğu ürünlerin ve barkodların güncel sayılanı (bütün cihazlar; yinelenen olayların ürünleri dahil) */
  urunler: { urunId: number; sayilan: number }[];
  bilinmeyenler: { barkod: string; sayilan: number }[];
  belge: { id: number; durum: string; okutmayaAcik: boolean };
  /** Panelin saati */
  simdi: string;
}

/** Reddedilen isteğin yanıtı (4xx) */
export interface SayimHataYaniti {
  hata: SayimIstekHatasi | string;
  metin: string;
}

/** Yanıtın gövdesinde kör sayımın asla geçmeyeceği anahtarlar (testler bunları arar) */
export const KOR_SAYIM_YASAK_ANAHTARLAR = ["beklenen", "fark", "bakiye", "stok", "hareketGordu", "sayilmadi", "sayilmayanlar", "kasaDurumu", "egitim", "disarida", "maliyet", "fiyat"] as const;
