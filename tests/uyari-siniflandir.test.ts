// Hatanın nedeni (src/lib/uyari/siniflandir.ts) gerçek hata nesneleriyle: postgres.js, drizzle, fetch, zaman aşımı, Next'in
// "eylem bulunamadı" hatası, yüklenemeyen ekran dosyası. Tanınmayan hatanın iletisi ekrana, bildirime ve kopyaya hiç çıkmaz;
// "Kaydedilmedi" yalnız hiçbir şey yazılmadığı kesinse yazılır.
// Çalıştırma: npx tsx --test tests/uyari-siniflandir.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { DrizzleQueryError } from "drizzle-orm";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import postgres from "postgres";

import { cozHata, ingilizceIletiMi } from "../src/lib/dil/hata";
import { digestOku, ekranHatasi, istekHatasi, KAPALI_KODLARI, sunucuHatasi, uyariDigesti, yeniKayitNo } from "../src/lib/uyari/siniflandir";
import { dosyaCumlesi, ekranMetni, islemCumlesi, istekCumlesi, uyariOku } from "../src/lib/uyari/cumle";
import { KODLAR, type UyariKodu } from "../src/lib/uyari/uyari-metin";
import { TASINIYOR_KODU } from "../src/lib/tasiniyor-metin";
import { KAPALI_SINIFLARI } from "../src/lib/veritabani-kapali";
import { kapaliIsaretle } from "../src/server/db/kapali";

type PgHatasi = new (x: Record<string, unknown>) => Error & { code: string };
const PostgresError = (postgres as unknown as { PostgresError: PgHatasi }).PostgresError;
/** postgres.js'in kendi hata sınıfı, drizzle'ın sardığı hâliyle (eylemde gelen budur) */
const pg = (code: string, message = "uydurma", ek: Record<string, unknown> = {}) => new DrizzleQueryError("insert into x values ($1)", ["Ayşe 0532 000 00 00"], new PostgresError({ code, message, severity: "ERROR", routine: "x", ...ek }));
const kodlu = (digest: string) => Object.assign(new Error("An error occurred in the Server Components render."), { digest });

test("kapalı veritabanı: sekiz sınıfın her biri kendi kodunda, sınıf hatanın kodundan okunur", () => {
  assert.deepEqual(KAPALI_KODLARI, { kota: "P-101", dolu: "P-102", kimlik: "P-103", adres: "P-104", sertifika: "P-105", ayar: "P-106", yanit_yok: "P-107", baska: "P-108" });
  for (const sinif of KAPALI_SINIFLARI) {
    const h = sunucuHatasi(kodlu(`${sinif}-314159`));
    assert.deepEqual([h.kod, h.kapali], [KAPALI_KODLARI[sinif], sinif]);
    assert.deepEqual(digestOku(`${sinif}-314159`), { kod: KAPALI_KODLARI[sinif], kayit: "314159" });
  }
  // Gerçek nesne: veritabanı katmanının işaretlediği hata
  const kota = new DrizzleQueryError("select 1", [], new PostgresError({ code: "53000", message: "exceeded the compute time quota" }));
  kapaliIsaretle(kota);
  assert.equal(sunucuHatasi(kota).kod, "P-101");
  // Aynı ağ kodu başka bir hizmetten de gelir: veritabanı katmanının işareti yoksa veritabanı suçlanmaz
  assert.equal(sunucuHatasi(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })).kod, "P-900");
});

