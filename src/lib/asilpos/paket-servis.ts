// Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları): şubenin Trendyol, Yemeksepeti
// ve Getir bilgileri panelden girilir, kasa onları 10 dakikalık bağlantı sorusunun yanıtında alır
// (GET /api/panel/pos/baglanti › `platform`). Saf; tarayıcıda da (Şube ayarları kartı) kullanılır.

import { KANAL_ALANI } from "./eski-adlar";
import { yonetimYolu } from "./kasa-yollari";

/** POS kimliğinin (remoteId) yazımı: kasanın ve AsilPOS Uzaktan'ın kuralıyla aynı (kasa deposu shared/yemeksepeti-mw.ts) */
export const YS_REMOTE_ID = /^[A-Za-z0-9._-]{3,64}$/;
/** Yemeksepeti restoran kodu (ör. a83x) */
export const YS_RESTORAN_KODU = /^[A-Za-z0-9-]{2,32}$/;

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
    desc: "Restoranın POS kimliği ve Yemeksepeti restoran kodu",
    note: "Kullanıcı adı, parola ve Secret restorana değil entegratöre (NextGen Yazılım) verilir: merkezde (AsilPOS Uzaktan) durur, burada girilmez. Şube için yalnız POS kimliği gerekir; aşağıdan üretin ve Delivery Hero'ya bildirin.",
    fields: [
      { key: "YEMEKSEPETI_REMOTE_ID", label: "POS kimliği", platformLabel: "remoteId", kind: "text", gorunur: true, desen: YS_REMOTE_ID, desenIletisi: "harf, rakam, tire, alt çizgi ve nokta; 3–64 karakter" },
      { key: "YEMEKSEPETI_RESTORAN_KODU", label: "Yemeksepeti restoran kodu", kind: "text", optional: true, hint: "Ör. a83x; Yemeksepeti'ndeki restoran kodu", gorunur: true, desen: YS_RESTORAN_KODU, desenIletisi: "harf ve rakam; 2–32 karakter" },
    ],
  },
  {
    // PS2-Getir (4 Aralık 2026; kasa 0.29 ve sonrası, kasa deposu shared/platform-panel.ts): iki anahtar panelden. API adresi
    // (GETIR_API_URL) bilerek yok: kasa sırları yalnız kendi `.env`'indeki ya da Getir'in canlı adresine gönderir. Restoran
    // kimliği ve webhook anahtarı AsilPOS Uzaktan'ın ortamında (sistemi kuranın işi)
    id: "getir",
    label: "Getir Yemek",
    desc: "Getir Yemek restoran entegrasyon bilgilerinden",
    note: "Restoranın Getir kimliği AsilPOS Uzaktan'da durur (sistemi kuranın işi); burada yalnız iki anahtar girilir. Buraya girilen anahtar kasadaki değerin yerine geçer. Kasa anahtarları alınca Getir'e giriş yaparak sınar; sipariş okumaz.",
    fields: [
      { key: "GETIR_APP_SECRET_KEY", label: "Uygulama anahtarı", platformLabel: "App Secret Key", kind: "secret" },
      { key: "GETIR_RESTAURANT_SECRET_KEY", label: "Restoran anahtarı", platformLabel: "Restaurant Secret Key", kind: "secret" },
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
  /** Sır değil, panelde değeriyle görünür (Yemeksepeti POS kimliği ve restoran kodu) */
  gorunur?: boolean;
  /** Değerin deseni ve uymazsa iletisi (değeri taşımaz) */
  desen?: RegExp;
  desenIletisi?: string;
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
  if (field.desen && !field.desen.test(value)) return { error: `${field.label}: ${field.desenIletisi ?? "biçim geçersiz"}` };
  return { value };
}

// ---------------------------------------------------------------- Yemeksepeti: tek plugin adresi, POS kimliği, talep

/**
 * Delivery Hero'ya verilecek plugin adresi: bütün restoranlar için tek (AsilPOS Uzaktan; kasa deposu api/uzaktan.ts
 * `yemeksepeti/*`). Delivery Hero sonuna `/order/{remoteId}` gibi yolları ekler
 */
export const YEMEKSEPETI_PLUGIN_ADRESI = `https://${KANAL_ALANI}/api/yemeksepeti`;
/** Delivery Hero Türkiye POS desteği: yeni restoranın talep e-postası buraya */
export const DH_DESTEK_EPOSTA = "pos-tr-support@deliveryhero.com";
/** Entegratör (Delivery Hero'nun kullanıcı adı, parola ve Secret'ı verdiği firma) */
export const YS_ENTEGRATOR = "NextGen Yazılım";

/** Karışmayan harf ve rakamlar (0/O, 1/I yok) */
const KIMLIK_HARFLERI = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TR_ASCII: Record<string, string> = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };

/**
 * Yeni POS kimliği: `ASILPOS-<ŞUBE>-<6 karakter>` (ör. ASILPOS-TUZLA-K7M3QX). Şube adı büyük harf ve Türkçe karaktersiz
 * (en çok 16); son kısım rastgele (32⁶ ≈ 1 milyar): başka işletmenin şubesiyle çakışmaz, çakışırsa AsilPOS Uzaktan kaydı
 * reddeder (409) ve yenisi üretilir. `rastgele` testte sabitlenir
 */
export function yemeksepetiKimligiUret(subeId: string, rastgele: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const sube =
    subeId
      .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_ASCII[c] ?? c)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 16) || "SUBE";
  // 32 harf: her bayttan tam 5 bit (maske; sapma yok)
  const ek = [...rastgele(6)].map((b) => KIMLIK_HARFLERI[b & 31]).join("");
  return `ASILPOS-${sube}-${ek}`;
}

