// Panel veritabanına ulaşamayınca (docs/HATA-KAYDI.md § 2, docs/BILDIRIMLER.md › Panel kapalıyken dış izleme): düşen
// bağlantının sınıfı (src/server/db/kapali.ts), sınıfın hata koduyla tarayıcıya gitmesi (Next kendi kodunu hesaplamadan),
// hata ekranı ve giriş kutusu iki dilde, ekranın kendiliğinden yeniden denemesi, hata kaydının kapalı veritabanını
// denememesi. Sıradan hatalarda kod ve kayıt numarası (docs/UYARILAR.md). Gerçek istemci, sağlık ucu ve betiklerle:
// tests/veritabani-kapali-sunucu.test.ts.
// Çalıştırma: npx tsx --test tests/veritabani-kapali.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";

import { DrizzleQueryError } from "drizzle-orm";
import { createReactServerErrorHandler } from "next/dist/server/app-render/create-error-handler";
import { createElement as h, type Context, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AuthError } from "../src/app/giris/auth-ui";
import MenuHatasi from "../src/app/menu/error";
import { ErrorView } from "../src/components/panel/error-view";
import { KapaliKutusu } from "../src/components/panel/kapali-metni";
import { catchingFormAction } from "../src/components/ui/action-error";
import { kitMetin } from "../src/components/ui/kit-metin";
import { createWriteGate, sanitizeEntry } from "../src/lib/error-log";
import { AUTO_RETRY, musteriYolu } from "../src/lib/error-retry";
import { TASINIYOR_KODU, tasiniyorMetin } from "../src/lib/tasiniyor-metin";
import { kodSatiri } from "../src/lib/uyari/cumle";
import { kapaliBekleme, kapaliSinifi, KAPALI_SINIFLARI, KAPALI_YOKLAMA, type KapaliSinifi } from "../src/lib/veritabani-kapali";
import { baglantiSinifi, kapaliIsaretle } from "../src/server/db/kapali";
import { TasiniyorHatasi } from "../src/server/db/tasiniyor";

