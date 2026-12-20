// Panelin hızı (10 Aralık 2026; docs/planlar/HIZ-OLCUMU.md › 10 Aralık): ekranda hiçbir sayı ve metin değişmeden
// 1. Next'in aynı istekteki ön getirme çizimi oturumdan önce durur (sayfanın okumaları ikinci kez yapılmaz)
// 2. Oturumun kullanıcısı ve şube kütüğü sunucu çiziminde bir kez okunur (React cache)
// 3. Veritabanı katmanı (drizzle-orm) paketlenmez, node_modules'tan tek kopya yüklenir (ölçüm: HIZ-OLCUMU.md › 10 Aralık)
// 4. "Aynı gider iki kez" karşılaştırmasının sadeleştirmesi aynı ad için bir kez hesaplanır (sınırlı bellek)
// 5. Canlı uç şube kütüğünü kapsamla paylaşır, okumaları tek turda
// Çalıştırma: npx tsx --test tests/panel-hiz.test.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { duplicateExpenses, FOLD_LIMIT, foldCacheSize, foldWords, sameExpenseName } from "../src/lib/calc/duplicate-expense";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** Bellekten önceki sadeleştirme (karşılaştırma için birebir kopyası) */
const foldReference = (text: string) =>
  text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const CORPUS = [
  "Muhasebe",
  "Yıldız MUHASEBE Ltd. Şti.",
  "İlaçlama (Kılavuz IPM)",
  "IŞIK ELEKTRİK",
  "ışık elektrik",
  "Çağlayan Gıda / Süt-Ürünleri",
  "Doğalgaz",
  "DOĞALGAZ FATURASI",
  "Café Crème",
  "  boşluklu   ad  ",
  "",
  "---",
  "Su (İSKİ)",
  "Kira 2026/12",
];

test("foldWords: bellekli sadeleştirme eskisiyle birebir aynı; ikinci çağrı da", () => {
  for (const s of CORPUS) {
    assert.equal(foldWords(s), foldReference(s), `ilk: ${JSON.stringify(s)}`);
    assert.equal(foldWords(s), foldReference(s), `bellekten: ${JSON.stringify(s)}`);
  }
  assert.equal(sameExpenseName("Muhasebe", "Yıldız MUHASEBE Ltd. Şti."), true);
  assert.equal(sameExpenseName("İlaçlama (Kılavuz IPM)", "Kılavuz IPM"), true);
  assert.equal(sameExpenseName("Personel yemeği", "Personel"), false, "kısa ad uzun adın parçası sayılmaz");
});

test("foldWords: bellek sınırlı (sınıra gelince boşalır), sonuç yine aynı", () => {
  for (let i = 0; i < FOLD_LIMIT + 25; i++) foldWords(`Tedarikçi ${i} Ş.`);
  assert.ok(foldCacheSize() <= FOLD_LIMIT, `bellek ${foldCacheSize()} > ${FOLD_LIMIT}`);
  assert.equal(foldWords("Tedarikçi 3 Ş."), foldReference("Tedarikçi 3 Ş."));
});

test("duplicateExpenses: aynı tedarikçi yüzlerce faturada; bulgu bellekten önceki kuralla aynı", () => {
  const invoices = Array.from({ length: 600 }, (_, i) => ({ supplier: i % 3 ? "Yıldız MUHASEBE Ltd. Şti." : "ÇAĞLAYAN GIDA", category: "Mal", amount: 100 + i }));
  const out = duplicateExpenses({
    fixed: [
      { id: 1, name: "Muhasebe", amount: 5000, branchId: null },
      { id: 2, name: "Kira", amount: 0, branchId: null },
    ],
    invoices,
    expenses: [{ label: "Muhasebe", description: null, amount: 250, branchId: "tuzla" }],
    manual: [{ label: "Su", key: "manual:su", amount: 0 }],
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].fixedId, 1);
  assert.equal(out[0].matches.filter((m) => m.kind === "fatura").length, 400);
  assert.equal(out[0].matches.filter((m) => m.kind === "harcama").length, 1);
});

