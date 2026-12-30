import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

import nextConfig from "../next.config";
import { kabuguHazirla, kabukKaydiBul, kabukKaydiSil, kabukKaydiYaz } from "../src/components/magaza/okutma-kabugu-deposu";
import { kabuguSil } from "../src/components/magaza/kabuk-sil";
import { useOkutmaKabugu } from "../src/components/magaza/use-okutma-kabugu";
import { KAMERA_WASM } from "../src/lib/barkod/kamera";
import { KABUK_DEPOSU, KABUK_ISCISI, KABUK_KAPSAMI, KABUK_YOLU, kabukDosyalari, kabukKaydiOf, kabukKaydiOku, kayittanEkran, okutmaSayfasi, type KabukKaydi } from "../src/lib/perakende/okutma-kabugu";
import { okutmaKabuguMetin } from "../src/lib/perakende/okutma-kabugu-metin";

import { sahne, sahteOrtam } from "./helpers/kanca-sahnesi";

const root = process.cwd();
const oku = (f: string) => readFileSync(join(root, f), "utf8");

// ---------------------------------------------------------------- Sahte tarayıcı deposu ve sunucu

/** Cache: adresin yolu anahtardır (`ignoreSearch`), yanıt her okumada kopyalanır */
class SahteDepo {
  readonly m = new Map<string, Response>();
  private anahtar = (u: string | URL | Request) => new URL(u instanceof Request ? u.url : String(u), "https://panel.test").pathname;
  async match(u: string | URL | Request) {
    return this.m.get(this.anahtar(u))?.clone();
  }
  async put(u: string | URL | Request, r: Response) {
    this.m.set(this.anahtar(u), r);
  }
  async delete(u: string | URL | Request) {
    return this.m.delete(this.anahtar(u));
  }
  async keys() {
    return [...this.m.keys()].map((k) => new Request(`https://panel.test${k}`));
  }
}
/** CacheStorage: silinen depoyu elinde tutan kod artık kimsenin görmediği kopyaya yazar (tarayıcıdaki gibi) */
class SahteDepolar {
  readonly d = new Map<string, SahteDepo>();
  async open(ad: string) {
    if (!this.d.has(ad)) this.d.set(ad, new SahteDepo());
    return this.d.get(ad)!;
  }
  async has(ad: string) {
    return this.d.has(ad);
  }
  async delete(ad: string) {
    return this.d.delete(ad);
  }
  async match(u: string | URL | Request, o?: { cacheName?: string }) {
    for (const [ad, d] of this.d) if (!o?.cacheName || o.cacheName === ad) return d.match(u);
    return undefined;
  }
  icerik(ad = KABUK_DEPOSU) {
    return [...(this.d.get(ad)?.m.keys() ?? [])].sort();
  }
}

let depolar: SahteDepolar;
let sunucu: Map<string, string>;
let istekler: { yol: string; credentials?: string; zamanAsimi: boolean }[];
/** Sunucu bu yolda bağlantıyı keser */
let kesik: string | null;

/** Bir sürümün yayını: kabuk iki dosyayı yükler, ikincisi kamera parçasını tembel ister */
function yayinla(ek: string) {
  sunucu.set(KABUK_YOLU, `<html><link rel="stylesheet" href="/_next/static/chunks/stil-${ek}.css?dpl=${ek}"/><link rel="preload" href="/_next/static/media/yazi.woff2"/><script src="/_next/static/chunks/ana-${ek}.js?dpl=${ek}"></script><script>self.__next_f.push([1,"[\\"/_next/static/chunks/ekran-${ek}.js\\"]"])</script></html>`);
  sunucu.set(`/_next/static/chunks/stil-${ek}.css`, "@font-face{src:url(../media/kiril.woff2)}");
  sunucu.set(`/_next/static/chunks/ana-${ek}.js`, "0");
  sunucu.set(`/_next/static/chunks/ekran-${ek}.js`, `e.v(a=>Promise.all(["static/chunks/kamera-${ek}.js"].map(a=>e.l(a))))`);
  sunucu.set(`/_next/static/chunks/kamera-${ek}.js`, `e.v(a=>Promise.all(["static/chunks/okuyucu.js","static/chunks/ekran-${ek}.js"]))`);
}
const dosyalar = (ek: string) => ["ana", "ekran", "kamera"].map((x) => `/_next/static/chunks/${x}-${ek}.js`).concat(`/_next/static/chunks/stil-${ek}.css`, "/_next/static/chunks/okuyucu.js", "/_next/static/media/yazi.woff2");
const kabukDosyasi = (ek: string) => [KABUK_YOLU, ...dosyalar(ek)].sort();

