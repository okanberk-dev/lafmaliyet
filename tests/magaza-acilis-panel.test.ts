// Mağazanın açılışından önce panelde düzeltilen küçük yerler: "Tümü"nün toplamında olmayan şubenin satırı, zilin altındaki
// kısayollar, menünün İngilizce adları ve arama sözcükleri, kurulum sonucunun davet cümlesi, rol tablosunun günü.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ekranParadaAcik } from "../src/lib/ekran-para";
import { ALL_BRANCHES, toplamdaYokSubeler } from "../src/lib/branches";
import { screenFeatureOn } from "../src/components/panel/nav";
import { NAV_ARAMA_EN, navMetin } from "../src/components/panel/nav-metin";
import { ToplamdaYokSatiri } from "../src/components/panel/toplamda-yok-satiri";
import { ROLE_PERMISSIONS } from "../src/lib/roles";
import { ekranTipteAcik, type SubeTipi } from "../src/lib/sube-tipi";
import { turkceKaynak } from "./helpers/turkce-kaynak";

/** Çizimin yazısı: etiketler arasında kalan parçalar */
const yazi = (html: string) => html.split("<").map((x) => x.slice(x.indexOf(">") + 1)).join("");
const kaynak = (yol: string) => readFileSync(join(__dirname, "..", yol), "utf8");
const sube = (id: string, name: string, currency: string, ek: object = {}) => ({ id, name, currency, sortOrder: 1, active: true, deletedAt: null, ...ek });

test("Tümü'nün toplamında olmayan şubeler: açık ve yabancı para birimli olanlar; tek şubede ve yokken satır yok", () => {
  const kafeler = [sube("tuzla", "Tuzla", "TRY"), sube("marina", "Marina", "TRY")];
  const nairobi = sube("nairobi", "Nairobi", "KES", { sortOrder: 3 });
  assert.deepEqual(toplamdaYokSubeler(ALL_BRANCHES, kafeler), []);
  assert.deepEqual(toplamdaYokSubeler(ALL_BRANCHES, [...kafeler, nairobi]).map((b) => b.id), ["nairobi"]);
  assert.deepEqual(toplamdaYokSubeler("tuzla", [...kafeler, nairobi]), []);
  assert.deepEqual(toplamdaYokSubeler(ALL_BRANCHES, [...kafeler, { ...nairobi, active: false }]), []);
  const ciz = (dil: "tr" | "en", subeler: (typeof nairobi)[]) => renderToStaticMarkup(createElement(ToplamdaYokSatiri, { path: "/panel/kasa", dil, subeler }));
  assert.equal(ciz("tr", []), "");
  const tr = ciz("tr", [nairobi]);
  assert.match(tr, /href="\/panel\/kasa\?sube=nairobi"/, "ad o şubeyi seçer");
  assert.equal(yazi(tr), "Toplamda yok: Nairobi (Kenya şilini)");
  assert.equal(yazi(ciz("en", [nairobi])), "Not in the total: Nairobi (Kenyan shilling)");
  // Şubenin para biriminde kapalı rapordan şubenin açık ekranına gidilir: satırın çizildiği altı yerin hiçbiri kapalı ekrana götürmez
  const magaza = { ...nairobi, businessType: "perakende", country: "KE" };
  const hedef = (path: string, b: typeof nairobi) => /href="([^"]+)"/.exec(renderToStaticMarkup(createElement(ToplamdaYokSatiri, { path, subeler: [b] })))![1];
  const hedefler = ["/panel", "/panel/kasa", "/panel/raporlar", "/panel/raporlar/iscilik", "/panel/raporlar/kayip", "/panel/raporlar/kacak"].map((p) => hedef(p, magaza));
  assert.deepEqual(hedefler, ["/panel?sube=nairobi", "/panel/kasa?sube=nairobi", "/panel?sube=nairobi", "/panel?sube=nairobi", "/panel/raporlar/kayip?sube=nairobi", "/panel/raporlar/kacak?sube=nairobi"]);
  for (const h of hedefler) assert.ok(ekranParadaAcik(h, "KES", magaza) && ekranTipteAcik(h, magaza), h);
  for (const p of ["src/app/panel/page.tsx", "src/app/panel/kasa/page.tsx", ...["page", "iscilik/page", "kayip/page", "kacak/page"].map((r) => `src/app/panel/raporlar/${r}.tsx`)]) assert.match(kaynak(p), /<ToplamdaYok path=/, p);
});

test("zilin altındaki kısayollar menünün kuralıyla: mağaza seçiliyken Ödemeler yok, kafede ve Tümü'de var", () => {
  const magaza: SubeTipi = { country: "KE", currency: "KES", businessType: "perakende" } as SubeTipi;
  const acik = (href: string, tip: SubeTipi | null) => screenFeatureOn(href, undefined, tip) && ekranParadaAcik(href, tip ? "KES" : null, tip);
  assert.equal(acik("/panel/hatirlaticilar", magaza), false);
  assert.equal(acik("/panel", magaza), true);
  for (const href of ["/panel/hatirlaticilar", "/panel"]) assert.equal(acik(href, null), true, href);
  const zil = kaynak("src/components/panel/notifications.tsx");
  assert.match(zil, /FOOTER_LINKS\[role\]\.filter\(\(l\) => !acik \|\| acik\(l\.href\)\)/);
  const cubuk = kaynak("src/components/panel/sidebar.tsx");
  assert.equal(cubuk.split("<NotificationMenu ").length, cubuk.split("acik={ekranAcik}").length, "zilin her çizimi kuralı verir");
});

test("menünün İngilizce adları sayfa başlıklarıyla aynı; eski adlar aramada bulunur", () => {
  assert.deepEqual([navMetin.en.stokCikisi, navMetin.en.depoTransferi, navMetin.en.urunBul], ["Stock removal", "Stock transfer", "Find product"]);
  assert.match(NAV_ARAMA_EN.stokCikisi!, /stock issue/);
  assert.match(NAV_ARAMA_EN.depoTransferi!, /stockroom transfer/);
  assert.match(NAV_ARAMA_EN.urunBul!, /find a product/);
});

test("kurulumun sonucu: davetin aynı e-postada olduğu yalnız e-posta gittiyse yazılır", () => {
  const k = turkceKaynak("src/components/sube-ekleme/sube-ekleme-client.tsx");
  assert.match(k, /sonuc\.mailError \? "Şubenin panel hesabı açıldı\. E-posta gönderilmedi: bağlantıyı siz iletin\." : "Şubenin panel hesabı açıldı; davet bağlantısı aynı e-postada\."/);
});

test("rol tablosu: Şubenin günü mağazada bugün Kasa raporu'nda", () => {
  assert.ok(ROLE_PERMISSIONS.some((r) => r.label.startsWith("Şubenin günü (") && r.label.includes("mağazada bugün Kasa raporu'nda")));
});
