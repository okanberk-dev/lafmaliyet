import { z } from "zod";

import { VARSAYILAN_DIL, type Dil } from "@/lib/dil";

import { asilposDurumMetin } from "./durum-metin";
import { merkezKoduMu } from "./sube-etiketi";

/*
 * Yönetim konsolundan kasa güncellemesi (O1; sözleşme lafmaliyet-ekler/o1-kasa-sozlesmesi.md, kasa ucu (kasa deposu)
 * api/_panel-kasa.ts, kasa belgesi docs/07-UZAKTAN-ERISIM.md › "Panelin kasa ucu"). Saf yarı: ucun yolu, yanıtların
 * okunması (bilinmeyen alanlar yok sayılır, bozuk satır atlanır), kurulumun panel şubesiyle eşlenmesi ve ekran metinleri.
 * İstek ve imza sunucuda (src/server/asilpos/kasa-guncelleme.ts).
 */

/** Uzaktan'daki uç (tek uç, `islem` alanıyla) */
export const PANEL_KASA_YOLU = "/api/uzaktan/panel/kasa";
/** Uç yanıt vermezse en çok bu kadar beklenir (Merkez'in listesi kanalın sürüm dosyasını da okur) */
export const PANEL_KASA_ZAMAN_ASIMI_MS = 8_000;

export const KASA_ISLEMLERI = ["liste", "simdi-guncelle", "sabitle", "sabit-kaldir"] as const;
export type KasaIslemi = (typeof KASA_ISLEMLERI)[number];

/** Kurulum kimliği (Merkez'in `ID_RE`'si, kasa api/_merkez.ts) */
export const KURULUM_ID = /^[a-z0-9]{20,40}$/;

const nul = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional().catch(null);

const sabitSchema = z
  .object({ build: z.number().int(), surum: z.string().catch(""), at: z.number(), kim: z.string().catch(""), neden: z.string().catch(""), donus: z.boolean().catch(false), donuldu: z.boolean().catch(false) })
  .passthrough();

const kurulumSchema = z
  .object({
    id: z.string().regex(KURULUM_ID),
    ad: nul(z.string()),
    surum: nul(z.string()),
    build: nul(z.number().int()),
    lastSeen: nul(z.number()),
    online: z.boolean().catch(false),
    gunAcik: nul(z.boolean()),
    mod: nul(z.string()),
    kod: nul(z.string()),
    /** Şube kodunun küçük harflisi: panelin şube kimliğiyle eşleşir */
    sube: nul(z.string()),
    lisans: nul(z.object({ durum: z.string().catch(""), state: z.string().catch(""), message: z.string().catch("") }).passthrough()),
    hedef: nul(z.number().int()),
    istekBekliyor: z.boolean().catch(false),
    bekleyen: z.boolean().catch(false),
    kipEngeli: nul(z.string()),
    guncelleme: nul(z.object({ etiket: z.string().catch(""), mesaj: z.string().catch("") }).passthrough()),
    sabit: nul(sabitSchema),
  })
  .passthrough();

const surumSchema = z.object({ build: z.number().int(), surum: z.string(), tarih: nul(z.string()), not: nul(z.string()) }).passthrough();

export type KasaKurulumu = z.output<typeof kurulumSchema>;
export type KanalSurumu = z.output<typeof surumSchema>;

export interface KasaListesi {
  kurulumlar: KasaKurulumu[];
  enYeni: { build: number; version: string } | null;
  surumler: KanalSurumu[];
}

/** `liste` yanıtı: bozuk satır atlanır (bir kasanın kaydı bütün listeyi düşürmesin); gövde hiç okunamazsa null */
export function kasaListesiOku(v: unknown): KasaListesi | null {
  if (!v || typeof v !== "object" || (v as { ok?: unknown }).ok !== true) return null;
  const o = v as { kurulumlar?: unknown; enYeni?: unknown; surumler?: unknown };
  const satirlar = (x: unknown) => (Array.isArray(x) ? x : []);
  const kurulumlar = satirlar(o.kurulumlar).flatMap((k) => {
    const r = kurulumSchema.safeParse(k);
    return r.success ? [r.data] : [];
  });
  const surumler = satirlar(o.surumler)
    .flatMap((k) => {
      const r = surumSchema.safeParse(k);
      return r.success ? [r.data] : [];
    })
    .slice(0, 10);
  const e = z.object({ build: z.number().int(), version: z.string() }).safeParse(o.enYeni);
  return { kurulumlar, enYeni: e.success ? e.data : null, surumler };
}

