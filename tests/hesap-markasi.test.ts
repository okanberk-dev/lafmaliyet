// Panelde hesabın markası (src/lib/eposta-marka.ts › hesapMarkasiOf; docs/DIL.md › Panelin adı): mağazaya ya da yurt dışı
// şubesine bağlı hesap kafenin adını görmez, şubesinin ve panelin adını görür; yönetici (mağaza seçiliyken de), şubesiz
// personel ve kafe hesabı bugünkü metinleri görür. Kural e-postanınkiyle aynı işlevlerden.
// Çalıştırma: npx tsx --test tests/hesap-markasi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";
import vm from "node:vm";

import { PDFDocument } from "pdf-lib";
import { createElement, type ReactElement, type ReactNode } from "react";

import { girisMetin } from "../src/app/giris/giris-metin";
import { hesapMetin } from "../src/app/panel/hesap/hesap-metin";
import { kabukMetin } from "../src/components/panel/kabuk-metin";
import { mobileTitleFor } from "../src/components/panel/nav";
import { kafesizBaslik, PageHeader } from "../src/components/panel/page-header";
import { kitMetin } from "../src/components/ui/kit-metin";
import { authMetin } from "../src/lib/auth-metin";
import { buildMonthReport } from "../src/lib/checklist-month";
import { OTURUM_DILI_CEREZI } from "../src/lib/dil/cerez";
import { hesapMarkasiOf } from "../src/lib/eposta-marka";
import { MARKA_CEREZI, MARKA_SCRIPT, markaCereziMetni } from "../src/lib/marka-cerez";
import { markaMetin } from "../src/lib/marka-metin";
import { TOTP_ISSUER_ASIL, otpauthUri } from "../src/server/auth/totp";
import { renderChecklistMonthPdf } from "../src/server/checklists/month-pdf";
import { renderShiftPdf } from "../src/server/vardiya/pdf";
import { canliKur, motorOrtami, zamanla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const SUBELER = [
  { id: "tuzla", name: "Tuzla", country: "TR", businessType: "kafe" },
  { id: "nairobi", name: "Nairobi", country: "KE", businessType: "retail" },
  { id: "izmir", name: "İzmir Mağaza", country: "TR", businessType: "retail" },
  { id: "berlin", name: "Berlin", country: "DE", businessType: "kafe" },
] as unknown as Parameters<typeof hesapMarkasiOf>[0] & { id: string; name: string }[];

const require = createRequire(import.meta.url);
require.extensions[".css"] = (m) => {
  m.exports = {};
};

let Sidebar: (p: Record<string, unknown>) => ReactNode;
before(async () => {
  canliKur();
  Sidebar = (await import("../src/components/panel/sidebar")).Sidebar as never;
});

test("marka hesabın bağlı olduğu şubeden: mağaza ve yurt dışı panelin adı, kafe, yönetici ve şubesiz personel bugünkü", () => {
  const m = (branchId: string | null, subeKapsami: string[] | null = null) => hesapMarkasiOf(SUBELER, { branchId, subeKapsami });
  assert.deepEqual(["nairobi", "izmir", "berlin", "tuzla"].map((id) => m(id)), ["asil", "asil", "asil", "laffogato"]);
  // Yönetici ve şubesiz personel: seçili şube kurala girmez, hesabın şubesi yok
  assert.equal(m(null), "laffogato");
  // Şubelerle sınırlı yönetici: e-postadaki gibi, bütün şubeleri mağaza ya da yurt dışıysa
  assert.deepEqual([m(null, ["nairobi"]), m(null, ["nairobi", "berlin"]), m(null, ["nairobi", "tuzla"])], ["asil", "asil", "laffogato"]);
});

/** Kabuğun telefon üst çubuğu ve kenar çubuğu, markayla: yazılan metin ve ana sayfa bağlantılarının adları */
function kabuk(marka?: { ad: string | null } | null) {
  const ortam = sahteOrtam(motorOrtami(zamanla()));
  const kok = document.documentElement;
  Object.assign(kok, { dataset: {} });
  try {
    const s = sahne(Sidebar as (p: object) => ReactNode, { user: { id: 7, name: "Deneme", email: "deneme@ornek.com", role: "staff" }, branch: { scope: "nairobi", branches: [] }, ...(marka === undefined ? {} : { marka }) });
    const baglantilar = s.bul((e) => typeof e.props["aria-label"] === "string" && e.props.href !== undefined).map((e) => String(e.props["aria-label"]));
    const profil = s.bul((e) => turAdi(e) === "PanelProfileMenu").map((e) => e.props.kafesiz);
    const metin = yazi(s.agac);
    const isaret = kok.dataset.marka;
    s.kaldir();
    assert.equal(kok.dataset.marka, undefined, "kabuk kalkınca işaret de");
    return { baglantilar: [...new Set(baglantilar)].filter((b) => /ana sayfa/.test(b)), metin, profil, isaret };
  } finally {
    ortam.kaldir();
  }
}

test("kabuk: bağlı hesapta ilk satır şubenin adı, ikinci satır panelin adı; öbür hesapta bugünkü iki satır", () => {
  const kafe = kabuk();
  assert.deepEqual(kafe, kabuk(null));
  assert.deepEqual(kafe.baglantilar, ["L'Affogato, ana sayfa"]);
  assert.match(kafe.metin, /L'AffogatoYönetim paneli|L'Affogato\s*Yönetim paneli/);
  assert.deepEqual([...new Set(kafe.profil)], [false]);
  const magaza = kabuk({ ad: "Nairobi" });
  assert.deepEqual(magaza.baglantilar, ["Nairobi, ana sayfa"]);
  assert.match(magaza.metin, /Nairobi\s*Asil yönetim paneli/);
  assert.doesNotMatch(magaza.metin, /Affogato/);
  assert.deepEqual([...new Set(magaza.profil)], [true], "kafelerin sitesine bağlantı yok");
  // Birden çok mağazası olan sınırlı yönetici: yalnız panelin adı, bir kez
  const cok = kabuk({ ad: null });
  assert.deepEqual(cok.baglantilar, ["Asil yönetim paneli, ana sayfa"]);
  assert.doesNotMatch(cok.metin, /Affogato|Asil yönetim paneli\s*Asil yönetim paneli/);
});

test("menüde olmayan adresin başlığı: varsayılan bugünkü, bağlı hesapta panelin adı", () => {
  assert.equal(mobileTitleFor("/panel/olmayan"), "L'Affogato");
  assert.equal(mobileTitleFor("/panel/olmayan", markaMetin.en.panelAdi), "Asil admin panel");
  assert.equal(mobileTitleFor("/panel/kasa", markaMetin.en.panelAdi), mobileTitleFor("/panel/kasa"));
});

test("kapalı ekranın başlığı: kafeyi anan açıklama kalkar, öbür açıklama ve başlık durur", () => {
  const b = (description: string) => (kafesizBaslik(createElement(PageHeader, { title: "Siparişler", description })) as ReactElement<{ title: string; description?: string }>).props;
  assert.deepEqual([b("laffogato.net'ten siparişler").title, b("laffogato.net'ten siparişler").description, b("Masa çağrıları").description], ["Siparişler", undefined, "Masa çağrıları"]);
  assert.equal(kafesizBaslik(null), null);
});

test("bulunamayan adres: mağaza hesabında panelin işareti, misafirde ve kafede bugünkü sayfa; sayfa önceden çizili kalır", () => {
  /** Boyamadan önceki betiğin <html>'e yazdığı işaret */
  const isaret = (cookie: string) => {
    const document = { cookie, documentElement: { dataset: {} as Record<string, string> } };
    vm.runInNewContext(MARKA_SCRIPT, { document });
    return document.documentElement.dataset.marka;
  };
  assert.deepEqual(["", "baska=asil", `x${MARKA_CEREZI}=asil`, `${MARKA_CEREZI}=laffogato`, `${MARKA_CEREZI}=asilx`].map(isaret), [undefined, undefined, undefined, undefined, undefined]);
  assert.deepEqual([`${MARKA_CEREZI}=asil`, `a=1; ${MARKA_CEREZI}=asil; b=2`].map(isaret), ["asil", "asil"]);
  // Kabuk yazar ve siler: kafede çerez hiç oluşmaz, eskisi kalmaz
  assert.equal(markaCereziMetni("", false, true), null);
  assert.equal(markaCereziMetni(`${MARKA_CEREZI}=asil`, true, true), null);
  assert.match(markaCereziMetni("", true, true) ?? "", /^ladmin-oturum-marka=asil; Path=\/; Max-Age=\d+; SameSite=Lax; Secure$/);
  assert.match(markaCereziMetni(`${MARKA_CEREZI}=asil`, false, false) ?? "", /^ladmin-oturum-marka=; Path=\/; Max-Age=0; SameSite=Lax$/);
  const kok = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
  // Sayfa oturumu, çerezi ve veritabanını okumaz (misafirde önbellekten gelir); iki işaret de çizilidir, biri gizlidir
  const sayfa = kok("src/app/not-found.tsx");
  assert.doesNotMatch(sayfa, /cookies|headers|server\/|async|"use client"/);
  assert.match(sayfa, /<LafMark tone="green" className="h-14 w-auto in-data-\[marka=asil\]:hidden" \/>/);
  assert.match(sayfa, /hidden [^"]*in-data-\[marka=asil\]:block/);
  assert.match(kok("src/app/layout.tsx"), /__html: MARKA_SCRIPT/);
  // Oturum bitince ve çıkışta silinir: ortak cihazda sonraki kişi misafirdir
  assert.match(kok("src/proxy.ts"), /MARKA_CEREZI, ""/);
  assert.match(kok("src/server/dil-cerez.ts"), /MARKA_CEREZI, ""/);
});

test("panelin kendi metinleri: iki dilde kafenin adı yok; kafelerin metinleri değişmedi", () => {
  for (const dil of ["tr", "en"] as const) {
    const m = markaMetin(dil);
    for (const metin of [m.panelAdi, m.anaSayfa("Nairobi"), m.hataBasligi, m.parolaBelirleyin, m.kodDosyasi("AAAA-BBBB"), m.kodDosyasiAdi]) assert.doesNotMatch(metin, /affogato/i);
    assert.ok(m.kodDosyasi("AAAA-BBBB").includes("\n\nAAAA-BBBB\n"));
  }
  assert.equal(kabukMetin.tr.anaSayfa, "L'Affogato, ana sayfa");
  assert.equal(kitMetin.tr.adres.hataBasligi, "Ekran açılamadı · L'Affogato");
  assert.equal(girisMetin.tr.davet.belirleyin, "L'Affogato paneli için parolanızı belirleyin");
  assert.equal(girisMetin.tr.kurulum.kodDosyasi("X"), "L'Affogato Panel kurtarma kodları\n(her kod bir kez kullanılır)\n\nX\n");
  assert.equal(hesapMetin.tr.kodlar.dosya("X"), girisMetin.tr.kurulum.kodDosyasi("X"));
});

test("hesap bilinmeden çizilen yerler: sayfanın ve uygulamanın açıklaması, okunamayan bildirimin başlığı panelin adı", async () => {
  // Kök düzen yazı tiplerini derleyiciyle yükler: burada kaynağından okunur
  const kok = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
  assert.match(kok("src/app/layout.tsx"), /^ {2}description: "Asil yönetim paneli",$/m);
  assert.doesNotMatch(kok("src/app/layout.tsx").replace(/new URL\("[^"]*"\)/, ""), /affogato/i);
  assert.doesNotMatch(JSON.stringify((await import("../src/app/manifest")).default()), /affogato/i);
  // Bildirim işçisi: içerik okunamayınca gösterilen başlık
  const dinleyici: Record<string, (e: unknown) => void> = {};
  const gosterilen: [string, { body: string; lang: string }][] = [];
  // Oturum dilinin aynası (src/lib/dil/cerez.ts): işçi kişiyi bilmez, cihazdaki çerezi okur
  let cerez: { get: (ad: string) => Promise<{ value: string } | null> } | undefined;
  const self = {
    get cookieStore() {
      return cerez;
    },
    addEventListener: (ad: string, f: (e: unknown) => void) => (dinleyici[ad] = f),
    clients: { matchAll: async () => [] },
    registration: { showNotification: async (baslik: string, o: { body: string; lang: string }) => void gosterilen.push([baslik, o]) },
  };
  new Function("self", "caches", kok("public/sw.js"))(self, { open: async () => ({ match: async () => undefined }) });
  const gonder = async (data: unknown) => {
    let is: Promise<unknown> = Promise.resolve();
    dinleyici.push({ data, waitUntil: (p: Promise<unknown>) => (is = p) });
    await is;
  };
  cerez = { get: async () => null };
  await gonder(null);
  await gonder({ json: () => JSON.parse("{") });
  await gonder({ json: () => ({ title: "Yeni sipariş", body: "Masa 4" }) });
  assert.deepEqual(gosterilen.map(([b, o]) => [b, o.body]), [["Asil yönetim paneli", "Panelde yeni bir şey var."], ["Asil yönetim paneli", "Panelde yeni bir şey var."], ["Yeni sipariş", "Masa 4"]]);
  assert.ok(gosterilen.every(([, o]) => o.lang === "tr"));
  // Dili İngilizce olan oturumda aynı söz İngilizce; okunan bildirim kendi sözleri ve diliyle gider
  gosterilen.length = 0;
  cerez = { get: async (ad) => (ad === OTURUM_DILI_CEREZI ? { value: "en" } : null) };
  await gonder(null);
  await gonder({ json: () => JSON.parse("{") });
  await gonder({ json: () => ({ title: "New order", body: "Table 4", dil: "en" }) });
  await gonder({ json: () => ({ title: "Yeni sipariş", body: "Masa 4" }) });
  assert.deepEqual(gosterilen.map(([b, o]) => [b, o.body, o.lang]), [
    [markaMetin.en.panelAdi, "There’s something new in the panel.", "en"],
    [markaMetin.en.panelAdi, "There’s something new in the panel.", "en"],
    ["New order", "Table 4", "en"],
    ["Yeni sipariş", "Masa 4", "tr"],
  ]);
  // Çerezi okuyamayan tarayıcı: kişinin dili bilinmez, iki dilde de aynı olan ad
  for (const c of [undefined, { get: async () => Promise.reject(new Error("okunamadı")) }]) {
    gosterilen.length = 0;
    cerez = c;
    await gonder(null);
    assert.deepEqual(gosterilen.map(([b, o]) => [b, o.body]), [["AsilPOS", ""]]);
  }
  // Parola kuralının İngilizcesi işletmenin türünü söylemez; Türkçesi bugünkü
  assert.match(hesapMetin.en.parola.aciklama(""), /the business’s name/);
  for (const m of [hesapMetin.en.parola.aciklama(""), authMetin.en.parola.kafeAdi]) assert.doesNotMatch(m, /caf[eé]/i);
  assert.match(hesapMetin.tr.parola.aciklama(""), /kafenin adı/);
});

test("kök hata sayfası markayı düşen sayfanın <html>'inden okur (kabuk yazmıştı)", async () => {
  const GlobalError = (await import("../src/app/global-error")).default;
  const baslik = (marka?: string) => {
    const ortam = sahteOrtam(motorOrtami(zamanla()));
    Object.assign(window, { location: { pathname: "/panel" } });
    Object.assign(document.documentElement, { lang: "en", dataset: marka ? { marka } : {} });
    try {
      const s = sahne(GlobalError, { error: new Error("x"), retry: () => {} });
      return yazi(s.tek((e) => e.type === "title").props.children as ReactNode);
    } finally {
      ortam.kaldir();
    }
  };
  assert.deepEqual([baslik(), baslik("asil")], ["Screen couldn’t open · L'Affogato", "Screen couldn’t open · Asil admin panel"]);
  assert.deepEqual([kabuk().isaret, kabuk({ ad: "Nairobi" }).isaret], [undefined, "asil"]);
});

test("doğrulama uygulamasındaki ad ve PDF'ler: bağlı hesapta kafenin adı yok, öbür çağrılar bugünkü", async () => {
  const uri = otpauthUri("deneme@ornek.com", "JBSWY3DPEHPK3PXP", TOTP_ISSUER_ASIL);
  assert.ok(uri.startsWith("otpauth://totp/Asil%20Panel%3Adeneme%40ornek.com?"));
  assert.ok(uri.includes("issuer=Asil%20Panel"));
  const plan = { branchName: "Nairobi", monday: "2026-12-21", rows: [], updated: null, generatedAt: new Date("2026-12-23T09:00:00Z") };
  const ay = buildMonthReport({ month: "2026-12", branch: "Nairobi", days: [], closedDays: new Set<string>() as never });
  for (const [ad, dosya] of [
    ["vardiya", (m?: "asil") => renderShiftPdf({ ...plan, ...(m ? { marka: m } : {}) })],
    ["kontrol listeleri", (m?: "asil") => renderChecklistMonthPdf(ay, plan.generatedAt, m)],
  ] as const) {
    const [kafe, asil] = await Promise.all([PDFDocument.load(await dosya(), { updateMetadata: false }), PDFDocument.load(await dosya("asil"), { updateMetadata: false })]);
    assert.deepEqual([kafe.getAuthor(), kafe.getCreator()], ["L'Affogato", "ladmin.laffogato.net"], ad);
    assert.deepEqual([asil.getAuthor(), asil.getCreator()], ["Asil yönetim paneli", "Asil yönetim paneli"], ad);
  }
  // İngilizce şubenin belgesi panelin İngilizce adını taşır; belgenin başlığı da o dilde
  for (const [ad, dosya] of [
    ["vardiya", () => renderShiftPdf({ ...plan, marka: "asil", dil: "en" })],
    ["kontrol listeleri", () => renderChecklistMonthPdf(ay, plan.generatedAt, "asil", "en")],
  ] as const) {
    const d = await PDFDocument.load(await dosya(), { updateMetadata: false });
    assert.deepEqual([d.getAuthor(), d.getCreator()], ["Asil admin panel", "Asil admin panel"], ad);
    assert.match(d.getTitle() ?? "", /^(Shift plan|Checklists) .*Nairobi/, ad);
  }
});