import { zamanla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const oku = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");

/** postgres.js'in hatası: kod, ileti ve öteki alanlar */
const pg = (code: string, message = "", ek: Record<string, unknown> = {}) => Object.assign(new Error(message), { name: "PostgresError", code, ...ek });
/** Postgres'in kendi hatası (kaynak işlevi yazar); vekilin ve havuzun cevabında bu alan yok */
const sunucu = (code: string, message = "", severity = "ERROR") => pg(code, message, { severity, routine: "exec_simple_query" });
/** drizzle'ın sardığı hâli */
const sarili = (cause: Error) => new DrizzleQueryError('select "id" from "users" where "email" = $1', ["ayse@ornek.test"], cause);

test("bağlantı hatasının sınıfı: kota, dolu, kimlik, adres, sertifika, ayar, yanıt yok, başka", () => {
  const beklenen: Record<KapaliSinifi, Error[]> = {
    kota: [
      pg("53000", "Your account or project has exceeded the compute time quota. Upgrade your plan to increase limits."),
      pg("53000", "başka bir ileti"),
      pg("XX000", "Your account or project has exceeded the compute time quota. Upgrade your plan to increase limits.", { severity: "ERROR" }),
      pg("XX000", "Your project has exceeded the data transfer quota. Upgrade your plan to increase limits.", { severity: "ERROR" }),
      pg("08P01", "project exceeded the active time limit"),
      sunucu("53000", "Your project has exceeded the compute time quota."),
    ],
    dolu: [
      pg("53300", "sorry, too many clients already", { severity: "FATAL", routine: "InitProcess" }),
      pg("53300", "remaining connection slots are reserved for roles with the SUPERUSER attribute"),
      pg("08P01", "no more connections allowed (max_client_conn)", { severity: "FATAL" }),
    ],
    kimlik: [
      pg("28P01", 'password authentication failed for user "uydurma"', { severity: "FATAL", routine: "auth_failed" }),
      pg("28000", 'no pg_hba.conf entry for host "192.0.2.7"', { severity: "FATAL" }),
      pg("3D000", 'database "uydurma" does not exist', { severity: "FATAL", routine: "InitPostgres" }),
    ],
    adres: [
      pg("ENOTFOUND", "getaddrinfo ENOTFOUND db.ornek.test"),
      pg("EAI_AGAIN", "getaddrinfo EAI_AGAIN db.ornek.test"),
      pg("ECONNREFUSED", "connect ECONNREFUSED 192.0.2.7:5432"),
      pg("EHOSTUNREACH", "connect EHOSTUNREACH 192.0.2.7:5432"),
      pg("XX000", "The requested endpoint could not be found, or you don't have access to it. Please check the provided ID and try again."),
    ],
    sertifika: [
      pg("SELF_SIGNED_CERT_IN_CHAIN", "self-signed certificate in certificate chain"),
      pg("DEPTH_ZERO_SELF_SIGNED_CERT", "self-signed certificate"),
      pg("CERT_HAS_EXPIRED", "certificate has expired"),
      pg("UNABLE_TO_VERIFY_LEAF_SIGNATURE", "unable to verify the first certificate"),
      pg("ERR_TLS_CERT_ALTNAME_INVALID", "Hostname/IP does not match certificate's altnames"),
      pg("ERR_SSL_WRONG_VERSION_NUMBER", "wrong version number"),
    ],
    ayar: [pg("VERITABANI_ADRESI_YOK", "DATABASE_URL tanımlı değil")],
    yanit_yok: [
      pg("CONNECT_TIMEOUT", "write CONNECT_TIMEOUT db.ornek.test:5432"),
      pg("CONNECTION_CLOSED", "write CONNECTION_CLOSED db.ornek.test:5432"),
      pg("ECONNRESET", "read ECONNRESET"),
      pg("ETIMEDOUT", "connect ETIMEDOUT 192.0.2.7:5432"),
      pg("08P01", "Authentication timed out", { severity: "ERROR" }),
    ],
    baska: [
      pg("57P03", "the database system is starting up", { severity: "FATAL", routine: "ProcessStartupPacket" }),
      pg("57P01", "terminating connection due to administrator command", { severity: "FATAL", routine: "ProcessInterrupts" }),
      pg("08006", "connection failure"),
      pg("08P01", "server login has been failing", { severity: "FATAL" }),
      pg("XX000", "Control plane request failed", { severity: "ERROR" }),
      sunucu("53000", "insufficient resources", "FATAL"),
    ],
  };
  assert.deepEqual(Object.keys(beklenen).sort(), [...KAPALI_SINIFLARI].sort(), "her sınıfın örneği var");
  for (const [sinif, hatalar] of Object.entries(beklenen)) {
    for (const e of hatalar) {
      const ad = `${(e as { code?: string }).code} ${e.message}`;
      assert.equal(baglantiSinifi(e), sinif, ad);
      assert.equal(baglantiSinifi(sarili(e)), sinif, `drizzle sarınca da: ${ad}`);
    }
  }
});

test("sıradan sorgu hatası hiçbir sınıfa girmez", () => {
  const sayilmaz: unknown[] = [
    sunucu("23505", 'duplicate key value violates unique constraint "users_email"'),
    sunucu("42P01", 'relation "yok" does not exist'),
    sunucu("22P02", 'invalid input syntax for type integer: "too many connections"'),
    sunucu("40001", "could not serialize access"),
    sunucu("40P01", "deadlock detected"),
    sunucu("55P03", "canceling statement due to lock timeout"),
    sunucu("57014", "canceling statement due to statement timeout"),
    sunucu("25P03", "terminating connection due to idle-in-transaction timeout", "FATAL"),
    // Postgres'in kendi 53000'i (dosya, bellek parçası bitti): bağlantı açık, aylık hakla ilgisi yok
    sunucu("53000", 'exceeded maxAllocatedDescs (492) while trying to open file "base/1/2"'),
    sunucu("53000", "too many dynamic shared memory segments"),
    sunucu("53100", "could not extend file because project size limit (512 MB) has been exceeded"),
    sunucu("53200", "out of memory"),
    sunucu("XX000", "cache lookup failed for relation 1234"),
    sunucu("08P01", "bind message supplies 1 parameters, but prepared statement requires 2"),
    new Error("Your project has exceeded the compute time quota"),
    new TypeError("Cannot read properties of undefined"),
    Object.assign(new Error("yapay zekâ kotası doldu"), { code: "insufficient_quota" }),
    undefined,
    null,
    "too many connections",
    42,
    {},
  ];
  for (const e of sayilmaz) {
    assert.equal(baglantiSinifi(e), null, String((e as Error)?.message ?? e));
    if (e instanceof Error) assert.equal(baglantiSinifi(sarili(e)), null, `sarılı: ${e.message}`);
  }
  // drizzle'ın iletisi kullanıcının yazdığını taşır: orada geçen söz sınıf sayılmaz
  const notlu = new DrizzleQueryError("insert into notlar values ($1)", ["exceeded the compute time quota, too many connections"], sunucu("23502", "null value in column"));
  assert.equal(baglantiSinifi(notlu), null, "parametredeki söz");
});

test("sebep zinciri: iç içe sarılmış hatada bulunur, döngüde takılmaz", () => {
  const derin = new Error("okunamadı", { cause: new Error("ara", { cause: sarili(pg("53000")) }) });
  assert.equal(baglantiSinifi(derin), "kota");
  const dongu = new Error("a") as Error & { cause?: unknown };
  dongu.cause = new Error("b", { cause: dongu });
  assert.equal(baglantiSinifi(dongu), null);
  // Bir düğümün kodu belirler: içindeki daha derin sebep onu ezmez
  assert.equal(baglantiSinifi(pg("53000", "", { cause: pg("CONNECTION_CLOSED") })), "kota");
});

test("hata kodu: sınıf Next kendi kodunu hesaplamadan yazılır; sunucunun iletisi, adresi ve kullanıcısı koda girmez", () => {
  const kota = sarili(pg("53000", 'exceeded the compute time quota for user "gizli_kullanici" at db.ornek.test'));
  kapaliIsaretle(kota);
  const kod = (kota as { digest?: string }).digest ?? "";
  assert.match(kod, /^kota-\d{1,10}$/);
  assert.equal(kapaliSinifi(kod), "kota");
  assert.doesNotMatch(kod, /gizli|ornek|53000/);
  // Yeniden işaretlenince değişmez; başka kodu olan hataya dokunulmaz
  kapaliIsaretle(kota);
  assert.equal((kota as { digest?: string }).digest, kod);
  const yonlendirme = Object.assign(pg("53000"), { digest: "NEXT_REDIRECT;push;/giris;307;" });
  kapaliIsaretle(yonlendirme);
  assert.equal(yonlendirme.digest, "NEXT_REDIRECT;push;/giris;307;");
  // Sıradan hata: hiçbir alan eklenmez
  const siradan = sarili(sunucu("23505", "duplicate key"));
  const once = Object.keys(siradan);
  kapaliIsaretle(siradan);
  assert.deepEqual(Object.keys(siradan), once);
  // Nesne olmayan ya da donmuş hata fırlatmaz
  for (const e of [null, undefined, "x", 1, Object.freeze(pg("53000"))]) assert.doesNotThrow(() => kapaliIsaretle(e));

  // Next'in kendi işleyicisi hazır kodu olduğu gibi geçirir, kodsuz hataya sayı hesaplar (error.md › error.digest)
  const isleyici = createReactServerErrorHandler(false, false, new Map(), () => {});
  const isle = (e: unknown) => {
    const eski = console.error;
    console.error = () => {};
    try {
      return isleyici(e);
    } finally {
      console.error = eski;
    }
  };
  assert.equal(isle(kota), kod);
  assert.match(String(isle(siradan)), /^\d+$/, "sıradan hatada Next'in kodu");
  assert.equal(kapaliSinifi((siradan as { digest?: string }).digest), null);
});

test("koddan sınıf: yalnız bizim biçimimiz", () => {
  for (const s of KAPALI_SINIFLARI) assert.equal(kapaliSinifi(`${s}-42`), s);
  for (const d of ["1234567890", "D-1", "kota", "kota-", "kota-1a", "kota-1;x", "KOTA-1", "xkota-1", "kota-12345678901", "NEXT_REDIRECT;push;/;307;", "constructor-1", "", null, undefined, 5, {}]) {
    assert.equal(kapaliSinifi(d), null, String(d));
  }
});

// ---------------------------------------------------------------- Ekran

const BASLIK = { tr: "Panel veritabanına ulaşamıyor", en: "The panel can’t reach its database" } as const;
const VERI = { tr: "Verileriniz duruyor, hiçbir şey silinmedi.", en: "Your data is safe; nothing was deleted." } as const;
const YOL = "Vercel › Storage › Settings › Change Configuration";

const KODU: Record<KapaliSinifi, string> = { kota: "P-101", dolu: "P-102", kimlik: "P-103", adres: "P-104", sertifika: "P-105", ayar: "P-106", yanit_yok: "P-107", baska: "P-108" };

type EkranHatasi = Parameters<typeof ErrorView>[0]["error"];
/** Hata ekranının çizimi (sayfanın dili `lang`); açık zamanlayıcıların aralıkları */
function ciz(lang: "tr" | "en", error: EkranHatasi, { auto = false, bekliyor = false } = {}) {
  // Saat durur: bekleme süresi gerçek saatle hesaplansaydı iki okuma arasındaki 1 ms testi düşürürdü
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const z = zamanla();
  // Saat durur: ilk denemenin süresi açılıştan beri geçeni düşer (yüklü makinede 29 999 ms çıkıyordu)
  const an = Date.now();
  const saat = mock.method(Date, "now", () => an);
  const ortam = sahteOrtam({ window: { ...z.alanlar }, document: { documentElement: { lang } } });
  try {
    const s = sahne(ErrorView, { error, retry: () => {}, auto });
    if (bekliyor) z.isle(z.acik(0)[0]);
    const html = renderToStaticMarkup(s.agac as ReactElement);
    const sureler = z.acik().map((t) => t.ms);
    s.kaldir();
    assert.equal(z.acik().length, 0, "ekran kalkınca zamanlayıcı kalmaz");
    assert.equal(ortam.acik(), 0, "dinleyici kalmaz");
    return { html, sureler };
  } finally {
    saat.mock.restore();
    ortam.kaldir();
    mock.timers.reset();
  }
}
const kodlu = (digest: string) => Object.assign(new Error("An error occurred in the Server Components render."), { digest });

test("hata ekranı: veritabanı kapalıyken gerçek neden, iki dilde; veri duruyor; hata kodu ve düğme yerinde", () => {
  for (const lang of ["tr", "en"] as const) {
    const m = kitMetin[lang].hata;
    const nedenler = new Set<string>();
    for (const sinif of KAPALI_SINIFLARI) {
      const { html } = ciz(lang, kodlu(`${sinif}-314159`));
      const ad = `${lang} ${sinif}`;
      assert.ok(html.includes(`>${BASLIK[lang]}</h1>`), ad);
      assert.ok(html.includes(m.kapali.neden[sinif]) && m.kapali.neden[sinif].length > 20, `${ad}: neden`);
      assert.ok(html.includes(VERI[lang]), `${ad}: veri duruyor`);
      assert.ok(html.includes(m.kapali.kendiliginden), `${ad}: kendiliğinden dener`);
      assert.ok(html.includes(`>${lang === "tr" ? "Kod" : "Code"} ${KODU[sinif]} · ${lang === "tr" ? "kayıt" : "record"} 314159</span>`), `${ad}: kodu ve numarası`);
      assert.match(html, /data-kopyala=""/, `${ad}: Kopyala`);
      assert.ok(html.includes(m.tekrar) && html.includes('role="alert"'), `${ad}: düğme`);
      assert.ok(!html.includes(m.baslik) && !html.includes(m.metin), `${ad}: genel metin yok`);
      assert.equal(html.includes(YOL), sinif === "kota", `${ad}: sahibin yolu yalnız kotada`);
      nedenler.add(m.kapali.neden[sinif]);
    }
    assert.equal(nedenler.size, KAPALI_SINIFLARI.length, "her sınıfın kendi cümlesi");
  }
  assert.match(ciz("tr", kodlu("kota-1")).html, /aylık kullanım hakkı doldu; plan yükseltilince ya da yeni dönem başlayınca açılır/);
  assert.match(ciz("en", kodlu("kota-1")).html, /used up its monthly allowance; it opens again when the plan is upgraded or the new period starts/);
});

test("hata ekranı: sıradan hatada nedeni bilinmediğini, kodu ve kayıt numarasını yazar; kendiliğinden deneme yok", () => {
  assert.equal(kitMetin.tr.hata.baslik, "Bu ekran açılamadı");
  assert.equal(kitMetin.en.hata.baslik, "This screen couldn’t open");
  for (const lang of ["tr", "en"] as const) {
    const m = kitMetin[lang].hata;
    for (const [digest, satir] of [
      ["1234567890", { tr: "Kod P-900 · kayıt 1234567890", en: "Code P-900 · record 1234567890" }],
      ["P-900.483920", { tr: "Kod P-900 · kayıt 483920", en: "Code P-900 · record 483920" }],
      // Bizim biçimimiz değil: numarası yazılmaz
      ["D-1", { tr: "Kod P-900", en: "Code P-900" }],
      ["kota", { tr: "Kod P-900", en: "Code P-900" }],
      ["kota-x", { tr: "Kod P-900", en: "Code P-900" }],
      [null, { tr: "Kod P-901", en: "Code P-901" }],
    ] as const) {
      const { html, sureler } = ciz(lang, digest ? kodlu(digest) : new Error("tarayıcıda oluşan hata"));
      const ad = `${lang} ${digest}`;
      assert.ok(html.includes(`>${m.baslik}</h1>`) && html.includes(m.metin.replaceAll("'", "&#x27;")), ad);
      assert.ok(html.includes(`>${satir[lang]}</span>`), `${ad}: ${html}`);
      assert.match(html, /data-kopyala=""/, `${ad}: Kopyala`);
      assert.ok(!html.includes(m.kapali.baslik) && !html.includes(m.kapali.kendiliginden) && !html.includes("tarayıcıda oluşan"), ad);
      assert.deepEqual(sureler, [], "zamanlayıcı kurulmaz");
    }
  }
  const bar = ciz("tr", kodlu("1234567890"), { auto: true, bekliyor: true });
  assert.ok(bar.html.includes(kitMetin.tr.hata.otomatik), "bar ekranında da");
  assert.deepEqual(bar.sureler, [AUTO_RETRY.delayMs]);
});

test("müşterinin QR menüsü (/menu): hangi hata olursa olsun neden, sahibin yolu, kod, kayıt numarası, Kopyala ve panel sözü yok", () => {
  const ekran = (lang: "tr" | "en", error: EkranHatasi) => {
    const ortam = sahteOrtam({ window: { ...zamanla().alanlar }, document: { documentElement: { lang } } });
    try {
      const s = sahne(MenuHatasi, { error, retry: () => {} });
      const { type, props } = s.tek((e) => turAdi(e) === "ErrorView", "ErrorView");
      const ic = sahne(type as typeof ErrorView, props as Parameters<typeof ErrorView>[0]);
      const html = renderToStaticMarkup(ic.agac as ReactElement);
      ic.kaldir();
      s.kaldir();
      return html;
    } finally {
      ortam.kaldir();
    }
  };
  for (const lang of ["tr", "en"] as const) {
    const m = kitMetin[lang].hata;
    const musteriEkrani = (html: string, ad: string) => {
      assert.ok(html.includes(m.kapali.musteri.baslik) && html.includes(m.kapali.musteri.metin) && html.includes(m.tekrar), `${ad}: ${html}`);
      assert.doesNotMatch(html.replace(/ class="[^"]*"/g, ""), /panel|veritaban|database|plan|kota|314159|\b[PK]-\d{3}|data-kopyala|kopyala|copy|güncellendi|updated/i, ad);
    };
    for (const sinif of KAPALI_SINIFLARI) {
      const html = ekran(lang, kodlu(`${sinif}-314159`));
      musteriEkrani(html, `${lang} ${sinif}`);
      assert.ok(html.includes(m.kapali.kendiliginden), `${lang} ${sinif}: kendiliğinden dener`);
      for (const gizli of [m.kapali.baslik, m.kapali.neden[sinif], m.kapali.veri, "Vercel", sinif]) assert.ok(!html.includes(gizli), `${lang} ${sinif}: ${gizli}`);
    }
    // Sıradan hata, eski sekme, kopan bağlantı, tarayıcı hatası
    for (const e of [kodlu("1234567890"), kodlu("P-900.314159"), Object.assign(new Error("x"), { name: "UnrecognizedActionError" }), new TypeError("Failed to fetch"), new Error("x is not a function")]) {
      const html = ekran(lang, e);
      musteriEkrani(html, `${lang} ${e.name} ${(e as { digest?: string }).digest ?? e.message}`);
      assert.ok(!html.includes(m.kapali.kendiliginden));
    }
  }
  // Sayfanın çevresi uygulamanın hata ekranınınki
  const kap = (f: string) => /<main className="([^"]*)">/.exec(oku(f))?.[1];
  assert.equal(kap("src/app/menu/error.tsx"), kap("src/app/error.tsx"));
  assert.ok(kap("src/app/error.tsx"));
  // Menünün düzeni ya da kök düzen düşerse ekranı yine müşteri görür
  assert.deepEqual(["/menu", "/menu/x", "/menuler", "/panel/menu", "/giris"].map(musteriYolu), [true, true, false, false, false]);
  assert.match(oku("src/app/error.tsx"), /musteri=\{musteriYolu\(pathname\)\}/);
  assert.match(oku("src/app/global-error.tsx"), /musteriYolu\(window\.location\.pathname\)[\s\S]*musteri=\{musteri\}/);
});

