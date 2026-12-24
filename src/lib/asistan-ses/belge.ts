/*
 * Sesli asistan sekmesinde dosya ekleme (belge okuma; docs/ASISTAN-SES.md › Dosya ekleme; EL1 planı §3.1, §3.4). Saf:
 * tarayıcı ve sunucu ortak; tests/asistan-ses-pel3b.test.ts.
 *
 * - Okuma YENİ bir yapay zekâ yolu değildir: fotoğraf panelin fiş okumasıyla (`POST /api/foto`, tür `fis`, `oku=1`;
 *   readPhotoFor) okunur. Tür, boyut, saatlik yükleme ve günlük okuma sınırları ve hata metinleri oradakinin aynısı.
 * - Önizleme sunucudan gelir (`/api/asistan-ses/belge`, `onizle`): fotoğrafın son okuması yöneticinin kurallarıyla
 *   yeniden kurulur (Panel asistanının fiş fotoğrafıyla aynı yol: src/server/assistant-ops/receipt.ts › chatReceipt).
 * - Kayıt doğrudan yazılmaz: `taslak` mevcut onay kartını (planOp) hazırlar; yazım yalnız kartın Onayla'sında.
 * - ElevenLabs'e (görüşme açıksa) YALNIZ `belgeOzeti` gider: sabit kalıp ve kalem sayısı. Dosya, görsel, okunan metin,
 *   yer adı, tutar ve tarih gitmez (girdi türü buna izin vermez; test kilitler).
 */

import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";

import { KATEGORI_SECIN } from "@/lib/photo-read/foto-metin";

import { sesHata, sesMetin } from "./ses-metin";

/** Önizlemede okunan değerler (ekranda gösterilir; ElevenLabs'e gitmez) */
export interface BelgeOnizleme {
  fotoId: number;
  /** Okuma başarılı mı (okunamadıysa `hata`) */
  okundu: boolean;
  hata: string | null;
  /** "fiş", "e-Arşiv fatura", "fatura" */
  belgeAdi: string | null;
  belge: "fis" | "e_arsiv" | "fatura" | null;
  tutar: number | null;
  tarih: string | null;
  yer: string | null;
  neAlindi: string | null;
  kdv: number | null;
  fisNo: string | null;
  odeme: "nakit" | "kart" | "diger" | null;
  /** Önerilen gider kategorisi (adı) */
  kategori: string | null;
  /** Okunan kalem sayısı */
  kalem: number;
  /** Okumanın denetimleri: mevcut kayıtlarla karşılaştırma ("zaten eklenmiş olabilir"), kartla ödenmiş, KDV… */
  uyarilar: string[];
  /** Bugünün kasa günü */
  kasaGunu: string;
  /** Kaydın yazılacağı şube (ekranın ya da oturumun kapsamı); seçilemiyorsa null */
  sube: string | null;
  /** Şubeyle ilgili not: şube yoksa kartın neden hazırlanamadığı, deneme modunda "yalnız deneme şubesine" */
  subeNotu: string | null;
  /** Seçilebilen etkin gider kategorileri (adları) */
  kategoriler: string[];
  /** Okunana göre önerilen kart */
  oneri: BelgeKarti;
}

/** Hazırlanacak onay kartı: kasadan çıkan (nakit, bugünün kasasından) ya da Aylık harcamalar gideri */
export type BelgeKarti = "kasadan_cikan" | "harcama";

/** Sunucunun okumasından önizleme (ReceiptReading biçimi; tür bağımlılığı olmasın diye yapısal) */
export interface BelgeOkumasi {
  ok: boolean;
  error: string | null;
  docType: "fis" | "e_arsiv" | "fatura";
  values: { amount: number | null; receiptDate: string | null; store: string | null; summary: string | null; vat: number | null; receiptNo: string | null; paymentMethod: "nakit" | "kart" | "diger" | null };
  checks: { level: "warn" | "info"; text: string }[];
}

/** Kartın önerisi: nakit ödenmiş ve bugünün (ya da tarihsiz) fişi kasadan çıkandır; öteki her durum harcama */
export function belgeOnerisi(o: { odeme: BelgeOnizleme["odeme"]; tarih: string | null; kasaGunu: string }): BelgeKarti {
  return o.odeme === "nakit" && (o.tarih === null || o.tarih === o.kasaGunu) ? "kasadan_cikan" : "harcama";
}

