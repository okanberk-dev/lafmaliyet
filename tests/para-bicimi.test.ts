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
//             tanınmıyor) "—". (b) Türkiye'de gerileme yok: kancaya ulaşan her sayfa kendi içeriğini SayfaParasi ile sarar
//             (sağlayıcı sayfanın çiziminde; kabuk ne kancaya ne sağlayıcıya ulaşır: Next gezinmede düzeni yeniden çizmez,
//             değeri eski şubede kalırdı); değer gelene dek bileşen askıda (yükleniyor), "—" değil; Türk lirasında bugünkü
//             işlevler.
// hazır       Para birimine hazır ekranın ağacı tl ailesini doğrudan almaz, "₺" / " TL" yazmaz, biçimi Türk lirasına
//             sabitlemez (ANA_PARA_BICIMI, paraBicimi("TRY"), yardımcının varsayılanı) (örnek ağaçla sınanır).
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
import { yorumsuz } from "./helpers/yorumsuz";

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
  return yorumsuz(Buffer.concat(parcalar).toString("utf8"));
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

/** Uygulamanın bütün rota dosyaları (sayfa, düzen, hata, yükleniyor …) */
function rotaDosyalari(): string[] {
  const out: string[] = [];
  const gez = (dir: string) => {
    for (const ad of readdirSync(join(root, dir))) {
      const p = join(dir, ad);
      if (statSync(join(root, p)).isDirectory()) gez(p);
      else if (/^(page|layout|template|error|global-error|not-found|loading|default|forbidden|unauthorized)\.tsx$/.test(ad)) out.push(p);
    }
  };
  gez(join("src", "app"));
  return out.sort();
}

const KANCA = "src/components/panel/para-kapsami.tsx";
const SAYFA_SAGLAYICISI = "src/components/panel/para-sayfasi.tsx";

/**
 * Rota dosyasının sağlayıcı kuralına göre bulgusu (null: uyar). Sayfa (`page.tsx` ya da örnek): kancayı kullanan bileşene
 * ulaşıyorsa kendi dosyasında `<SayfaParasi` çizer. Sayfa olmayan rota dosyası (düzen, şablon, hata, yükleniyor …) ne
 * kancaya ne sağlayıcıya ulaşır: Next gezinmede onları yeniden çizmez, değer eski şubede kalırdı
 */
function saglayiciBulgusu(rota: string, sayfa: boolean): string | null {
  if (!sayfa) {
    const y = ulasimYolu(rota, KANCA, ["useParaBicimi", "ParaKapsami"]) ?? ulasimYolu(rota, SAYFA_SAGLAYICISI, ["SayfaParasi"]);
    return y ? `sayfa olmayan rota dosyası para biçimi kancasına ya da sağlayıcısına ulaşıyor: ${y.join(" → ")}` : null;
  }
  const y = ulasimYolu(rota, KANCA, ["useParaBicimi"]);
  if (!y || /<SayfaParasi[\s>]/.test(read(rota))) return null;
  return `sayfa para biçimi kancasına ulaşıyor ama içeriğini SayfaParasi ile sarmıyor: ${y.join(" → ")}`;
}