beforeEach(() => {
  depolar = new SahteDepolar();
  sunucu = new Map([["/_next/static/chunks/okuyucu.js", "0"], ["/_next/static/media/yazi.woff2", "yazı"], [KAMERA_WASM, "wasm"]]);
  istekler = [];
  kesik = null;
  yayinla("a");
  Object.assign(globalThis, {
    caches: depolar,
    fetch: async (u: string, o?: RequestInit) => {
      const yol = new URL(u, "https://panel.test").pathname;
      istekler.push({ yol, credentials: o?.credentials, zamanAsimi: o?.signal instanceof AbortSignal });
      if (kesik === yol) throw new TypeError("Failed to fetch");
      const g = sunucu.get(yol);
      return g === undefined ? new Response("yok", { status: 404 }) : new Response(g, { status: 200 });
    },
  });
});

const KAYIT: KabukKaydi = kabukKaydiOf({
  kisi: 5,
  sube: "deneme",
  dil: "tr",
  tur: "sayim",
  okuyucu: true,
  belge: { id: 7, durum: "sayiliyor", surum: 3, kapsam: "tam", kategoriler: ["Mutfak"], acilis: false, okutmayaAcik: true },
  bolumler: { bolumler: [{ id: 2, ad: "Bölüm 1", arsiv: false, urun: 12, adet: 340 }], bolumsuz: { urun: 1, adet: 9 }, varsayilanBolum: 2 },
  yer: { depoId: null, numaralar: { dolu: [1], ayrilan: [] } },
});

// ---------------------------------------------------------------- Neler saklanır

test("kabuk yalnız dört okutma sayfasının yerine açılır: liste, dosya, onay ve öbür ekranlar hariç", () => {
  assert.deepEqual(okutmaSayfasi("/panel/magaza/sayim/7"), { tur: "sayim", id: 7 });
  assert.deepEqual(okutmaSayfasi("/panel/magaza/mal-kabul/12/"), { tur: "mal_kabul", id: 12 });
  assert.deepEqual(okutmaSayfasi("/panel/magaza/stok-cikisi/3"), { tur: "cikis", id: 3 });
  assert.deepEqual(okutmaSayfasi("/panel/magaza/depo-transferi/4"), { tur: "transfer", id: 4 });
  for (const yol of ["/panel/magaza/sayim", "/panel/magaza/sayim/yeni", "/panel/magaza/sayim/7/dosya", "/panel/magaza/urunler/7", "/panel/kasa", "/panel", KABUK_YOLU, "/giris"]) assert.equal(okutmaSayfasi(yol), null, yol);
});

test("yalnız kabuk, derlenmiş dosyaları ve kameranın dosyaları saklanır; hiçbir istek oturumla gitmez", async () => {
  await kabuguHazirla({ wasm: true });
  assert.deepEqual(depolar.icerik(), [...kabukDosyasi("a"), KAMERA_WASM].sort(), "tembel yüklenen kamera parçası da; sayfa, uç ve öbür yazı tipleri yok");
  assert.ok(istekler.every((x) => x.credentials === "omit"), "çerezsiz istek kişiye özel yanıt alamaz");
  assert.ok(istekler.every((x) => x.yol === KABUK_YOLU || x.yol.startsWith("/_next/static/") || x.yol === KAMERA_WASM));
});