test("veritabanının kendi hataları: SQLSTATE'e göre", () => {
  const beklenen: [string, UyariKodu, Error][] = [
    ["yer kalmadı", "P-109", pg("53100", "could not extend file")],
    ["panel taşınıyor (salt okunur)", "P-112", pg("25006", "cannot execute INSERT in a read-only transaction")],
    ["süre doldu", "P-110", pg("57014", "canceling statement due to statement timeout")],
    ["tablo yok", "P-111", pg("42P01", 'relation "x" does not exist')],
    ["sütun yok", "P-111", pg("42703", 'column "x" does not exist')],
    ["aynı kayıt", "P-301", pg("23505", "duplicate key value", { detail: "Key (name)=(Ayşe) already exists." })],
    ["silinen kayıt kullanılıyor", "P-302", pg("23503", 'update or delete on table "a" violates foreign key constraint "f" on table "b"', { detail: 'Key (id)=(1) is still referenced from table "b".' })],
    ["silinen kayıt kullanılıyor, Postgres 18", "P-302", pg("23001", 'update or delete on table "a" violates RESTRICT setting of foreign key constraint "f" on table "b"')],
    ["seçilen kayıt silinmiş", "P-303", pg("23503", 'insert or update on table "b" violates foreign key constraint "f"', { detail: 'Key (a_id)=(9) is not present in table "a".' })],
    ["sıra çakıştı", "P-304", pg("40001", "could not serialize access")],
    ["kilitlenme", "P-304", pg("40P01", "deadlock detected")],
    ["işin kendi zaman aşımı", "P-110", new DOMException("The operation was aborted due to timeout", "TimeoutError")],
    ["kesilen iş", "P-110", new DOMException("This operation was aborted", "AbortError")],
    ["yabancı anahtar, yönü okunamıyor", "P-900", pg("23503", "başka dilde bir ileti")],
    ["tanınmayan", "P-900", new TypeError("x is not a function")],
  ];
  for (const [ad, kod, e] of beklenen) assert.equal(sunucuHatasi(e).kod, kod, ad);
  for (const e of [null, undefined, "metin", 5, {}, Object.assign(new Error("x"), { cause: null })]) assert.equal(sunucuHatasi(e).kod, "P-900");
  // Kendine dönen neden zinciri
  const halka = new Error("a") as Error & { cause?: unknown };
  halka.cause = halka;
  assert.equal(sunucuHatasi(halka).kod, "P-900");
});

test("sayfa hatası: Next'in numarası kayıt numarası olur; tarayıcıdaki hata ayrı kod", async () => {
  const acik = { cevrimici: true };
  assert.deepEqual(digestOku("2801426190"), { kod: "P-900", kayit: "2801426190" });
  assert.deepEqual(digestOku("2801426190@E394"), { kod: "P-900", kayit: "2801426190" });
  assert.deepEqual(digestOku("P-900.483920"), { kod: "P-900", kayit: "483920" });
  assert.deepEqual(digestOku(TASINIYOR_KODU), { kod: "P-112", kayit: null }, "sabittir: olayın numarası yok");
  for (const yabanci of ["NEXT_REDIRECT;x", "D-1", "kota", "kota-x", "P-777.5", "", null, undefined, 7]) assert.equal(digestOku(yabanci), null, String(yabanci));
  assert.deepEqual([ekranHatasi(kodlu("2801426190"), acik).kod, ekranHatasi(kodlu("2801426190"), acik).kayit], ["P-900", "2801426190"]);
  assert.equal(ekranHatasi(kodlu("D-1"), acik).kod, "P-900", "sunucudan gelen tanınmayan numara");
  assert.equal(ekranHatasi(kodlu("kota-5"), acik).kapali, "kota");
  assert.equal(ekranHatasi(new Error("Cannot read properties of undefined"), acik).kod, "P-901");
  // Eski sekme: sunucu eylemi tanımıyor (kesin) ya da ekranın dosyası yüklenemedi (büyük olasılıkla)
  assert.deepEqual([ekranHatasi(new UnrecognizedActionError("x"), acik).kod, ekranHatasi(new UnrecognizedActionError("x"), acik).kesin], ["P-204", true]);
  const parca = Object.assign(new Error("Failed to load chunk /_next/static/chunks/a.js"), { name: "ChunkLoadError" });
  for (const e of [parca, new TypeError("Failed to fetch dynamically imported module: /x.js"), new TypeError("Importing a module script failed.")])
    assert.deepEqual([ekranHatasi(e, acik).kod, ekranHatasi(e, acik).kesin], ["P-204", false], e.message);
  // İnternet yokken dosyanın yüklenememesi sürümden değildir
  assert.equal(ekranHatasi(parca, { cevrimici: false }).kod, "P-201");
  const ag = await fetch("http://127.0.0.1:1/").then(() => assert.fail("bağlanmamalı"), (e: unknown) => e);
  assert.ok(ag instanceof TypeError, "gerçek ağ hatası");
  assert.equal(ekranHatasi(ag, acik).kod, "P-202");
  assert.equal(ekranHatasi(ag, { cevrimici: false }).kod, "P-201");
  // Sunucudan numarayla gelen hata sonradan kopan internete yorulmaz
  assert.equal(ekranHatasi(kodlu("2801426190"), { cevrimici: false }).kod, "P-900");
});