export function belgeOnizlemesi(o: {
  fotoId: number;
  reading: BelgeOkumasi | null;
  categoryName: string | null;
  itemCount: number;
  cashDay: string;
  sube: string | null;
  subeNotu?: string | null;
  kategoriler: string[];
  /** Önizlemenin dili: belgenin adı, okuma hatası ve uyarılar. Belgeden okunan ad ve metin çevrilmez */
  dil?: Dil;
}): BelgeOnizleme {
  const dil = o.dil ?? "tr";
  const r = o.reading;
  const v = r?.ok ? r.values : null;
  const odeme = v?.paymentMethod ?? null;
  const tarih = v?.receiptDate ?? null;
  return {
    fotoId: o.fotoId,
    okundu: Boolean(r?.ok),
    hata: r?.ok ? null : r?.error ? cozHata(r.error, dil) : sesHata(dil).belge.okunamadi,
    belgeAdi: r?.ok ? sesMetin(dil).belge.ad[r.docType] : null,
    belge: r?.ok ? r.docType : null,
    tutar: v?.amount ?? null,
    tarih,
    yer: v?.store ?? null,
    neAlindi: v?.summary ?? null,
    kdv: v?.vat ?? null,
    fisNo: v?.receiptNo ?? null,
    odeme,
    kategori: o.categoryName,
    kalem: r?.ok ? kalemSayisi(o.itemCount) : 0,
    // dil-sabit: iki dilin kümesi
    uyarilar: r?.ok ? r.checks.filter((c) => !KATEGORI_SECIN.has(c.text)).map((c) => cozHata(c.text, dil)) : [],
    kasaGunu: o.cashDay,
    sube: o.sube,
    subeNotu: o.subeNotu ?? null,
    kategoriler: o.kategoriler,
    oneri: belgeOnerisi({ odeme, tarih, kasaGunu: o.cashDay }),
  };
}

const kalemSayisi = (n: unknown): number => (typeof n === "number" && Number.isInteger(n) && n > 0 ? Math.min(n, 999) : 0);

/**
 * Onay kartının girdisi (planOp; `kasadan_cikan_ekle` ya da `harcama_ekle`, `fisFotografi` ile). Tutar kullanıcının
 * önizlemede yazdığı ya da okunan; kategori kullanıcının seçtiği, hiç verilmediyse (undefined) önerilen. `null`: kullanıcı
 * "Seçilmedi" dedi, kart kategorisiz (kasadan çıkan Aylık harcamalar'a yazılmaz; harcama kartı kategori ister). Şube girdiye yazılmaz: kart ekranın /
 * oturumun şubesiyle (planOp'un kapsamı) hazırlanır. Fişin tarihi, numarası ve KDV'si kartta sunucunun okumasından
 * (preview.ts › receiptPart). Kart hazırlanamıyorsa Türkçe neden.
 */
export function belgeTaslakGirdisi(
  tur: BelgeKarti,
  o: { fotoId: number; okuma: BelgeOkumasi | null; kasaGunu: string; tutar?: number | null; kategori?: string | null; varsayilanKategori: string | null },
): { ok: true; islem: "kasadan_cikan_ekle" | "harcama_ekle"; girdi: Record<string, unknown> } | { ok: false; metin: string } {
  const v = o.okuma?.ok ? o.okuma.values : null;
  const tutar = o.tutar ?? v?.amount ?? null;
  if (tutar === null || !Number.isFinite(tutar) || tutar <= 0) return { ok: false, metin: sesHata.tr.belge.tutarYok };
  const kategori = ((o.kategori === undefined ? o.varsayilanKategori : o.kategori) ?? "").trim() || null;
  const yer = v?.store ? v.store.slice(0, 60) : undefined;
  const neAlindi = v?.summary ? v.summary.slice(0, 200) : undefined;
  if (tur === "kasadan_cikan") {
    const belge = o.okuma?.ok ? o.okuma.docType : "fis";
    // Fatura ve e-Arşiv Paraşüt'ten de gelir: Aylık harcamalar'a ikinci kez yazılmasın (kasanın fiş formuyla aynı ilk hâl)
    const harcamalaraYaz = kategori !== null && belge === "fis";
    return {
      ok: true,
      islem: "kasadan_cikan_ekle",
      girdi: { tur: "harcama", tutar, ...(yer ? { yer } : {}), ...(neAlindi ? { aciklama: neAlindi } : {}), belge, ...(kategori ? { kategori } : {}), harcamalaraYaz, fisFotografi: o.fotoId },
    };
  }
  if (!kategori) return { ok: false, metin: sesHata.tr.belge.kategoriYok };
  const tarih = v?.receiptDate && v.receiptDate <= o.kasaGunu ? v.receiptDate : o.kasaGunu;
  const aciklama = [yer, neAlindi].filter(Boolean).join(" · ").slice(0, 200);
  return {
    ok: true,
    islem: "harcama_ekle",
    girdi: { kategori, tutar, tarih, ...(v?.paymentMethod ? { odemeSekli: v.paymentMethod } : {}), ...(aciklama ? { aciklama } : {}), fisFotografi: o.fotoId },
  };
}