/**
 * Kurulumun panel şubesi. Önce kod şubenin kimliğiyle birebir; değilse kasanın kendini tanıttığı kısa kodla ("MAGAZANAIROB":
 * tiresiz, en çok 12 karakter), yalnız tek şubeye uyuyorsa: iki şubenin kısa kodu aynıysa yanlış kasaya işlem gitmesin.
 * Kodu boş ya da panelde olmayan kurulum null ("eşleşmemiş kasa")
 */
export function kurulumSubesi(k: Pick<KasaKurulumu, "sube">, subeler: readonly { id: string }[]): string | null {
  const id = k.sube?.trim().toLowerCase() ?? "";
  if (!id) return null;
  if (subeler.some((b) => b.id === id)) return id;
  const adaylar = subeler.filter((b) => merkezKoduMu(id, b.id));
  return adaylar.length === 1 ? adaylar[0].id : null;
}

/** İşlem düğmeleri yalnız lisansı aktif kurulumda (kasa ucu da reddeder: 409 license_inactive) */
export const lisansAktif = (k: Pick<KasaKurulumu, "lisans">) => k.lisans?.durum === "aktif" && k.lisans?.state === "aktif";

export interface EslenmisKurulum {
  kurulum: KasaKurulumu;
  /** Panel şubesinin kimliği; eşleşmeyen kasada null */
  subeId: string | null;
  /** Aynı şubede daha yakın zamanda görülmüş başka kurulum var (yedek ya da yeniden kurulum): işlem yapılmaz */
  eski: boolean;
}

/**
 * Kurulumlar panel şubesine eşlenir. Şube başına tek güncel kurulum: en son görülen (eşitse kimliği küçük olan); öbürleri
 * "eski kurulum" (ekranda düğmesiz, eylemde reddedilir: yanlış kasaya güncelleme ya da sabitleme gitmesin)
 */
export function kurulumlariEsle(kurulumlar: readonly KasaKurulumu[], subeler: readonly { id: string }[]): EslenmisKurulum[] {
  const satirlar = kurulumlar.map((kurulum) => ({ kurulum, subeId: kurulumSubesi(kurulum, subeler), eski: false }));
  const guncel = new Map<string, KasaKurulumu>();
  for (const { kurulum: k, subeId } of satirlar) {
    if (!subeId) continue;
    const g = guncel.get(subeId);
    if (!g || (k.lastSeen ?? 0) > (g.lastSeen ?? 0) || ((k.lastSeen ?? 0) === (g.lastSeen ?? 0) && k.id < g.id)) guncel.set(subeId, k);
  }
  for (const s of satirlar) s.eski = s.subeId !== null && guncel.get(s.subeId) !== s.kurulum;
  return satirlar;
}

/**
 * Eylemin hedefi sunucuda yeniden denetlenir (istemcinin gönderdiği kurulum kimliğine güvenilmez): kurulum Merkez'in
 * listesinde olmalı, bir panel şubesiyle eşleşmeli ve o şubenin güncel kurulumu olmalı. Merkez başka işletmelerin
 * kasalarını da listeler; panel yalnız kendi şubesine eşleşen kasada işlem yapar
 */
export function islemHedefi(liste: KasaListesi, kurulumId: string, subeler: readonly { id: string }[]): { ok: true; satir: EslenmisKurulum } | { ok: false; error: string } {
  const satir = kurulumlariEsle(liste.kurulumlar, subeler).find((s) => s.kurulum.id === kurulumId);
  if (!satir) return { ok: false, error: "Bu kasa AsilPOS Merkez'in listesinde yok; listeyi yenileyin." };
  if (satir.subeId === null) return { ok: false, error: "Bu kasa panelde bir şubeyle eşleşmiyor; işlem AsilPOS Merkez'den." };
  if (satir.eski) return { ok: false, error: "Bu, şubenin eski kurulumu (aynı şubede daha yakın zamanda görülen kasa var); işlem yapılmaz." };
  return { ok: true, satir };
}

/** Sabitlenebilecek sürümler: kasadakinden eski sürüme sabitlemeyle inilmez (kasa reddeder; geri dönüş kasanın Sürüm kartında) */
export function sabitlenebilirSurumler(k: Pick<KasaKurulumu, "build">, surumler: readonly KanalSurumu[]): KanalSurumu[] {
  return typeof k.build === "number" ? surumler.filter((v) => v.build >= k.build!) : [...surumler];
}

