// Deneme sürerken stok uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı): saf kural, iki dilin cümlesi, onay adımının çizimi
// ve sayfaların bağı. Veritabanından okuması: tests/deneme-uyarisi-db.test.ts.
// Çalıştırma: npx tsx --test tests/deneme-uyarisi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { bildirimKaniti, denemeUyarisiOf, kasaDenemede, STOK_KORUYAN_SEVIYE } from "../src/lib/perakende/deneme-uyarisi";
import { denemeUyarisiMetni } from "../src/lib/perakende/deneme-uyarisi-metin";
import { fisMetinleri } from "../src/lib/perakende/mal-kabul-metin";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { STOK_SOZLESME_SEVIYESI } from "../src/lib/perakende/stok-kasa";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const yok = async () => ({ ok: false, error: "" });
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }) });
stub("../src/server/actions/stok-belgesi", { stokSayiminiOnayla: yok, stokSayimCihazlari: yok, stokSayiminiBitir: yok, stokSaymayaDevam: yok, stokBelgesiniIptalEt: yok, stokBelgesiniGeriCek: yok });

const read = (f: string) => readFileSync(f, "utf8");
const metin = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const TR = "Denemeyi henüz bitirmeyin: stoğu koruyan kasa sürümünü bekleyin";
const EN = "Don't finish the trial yet: wait for the till version that keeps the stock";
const ONCE = new Date("2026-12-20T18:00:00Z");
const SONRA = new Date("2026-12-21T18:00:00Z");

test("kural: denemedeki kasa seviye 4'ün altındaysa ya da seviyesi bilinmiyorsa uyarı; gerçek kullanımda, stoksuz mağazada ve kafede yok", () => {
  const denemede = { stokVar: true, sonDeneme: SONRA, sonGercek: null, seviye: 3 };
  for (const seviye of [null, 0, 1, 2, 3]) assert.equal(denemeUyarisiOf({ ...denemede, seviye }), "bekle", `seviye ${seviye}`);
  for (const seviye of [4, 5]) assert.equal(denemeUyarisiOf({ ...denemede, seviye }), null, `seviye ${seviye}`);
  assert.equal(denemeUyarisiOf({ ...denemede, stokVar: false }), null, "stoğu kapalı mağaza ve kafe");
  assert.equal(denemeUyarisiOf({ ...denemede, sonDeneme: null }), null, "kasa hiç bildirmedi");
  assert.equal(denemeUyarisiOf({ ...denemede, sonDeneme: null, sonGercek: SONRA }), null, "gerçek kullanım");
  assert.equal(STOK_KORUYAN_SEVIYE > STOK_SOZLESME_SEVIYESI, true, "bugünkü sözleşmede stoğu koruyan seviye yok");
});

test("son bildirim belirler: gerçek kullanımın bildirimi denemeyi kapatır, yeni kasanın denemesi yeniden açar", () => {
  assert.equal(kasaDenemede({ sonDeneme: ONCE, sonGercek: SONRA }), false);
  assert.equal(kasaDenemede({ sonDeneme: SONRA, sonGercek: ONCE }), true);
  assert.equal(kasaDenemede({ sonDeneme: ONCE, sonGercek: ONCE }), false, "aynı an: satış yapan mağazaya yazılmaz");
});

test("hangi kasa: kayıttaki kimlikle bildirim varsa yalnız o; yoksa kayıttan sonraki denemeyi kasanın kendisi, öncekini herhangi biri kapatır", () => {
  const gun = (n: number) => new Date(Date.UTC(2026, 11, n));
  const b = (kasa: string | null, deneme: boolean, n: number) => ({ kasa, deneme, an: gun(n) });
  const denemede = (kimlik: string | null, baglandi: number | null, ...x: ReturnType<typeof b>[]) =>
    kasaDenemede(bildirimKaniti(x, baglandi === null ? null : { kimlik, at: gun(baglandi).toISOString() }));
  assert.equal(denemede("A", 1), false, "bildirim yok");
  assert.equal(denemede("A", 1, b("A", true, 2), b("B", false, 3)), true, "kayıttaki kasa denemede, öteki gün kapattı");
  assert.equal(denemede("A", 1, b("A", false, 2), b("B", true, 3)), false, "kayıttaki kasa gerçek satışta, öteki denemede");
  assert.equal(denemede("A", 4, b("A", false, 2), b(null, true, 3)), true, "kimliği bırakılmış belge");
  for (const kimlik of ["K", null]) {
    assert.equal(denemede(kimlik, 1, b("A", true, 2)), true, "tek kasa, kimliği kayıttakinden farklı");
    assert.equal(denemede(kimlik, 1, b("A", true, 2), b("A", false, 3)), false, "tek kasa gerçek satışa geçti");
    assert.equal(denemede(kimlik, 1, b("A", true, 2), b("B", false, 3)), true, "ikinci kasa gün kapattı");
    assert.equal(denemede(kimlik, 3, b("A", true, 2), b("B", false, 4)), false, "yerine bağlanan kasa gerçek satışta");
    assert.equal(denemede(kimlik, 3, b("A", true, 2)), true, "yerine bağlanan kasa henüz bildirmedi");
  }
  assert.equal(denemede(null, null, b("A", true, 2), b("B", false, 3)), false, "kayıt yok: en yeni bildirim");
  assert.equal(kasaDenemede(bildirimKaniti([b("A", true, 2)], { kimlik: null, at: "" })), true, "kaydın anı okunamıyor");
});

