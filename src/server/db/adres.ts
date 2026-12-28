import { muhruAc, MuhurHatasi, panelAnahtari } from "../../lib/muhurlu-kutu";
import { AdresHatasi } from "./kapali";

export { AdresHatasi };

/**
 * Hangi veritabanı? Kararın tek yeri: çalışan panel, göçler ve bütün betikler adresi buradan alır (docs/DEPLOY.md § 4 ›
 * Veritabanının adresi). Adres değişkenlerini başka hiçbir dosya okumaz (tests/veritabani-adresi.test.ts kaynağı tarar).
 *
 * Sıra:
 * 1. `PANEL_DATABASE_URL`: yeni veritabanı, düz adres. Panelin kendisi de kendi sunucusunda çalıştığı gün için.
 * 2. `PANEL_DATABASE_URL_SIFRELI`: yeni veritabanı, panelin açık anahtarına mühürlü (src/lib/muhurlu-kutu.ts): Vercel'e adresi
 *    yazan kişi parolayı görmez. AUTH_SECRET ile açılır.
 * 3. `DATABASE_URL` (yoksa `POSTGRES_URL`): Neon entegrasyonunun adresi, bugüne kadarki gibi. Göç ve betikler havuzsuz
 *    `DATABASE_URL_UNPOOLED`'ı öne alır; taşıma günlerinde (`TASIMA_ALICI` tanımlı) panel de.
 *
 * - Yeni adres varken Neon'un hiçbir değişkeni okunmaz, havuzsuz adresi de: göç panelin okuduğu veritabanından başkasına gidemez.
 * - Boş değer verilmemiş sayılır.
 * - Yeni adres açılamıyor ya da anlaşılmıyorsa hata verilir, eski veritabanına dönülmez: dönülseydi kayıtlar kimse fark
 *   etmeden ikiye bölünürdü. Hatanın iletisi adresi, parolayı ve kutuyu taşımaz.
 *
 * "server-only" yazılmaz: göç, yedek ve geri yükleme betikleri Next'in dışında çalışır.
 */

export type Ortam = Record<string, string | undefined>;

/** `yeni`: kendi sunucumuzdaki veritabanı; `eski`: Neon (ya da `DATABASE_URL`'de ne varsa, ör. yerel deneme) */
export type VeritabaniYeri = "yeni" | "eski";

/** `url` parolayı taşır: ekrana ve günlüğe yazılmaz */
export interface VeritabaniAdresi {
  url: string;
  yer: VeritabaniYeri;
}

const dolu = (deger: string | undefined): string | undefined => deger?.trim() || undefined;

/**
 * Yeni adres eksiksiz olmalı: istemci (postgres.js) eksik sunucu, kullanıcı, parola ve veritabanını ortamdaki PG*
 * değişkenlerinden tamamlar; Vercel'de onlar Neon'undur ve iki veritabanının parçaları karışırdı. İstemcinin çözemeyeceği
 * parola da (bozuk yüzde kodlaması) burada düşer: hata hangi değişken olduğunu söyleyebilsin.
 */
function eksiksizMi(adres: string): boolean {
  let u: URL;
  try {
    u = new URL(adres);
    [u.username, u.password, u.pathname].forEach(decodeURIComponent);
  } catch {
    return false;
  }
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname || !u.username || u.pathname.length < 2) return false;
  return Boolean(u.password) || ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

function denetle(ad: string, adres: string): string {
  if (eksiksizMi(adres)) return adres;
  throw new AdresHatasi(`${ad} anlaşılmadı: postgres:// ile başlamalı; kullanıcı, parola, sunucu ve veritabanı adı eksiksiz olmalı. Eski veritabanına dönülmedi.`);
}