test("atılan eylem: internet yokken başlayan istek hiç gitmemiştir, ötekinde yanıt gelmemiştir", async () => {
  const ag = await fetch("http://127.0.0.1:1/").catch((e: unknown) => e);
  assert.equal(istekHatasi(ag, { gitmedi: true }).kod, "P-201");
  assert.equal(istekHatasi(ag, { gitmedi: false }).kod, "P-202");
  for (const ileti of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) assert.equal(istekHatasi(new TypeError(ileti), { gitmedi: false }).kod, "P-202", ileti);
  assert.equal(istekHatasi(new DOMException("signal timed out", "TimeoutError"), { gitmedi: false }).kod, "P-203");
  assert.equal(istekHatasi(new UnrecognizedActionError("x"), { gitmedi: false }).kod, "P-204");
  assert.equal(istekHatasi(new TypeError("x is not a function"), { gitmedi: false }).kod, "P-901", "tarayıcının kendi hatası");
  assert.deepEqual([istekHatasi(kodlu("77001"), { gitmedi: false }).kod, istekHatasi(kodlu("77001"), { gitmedi: false }).kayit], ["P-900", "77001"]);
  assert.equal(istekHatasi(kodlu("yanit_yok-3"), { gitmedi: false }).kapali, "yanit_yok");
});

