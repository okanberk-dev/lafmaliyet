// Para birimine göre biçimin temeli (P5; docs/PARA-BICIMI.md):
//
// kimlik      paraBicimi("TRY") bugünkü tl, money, tl2, tlUnit işlevlerinin KENDİSİNİ verir: var olan ~2.000 çağrı ve
//             çıktıları değişmez. Geniş değer tablosu taban dalda (tumu-ana-para, 0.68.0) üretildi
//             (tests/fixtures/para-bicimi/try-tablo.json) ve bugünkü işlevlerle de karşılaştırılır.
// KES         sayı tr-TR ile gruplanır, kesir yok, kod sonda bölünmez boşlukla ("5.260 KES"); birim fiyat kesirli kalır;
//             eksi, sıfır ve eksik değer Türk lirasındakiyle tutarlı. Intl'in para birimi stili kullanılmaz.
// bilinmiyor  boş ya da tanınmayan para birimi fırlatmaz, her tutar "—" (yanlış işaretle tutar yok).
// şube        subeParasi / kapsamParasi: "Tümü" ve para birimi okunmamış şube ana para birimi, kütükte olmayan şube bilinmiyor.
// istemci     (a) fail-closed: yabancı para birimli şubede "₺" yok; para birimi bilinmiyorsa (sağlayıcı yok, okunamadı,
//             tanınmıyor) "—". (b) Türkiye'de gerileme yok: tek sağlayıcı panelin kabuğunda bütün ağacı (kenar çubuğu,
//             zil, sayfa, asistan) sarar; kanca panelin kabuğu dışındaki hiçbir sayfadan ulaşılmaz; değer gelene dek bileşen
//             askıda (yükleniyor), "—" değil; Türk lirasında bugünkü işlevler.
// hazır       Para birimine hazır ekranın ağacı tl ailesini doğrudan almaz, "₺" / " TL" yazmaz (örnek ağaçla sınanır).
//
// Sunucunun seçili şubesi (seciliPara, seciliParaDurumu) ve kütük okuması: tests/para-bicimi-db.test.ts.
// Çalıştırma: npx tsx --test tests/para-bicimi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { createElement, Suspense, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";

import { ALL_BRANCHES } from "../src/lib/branches";
import { PARA_HAZIR } from "../src/lib/ekran-para";
import { money, PARA_BILINMIYOR, paraBicimi, tl, tl2, tlUnit } from "../src/lib/format";
import { ANA_PARA_BICIMI, kapsamParaBirimiKodu, kapsamParasi, subeParasi, type ParaDurumu } from "../src/lib/para";
import { ANA_PARA_BIRIMI, PARA_BIRIMLERI, ULKELER } from "../src/lib/sube-tipi";

import { bulguMetni, hazirEkranBulgulari, paraAgaci, TL_AILESI, ulasimYolu } from "./helpers/para-agaci";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const NBSP = " ";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});

// ---------------------------------------------------------------- Kimlik ve Türk lirası