/** ElevenLabs'e giden olay: yalnız durum ve kalem sayısı (başka alan yok) */
export type BelgeOlayi = { tur: "okundu"; kalem: number } | { tur: "okunamadi" } | { tur: "taslak" };

/**
 * Görüşme açıkken ajana bağlam olarak giden TEK metin (`sendContextualUpdate`). Sabit kalıp; değişken yalnız kalem sayısı
 * (tam sayı, 0–999). Belgenin içeriği (yer, tutar, tarih, kalemlerin adı), dosya ve görsel gitmez. dil-sabit-blok: ajan okur
 */
export function belgeOzeti(o: BelgeOlayi): string {
  if (o.tur === "okundu") {
    const n = kalemSayisi(o.kalem);
    return `Kullanıcı panelde bir belge ekledi: belge okundu, önizleme ekranda${n ? `, ${n} kalem` : ""}. Belgenin içeriği sana gönderilmez; ayrıntı sorulursa ekrandaki önizlemeye bakmasını söyle. Kayıt yalnız ekrandaki kartın Onayla düğmesiyle yapılır.`;
  }
  if (o.tur === "okunamadi") return "Kullanıcı panelde bir belge ekledi ama belge okunamadı; nedeni ekranda yazıyor.";
  return "Ekranda belgeden bir onay kartı hazırlandı; kullanıcı karttaki Onayla'ya basmadıkça hiçbir şey kaydedilmez.";
}

/** İstek gövdesinin en uzun boyu (bayt) */
export const BELGE_GOVDE_EN_UZUN = 2_048;

// Uç Türkçesiyle kurar, kişinin diline yanıtta çevirir (src/server/asistan-ses/belge.ts)
export const BELGE_METINLERI = {
  koken: sesHata.tr.oturum.koken,
  oturumYok: sesHata.tr.durum[401],
  yonetici: sesHata.tr.belge.yonetici,
  hiz: sesHata.tr.oturum.hiz,
  govde: sesHata.tr.oturum.koken,
  subeSec: sesHata.tr.belge.subeSec,
  denemeSubesiKullanilamaz: sesHata.tr.belge.denemeSubesiKullanilamaz,
  hata: sesHata.tr.belge.hata,
} as const;

/** Deneme modunda önizlemenin notu */
export const belgeDenemeNotu = (sube: string) => sesHata.tr.belge.denemeNotu(sube);

/** Deneme modunda ekranda başka şube seçiliyken kartın reddi */
export const belgeDenemeFarkli = (sube: string) => sesHata.tr.belge.denemeFarkli(sube, sube);

export const BELGE_UCU = "/api/asistan-ses/belge";

/** Ekranın hata metni: 404 "kapalı" (uç yokmuş gibi), 401 ve ağ hatası ekranın kendi metni, ötekilerde sunucununki */
export function belgeHataMetni(status: number, govde: unknown, dil: Dil = "tr"): string {
  if (status === 0) return sesHata(dil).ag;
  const durum: Record<number, string> = sesHata(dil).durum;
  if (status === 404 || status === 401) return durum[status];
  const sunucu = govde && typeof govde === "object" ? (govde as { hata?: unknown }).hata : undefined;
  if (typeof sunucu === "string" && sunucu.trim() && sunucu.length <= 300) return sunucu.trim();
  return sesHata(dil).belge.hata;
}

export type BelgeGovdesi =
  | { islem: "onizle"; fotoId: number; sube?: string }
  | { islem: "taslak"; fotoId: number; tur: BelgeKarti; tutar?: number; kategori?: string | null; sube?: string };

/** Dosya ekleme ucunu çağırır (panelin kendi sayfasından, çerez oturumu). Yanıtın gövdesi `tamam` taşımazsa hata */
export async function belgeIste<T>(fetcher: typeof fetch, govde: BelgeGovdesi, dil: Dil = "tr"): Promise<{ ok: true; veri: T } | { ok: false; metin: string }> {
  let res: Response;
  try {
    res = await fetcher(BELGE_UCU, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde), cache: "no-store", credentials: "same-origin" });
  } catch {
    return { ok: false, metin: belgeHataMetni(0, null, dil) };
  }
  const veri = (await res.json().catch(() => null)) as unknown;
  if (!res.ok || !veri || typeof veri !== "object" || (veri as { tamam?: unknown }).tamam !== true) return { ok: false, metin: belgeHataMetni(res.ok ? 500 : res.status, veri, dil) };
  return { ok: true, veri: veri as T };
}
