/**
 * Yönetim konsolu (docs/planlar/yonetim-konsolu.md; docs/ROLLER.md › Asıl yönetici): panelle aynı uygulama ve aynı
 * veritabanı, ayrı alan adı (yonetim.laffogato.net), ayrı oturum, yalnız asıl yönetici. Bu dosya saf: konsolun adresi,
 * bir isteğin konsol adresine gelip gelmediği, konsol adresinde hangi yolların açık olduğu ve konsolun bağlantıları.
 * Proxy (src/proxy.ts) ve next.config.ts buradan okur. Testler: tests/yonetim-host.test.ts.
 *
 * Panel adresinde (ladmin.laffogato.net) hiçbir şey değişmez: proxy'nin oradaki kapsamı aynen kalır, konsolun kuralları
 * yalnız konsol alan adına bağlı eşleşmelerle (`has: host`) çalışır. Kasanın çağırdığı uçlar konsol adresinde açılmaz:
 * kasa yanlışlıkla konsol adresine ayarlanırsa 404 ve `yanlis_adres` alır.
 */

import { posEnv } from "./asilpos/env";
import { KANAL_ALANI } from "./asilpos/eski-adlar";

type Env = Record<string, string | undefined>;

/**
 * Konsolun alan adları: canlı ad ve yerel deneme adı (`yonetim.localhost:3000`). Proxy'nin eşleştiricisi sabit olmak
 * zorunda (ortam değişkeni okuyamaz), aynı iki ad orada da yazılı (tests/yonetim-host.test.ts ikisini karşılaştırır).
 * `YONETIM_URL` yalnız bu adlardan birini gösterebilir: başka bir adda konsolun kuralları çalışmaz, tam panel açılırdı.
 */
export const YONETIM_HOSTLARI = ["yonetim.laffogato.net", "yonetim.localhost"] as const;

/** Konsolun varsayılan adresi (ortamda `YONETIM_URL` yoksa ya da geçersizse) */
export const YONETIM_VARSAYILAN = "https://yonetim.laffogato.net";

/** Konsolun kök yolu ve girişi (iki adreste de aynı) */
export const YONETIM_YOLU = "/yonetim";
export const YONETIM_GIRIS = "/yonetim/giris";
/** Geçersiz konsol çerezini silip girişe gönderen yol (route handler; çerez yalnız adresteki özet tutarsa silinir) */
export const YONETIM_OTURUM_BITTI = "/yonetim/oturum-bitti";
/**
 * Konsolun "Parolamı unuttum" sayfası (oturumsuz; src/app/yonetim/parola): asıl yönetici parolasını parola kurtarma
 * koduyla yeniler; e-posta gönderimi açıksa panelin sıfırlama bağlantısına da yol verir
 */
export const YONETIM_PAROLA = "/yonetim/parola";
/** Parola kurtarma koduyla yenilendikten sonra konsol girişinin bildirimi (`?parola=yenilendi`) */
export const PAROLA_YENILENDI = "yenilendi";

/** Panelin adresi (`APP_URL`): parola sıfırlama, "ladmin'e git" ve kurulum bağlantıları hep buradan */
export const PANEL_VARSAYILAN = "https://ladmin.laffogato.net";

/** Konsol girişi: iki adımlı zorunluyken (ADMIN_2FA_REQUIRED) kurmamış asıl yönetici; kurulum panelde (panel oturumu ister) */
export const YONETIM_KURULUM_GEREKLI = "İki adımlı doğrulama zorunlu. Önce Asil yönetim paneline girip kurun, sonra buradan girin.";

/** Kasa yanlışlıkla konsol adresine ayarlanırsa `/api/*` yanıtının gövdesi (404) */
export const YANLIS_ADRES = { error: "yanlis_adres" } as const;

/** Host başlığından ad: küçük harf, kapı numarası ve sondaki nokta atılır */
export function hostAdi(host: string | null | undefined): string {
  return (host ?? "").trim().toLowerCase().split(":", 1)[0].replace(/\.$/, "");
}

