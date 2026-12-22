/**
 * Kamerayla barkod okutmanın gerçek tarayıcı denemesi (KP-47b; docs/BARKOD.md › Okuyucu katmanı › Kamerayla okutmanın
 * tarayıcı denemesi). Panelin derlenmiş hali (`next build`, içerik güvenliği politikası UYGULANAN kipte: CSP_ENFORCE=1)
 * kendi portunda ve kendi veritabanında açılır. Chromium'da (Playwright) `getUserMedia` gerçek kamera yerine sayfanın kendi
 * çizdiği EAN-13 görüntüsünü (tuval + captureStream; EAN-13 çizimi bu betikte, yeni bağımlılık yok) döndürür. Tarayıcının
 * kendi BarcodeDetector'ı (macOS Chrome'da var) sayfadan kaldırılır (E2E_YEREL=1 bırakır): Linux Chromium'daki gibi çoklu
 * doldurucu ve panelden sunulan WebAssembly gerçekten çalışır.
 *
 * 1. Sayım (personel, 320 px dokunmatik): sayfanın başlığı uygulanan politika ve yalnız `'wasm-unsafe-eval'` eki; ilk yükte
 *    okuyucunun kodu ve WebAssembly yok. "Kamerayla okut" → arka kamera istenir, WebAssembly panelin kökeninden iner
 *    (application/wasm), politika engellemez (ihlal yok); kod okunur, okutma sayıma düşer (satır ve veritabanı), titreşim;
 *    kod karede kaldıkça bir kez; çekilip yeniden gösterilince yeniden sayılır; başka kod da sayılır. Pencere açık kalır.
 *    Sayımın reddettiği ürün (metreyle satılan) pencerede uyarı olarak görünür, hata titreşimi, satır düşmez.
 * 2. Esc ve Kapat pencereyi kapatır, kamera akışı durur (izler "ended"); sekme gizlenince durur, dönünce yeniden açılır;
 *    sayfadan çıkınca (yumuşak geçiş, bileşen kalkar) durur.
 * 3. Sayfaya panelin başka bir yerinden (WebAssembly izni olmayan belge) yumuşak geçişle gelinir: kamera düğmesi sayfayı
 *    bir kez yeniler, pencere kendiliğinden açılır ve "Kamerayı başlat" dokunuşunu bekler (ses dokunuşla açılır), dokunuşla
 *    kamera açılır, okutma sayılır; izinsiz belgede WebAssembly istenmez, ihlal yok.
 * 3b. Ağ kesik: kamera penceresinin parçası inmezse sayım ekranı yerinde kalır, pencerede "yüklenemedi"; WebAssembly
 *    inmezse izin istemi açıkken gelen kamera akışı bırakılır, pencere hatada ve "Yeniden dene"de kalır.
 * 4. Ürün bul (768 px dokunmatik): okutulan kodun ürün kartı ekranda.
 * 5. Masaüstü (1280 px): düğme yazılı, okutma çalışır.
 * 6. Kafe (Tuzla, 320 px): Genel bakış ve mağaza ekranı adresinde kamera düğmesi yok, WebAssembly ve okuyucu kodu
 *    istenmez. Genel bakışın başlığında WebAssembly izni yok; Ürün bul'unkinde var (izin yola bağlı, şubeye değil), ama
 *    o adres kafede yalnız kapıyı gösterir, kod yüklenmez.
 * Telefonla okutma (aynı sayım, yeni bağlam; pencere bütün adımlarda açık kalır):
 * 7. Liste: pencerede ürünün satırı adıyla ve `data-adet="1"`.
 * 8. Adet: artı iki kez → 3 (veritabanında üç olay, toplam 3); eksi → 2 (bir geri alma); tuş takımında 12 → 12 (10'luk tek
 *    yeni olay); 0 → satır geri alındı, toplam 0. Bağlantı kesikken artı üç kez: bekleyen sayısı ve "Offline" yazar,
 *    satır "bekliyor" işaretli; bağlantı gelince veritabanında toplam doğru.
 * 9. Katalogda olmayan barkod: `data-kamera-son="uyari"`, İngilizce cümle, hata titreşimi (başarınınki değil), satır
 *    işaretli; Undo satırı sıfırlar. Arşivdeki ürün sayımda düz okutmadır.
 * 10. Okuma bandı: çerçevenin dışındaki (üstteki) kod 3 sn'de okunmaz; ortadaki okunur; ikisi birlikteyken yalnız ortadaki.
 *     Bandın içinde iki kod: yalnız ortaya yakın olan okunur; ikisi üç kez yer değiştirse de (her seferinde 2,5 sn) her
 *     biri bir kez sayılır.
 * 11. Duraklat: ortadaki yeni kod 3 sn'de okunmaz, Sürdür'le okunur; karedeki kodla Duraklat ve Sürdür yeniden saymaz.
 *     Bütün bu okutma ve adet değişikliklerinde kamera akışı tek (liste kamerayı yeniden başlatmaz); yeteneksiz kamerada
 *     fener ve yakınlaştırma düğmesi yok.
 * 12. Yakınlaştırma: yetenekli kamerada düğme 1× → 2× → 3× → 1×; kameraya giden her kısıt kümesinde odak, fener ve yakınlık
 *     birlikte.
 * 13. Ekran açık kalır: kamera canlıyken ekran kilidi istenir, kapanınca bırakılır; boşta süresi (`__kameraBostaMs`)
 *     dolunca kamera kapanır, kilit bırakılır, Sürdür yeniden açar.
 * 14. "Bu cihazda kamerayla okut": işaretlenip sayfa yeniden yüklenince pencere kendiliğinden açılır; kapatılınca sayfada
 *     yeniden açılmaz; işaret kaldırılınca açılmaz. Dokunulmamış sekmede (ses kilitli) pencere dokunuş bekler, kamerayı
 *     istemez; dokunuşla açılır.
 * 15. Ürün bul (tek seferlik, 768 px): bilinen kodda pencere kendiliğinden kapanır, kart görünür alanda; bilinmeyen kodda
 *     pencere açık, bulunamadı cümlesi, hata titreşimi; kod çerçevede dururken "Scan again" onu hemen yeniden okur;
 *     "Scan again" okutmayı sürdürür; personelde "Ürün ekle" yok.
 * 16. Ürünler (müdür): başlıkta WebAssembly izni, kamera düğmesi; bilinen kod ürünün sayfasını açar; bilinmeyen kodda
 *     "Search the list" kodu arama kutusuna yazıp listeyi arar. Arama 10 sn'yi aşınca pencerede arama hatası, geç gelen
 *     yanıt ürünü açmaz; arama sürerken pencere kapatılınca da açmaz.
 * 17. Ürün formu: kamera Barkod alanını doldurur, kayıt yapılmaz. Panelin başka yerinden yumuşak geçişle gelinince önce
 *     sorar ("Reload and start"); yenilenen formda ad geri gelir, fiyat boş, pencere dokunuş bekler.
 * 18. Tuzla (müdür; personeli Ürünler'den ana ekranına götürür): Ürünler, yeni ürün ve ürün sayfası adreslerinde başlıkta
 *     WebAssembly izni var (yola bağlı), yalnız kapı görünür; kamera düğmesi, WebAssembly ve okuyucu kodu yok.
 * 19. Depo transferi (İç depolar; personel, 320 px): belgenin ekranı öbür belge ekranlarıyla aynı okutma kutusunu ve kamerayı
 *     taşır; başlıkta WebAssembly izni, okutulan ürün satır olur ve transfere yazılır; katalogda olmayan kod belge cümlesiyle
 *     uyarır; okuyucu gibi yazılan kod da (kutuya değil, sayfaya) transfere düşer.
 * Her ekranda: yatay taşma yok, kamera düğmesi ve penceredeki düğmeler en az 44 px.
 *
 *   createdb lm_kamera_e2e
 *   DATABASE_URL=postgres://localhost/lm_kamera_e2e npx tsx scripts/predeploy.ts
 *   CSP_ENFORCE=1 DATABASE_URL=postgres://localhost/lm_kamera_e2e npx next build
 *   E2E_DATABASE_URL=postgres://localhost/lm_kamera_e2e npm run barkod:kamera
 *
 * Seçenekler (ortam): E2E_PORT (3927), E2E_EKRAN (ekran görüntülerinin klasörü), E2E_CHROME (tarayıcının yürütülebilir
 * dosyası; verilmezse Playwright'ın Chromium'u, o yoksa kurulu Google Chrome), E2E_YEREL=1 (tarayıcının kendi
 * algılayıcısı kalsın). Playwright panelin bağımlılığı değil: projede yoksa NODE_PATH'teki `playwright` ya da
 * `playwright-core` kullanılır. `npm test`'te değil: derleme, tarayıcı ve gerçek zaman ister. Saf kurallar
 * tests/barkod-kamera.test.ts ve tests/barkod-okutma-listesi.test.ts, başlıklar tests/csp.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { KAMERA_ARAMA_EN_UZUN_MS } from "../src/lib/barkod/kamera-anahtar";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3927);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-kamera";
const EPOSTALAR = ["e2e-kamera-personel@ornek.test", "e2e-kamera-tuzla@ornek.test", "e2e-kamera-mudur@ornek.test", "e2e-kamera-tuzla-mudur@ornek.test"];
const SAYIM_YOLU = "/panel/magaza/sayim";
const URUN_BUL_YOLU = "/panel/magaza/urun-bul";
const URUNLER_YOLU = "/panel/magaza/urunler";
const WASM_YOLU = "/barkod/zxing_reader-3.1.9.wasm";
const CHROME = process.env.E2E_CHROME?.trim() || null;
const YEREL_KALSIN = process.env.E2E_YEREL === "1";
/**
 * Telefondaki gibi ses kilidi: başsız Chromium sesi dokunuşsuz açıyor (`--autoplay-policy` de değiştirmiyor); bu betikle
 * sayfanın ses bağlamı `resume()` çağrılana (dokunuşa) dek "suspended" görünür
 */
const SES_KILIDI = `(() => {
  const G = window.AudioContext;
  if (!G) return;
  class Kilitli extends G {
    constructor(...a) { super(...a); this.__kilitli = true; }
    get state() { return this.__kilitli ? "suspended" : super.state; }
    resume() { this.__kilitli = false; return super.resume(); }
  }
  window.AudioContext = Kilitli;
})();`;

// ── Kullanılan kadarının tipi (Playwright panelin bağımlılığı değil) ─────────────────────────────────────────────

interface Yanit {
  url(): string;
  status(): number;
  headers(): Record<string, string>;
  request(): { resourceType(): string };
}
interface Konum {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Oge {
  boundingBox(): Promise<Konum | null>;
}
interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<Yanit | null>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  waitForEvent(olay: "load", o?: Record<string, unknown>): Promise<unknown>;
  route(desen: string | RegExp, f: (r: { abort(): Promise<void>; continue(): Promise<void>; request(): { method(): string; headers(): Record<string, string> } }) => unknown): Promise<void>;
  unroute(desen: string | RegExp): Promise<void>;
  click(s: string): Promise<void>;
  fill(s: string, deger: string): Promise<void>;
  keyboard: { press(k: string): Promise<void>; type(t: string, o?: { delay?: number }): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(betik: string): Promise<void>;
  on(olay: "response", f: (r: Yanit) => void): void;
  on(olay: "pageerror", f: (e: Error) => void): void;
  on(olay: "console", f: (m: { type(): string; text(): string }) => void): void;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
}
interface Baglam {
  newPage(): Promise<Sayfa>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  setOffline(kesik: boolean): Promise<void>;
  close(): Promise<void>;
}
interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}