test("tarayıcının kendi barkod algılayıcısı varsa 0,9 MB'lık okuyucu inmez", async () => {
  await kabuguHazirla({ wasm: false });
  assert.deepEqual(depolar.icerik(), kabukDosyasi("a"));
});

test("aynı sürümde sayfa yeniden açılınca yalnız kabuk sorulur, dosyalar yeniden inmez", async () => {
  await kabuguHazirla({ wasm: true });
  istekler.length = 0;
  await kabuguHazirla({ wasm: true });
  assert.deepEqual(istekler.map((x) => x.yol), [KABUK_YOLU]);
});

test("dosya adları HTML'den, gömülü veriden ve derlenmiş koddan okunur; başka adres alınmaz", () => {
  assert.deepEqual(
    kabukDosyalari(`<script src="/_next/static/chunks/a-1~.js?dpl=x"></script>[\\"/_next/static/chunks/b.js\\"] "static/chunks/c.css" url(../media/d.woff2) https://baska.test/_next/static/chunks/e.js?x /api/magaza/sayim/belge "/panel/magaza/sayim/7"`),
    ["/_next/static/chunks/a-1~.js", "/_next/static/chunks/b.js", "/_next/static/chunks/c.css", "/_next/static/chunks/e.js"],
  );
});

// ---------------------------------------------------------------- Yeni sürüm

test("yeni sürüm kabuğu değiştirir: eski dosyalar silinir, belgelerin açılış bilgisi kalır", async () => {
  await kabuguHazirla({ wasm: true });
  await kabukKaydiYaz(KAYIT);
  yayinla("b");
  await kabuguHazirla({ wasm: true });
  assert.match(await (await depolar.match(KABUK_YOLU, { cacheName: KABUK_DEPOSU }))!.text(), /ana-b\.js/);
  assert.deepEqual(depolar.icerik().filter((x) => !x.startsWith("/__okutma/")), [...kabukDosyasi("b"), KAMERA_WASM].sort());
  assert.deepEqual(await kabukKaydiBul("/panel/magaza/sayim/7"), KAYIT);
});

test("yeni sürüm inerken bağlantı kesilirse eski kabuk bütün dosyalarıyla durur, sonraki açılışta değişir", async () => {
  await kabuguHazirla({ wasm: false });
  yayinla("b");
  kesik = "/_next/static/chunks/kamera-b.js";
  await kabuguHazirla({ wasm: false });
  assert.match(await (await depolar.match(KABUK_YOLU, { cacheName: KABUK_DEPOSU }))!.text(), /ana-a\.js/);
  for (const f of dosyalar("a")) assert.ok(depolar.icerik().includes(f), f);
  kesik = null;
  await kabuguHazirla({ wasm: false });
  assert.deepEqual(depolar.icerik(), kabukDosyasi("b"));
});

test("sunucu dosyayı veremezse (404) kabuk yarım kalmaz: hiç yazılmaz", async () => {
  sunucu.delete("/_next/static/chunks/okuyucu.js");
  await kabuguHazirla({ wasm: false });
  assert.equal(await depolar.match(KABUK_YOLU, { cacheName: KABUK_DEPOSU }), undefined);
});

// ---------------------------------------------------------------- Çıkış ve kişi

test("çıkışta kabuk, kamera dosyaları ve açılış bilgileri silinir; cihazın öbür ayarı kalır", async () => {
  await (await depolar.open("laf-ayar")).put("/panel/__sessiz-bildirim", new Response("1"));
  await kabuguHazirla({ wasm: true });
  await kabukKaydiYaz(KAYIT);
  await kabuguSil();
  assert.equal(await depolar.has(KABUK_DEPOSU), false);
  assert.deepEqual(depolar.icerik("laf-ayar"), ["/panel/__sessiz-bildirim"]);
  assert.equal(await kabukKaydiBul("/panel/magaza/sayim/7"), null);
  assert.equal(await depolar.has(KABUK_DEPOSU), false, "okumak depoyu yeniden açmaz");
});