// ---------------------------------------------------------------- Taşınırken (docs/planlar/coolify-tasima.md)

test("taşınırken salt okunur veritabanı kapalı sayılmaz: hiçbir sınıfa girmez, kendi kodu durur", () => {
  const donuk = [
    sunucu("25006", "cannot execute INSERT in a read-only transaction"),
    sunucu("25006", "cannot execute UPDATE in a read-only transaction", "FATAL"),
    // İletisinde kota sözü geçse de
    sunucu("25006", "exceeded the compute time quota"),
    new TasiniyorHatasi(),
  ];
  for (const e of donuk) {
    for (const x of [e, sarili(e)]) {
      assert.equal(baglantiSinifi(x), null, e.message);
      const kod = (x as { digest?: string }).digest;
      kapaliIsaretle(x);
      assert.equal((x as { digest?: string }).digest, kod, "koda dokunulmaz");
    }
  }
  assert.equal(kapaliSinifi(TASINIYOR_KODU), null);
});

test("hata ekranı taşınırken: neden taşınma cümlesi, kapalı ya da kota sözü yok; ekran kendiliğinden de dener", () => {
  for (const lang of ["tr", "en"] as const) {
    const m = kitMetin[lang].hata;
    const { html, sureler } = ciz(lang, kodlu(TASINIYOR_KODU));
    assert.ok(html.includes(`${tasiniyorMetin[lang].ileti}.`), html);
    assert.ok(html.includes(m.kapali.kendiliginden) && html.includes(m.tekrar) && html.includes(kodSatiri("P-112", null, lang)) && !html.includes(TASINIYOR_KODU), html);
    for (const yanlis of [m.metin, m.kapali.baslik, m.kapali.veri, YOL, ...Object.values(m.kapali.neden)]) assert.ok(!html.includes(yanlis), `${lang}: ${yanlis}`);
    assert.deepEqual(sureler, [KAPALI_YOKLAMA.ilkMs]);
  }
});