/**
 * Tuvaldeki kodun yeri: ortada (okuma bandının içinde), üst / alt kenarda (bandın dışında) ya da ikisi birlikte bandın
 * içinde (`bantOrta` bandın ortasına yakın, `bantAlt` bandın içinde ama ortadan uzak; 320 × 640 telefonda)
 */
type KodYeri = "orta" | "ust" | "alt" | "bantOrta" | "bantAlt";

interface KameraDurumu {
  /** Ortada tek kod (kısa yol; `kodlar` boşsa) */
  kod: string | null;
  kodlar: { kod: string; yer: KodYeri }[];
  akislar: MediaStream[];
  istekler: MediaStreamConstraints[];
  titresim: (number | number[])[];
  ihlaller: string[];
  gizli: boolean;
  /** getUserMedia'nın yanıtı bu kadar bekletilir (izin istemi açık; ms) */
  gecikme: number;
  /** Kamera fener, yakınlaştırma ve sürekli odak bildirir (akış açılmadan önce verilir) */
  yetenekli: boolean;
  /** applyConstraints'e verilen kümeler (yalnız yetenekli kamerada) */
  kisitlar: MediaTrackConstraints[];
  /** Ekran kilidi: "istek" ve "birak" sırayla */
  kilit: string[];
}
declare global {
  interface Window {
    __kamera?: KameraDurumu;
    __kameraBostaMs?: number;
    __yerelKalsin?: boolean;
  }
}

// ── Yardımcılar ────────────────────────────────────────────────────────────────────────────────────────────────────

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  if (kosul) console.log(`  ✓ ${metin}`);
  else {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

/** EAN-13 sağlama hanesi */
function ean13(govde12: string): string {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return govde12 + String((10 - (t % 10)) % 10);
}

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}
const uyu = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sahte kamera (her belgenin başında): getUserMedia sayfanın çizdiği tuvalin akışını döndürür. Tuvalde `__kamera.kodlar`
 * (boşsa ortada `__kamera.kod`) EAN-13 olarak çizilir: ortadaki 640 × 480 karenin ortasında, "ust"/"alt" karenin üst ve
 * alt %15'inde (okuma bandının dışında); kod yoksa boş beyaz kare. Kare her 50 ms yeniden çizilir (akış yeni kare
 * üretsin). Titreşim, ekran kilidi ve içerik güvenliği ihlalleri kaydedilir; `__kamera.gizli` sayfanın gizlendiğini
 * öykünür; `__kamera.yetenekli` kameraya fener, yakınlaştırma (1-4) ve sürekli odak verir, kısıtları kaydeder
 */
function sahteKamera(): void {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
  const R = L.map((p) => p.replace(/./g, (c) => (c === "0" ? "1" : "0")));
  const ESLIK = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const bitler = (kod: string) => {
    const ilk = Number(kod[0]);
    let s = "101";
    for (let i = 1; i <= 6; i++) s += ESLIK[ilk][i - 1] === "L" ? L[Number(kod[i])] : G[Number(kod[i])];
    s += "01010";
    for (let i = 7; i <= 12; i++) s += R[Number(kod[i])];
    return `${s}101`;
  };
  const k: KameraDurumu = { kod: null, kodlar: [], akislar: [], istekler: [], titresim: [], ihlaller: [], gizli: false, gecikme: 0, yetenekli: false, kisitlar: [], kilit: [] };
  window.__kamera = k;
  // Tarayıcının kendi algılayıcısı (macOS Chrome) kaldırılır: Linux Chromium'daki gibi doldurucu yolu denenir
  if (!window.__yerelKalsin) delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
  const tuval = document.createElement("canvas");
  tuval.width = 640;
  tuval.height = 480;
  const c = tuval.getContext("2d")!;
  let sayac = 0;
  /**
   * Yerin dikey aralığı (y, yükseklik): ortadaki bandın içinde; üst ve alt karenin %15'inde. 320 × 640 telefonda bandın
   * videodaki karşılığı (pay dahil) y 142-337: `bantOrta` ile `bantAlt` ikisi de içinde, ortaya yakın olan `bantOrta`
   */
  const YER: Record<KodYeri, [number, number]> = { orta: [120, 220], ust: [4, 62], alt: [414, 62], bantOrta: [190, 60], bantAlt: [258, 70] };
  const ciz = () => {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 640, 480);
    const kodlar = k.kodlar.length ? k.kodlar : k.kod ? [{ kod: k.kod, yer: "orta" as KodYeri }] : [];
    for (const { kod, yer } of kodlar) {
      const b = bitler(kod);
      // 3 px modül: geniş ekranda (kamera kutusu kareyi yanlardan kırpar) bant içinde sessiz bölge kalsın
      const modul = 3;
      const x0 = Math.round((640 - b.length * modul) / 2);
      const [y, h] = YER[yer];
      c.fillStyle = "#000";
      for (let i = 0; i < b.length; i++) if (b[i] === "1") c.fillRect(x0 + i * modul, y, modul, h);
    }
    // Köşede değişen bir piksel: akış her seferinde yeni kare üretsin
    c.fillStyle = sayac++ % 2 ? "#fefefe" : "#fdfdfd";
    c.fillRect(0, 0, 1, 1);
  };
  setInterval(ciz, 50);
  ciz();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async (istek: MediaStreamConstraints) => {
        k.istekler.push(JSON.parse(JSON.stringify(istek)));
        if (k.gecikme) await new Promise((r) => setTimeout(r, k.gecikme));
        const akis = tuval.captureStream(20);
        k.akislar.push(akis);
        return akis;
      },
      enumerateDevices: async () => [],
    },
  });
  // Kameranın yetenekleri: yalnız `yetenekli` iken fener, yakınlaştırma ve sürekli odak; kısıt kümeleri kaydedilir
  const asilYetenek = MediaStreamTrack.prototype.getCapabilities;
  MediaStreamTrack.prototype.getCapabilities = function (this: MediaStreamTrack) {
    if (k.yetenekli) return { torch: true, zoom: { min: 1, max: 4, step: 0.1 }, focusMode: ["continuous"] } as MediaTrackCapabilities;
    return asilYetenek ? asilYetenek.call(this) : {};
  };
  const asilKisit = MediaStreamTrack.prototype.applyConstraints;
  MediaStreamTrack.prototype.applyConstraints = function (this: MediaStreamTrack, kisit?: MediaTrackConstraints) {
    if (!k.yetenekli) return asilKisit.call(this, kisit);
    k.kisitlar.push(JSON.parse(JSON.stringify(kisit ?? {})));
    return Promise.resolve();
  };
  // Ekran kilidi (Screen Wake Lock): istek ve bırakma kaydedilir
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: {
      request: async () => {
        k.kilit.push("istek");
        const s = {
          released: false,
          type: "screen",
          onrelease: null,
          release: async () => {
            if (!s.released) k.kilit.push("birak");
            s.released = true;
          },
          addEventListener: () => {},
          removeEventListener: () => {},
        };
        return s;
      },
    },
  });
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: (d: number | number[]) => (k.titresim.push(d), true) });
  // Sekmenin gizlenmesi öykünmesi (Playwright'ta sekme hep görünür)
  Object.defineProperty(document, "hidden", { configurable: true, get: () => k.gizli });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (k.gizli ? "hidden" : "visible") });
  document.addEventListener("securitypolicyviolation", (e) => k.ihlaller.push(`${e.effectiveDirective} ${e.blockedURI} (${e.disposition})`));
}

// ── Sunucu ─────────────────────────────────────────────────────────────────────────────────────────────────────

function sunucuyuAc(env: Record<string, string>): ChildProcess {
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], {
    cwd: root,
    env: { ...process.env, ...env, NODE_ENV: "production", PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stderr?.on("data", (d: Buffer) => {
    const m = d.toString();
    if (/error/i.test(m)) process.stderr.write(`  [sunucu] ${m.slice(0, 300)}`);
  });
  return p;
}

async function sunucuyuKapat(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null) return;
  await new Promise<void>((r) => {
    p.once("exit", () => r());
    p.kill("SIGTERM");
    setTimeout(() => p.kill("SIGKILL"), 5_000);
  });
}

// ── Veri ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface Kisi {
  id: number;
  name: string;
  role: "manager" | "staff";
  branchId: string;
  sv: number;
}

const URUNLER = [ean13("629100000001"), ean13("629100000002"), ean13("629100000003")];
/** Metreyle satılan ürün: sayım reddeder (adetle sayılmaz) */
const KESIRLI = ean13("629100000004");
/** Arşivdeki ürün: sayımda düz okutma (fişte uyarı) */
const ARSIV = ean13("629100000005");
/** Telefonla okutmanın ürünleri: adet, okuma bandı (ortadaki ve kenardaki), duraklatma */
const ADET = ean13("629100000006");
const KENAR = ean13("629100000007");
const BANT = ean13("629100000008");
const DURAK = ean13("629100000009");
/** Katalogda olmayan barkod */
const BILINMEYEN = ean13("629100000099");