/** İstek konsolun adresine mi geldi (Host başlığı; adlar YONETIM_HOSTLARI) */
export function isYonetimHost(host: string | null | undefined): boolean {
  return (YONETIM_HOSTLARI as readonly string[]).includes(hostAdi(host));
}

/** Adres kökeni (sonunda / yok): https, yerel adlarda http de; konsolda ayrıca ad YONETIM_HOSTLARI'ndan. Geçersizse null */
function koken(value: string | undefined, konsol: boolean): string | null {
  const v = value?.trim();
  if (!v) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  const yerel = url.hostname === "localhost" || url.hostname.endsWith(".localhost");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && yerel)) return null;
  if (url.username || url.password) return null;
  if (konsol && !isYonetimHost(url.host)) return null;
  return url.origin;
}

/**
 * Ortamda açıkça tanımlı ve geçerli konsol adresi, yoksa null. Panel adresindeki `/yonetim` yalnız bu varken konsola
 * yönlenir (next.config.ts): alan adı Vercel'e eklenmeden önce konsol panel adresinde denenebilsin
 */
export function yonetimUrlAcik(env: Env = process.env): string | null {
  return koken(env.YONETIM_URL, true);
}

/**
 * Panel adresindeki `/yonetim/*` için next.config.ts yönlendirmesi: yalnız `YONETIM_URL` ortamda açıkça tanımlı ve
 * geçerliyse, yalnız panelin alan adında (`has: host`, tam ad), geçici. Değişken yoksa boş: panel adresinde konsol kendi
 * girişiyle doğrudan açılır (alan adı Vercel'e eklenmeden önce denenebilsin)
 */
export function panelYonetimYonlendirmesi(panelHost: string, env: Env = process.env) {
  const hedef = yonetimUrlAcik(env);
  if (!hedef) return [];
  const value = panelHost.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [{ source: `${YONETIM_YOLU}/:path*`, has: [{ type: "host" as const, value }], destination: `${hedef}${YONETIM_YOLU}/:path*`, permanent: false }];
}

/** Konsolun adresi: `YONETIM_URL` (geçerliyse), yoksa YONETIM_VARSAYILAN; sonunda / yok */
export function yonetimUrl(env: Env = process.env): string {
  return yonetimUrlAcik(env) ?? YONETIM_VARSAYILAN;
}

/** Panelin adresi: `APP_URL` (sunucunun `appUrl()`'iyle aynı kural), yoksa PANEL_VARSAYILAN; sonunda / yok */
export function panelUrl(env: Env = process.env): string {
  return (env.APP_URL?.trim() || PANEL_VARSAYILAN).replace(/\/+$/, "");
}

/** Konsola ait mutlak bağlantı (`yol` / ile başlar): ör. yonetimLink("/yonetim/lisans") */
export function yonetimLink(yol: string, env: Env = process.env): string {
  return `${yonetimUrl(env)}${yol.startsWith("/") ? yol : `/${yol}`}`;
}

/**
 * ladmin'den konsola bağlantı (ör. Kullanıcılar › yönetici satırı): `YONETIM_URL` açıkça tanımlıysa konsolun adresiyle,
 * değilse aynı adresteki yol (alan adı eklenmeden önce konsol panel adresinde açılır; varsayılan adrese giden bağlantı
 * henüz çalışmazdı)
 */
export function panelden(yol: string, env: Env = process.env): string {
  const kok = yonetimUrlAcik(env);
  const p = yol.startsWith("/") ? yol : `/${yol}`;
  return kok ? `${kok}${p}` : p;
}

/**
 * Konsolun panele verdiği bağlantılar: hepsi `APP_URL`'den, isteğin geldiği adresten değil (kasa kurulum bağlantısı ya
 * da parola sıfırlama konsolu göstermesin). "Parolamı unuttum" panelin giriş sayfasını sıfırlama adımında açar;
 * "Hesabım" asıl yöneticinin kendi hesabı (parola, iki adımlı, oturumlar; konsolda ayrı Hesabım yok)
 */
export function panelBaglantilari(env: Env = process.env) {
  const app = panelUrl(env);
  return { ladmin: `${app}/panel`, giris: `${app}/giris`, parolaUnuttum: `${app}/giris?parola=unuttum`, hesabim: `${app}/panel/hesap` } as const;
}