test("cümleler: 'Kaydedilmedi' yalnız kesinse; yazılmış olabilecek her durumda 'yapılmış olabilir'", () => {
  const h = (kod: UyariKodu, e: Error) => ({ ...sunucuHatasi(e), kod });
  const kesin = (e: Error, yazildi: boolean, dil: "tr" | "en" = "tr") => islemCumlesi({ ...sunucuHatasi(e), kayit: "483920", yazildi }, dil);
  assert.equal(kesin(kodlu("kota-1"), false), "Kaydedilmedi: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Önceki kayıtlarınız duruyor. (P-101)");
  assert.equal(kesin(kodlu("kota-1"), false, "en"), "Not saved: the panel can’t reach its database (monthly quota used up). Your earlier records are safe. (P-101)");
  assert.equal(kesin(kodlu("yanit_yok-1"), false), "Veritabanı yanıt vermedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, yoksa yeniden deneyin. (P-107)");
  assert.equal(kesin(kodlu("yanit_yok-1"), false, "en"), "The database didn’t answer; it may have been saved. Reload and check, then try again if it’s missing. (P-107)");
  assert.equal(kesin(pg("23505"), false), "Kaydedilmedi: aynı ad, numara, gün ya da fotoğrafla bir kayıt zaten var. (P-301)");
  // Kullanılan kayıt: eylem önce başka bir şey yazdıysa o da söylenir
  const kullanilan = pg("23503", "x is still referenced from table y");
  assert.equal(kesin(kullanilan, false), "Bu kayıt başka yerlerde kullanıldığı için silinemez (P-302)");
  for (const dil of ["tr", "en"] as const) assert.match(kesin(kullanilan, true, dil), dil === "tr" ? /silinemedi; işin bir bölümü yapılmış olabilir\. .+\(P-302\)$/ : /part of it may have been saved\. .+\(P-302\)$/);
  assert.equal(kesin(pg("23505"), false, "en"), "Not saved: a record with the same name, number, day or photo already exists. (P-301)");
  assert.equal(kesin(pg("40P01"), false), "Aynı kaydı o anda başkası da değiştiriyordu; hiçbir şey yazılmadı. Yeniden deneyin. (P-304, kayıt 483920)");
  assert.equal(kesin(new Error("x"), false), "İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın. (P-900, kayıt 483920)");
  assert.equal(kesin(new Error("x"), false, "en"), "Couldn’t finish: something failed inside the panel. Reload and check whether it was saved. (P-900, record 483920)");
  assert.ok(h("P-101", new Error("x")).kod === "P-101");
  const KESIN = /kaydedilmedi|gönderilmedi|hiçbir şey yazılmadı|not saved|not sent|nothing was saved/i;
  const BELKI = /olabilir|bakın|may have|check/i;
  // Eylem bu hatadan önce bir şey yazmışsa (işlemin dışında) hiçbir kod "Kaydedilmedi" demez
  for (const e of [...KAPALI_SINIFLARI.map((x) => kodlu(`${x}-1`)), pg("23505"), pg("25006"), pg("23001"), pg("23503", 'insert or update on table "b" violates'), pg("40001"), pg("57014"), new Error("x")])
    for (const dil of ["tr", "en"] as const) {
      const metin = kesin(e, true, dil);
      assert.doesNotMatch(metin, KESIN, metin);
      assert.match(metin, BELKI, metin);
    }
  // Bağlantı kurulmuş ve kopmuş olabilir: işlem yazılmış, yanıtı düşmüş olabilir
  for (const sinif of ["dolu", "yanit_yok", "baska"] as const) assert.match(kesin(kodlu(`${sinif}-1`), false), /yapılmış olabilir/, sinif);
  // Açık bağlantının üstünde düşen ağ (oku, yaz): sınıfı "adres" olsa da istek gitmiştir
  const kopan = Object.assign(kodlu("adres-1"), { cause: Object.assign(new Error("read EHOSTUNREACH"), { code: "EHOSTUNREACH", syscall: "read" }) });
  assert.doesNotMatch(kesin(kopan, false), KESIN);
  // Sonuç tarayıcıda öğrenilir
  for (const tur of ["kayit", "gonder", "oku"] as const)
    for (const dil of ["tr", "en"] as const) {
      for (const kod of ["P-202", "P-203"] as const) assert.doesNotMatch(istekCumlesi({ kod, kapali: null, kayit: null }, tur, dil), KESIN, `${kod} ${tur}`);
      for (const sinif of KAPALI_SINIFLARI) assert.doesNotMatch(istekCumlesi({ kod: KAPALI_KODLARI[sinif], kapali: sinif, kayit: "1" }, tur, dil), KESIN, `atılan eylem, ${sinif}`);
      if (tur === "oku") for (const kod of ["P-201", "P-204"] as const) assert.doesNotMatch(istekCumlesi({ kod, kapali: null, kayit: null }, tur, dil), KESIN, `${kod}: kayıt olmayan iş`);
    }
  assert.equal(istekCumlesi({ kod: "P-201", kapali: null, kayit: null }, "kayit", "tr"), "Kaydedilmedi: bu cihazda internet yok. Bağlanınca yeniden deneyin. (P-201)");
  assert.equal(istekCumlesi({ kod: "P-202", kapali: null, kayit: null }, "kayit", "tr"), "Panelden yanıt gelmedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin. (P-202)");
  assert.equal(istekCumlesi({ kod: "P-204", kapali: null, kayit: null }, "kayit", "en"), "Not saved: the panel was updated and this tab is old. Reload and try again. (P-204)");
});