async function hazirla(sql: postgres.Sql): Promise<{ personel: Kisi; tuzla: Kisi; mudur: Kisi; tuzlaMudur: Kisi }> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_depolari WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM activity_log WHERE user_id IN (SELECT id FROM users WHERE email IN ${sql(EPOSTALAR)})`.catch(() => {});
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Westlands E2E', 'fiziksel', 'asilpos', true, 44, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"])})`;
  // Kasa seviye 3 (depoları bilir): depolu belge ve transfer açılabilir
  await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${SUBE}`}, ${sql.json({ seviye: 3, at: new Date().toISOString() })})
            ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Kisi["role"], sube: string): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId: sube, sv: r.session_version };
  };
  const personel = await kisi("Akinyi", EPOSTALAR[0], "staff", SUBE);
  const tuzla = await kisi("Ayşe", EPOSTALAR[1], "staff", "tuzla");
  const mudur = await kisi("Wanjiru", EPOSTALAR[2], "manager", SUBE);
  // Ürünler müdürün ekranı (personeli proxy ana ekranına götürür): kafede de müdür açar
  const tuzlaMudur = await kisi("Elif", EPOSTALAR[3], "manager", "tuzla");
  const satirlar = URUNLER.map((barkod, i) => ({ branch_id: SUBE, ad: ["Bath towel Grey", "Cushion cover Beige", "Table runner Blue"][i], barkod, kategori_yolu: "Living > Textiles", satis_birimi: "adet", fiyat: 1_500_00 + i }));
  satirlar.push({ branch_id: SUBE, ad: "Curtain fabric", barkod: KESIRLI, kategori_yolu: "Living > Textiles", satis_birimi: "metre", fiyat: 900_00 });
  for (const [barkod, ad] of [
    [ADET, "Bath mat Green"],
    [KENAR, "Shelf label Red"],
    [BANT, "Soap dish White"],
    [DURAK, "Candle Ivory"],
  ] as const)
    satirlar.push({ branch_id: SUBE, ad, barkod, kategori_yolu: "Living > Bath", satis_birimi: "adet", fiyat: 700_00 });
  await sql`INSERT INTO perakende_urunler ${sql(satirlar)}`;
  await sql`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat, aktif, arsivlendi_at)
            VALUES (${SUBE}, 'Old vase', ${ARSIV}, 'Living > Decor', 'adet', 500000, false, now())`;
  return { personel, tuzla, mudur, tuzlaMudur };
}

// ── Tarayıcıda ──────────────────────────────────────────────────────────────────────────────────────────────────

const DOKUNMATIK = (w: number, h: number) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB" });

/** Ekrandaki istekler: WebAssembly ve okuyucunun (zxing) kodu */
interface Istekler {
  wasm: { url: string; status: number; tur: string }[];
  betikler: string[];
}

async function duzen(sayfa: Sayfa, ad: string): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  const kucuk: string[] = [];
  for (const o of await sayfa.$$("[data-kamera-dugmesi], [data-kamera-penceresi][open] button")) {
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 44 || k.width < 44)) kucuk.push(`${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(kucuk.length === 0, `${ad}: kamera düğmesi ve penceredeki düğmeler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: false });
}

/** Açık akışların hepsi durdu mu (izler "ended") */
const akislarDurdu = (sayfa: Sayfa) => sayfa.evaluate(() => window.__kamera!.akislar.every((a) => a.getTracks().every((t) => t.readyState === "ended")));
const pencereDurumu = (sayfa: Sayfa) => sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.getAttribute("data-durum") ?? null);
const satirSayisi = (sayfa: Sayfa, kod: string) => sayfa.evaluate((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length, kod);

async function pencereyiAc(sayfa: Sayfa): Promise<void> {
  await sayfa.click("[data-kamera-dugmesi]");
  try {
    await sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
  } catch (e) {
    const p = await sayfa.evaluate(() => {
      const d = document.querySelector("[data-kamera-penceresi]");
      return d ? `durum ${d.getAttribute("data-durum")}, hata ${d.getAttribute("data-hata")}, algılayıcı ${d.getAttribute("data-algilayici")}` : "pencere yok";
    });
    throw new Error(`Kamera penceresi açılmadı (${p})`, { cause: e });
  }
}

/** Kod kameraya gösterilir, pencerenin son okuduğu o kod olana dek beklenir */
async function goster(sayfa: Sayfa, kod: string | null): Promise<void> {
  await sayfa.evaluate((k) => {
    window.__kamera!.kodlar = [];
    window.__kamera!.kod = k;
  }, kod);
  if (kod) await sayfa.waitForFunction((k) => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") === k, kod, { timeout: 15_000 });
}

/** Birden çok kod ya da kenardaki kod gösterilir (beklemeden) */
const kodlariGoster = (sayfa: Sayfa, kodlar: { kod: string; yer: KodYeri }[]) =>
  sayfa.evaluate((l) => {
    window.__kamera!.kod = null;
    window.__kamera!.kodlar = l;
  }, kodlar);
const sonKod = (sayfa: Sayfa) => sayfa.evaluate(() => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") ?? "");
/** Penceredeki etkin satır: anahtarı, adedi, metni ve işareti */
const etkinSatir = (sayfa: Sayfa) =>
  sayfa.evaluate(() => {
    const e = document.querySelector("[data-kamera-penceresi] [data-kamera-satiri][data-etkin]");
    return e ? { anahtar: e.getAttribute("data-kamera-satiri") ?? "", adet: e.getAttribute("data-adet"), metin: e.textContent ?? "", isaret: e.querySelector("[data-isaret]")?.getAttribute("data-isaret") ?? null } : null;
  });
/** Etkin satırın adedi beklenene dönene dek */
const adetBekle = (sayfa: Sayfa, adet: number) =>
  sayfa.waitForFunction((n) => document.querySelector("[data-kamera-penceresi] [data-kamera-satiri][data-etkin]")?.getAttribute("data-adet") === String(n), adet, { timeout: 5_000 }).then(
    () => true,
    () => false,
  );
const etkinTikla = (sayfa: Sayfa, dugme: string) => sayfa.click(`[data-kamera-penceresi] [data-kamera-satiri][data-etkin] ${dugme}`);

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
    process.exit(2);
  }
  type Playwright = { chromium: { launch(o?: Record<string, unknown>): Promise<Tarayici> } };
  let pw: Playwright | null = null;
  const yukleyiciler = [yukle, ...(process.env.NODE_PATH ?? "").split(":").filter(Boolean).map((d) => createRequire(join(d, "x.js")))];
  for (const y of yukleyiciler) {
    for (const ad of ["playwright", "playwright-core"]) {
      try {
        pw = y(ad) as Playwright;
        break;
      } catch {
        // sonraki
      }
    }
    if (pw) break;
  }
  if (!pw) {
    console.error("Playwright bulunamadı: NODE_PATH'e Playwright'ın (playwright ya da playwright-core) kurulu olduğu node_modules'ü verin.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });

  // Oturum imzası: sunucuyla aynı (rastgele, yazdırılmaz) anahtar
  const AUTH_SECRET = randomBytes(36).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", DATABASE_URL: DB_URL });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const b = await import("../src/server/perakende/stok-belgesi");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { DATABASE_URL: DB_URL, AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const acilis = CHROME ? { executablePath: CHROME } : {};
  let tarayici: Tarayici;
  try {
    tarayici = await pw.chromium.launch(acilis);
  } catch (e) {
    if (CHROME) throw e;
    // Playwright'ın Chromium'u indirilmemiş: kurulu Google Chrome
    tarayici = await pw.chromium.launch({ ...acilis, channel: "chrome" });
  }
  const baglamlar: Baglam[] = [];

  /** Kişinin oturumu, sahte kamera ve istek kaydı */
  const oturumlu = async (k: Kisi, o: Record<string, unknown>): Promise<{ sayfa: Sayfa; istekler: Istekler; baglam: Baglam }> => {
    const baglam = await tarayici.newContext(o);
    baglamlar.push(baglam);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    const sayfa = await baglam.newPage();
    sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    sayfa.on("console", (m) => {
      if (m.type() === "error") console.log(`  [konsol] ${m.text().slice(0, 300)}`);
    });
    // Metin olarak: tsx (esbuild) iç işlevlere ad yardımcısı (__name) ekler, sayfada o yardımcı yok
    await sayfa.addInitScript(`var __name = (f) => f; window.__yerelKalsin = ${YEREL_KALSIN}; (${sahteKamera.toString()})();`);
    const istekler: Istekler = { wasm: [], betikler: [] };
    sayfa.on("response", (r) => {
      if (/\.wasm(\?|$)/.test(r.url())) istekler.wasm.push({ url: r.url(), status: r.status(), tur: r.headers()["content-type"] ?? "" });
      if (r.request().resourceType() === "script") istekler.betikler.push(r.url());
    });
    return { sayfa, istekler, baglam };
  };
  /** Betiklerden okuyucunun (zxing) kodunu taşıyanlar */
  const zxingBetikleri = async (sayfa: Sayfa, betikler: string[]) =>
    sayfa.evaluate(async (l) => {
      const out: string[] = [];
      for (const u of l) {
        const t = await fetch(u).then((r) => r.text(), () => "");
        if (/zxing/i.test(t)) out.push(new URL(u).pathname);
      }
      return out;
    }, betikler);

  try {
    console.log("Veri: mağaza (KES, İngilizce), üç ürün, sayım; Tuzla (kafe)");
    const { personel, tuzla, mudur, tuzlaMudur } = await hazirla(sql);
    const stokKisi = { id: personel.id, name: personel.name, role: personel.role, branchId: personel.branchId };
    const sayim = (await b.belgeAc(stokKisi, SUBE, { tur: "sayim", kapsam: "tam" })).id;
    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}, sayım #${sayim}`);

    // 1. Sayım, 320 px dokunmatik
    console.log("1. Sayım (personel, 320 px): kamerayla okutma");
    const p = await oturumlu(personel, DOKUNMATIK(320, 640));
    const yanit = await p.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
    const basliklar = yanit?.headers() ?? {};
    const politika = basliklar["content-security-policy"] ?? "";
    denetle(!basliklar["content-security-policy-report-only"] && /default-src 'self'/.test(politika), "politika uygulanan kipte (CSP_ENFORCE=1 ile derlendi)");
    denetle(/script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(politika) && !/'unsafe-eval'/.test(politika), "sayım sayfasının başlığında yalnız 'wasm-unsafe-eval' eki");
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const yerel = await p.sayfa.evaluate(() => "BarcodeDetector" in window);
    console.log(`  (yerel BarcodeDetector: ${yerel ? "var" : "yok"})`);
    denetle(p.istekler.wasm.length === 0, "ilk yükte WebAssembly istenmez");
    const ilkBetikler = [...p.istekler.betikler];
    denetle((await zxingBetikleri(p.sayfa, ilkBetikler)).length === 0, `ilk yükte okuyucunun kodu yok (${ilkBetikler.length} betik)`);
    await duzen(p.sayfa, "Sayım 320 px");
    await ekran(p.sayfa, "sayim-320");
    await pencereyiAc(p.sayfa);
    const algilayici = await p.sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.getAttribute("data-algilayici"));
    denetle(algilayici === (yerel ? "yerel" : "dolgu"), `algılayıcı: ${algilayici}`);
    const istek = await p.sayfa.evaluate(() => window.__kamera!.istekler[0]);
    denetle(JSON.stringify(istek?.video).includes('"facingMode":{"ideal":"environment"}') && istek?.audio === false, "arka kamera istendi, ses istenmedi");
    await goster(p.sayfa, URUNLER[0]);
    if (!yerel) {
      const w = p.istekler.wasm;
      denetle(w.length === 1 && new URL(w[0].url).origin === BASE && new URL(w[0].url).pathname === WASM_YOLU && w[0].status === 200, `WebAssembly panelin kökeninden (${w.map((x) => `${new URL(x.url).pathname} ${x.status}`).join(", ")})`);
      denetle(w[0]?.tur.startsWith("application/wasm"), `WebAssembly türü application/wasm (${w[0]?.tur})`);
      const yeni = await zxingBetikleri(p.sayfa, p.istekler.betikler.filter((u) => !ilkBetikler.includes(u)));
      denetle(yeni.length >= 1, `okuyucunun kodu kamera açılınca yüklendi (${yeni.join(", ")})`);
    }
    await p.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 1, URUNLER[0], { timeout: 10_000 });
    denetle(true, "kod okundu, okutma sayıma düştü");
    denetle((await p.sayfa.evaluate(() => window.__kamera!.titresim)).includes(40), "okutmanın titreşimi (aynı geri bildirim)");
    await ekran(p.sayfa, "kamera-320");
    await duzen(p.sayfa, "Kamera penceresi 320 px");
    await uyu(3_000);
    denetle((await satirSayisi(p.sayfa, URUNLER[0])) === 1, "kod 3 sn karede kaldı: bir kez sayıldı (susturma)");
    await goster(p.sayfa, null);
    await uyu(2_000);
    await goster(p.sayfa, URUNLER[0]);
    await p.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 2, URUNLER[0], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(p.sayfa, URUNLER[0])) === 2, "çekilip yeniden gösterilen ürün yeniden sayıldı (art arda okutma)");
    await goster(p.sayfa, URUNLER[1]);
    await p.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 1, URUNLER[1], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(p.sayfa, URUNLER[1])) === 1, "başka kod da sayıldı; pencere açık kaldı");
    denetle((await pencereDurumu(p.sayfa)) === "canli", "pencere okutmadan sonra açık");
    // Sayımın reddettiği ürün (metreyle satılır): ret pencerede görünür (ekranın uyarısı pencerenin arkasında kalırdı)
    const titresimOnce = (await p.sayfa.evaluate(() => window.__kamera!.titresim)).length;
    await goster(p.sayfa, KESIRLI);
    const ret = await p.sayfa.evaluate(() => {
      const e = document.querySelector("[data-kamera-son]");
      return { tur: e?.getAttribute("data-kamera-son"), metin: e?.textContent ?? "" };
    });
    denetle(ret.tur === "okunamadi" && /Curtain fabric isn't counted in units/.test(ret.metin), `sayımın reti pencerede uyarı olarak (${ret.tur}: ${ret.metin})`);
    const yeniTitresim = (await p.sayfa.evaluate(() => window.__kamera!.titresim)).slice(titresimOnce);
    denetle(yeniTitresim.length === 1 && JSON.stringify(yeniTitresim[0]) === JSON.stringify([120, 80, 120]), `retle hata titreşimi, başarı değil (${JSON.stringify(yeniTitresim)})`);
    denetle((await satirSayisi(p.sayfa, KESIRLI)) === 0, "reddedilen ürün sayıma düşmedi");
    await bekle(async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${sayim}`)[0].n) >= 3, 30_000, "okutmalar yazılmadı").catch(() => {});
    const yazilan = await sql<{ barkod: string; n: string }[]>`SELECT barkod, count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${sayim} GROUP BY barkod ORDER BY barkod`;
    denetle(JSON.stringify(yazilan.map((x) => [x.barkod, Number(x.n)])) === JSON.stringify([[URUNLER[0], 2], [URUNLER[1], 1]]), `veritabanında okutmalar (${yazilan.map((x) => `${x.barkod}×${x.n}`).join(", ")})`);
    denetle((await p.sayfa.evaluate(() => window.__kamera!.ihlaller)).length === 0, `içerik güvenliği ihlali yok (${(await p.sayfa.evaluate(() => window.__kamera!.ihlaller)).join("; ")})`);

    // 2. Kapanış ve akışın durması
    console.log("2. Esc, Kapat, sekme gizlenince ve sayfadan çıkınca kamera durur");
    await goster(p.sayfa, null);
    await p.sayfa.keyboard.press("Escape");
    await p.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === null && (await akislarDurdu(p.sayfa)), "Esc pencereyi kapattı, kamera akışı durdu");
    denetle(await p.sayfa.evaluate(() => document.activeElement?.hasAttribute("data-barkod-kutusu") ?? false), "odak okutma kutusuna döndü");
    await pencereyiAc(p.sayfa);
    await p.sayfa.click("[data-kamera-kapat]");
    await p.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === null && (await akislarDurdu(p.sayfa)), "Kapat pencereyi kapattı, kamera akışı durdu");
    await pencereyiAc(p.sayfa);
    const akisSayisi = await p.sayfa.evaluate(() => window.__kamera!.akislar.length);
    await p.sayfa.evaluate(() => {
      window.__kamera!.gizli = true;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await p.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='duraklatildi']", { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === "duraklatildi" && (await akislarDurdu(p.sayfa)), "sekme gizlenince kamera durdu");
    await p.sayfa.evaluate(() => {
      window.__kamera!.gizli = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await p.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 10_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === "canli" && (await p.sayfa.evaluate(() => window.__kamera!.akislar.length)) === akisSayisi + 1, "sekmeye dönünce kamera yeniden açıldı");
    await goster(p.sayfa, URUNLER[2]);
    denetle((await satirSayisi(p.sayfa, URUNLER[2])) >= 1, "dönüşten sonra okutma sayıldı");
    // Sayfadan çıkış: Next'in bağlantısı (yumuşak geçiş), pencere açıkken; bileşen kalkar
    await p.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), SAYIM_YOLU);
    await p.sayfa.waitForURL(/\/panel\/magaza\/sayim$/, { timeout: 15_000 });
    await bekle(() => akislarDurdu(p.sayfa), 5_000, "akış durmadı").catch(() => {});
    // Next önceki sayfayı gizli saklar (<Activity>): DOM kalabilir, ama açık modal pencere kalmamalı (yeni sayfa tıklanabilsin)
    await bekle(async () => !(await p.sayfa.evaluate(() => !!document.querySelector("dialog:modal"))), 5_000, "modal pencere kaldı").catch(() => {});
    denetle(await akislarDurdu(p.sayfa), "sayfadan çıkınca (sayfa gizlendi ya da kalktı) kamera akışı durdu");
    denetle(!(await p.sayfa.evaluate(() => !!document.querySelector("dialog:modal"))), "yeni sayfada açık kamera penceresi kalmadı (sayfa tıklanabilir)");
    // Sayımlar listesi akışla gelir: bağlantı çizilmeden tıklanmasın
    await p.sayfa.waitForSelector(`main a[href="${SAYIM_YOLU}/${sayim}"]`, { timeout: 15_000 });
    await p.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), `${SAYIM_YOLU}/${sayim}`);
    await p.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 15_000 });
    await p.sayfa.waitForSelector("[data-kamera-dugmesi]", { timeout: 15_000 });
    await uyu(500);
    denetle((await p.sayfa.evaluate(() => !!document.querySelector("dialog:modal"))) === false && (await akislarDurdu(p.sayfa)), "sayıma geri dönünce kamera kendiliğinden açılmadı");

    // 3. Yumuşak geçişle gelinen sayfa: belge WebAssembly'ye izin vermiyor → bir kez yenilenir
    console.log("3. Sayımlar'dan yumuşak geçiş: sayfa bir kez yenilenir, kamera kendiliğinden açılır");
    const y = await oturumlu(personel, DOKUNMATIK(320, 640));
    const liste = await y.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    denetle(!/wasm-unsafe-eval/.test(liste?.headers()["content-security-policy"] ?? ""), "Sayımlar'ın başlığında WebAssembly izni yok");
    await y.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), `${SAYIM_YOLU}/${sayim}`);
    await y.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 15_000 });
    await y.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const yeniden = y.sayfa.waitForEvent("load", { timeout: 20_000 }).then(
      () => true,
      () => false,
    );
    await y.sayfa.click("[data-kamera-dugmesi]");
    const yenilendi = await yeniden;
    denetle(yenilendi || yerel, `belge yeniden yüklendi${yerel ? " (yerel algılayıcı: gerekmez)" : ""}`);
    if (yenilendi) {
      // Yeniden yüklenen sayfada ses kilitli: pencere kendiliğinden açılır, kamera dokunuşla başlar (dokunuş sesi açar)
      await y.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='dokunus']", { timeout: 30_000 }).catch(() => {});
      denetle((await pencereDurumu(y.sayfa)) === "dokunus" && (await y.sayfa.evaluate(() => window.__kamera!.istekler.length)) === 0, "pencere kendiliğinden açıldı, kamera dokunuşu bekliyor");
      await duzen(y.sayfa, "Kamerayı başlat 320 px");
      await y.sayfa.click("[data-kamera-baslat]");
    }
    await y.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 }).catch(() => {});
    denetle((await pencereDurumu(y.sayfa)) === "canli", "kamera açıldı");
    const once = await satirSayisi(y.sayfa, URUNLER[1]);
    await goster(y.sayfa, URUNLER[1]);
    await y.sayfa.waitForFunction(([k, n]) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length > Number(n), [URUNLER[1], once], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(y.sayfa, URUNLER[1])) > once, "yenilenen sayfada okutma sayıldı");
    denetle((await y.sayfa.evaluate(() => window.__kamera!.ihlaller)).length === 0, "içerik güvenliği ihlali yok (izinsiz belgede WebAssembly istenmedi)");
    denetle(y.istekler.wasm.every((w) => w.status === 200 || w.status === 304), "WebAssembly isteği yalnız yenilenen belgeden");

    // 3b. Ağ kesik: pencerenin parçası ve WebAssembly inmezse
    console.log("3b. Ağ kesik: pencerenin parçası ya da WebAssembly inmezse sayfa yaşar, kamera bırakılır");
    const n = await oturumlu(personel, DOKUNMATIK(320, 640));
    await n.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
    await n.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await n.sayfa.route(/\/_next\/static\/chunks\//, (r) => r.abort());
    await n.sayfa.click("[data-kamera-dugmesi]");
    await n.sayfa.waitForSelector("[data-kamera-penceresi][data-hata='yuklenemedi']", { timeout: 15_000 }).catch(() => {});
    denetle(await n.sayfa.evaluate(() => !!document.querySelector("[data-kamera-penceresi][data-hata='yuklenemedi']") && !!document.querySelector("[data-sayim-ekrani]")), "pencerenin parçası inmedi: sayım ekranı yerinde, pencerede 'yüklenemedi'");
    await duzen(n.sayfa, "Yüklenemedi 320 px");
    await n.sayfa.keyboard.press("Escape");
    await n.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(n.sayfa)) === null && (await n.sayfa.evaluate(() => !!document.querySelector("[data-sayim-ekrani]"))), "uyarı kapandı, sayım ekranı kullanılabilir");
    if (!yerel) {
      // Parça iner ama WebAssembly inmez; izin istemi 2,5 sn açık (getUserMedia geç döner)
      const w = await oturumlu(personel, DOKUNMATIK(320, 640));
      await w.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
      await w.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await w.sayfa.route(/\.wasm(\?|$)/, (r) => r.abort());
      await w.sayfa.evaluate(() => void (window.__kamera!.gecikme = 2_500));
      await w.sayfa.click("[data-kamera-dugmesi]");
      await w.sayfa.waitForSelector("[data-kamera-penceresi][data-hata='yuklenemedi']", { timeout: 15_000 }).catch(() => {});
      await bekle(async () => (await w.sayfa.evaluate(() => window.__kamera!.akislar.length)) > 0, 10_000, "kamera akışı gelmedi").catch(() => {});
      await uyu(1_000);
      const d = await w.sayfa.evaluate(() => {
        const e = document.querySelector("[data-kamera-penceresi]");
        return { durum: e?.getAttribute("data-durum"), hata: e?.getAttribute("data-hata"), yeniden: !!e?.querySelector("[role=alert] button") };
      });
      denetle(d.durum === "hata" && d.hata === "yuklenemedi" && d.yeniden, `WebAssembly inmedi: pencere hatada ve "Yeniden dene"de kaldı (${JSON.stringify(d)})`);
      denetle((await w.sayfa.evaluate(() => window.__kamera!.akislar.length)) === 1 && (await akislarDurdu(w.sayfa)), "izin istemi açıkken gelen kamera akışı bırakıldı (ışık söner)");
    }

    // 4. Ürün bul, 768 px dokunmatik
    console.log("4. Ürün bul (768 px): okutulan ürünün kartı");
    const u = await oturumlu(personel, DOKUNMATIK(768, 1024));
    const ub = await u.sayfa.goto(`${BASE}${URUN_BUL_YOLU}`, { waitUntil: "networkidle" });
    denetle(/'wasm-unsafe-eval'/.test(ub?.headers()["content-security-policy"] ?? ""), "Ürün bul'un başlığında WebAssembly izni");
    await duzen(u.sayfa, "Ürün bul 768 px");
    await pencereyiAc(u.sayfa);
    await duzen(u.sayfa, "Kamera penceresi 768 px");
    // Tek seferlik: bulunan ürünle pencere kendiliğinden kapanır (Esc gerekmez), kart görünür alanda
    await kodlariGoster(u.sayfa, [{ kod: URUNLER[2], yer: "orta" }]);
    await u.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 15_000 }).catch(() => {});
    denetle((await pencereDurumu(u.sayfa)) === null, "bulunan ürünle pencere kendiliğinden kapandı");
    await u.sayfa.waitForSelector("[data-urun-karti]", { timeout: 10_000 }).catch(() => {});
    await uyu(300);
    const kart = await u.sayfa.evaluate(() => {
      const e = document.querySelector("[data-urun-karti]");
      const r = e?.getBoundingClientRect();
      return { metin: e?.textContent ?? "", gorunur: !!r && r.top < innerHeight && r.bottom > 0 };
    });
    denetle(kart.metin.includes("Table runner Blue") && kart.gorunur, `okutulan ürünün kartı ekranda ve görünür alanda (${kart.gorunur})`);
    denetle(await akislarDurdu(u.sayfa), "kapanınca akış durdu");
    await goster(u.sayfa, null);
    await ekran(u.sayfa, "urun-bul-768");

    // 5. Masaüstü 1280 px
    console.log("5. Masaüstü (1280 px)");
    const d = await oturumlu(personel, { viewport: { width: 1280, height: 900 }, locale: "en-GB" });
    await d.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
    await d.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const yazi = await d.sayfa.evaluate(() => (document.querySelector("[data-kamera-dugmesi]") as HTMLElement | null)?.innerText.trim() ?? "");
    denetle(yazi === "Scan with camera", `düğme şubenin dilinde yazılı ("${yazi}")`);
    await duzen(d.sayfa, "Sayım 1280 px");
    await pencereyiAc(d.sayfa);
    await duzen(d.sayfa, "Kamera penceresi 1280 px");
    const onceD = await satirSayisi(d.sayfa, URUNLER[2]);
    await goster(d.sayfa, URUNLER[2]);
    await d.sayfa.waitForFunction(([k, n]) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length > Number(n), [URUNLER[2], onceD], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(d.sayfa, URUNLER[2])) > onceD, "masaüstünde okutma sayıldı");
    await ekran(d.sayfa, "kamera-1280");
    const metin = await d.sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.textContent ?? "");
    denetle(!/[çğışöüÇĞİŞÖÜ]/.test(metin) && metin.includes("Close"), "pencere şubenin dilinde (İngilizce)");

    // 6. Kafe
    console.log("6. Kafe (Tuzla, 320 px): düğme, okuyucu ve WebAssembly yok");
    const t = await oturumlu(tuzla, DOKUNMATIK(320, 640));
    for (const yol of ["/panel", URUN_BUL_YOLU]) {
      const r = await t.sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
      const h = r?.headers()["content-security-policy"] ?? "";
      if (yol === "/panel") denetle(h.length > 0 && !/wasm/.test(h), "Tuzla'nın Genel bakış başlığında WebAssembly izni yok");
      else {
        // İzin yola bağlı (derlemede kurulur, şubeye bakmaz): kafede de bu adresin başlığında var; sayfa yalnız kapıyı gösterir
        denetle(/script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(h), "Tuzla'nın Ürün bul adresinin başlığında WebAssembly izni var (yola bağlı; beklenen)");
        const kapi = await t.sayfa.evaluate(() => document.querySelector("main")?.textContent ?? "");
        denetle(kapi.includes("Bu şube kafe"), "Tuzla'da Ürün bul yalnız kapıyı gösterir (kod yüklenmez; aşağıda)");
      }
      denetle((await t.sayfa.evaluate(() => document.querySelectorAll("[data-kamera-dugmesi], [data-barkod-kutusu]").length)) === 0, `Tuzla ${yol}: kamera düğmesi ve okutma kutusu yok`);
    }
    denetle(t.istekler.wasm.length === 0, "Tuzla: WebAssembly istenmedi");
    denetle((await zxingBetikleri(t.sayfa, t.istekler.betikler)).length === 0, `Tuzla: okuyucunun kodu yüklenmedi (${t.istekler.betikler.length} betik)`);
    await duzen(t.sayfa, "Tuzla 320 px");

    // ── Telefonla okutma ─────────────────────────────────────────────────────────────────────────────────────────
    /** Bölüm: hata (beklenen olmadı) denetim olarak düşer, sonraki bölüm sürer */
    const bolum = async (ad: string, f: () => Promise<void>) => {
      console.log(ad);
      try {
        await f();
      } catch (e) {
        denetle(false, `${ad}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    type Olay = { adet: number; geri: string | null };
    const olaylar = (barkod: string) => sql<Olay[]>`SELECT adet, geri_alinan AS geri FROM magaza_stok_okutmalari WHERE belge_id = ${sayim} AND barkod = ${barkod}`;
    const toplam = (l: Olay[]) => l.reduce((t, o) => t + o.adet, 0);
    /** Veritabanında koşul tutana dek (gönderim sırası ve kuyruk) */
    const dbBekle = (barkod: string, kosul: (l: Olay[]) => boolean, ms = 30_000) =>
      bekle(async () => kosul(await olaylar(barkod)), ms, "veritabanı").then(
        () => true,
        () => false,
      );
    const yaz = async (barkod: string) => (await olaylar(barkod)).map((o) => `${o.adet}${o.geri ? "↩" : ""}`).join(" ");
    const titresimler = (sayfa: Sayfa) => sayfa.evaluate(() => window.__kamera!.titresim);
    const pencereMetni = (sayfa: Sayfa) => sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.textContent ?? "");
    const sonuc = (sayfa: Sayfa) =>
      sayfa.evaluate(() => {
        const e = document.querySelector("[data-kamera-son]");
        return { tur: e?.getAttribute("data-kamera-son") ?? "", metin: e?.textContent ?? "" };
      });
    const kapat = async (sayfa: Sayfa) => {
      await sayfa.click("[data-kamera-kapat]");
      await sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 });
    };
    const tuslar = async (sayfa: Sayfa, tuslar: string[]) => {
      await etkinTikla(sayfa, "[data-kamera-adet]");
      await sayfa.waitForSelector("[data-kamera-tuslari]", { timeout: 5_000 });
      for (const t of tuslar) await sayfa.click(`[data-kamera-tuslari] [data-tus='${t}']`);
    };

    const a = await oturumlu(personel, DOKUNMATIK(320, 640));
    await bolum("7. Liste (personel, 320 px): ürünün satırı adıyla ve adediyle", async () => {
      await a.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
      await a.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await pencereyiAc(a.sayfa);
      await goster(a.sayfa, ADET);
      await adetBekle(a.sayfa, 1);
      const s = await etkinSatir(a.sayfa);
      denetle(s?.adet === "1" && s.metin.includes("Bath mat Green") && s.metin.includes("Total"), `okutulan ürün pencerenin listesinde, adıyla ve adet 1 (${s?.adet}: ${s?.metin})`);
      denetle((await sonuc(a.sayfa)).metin.includes("Bath mat Green, quantity 1"), "sonuç satırı ürünün adı ve adediyle");
      await goster(a.sayfa, null);
      await ekran(a.sayfa, "liste-320");
    });

    await bolum("8. Adet: artı, eksi, tuş takımı ve bağlantı kesikken", async () => {
      await etkinTikla(a.sayfa, "[data-kamera-artir]");
      await adetBekle(a.sayfa, 2);
      await etkinTikla(a.sayfa, "[data-kamera-artir]");
      denetle(await adetBekle(a.sayfa, 3), "artı iki kez: satır 3");
      denetle(await dbBekle(ADET, (l) => l.length === 3 && toplam(l) === 3), `veritabanında üç olay, toplam 3 (${await yaz(ADET)})`);
      await etkinTikla(a.sayfa, "[data-kamera-azalt]");
      denetle(await adetBekle(a.sayfa, 2), "eksi: satır 2");
      denetle(await dbBekle(ADET, (l) => l.length === 4 && toplam(l) === 2 && l.filter((o) => o.adet < 0 && o.geri).length === 1), `veritabanında bir geri alma, toplam 2 (${await yaz(ADET)})`);
      await etkinTikla(a.sayfa, "[data-kamera-adet]");
      await a.sayfa.waitForSelector("[data-kamera-tuslari]", { timeout: 5_000 });
      await duzen(a.sayfa, "Tuş takımı 320 px");
      await ekran(a.sayfa, "tuslar-320");
      for (const t of ["1", "2", "tamam"]) await a.sayfa.click(`[data-kamera-tuslari] [data-tus='${t}']`);
      denetle(await adetBekle(a.sayfa, 12), "tuş takımında 12: satır 12");
      denetle(await dbBekle(ADET, (l) => l.length === 5 && toplam(l) === 12 && l.filter((o) => o.adet === 10 && !o.geri).length === 1), `veritabanında 10'luk tek yeni olay, toplam 12 (${await yaz(ADET)})`);
      await tuslar(a.sayfa, ["0", "tamam"]);
      denetle(await adetBekle(a.sayfa, 0), "tuş takımında 0: satır 0");
      const s = await etkinSatir(a.sayfa);
      const cizik = await a.sayfa.evaluate(() => !!document.querySelector("[data-kamera-penceresi] [data-kamera-satiri][data-etkin] .line-through"));
      denetle(cizik && !!s?.metin.includes("Undone"), `satır üstü çizili ve "Undone" (${s?.metin})`);
      denetle(await dbBekle(ADET, (l) => toplam(l) === 0 && l.filter((o) => o.adet < 0).length === 4), `veritabanında toplam 0, bütün okutmalar geri alındı (${await yaz(ADET)})`);
      // Bağlantı kesik: olaylar telefonda bekler, bağlantı gelince gider
      await a.baglam.setOffline(true);
      await uyu(300);
      for (let n = 1; n <= 3; n++) {
        await etkinTikla(a.sayfa, "[data-kamera-artir]");
        await adetBekle(a.sayfa, n);
      }
      await uyu(500);
      const kesik = await a.sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi] footer")?.textContent ?? "");
      const isaret = (await etkinSatir(a.sayfa))?.isaret;
      denetle(/3 scans waiting to send/.test(kesik) && /Offline/.test(kesik) && isaret === "bekliyor", `bağlantı kesik: bekleyenler ve "Offline" yazar, satır bekliyor (${kesik}; ${isaret})`);
      denetle(toplam(await olaylar(ADET)) === 0, "bağlantı kesikken veritabanına yazılmadı");
      await a.baglam.setOffline(false);
      denetle(await dbBekle(ADET, (l) => toplam(l) === 3 && l.length === 11, 60_000), `bağlantı gelince veritabanında toplam 3 (${await yaz(ADET)})`);
      await a.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi] [data-kamera-satiri][data-etkin] [data-isaret='bekliyor']"), undefined, { timeout: 20_000 }).catch(() => {});
      denetle((await etkinSatir(a.sayfa))?.isaret == null, "gönderilince satırın bekliyor işareti kalktı");
    });

    await bolum("9. Katalogda olmayan barkod: uyarı sesi ve titreşimi, satır işaretli, Undo", async () => {
      const once = (await titresimler(a.sayfa)).length;
      await goster(a.sayfa, BILINMEYEN);
      const r = await sonuc(a.sayfa);
      denetle(r.tur === "uyari" && r.metin.includes(`${BILINMEYEN} isn't in the catalogue. It was counted anyway`), `uyarı: ${r.tur}: ${r.metin}`);
      await uyu(300);
      const yeni = (await titresimler(a.sayfa)).slice(once);
      denetle(JSON.stringify(yeni) === JSON.stringify([[120, 80, 120]]), `hata titreşimi, başarınınki (40) değil (${JSON.stringify(yeni)})`);
      const s = await etkinSatir(a.sayfa);
      denetle(s?.isaret === "bilinmeyen" && s.metin.includes("Unknown barcode"), `satır "Unknown barcode" işaretli (${s?.metin})`);
      denetle(await dbBekle(BILINMEYEN, (l) => toplam(l) === 1), "bilinmeyen barkod yine de yazıldı");
      await goster(a.sayfa, null);
      await etkinTikla(a.sayfa, "[data-kamera-geri-al]");
      denetle(await adetBekle(a.sayfa, 0), "Undo satırı sıfırladı");
      denetle(await dbBekle(BILINMEYEN, (l) => toplam(l) === 0 && l.length === 2), `veritabanında geri alındı (${await yaz(BILINMEYEN)})`);
      await goster(a.sayfa, ARSIV);
      const ar = await sonuc(a.sayfa);
      denetle(ar.tur === "okundu" && (await etkinSatir(a.sayfa))?.metin.includes("Old vase"), `arşivdeki ürün sayımda düz okutma (${ar.tur}: ${ar.metin})`);
      await goster(a.sayfa, null);
    });

    await bolum("10. Okuma bandı: çerçevenin dışındaki kod okunmaz", async () => {
      await kodlariGoster(a.sayfa, [{ kod: KENAR, yer: "ust" }]);
      await uyu(3_000);
      denetle((await sonKod(a.sayfa)) !== KENAR && (await satirSayisi(a.sayfa, KENAR)) === 0, "üst kenardaki kod 3 sn'de okunmadı");
      await kodlariGoster(a.sayfa, [{ kod: BANT, yer: "orta" }]);
      await a.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 1, BANT, { timeout: 10_000 }).catch(() => {});
      denetle((await satirSayisi(a.sayfa, BANT)) === 1, "ortadaki kod okundu");
      await goster(a.sayfa, null);
      await uyu(2_000);
      await kodlariGoster(a.sayfa, [
        { kod: KENAR, yer: "ust" },
        { kod: BANT, yer: "orta" },
      ]);
      await a.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 2, BANT, { timeout: 10_000 }).catch(() => {});
      await uyu(1_500);
      denetle((await satirSayisi(a.sayfa, BANT)) === 2 && (await satirSayisi(a.sayfa, KENAR)) === 0, "ortadaki ve kenardaki kod birlikte: yalnız ortadaki okundu");
      await goster(a.sayfa, null);
      // Bantta iki kod (askı etiketinde iki barkod; koli: EAN ve ITF-14): el kaydıkça ortaya en yakın olan değişir. Yalnız
      // ortadaki okunur; karede duran sayılmış kod öbürü 1,5 sn'den uzun ortada kalsa da yeniden sayılmaz
      await uyu(2_000);
      const bant0 = await satirSayisi(a.sayfa, BANT);
      const kenar0 = await satirSayisi(a.sayfa, KENAR);
      const ikili = (orta: string, alt: string) =>
        kodlariGoster(a.sayfa, [
          { kod: orta, yer: "bantOrta" },
          { kod: alt, yer: "bantAlt" },
        ]);
      const satirBekle = (kod: string, n: number) =>
        a.sayfa.waitForFunction(([k, s]) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === s, [kod, n] as const, { timeout: 10_000 }).catch(() => {});
      const fark = async () => [(await satirSayisi(a.sayfa, BANT)) - bant0, (await satirSayisi(a.sayfa, KENAR)) - kenar0];
      await ikili(BANT, KENAR);
      await satirBekle(BANT, bant0 + 1);
      await uyu(1_500);
      const ilk = await fark();
      denetle(ilk.join(" ") === "1 0", `bantta iki kod: yalnız ortaya yakın olan okundu (${ilk.join(", ")})`);
      await ikili(KENAR, BANT);
      await satirBekle(KENAR, kenar0 + 1);
      await uyu(2_500);
      await ikili(BANT, KENAR);
      await uyu(2_500);
      await ikili(KENAR, BANT);
      await uyu(2_500);
      const son = await fark();
      denetle(son.join(" ") === "1 1", `iki kod bantta yer değiştirdi (her seferinde 2,5 sn): her biri bir kez sayıldı (${son.join(", ")})`);
      await goster(a.sayfa, null);
    });

    await bolum("11. Duraklat ve Sürdür", async () => {
      await uyu(2_000);
      await a.sayfa.click("[data-kamera-duraklat]");
      await a.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='bekletildi']", { timeout: 5_000 });
      denetle((await pencereMetni(a.sayfa)).includes("Scanning is paused. Tap Resume"), "duraklatıldı yazar");
      await kodlariGoster(a.sayfa, [{ kod: DURAK, yer: "orta" }]);
      await uyu(3_000);
      denetle((await satirSayisi(a.sayfa, DURAK)) === 0, "duraklatılmışken yeni kod 3 sn'de okunmadı");
      await a.sayfa.click("[data-kamera-duraklat]");
      await a.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 1, DURAK, { timeout: 10_000 }).catch(() => {});
      denetle((await satirSayisi(a.sayfa, DURAK)) === 1, "Sürdür'le okundu");
      await a.sayfa.click("[data-kamera-duraklat]");
      await a.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='bekletildi']", { timeout: 5_000 });
      await uyu(2_500);
      await a.sayfa.click("[data-kamera-duraklat]");
      await a.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 5_000 });
      await uyu(3_000);
      denetle((await satirSayisi(a.sayfa, DURAK)) === 1, "karedeki kodla Duraklat ve Sürdür: yeniden sayılmadı");
      await goster(a.sayfa, null);
      const akis = await a.sayfa.evaluate(() => window.__kamera!.akislar.length);
      denetle(akis === 1, `okutmalar ve adet değişiklikleri boyunca kamera akışı tek (${akis})`);
      denetle(await a.sayfa.evaluate(() => !document.querySelector("[data-kamera-yakinlik], [data-kamera-fener]")), "yeteneksiz kamerada fener ve yakınlaştırma düğmesi yok");
      denetle((await a.sayfa.evaluate(() => window.__kamera!.ihlaller)).length === 0, "içerik güvenliği ihlali yok");
      await duzen(a.sayfa, "Kamera listesi 320 px");
    });

    await bolum("12. Yakınlaştırma ve fener: kısıtlar birlikte", async () => {
      denetle((await a.sayfa.evaluate(() => window.__kamera!.kilit)).includes("istek"), "kamera canlıyken ekran kilidi istendi");
      await kapat(a.sayfa);
      await uyu(300);
      denetle((await a.sayfa.evaluate(() => window.__kamera!.kilit)).at(-1) === "birak", "kapanınca ekran kilidi bırakıldı");
      await a.sayfa.evaluate(() => void (window.__kamera!.yetenekli = true));
      await pencereyiAc(a.sayfa);
      await a.sayfa.waitForSelector("[data-kamera-yakinlik]", { timeout: 5_000 });
      const adimlar: string[] = [];
      adimlar.push((await a.sayfa.evaluate(() => document.querySelector("[data-kamera-yakinlik]")?.getAttribute("data-kamera-yakinlik"))) ?? "");
      for (let i = 0; i < 3; i++) {
        const once = adimlar.at(-1);
        await a.sayfa.click("[data-kamera-yakinlik]");
        await a.sayfa.waitForFunction((o) => document.querySelector("[data-kamera-yakinlik]")?.getAttribute("data-kamera-yakinlik") !== o, once, { timeout: 5_000 }).catch(() => {});
        adimlar.push((await a.sayfa.evaluate(() => document.querySelector("[data-kamera-yakinlik]")?.getAttribute("data-kamera-yakinlik"))) ?? "");
      }
      denetle(adimlar.join(" ") === "1 2 3 1", `yakınlaştırma 1× → 2× → 3× → 1× (${adimlar.join(" → ")})`);
      await a.sayfa.click("[data-kamera-fener]");
      await uyu(300);
      const kisitlar = await a.sayfa.evaluate(() => window.__kamera!.kisitlar);
      const tam = kisitlar.every((k) => {
        const s = (k.advanced?.[0] ?? {}) as Record<string, unknown>;
        return "torch" in s && "zoom" in s && "focusMode" in s;
      });
      const son = (kisitlar.at(-1)?.advanced?.[0] ?? {}) as Record<string, unknown>;
      denetle(kisitlar.length >= 5 && tam && son.torch === true && son.zoom === 1, `her kısıt kümesinde fener, yakınlık ve odak birlikte (${kisitlar.length} küme; son ${JSON.stringify(son)})`);
      await duzen(a.sayfa, "Yetenekli kamera 320 px");
      await kapat(a.sayfa);
      await a.sayfa.evaluate(() => void (window.__kamera!.yetenekli = false));
    });

    await bolum("13. Ekran açık kalır, boşta kamera kapanır", async () => {
      await a.sayfa.evaluate(() => {
        window.__kameraBostaMs = 3_000;
        window.__kamera!.kilit = [];
      });
      await pencereyiAc(a.sayfa);
      await uyu(300);
      denetle((await a.sayfa.evaluate(() => window.__kamera!.kilit)).join(" ") === "istek", "canlıyken ekran kilidi istendi");
      await a.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='bosta']", { timeout: 15_000 });
      await uyu(300);
      const k = await a.sayfa.evaluate(() => window.__kamera!.kilit);
      denetle((await akislarDurdu(a.sayfa)) && k.at(-1) === "birak" && (await pencereMetni(a.sayfa)).includes("No scans for a while"), `boşta süresi dolunca kamera kapandı, kilit bırakıldı (${k.join(" ")})`);
      await a.sayfa.click("[data-kamera-duraklat]");
      await a.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 10_000 });
      await uyu(300);
      denetle((await a.sayfa.evaluate(() => window.__kamera!.kilit)).at(-1) === "istek", "Sürdür kamerayı açtı, kilit yeniden istendi");
      await a.sayfa.evaluate(() => void delete window.__kameraBostaMs);
      await kapat(a.sayfa);
    });

    await bolum("14. Bu cihazda kamerayla okut", async () => {
      const o = await oturumlu(personel, DOKUNMATIK(320, 640));
      const yol = `${BASE}${SAYIM_YOLU}/${sayim}`;
      await o.sayfa.goto(yol, { waitUntil: "networkidle" });
      await o.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await uyu(500);
      denetle(await o.sayfa.evaluate(() => !document.querySelector("[data-kamera-penceresi]")), "seçenek kapalıyken pencere kendiliğinden açılmadı");
      await pencereyiAc(o.sayfa);
      await o.sayfa.click("[data-kamera-tercih]");
      denetle((await o.sayfa.evaluate(() => localStorage.getItem("laf:barkod-kamera:tercih"))) === "1", "seçenek cihazda saklandı");
      await kapat(o.sayfa);
      // Aynı sekmede az önce dokunuldu: tarayıcı aynı sitede sesi açık tutabilir, o zaman kamera dokunuşsuz başlar
      await o.sayfa.goto(yol, { waitUntil: "networkidle" });
      await o.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='dokunus'], [data-kamera-penceresi][data-durum='canli']", { timeout: 15_000 }).catch(() => {});
      const d = await pencereDurumu(o.sayfa);
      denetle(d === "dokunus" || d === "canli", `yeniden yüklenen sayfada pencere kendiliğinden açıldı (${d}: ses ${d === "canli" ? "açık, kamera başladı" : "kilitli, dokunuş bekliyor"})`);
      await kapat(o.sayfa);
      await uyu(1_500);
      denetle(await o.sayfa.evaluate(() => !document.querySelector("[data-kamera-penceresi]")), "elle kapatılınca bu ziyarette yeniden açılmadı");
      await pencereyiAc(o.sayfa);
      await o.sayfa.click("[data-kamera-tercih]");
      denetle((await o.sayfa.evaluate(() => localStorage.getItem("laf:barkod-kamera:tercih"))) === null, "işaret kaldırıldı");
      await kapat(o.sayfa);
      await o.sayfa.goto(yol, { waitUntil: "networkidle" });
      await uyu(2_000);
      denetle(await o.sayfa.evaluate(() => !document.querySelector("[data-kamera-penceresi]")), "işaret kalkınca pencere kendiliğinden açılmadı");
      // Ses kilitli sekme (telefonda sayfaya ilk geliş gibi): pencere açılır, kamera dokunuşla başlar
      const z = await oturumlu(personel, DOKUNMATIK(320, 640));
      await z.sayfa.addInitScript(SES_KILIDI);
      await z.sayfa.goto(yol, { waitUntil: "networkidle" });
      await z.sayfa.evaluate(() => localStorage.setItem("laf:barkod-kamera:tercih", "1"));
      await z.sayfa.goto(yol, { waitUntil: "networkidle" });
      await z.sayfa.waitForSelector("[data-kamera-penceresi]", { timeout: 15_000 }).catch(() => {});
      await uyu(500);
      const zd = await pencereDurumu(z.sayfa);
      denetle(zd === "dokunus" && (await z.sayfa.evaluate(() => window.__kamera!.istekler.length)) === 0, `ses kilitliyken seçenekle açılan pencere dokunuş bekliyor, kamera istenmedi (${zd})`);
      denetle((await pencereMetni(z.sayfa)).includes("Tap to start the camera and the scan sound"), "dokunuş cümlesi");
      await duzen(z.sayfa, "Seçenekle açılan pencere 320 px");
      await z.sayfa.click("[data-kamera-baslat]");
      await z.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 }).catch(() => {});
      denetle((await pencereDurumu(z.sayfa)) === "canli", "dokunuşla kamera açıldı");
      await kapat(z.sayfa);
    });

    await bolum("15. Ürün bul (tek seferlik, 768 px): bilinmeyen kod, Scan again", async () => {
      await pencereyiAc(u.sayfa);
      const once = (await titresimler(u.sayfa)).length;
      await kodlariGoster(u.sayfa, [{ kod: BILINMEYEN, yer: "orta" }]);
      await u.sayfa.waitForSelector("[data-kamera-penceresi] [data-kamera-son='okunamadi']", { timeout: 15_000 });
      const r = await sonuc(u.sayfa);
      denetle(r.metin.includes("This barcode is not in the catalogue") && r.metin.includes(BILINMEYEN), `bulunamadı: pencere açık, cümle (${r.metin})`);
      await uyu(300);
      denetle(JSON.stringify((await titresimler(u.sayfa)).slice(once)) === JSON.stringify([[120, 80, 120]]), "hata titreşimi");
      const e = await u.sayfa.evaluate(() => ({ yeniden: !!document.querySelector("[data-kamera-eylem='yeniden']"), ekle: !!document.querySelector("[data-kamera-eylem='0']"), durum: document.querySelector("[data-kamera-penceresi]")?.getAttribute("data-durum") }));
      denetle(e.yeniden && !e.ekle && e.durum === "bekletildi", `"Scan again" var, okutma durdu, personelde "Ürün ekle" yok (${JSON.stringify(e)})`);
      await duzen(u.sayfa, "Ürün bul bulunamadı 768 px");
      await ekran(u.sayfa, "urun-bul-yok-768");
      // "Scan again" etiket çerçevede dururken: aynı kod hemen yeniden okunur (ör. bağlantı hatasından sonra "yeniden
      // okutun"); etiketi çerçeveden çekmek gerekmez
      const once2 = (await titresimler(u.sayfa)).length;
      await u.sayfa.click("[data-kamera-eylem='yeniden']");
      const yeniden = await u.sayfa.waitForFunction((n) => window.__kamera!.titresim.length > n, once2, { timeout: 10_000 }).then(
        () => true,
        () => false,
      );
      await u.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='bekletildi']", { timeout: 5_000 }).catch(() => {});
      const r2 = await sonuc(u.sayfa);
      denetle(yeniden && r2.tur === "okunamadi" && r2.metin.includes(BILINMEYEN) && (await pencereDurumu(u.sayfa)) === "bekletildi", `"Scan again" çerçevede duran kodu yeniden okudu, yine bulunamadı (${r2.tur}: ${r2.metin})`);
      await goster(u.sayfa, null);
      await u.sayfa.click("[data-kamera-eylem='yeniden']");
      await u.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 5_000 });
      await kodlariGoster(u.sayfa, [{ kod: URUNLER[1], yer: "orta" }]);
      await u.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 15_000 }).catch(() => {});
      await u.sayfa.waitForFunction(() => document.querySelector("[data-urun-karti]")?.textContent?.includes("Cushion cover Beige"), undefined, { timeout: 10_000 }).catch(() => {});
      denetle((await pencereDurumu(u.sayfa)) === null && (await u.sayfa.evaluate(() => document.querySelector("[data-urun-karti]")?.textContent ?? "")).includes("Cushion cover Beige"), "Scan again sonrası bulunan ürün: pencere kapandı, kart ekranda");
      await goster(u.sayfa, null);
    });

    const r = await oturumlu(mudur, DOKUNMATIK(320, 640));
    await bolum("16. Ürünler (müdür, 320 px): kamerayla ürünü aç, bulunamayanı listede ara", async () => {
      const y = await r.sayfa.goto(`${BASE}${URUNLER_YOLU}`, { waitUntil: "networkidle" });
      denetle(/script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(y?.headers()["content-security-policy"] ?? ""), "Ürünler'in başlığında WebAssembly izni");
      denetle(await r.sayfa.evaluate(() => !!document.querySelector("[data-kamera-dugmesi]")), "arama kutusunun yanında kamera düğmesi");
      await duzen(r.sayfa, "Ürünler 320 px");
      await pencereyiAc(r.sayfa);
      await kodlariGoster(r.sayfa, [{ kod: URUNLER[0], yer: "orta" }]);
      await r.sayfa.waitForURL(/\/panel\/magaza\/urunler\/\d+$/, { timeout: 15_000 });
      denetle(true, `bilinen kod ürünün sayfasını açtı (${new URL(r.sayfa.url()).pathname})`);
      await goster(r.sayfa, null);
      await r.sayfa.goto(`${BASE}${URUNLER_YOLU}`, { waitUntil: "networkidle" });
      await pencereyiAc(r.sayfa);
      await kodlariGoster(r.sayfa, [{ kod: BILINMEYEN, yer: "orta" }]);
      await r.sayfa.waitForSelector("[data-kamera-penceresi] [data-kamera-son='okunamadi']", { timeout: 15_000 });
      const e = await r.sayfa.evaluate(() => ({ metin: document.querySelector("[data-kamera-son]")?.textContent ?? "", eylem: document.querySelector("[data-kamera-eylem='0']")?.textContent ?? "" }));
      denetle(e.metin.includes("This barcode is not in the catalogue") && e.eylem.includes("Search the list"), `bulunamadı: "Search the list" (${e.metin}; ${e.eylem})`);
      await goster(r.sayfa, null);
      await r.sayfa.click("[data-kamera-eylem='0']");
      await r.sayfa.waitForURL(new RegExp(`q=${BILINMEYEN}`), { timeout: 15_000 });
      const kutu = await r.sayfa.evaluate(() => (document.querySelector("input[data-urun-ara]") as HTMLInputElement | null)?.value ?? "");
      denetle(kutu === BILINMEYEN && (await pencereDurumu(r.sayfa)) === null, `pencere kapandı, kod arama kutusunda, liste arandı (${kutu})`);
      // Pencere aramadan vazgeçti (arama çok uzun sürdü ya da pencere kapatıldı): geç gelen yanıt ürünü açmaz
      const liste = /\/panel\/magaza\/urunler(\?[^/]*)?$/;
      let gecikme = 0;
      await r.sayfa.route(liste, async (y) => {
        const q = y.request();
        if (q.method() === "POST" && q.headers()["next-action"] && gecikme) await uyu(gecikme);
        await y.continue().catch(() => {});
      });
      try {
        await r.sayfa.goto(`${BASE}${URUNLER_YOLU}`, { waitUntil: "networkidle" });
        gecikme = KAMERA_ARAMA_EN_UZUN_MS + 2_000;
        await pencereyiAc(r.sayfa);
        await kodlariGoster(r.sayfa, [{ kod: URUNLER[0], yer: "orta" }]);
        await r.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='araniyor']", { timeout: 15_000 });
        await r.sayfa.waitForSelector("[data-kamera-penceresi] [data-kamera-son='okunamadi']", { timeout: KAMERA_ARAMA_EN_UZUN_MS + 5_000 });
        const g = await sonuc(r.sayfa);
        denetle(g.metin.includes("Couldn't look the product up"), `arama uzun sürdü: pencerede arama hatası (${g.metin})`);
        await goster(r.sayfa, null);
        await uyu(4_000);
        denetle(new URL(r.sayfa.url()).pathname === URUNLER_YOLU && (await pencereDurumu(r.sayfa)) === "bekletildi", `geç gelen yanıt ürünü açmadı (${new URL(r.sayfa.url()).pathname})`);
        await kapat(r.sayfa);
        gecikme = 3_000;
        await pencereyiAc(r.sayfa);
        await kodlariGoster(r.sayfa, [{ kod: URUNLER[0], yer: "orta" }]);
        await r.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='araniyor']", { timeout: 15_000 });
        await goster(r.sayfa, null);
        await kapat(r.sayfa);
        await uyu(gecikme + 2_000);
        denetle(new URL(r.sayfa.url()).pathname === URUNLER_YOLU, `arama sürerken pencere kapatıldı: geç gelen yanıt ürünü açmadı (${new URL(r.sayfa.url()).pathname})`);
      } finally {
        gecikme = 0;
        await r.sayfa.unroute(liste);
      }
    });

    await bolum("17. Ürün formu: Barkod alanı kamerayla; yumuşak geçişte önce sorar", async () => {
      const urunSayisi = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM perakende_urunler WHERE branch_id = ${SUBE}`)[0].n);
      const onceSayi = await urunSayisi();
      const y = await r.sayfa.goto(`${BASE}${URUNLER_YOLU}/yeni`, { waitUntil: "networkidle" });
      denetle(/'wasm-unsafe-eval'/.test(y?.headers()["content-security-policy"] ?? ""), "yeni ürünün başlığında WebAssembly izni");
      await duzen(r.sayfa, "Ürün formu 320 px");
      await pencereyiAc(r.sayfa);
      await kodlariGoster(r.sayfa, [{ kod: BILINMEYEN, yer: "orta" }]);
      await r.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 15_000 }).catch(() => {});
      const f = await r.sayfa.evaluate(() => ({ barkod: (document.querySelector("input[name=barkod]") as HTMLInputElement | null)?.value ?? "", bilgi: document.querySelector("[data-okutma-bilgisi]")?.textContent ?? "" }));
      denetle(f.barkod === BILINMEYEN && f.bilgi.includes(BILINMEYEN) && (await pencereDurumu(r.sayfa)) === null, `kod Barkod alanında, cümle altında, pencere kapandı (${f.barkod}; ${f.bilgi})`);
      denetle((await urunSayisi()) === onceSayi, "kayıt yapılmadı");
      await goster(r.sayfa, null);
      if (yerel) return;
      // Başlığı izinsiz belge (içe aktarma) → Ürünler → Yeni ürün, yumuşak geçişle
      const ice = await r.sayfa.goto(`${BASE}${URUNLER_YOLU}/ice-aktar`, { waitUntil: "networkidle" });
      denetle(!/wasm-unsafe-eval/.test(ice?.headers()["content-security-policy"] ?? ""), "içe aktarmanın başlığında WebAssembly izni yok");
      await r.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), URUNLER_YOLU);
      await r.sayfa.waitForURL(/\/panel\/magaza\/urunler$/, { timeout: 15_000 });
      await r.sayfa.waitForSelector("[data-yeni-urun]", { timeout: 15_000 });
      await r.sayfa.evaluate(() => (document.querySelector("[data-yeni-urun]") as HTMLAnchorElement | null)?.click());
      await r.sayfa.waitForURL(/\/panel\/magaza\/urunler\/yeni$/, { timeout: 15_000 });
      await r.sayfa.waitForSelector("input[name=ad]", { timeout: 15_000 });
      await r.sayfa.fill("input[name=ad]", "Draft lamp");
      await r.sayfa.fill("input[name=fiyat]", "1200");
      await r.sayfa.click("[data-kamera-dugmesi]");
      await r.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='onay']", { timeout: 15_000 });
      denetle((await pencereMetni(r.sayfa)).includes("The page will reload once to start the camera"), "yenilemeden önce soruyor");
      await duzen(r.sayfa, "Yenileme sorusu 320 px");
      const yuklendi = r.sayfa.waitForEvent("load", { timeout: 20_000 }).then(
        () => true,
        () => false,
      );
      await r.sayfa.click("[data-kamera-yenile]");
      denetle(await yuklendi, "Reload and start: sayfa yeniden yüklendi");
      await r.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='dokunus']", { timeout: 30_000 }).catch(() => {});
      await r.sayfa.waitForFunction(() => (document.querySelector("input[name=ad]") as HTMLInputElement | null)?.value === "Draft lamp", undefined, { timeout: 5_000 }).catch(() => {});
      const g = await r.sayfa.evaluate(() => ({ ad: (document.querySelector("input[name=ad]") as HTMLInputElement | null)?.value, fiyat: (document.querySelector("input[name=fiyat]") as HTMLInputElement | null)?.value }));
      denetle((await pencereDurumu(r.sayfa)) === "dokunus" && g.ad === "Draft lamp" && g.fiyat === "", `yenilenen formda ad geri geldi, fiyat boş, pencere dokunuş bekliyor (${JSON.stringify(g)})`);
      await r.sayfa.click("[data-kamera-baslat]");
      await r.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
      await kodlariGoster(r.sayfa, [{ kod: BILINMEYEN, yer: "orta" }]);
      await r.sayfa.waitForFunction((k) => (document.querySelector("input[name=barkod]") as HTMLInputElement | null)?.value === k, BILINMEYEN, { timeout: 15_000 }).catch(() => {});
      denetle((await r.sayfa.evaluate(() => (document.querySelector("input[name=barkod]") as HTMLInputElement | null)?.value)) === BILINMEYEN && (await urunSayisi()) === onceSayi, "yenilemeden sonra okutulan kod Barkod alanında, kayıt yok");
      denetle((await r.sayfa.evaluate(() => window.__kamera!.ihlaller)).length === 0, "içerik güvenliği ihlali yok");
    });

    await bolum("18. Tuzla: ürün adreslerinde izin yola bağlı, kamera ve okuyucu yok", async () => {
      const [{ id: urunId }] = await sql<{ id: number }[]>`SELECT id FROM perakende_urunler WHERE branch_id = ${SUBE} AND barkod = ${URUNLER[0]}`;
      const tm = await oturumlu(tuzlaMudur, DOKUNMATIK(320, 640));
      for (const yol of [URUNLER_YOLU, `${URUNLER_YOLU}/yeni`, `${URUNLER_YOLU}/${urunId}`]) {
        const y = await tm.sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
        denetle(new URL(tm.sayfa.url()).pathname === yol && /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(y?.headers()["content-security-policy"] ?? ""), `Tuzla (müdür) ${yol}: başlıkta WebAssembly izni (yola bağlı; beklenen)`);
        const kapi = await tm.sayfa.evaluate(() => document.querySelector("main")?.textContent ?? "");
        denetle(kapi.includes("kafe") && (await tm.sayfa.evaluate(() => document.querySelectorAll("[data-kamera-dugmesi], [data-barkod-kutusu]").length)) === 0, `Tuzla ${yol}: yalnız kapı, kamera düğmesi yok`);
      }
      denetle(tm.istekler.wasm.length === 0, "Tuzla: WebAssembly istenmedi");
      denetle((await zxingBetikleri(tm.sayfa, tm.istekler.betikler)).length === 0, `Tuzla: okuyucunun kodu yüklenmedi (${tm.istekler.betikler.length} betik)`);
      await duzen(tm.sayfa, "Tuzla ürün sayfası 320 px");
    });

    await bolum("19. Depo transferi (personel, 320 px): kamera ve okuyucuyla okutma", async () => {
      const [{ id: depo }] = await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${SUBE}, 'Back room') RETURNING id`;
      const transfer = (await b.belgeAc(stokKisi, SUBE, { tur: "transfer", hedefDepo: depo })).id;
      const yazilan = async (barkod: string) =>
        (await sql<{ adet: number }[]>`SELECT adet FROM magaza_stok_okutmalari WHERE belge_id = ${transfer} AND barkod = ${barkod}`).reduce((n, o) => n + o.adet, 0);
      const yazildi = (barkod: string, adet: number) =>
        bekle(async () => (await yazilan(barkod)) === adet, 30_000, "veritabanı").then(
          () => true,
          () => false,
        );
      const x = await oturumlu(personel, DOKUNMATIK(320, 640));
      const y = await x.sayfa.goto(`${BASE}/panel/magaza/depo-transferi/${transfer}`, { waitUntil: "networkidle" });
      denetle(/script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(y?.headers()["content-security-policy"] ?? ""), "transferin adresinde başlıkta WebAssembly izni");
      await x.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      denetle((await x.sayfa.evaluate(() => document.querySelectorAll("[data-barkod-kutusu]").length)) === 1, "okutma kutusu var");
      denetle((await x.sayfa.evaluate(() => document.querySelector("main")?.textContent ?? "")).includes("Back room"), "başlıkta transferin yeri");
      await duzen(x.sayfa, "Depo transferi 320 px");
      await pencereyiAc(x.sayfa);
      await goster(x.sayfa, URUNLER[0]);
      await adetBekle(x.sayfa, 1);
      denetle((await etkinSatir(x.sayfa))?.metin.includes("Bath towel Grey") === true, "okutulan ürün pencerenin listesinde");
      denetle(await yazildi(URUNLER[0], 1), "kamerayla okutma transfere yazıldı");
      await goster(x.sayfa, BILINMEYEN);
      const r = await sonuc(x.sayfa);
      denetle(r.tur === "uyari" && r.metin.includes("The document can't be completed while this line is on it"), `katalogda olmayan kod: belge cümlesi (${r.tur}: ${r.metin})`);
      await goster(x.sayfa, null);
      await duzen(x.sayfa, "Depo transferinde kamera penceresi 320 px");
      await ekran(x.sayfa, "depo-transferi-kamera-320");
      await kapat(x.sayfa);
      // El terminali ve okuyucu barkodu klavye gibi yazar (tuşlar arası birkaç ms, sonda Enter)
      await x.sayfa.keyboard.type(URUNLER[1], { delay: 5 });
      await x.sayfa.keyboard.press("Enter");
      denetle(await yazildi(URUNLER[1], 1), "okuyucuyla okutma transfere yazıldı");
      denetle((await satirSayisi(x.sayfa, URUNLER[1])) === 1, "okuyucuyla okutulan ürün ekranda satır oldu");
    });
  } finally {
    for (const x of baglamlar) await x.close().catch(() => {});
    await tarayici.close();
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
  }
  if (hatalar.length) {
    console.log(`\n${hatalar.length} denetim düştü:`);
    for (const h of hatalar) console.log(`  - ${h}`);
    process.exit(1);
  }
  console.log("\nBütün denetimler geçti.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