test("müşterinin QR menüsü taşınırken: taşınma, panel ve hata kodu yazmaz", () => {
  const ortam = sahteOrtam({ window: { ...zamanla().alanlar }, document: { documentElement: { lang: "tr" } } });
  try {
    const s = sahne(ErrorView, { error: kodlu(TASINIYOR_KODU), retry: () => {}, musteri: true });
    const html = renderToStaticMarkup(s.agac as ReactElement);
    s.kaldir();
    const m = kitMetin.tr.hata;
    assert.ok(html.includes(m.kapali.musteri.baslik) && html.includes(m.kapali.musteri.metin) && html.includes(m.kapali.kendiliginden), html);
    assert.doesNotMatch(html.replace(/ class="[^"]*"/g, ""), /taşın|tasiniyor|panel|veritaban/i);
  } finally {
    ortam.kaldir();
  }
});

test("giriş formu taşınırken: taşınma cümlesi, kapalı kutusu çizilmez", async () => {
  const durum = await catchingFormAction(async (): Promise<{ error?: string }> => {
    throw kodlu(TASINIYOR_KODU);
  })({}, new FormData());
  assert.deepEqual(durum, { error: `${tasiniyorMetin.tr.ileti} (P-112)` });
});

// ---------------------------------------------------------------- Kendiliğinden deneme

test("deneme aralığı: ilki 30 sn sonra, sonrakiler dakikada bir; geciken deneme hemen", () => {
  assert.deepEqual([KAPALI_YOKLAMA.ilkMs, KAPALI_YOKLAMA.araMs], [30_000, 60_000]);
  assert.equal(kapaliBekleme({ acilis: 1_000, son: null, simdi: 1_000 }), 30_000);
  assert.equal(kapaliBekleme({ acilis: 1_000, son: null, simdi: 21_000 }), 10_000);
  assert.equal(kapaliBekleme({ acilis: 1_000, son: 31_000, simdi: 31_000 }), 60_000);
  // Deneme tutmadı, sınır ekranı baştan kurdu: yine son denemeden bir dakika sonra
  assert.equal(kapaliBekleme({ acilis: 32_000, son: 31_000, simdi: 32_000 }), 59_000);
  // Saatler önceki deneme sayılmaz; arka planda geçen süre sonunda hemen
  assert.equal(kapaliBekleme({ acilis: 9_000_000, son: 31_000, simdi: 9_000_000 }), 30_000);
  assert.equal(kapaliBekleme({ acilis: 1_000, son: 31_000, simdi: 500_000 }), 0);
});

/** Kapalı ekranın sahnesi: saat, zamanlayıcılar, sağlık ucunun yanıtı ve ekranın görünürlüğü elle */
function kapaliSahne(t0: number) {
  mock.timers.enable({ apis: ["Date"], now: t0 });
  const z = zamanla();
  const ortam = sahteOrtam({ window: { ...z.alanlar }, document: { documentElement: { lang: "tr" }, visibilityState: "visible" } });
  const eskiFetch = globalThis.fetch;
  const istekler: { url: string; init: RequestInit | undefined }[] = [];
  const cagri: string[] = [];
  const st = { yanit: async (): Promise<Response> => Response.json({ ok: false, db: "down", neden: "kota" }, { status: 503 }) };
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    istekler.push({ url, init });
    return st.yanit();
  }) as typeof fetch;
  const retry = () => void cagri.push("retry");
  const bitsin = () => new Promise((r) => setImmediate(r));
  return {
    z,
    st,
    istekler,
    cagri,
    ac: (error: EkranHatasi = kodlu("kota-1"), auto = false) => sahne(ErrorView, { error, retry, auto }),
    /** Bekleyen tek denemenin süresi kadar ilerler ve onu yapar */
    async dene() {
      const [t, ...oteki] = z.acik();
      assert.ok(t && !oteki.length, `bekleyen tek deneme olmalı (${z.acik().length})`);
      mock.timers.tick(t.ms);
      z.isle(t);
      await bitsin();
      return t.ms;
    },
    async gorunurluk(v: "visible" | "hidden") {
      ortam.document.visibilityState = v;
      ortam.document.dispatchEvent(new Event("visibilitychange"));
      await bitsin();
    },
    bitsin,
    kapat() {
      globalThis.fetch = eskiFetch;
      ortam.kaldir();
      mock.timers.reset();
    },
  };
}
/** Her test başka bir günde: son denemenin zamanı modülde durur */
const GUN = 86_400_000;
const T0 = Date.parse("2026-12-26T06:00:00Z");