test("kimlik: paraBicimi('TRY') bugünkü işlevlerin kendisi; ana para birimi aynı nesne", () => {
  const b = paraBicimi("TRY");
  assert.equal(b.tl, tl);
  assert.equal(b.money, money);
  assert.equal(b.tl2, tl2);
  assert.equal(b.tlUnit, tlUnit);
  assert.equal(paraBicimi("TRY"), b, "her çağrıda aynı nesne");
  assert.equal(ANA_PARA_BICIMI, b);
  assert.equal(subeParasi(null), b);
  assert.deepEqual({ birim: b.birim, bilinen: b.bilinen, simge: b.simge, kod: b.kod, kesir: b.kesir }, { birim: "TRY", bilinen: true, simge: "₺", kod: "TRY", kesir: 2 });
  assert.ok(Object.isFrozen(b), "paylaşılan nesne değiştirilemez");
  // Bugünkü dışa aktarılan para biçimleyicilerinin hepsi nesnede (adlar koddan: gövdesi "₺" yazan ya da onu çağıran
  // dışa aktarılmış işlev); yenisi eklenirse biçim nesnesine ve taramanın listesine de girer
  const govdeler = read("src/lib/format.ts")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .split(/^(?=export )/m);
  const tlAilesi = govdeler
    .map((g) => [/^export function (\w+)\(/.exec(g)?.[1], g] as const)
    .filter(([ad, g]) => ad && (g.includes("₺") || /\btl\(/.test(g.slice(g.indexOf("{")))))
    .map(([ad]) => ad!);
  assert.deepEqual(tlAilesi.sort(), [...TL_AILESI].sort());
  for (const ad of tlAilesi) assert.ok(ad in b, `${ad} biçim nesnesinde yok`);
});

test("Türk lirası: geniş değer tablosu taban daldakiyle aynı (eksi, sıfır, kuruş, milyon, eksik değer)", () => {
  const tablo = JSON.parse(read("tests/fixtures/para-bicimi/try-tablo.json")) as Record<string, string>[];
  assert.ok(tablo.length >= 50);
  const deger = (s: string): number | null | undefined => (s === "null" ? null : s === "undefined" ? undefined : s === "-0" ? -0 : Number(s));
  const b = paraBicimi("TRY");
  for (const r of tablo) {
    const v = deger(r.v);
    const satir = { v: r.v, tl: b.tl(v), tl0: b.tl(v, 0), tl1: b.tl(v, 1), tl2d: b.tl(v, 2), tl3: b.tl(v, 3), money: b.money(v), tl2: b.tl2(v), tlUnit: b.tlUnit(v) };
    assert.deepEqual(satir, r, `v=${r.v}`);
    assert.deepEqual([tl(v), money(v), tl2(v), tlUnit(v)], [r.tl, r.money, r.tl2, r.tlUnit], `bugünkü işlevler v=${r.v}`);
  }
});

// ---------------------------------------------------------------- Kenya şilini

test("KES: tr-TR gruplama, kesir yok, kod sonda bölünmez boşlukla; eksi ve sıfır Türk lirasındaki gibi", () => {
  const k = paraBicimi("KES");
  assert.deepEqual({ birim: k.birim, bilinen: k.bilinen, simge: k.simge, kod: k.kod, kesir: k.kesir }, { birim: "KES", bilinen: true, simge: "KES", kod: "KES", kesir: 0 });
  assert.equal(paraBicimi("KES"), k, "aynı nesne");
  const kes = (s: string) => s.replace(/ KES$/, `${NBSP}KES`);
  const beklenen: [number | null | undefined, string][] = [
    [0, kes("0 KES")],
    [-0, kes("0 KES")],
    [-0.4, kes("0 KES")],
    [5260, kes("5.260 KES")],
    [-5260, kes("-5.260 KES")],
    [999, kes("999 KES")],
    [1000, kes("1.000 KES")],
    [1234567, kes("1.234.567 KES")],
    [-1234567.891, kes("-1.234.568 KES")],
    [1e9, kes("1.000.000.000 KES")],
    [5260.4, kes("5.260 KES")],
    [5260.6, kes("5.261 KES")],
    [12500.5, kes("12.501 KES")],
    [0.5, kes("1 KES")],
    [null, "–"],
    [undefined, "–"],
    [Number.NaN, "–"],
    [Number.POSITIVE_INFINITY, "–"],
  ];
  for (const [v, s] of beklenen) {
    assert.equal(k.tl(v), s, `tl(${v})`);
    assert.equal(k.money(v), s, `money(${v}): kesirli tutar da tam`);
    assert.equal(k.tl2(v), s, `tl2(${v}): küçük tutar da tam`);
    for (const d of [0, 1, 2, 3]) assert.equal(k.tl(v, d), s, `tl(${v}, ${d}): ondalık kesri aşamaz`);
  }
  // Eksi ve sıfırın işareti Türk lirasındakiyle aynı (yalnız işaret ve kod farklı)
  for (const v of [0, -0, -5260, 5260, -0.4, 1234567]) assert.equal(k.tl(v).replace(`${NBSP}KES`, ""), tl(v).replace(`${NBSP}₺`, ""), `v=${v}`);
  assert.equal(k.money(-12500), kes("-12.500 KES"));
});

test("KES: birim fiyat kesirli kalır (Türk lirasındaki basamak kuralıyla)", () => {
  const k = paraBicimi("KES");
  const kes = (s: string) => s.replace(/ KES$/, `${NBSP}KES`);
  for (const [v, s] of [
    [0.1234, "0,1234 KES"],
    [0.5, "0,50 KES"],
    [1.5, "1,50 KES"],
    [3.14159, "3,142 KES"],
    [12.3456, "12,35 KES"],
    [-0.0451, "-0,0451 KES"],
    [1234.5678, "1.234,57 KES"],
  ] as const) {
    assert.equal(k.tlUnit(v), kes(s), `tlUnit(${v})`);
    assert.equal(k.tlUnit(v).replace(`${NBSP}KES`, ""), tlUnit(v).replace(`${NBSP}₺`, ""), `Türk lirasıyla aynı sayı v=${v}`);
  }
  assert.equal(k.tlUnit(null), "–");
});

test("KES: hiçbir biçimde ₺ yok; kesir ülke tablosuyla aynı; Intl'in para birimi stili kullanılmıyor", () => {
  const k = paraBicimi("KES");
  for (const v of [0, 1, -1, 0.5, 5260, 1e7, 0.0001]) for (const f of [k.tl(v), k.money(v), k.tl2(v), k.tlUnit(v)]) assert.ok(!f.includes("₺") && !/\bTL\b/.test(f), f);
  assert.equal(paraBicimi("KES").kesir, ULKELER.KE.kesir);
  assert.equal(paraBicimi("TRY").kesir, ULKELER.TR.kesir);
  for (const birim of PARA_BIRIMLERI) assert.equal(paraBicimi(birim).bilinen, true, `${birim} tanınır`);
  // Biçim ICU sürümüne bırakılmaz (sürüme göre "Ksh" ya da "KES" yazar)
  const src = read("src/lib/format.ts");
  assert.doesNotMatch(src, /style:\s*["']currency["']/);
});

// ---------------------------------------------------------------- Tanınmayan para birimi

test("bilinmiyor: boş ya da tanınmayan para birimi fırlatmaz, her tutar '—' (Türk lirası varsayılmaz)", () => {
  assert.equal(PARA_BILINMIYOR, "—");
  for (const birim of [null, undefined, "", "USD", "try", "kes", "TRY ", "constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const b = paraBicimi(birim);
    assert.equal(b.bilinen, false, String(birim));
    assert.equal(b.simge, "");
    for (const v of [5260, 0, -1, 0.5, null, undefined, Number.NaN]) {
      for (const f of [b.tl(v), b.tl(v, 2), b.money(v), b.tl2(v), b.tlUnit(v)]) assert.equal(f, "—", `${String(birim)} v=${String(v)}`);
    }
  }
  assert.equal(paraBicimi("USD"), paraBicimi("USD"), "aynı nesne");
  // Bozuk kayıtların sınırsız değeri belleği büyütmez
  for (let i = 0; i < 100; i++) assert.equal(paraBicimi(`X${i}`).tl(1), "—");
});

// ---------------------------------------------------------------- Şube ve seçim

test("şube: Tümü ve para birimi okunmamış şube ana para birimi; KES şubesi KES; tanınmayan para birimi ve kütükte olmayan şube bilinmiyor", () => {
  const tuzla = { id: "tuzla", currency: "TRY" };
  const marina: { id: string; currency?: string } = { id: "marina" };
  const nairobi = { id: "nairobi", currency: "KES" };
  const bozuk = { id: "bozuk", currency: "USD" };
  const kutuk = [tuzla, marina, nairobi, bozuk];
  assert.equal(subeParasi(tuzla), paraBicimi("TRY"));
  assert.equal(subeParasi(marina), paraBicimi("TRY"));
  assert.equal(subeParasi({ currency: "" }), paraBicimi("TRY"));
  assert.equal(subeParasi(null), paraBicimi(ANA_PARA_BIRIMI), "işletme geneli");
  assert.equal(subeParasi(nairobi), paraBicimi("KES"));
  assert.equal(subeParasi(bozuk).bilinen, false);
  assert.equal(kapsamParasi(ALL_BRANCHES, []), paraBicimi("TRY"), "Tümü kütüğe bakmaz");
  assert.equal(kapsamParasi(ALL_BRANCHES, kutuk), paraBicimi("TRY"), "Tümü yabancı şube varken de ana para birimi");
  assert.equal(kapsamParasi("tuzla", kutuk), paraBicimi("TRY"));
  assert.equal(kapsamParasi("marina", kutuk), paraBicimi("TRY"));
  assert.equal(kapsamParasi("nairobi", kutuk), paraBicimi("KES"));
  assert.equal(kapsamParasi("bozuk", kutuk).bilinen, false);
  assert.equal(kapsamParasi("yok", kutuk).bilinen, false, "kütükte olmayan şube Türk lirası sayılmaz");
  assert.equal(kapsamParaBirimiKodu("yok", kutuk), null);
  assert.equal(kapsamParaBirimiKodu("marina", kutuk), "TRY");
});

// ---------------------------------------------------------------- İstemci sağlayıcısı

/** Para biçimine geçmiş bir istemci bileşeni (örnek) */
let Tutar: (p: { v: number }) => ReactNode;
let ParaKapsami: typeof import("../src/components/panel/para-kapsami").ParaKapsami;

async function bilesenler() {
  if (!Tutar) {
    const m = await import("../src/components/panel/para-kapsami");
    ParaKapsami = m.ParaKapsami;
    const useParaBicimi = m.useParaBicimi;
    Tutar = function Tutar({ v }: { v: number }) {
      const { money, tlUnit } = useParaBicimi();
      return createElement("span", null, `${money(v)} | ${tlUnit(v / 1000)}`);
    };
  }
}

/** Ağacı söz çözülene dek bekleyerek çizer (React'in akışlı ön çizimi) */
async function ciz(node: ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(node);
  const parcalar: Buffer[] = [];
  for await (const p of prelude.pipe(new PassThrough())) parcalar.push(p as Buffer);
  return Buffer.concat(parcalar).toString("utf8").replace(/<!--.*?-->/g, "");
}

const sarili = (para: Promise<ParaDurumu> | null, v = 5260) => {
  const ic = createElement(Suspense, { fallback: createElement("i", null, "yükleniyor") }, createElement(Tutar, { v }));
  return para ? createElement(ParaKapsami, { para }, ic) : ic;
};

test("istemci (a): yabancı para birimli şubede ₺ yok; sağlayıcı yoksa, para birimi okunamadıysa ya da tanınmıyorsa tutar '—'", async () => {
  await bilesenler();
  const kes = await ciz(sarili(Promise.resolve({ birim: "KES" })));
  assert.equal(kes, `<span>5.260${NBSP}KES | 5,26${NBSP}KES</span>`);
  assert.ok(!kes.includes("₺"));
  for (const [ad, para] of [
    ["sağlayıcı yok", null],
    ["okunamadı", Promise.resolve({ birim: null })],
    ["tanınmayan para birimi", Promise.resolve({ birim: "USD" })],
  ] as const) {
    const out = await ciz(sarili(para));
    assert.equal(out, "<span>— | —</span>", ad);
    assert.ok(!out.includes("₺"), ad);
  }
  // Senkron çizimde de (sağlayıcısız) "—": varsayılan Türk lirası değil
  assert.equal(renderToStaticMarkup(createElement(Tutar, { v: 1 })), "<span>— | —</span>");
});

test("istemci (b): Türkiye'de değer gelince bugünkü Türk lirası işlevleri; gelene dek bileşen askıda (yükleniyor), '—' değil", async () => {
  await bilesenler();
  assert.equal(await ciz(sarili(Promise.resolve({ birim: "TRY" }))), `<span>${money(5260)} | ${tlUnit(5.26)}</span>`);
  assert.equal(await ciz(sarili(Promise.resolve({ birim: "TRY" }), 12500.5)), `<span>12.500,50${NBSP}₺ | 12,50${NBSP}₺</span>`);
  // Söz çözülmeden: yalnız Suspense'in yükleniyor görünümü (ne "—" ne yanlış işaret)
  const askida = renderToStaticMarkup(sarili(new Promise<ParaDurumu>(() => {})));
  assert.ok(askida.includes("yükleniyor"), askida);
  assert.ok(!askida.includes("—") && !askida.includes("₺") && !askida.includes("KES"), askida);
  // Söz geç çözülünce (akış): Türkiye'de Türk lirasına döner
  let coz!: (d: ParaDurumu) => void;
  const gec = new Promise<ParaDurumu>((r) => (coz = r));
  const cizim = ciz(sarili(gec));
  setTimeout(() => coz({ birim: "TRY" }), 20);
  assert.equal(await cizim, `<span>${money(5260)} | ${tlUnit(5.26)}</span>`);
});

test("istemci (b): tek sağlayıcı panelin kabuğunda bütün ağacı sarar (kenar çubuğu, zil, sayfa, asistan)", () => {
  const layout = read("src/app/panel/layout.tsx");
  const govde = layout.slice(layout.indexOf("export default function PanelLayout"));
  assert.match(govde, /const para = seciliParaDurumu\(\);\n\s+return \(\n\s+<ParaKapsami para=\{para\}>\n/, "söz beklemeden başlatılır, dönüşün kökü sağlayıcı");
  assert.match(govde, /<\/ParaKapsami>\n\s+\);\n\}/, "sağlayıcı dönüşün sonunda kapanır");
  const ac = govde.indexOf("<ParaKapsami");
  const kapa = govde.indexOf("</ParaKapsami>");
  for (const parca of ["<SidebarWithUser />", "<TopActionsWithUser />", "{children}", "<PanelAssistantGate />", "<AppMode />"]) {
    const i = govde.indexOf(parca);
    assert.ok(i > ac && i < kapa, `${parca} sağlayıcının içinde değil`);
  }
  assert.doesNotMatch(govde, /await seciliParaDurumu/, "kabuk para birimini beklemez (durağan kabuk korunur)");
  // Panelin altındaki hiçbir sayfa ya da düzen ikinci bir sağlayıcı kurmaz (tek kaynak)
  const ikinci: string[] = [];
  const gez = (dir: string) => {
    for (const ad of readdirSync(join(root, dir))) {
      const p = join(dir, ad);
      if (statSync(join(root, p)).isDirectory()) gez(p);
      else if (/\.tsx?$/.test(ad) && p !== join("src", "app", "panel", "layout.tsx") && read(p).includes("<ParaKapsami")) ikinci.push(p);
    }
  };
  gez(join("src", "app"));
  gez(join("src", "components"));
  assert.deepEqual(ikinci, []);
});

/** Panelin kabuğunun dışındaki rota dosyaları (sayfa, düzen, hata, bulunamadı …) */
function panelDisiRotalar(): string[] {
  const out: string[] = [];
  const gez = (dir: string) => {
    for (const ad of readdirSync(join(root, dir))) {
      const p = join(dir, ad);
      if (statSync(join(root, p)).isDirectory()) {
        if (p !== join("src", "app", "panel")) gez(p);
      } else if (/^(page|layout|template|error|global-error|not-found|loading|default|forbidden|unauthorized)\.tsx$/.test(ad)) out.push(p);
    }
  };
  gez(join("src", "app"));
  // Panelin kendi düzeni de sağlayıcının dışındadır (kancayı kullanan bileşen düzenin JSX'inde sağlayıcının içinde olmalı)
  return out.sort();
}

test("istemci (b): kanca panelin kabuğunun dışındaki hiçbir sayfadan ulaşılmaz (orada sağlayıcı yok, tutar '—' olurdu)", () => {
  const rotalar = panelDisiRotalar();
  assert.ok(rotalar.some((r) => r.includes("yonetim")) && rotalar.includes(join("src", "app", "layout.tsx")), "tarama kökleri bulundu");
  const KANCA = "src/components/panel/para-kapsami.tsx";
  const ulasan = rotalar.map((r) => [r, ulasimYolu(r, KANCA, ["useParaBicimi"])] as const).filter(([, y]) => y);
  assert.deepEqual(
    ulasan.map(([r, y]) => `${r}: ${y!.join(" → ")}`),
    [],
    "panelin kabuğunun dışındaki sayfa para biçimi kancasını kullanan bileşene ulaşıyor: sunucuda paraBicimi / subeParasi ile biçimleyin ya da o sayfaya sağlayıcı kurun",
  );
  // Tarama boşa çalışmıyor: kancayı kullanan örnek ağaçta yol bulunur
  assert.ok(ulasimYolu("tests/fixtures/para-agaci/hazir-dogru.tsx", KANCA, ["useParaBicimi"]), "örnekte kanca bulunur");
  assert.equal(ulasimYolu("tests/fixtures/para-agaci/hazir-yanlis.tsx", KANCA, ["useParaBicimi"]), null);
});

// ---------------------------------------------------------------- Hazır ekran kuralı

test("hazır ekran: listedeki ekranın ağacı tl ailesini doğrudan almaz, ₺ / TL yazmaz (örnek ağaçla sınanır)", () => {
  for (const kalip of PARA_HAZIR) {
    const bulgular = hazirEkranBulgulari(`src/app${kalip}/page.tsx`);
    assert.deepEqual(bulgular.map(bulguMetni), [], `${kalip} para birimine hazır ama tutarı Türk lirasıyla yazan kod var (docs/PARA-BICIMI.md)`);
  }
  // Uyan örnek: sayfa seciliPara, istemci bileşeni useParaBicimi; num ve pct serbest
  assert.deepEqual(hazirEkranBulgulari("tests/fixtures/para-agaci/hazir-dogru.tsx").map(bulguMetni), []);
  // Çiğneyen örnek: sayfa temiz, ağacındaki bileşen tl'yi doğrudan alır ve "₺" yazar: ikisi de bulunur, yol bileşeni gösterir
  const yanlis = hazirEkranBulgulari("tests/fixtures/para-agaci/hazir-yanlis.tsx");
  assert.deepEqual(yanlis.map((b) => b.tur).sort(), ["simge", "tl"]);
  for (const b of yanlis) assert.ok(b.yol.some((y) => y.includes("hazir-yanlis-bilesen.tsx")), bulguMetni(b));
  // Araçların kendisi temiz: para biçimine giden yol bulgu değildir
  for (const dosya of ["src/components/panel/para-kapsami.tsx", "src/server/para.ts", "src/lib/para.ts"]) {
    assert.deepEqual(paraAgaci(dosya).map(bulguMetni), [], dosya);
  }
  assert.equal(relative(root, join(root, "src")), "src");
});
