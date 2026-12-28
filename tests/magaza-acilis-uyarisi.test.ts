// Mağazanın açılış sayımı olmayan ilk sayımının uyarısı (docs/MAGAZA-STOK.md › Bitiş ve onay ekranı › Açılış sayımı olmayan ilk
// sayım), bileşenlerin sunucu çizimi: Sayım aç formunda uyarı yalnız mağazada uygulanmış sayım yokken, yetkiliye ve sayana
// ayrı yolla; sayım sayfasındaki kartta "Açılış sayımına çevir" yalnız sunucu izin verince; iki dilde, düğme 44 px.
// Kural ve veri katmanı: tests/magaza-sayim-onay.test.ts, tests/magaza-sayim-onay-db.test.ts.
// Çalıştırma: npx tsx --test tests/magaza-acilis-uyarisi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { sayimMetinleri } from "../src/lib/perakende/sayim-metin";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const yok = async () => ({ ok: false, error: "" });
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }) });
stub("../src/server/actions/magaza-sayim", { magazaSayimiAc: yok });
stub("../src/server/actions/stok-belgesi", { stokSayimCihazlari: yok, stokSayiminiBitir: yok, stokSayiminiAcilisaCevir: yok, stokSayiminiAcilisIsaretle: yok });

let SayimAcFormu: typeof import("../src/components/magaza/sayim-ac-formu").SayimAcFormu;
let AcilisUyarisi: typeof import("../src/components/magaza/acilis-uyarisi").AcilisUyarisi;
before(async () => {
  ({ SayimAcFormu } = await import("../src/components/magaza/sayim-ac-formu"));
  ({ AcilisUyarisi } = await import("../src/components/magaza/acilis-uyarisi"));
});

/** Çizilen metin (HTML kaçışı çözülmüş) */
const metin = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

test("Sayım aç: uygulanmış sayım yokken uyarı; yetkiliye nasıl işaretleneceği, sayana kimin açacağı; sonra form eskisi gibi", () => {
  for (const dil of ["tr", "en"] as const) {
    const m = sayimMetinleri(dil).acilisDegil;
    const ciz = (p: { acilisSecilebilir: boolean; acilisBekleniyor?: boolean }) => metin(renderToStaticMarkup(createElement(SayimAcFormu, { sube: "nairobi", dil, kategoriler: [], okuyucu: false, ...p })));
    const yetkili = ciz({ acilisSecilebilir: true, acilisBekleniyor: true });
    assert.ok(yetkili.includes(m.uyari) && yetkili.includes(m.isaretle) && !yetkili.includes(m.yetkiliAcar), `${dil}: yetkili`);
    const sayan = ciz({ acilisSecilebilir: false, acilisBekleniyor: true });
    assert.ok(sayan.includes(m.uyari) && sayan.includes(m.yetkiliAcar) && !sayan.includes(m.isaretle), `${dil}: sayan`);
    assert.equal(ciz({ acilisSecilebilir: false, acilisBekleniyor: false }), ciz({ acilisSecilebilir: false }), `${dil}: uyarısız form aynı`);
    assert.equal(ciz({ acilisSecilebilir: false }).includes(m.uyari), false, `${dil}: uygulanmış sayımdan sonra uyarı yok`);
  }
});

test("sayım sayfasının kartı: uyarı ve düğme; çevrilemeyen sayımda (bölüm, depo) düğme yok; düğme 44 px", () => {
  for (const dil of ["tr", "en"] as const) {
    const m = sayimMetinleri(dil).acilisDegil;
    const ciz = (cevrilebilir: boolean) => metin(renderToStaticMarkup(createElement(AcilisUyarisi, { belgeId: 7, surum: 3, dil, cevrilebilir })));
    const cevrilir = ciz(true);
    assert.ok(cevrilir.includes(m.uyari), dil);
    const dugme = /<button[^>]*data-acilisa-cevir=""[^>]*>/.exec(cevrilir)?.[0] ?? "";
    assert.match(dugme, /\b(h-11|min-h-11|h-12)\b/, `${dil}: dokunma hedefi`);
    assert.ok(cevrilir.includes(m.cevir), dil);
    const cevrilmez = ciz(false);
    assert.ok(cevrilmez.includes(m.uyari), dil);
    assert.equal(cevrilmez.includes("data-acilisa-cevir"), false, `${dil}: düğme yok`);
  }
});

test("açılış sayımı olmayan mağazada ilk tam sayım: aynı kart işaretlemeyi kendi cümleleriyle sorar", () => {
  for (const dil of ["tr", "en"] as const) {
    const m = sayimMetinleri(dil);
    const h = metin(renderToStaticMarkup(createElement(AcilisUyarisi, { belgeId: 7, surum: 3, dil, cevrilebilir: true, isaret: true })));
    for (const x of [m.acilisIsareti.uyari, m.acilisIsareti.cevir]) assert.ok(h.includes(x), `${dil}: ${x}`);
    assert.equal(h.includes(m.acilisDegil.uyari), false, dil);
  }
});