test("kapalı ekran kendiliğinden dener: önce sağlık ucuna sorar, açılınca sayfayı dokunmadan geri getirir", async () => {
  const k = kapaliSahne(T0);
  try {
    const s = k.ac();
    assert.equal(k.istekler.length, 0, "açılır açılmaz istek yok");
    assert.equal(await k.dene(), 30_000);
    assert.equal(k.istekler[0].url, KAPALI_YOKLAMA.adres);
    assert.equal(KAPALI_YOKLAMA.adres, "/api/health?taze=1", "önbellekteki eski yanıtı istemez (tests/veritabani-kapali-sunucu.test.ts)");
    assert.equal(k.istekler[0].init?.cache, "no-store");
    assert.ok(k.istekler[0].init?.signal, "yanıtsız istek sonsuza dek beklemez");
    assert.deepEqual(k.cagri, [], "kapalıyken sayfa yeniden istenmez");
    for (let i = 0; i < 5; i++) assert.equal(await k.dene(), 60_000);
    assert.equal(k.istekler.length, 6);
    // Bağlantı da yoksa (istek düştü) aynı aralıkla sürer
    k.st.yanit = async () => Promise.reject(new TypeError("Failed to fetch"));
    await k.dene();
    assert.deepEqual(k.cagri, []);
    // Veritabanı açıldı
    k.st.yanit = async () => Response.json({ ok: true, db: "up" });
    assert.equal(await k.dene(), 60_000);
    assert.deepEqual(k.cagri, ["retry"]);
    assert.equal(k.istekler.length, 8);
    s.kaldir();
    assert.equal(k.z.acik().length, 0, "ekran kalktı: deneme yok");
  } finally {
    k.kapat();
  }
});

test("kapalı ekran: konsol adresinde sağlık ucu yok (404), sayfa doğrudan denenir; tutmayan deneme sıklaştırmaz", async () => {
  const k = kapaliSahne(T0 + GUN);
  try {
    k.st.yanit = async () => Response.json({ error: "yanlis_adres" }, { status: 404 });
    let s = k.ac();
    assert.equal(await k.dene(), 30_000);
    assert.deepEqual(k.cagri, ["retry"]);
    // Sayfa yine düştü: sınır ekranı baştan kurar; sıradaki deneme yine bir dakika sonra
    s.kaldir();
    s = k.ac();
    assert.equal(k.z.acik()[0].ms, 60_000);
    // Elle dokunan da sayılır: hemen ardından kendiliğinden bir daha denenmez
    mock.timers.tick(59_000);
    (s.tek((e) => turAdi(e) === "Button", "Tekrar dene").props.onClick as () => void)();
    assert.deepEqual(k.cagri, ["retry", "retry"]);
    s.kaldir();
    s = k.ac();
    assert.equal(k.z.acik()[0].ms, 60_000);
    s.kaldir();
  } finally {
    k.kapat();
  }
});