/** Konsol › Yöneticiler (yönetici hesapları yalnız asıl yöneticinin; docs/ROLLER.md › Yönetici hesapları) */
export const KONSOL_YONETICILER_YOLU = `${YONETIM_YOLU}/yoneticiler`;

/**
 * Konsol › Yöneticiler › İki adımlı doğrulama kartı (asıl yöneticinin kendi iki adımlısı; Genel durum'un "iki adımlı
 * kapalı" ve "kurtarma kodu az" maddeleri buraya götürür)
 */
export const KONSOL_IKI_ADIM_YOLU = `${KONSOL_YONETICILER_YOLU}#iki-adim`;

/** Konsol › Yöneticiler › Parola kurtarma kodları kartı (asıl yöneticinin kendi kodları) */
export const KONSOL_PAROLA_KODLARI_YOLU = `${KONSOL_YONETICILER_YOLU}#parola-kurtarma`;

/** Konsol › Yöneticiler › E-posta gönderimi kartı (açık mı, kapalıyken ne çalışmaz, nasıl açılır) */
export const KONSOL_EPOSTA_YOLU = `${KONSOL_YONETICILER_YOLU}#eposta`;

/** Konsol › Şubeler ve kasalar (şube listesi, kasa kurulumu, ilk personel, serbest bırakma, Hızlı ekle) */
export const KONSOL_SUBELER_YOLU = `${YONETIM_YOLU}/subeler`;

/** Konsol › Lisans ve güncelleme (AsilPOS Merkez, şubelerin kasası, kasaların güncellemesi) */
export const KONSOL_LISANS_YOLU = `${YONETIM_YOLU}/lisans`;

/**
 * Konsolun bölümleri (kabuk: src/app/yonetim/(konsol)/layout.tsx; geniş ekranda sol ray, telefonda alt sekme çubuğu):
 * Genel durum konsolun girişi (/yonetim). `kisa` alt sekme çubuğunun dar ekrandaki adı
 */
export const KONSOL_SEKMELERI = [
  { href: YONETIM_YOLU, label: "Genel durum", kisa: "Genel" },
  { href: KONSOL_SUBELER_YOLU, label: "Şubeler ve kasalar", kisa: "Şubeler" },
  { href: KONSOL_YONETICILER_YOLU, label: "Yöneticiler", kisa: "Yöneticiler" },
  { href: KONSOL_LISANS_YOLU, label: "Lisans ve güncelleme", kisa: "Lisans" },
] as const;

/** Bir şubenin konsoldaki işlem sayfası (Şubeler ve kasalar › şube): kapatma, silme, tür, kasa programı, geçiş günü, anahtar */
export const KONSOL_SUBE_YOLU = `${YONETIM_YOLU}/sube`;
export const konsolSubeYolu = (id: string) => `${KONSOL_SUBE_YOLU}/${encodeURIComponent(id)}`;

/** Şubenin kayıtlarının dosyası (rota işleyicisi src/app/yonetim/sube-kayitlari/route.ts; silmeden önce indirilir) */
export const KONSOL_SUBE_KAYITLARI_YOLU = `${YONETIM_YOLU}/sube-kayitlari`;
export const konsolSubeKayitlariYolu = (id: string) => `${KONSOL_SUBE_KAYITLARI_YOLU}?id=${encodeURIComponent(id)}`;

/**
 * Şube açma sihirbazı (KP-42; Şubeler ve kasalar › Yeni şube). `/yonetim/sube/yeni` değil: "yeni" geçerli bir şube
 * kimliğidir ve o şubenin işlem sayfasını gölgelerdi
 */
export const KONSOL_YENI_SUBE_YOLU = `${YONETIM_YOLU}/yeni-sube`;

/**
 * Konsolun adım adım sihirbazları (Genel durum › Sihirbazlar; liste src/lib/konsol-durum.ts KONSOL_SIHIRBAZLARI):
 * hepsi var olan sunucu eylemlerinin üstünde arayüz. Şube açma sihirbazı kendi adresinde kalır (KONSOL_YENI_SUBE_YOLU)
 */