test("kabuk inerken çıkılırsa çıkıştan sonra geri gelmez", async () => {
  const is = kabuguHazirla({ wasm: true });
  await new Promise((r) => setImmediate(r));
  await kabuguSil();
  await is;
  assert.equal(await depolar.has(KABUK_DEPOSU), false);
});

test("giriş sayfası siler: çıkış, süresi dolan ve başka yerden kapatılan oturum oraya düşer; bağlantı yokken basılan, çıkamayan Çıkış silmez", () => {
  assert.match(oku("src/app/giris/page.tsx"), /<KabukSil \/>/);
  assert.match(oku("src/server/actions/auth.ts").match(/export async function logoutAction[\s\S]*?\n}/)![0], /redirect\("\/giris"\)/);
  assert.doesNotMatch(oku("src/components/panel/profile-menu.tsx"), /kabuguSil/);
});

test("giriş sayfası herkesindir (kafeler dahil): silme, okutma kabuğunun kodunu ve metinlerini getirmez", () => {
  const alinan = (f: string) => [...oku(f).matchAll(/from "(@\/[^"]+|\.[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(alinan("src/components/magaza/kabuk-sil.tsx"), ["@/lib/perakende/okutma-kabugu-adi"]);
  assert.deepEqual(alinan("src/lib/perakende/okutma-kabugu-adi.ts"), []);
});

test("telefonda başka kişinin açılış bilgisi kalmaz", async () => {
  await kabukKaydiYaz(KAYIT);
  await kabukKaydiYaz({ ...KAYIT, kisi: 9, belge: { ...KAYIT.belge, id: 8 } });
  assert.equal(await kabukKaydiBul("/panel/magaza/sayim/7"), null);
  assert.equal((await kabukKaydiBul("/panel/magaza/sayim/8"))?.kisi, 9);
});

test("kapanmış belgenin kendi sayfası da bilgiyi siler: orada okutma ekranı çizilmez (başka telefonda bitirilen, iptal edilen)", () => {
  assert.match(oku("src/components/magaza/telefondaki-kuyruklar.tsx"), /kabukKaydiSil\(bu\)/);
  for (const f of ["src/app/panel/magaza/sayim/[id]/page.tsx", "src/app/panel/magaza/_fis/belge.tsx"]) assert.match(oku(f), /<TelefondakiKuyruklar [^>]*bu=\{belge\.id\}/, f);
});

test("biten belgenin açılış bilgisi silinir, öbür belgeninki kalır", async () => {
  await kabukKaydiYaz(KAYIT);
  await kabukKaydiYaz({ ...KAYIT, tur: "mal_kabul", belge: { ...KAYIT.belge, id: 8 } });
  await kabukKaydiSil(7);
  assert.equal(await kabukKaydiBul("/panel/magaza/sayim/7"), null);
  assert.equal((await kabukKaydiBul("/panel/magaza/mal-kabul/8"))?.tur, "mal_kabul");
});

// ---------------------------------------------------------------- Ne zaman hazırlanır

test("hazırlık yarıda kalırsa sayfaya dönülünce yeniden denenir", async () => {
  const eskiOrtam = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "production" });
  const ortam = sahteOrtam({ navigator: { serviceWorker: { register: async () => {} } } });
  const s = sahne(() => (useOkutmaKabugu(KAYIT, { acik: true, kabuk: false }), null), {});
  const otur = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  try {
    kesik = "/_next/static/chunks/kamera-a.js";
    window.dispatchEvent(new Event("online"));
    await otur();
    assert.equal(await depolar.match(KABUK_YOLU, { cacheName: KABUK_DEPOSU }), undefined);
    kesik = null;
    document.dispatchEvent(new Event("visibilitychange"));
    await otur();
    assert.ok(await depolar.match(KABUK_YOLU, { cacheName: KABUK_DEPOSU }), "kabuk hazır");
    istekler.length = 0;
    document.dispatchEvent(new Event("visibilitychange"));
    await otur();
    assert.equal(istekler.length, 0, "hazırken her dönüşte sorulmaz");
  } finally {
    s.kaldir();
    ortam.kaldir();
    Object.assign(process.env, { NODE_ENV: eskiOrtam });
  }
});