test("kapalı ekran arka planda hiç istek göndermez; öne gelince kaldığı yerden, geciktiyse hemen", async () => {
  const k = kapaliSahne(T0 + 2 * GUN);
  try {
    const s = k.ac();
    mock.timers.tick(10_000);
    await k.gorunurluk("hidden");
    assert.equal(k.z.acik().length, 0, "arka planda zamanlayıcı yok");
    mock.timers.tick(5_000);
    await k.gorunurluk("visible");
    assert.equal(k.z.acik()[0].ms, 15_000, "kalan süre");
    await k.gorunurluk("hidden");
    mock.timers.tick(3 * 3_600_000);
    await k.gorunurluk("visible");
    assert.equal(await k.dene(), 0, "süresi çoktan doldu");
    // Sekmeye girip çıkmak denemeyi sıklaştırmaz
    for (let i = 0; i < 10; i++) {
      await k.gorunurluk("hidden");
      await k.gorunurluk("visible");
    }
    assert.equal(k.istekler.length, 1);
    assert.equal(k.z.acik()[0].ms, 60_000);
    s.kaldir();
    // Arka planda açılan ekran da beklemede
    await k.gorunurluk("hidden");
    const gizli = k.ac();
    assert.equal(k.z.acik().length, 0, "gizli açılan ekran beklemede");
    gizli.kaldir();
  } finally {
    k.kapat();
  }
});

test("kapalı ekran: aynı anda tek istek; yanıt gelmeden kalkan ekran sayfayı yenilemez; bar ekranı bugünkü gibi 10 sn'de de dener", async () => {
  const k = kapaliSahne(T0 + 3 * GUN);
  try {
    let coz!: (r: Response) => void;
    k.st.yanit = () => new Promise<Response>((r) => (coz = r));
    const s = k.ac();
    await k.dene();
    await k.gorunurluk("hidden");
    await k.gorunurluk("visible");
    assert.deepEqual([k.istekler.length, k.z.acik().length], [1, 0], "yanıt beklenirken ikinci deneme kurulmaz");
    s.kaldir();
    coz(Response.json({ ok: true }));
    await k.bitsin();
    assert.deepEqual([k.cagri, k.z.acik().length], [[], 0]);

    mock.timers.tick(GUN);
    k.st.yanit = async () => Response.json({ ok: false }, { status: 503 });
    const bar = k.ac(kodlu("kota-1"), true);
    assert.deepEqual(k.z.acik().map((t) => t.ms).sort((a, b) => a - b), [0, AUTO_RETRY.delayMs, KAPALI_YOKLAMA.ilkMs]);
    k.z.isle(k.z.acik(0)[0]);
    assert.match(yazi(bar.agac), /10 saniye sonra kendiliğinden/);
    assert.doesNotMatch(renderToStaticMarkup(bar.agac as ReactElement), new RegExp(kitMetin.tr.hata.kapali.kendiliginden), "iki satır birden yazılmaz");
    mock.timers.tick(AUTO_RETRY.delayMs);
    k.z.isle(k.z.acik(AUTO_RETRY.delayMs)[0]);
    assert.deepEqual(k.cagri, ["retry"]);
    bar.kaldir();
    // Bar ekranının kendi denemesi de sayılır: sayfa yine düştüyse sıradaki yoklama bir dakika sonra
    const yine = k.ac();
    assert.deepEqual(k.z.acik().map((t) => t.ms), [KAPALI_YOKLAMA.araMs]);
    yine.kaldir();
  } finally {
    k.kapat();
  }
});

// ---------------------------------------------------------------- Giriş

test("giriş kutusu: aynı neden, iki dilde; sıradan hatada kutu bugünkü gibi", () => {
  const siradan = renderToStaticMarkup(h(AuthError, null, "Parola yanlış."));
  assert.match(siradan, /^<p role="alert" class="flex items-start gap-2\.5 rounded-lg bg-\[#fdf3f2\] dark:bg-bad-soft px-4 py-3 text-sm leading-6 text-\[#c82014\] dark:text-bad"><svg [^>]*aria-hidden="true">.*<\/svg><span>Parola yanlış\.<\/span><\/p>$/);
  assert.equal(renderToStaticMarkup(h(AuthError, { kapali: undefined, children: "Parola yanlış." })), siradan);
  assert.equal(renderToStaticMarkup(h(AuthError, { kapali: "1234567890", children: "Parola yanlış." })), siradan, "bizim kodumuz değil");
  const kutu = renderToStaticMarkup(h(AuthError, { kapali: "kota-77", children: "düz metin" }));
  assert.ok(kutu.startsWith('<p role="alert"') && kutu.includes(BASLIK.tr) && !kutu.includes("düz metin"), kutu);
  for (const lang of ["tr", "en"] as const) {
    const ortam = sahteOrtam({ document: { documentElement: { lang } } });
    try {
      for (const sinif of KAPALI_SINIFLARI) {
        const s = sahne(KapaliKutusu, { kod: `${sinif}-77`, sinif });
        const html = renderToStaticMarkup(s.agac as ReactElement);
        const m = kitMetin[lang].hata;
        for (const metin of [BASLIK[lang], VERI[lang], m.kapali.neden[sinif], `${lang === "tr" ? "Kod" : "Code"} ${KODU[sinif]} · ${lang === "tr" ? "kayıt" : "record"} 77`, "data-kopyala"]) assert.ok(html.includes(metin), `${lang} ${sinif}: ${metin}`);
        assert.equal(html.includes(YOL), sinif === "kota", `${lang} ${sinif}`);
        s.kaldir();
      }
    } finally {
      ortam.kaldir();
    }
  }
});