test("istekAni: istek dışında (betik, test) beklemeden geçer, hata vermez", async () => {
  const { istekAni } = await import("../src/server/istek-ani");
  await istekAni();
});

test("oturum okuması: ön getirme çiziminde durur (istekAni çerezden ve veritabanından önce), çizimde bir kez okunur", () => {
  const src = read("src/server/auth/dal.ts");
  const start = src.indexOf("const readSessionUser = cache(");
  assert.ok(start > 0, "readSessionUser React cache ile sarılı (çizim başına bir okuma)");
  const body = src.slice(start, src.indexOf("\n});", start));
  const wait = body.indexOf("await istekAni()");
  assert.ok(wait > 0, "readSessionUser istekAni'yi bekler");
  assert.ok(wait < body.indexOf("cookies()"), "istekAni çerezden önce");
  assert.ok(wait < body.indexOf("getDb()"), "istekAni veritabanından önce");
});

test("şube seçimi de ön getirme çiziminde durur (istekAni çerezden ve kütükten önce); çizimin bitişi yutulmaz", () => {
  const src = read("src/server/branch-scope.ts");
  const start = src.indexOf("const istekSecimiOkumasi = cache(");
  assert.ok(start > 0);
  const body = src.slice(start, src.indexOf("\n});", start));
  const wait = body.indexOf("await istekAni()");
  assert.ok(wait > 0, "istekSecimiOkumasi istekAni'yi bekler");
  assert.ok(wait < body.indexOf("cookies()"), "istekAni çerezden önce");
  assert.ok(wait < body.indexOf("currentBranches()"), "istekAni şube kütüğünden önce");
  // Hatayı yutan iki yer çizimin bitişini yeniden fırlatır ("Tümü"ye düşmez, "okunamadı" sayılmaz); davranışı
  // tests/sube-kutugu-istek-ani-db.test.ts gerçek Next evresiyle sınar (kütüğün kendi okuma hatası:
  // tests/para-bicimi-db.test.ts)
  for (const [ad, bas] of [["requestBranchScope", "const requestBranchScope = cache("], ["currentBranchScopeDurumu", "export async function currentBranchScopeDurumu("]] as const) {
    const i = src.indexOf(bas);
    const govde = src.slice(i, src.indexOf("\n}", i));
    const yakala = govde.indexOf("catch (");
    assert.ok(yakala > 0, `${ad} hatayı adıyla yakalar`);
    assert.match(govde.slice(yakala), /^catch \((\w+)\) \{\s*if \(onGetirmeBitti\(\1\)\) throw \1;/, `${ad}: önce çizimin bitişi yeniden fırlatılır`);
  }
});

test("onGetirmeBitti: yalnız Next'in ön getirme çiziminin bitişi (HANGING_PROMISE_REJECTION, sarılıysa da)", async () => {
  const { onGetirmeBitti } = await import("../src/server/istek-ani");
  const ret = Object.assign(new Error("During prerendering, `connection()` rejects when the prerender is complete."), { digest: "HANGING_PROMISE_REJECTION" });
  assert.equal(onGetirmeBitti(ret), true);
  assert.equal(onGetirmeBitti(new Error("sarılı", { cause: ret })), true, "sarılı ret de tanınır");
  // Kütüğün kendi okuma hatası ve Next'in öbür sinyalleri bu değil: seçim bugünkü gibi "Tümü"ye düşer, "okunamadı" sayılır
  for (const e of [new Error("write CONNECT_TIMEOUT"), Object.assign(new Error("x"), { digest: "NEXT_REDIRECT" }), null, undefined, "HANGING_PROMISE_REJECTION", { digest: 1 }]) {
    assert.equal(onGetirmeBitti(e), false, String(e));
  }
});

test("konsol oturumu okuması da ön getirme çiziminde durur; doğrulayıcı belirteç yokken saate bakmaz", async () => {
  const src = read("src/server/auth/dal.ts");
  const start = src.indexOf("export async function getYonetimUser(");
  assert.ok(start > 0);
  const body = src.slice(start, src.indexOf("\n}\n", start));
  const wait = body.indexOf("await istekAni()");
  assert.ok(wait > 0, "getYonetimUser istekAni'yi bekler");
  assert.ok(wait < body.indexOf("cookies()"), "istekAni çerezden önce");
  // Belirteçsiz istekte new Date() çağrılmaz (Next ön çizimde saati okuyan kodu hata sayar)
  const { verifyYonetim } = await import("../src/server/auth/session");
  const asil = globalThis.Date;
  let okundu = 0;
  globalThis.Date = new Proxy(asil, { construct: (t, a) => (okundu++, Reflect.construct(t, a)) });
  try {
    assert.equal(await verifyYonetim(undefined), null);
  } finally {
    globalThis.Date = asil;
  }
  assert.equal(okundu, 0, "belirteç yokken new Date() yok");
});

// React cache yalnız bir sunucu bileşeni çiziminde (Flight isteği) bellekler; çizim dışında (sunucu eylemi, route
// handler, betik) her çağrı yeniden okur: oturumu değiştiren eylem aynı istekte eski oturumu görmez. Flight sunucusu Next'in
// derlenmiş kopyası, React react-server koşuluyla (çizimdeki gibi) denenir
test("React cache: çizim dışında her çağrı yeniden okur, çizim içinde bir kez", () => {
  const script = `
    const req = require("node:module").createRequire(process.cwd() + "/node_modules/next/package.json");
    const React = req("react");
    const Server = req("next/dist/compiled/react-server-dom-turbopack/server.node");
    const { Writable } = require("node:stream");
    let calls = 0;
    const read = React.cache(async () => ++calls);
    (async () => {
      await read(); await read();
      const outside = calls; calls = 0;
      async function App() { await read(); await read(); return "x"; }
      await new Promise((res) => Server.renderToPipeableStream(React.createElement(App), {}).pipe(new Writable({ write(c, e, cb) { cb(); }, final(cb) { res(); cb(); } })));
      console.log(JSON.stringify({ outside, inside: calls }));
    })();`;
  const out = JSON.parse(execFileSync(process.execPath, ["-C", "react-server", "-e", script], { encoding: "utf8" }).trim());
  assert.deepEqual(out, { outside: 2, inside: 1 });
});

test("şube kütüğü: sunucu çiziminde bir kez okunur, her çağırana kendi kopyası", () => {
  const src = read("src/server/branches.ts");
  assert.match(src, /import \{ cache \} from "react";/);
  assert.match(src, /const branchesOnce = cache\(/);
  const fn = src.slice(src.indexOf("export async function listBranches("), src.indexOf("export async function getBranch("));
  assert.match(fn, /branchesOnce\(db\)/, "listBranches belleğe bakar");
  assert.match(fn, /\.map\(\(b\) => \(\{ \.\.\.b, features: b\.features && \[\.\.\.b\.features\] \}\)\)/, "satırlar ve özellik dizileri kopyalanır: çağıran değiştirirse öbürü etkilenmez");
});

test("drizzle-orm paketlenmez (serverExternalPackages): node_modules'tan tek kopya", () => {
  const cfg = read("next.config.ts");
  const m = /serverExternalPackages:\s*\[([^\]]*)\]/.exec(cfg);
  assert.ok(m, "serverExternalPackages var");
  assert.match(m[1], /"drizzle-orm"/);
});

test("canlı uç: şube kütüğü kapsamın belleğinden (currentBranches), okumalar tek turda", () => {
  const src = read("src/app/api/canli/route.ts");
  assert.doesNotMatch(src, /\blistBranches\(/, "canlı uç kütüğü ikinci kez okumaz");
  assert.match(src, /currentBranchScope\(\),\s*currentBranches\(\)/);
  const first = src.indexOf("await Promise.all([readKaraokeLive()");
  assert.ok(first > 0 && src.slice(first, src.indexOf("]);", first)).includes("currentBranches()"), "kapsam ve kütük ilk turda");
});