test("cümle iki dilde sabit; kasayı güncellemeye, denemeyi bitirmeye ya da sayımı iptale göndermez", () => {
  assert.deepEqual([denemeUyarisiMetni("tr").uyari.bekle, denemeUyarisiMetni("en").uyari.bekle], [TR, EN]);
  assert.equal(denemeUyarisiMetni(null).uyari.bekle, TR);
  for (const dil of ["tr", "en"] as const) {
    const m = denemeUyarisiMetni(dil);
    assert.doesNotMatch(`${m.uyari.bekle} ${m.belge}`, /güncelle|update|iptal|cancel/i, dil);
    // Sayımın deneme notu ve açılış sayımının reddi denemenin bitmesini beklemeye ya da bitirmeye çağırmaz
    for (const x of [onayMetinleri(dil).egitimUyarisi, magazaHata[dil].belge.acilis.deneme]) {
      assert.match(x, /deneme kipinde|eğitim kipinde|training mode/, dil);
      assert.doesNotMatch(x, /bitince|silinir|once|ends|cleared/, `${dil}: ${x}`);
    }
  }
});

test("onay adımı: uyarı kartta yazar, Onayla bugünkü gibi açık; uyarı yokken çizim aynı", async () => {
  const { SayimOnayPaneli } = await import("../src/components/magaza/sayim-onay-paneli");
  for (const [dil, cumle] of [["tr", TR], ["en", EN]] as const) {
    const ciz = (denemeUyari?: "bekle") =>
      metin(renderToStaticMarkup(createElement(SayimOnayPaneli, { belgeId: 7, surum: 3, dil, ozet: { farkOlan: 1, eksik: 1, fazla: 0, sayilmayan: 0, sayilmayanBeklenen: 0 }, egitim: true, kasa: "destekliyor", ...(denemeUyari ? { denemeUyari } : {}) })));
    const dugme = (h: string) => /<button[^>]*data-onayla=""[^>]*>/.exec(h)?.[0] ?? "";
    const uyarili = ciz("bekle");
    assert.ok(uyarili.includes(cumle), dil);
    assert.ok(uyarili.includes(onayMetinleri(dil).egitimUyarisi), `${dil}: kipin notu da durur`);
    assert.ok(dugme(uyarili), `${dil}: Onayla çizilir`);
    assert.doesNotMatch(dugme(uyarili), /disabled=""/, `${dil}: uyarı onayı kapatmaz`);
    assert.equal(ciz().includes(cumle), false, `${dil}: gerçek kullanımda uyarı yok`);
    assert.equal(dugme(ciz()), dugme(uyarili), `${dil}: düğme aynı`);
  }
});

test("denemede uygulanmış belge: kasa hâlâ denemedeyken yeniden girilmesi istenmez; sonra bugünkü not", async () => {
  const { DenemeUyarisi } = await import("../src/components/magaza/deneme-uyarisi");
  for (const [dil, cumle] of [["tr", TR], ["en", EN]] as const) {
    const ciz = (belge: boolean) => metin(renderToStaticMarkup(createElement(DenemeUyarisi, { tur: "bekle", dil, belge })));
    const m = denemeUyarisiMetni(dil);
    assert.ok(ciz(true).includes(m.belge) && ciz(true).includes(cumle), dil);
    assert.equal(ciz(false).includes(m.belge), false, dil);
    assert.equal(ciz(true).includes(fisMetinleri(dil).egitimNotu), false, dil);
  }
  const belge = read("src/app/panel/magaza/_fis/belge.tsx");
  assert.match(belge, /d === "uygulandi_egitim" \? denemeUyarisiOku\(k\.sube\) : null/, "yalnız denemede uygulanmış belgede okunur");
});

test("sayfaların bağı: kapı kapalıyken okunmaz; onay adımında yalnız yetkilinin incelemedeki sayımında; sunucu eylemi bakmaz", () => {
  const stok = read("src/app/panel/magaza/stok/page.tsx");
  assert.ok(stok.indexOf("if (!k.acik)") < stok.indexOf("denemeUyarisiOku(k.sube)"), "kafede ve kapalı mağazada sorgu yok");
  assert.match(stok, /<DenemeUyarisi tur=\{uyari\} dil=\{k\.dil\} \/>/);
  assert.match(read("src/app/panel/magaza/sayim/[id]/page.tsx"), /y && sonra\.durum === "incelemede" \? await denemeUyarisiOku\(k\.sube\) : null/);
  assert.equal(read("src/components/magaza/sayim-onay-paneli.tsx").match(/<DenemeUyarisi /g)?.length, 2, "kartta ve pencerede");
  for (const f of ["src/server/actions/stok-belgesi.ts", "src/server/perakende/stok-belgesi.ts"]) assert.doesNotMatch(read(f), /deneme-uyarisi/, `${f}: onayın kuralı değişmez`);
});