test("yanıtı gelmeyen dosya hazırlığı sonsuza dek tutmaz", async () => {
  await kabuguHazirla({ wasm: false });
  assert.ok(istekler.every((x) => x.zamanAsimi), "her istekte süre sınırı");
});

// ---------------------------------------------------------------- Açılış bilgisi

test("açılış bilgisinde adet, stok, ürün ve kategori yok: yalnız belgenin numarası, kişi, dil ve bölüm adları", () => {
  const k = kabukKaydiOf({
    ...{ kisi: 5, sube: "deneme", dil: "en" as const, tur: "sayim" as const, okuyucu: true },
    belge: {
      id: 7, durum: "sayiliyor", surum: 3, kapsam: "bolum", kategoriler: ["Mutfak"], acilis: true, okutmayaAcik: true,
      bolumSayimi: { bolumler: [{ id: 2, ad: "Bölüm 1", durum: "bitti", okutuldu: true }], eklenebilir: [{ id: 3, ad: "Bölüm 2" }], yeniden: [{ urunId: 41, ad: "Gizli ürün", tamam: false, yok: false }] },
      // Sunucu ileride alan eklerse de geçmez
      ...({ beklenen: 777 } as object),
    },
    bolumler: { bolumler: [{ id: 2, ad: "Bölüm 1", arsiv: false, urun: 612, adet: 6123 }], bolumsuz: { urun: 613, adet: 6124 }, varsayilanBolum: null },
    yer: { depoId: 6, numaralar: { dolu: [1, 2], ayrilan: [9] } },
  });
  const metin = JSON.stringify(k);
  for (const x of ["777", "612", "6123", "613", "6124", "Gizli", "Mutfak", "beklenen", "surum", "kategoriler", "yeniden", "okutuldu"]) assert.ok(!metin.includes(x), x);
  assert.deepEqual(k, {
    v: 1, kisi: 5, sube: "deneme", dil: "en", tur: "sayim", okuyucu: true,
    belge: { id: 7, durum: "sayiliyor", bolumSayimi: { bolumler: [{ id: 2, ad: "Bölüm 1", durum: "bitti" }], eklenebilir: [{ id: 3, ad: "Bölüm 2" }] } },
    bolumler: { bolumler: [{ id: 2, ad: "Bölüm 1", arsiv: false }], varsayilanBolum: null },
    yer: { depoId: 6, numaralar: { dolu: [1, 2], ayrilan: [9] } },
  });
});

test("açılış bilgisinden ekran: adetler sıfırdan, sürüm yok (Bitir ve Tamamla bağlantı ister), bölümler seçilebilir", () => {
  const e = kayittanEkran(kabukKaydiOf({ ...KAYIT, belge: { id: 7, durum: "sayiliyor", kapsam: "tam", kategoriler: [], acilis: false, okutmayaAcik: true, bolumSayimi: { bolumler: [{ id: 2, ad: "Bölüm 1", durum: "sayiliyor", okutuldu: true }], eklenebilir: [], yeniden: [] } }, bolumler: { bolumler: [{ id: 2, ad: "Bölüm 1", arsiv: false, urun: 4, adet: 5 }], bolumsuz: { urun: 0, adet: 0 }, varsayilanBolum: 2 } }));
  assert.deepEqual(e.belge, { id: 7, durum: "sayiliyor", kapsam: "tam", kategoriler: [], acilis: false, okutmayaAcik: true, bolumSayimi: { bolumler: [{ id: 2, ad: "Bölüm 1", durum: "sayiliyor", okutuldu: false }], eklenebilir: [], yeniden: [] } });
  assert.deepEqual(e.bolumler, { bolumler: [{ id: 2, ad: "Bölüm 1", arsiv: false, urun: 0, adet: 0 }], bolumsuz: { urun: 0, adet: 0 }, varsayilanBolum: 2 });
  assert.equal(e.kisiId, 5);
  assert.equal(e.kabuk, true);
  assert.ok(!("bolumler" in kayittanEkran({ ...KAYIT, bolumler: undefined })), "bölümü olmayan yerde seçici çıkmaz");
});