/** Mühürlü adresi açar; `gizliler`: AUTH_SECRET'ın arandığı değerler, ilk dolu olan kullanılır */
function muhurluAdres(kutu: string, gizliler: (string | undefined)[]): string {
  try {
    return muhruAc(panelAnahtari(gizliler.find(Boolean)).ozel, "yeni-adres", kutu);
  } catch (e) {
    if (!(e instanceof MuhurHatasi)) throw e;
    throw new AdresHatasi(
      `PANEL_DATABASE_URL_SIFRELI açılamadı (${e.message}). Eski veritabanına dönülmedi. AUTH_SECRET değiştiyse eski değerini geri koyun ya da ` +
        "adresi yeni anahtara yeniden mühürleyin (scripts/adres-muhurle.ts, docs/YEDEK.md § 15).",
    );
  }
}

/** Yeni veritabanının adresi; tanımlı değilse undefined, tanımlı ama kullanılamıyorsa hata */
function yeniAdres(ortam: Ortam, gizliler: (string | undefined)[]): string | undefined {
  const duz = dolu(ortam.PANEL_DATABASE_URL);
  if (duz) return denetle("PANEL_DATABASE_URL", duz);
  const kutu = dolu(ortam.PANEL_DATABASE_URL_SIFRELI);
  return kutu ? denetle("PANEL_DATABASE_URL_SIFRELI", muhurluAdres(kutu, gizliler)) : undefined;
}

/**
 * Çalışan panelin veritabanı; hiçbir adres tanımlı değilse null. Taşıma sürerken (`TASIMA_ALICI` tanımlı) eskisine havuzsuz
 * adresle bağlanılır: PgBouncer 1.26'dan beri `default_transaction_read_only`'yi istemcide sakladığı eski değere ("off") geri
 * kurar, yani havuzdan gelen panel dondurulmuş eski veritabanına yazmayı sürdürür ve o kayıtlar kopyaya girmezdi. Havuzsuz
 * bağlantıda dondurma her yeni oturumda geçerlidir.
 */
export function panelAdresi(ortam: Ortam = process.env): VeritabaniAdresi | null {
  const yeni = yeniAdres(ortam, [ortam.AUTH_SECRET]);
  if (yeni) return { url: yeni, yer: "yeni" };
  const havuzsuz = dolu(ortam.TASIMA_ALICI) ? eskiHavuzsuzAdres(ortam) : undefined;
  const eski = havuzsuz ?? dolu(ortam.DATABASE_URL) ?? dolu(ortam.POSTGRES_URL);
  return eski ? { url: eski, yer: "eski" } : null;
}

/**
 * Göçün, yedeğin, geri yüklemenin ve öteki betiklerin veritabanı: panelinkiyle aynı, yalnız Neon'da havuzsuz adres öne
 * gelir (uzun işlem PgBouncer'dan geçmesin). Ortamlar sırayla denenir: kabukta verilen (DATABASE_URL=… npm run …)
 * `.env.local`'dakinden, oradaki yeni adresten de önce gelir; yoksa elle verilen yerel adresin önüne canlınınki geçerdi.
 */
export function islemAdresi(...ortamlar: Ortam[]): VeritabaniAdresi | null {
  for (const [i, o] of ortamlar.entries()) {
    const yeni = yeniAdres(o, ortamlar.slice(i).map((x) => x.AUTH_SECRET));
    if (yeni) return { url: yeni, yer: "yeni" };
    const eski = dolu(o.DATABASE_URL_UNPOOLED) ?? dolu(o.DATABASE_URL) ?? dolu(o.POSTGRES_URL);
    if (eski) return { url: eski, yer: "eski" };
  }
  return null;
}

/** `islemAdresi`'nin seçeceği veritabanının yeri; adres açılmaz, denetlenmez (bağlanamayan betiğin hata satırı) */
export function islemYeri(...ortamlar: Ortam[]): VeritabaniYeri {
  return veritabaniYeri(ortamlar.find((o) => adresTanimli(o) || eskiHavuzsuzAdres(o)) ?? {});
}