/**
 * Delivery Hero'ya gönderilecek talep (yeni restoranın POS entegrasyonu): konu ve metin. Adres panelde kayıtlı değil:
 * ekrandan yazılır, boşsa yer tutucu kalır
 */
export function yemeksepetiTalebi(o: { restoran: string; kod: string | null; adres: string; remoteId: string }): { alici: string; konu: string; metin: string } {
  const kod = o.kod?.trim() || "[Yemeksepeti restoran kodu]";
  const adres = o.adres.trim() || "[restoranın açık adresi]";
  const restoran = o.restoran.trim() || "[restoranın Yemeksepeti'ndeki adı]";
  const konu = `POS entegrasyonu talebi: ${restoran} (${kod})`;
  const metin = [
    "Merhaba,",
    "",
    `Aşağıdaki restoranın siparişlerinin ${YS_ENTEGRATOR} entegrasyonu üzerinden POS'a iletilmesini rica ederiz (Indirect Flow: siparişler restorandaki Yemeksepeti tabletinde kabul edilir).`,
    "",
    `Restoran adı: ${restoran}`,
    `Yemeksepeti restoran kodu: ${kod}`,
    `Adres: ${adres}`,
    `POS kimliği (remoteId): ${o.remoteId}`,
    `Entegratör: ${YS_ENTEGRATOR}`,
    `Plugin adresi: ${YEMEKSEPETI_PLUGIN_ADRESI}`,
    "",
    "Teşekkürler.",
  ].join("\n");
  return { alici: DH_DESTEK_EPOSTA, konu, metin };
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
 * başka hata, `merkez` (Yemeksepeti) entegratörün bilgileri AsilPOS Uzaktan'da tanımlı değil (kasa her soruda yeniden
 * dener), `kayit` (Yemeksepeti) POS kimliği başka şubeye kayıtlı, `elle` sınama geçmişti ama platform kasada elle
 * kapatıldı (kendiliğinden yeniden açılmaz)
 */
export const PAKET_SERVIS_SONUCLARI = ["ok", "bekliyor", "yetki", "ag", "eksik", "hata", "merkez", "kayit", "elle"] as const;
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
  merkez: "Yemeksepeti entegratör bilgileri AsilPOS Uzaktan'da henüz tanımlı değil (sistemi kuranın işi); tanımlanınca kasa kendiliğinden sınar",
  kayit: "bu POS kimliği başka bir şubeye kayıtlı; yeni kimlik üretin",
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
 * kurulduğu hâlde platform kapalıysa nedeni söylenir). `platform`: Yemeksepeti'nde bilgileri reddeden entegratörün merkezdeki
 * bilgileridir, eksik olan POS kimliğidir (cümle ona göre)
 */
export function kasaRaporuSatiri(o: {
  platform?: PaketServisPlatformId;
  kayitli: boolean;
  rapor: { at: Date; guncel: boolean; durum: KasadakiDurum | null } | null;
  otomatik: boolean;
  now: Date;
}): KasaRaporuSatiri | null {
  if (!o.kayitli) return null;
  if (!o.rapor || !o.rapor.guncel) return { metin: KASA_ALMADI_METNI, ton: "gray" };
  const zaman = `(${raporZamani(o.rapor.at, o.now)})`;
  const d = o.rapor.durum;
  // Getir'i panelden almayan eski kasa (0.29'dan önce) değerleri süzgeçte atar ve Getir'i .env'den okumayı sürdürür
  if (!d && o.platform === "getir") return { metin: `Kasa aldı · Getir durumunu bildirmedi: kasa programı Getir'i panelden almıyor olabilir, güncellenince sınar ${zaman}`, ton: "amber" };
  if (!d) return { metin: `Kasa aldı · bu platformun durumunu henüz bildirmedi ${zaman}`, ton: "gray" };
  if (d.sonuc === "ok") {
    if (d.mod === "canli") return { metin: `Kasa aldı · bağlantı kuruldu, platform açık ${zaman}`, ton: "green" };
    const neden = d.mod === "deneme" ? "deneme modundaki platform kendiliğinden açılmaz" : o.otomatik ? `kasada ${yonetimYolu("paketPlatformlari")}'ndan açılır` : `kendiliğinden açma kapalı; kasada ${yonetimYolu("paketPlatformlari")}'ndan açılır`;
    return { metin: `Kasa aldı · bağlantı kuruldu, ${MOD_METNI[d.mod]}: ${neden} ${zaman}`, ton: "amber" };
  }
  // Sınama geçmedi: mod değişmez. Kapalı platformda modu yazmaya gerek yok; açık ya da denemedeyse söylenir
  const mod = d.sonuc !== "elle" && d.mod !== "kapali" ? `; ${MOD_METNI[d.mod]}` : "";
  const ton: KasaRaporuTonu = d.sonuc === "bekliyor" ? "gray" : d.sonuc === "ag" || d.sonuc === "elle" || d.sonuc === "merkez" ? "amber" : "red";
  const metin = o.platform === "yemeksepeti" && (d.sonuc === "yetki" || d.sonuc === "eksik") ? YS_SONUC_METNI[d.sonuc] : SONUC_METNI[d.sonuc];
  return { metin: `Kasa aldı · ${metin}${mod} ${zaman}`, ton };
}

/** Yemeksepeti'nde iki sonucun anlamı farklı: kullanıcı adı ve parola şubenin değil, entegratörün (merkezde) */
const YS_SONUC_METNI = {
  yetki: "Delivery Hero entegratör bilgilerini kabul etmedi; AsilPOS Uzaktan'daki Yemeksepeti bilgileri kontrol edilmeli (sistemi kuranın işi)",
  eksik: "POS kimliği eksik ya da AsilPOS Uzaktan kurulu değil",
} as const;
