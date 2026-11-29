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
    desc: "Trendyol Go Yemek satıcı panelinden",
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

// ---------------------------------------------------------------- Kendiliğinden etkinleşme ve kasanın raporu
//
// Sözleşme (docs/ASILPOS.md › Paket servis bağlantıları › Kasanın raporu; kasanın PR'ı aynı adlarla yazılır): kasa
// bağlantı sorusuna iki sorgu alanı ekler. `psurum` uyguladığı `platform.surum`, `pdurum` platform başına
// `<platform>:<mod>:<sonuc>` öğeleri (virgülle). Yalnız aşağıdaki sabit kodlar geçer: değer, anahtar ya da serbest hata
// metni girmez. Bozuk ya da bilinmeyen öğe yok sayılır.

/** Platformun kasadaki modu */
export const PAKET_SERVIS_MODLARI = ["kapali", "deneme", "canli"] as const;
export type PaketServisModu = (typeof PAKET_SERVIS_MODLARI)[number];

/**
 * Kasanın bağlantı sınamasının sonucu: `ok` platform kabul etti, `bekliyor` henüz sınanmadı, `yetki` platform bilgileri
 * reddetti (401/403), `ag` platforma ulaşılamadı (kasa sonraki soruda yeniden dener), `eksik` zorunlu alan eksik, `hata`
 * başka hata, `elle` sınama geçmişti ama platform kasada elle kapatıldı (kendiliğinden yeniden açılmaz)
 */
export const PAKET_SERVIS_SONUCLARI = ["ok", "bekliyor", "yetki", "ag", "eksik", "hata", "elle"] as const;
export type PaketServisSonucu = (typeof PAKET_SERVIS_SONUCLARI)[number];

export interface KasadakiDurum {
  mod: PaketServisModu;
  sonuc: PaketServisSonucu;
}

/** Çözülmüş `pdurum`: platform → mod ve sonuç (kasanın listelemediği platform yok) */
export type PaketServisDurumlari = Partial<Record<PaketServisPlatformId, KasadakiDurum>>;

/** `psurum`: kasanın uyguladığı `platform.surum` */
export const PSURUM_DESENI = /^[0-9a-f]{16}$/;
/** `pdurum`un en uzun boyu; uzunu tümüyle yok sayılır */
export const PDURUM_MAX = 200;
/** `pdurum`un bir öğesi */
export const PDURUM_OGESI = new RegExp(`^(${PAKET_SERVIS_PLATFORM_IDS.join("|")}):(${PAKET_SERVIS_MODLARI.join("|")}):(${PAKET_SERVIS_SONUCLARI.join("|")})$`);

/** Sorgudaki `psurum`: desene uyuyorsa kendisi, yoksa (alan yok, bozuk) null */
export function psurumCoz(raw: string | null | undefined): string | null {
  return typeof raw === "string" && PSURUM_DESENI.test(raw) ? raw : null;
}

/**
 * Sorgudaki `pdurum`: desene uyan öğeler. Bozuk ya da bilinmeyen öğe yok sayılır; aynı platform iki kez geçerse ilki
 * alınır; 200 karakterden uzun alan tümüyle yok sayılır. Hiçbir zaman hata fırlatmaz
 */
export function pdurumCoz(raw: string | null | undefined): PaketServisDurumlari {
  const out: PaketServisDurumlari = {};
  if (typeof raw !== "string" || !raw || raw.length > PDURUM_MAX) return out;
  for (const item of raw.split(",")) {
    const m = PDURUM_OGESI.exec(item);
    if (!m) continue;
    const id = m[1] as PaketServisPlatformId;
    if (!out[id]) out[id] = { mod: m[2] as PaketServisModu, sonuc: m[3] as PaketServisSonucu };
  }
  return out;
}

/** Çözülmüş durumun sözleşmedeki yazımı (platform sırasıyla); günlük satırına bu yazılır, yalnız sabit kodlar */
export function pdurumYaz(d: PaketServisDurumlari): string {
  return PAKET_SERVIS_PLATFORM_IDS.flatMap((id) => (d[id] ? [`${id}:${d[id].mod}:${d[id].sonuc}`] : [])).join(",");
}

/** Saklanan raporun (jsonb) okunuşu: tanınmayan platform, mod ya da sonuç atılır */
export function durumlariOku(v: unknown): PaketServisDurumlari {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return pdurumCoz(
    Object.entries(v as Record<string, unknown>)
      .map(([id, d]) => (d && typeof d === "object" ? `${id}:${String((d as Record<string, unknown>).mod)}:${String((d as Record<string, unknown>).sonuc)}` : ""))
      .join(","),
  );
}

