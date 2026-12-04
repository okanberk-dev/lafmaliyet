import { z } from "zod";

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

/** Kurulumun panel şubesi (`sube`, küçük harfli şube kodu); kodu boş ya da panelde olmayan kurulum null ("eşleşmemiş kasa") */
export function kurulumSubesi(k: Pick<KasaKurulumu, "sube">, subeler: readonly { id: string }[]): string | null {
  const id = k.sube?.trim().toLowerCase() ?? "";
  return id && subeler.some((b) => b.id === id) ? id : null;
}

/** İşlem düğmeleri yalnız lisansı aktif kurulumda (kasa ucu da reddeder: 409 license_inactive) */
export const lisansAktif = (k: Pick<KasaKurulumu, "lisans">) => k.lisans?.durum === "aktif" && k.lisans?.state === "aktif";

/** Kasa kanalın son sürümünün gerisinde mi (sabitse sabitlenen sürüm hedeftir; geride sayılmaz) */
export function geride(k: Pick<KasaKurulumu, "build" | "sabit">, enYeni: KasaListesi["enYeni"]): boolean {
  if (k.sabit || !enYeni || k.build === null || k.build === undefined) return false;
  return k.build < enYeni.build;
}

/** "Şimdi güncelle"nin sonucu (kasa ucu `sonuc`): kullanıcıya tek cümle */
export function simdiGuncelleMetni(r: { sonuc?: unknown; not?: unknown; surum?: unknown }): { ok: boolean; metin: string } {
  const not = typeof r.not === "string" && r.not.trim() ? r.not.trim() : null;
  const surum = typeof r.surum === "string" && r.surum.trim() ? r.surum.trim() : null;
  switch (r.sonuc) {
    case "istendi":
      return { ok: true, metin: `Güncelleme istendi${surum ? ` (${surum})` : ""}: kasa gün kapalıyken kurar, gün açıksa gün kapanınca.${not ? ` ${not}` : ""}` };
    case "guncel":
      return { ok: true, metin: "Kasa zaten en güncel sürümde." };
    case "kip":
      return { ok: false, metin: not ?? "Kanalın son sürümü bu kasanın menü kipini bilmiyor; gönderilmedi." };
    case "sabit":
      return { ok: false, metin: not ?? "Kasanın sürümü sabit; güncellemek için önce sabitlemeyi kaldırın." };
    default:
      return { ok: false, metin: not ?? "Kasa ucu güncellemeyi göndermedi." };
  }
}

/** Kasa ucunun hata kodları → kullanıcıya cümle (ucun kendi metni yoksa) */
const HATA_METNI: Record<string, string> = {
  not_configured: "AsilPOS Uzaktan'da panelin anahtarı tanımlı değil; kasa güncellemesi buradan yapılamıyor.",
  panel_key_invalid: "AsilPOS Uzaktan'daki panel anahtarı geçersiz (bir kasa anahtarıyla aynı).",
  unauthorized: "AsilPOS Uzaktan panelin imzasını kabul etmedi (anahtarlar iki projede aynı mı?).",
  forbidden: "AsilPOS Uzaktan isteği reddetti.",
  replay: "Bu istek zaten işlendi; listeyi yenileyip yeniden deneyin.",
  not_found: "Kasa ya da sürüm bulunamadı; listeyi yenileyin.",
  license_inactive: "Bu kasanın lisansı aktif değil; işlem yapılmaz (AsilPOS Merkez'de lisans).",
  pin_changed: "Sabitleme bu arada değişti; listeyi yenileyip yeniden deneyin.",
  not_pinned: "Bu kasanın sürümü zaten sabit değil.",
};

/** Ucun hata yanıtından cümle */
export function kasaUcuHatasi(status: number, body: unknown): string {
  const o = (body && typeof body === "object" ? body : {}) as { error?: unknown; code?: unknown };
  const kod = typeof o.code === "string" ? o.code : "";
  if (HATA_METNI[kod]) return HATA_METNI[kod];
  if (typeof o.error === "string" && o.error.trim()) return o.error.trim().slice(0, 240);
  return `AsilPOS Uzaktan yanıt vermedi (${status || "bağlantı yok"}).`;
}
