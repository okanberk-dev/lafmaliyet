// Seçili şubenin para biçimi, gerçek Postgres'te (P5; src/server/para.ts; docs/PARA-BICIMI.md). Kurulum para altın testlerinin
// veritabanıdır (tests/helpers/para-altin-db.ts): Tuzla, Marina (para birimi TRY), pasif "Kapalı Şube" ve fikstürle eklenmiş
// KES şubesi Nairobi (verisiz). Üstüne bu testin eki: para birimi tanınmayan (bozuk kayıt) etkin bir şube.
//
// Denetlenen:
// 1. seciliPara: Tuzla, Marina ve "Tümü"de bugünkü Türk lirası işlevlerinin kendisi; Nairobi'de KES; tanınmayan para
//    biriminde "—". Alanın firma kipi ("Tümü" okur) ana para birimi; yabancı şubede firma kipi yok.
// 2. seciliParaDurumu (panelin kabuğunun sağlayıcıya verdiği değer) aynı kuralı verir; sağlayıcıyla çizilen bileşen
//    Türkiye'de "₺", Nairobi'de "KES" yazar ve "₺" yazmaz; okuma hatasında "—" (Türk lirası değil).
// 3. Fazladan kütük okuması yok: sayfanın seçimi (branchScope), isteğin seçimi, para biçimi ve para koşulu şube kütüğünü
//    isteğin çerez kabıyla bir kez okur (seçim önceden her çağrıda okuyordu: React `cache`'in tekilleştirmediği sunucu
//    eyleminde, ör. zil, her seferinde); "Tümü"de para biçimi kütüğe bakmaz. Gerçek sunucudaki ölçüm KALANLAR.md'de.
//
// PARA_BICIMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_BICIMI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-bicimi-db.test.ts

import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { after, before, describe, test } from "node:test";

import { createElement, Suspense } from "react";
import { prerenderToNodeStream } from "react-dom/static";

import { ALL_BRANCHES } from "../src/lib/branches";
import { money, paraBicimi, tl, tl2, tlUnit } from "../src/lib/format";
import type { ParaDurumu } from "../src/lib/para";
import * as s from "../src/server/db/schema";

import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.PARA_BICIMI_TEST_DATABASE_URL;
const skip = !SERVER_URL && "PARA_BICIMI_TEST_DATABASE_URL yok";
const NBSP = " ";

/** Veritabanının ham istemcisine giden sorgular; `bozan` doğru dönen sorgu hata verir */
async function sorgulariYakala<T>(o: Ortam, fn: () => Promise<T>, bozan?: (q: string) => boolean): Promise<{ out: T; sorgular: string[] }> {
  const client = o.db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
  const asil = client.unsafe;
  const sorgular: string[] = [];
  client.unsafe = (q: string, ...rest: unknown[]) => {
    sorgular.push(q);
    if (bozan?.(q)) throw new Error("para biçimi testi: sorgu bilerek bozuldu");
    return asil.call(client, q, ...rest);
  };
  try {
    return { out: await fn(), sorgular };
  } finally {
    client.unsafe = asil;
  }
}

const kutukOkumasi = (sorgular: string[]) => sorgular.filter((q) => /\bfrom "branches"/.test(q)).length;

/** Sağlayıcının altında para biçimine geçmiş bir istemci bileşeni, söz çözülene dek beklenerek çizilir */
async function saglayiciylaCiz(para: Promise<ParaDurumu>): Promise<string> {
  const { ParaKapsami, useParaBicimi } = await import("../src/components/panel/para-kapsami");
  function Tutar() {
    const { money: m, tlUnit: u } = useParaBicimi();
    return createElement("span", null, `${m(5260)} | ${u(0.1234)}`);
  }
  const { prelude } = await prerenderToNodeStream(createElement(ParaKapsami, { para }, createElement(Suspense, { fallback: "yükleniyor" }, createElement(Tutar))));
  const parcalar: Buffer[] = [];
  for await (const p of prelude.pipe(new PassThrough())) parcalar.push(p as Buffer);
  return Buffer.concat(parcalar).toString("utf8").replace(/<!--.*?-->/g, "");
}