test("istemci (a)(b): sağlayıcı sayfanın kendi çiziminde; kabuk kancaya ve sağlayıcıya ulaşmaz; kancaya ulaşan her sayfa SayfaParasi çizer", () => {
  const rotalar = rotaDosyalari();
  assert.ok(rotalar.includes(join("src", "app", "panel", "layout.tsx")) && rotalar.some((r) => r.includes("yonetim")), "tarama kökleri bulundu");
  const bulgular = rotalar.map((r) => saglayiciBulgusu(r, r.endsWith("page.tsx"))).filter(Boolean);
  assert.deepEqual(bulgular, [], "docs/PARA-BICIMI.md › İstemci bileşeni");
  // Panelin kabuğu para birimini hiç çözmez (zil ve asistan tutarı kendi eylemlerinde seciliPara() ile üretir)
  const kabuk = read("src/app/panel/layout.tsx");
  assert.doesNotMatch(kabuk, /seciliParaDurumu|<ParaKapsami|<SayfaParasi/);
  // Sağlayıcıyı yalnız SayfaParasi kurar: değer hep sayfanın isteğindeki seciliParaDurumu()'ndan gelir
  const kuran: string[] = [];
  const gez = (dir: string) => {
    for (const ad of readdirSync(join(root, dir))) {
      const p = join(dir, ad);
      if (statSync(join(root, p)).isDirectory()) gez(p);
      else if (/\.tsx?$/.test(ad) && /<ParaKapsami[\s>]/.test(read(p))) kuran.push(p);
    }
  };
  gez("src");
  assert.deepEqual(kuran, [SAYFA_SAGLAYICISI]);
  // Tarama boşa çalışmıyor: örnek ağaçlar
  assert.equal(saglayiciBulgusu("tests/fixtures/para-agaci/hazir-dogru.tsx", true), null, "sağlayıcılı sayfa uyar");
  assert.match(saglayiciBulgusu("tests/fixtures/para-agaci/hazir-saglayicisiz.tsx", true) ?? "", /SayfaParasi ile sarmıyor.*hazir-dogru-bilesen/);
  assert.match(saglayiciBulgusu("tests/fixtures/para-agaci/hazir-dogru.tsx", false) ?? "", /sayfa olmayan rota/, "düzen olsaydı");
  assert.match(saglayiciBulgusu("tests/fixtures/para-agaci/kabuk-saglayicili.tsx", false) ?? "", /para-sayfasi\.tsx#SayfaParasi/);
  assert.equal(saglayiciBulgusu("tests/fixtures/para-agaci/hazir-yanlis.tsx", true), null, "kancasız sayfaya sağlayıcı gerekmez");
});

test("istemci (a)(b): gezinmede kabuk eski kalsa da sayfanın değeri kazanır (sayfa sağlayıcısı içte)", async () => {
  await bilesenler();
  // Kabuk eski çizimde kalmış bir sağlayıcı kursaydı bile (kurmuyor; üstteki test) sayfanın kendi sağlayıcısı içtedir
  const ic = (birim: string) => createElement(ParaKapsami, { para: Promise.resolve({ birim }) }, sarili(null));
  const kenyaSayfasi = await ciz(createElement(ParaKapsami, { para: Promise.resolve({ birim: "TRY" }) }, ic("KES")));
  assert.equal(kenyaSayfasi, `<span>5.260${NBSP}KES | 5,26${NBSP}KES</span>`, "Kenya verisi ₺ ile yazılmaz");
  const tuzlaSayfasi = await ciz(createElement(ParaKapsami, { para: Promise.resolve({ birim: "KES" }) }, ic("TRY")));
  assert.equal(tuzlaSayfasi, `<span>${money(5260)} | ${tlUnit(5.26)}</span>`, "Tuzla verisi KES ile yazılmaz");
});

// ---------------------------------------------------------------- Hazır ekran kuralı

test("hazır ekran: listedeki ekranın ağacı tl ailesini doğrudan almaz, ₺ / TL yazmaz, biçimi sabitlemez (örnek ağaçla sınanır)", () => {
  for (const kalip of PARA_HAZIR) {
    const bulgular = hazirEkranBulgulari(`src/app${kalip}/page.tsx`);
    assert.deepEqual(bulgular.map(bulguMetni), [], `${kalip} para birimine hazır ama tutarı Türk lirasıyla yazan kod var (docs/PARA-BICIMI.md)`);
  }
  // Uyan örnek: sayfa seciliPara ve subeParasi, yardımcıya biçimi açıkça verir, istemci bileşeni useParaBicimi; num ve pct serbest
  assert.deepEqual(hazirEkranBulgulari("tests/fixtures/para-agaci/hazir-dogru.tsx").map(bulguMetni), []);
  // Çiğneyen örnek: sayfa temiz, ağacındaki bileşen tl'yi doğrudan alır ve "₺" yazar: ikisi de bulunur, yol bileşeni gösterir
  const yanlis = hazirEkranBulgulari("tests/fixtures/para-agaci/hazir-yanlis.tsx");
  assert.deepEqual(yanlis.map((b) => b.tur).sort(), ["simge", "tl"]);
  for (const b of yanlis) assert.ok(b.yol.some((y) => y.includes("hazir-yanlis-bilesen.tsx")), bulguMetni(b));
  // Çiğneyen örnek: tl yok, "₺" yok, ama biçim Türk lirasına sabit: ortak yardımcının varsayılanı ANA_PARA_BICIMI (sayfa
  // biçimi vermeden çağırır; çıktı Kenya'da da "₺" olurdu) ve paraBicimi("TRY")
  const sabit = hazirEkranBulgulari("tests/fixtures/para-agaci/hazir-sabit.tsx");
  assert.deepEqual(sabit.map((b) => b.tur), ["sabit", "sabit"], sabit.map(bulguMetni).join("\n"));
  assert.ok(sabit.some((b) => b.metin === "ANA_PARA_BICIMI" && b.yol.some((y) => y.includes("hazir-sabit-yardimci.ts#ozet"))), sabit.map(bulguMetni).join("\n"));
  assert.ok(sabit.some((b) => b.metin === 'paraBicimi("TRY")' && b.dosya.endsWith("hazir-sabit.tsx")), sabit.map(bulguMetni).join("\n"));
  // P3'ün genel taraması (paraAgaci) sabit biçimi aramaz: dönüşmemiş ekranların listesi değişmez
  assert.deepEqual(paraAgaci("tests/fixtures/para-agaci/hazir-sabit.tsx").map(bulguMetni), []);
  // Araçların kendisi temiz: para biçimine giden yol bulgu değildir (içlerindeki ana para birimi "Tümü"nün biçimidir)
  for (const dosya of ["src/components/panel/para-kapsami.tsx", "src/components/panel/para-sayfasi.tsx", "src/server/para.ts", "src/lib/para.ts"]) {
    assert.deepEqual(paraAgaci(dosya).map(bulguMetni), [], dosya);
  }
  assert.equal(relative(root, join(root, "src")), "src");
});

test("hazır çıktılar (P8b-3): zil, asistanın üç aracı, sesli asistan ve gün sonu e-postaları kök işlevden taranır (kokAd)", () => {
  // Zil bütün satırlarıyla; asistanın Bugün özeti, bekleyen işleri ve gün sonu; sesli asistanın kapısı; gün sonu e-postalarının
  // gönderenleri ve kurucuları. İstisnalar satır içi ve gerekçeli (tests/ekran-para.test.ts: komisyon, maliyet modeli, "TL")
  const kokler: [string, string][] = [
    ["src/server/actions/notifications.ts", "loadPanelNotifications"],
    ["src/server/assistant-reads/index.ts", "todayFor"],
    ["src/server/assistant-reads/index.ts", "pendingFor"],
    ["src/server/ai/assistant/read-tools.ts", "bugunOzeti"],
    ["src/server/ai/assistant/read-tools.ts", "bekleyenIsler"],
    ["src/server/ai/assistant/read-tools.ts", "gunSonu"],
    ["src/server/asistan-ses/kapi.ts", "aracIstegi"],
    ["src/server/asilpos/gun-sonu.ts", "sendDayEndEmail"],
    ["src/server/asilpos/gun-sonu.ts", "sendStaffDayEnd"],
    ["src/server/asilpos/gun-sonu.ts", "sendPavoEmail"],
    ["src/server/asilpos/gun-sonu.ts", "sendPhotoEmail"],
    ["src/lib/asilpos/gun-sonu.ts", "renderDayEnd"],
    ["src/lib/asilpos/gun-sonu.ts", "renderStaffDayEnd"],
    ["src/lib/asilpos/gun-sonu.ts", "renderPhotoMail"],
    ["src/lib/asilpos/bank-pos.ts", "renderPavoMail"],
  ];
  for (const [kok, kokAd] of kokler) assert.deepEqual(hazirEkranBulgulari(kok, { kokAd }).map(bulguMetni), [], `${kok}#${kokAd}`);
  // Kök daralır: dosyanın öbür işlevleri taranmaz; dosya bütünüyle taranınca bulunur (zilin dosyasında içgörü uyarılarının
  // Türk lirası metni). P12'den beri gün sonu dosyası bütünüyle temiz: otomatik raporun notu ve düzeltmenin işlem geçmişi
  // günün şubesinin biçimiyle (day.para), dosya artık ana para biçimini almaz. Olmayan ad hata
  assert.ok(hazirEkranBulgulari("src/server/actions/notifications.ts").length > 0);
  assert.deepEqual(hazirEkranBulgulari("src/server/asilpos/gun-sonu.ts").map(bulguMetni), []);
  assert.throws(() => hazirEkranBulgulari("src/lib/asilpos/gun-sonu.ts", { kokAd: "yokBoyleBirIslev" }), /yokBoyleBirIslev bildirimi yok/);
});
