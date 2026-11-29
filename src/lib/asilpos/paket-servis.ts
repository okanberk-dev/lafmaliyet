// Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları): şubenin Trendyol ve
// Yemeksepeti bilgileri panelden girilir, kasa onları 10 dakikalık bağlantı sorusunun yanıtında alır
// (GET /api/panel/pos/baglanti › `platform`). Saf; tarayıcıda da (Şube ayarları kartı) kullanılır.

/**
 * Platformlar ve alanları: kasanın `shared/baglanti.ts` › `CLOUD_KEY_GROUPS` (gruplar, anahtar adları) ve `CONN_GROUPS`
 * (alan etiketleri, türleri, isteğe bağlı olanlar) ile AYNI. Kasa yalnız bu adları tanır (`cleanCloudKeys`); bir alan
 * orada değişirse burada da değişir. `platformLabel`: platformun kendi ekranındaki etiket (sahip oradan kopyalayıp
 * yapıştırır; 29 Kasım 2026, Trendyol Go Yemek satıcı paneli › Entegrasyon Süreci)
 */
export const PAKET_SERVIS_PLATFORMLARI = [
  {
    id: "trendyol",
    label: "Trendyol",
    desc: "Trendyol Go satıcı panelinden; Uber Eats Türkiye siparişleri de buradan gelir",
    note: "Trendyol ekranındaki Entegrasyon Referans Kodu ve Token gerekmez: kasa Satıcı ID, API Key ve API Secret'ı (isterseniz işlemi yapan e-postayı da) kullanır.",
    fields: [
      { key: "TRENDYOL_SUPPLIER_ID", label: "Satıcı no", platformLabel: "Satıcı ID (Cari ID)", kind: "text" },
      { key: "TRENDYOL_API_KEY", label: "API anahtarı", platformLabel: "API Key", kind: "secret" },
      { key: "TRENDYOL_API_SECRET", label: "Gizli anahtar", platformLabel: "API Secret", kind: "secret" },
      { key: "TRENDYOL_EXECUTOR_EMAIL", label: "İşlemi yapan e-posta", kind: "text", optional: true, hint: "Satıcı panelindeki kullanıcı; boş kalabilir" },
    ],
  },
  {
    id: "yemeksepeti",
    label: "Yemeksepeti",
    desc: "Delivery Hero'nun verdiği bilgiler",
    note: null,
    fields: [
      { key: "YEMEKSEPETI_MW_URL", label: "Middleware adresi", kind: "url" },
      { key: "YEMEKSEPETI_USERNAME", label: "Kullanıcı adı", kind: "text" },
      { key: "YEMEKSEPETI_PASSWORD", label: "Parola", kind: "secret" },
      { key: "YEMEKSEPETI_REMOTE_ID", label: "Restoranın POS kimliği", kind: "text" },
    ],
  },
] as const satisfies readonly PaketServisPlatform[];

export interface PaketServisAlan {
  /** Kasadaki ayar adı (shared/baglanti.ts CLOUD_KEYS) */
  key: string;
  /** Kasadaki etiket (Yönetim › Bağlantı bilgileri) */
  label: string;
  /** Platformun kendi ekranındaki etiket; yoksa yok */
  platformLabel?: string;
  kind: "url" | "text" | "secret";
  optional?: boolean;
  hint?: string;
}

export interface PaketServisPlatform {
  id: string;
  label: string;
  desc: string;
  /** Platform ekranında olup kasanın kullanmadığı alanların notu */
  note: string | null;
  fields: readonly PaketServisAlan[];
}

export type PaketServisPlatformId = (typeof PAKET_SERVIS_PLATFORMLARI)[number]["id"];
export const PAKET_SERVIS_PLATFORM_IDS = PAKET_SERVIS_PLATFORMLARI.map((p) => p.id) as [PaketServisPlatformId, ...PaketServisPlatformId[]];

/** Bütün alan adları (kasanın CLOUD_KEYS'i) */
export const PAKET_SERVIS_ANAHTARLARI: readonly string[] = PAKET_SERVIS_PLATFORMLARI.flatMap((p) => p.fields.map((f) => f.key));

export function paketServisPlatformu(id: string): PaketServisPlatform | null {
  return PAKET_SERVIS_PLATFORMLARI.find((p) => p.id === id) ?? null;
}

/** Alanın ekrandaki etiketi: kasanınki, varsa parantez içinde platformunki ("API anahtarı (API Key)") */
export const alanEtiketi = (f: PaketServisAlan) => (f.platformLabel ? `${f.label} (${f.platformLabel})` : f.label);

/** Değerin en uzun boyu (kasanın checkConnValue sınırı) */
export const PAKET_SERVIS_DEGER_MAX = 500;

/**
 * Yazılan değerin denetimi, kasanın `checkConnValue`'su ile aynı kural (kasa kurala uymayan değeri sessizce atar, burada
 * girerken söylenir): tek satır, en çok 500 karakter, boşluk ve tırnak yok; adres http(s) ve sonundaki "/" atılır. Boş
 * değer "değiştirme" demektir (null). Hata iletisi değeri taşımaz.
 */
export function paketServisDegeri(field: PaketServisAlan, raw: string): { value: string | null } | { error: string } {
  const value = raw.trim();
  if (!value) return { value: null };
  if (/[\r\n]/.test(value) || value.length > PAKET_SERVIS_DEGER_MAX) return { error: `${field.label}: tek satır, en çok ${PAKET_SERVIS_DEGER_MAX} karakter` };
  if (/\s/.test(value) || /^["']|["']$/.test(value)) return { error: `${field.label}: boşluk ve tırnak olmadan yazın` };
  if (field.kind === "url") {
    let u: URL;
    try {
      u = new URL(value);
    } catch {
      return { error: `${field.label}: adres https:// ile başlamalı` };
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") return { error: `${field.label}: adres https:// ile başlamalı` };
    return { value: value.replace(/\/+$/, "") };
  }
  return { value };
}