test("giriş formu: veritabanı kapalıyken hata satırı nedeni söyler, kod durumda kalır; sonraki sonuç onu siler", async () => {
  const eski = console.error;
  console.error = () => {};
  try {
    type Durum = { error?: string; email?: string; kapali?: string };
    const gelen: Durum[] = [];
    let sonuc: () => Promise<Durum> = async () => Promise.reject(kodlu("kota-5"));
    const giris = catchingFormAction(
      async (...[durum]: [Durum, FormData]): Promise<Durum> => {
        gelen.push(durum);
        return sonuc();
      },
      (fd: FormData) => ({ email: String(fd.get("email") ?? "") }),
    );
    const fd = new FormData();
    fd.set("email", "ayse@ornek.test");
    const SIRADAN = "İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip yeniden deneyin. (P-900, kayıt 1234567890)";
    const kapali = await giris({}, fd);
    assert.equal(kapali.kapali, "kota-5");
    assert.equal(kapali.email, "ayse@ornek.test", "yazılan e-posta kalır");
    assert.equal(kapali.error, `${BASLIK.tr}. ${kitMetin.tr.hata.kapali.neden.kota} ${VERI.tr}`);
    // Sıradan hata: nedeni, kodu ve kayıt numarası satırda; durumda fazladan alan yok, önceki kod da kalmaz
    sonuc = async () => Promise.reject(kodlu("1234567890"));
    assert.deepEqual(await giris(kapali, fd), { email: "ayse@ornek.test", error: SIRADAN });
    assert.deepEqual(await giris({}, fd), { email: "ayse@ornek.test", error: SIRADAN });
    sonuc = async () => ({ ...gelen.at(-1), error: "Parola yanlış." });
    assert.deepEqual(await giris(kapali, fd), { email: "ayse@ornek.test", error: "Parola yanlış." });
    assert.ok(gelen.every((d) => !("kapali" in d)), "kod sunucuya geri gitmez");
  } finally {
    console.error = eski;
  }
  // Oturumsuz formların hata kutusu kodu alır
  for (const f of ["src/app/giris/login-form.tsx", "src/app/yonetim/giris/giris-form.tsx", "src/app/yonetim/parola/kurtarma-formu.tsx", "src/app/davet/set-password-form.tsx"]) {
    const kaynak = oku(f);
    const kutular = kaynak.match(/<AuthError\b[^>]*>/g) ?? [];
    assert.ok(kutular.length > 0 && kutular.every((x) => /kapali=\{/.test(x)), `${f}: ${kutular.join(" ")}`);
  }
});

test("giriş (panel ve Yönetim konsolu): kod adımından geri dönüp yeniden deneyen, veritabanı kapandıysa nedenini görür; kod adımının notu ondan sonra da kendi yerinde", async () => {
  let sonuc: () => Promise<unknown>;
  const giris = () => sonuc();
  const bos = async () => ({});
  const sahte: Record<string, unknown> = {
    [require.resolve("server-only")]: {},
    [join(__dirname, "..", "src/server/actions/auth.ts")]: { loginAction: giris, verifyLoginCodeAction: bos, cancelLoginCodeAction: bos },
    [join(__dirname, "..", "src/server/actions/invites.ts")]: { requestPasswordReset: bos },
    [join(__dirname, "..", "src/server/actions/yonetim-giris.ts")]: { yonetimGirisAction: giris, yonetimKodAction: bos, yonetimKodVazgecAction: bos },
  };
  const eskisi = Object.keys(sahte).map((yol) => [yol, require.cache[yol]] as const);
  for (const [yol, exports] of Object.entries(sahte)) require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module;
  const ortam = sahteOrtam({ window: {}, document: { documentElement: { lang: "tr" } } });
  try {
    const { LoginForm } = await import("../src/app/giris/login-form");
    const { YonetimGirisForm } = await import("../src/app/yonetim/giris/giris-form");
    const { SearchParamsContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime");
    const baglam = new Map<Context<unknown>, unknown>([[SearchParamsContext as Context<unknown>, new URLSearchParams()]]);
    for (const [ad, s] of [
      ["panel", sahne(LoginForm, {}, { baglam })],
      ["konsol", sahne(YonetimGirisForm, { parolaUnuttum: "/a", ladminGiris: "/b" }, { baglam })],
    ] as const) {
      const gonder = async () => {
        (s.tek((e) => e.type === "form", "form").props.action as (f: FormData) => void)(new FormData());
        await s.bekle();
      };
      const kodAdimi = () => s.tek((e) => turAdi(e) === "CodeStep", "CodeStep").props as { onBack(): void; onExpired(m: string): void };
      const kutu = () => s.bul((e) => turAdi(e) === "AuthError").map((e) => renderToStaticMarkup(e)).join();
      sonuc = async () => ({ step: "totp", email: "ayse@ornek.test" });
      await gonder();
      kodAdimi().onBack();
      assert.equal(kutu(), "", ad);
      // Yeniden gönderdi, veritabanı kapandı: kod adımı iletisiz geri gelmez, parola formunda nedeni ve kodu yazar
      sonuc = async () => Promise.reject(kodlu("kota-7"));
      await gonder();
      assert.equal(s.bul((e) => turAdi(e) === "CodeStep").length, 0, `${ad}: kod adımı açılmaz`);
      assert.ok(kutu().includes(renderToStaticMarkup(h(KapaliKutusu, { kod: "kota-7", sinif: "kota" }))), `${ad}: ${kutu()}`);
      // Ağ kesilirse de aynı: satır görünür, kod adımı açılmaz
      sonuc = async () => Promise.reject(new TypeError("Failed to fetch"));
      await gonder();
      assert.equal(s.bul((e) => turAdi(e) === "CodeStep").length, 0, `${ad}: ağ kesilince`);
      assert.ok(kutu().includes("(P-202)"), `${ad}: ${kutu()}`);
      // Veritabanı açıldı, kod adımı geldi; o adım süresinin dolduğunu söyleyip geri döndürdü: kutuda yalnız onun notu
      sonuc = async () => ({ step: "totp", email: "ayse@ornek.test" });
      await gonder();
      kodAdimi().onExpired("Kodun süresi doldu.");
      assert.match(kutu(), /<span>Kodun süresi doldu\.<\/span>/, ad);
      s.kaldir();
    }
  } finally {
    ortam.kaldir();
    for (const [yol, m] of eskisi) {
      if (m) require.cache[yol] = m;
      else delete require.cache[yol];
    }
  }
});

// ---------------------------------------------------------------- Hata kaydı

test("hata kaydı kapalı veritabanını denemez: bütün kaynakların kapısı bir dakika kapanır, sayı sonraki yazıma kalır", async () => {
  const { recordError, resetErrorGates } = await import("../src/server/errors/store");
  type DB = import("../src/server/db").DB;
  let deneme = 0;
  const kapali = { update: () => { deneme++; throw pg("53000"); } } as unknown as DB;
  const artis: unknown[] = [];
  const acik = { update: () => ({ set: (v: { count: { queryChunks: unknown[] } }) => ({ where: () => ({ returning: async () => { artis.push(v.count.queryChunks[3]); return [{ id: 1 }]; } }) }) }) } as unknown as DB;
  const alert = async () => {};
  const t = (sn: number) => new Date(T0 + sn * 1000);
  const eski = console.error;
  const gunluk: unknown[] = [];
  console.error = (...a: unknown[]) => void gunluk.push(a);
  try {
    resetErrorGates();
    // Kapalı olduğu belli: hiç denenmez, günlüğe de yazılmaz (Next hatayı zaten yazdı)
    for (let i = 0; i < 20; i++) assert.equal(await recordError({ source: "server", message: "sayfa düştü", digest: "kota-1" }, { db: kapali, now: t(i), alert }), "throttled");
    for (const source of ["action", "client", "csp"] as const) assert.equal(await recordError({ source, message: "başka hata" }, { db: kapali, now: t(20), alert }), "throttled", source);
    assert.deepEqual([deneme, gunluk.length], [0, 0]);
    // Açıldı: bekleyenler sonraki yazıma eklenir
    assert.equal(await recordError({ source: "server", message: "sayfa düştü" }, { db: acik, now: t(80), alert }), "updated");
    assert.deepEqual(artis, [21], "20 bekleyen ve bu");

    // Tarayıcının gönderdiği kod kapıyı kapatamaz: yoksa oturumu olan herkes hata kaydını susturabilirdi
    resetErrorGates();
    assert.equal(await recordError({ source: "client", message: "x", digest: "kota-1" }, { db: acik, now: t(90), alert }), "updated");
    assert.equal(await recordError({ source: "server", message: "y" }, { db: acik, now: t(91), alert }), "updated");

    // Yanıtsız kalan bağlantı hemen düzelebilir: bir kez denenir; o da düşerse hiçbir kaynak bir dakika denemez
    resetErrorGates();
    assert.equal(await recordError({ source: "server", message: "a", digest: "yanit_yok-1" }, { db: kapali, now: t(100), alert }), "error");
    assert.equal(deneme, 1);
    for (const source of ["server", "action", "client", "csp"] as const) assert.equal(await recordError({ source, message: "b" }, { db: kapali, now: t(101), alert }), "throttled", source);
    assert.equal(deneme, 1);
    assert.equal(await recordError({ source: "action", message: "c" }, { db: acik, now: t(161), alert }), "updated");

    // Adresinden ulaşılamayan sunucu yeniden başlıyor olabilir: hemen açıldıysa hatanın kendisi ve sonrakiler yazılır
    resetErrorGates();
    assert.equal(await recordError({ source: "server", message: "d", digest: "adres-1" }, { db: acik, now: t(200), alert }), "updated");
    assert.equal(await recordError({ source: "server", message: "ilgisiz" }, { db: acik, now: t(201), alert }), "updated");
    assert.equal(await recordError({ source: "client", message: "ilgisiz" }, { db: acik, now: t(202), alert }), "updated");
    // Açılmadıysa tek deneme, sonra bir dakika hiç
    assert.equal(await recordError({ source: "server", message: "e", digest: "adres-1" }, { db: kapali, now: t(203), alert }), "error");
    for (let i = 0; i < 10; i++) assert.equal(await recordError({ source: "server", message: `f${"x".repeat(i)}`, digest: "adres-1" }, { db: kapali, now: t(204 + i), alert }), "throttled");
    assert.equal(deneme, 2);
    // Bir dakikada açılmayacağı belli olanlar hiç denenmez
    for (const sinif of ["kota", "kimlik", "sertifika", "ayar"] as const) {
      resetErrorGates();
      assert.equal(await recordError({ source: "action", message: "g", digest: `${sinif}-1` }, { db: kapali, now: t(300), alert }), "throttled", sinif);
    }
    assert.equal(deneme, 2);
  } finally {
    console.error = eski;
    resetErrorGates();
  }
  // Ayarlar › Hata kaydı ekrandaki kodu aynen gösterir
  assert.equal(sanitizeEntry({ source: "server", message: "x", digest: "yanit_yok-4294967295" }).digest, "yanit_yok-4294967295");
});

test("yazma kapısı: elle kapatılınca bir dakika yazılmaz, sayılar bekler", () => {
  const kapi = createWriteGate({ perKeyMs: 0 });
  kapi.close(1_000);
  assert.equal(kapi.take("a", 1_000), null);
  assert.equal(kapi.take("a", 60_999), null);
  assert.equal(kapi.take("a", 61_000), 3);
});

// ---------------------------------------------------------------- Metin

test("metinler: başlık noktasız, cümleler noktayla biter; iki dilde aynı alanlar", () => {
  for (const lang of ["tr", "en"] as const) {
    const m = kitMetin[lang].hata.kapali;
    assert.equal(m.baslik, BASLIK[lang]);
    assert.doesNotMatch(m.baslik, /\.$/);
    assert.deepEqual(Object.keys(m.neden).sort(), [...KAPALI_SINIFLARI].sort());
    assert.doesNotMatch(m.musteri.baslik, /\.$/);
    for (const c of [...Object.values(m.neden), m.veri, m.kendiliginden, m.musteri.metin]) assert.match(c, /^[A-ZÇĞİÖŞÜ].*\.$/, c);
    assert.ok(m.sahip.endsWith(YOL), m.sahip);
  }
});