describe("para biçimi: seçili şubenin para birimi", { skip }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(SERVER_URL!, `laffogato_para_bicimi_${process.pid}`, "verisiz");
    await o.db.insert(s.branches).values({ id: "bozuk", name: "Bozuk", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 6, country: "TR", currency: "USD" });
  });
  after(async () => {
    await o?.kapat();
  });

  test("seciliPara: Tuzla, Marina ve Tümü bugünkü Türk lirası işlevleri; Nairobi KES; tanınmayan para birimi '—'", async () => {
    const { seciliPara } = await import("../src/server/para");
    for (const k of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      const b = await seciliPara();
      assert.equal(b, paraBicimi("TRY"), `${k}: ana para biriminin nesnesi`);
      assert.deepEqual([b.tl, b.money, b.tl2, b.tlUnit], [tl, money, tl2, tlUnit], `${k}: bugünkü işlevler`);
      assert.equal(b.money(5260), `5.260${NBSP}₺`);
    }
    await girisYap(o, o.users.admin, "nairobi");
    const k = await seciliPara();
    assert.equal(k, paraBicimi("KES"));
    assert.equal(k.money(5260), `5.260${NBSP}KES`);
    await girisYap(o, o.users.admin, "bozuk");
    const b = await seciliPara();
    assert.equal(b.bilinen, false);
    assert.equal(b.money(5260), "—", "tanınmayan para biriminde tutar gösterilmez (Türk lirası varsayılmaz)");
  });

  test("seciliPara: verilen kapsam ve okumanın kapsamı (withBranchScope) seçicinin önünde; firma kipi ana para birimi", async () => {
    const { seciliPara } = await import("../src/server/para");
    const { areaScope, withBranchScope, withBranchView } = await import("../src/server/branch-scope");
    await girisYap(o, o.users.admin, "tuzla");
    assert.equal(await withBranchScope("nairobi", () => seciliPara()), paraBicimi("KES"));
    assert.equal(await seciliPara("nairobi"), paraBicimi("KES"));
    assert.equal(await seciliPara(ALL_BRANCHES), paraBicimi("TRY"));
    // Tuzla seçiliyken alan firma kipinde: okuma "Tümü", biçim ana para birimi
    const firma = { nakit: "firma", karsilastirma: "firma" } as const;
    const tuzlaFirma = await withBranchView(firma, () => areaScope("nakit"));
    assert.equal(tuzlaFirma, ALL_BRANCHES);
    assert.equal(await seciliPara(tuzlaFirma), paraBicimi("TRY"));
    // Yabancı para birimli şubede firma kipi yok: biçim şubenin
    await girisYap(o, o.users.admin, "nairobi");
    const nairobiFirma = await withBranchView(firma, () => areaScope("nakit"));
    assert.equal(nairobiFirma, "nairobi");
    assert.equal(await seciliPara(nairobiFirma), paraBicimi("KES"));
  });

  test("seciliParaDurumu ve sağlayıcı: Türkiye'de ₺ (bugünkü işlevler), Nairobi'de KES ve ₺ yok; okuma hatasında '—'", async () => {
    const { seciliParaDurumu } = await import("../src/server/para");
    const { withBranchScope } = await import("../src/server/branch-scope");
    for (const k of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      assert.deepEqual(await seciliParaDurumu(), { birim: "TRY" }, k);
      assert.equal(await saglayiciylaCiz(seciliParaDurumu()), `<span>${money(5260)} | ${tlUnit(0.1234)}</span>`, `${k}: Türkiye'de gerileme yok`);
    }
    await girisYap(o, o.users.admin, "nairobi");
    assert.deepEqual(await seciliParaDurumu(), { birim: "KES" });
    const ke = await saglayiciylaCiz(seciliParaDurumu());
    assert.equal(ke, `<span>5.260${NBSP}KES | 0,1234${NBSP}KES</span>`);
    assert.ok(!ke.includes("₺"));
    await girisYap(o, o.users.admin, "bozuk");
    assert.equal(await saglayiciylaCiz(seciliParaDurumu()), "<span>— | —</span>");
    // Kütük okunamazsa: söz reddedilmez, para birimi bilinmiyor (tutar "—"), Türk lirası varsayılmaz
    await girisYap(o, o.users.admin, "nairobi");
    const hata = console.error;
    console.error = () => {};
    try {
      const { out } = await sorgulariYakala(o, () => withBranchScope("nairobi", () => seciliParaDurumu()), (q) => /\bfrom "branches"/.test(q));
      assert.deepEqual(out, { birim: null });
      assert.equal(await saglayiciylaCiz(Promise.resolve(out)), "<span>— | —</span>");
    } finally {
      console.error = hata;
    }
  });

  test("kütük: seçim, para biçimi ve para koşulu isteğin çerez kabıyla bir kez okur; Tümü'de para biçimi kütüğe bakmaz", async () => {
    const { seciliPara, seciliParaDurumu } = await import("../src/server/para");
    const { branchScope, currentBranchScope, currentParaBranchWhere } = await import("../src/server/branch-scope");
    // Sunucu eylemindeki gibi (React `cache` yok): her çağrı seçimi yeniden hesaplar, kütüğü yeniden okumaz
    for (const k of ["nairobi", "tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      const tur = () => Promise.all([branchScope(), currentBranchScope(), seciliPara(), currentBranchScope(), seciliPara(), seciliParaDurumu(), currentParaBranchWhere(s.cashReports.branchId)]);
      const ilk = await sorgulariYakala(o, tur);
      assert.equal(kutukOkumasi(ilk.sorgular), 1, `${k}: kütük istekte birden çok kez okundu`);
      assert.equal(kutukOkumasi((await sorgulariYakala(o, tur)).sorgular), 0, `${k}: kütük yeniden okundu`);
    }
    // "Tümü": para biçimi seçimin okumasının üstüne hiçbir şey okumaz (yalnız seçimin kendi oturum okuması: React `cache`
    // test ortamında tekilleştirmez, sayfa çiziminde istekte bir kez)
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    await currentBranchScope();
    const yalniz = (await sorgulariYakala(o, () => currentBranchScope())).sorgular.length;
    const { sorgular } = await sorgulariYakala(o, () => Promise.all([seciliPara(), seciliParaDurumu()]));
    assert.equal(kutukOkumasi(sorgular), 0, "Tümü'de para biçimi kütük okudu");
    assert.equal(sorgular.length, 2 * yalniz, "Tümü'de para biçimi seçimin okumasından fazlasını yaptı");
    assert.ok(sorgular.every((q) => /\bfrom "users"/.test(q)), "yalnız oturum okuması");
  });
});