test("dosyadan satır eklenmiş mal kabulün işareti kayda ve ekrana geçer (adedi değil); yoksa anahtar yok", () => {
  const k = kabukKaydiOf({ ...KAYIT, tur: "mal_kabul", belge: { id: 7, durum: "taslak", kapsam: "tam", kategoriler: [], acilis: false, okutmayaAcik: true }, bolumler: null, dosyaVar: true });
  assert.equal(k.dosyaVar, true);
  assert.equal(kayittanEkran(k).dosyaVar, true);
  assert.ok(!("dosyaVar" in KAYIT) && !("dosyaVar" in kayittanEkran(KAYIT)));
});

test("bozuk, başka sürümün ya da başka belgenin kaydı okunmaz", () => {
  assert.deepEqual(kabukKaydiOku(JSON.parse(JSON.stringify(KAYIT)), "sayim", 7), KAYIT);
  for (const ham of [null, undefined, "x", {}, { ...KAYIT, v: 2 }, { ...KAYIT, kisi: "5" }, { ...KAYIT, sube: "" }, { ...KAYIT, belge: null }]) assert.equal(kabukKaydiOku(ham, "sayim", 7), null, JSON.stringify(ham));
  assert.equal(kabukKaydiOku(KAYIT, "sayim", 8), null);
  assert.equal(kabukKaydiOku(KAYIT, "mal_kabul", 7), null);
});

// ---------------------------------------------------------------- İşçi (public/okutma-sw.js)

interface Olay {
  request: { url: string; method: string; mode: string };
  respondWith(p: Promise<Response>): void;
}
function isci(ag: (yol: string) => Promise<Response>, zaman: typeof setTimeout = setTimeout) {
  const dinleyici: Record<string, (e: Olay) => void> = {};
  const self = { addEventListener: (ad: string, f: (e: Olay) => void) => (dinleyici[ad] = f), location: { origin: "https://panel.test" }, skipWaiting() {}, clients: { claim() {} } };
  new Function("self", "caches", "fetch", "setTimeout", oku(`public${KABUK_ISCISI}`))(self, depolar, (r: { url: string }) => ag(new URL(r.url).pathname), zaman);
  /** Yanıt; işçi karışmadıysa null (tarayıcı kendisi ister) */
  return (yol: string, o: { method?: string; mode?: string } = {}): Promise<Response> | null => {
    let y: Promise<Response> | null = null;
    dinleyici.fetch({ request: { url: new URL(yol, "https://panel.test").href, method: "GET", mode: "navigate", ...o }, respondWith: (p) => (y = p) });
    return y;
  };
}
const yokAg = async () => Promise.reject(new TypeError("Failed to fetch"));