/** Neon'un havuzsuz adresi, yalnız taşıma görevine mühürlenmek için (scripts/predeploy-tasima.ts): yeni adres varken de okunur */
export function eskiHavuzsuzAdres(ortam: Ortam): string | undefined {
  return dolu(ortam.DATABASE_URL_UNPOOLED);
}

/**
 * Günlüğe yazılmaması gereken değerler (scripts/gunluk-suzgeci.ts): bütün adresler, parolaları, sunucuları, mühürlü adresin
 * açılmışı ve AUTH_SECRET. Kısa değerler listeye girmez: her metinde geçer, günlüğü okunmaz ederdi. Kullanıcı ve veritabanı
 * adları da: sıradan sözcüklerdir ("panel"), süzgeç onları hata metnindeki yerlerinden tanır.
 */
export function gizliDegerler(...ortamlar: Ortam[]): string[] {
  const adresler = ortamlar.flatMap((o) => {
    let acilan: string | undefined;
    try {
      acilan = yeniAdres(o, ortamlar.map((x) => x.AUTH_SECRET));
    } catch {
      // Açılamayan kutunun içinde ne olduğu bilinmiyor; kutunun kendisi adresi göstermez
    }
    return [acilan, o.PANEL_DATABASE_URL, o.PANEL_DATABASE_URL_SIFRELI, o.DATABASE_URL, o.DATABASE_URL_UNPOOLED, o.POSTGRES_URL];
  });
  return [...adresler.flatMap(parcalari), ...ortamlar.map((o) => o.AUTH_SECRET)].filter((x): x is string => Boolean(x && x.length >= 6));
}

/** Adresin kendisi, parolası (yazıldığı ve çözülmüş hâliyle) ve sunucusu; anlaşılmayan adreste `@`'tan önceki ve sonraki parça */
function parcalari(adres: string | undefined): string[] {
  const temiz = dolu(adres);
  if (!temiz) return [];
  const m = /^(?:[a-z]+:\/\/)?(?:[^:@/]*:([^@]*)@)?([^/?#]*)/i.exec(temiz);
  const [parola = "", sunucu = ""] = [m?.[1], m?.[2]];
  let cozulmus = parola;
  try {
    cozulmus = decodeURIComponent(parola);
  } catch {
    // Yüzde kodlaması bozuk: yazıldığı hâliyle
  }
  return [temiz, parola, cozulmus, sunucu, sunucu.replace(/:\d+$/, "")];
}

/** Hangi veritabanının seçildiği; adres açılmaz ve denetlenmez (sağlık ucu, kota) */
export function veritabaniYeri(ortam: Ortam = process.env): VeritabaniYeri {
  return dolu(ortam.PANEL_DATABASE_URL) || dolu(ortam.PANEL_DATABASE_URL_SIFRELI) ? "yeni" : "eski";
}

/** Çalışan panel için bir adres tanımlı mı (açılamayan yeni adres de tanımlıdır: derleme atlanmaz, hatayla durur) */
export function adresTanimli(ortam: Ortam = process.env): boolean {
  return veritabaniYeri(ortam) === "yeni" || Boolean(dolu(ortam.DATABASE_URL) ?? dolu(ortam.POSTGRES_URL));
}

/**
 * Yalnız bu veritabanı: deneme ve ölçüm betikleri kendi veritabanını bununla kurar (`Object.assign(process.env, …)` ya da alt
 * sürecin ortamı). Yalnız `DATABASE_URL` yazmak yetmez: ortamda yeni adres varsa o öne geçer, "bu bilgisayarda mı" kapısından
 * geçen betik canlıya yazardı. Ötekiler silinmez, boş yazılır: Next tanımlı değişkeni `.env.local`'dan yeniden doldurmaz.
 */
export function yalnizBuAdres(url: string) {
  return { DATABASE_URL: url, DATABASE_URL_UNPOOLED: "", POSTGRES_URL: "", PANEL_DATABASE_URL: "", PANEL_DATABASE_URL_SIFRELI: "" };
}