/** Kasa kanalın son sürümünün gerisinde mi (sabitse sabitlenen sürüm hedeftir; geride sayılmaz) */
export function geride(k: Pick<KasaKurulumu, "build" | "sabit">, enYeni: KasaListesi["enYeni"]): boolean {
  if (k.sabit || !enYeni || k.build === null || k.build === undefined) return false;
  return k.build < enYeni.build;
}

/**
 * "Şimdi güncelle"nin sonucu (kasa ucu `sonuc`): kullanıcıya tek cümle, okuyanın dilinde. `baslik` işlem geçmişinindir, her
 * zaman Türkçe. Ucun kendi notu Türkçedir: İngilizcede yerine panelin cümlesi durur
 */
export function simdiGuncelleMetni(r: { sonuc?: unknown; not?: unknown; surum?: unknown }, dil: Dil = VARSAYILAN_DIL): { ok: boolean; metin: string; baslik: string } {
  const m = asilposDurumMetin(dil).guncelle;
  const not = dil === "tr" && typeof r.not === "string" && r.not.trim() ? r.not.trim() : null;
  const surum = typeof r.surum === "string" && r.surum.trim() ? r.surum.trim() : null;
  // İşlem geçmişinin başlığı: "istendi" yalnız kasa ucu isteği gerçekten kaydettiyse
  const gonderilmedi = "Kasaya güncelleme gönderilmedi (konsol)";
  switch (r.sonuc) {
    case "istendi":
      return { ok: true, baslik: "Kasaya güncelleme istendi (konsol)", metin: `${m.istendi(surum)}${not ? ` ${not}` : ""}` };
    case "guncel":
      return { ok: true, baslik: "Kasa zaten güncel (konsol)", metin: m.guncel };
    case "kip":
      return { ok: false, baslik: gonderilmedi, metin: not ?? m.kip };
    case "sabit":
      return { ok: false, baslik: gonderilmedi, metin: not ?? m.sabit };
    default:
      return { ok: false, baslik: gonderilmedi, metin: not ?? m.gonderilmedi };
  }
}

/** Kasa ucunun hata kodları → kullanıcıya cümle (ucun kendi metni yoksa) */
const HATA_METNI: Record<string, string> = {
  not_configured: "AsilPOS Uzaktan'da panelin anahtarı tanımlı değil; kasa güncellemesi buradan yapılamıyor.",
  panel_key_invalid: "AsilPOS Uzaktan'daki panel anahtarı geçersiz (bir kasa anahtarıyla aynı).",
  unauthorized: "AsilPOS Uzaktan panelin imzasını kabul etmedi (anahtarlar iki projede aynı mı?).",
  forbidden: "AsilPOS Uzaktan isteği reddetti.",
  replay: "Bu istek zaten işlendi; liste yenilendi, denetleyip gerekirse yeniden deneyin.",
  not_found: "Kasa ya da sürüm bulunamadı; liste yenilendi.",
  license_inactive: "Bu kasanın lisansı aktif değil; işlem yapılmaz (AsilPOS Merkez'de lisans).",
  pin_changed: "Sabitleme bu arada değişti; liste yenilendi, yeniden bakıp deneyin.",
  not_pinned: "Bu kasanın sürümü zaten sabit değil.",
};

export const UC_YOK_METNI = "AsilPOS Uzaktan bu ucu tanımıyor (güncel değil); kasa güncellemesi Uzaktan güncellenince buradan yapılır.";

/**
 * Hatadan sonra liste yenilensin mi: kasanın durumu ekrandakinden farklı olabilir (409: sabitleme değişti, istek zaten
 * işlendi, kasa çevrimdışı; 404: kasa ya da sürüm artık yok; zaman aşımı: işlem yapılmış olabilir)
 */
export const yenilemeli = (status: number, zamanAsimi = false) => zamanAsimi || status === 409 || status === 404;

/** Ucun hata yanıtından cümle */
export function kasaUcuHatasi(status: number, body: unknown): string {
  const o = (body && typeof body === "object" ? body : {}) as { error?: unknown; code?: unknown };
  const kod = typeof o.code === "string" ? o.code : "";
  if (HATA_METNI[kod]) return HATA_METNI[kod];
  // Ucun kendi 404'ü hep `code` taşır (not_found); kodsuz 404 ucun hiç olmadığı eski Uzaktan'dır
  if (status === 404) return UC_YOK_METNI;
  if (typeof o.error === "string" && o.error.trim()) return o.error.trim().slice(0, 240);
  return `AsilPOS Uzaktan yanıt vermedi (${status || "bağlantı yok"}).`;
}