test("kod metnin kendisinde: iki dilde okunur, aynı kalır; İngilizce sayfada Türkçe gelen cümle çevrilir", () => {
  const ornekler = [
    ...(Object.keys(KODLAR) as UyariKodu[]).filter((k) => !k.startsWith("P-2") && k !== "P-401").map((kod) => ({ kod, kapali: KAPALI_SINIFLARI.find((x) => KAPALI_KODLARI[x] === kod) ?? null })),
  ];
  for (const { kod, kapali } of ornekler)
    for (const yazildi of [true, false]) {
      const [tr, en] = (["tr", "en"] as const).map((dil) => islemCumlesi({ kod, kapali, kesinYazilmadi: true, kayit: "483920", yazildi }, dil));
      const kayit = kapali || ["P-112", "P-301", "P-302", "P-303"].includes(kod) ? null : "483920";
      assert.deepEqual(uyariOku(tr), { kod, kayit }, tr);
      assert.deepEqual(uyariOku(en), { kod, kayit }, en);
      assert.notEqual(tr, en);
      assert.equal(cozHata(tr, "en"), en);
      assert.ok(ingilizceIletiMi(en), en);
    }
  assert.equal(uyariOku("Tutar sıfırdan büyük olmalı"), null);
  assert.equal(uyariOku("Fatura (P-101) eklendi"), null, "yalnız sonda");
  assert.equal(uyariOku("Olmayan kod (P-777)"), null);
  assert.equal(uyariOku("Masa adı değişti (P-101)")?.kod, "P-101");
});

test("tanınmayan hatanın iletisi hiçbir metne çıkmaz", () => {
  const SIR = ["sk-uydurma1234567890abcdef", "postgres://u:p@db.ornek.test/x", "Ayşe Yılmaz", "0532 000 00 00", "ayse@ornek.test", "1.250,00", "192.0.2.7"];
  for (const e of [new Error(SIR.join(" ")), pg("57014", SIR.join(" ")), pg("23505", SIR.join(" "), { detail: SIR.join(" ") }), Object.assign(new Error(SIR.join(" ")), { digest: "2801426190", name: SIR[0] })]) {
    const s = sunucuHatasi(e);
    const metinler = [
      ...(["tr", "en"] as const).flatMap((dil) => [
        islemCumlesi({ ...s, kayit: "1", yazildi: false }, dil),
        dosyaCumlesi("disa", s, "1", dil),
        istekCumlesi(istekHatasi(e, { gitmedi: false }), "kayit", dil),
        ...Object.values(ekranMetni(ekranHatasi(e, { cevrimici: true }), dil)),
      ]),
    ].join("\n");
    for (const x of SIR) assert.ok(!metinler.includes(x), x);
  }
});

test("dosya hazırlanamadı: nedeni ve kayıt numarası", () => {
  assert.equal(dosyaCumlesi("disa", sunucuHatasi(new Error("x")), "483920", "tr"), "Dışa aktarım dosyası hazırlanamadı: panelin içinde bir sorun oldu. Verileriniz duruyor; yeniden deneyin. (P-401, kayıt 483920)");
  assert.equal(dosyaCumlesi("rapor", sunucuHatasi(kodlu("kota-1")), "1", "en"), "Couldn’t prepare the report file: the panel can’t reach its database (monthly quota used up). Your data is safe; try again. (P-401, record 1)");
  assert.match(dosyaCumlesi("paket", sunucuHatasi(pg("57014")), "1", "tr"), /^Muhasebe paketi hazırlanamadı: işlem çok uzun sürdü\. /);
  assert.match(dosyaCumlesi("aylik", sunucuHatasi(pg("42P01")), "1", "tr"), /^Aylık muhasebe dosyası hazırlanamadı: /);
});

test("kayıt numarası altı hane; hata kaydının süzgecinden geçen biçimde yazılır ve ekrandaki gibi okunur", () => {
  for (let i = 0; i < 200; i++) assert.match(yeniKayitNo(), /^[1-9]\d{5}$/);
  assert.equal(uyariDigesti("P-900", "483920"), "P-900.483920");
  assert.match(uyariDigesti("P-900", "483920"), /^[\w;:.-]{1,64}$/);
});