export const KONSOL_SIHIRBAZ_YOLU = `${YONETIM_YOLU}/sihirbaz`;
/** Kasayı yeni bilgisayara taşı: eski kasayı serbest bırak, yeni kurulum bağlantısı, bağlantı durumu */
export const KONSOL_KASA_TASI_YOLU = `${KONSOL_SIHIRBAZ_YOLU}/kasa-tasi`;
/** Yönetici ekle: yeni hesap ya da var olan hesaba yöneticilik */
export const KONSOL_YONETICI_EKLE_YOLU = `${KONSOL_SIHIRBAZ_YOLU}/yonetici-ekle`;
/** Şubeyi kapat: sonuçlar, adla onay */
export const KONSOL_SUBE_KAPAT_YOLU = `${KONSOL_SIHIRBAZ_YOLU}/sube-kapat`;
/** Kasaları güncelle: kasaları seç, sürüm, gönder */
export const KONSOL_KASA_GUNCELLE_YOLU = `${KONSOL_SIHIRBAZ_YOLU}/kasa-guncelle`;
/** Şubeyi AsilPOS'a geçir: kontrol listesi, güvenli sırayla */
export const KONSOL_ASILPOS_GECIS_YOLU = `${KONSOL_SIHIRBAZ_YOLU}/asilpos-gecis`;

/** Sihirbazın açıkken seçili kalan bölümü (ray ve alt sekme çubuğu) */
const SIHIRBAZ_BOLUMU: Readonly<Record<string, string>> = {
  [KONSOL_KASA_TASI_YOLU]: KONSOL_SUBELER_YOLU,
  [KONSOL_SUBE_KAPAT_YOLU]: KONSOL_SUBELER_YOLU,
  [KONSOL_ASILPOS_GECIS_YOLU]: KONSOL_SUBELER_YOLU,
  [KONSOL_YONETICI_EKLE_YOLU]: KONSOL_YONETICILER_YOLU,
  [KONSOL_KASA_GUNCELLE_YOLU]: KONSOL_LISANS_YOLU,
};

/**
 * Bölüm bu yolda seçili mi: Genel durum yalnız kendi adresinde; Şubeler ve kasalar şubenin işlem sayfasında ve şube
 * açma sihirbazında da seçili kalır; öbür sihirbazlarda işin bölümü seçili (SIHIRBAZ_BOLUMU)
 */
export function sekmeAcik(href: string, yol: string): boolean {
  if (yol === href) return true;
  const sihirbaz = Object.entries(SIHIRBAZ_BOLUMU).find(([s]) => altinda(yol, s));
  if (sihirbaz) return sihirbaz[1] === href;
  return href === KONSOL_SUBELER_YOLU && (altinda(yol, KONSOL_SUBE_YOLU) || altinda(yol, KONSOL_YENI_SUBE_YOLU));
}

/** Lisans ve güncelleme sekmesinin sabit açıklaması */
export const LISANS_ACIKLAMA =
  "Lisans, dükkânlar ve güncelleme gönderme AsilPOS Merkez'de; AsilPOS Uzaktan'daki üye girişinizle girilir, Asil yönetim paneli parolasıyla değil.";

/**
 * AsilPOS Uzaktan'ın kökü: ortamdaki adres (`ASILPOS_CLOUD_URL` ya da eski adı, src/lib/asilpos/env.ts), yoksa kanalın
 * alan adı (KANAL_ALANI). Yalnız https kökeni alınır (yol, kullanıcı adı ve parola atılır). Merkez'in adresi ve panelin
 * Uzaktan'a giden menü işareti (src/lib/menu/isaret-tasiyici.ts) bunu kullanır
 */
export function uzaktanKoku(env: Env = process.env): string {
  const varsayilan = `https://${KANAL_ALANI}`;
  try {
    const u = new URL(posEnv("CLOUD_URL", env)?.trim() || varsayilan);
    if (u.protocol === "https:" && !u.username && !u.password) return u.origin;
  } catch {
    // geçersiz adres: varsayılan
  }
  return varsayilan;
}