/** Ekrandaki anahtarın adı (Şube ayarları › Paket servis bağlantıları) */
export const OTOMATIK_AC_BASLIGI = "Anahtar gelince platformu kendiliğinden aç";

/** Kasa henüz raporlamadıysa (ya da raporu önceki değerlerle ise) görünen satır */
export const KASA_ALMADI_METNI = "Kasa henüz almadı: en geç 10 dakikada alır, sonucu bir sonraki sorusunda bildirir; kasa programı güncel değilse güncellemeden sonra";

const MOD_METNI: Record<PaketServisModu, string> = { kapali: "platform kapalı", deneme: "platform deneme modunda", canli: "platform açık" };
const SONUC_METNI: Record<Exclude<PaketServisSonucu, "ok">, string> = {
  bekliyor: "bağlantı henüz sınanmadı",
  yetki: "platform bilgileri kabul etmedi; değerleri kontrol edin",
  ag: "platforma ulaşılamadı; kasa 10 dakikada bir yeniden dener",
  eksik: "zorunlu alan eksik; bütün alanları doldurun",
  hata: "bağlantı sınanırken hata oldu; değerleri kontrol edin",
  elle: "platform kasada elle kapatıldı; kendiliğinden yeniden açılmaz (kasada açın)",
};

export type KasaRaporuTonu = "green" | "amber" | "red" | "gray";

export interface KasaRaporuSatiri {
  metin: string;
  ton: KasaRaporuTonu;
}

const saatTR = (d: Date) => d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const gunTR = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** Raporun zamanı: bugünse yalnız saat ("15:42"), değilse günüyle ("28.11.2026 23:10"); İstanbul saati */
export function raporZamani(at: Date, now: Date): string {
  if (gunTR(at) === gunTR(now)) return saatTR(at);
  const [y, m, d] = gunTR(at).split("-");
  return `${d}.${m}.${y} ${saatTR(at)}`;
}

/**
 * Platformun kartındaki "kasa ne dedi" satırı, sade Türkçe. `kayitli`: panelde bu platformun kasaya giden değeri var mı
 * (yoksa satır yok). `rapor`: kasanın son raporu; `guncel` rapor edilen `psurum` panelin güncel `surum`'una eşit mi.
 * Rapor yoksa ya da önceki değerlerle ise kasa henüz almamıştır. `otomatik`: şubenin "kendiliğinden aç" işareti (bağlantı
 * kurulduğu hâlde platform kapalıysa nedeni söylenir)
 */
export function kasaRaporuSatiri(o: {
  kayitli: boolean;
  rapor: { at: Date; guncel: boolean; durum: KasadakiDurum | null } | null;
  otomatik: boolean;
  now: Date;
}): KasaRaporuSatiri | null {
  if (!o.kayitli) return null;
  if (!o.rapor || !o.rapor.guncel) return { metin: KASA_ALMADI_METNI, ton: "gray" };
  const zaman = `(${raporZamani(o.rapor.at, o.now)})`;
  const d = o.rapor.durum;
  if (!d) return { metin: `Kasa aldı · bu platformun durumunu henüz bildirmedi ${zaman}`, ton: "gray" };
  if (d.sonuc === "ok") {
    if (d.mod === "canli") return { metin: `Kasa aldı · bağlantı kuruldu, platform açık ${zaman}`, ton: "green" };
    const neden = d.mod === "deneme" ? "deneme modundaki platform kendiliğinden açılmaz" : o.otomatik ? "kasada Yönetim › Paket platformları'ndan açılır" : "kendiliğinden açma kapalı; kasada Yönetim › Paket platformları'ndan açılır";
    return { metin: `Kasa aldı · bağlantı kuruldu, ${MOD_METNI[d.mod]}: ${neden} ${zaman}`, ton: "amber" };
  }
  // Sınama geçmedi: mod değişmez. Kapalı platformda modu yazmaya gerek yok; açık ya da denemedeyse söylenir
  const mod = d.sonuc !== "elle" && d.mod !== "kapali" ? `; ${MOD_METNI[d.mod]}` : "";
  const ton: KasaRaporuTonu = d.sonuc === "bekliyor" ? "gray" : d.sonuc === "ag" || d.sonuc === "elle" ? "amber" : "red";
  return { metin: `Kasa aldı · ${SONUC_METNI[d.sonuc]}${mod} ${zaman}`, ton };
}