test("bağlantı varken sayfa her zaman sunucudan gelir ve hiçbir yanıt saklanmaz", async () => {
  await kabuguHazirla({ wasm: true });
  const once = depolar.icerik();
  const iste = isci(async (yol) => new Response(`sunucu ${yol}`));
  assert.equal(await (await iste("/panel/magaza/sayim/7"))!.text(), "sunucu /panel/magaza/sayim/7");
  assert.deepEqual(depolar.icerik(), once);
  assert.doesNotMatch(oku(`public${KABUK_ISCISI}`), /\.put\(|\.add\(|\.addAll\(|caches\.open/, "işçi depoya yazamaz");
});

test("bağlantı yokken okutma sayfası kabukla açılır, dosyaları depodan gelir", async () => {
  await kabuguHazirla({ wasm: true });
  const iste = isci(yokAg);
  for (const yol of ["/panel/magaza/sayim/7", "/panel/magaza/mal-kabul/3?x=1", "/panel/magaza/stok-cikisi/4", "/panel/magaza/depo-transferi/5"]) assert.match(await (await iste(yol))!.text(), /ana-a\.js/, yol);
  for (const yol of [...dosyalar("a"), KAMERA_WASM]) assert.equal((await iste(`${yol}?dpl=b`, { mode: "cors" }))!.status, 200, yol);
  await assert.rejects(iste("/_next/static/chunks/bilinmeyen.js", { mode: "cors" })!, /Failed to fetch/);
});

test("işçi öbür isteklere karışmaz: uçlar, okutma gönderimi, sunucu eylemleri, öbür ekranlar ve başka siteler", () => {
  const iste = isci(yokAg);
  for (const [yol, o] of [
    ["/panel/magaza/sayim", {}],
    ["/panel/magaza/sayim/yeni", {}],
    ["/panel/magaza/urunler/7", {}],
    ["/panel/magaza/sayim/7", { method: "POST" }],
    ["/panel/magaza/sayim/7?_rsc=1", { mode: "cors" }],
    ["/api/magaza/sayim/belge?belge=7", { mode: "cors" }],
    ["/api/magaza/sayim/olay", { method: "POST", mode: "cors" }],
    ["https://baska.test/_next/static/chunks/ana-a.js", { mode: "cors" }],
  ] as const) assert.equal(iste(yol, o), null, yol);
});

test("kabuk saklanmamışsa ya da çıkışta silindiyse bağlantı hatası olduğu gibi görünür", async () => {
  const iste = isci(yokAg);
  await assert.rejects(iste("/panel/magaza/sayim/7")!, /Failed to fetch/);
  await kabuguHazirla({ wasm: true });
  await kabuguSil();
  await assert.rejects(iste("/panel/magaza/sayim/7")!, /Failed to fetch/);
  assert.equal(await depolar.has(KABUK_DEPOSU), false);
});

test("sunucu hata ya da giriş yönlendirmesi verirse o görünür: kabuk yalnız bağlantı yokken", async () => {
  await kabuguHazirla({ wasm: true });
  assert.equal((await isci(async () => new Response("", { status: 500 }))("/panel/magaza/sayim/7"))!.status, 500);
  assert.equal((await isci(async () => new Response(null, { status: 307, headers: { location: "/giris" } }))("/panel/magaza/sayim/7"))!.status, 307);
});

test("çeken ama yanıt gelmeyen bağlantıda 10 saniye sonra kabuk açılır; kabuk yoksa beklenir", async () => {
  await kabuguHazirla({ wasm: true });
  const sureler: number[] = [];
  const hemen = ((f: () => void, ms: number) => (sureler.push(ms), setImmediate(f), 0)) as unknown as typeof setTimeout;
  assert.match(await (await isci(() => new Promise(() => {}), hemen)("/panel/magaza/sayim/7"))!.text(), /ana-a\.js/);
  assert.deepEqual(sureler, [10_000]);
  await kabuguSil();
  const gec = isci(() => new Promise((r) => setTimeout(() => r(new Response("geç geldi")), 30)), hemen);
  assert.equal(await (await gec("/panel/magaza/sayim/7"))!.text(), "geç geldi");
});

test("işçinin kapsamı yalnız mağaza ekranları: kafelerin sayfaları bildirim işçisinde kalır", () => {
  assert.equal(KABUK_KAPSAMI, "/panel/magaza/");
  assert.ok(existsSync(join(root, `public${KABUK_ISCISI}`)));
  const sw = oku(`public${KABUK_ISCISI}`);
  for (const [ad, deger] of [["DEPO", KABUK_DEPOSU], ["KABUK", KABUK_YOLU]]) assert.match(sw, new RegExp(`const ${ad} = "${deger}";`));
  assert.doesNotMatch(oku("public/sw.js"), /addEventListener\("fetch"/);
});

// ---------------------------------------------------------------- Bildirime dokunma

test("bildirime dokununca açık mağaza sayfası da ilgili ekrana gider (o sayfa artık bildirim işçisinin değil)", async () => {
  const dinleyici: Record<string, (e: unknown) => void> = {};
  const iletiler: unknown[] = [];
  const pencere = (navigate: () => Promise<unknown>) => ({ url: "https://panel.test/panel/magaza/sayim/7", focus: async () => {}, navigate, postMessage: (m: unknown) => iletiler.push(m) });
  let acik = pencere(async () => Promise.reject(new TypeError("This service worker is not the client's active service worker.")));
  const self = { addEventListener: (ad: string, f: (e: unknown) => void) => (dinleyici[ad] = f), clients: { matchAll: async () => [acik], openWindow: async () => iletiler.push("yeni pencere") } };
  new Function("self", "caches", oku("public/sw.js"))(self, {});
  const dokun = async (url: string) => {
    let is: Promise<unknown> = Promise.resolve();
    dinleyici.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (p: Promise<unknown>) => (is = p) });
    await is;
  };
  await dokun("/panel/onaylar?sube=x");
  assert.deepEqual(iletiler, [{ type: "laf:git", url: "/panel/onaylar?sube=x" }]);
  acik = pencere(async () => acik);
  await dokun("/panel/onaylar");
  assert.equal(iletiler.length, 1, "kendi sayfasında bugünkü gibi yalnız gider");
});

// ---------------------------------------------------------------- Güvenlik başlığı

test("kabuğun başlıkları okutma sayfasınınkiyle aynı: kamera ve WebAssembly açık, fazlası yok", async () => {
  const kurallar = await nextConfig.headers!();
  const { getPathMatch } = createRequire(import.meta.url)("next/dist/shared/lib/router/utils/path-match") as { getPathMatch: (kalip: string, o: { strict: boolean }) => (yol: string) => false | object };
  const basliklar = (yol: string) => {
    const h = new Map<string, string>();
    for (const k of kurallar) if (getPathMatch(k.source, { strict: true })(yol)) for (const x of k.headers) h.set(x.key, x.value);
    return Object.fromEntries(h);
  };
  assert.deepEqual(basliklar(KABUK_YOLU), basliklar("/panel/magaza/sayim/7"));
  assert.match(basliklar(KABUK_YOLU)["Permissions-Policy"], /camera=\(self\)/);
  assert.match(JSON.stringify(basliklar(KABUK_YOLU)), /wasm-unsafe-eval/);
  assert.match(basliklar("/giris")["Permissions-Policy"], /camera=\(\)/, "giriş sayfasında kapalı kalır");
});

test("saklanan okuyucunun adı kurulu paketinkiyle aynı", async () => {
  assert.deepEqual(readdirSync(join(root, "public/barkod")).map((x) => `/barkod/${x}`), [KAMERA_WASM]);
});

test("kabuğun sayfası kişiye ve veriye bakmaz: oturum, veritabanı ve sunucu verisi içe aktarmaz", () => {
  const sayfa = oku(`src/app${KABUK_YOLU}/page.tsx`);
  assert.doesNotMatch(sayfa, /@\/server\/|next\/headers|cookies\(|searchParams/);
});

test("kabuğun sözleri iki dilde", () => {
  assert.equal(okutmaKabuguMetin.tr.buTelefonda(3), "Bu telefonda 3");
  assert.equal(okutmaKabuguMetin.en.buTelefonda(3), "3 on this phone");
  for (const m of [okutmaKabuguMetin.tr, okutmaKabuguMetin.en]) assert.ok(m.cevrimdisi.length > 20 && m.geldi && m.ac && m.yok && m.yeniden && m.gor);
});