/** AsilPOS Merkez'in adresi (lisans, dükkânlar, güncelleme gönderme; AsilPOS Uzaktan'ın `/merkez`'i, üye girişiyle) */
export function merkezUrl(env: Env = process.env): string {
  return `${uzaktanKoku(env)}/merkez`;
}

/** Yol `taban`ın kendisi ya da altında mı (yol parçası sınırında: "/yonetim" ve "/yonetim/…" evet, "/yonetimx" hayır) */
function altinda(yol: string, taban: string): boolean {
  return yol === taban || yol.startsWith(`${taban}/`);
}

/** Konsol adresinde açık olan tek tek yollar (simgeler, robots, tarayıcının CSP raporu ve hata bildirimi) */
const ACIK_YOLLAR: readonly string[] = ["/favicon.ico", "/icon.png", "/apple-icon.png", "/robots.txt", "/api/csp-rapor", "/api/hata"];
/** Konsol adresinde altıyla birlikte açık olan yollar: konsolun kendisi, Next'in derlenmiş dosyaları, simge klasörleri */
const ACIK_KLASORLER: readonly string[] = [YONETIM_YOLU, "/_next", "/icons", "/brand"];

/**
 * Konsol adresinde proxy'nin oturum çerezine bakacağı istek (F5; src/proxy.ts › konsol): `/yonetim` altındaki sayfa
 * isteği (GET, HEAD; `next-action` başlığı taşısa da). Sunucu eylemi POST'tur, kendi kapısına bakar ve yönlendirmesi
 * eylemin yanıtıyla gider. Konsolun girişi (`/yonetim/giris` ve altı), "Parolamı unuttum" sayfası (`/yonetim/parola`;
 * oturumsuz açılır) ve çerezi silen yol (`/yonetim/oturum-bitti`) hariç: döngü olmasın. Proxy çerez yoksa girişe, imzası ya da süresi geçmeyen çerezde oturum-bitti yoluna gönderir;
 * geçerli imzalı çerezde sayfanın kendi kapısı (requireYonetim: hesap, sürüm, kapatılmış oturum) yine çalışır
 */
export function konsolOturumYolu(pathname: string, method: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  if (!altinda(pathname, YONETIM_YOLU)) return false;
  if (altinda(pathname, YONETIM_GIRIS) || altinda(pathname, YONETIM_PAROLA) || altinda(pathname, YONETIM_OTURUM_BITTI)) return false;
  return true;
}

/** Konsol adresinde bir isteğin ne olacağı */
export type KonsolKarari =
  /** İzin listesinde: olduğu gibi geçer */
  | { tur: "gec" }
  /** Konsolun karşılığına (sorgu düşer) */
  | { tur: "yonlendir"; hedef: string }
  /** `/api/*`: 404 ve gövde YANLIS_ADRES (kasa yanlış adrese ayarlanırsa anlaşılır hata) */
  | { tur: "yanlis-adres" }
  /** Başka her şey (kasa kurucusunun indirme yolları, /davet, /baglan, /menu, OAuth, manifest…): 404 */
  | { tur: "yok" };

/**
 * Konsol adresindeki yolun kararı. İzin listesi: `/yonetim/*`, `/_next/*`, simgeler, robots.txt, CSP raporu ve hata
 * bildirimi. Kök adres `/yonetim`'e, `/panel/*` konsola, `/giris/*` konsolun girişine yönlenir; `/api/*` 404
 * `yanlis_adres`; gerisi 404
 */
export function konsolYolu(pathname: string): KonsolKarari {
  if (ACIK_YOLLAR.includes(pathname) || ACIK_KLASORLER.some((k) => altinda(pathname, k))) return { tur: "gec" };
  if (pathname === "/" || altinda(pathname, "/panel")) return { tur: "yonlendir", hedef: YONETIM_YOLU };
  if (altinda(pathname, "/giris")) return { tur: "yonlendir", hedef: YONETIM_GIRIS };
  if (altinda(pathname, "/api")) return { tur: "yanlis-adres" };
  return { tur: "yok" };
}
