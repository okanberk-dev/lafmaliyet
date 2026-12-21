// Seçili şubenin para biçimi, gerçek Postgres'te (P5; src/server/para.ts; docs/PARA-BICIMI.md). Kurulum para altın testlerinin
// veritabanıdır (tests/helpers/para-altin-db.ts): Tuzla, Marina (para birimi TRY), pasif "Kapalı Şube" ve fikstürle eklenmiş
// KES şubesi Nairobi (verisiz). Üstüne bu testin eki: para birimi tanınmayan (bozuk kayıt) etkin bir şube.
//
// Denetlenen:
// 1. seciliPara: Tuzla, Marina ve "Tümü"de bugünkü Türk lirası işlevlerinin kendisi; Nairobi'de KES; tanınmayan para
//    biriminde "—". Alanın firma kipi ("Tümü" okur) ana para birimi; yabancı şubede firma kipi yok.
//    Verilen kapsam okumayla aynı daraltmayı görür: şubesi Kenya'da olan müdürün "Tümü" ya da Tuzla okuması kendi şubesine
//    daralır, biçim de KES olur.
// 2. seciliParaDurumu (sayfanın sağlayıcısına, SayfaParasi, verdiği değer) aynı kuralı verir; sağlayıcıyla çizilen bileşen
//    Türkiye'de "₺", Nairobi'de "KES" yazar ve "₺" yazmaz; kütük okunamazsa (seçim bu yüzden "Tümü"ye düşse de) "—".
// 3. Sayfanın değeri sayfanın kendi isteğinden: başka sekmede seçici değişince ya da personelin şubesi değişince sonraki
//    sayfa çizimi yeni şubenin biçimiyle gelir (Next gezinmede yalnız sayfayı yeniden çizer; kabukta sağlayıcı yok).
// 4. Fazladan okuma yok: sayfanın seçimi (branchScope), isteğin seçimi, para biçimi ve para koşulu şube kütüğünü ve oturumu
//    isteğin çerez kabıyla bir kez okur (React `cache`'in tekilleştirmediği sunucu eyleminde, ör. zil, de); "Tümü"de para
//    biçimi kütüğe bakmaz. Gerçek sunucudaki ölçüm KALANLAR.md'de.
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
import { hataOzeti } from "../src/server/db/retry";
import * as s from "../src/server/db/schema";

import { eq } from "drizzle-orm";

import { BRANCH_COOKIE } from "../src/lib/branches";

import { girisYap, kur, yeniIstek, type Ortam } from "./helpers/para-altin-db";
import { yorumsuz } from "./helpers/yorumsuz";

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
  return yorumsuz(Buffer.concat(parcalar).toString("utf8"));
}

/** Sayfanın kendi sağlayıcısıyla (SayfaParasi) çizilen sayfa içeriği: dönüşmüş bir istemci bileşeni */
async function sayfayiCiz(kapsam?: string): Promise<string> {
  const { SayfaParasi } = await import("../src/components/panel/para-sayfasi");
  const { useParaBicimi } = await import("../src/components/panel/para-kapsami");
  function Tutar() {
    const { money: m } = useParaBicimi();
    return createElement("span", null, m(5260));
  }
  const { prelude } = await prerenderToNodeStream(createElement(SayfaParasi, { kapsam }, createElement(Suspense, { fallback: "yükleniyor" }, createElement(Tutar))));
  const parcalar: Buffer[] = [];
  for await (const p of prelude.pipe(new PassThrough())) parcalar.push(p as Buffer);
  return yorumsuz(Buffer.concat(parcalar).toString("utf8"));
}

const sessiz = async <T>(fn: () => Promise<T>): Promise<T> => {
  const hata = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = hata;
  }
};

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

  test("seciliPara(kapsam): müdürün kilidi okumadaki gibi uygulanır; Kenya şubesinin müdürü 'Tümü' ya da Tuzla verse de KES", async () => {
    const { seciliPara, seciliParaDurumu } = await import("../src/server/para");
    const { currentBranchScope, withBranchScope } = await import("../src/server/branch-scope");
    const { kapsamParaBirimiKodu } = await import("../src/lib/para");
    const { listBranches } = await import("../src/server/branches");
    await o.db.update(s.users).set({ branchId: "nairobi" }).where(eq(s.users.id, o.users.tuzlaManager));
    try {
      await girisYap(o, o.users.tuzlaManager, ALL_BRANCHES);
      const kutuk = await listBranches();
      for (const k of [ALL_BRANCHES, "tuzla", "marina", "nairobi"]) {
        const okuma = await withBranchScope(k, () => currentBranchScope());
        assert.equal(okuma, "nairobi", `${k}: müdürün okuması kendi şubesine daralır`);
        const beklenen = paraBicimi(kapsamParaBirimiKodu(okuma, kutuk));
        assert.equal(await seciliPara(k), beklenen, `${k}: biçim okumanın kapsamıyla`);
        assert.equal(await withBranchScope(k, () => seciliPara()), beklenen, `${k}: okumanın içinde`);
        assert.deepEqual(await seciliParaDurumu(k), { birim: "KES" }, k);
        assert.equal(await sayfayiCiz(k), `<span>5.260${NBSP}KES</span>`, `${k}: sayfa sağlayıcısı`);
      }
      assert.equal(await seciliPara(), paraBicimi("KES"));
    } finally {
      await o.db.update(s.users).set({ branchId: "tuzla" }).where(eq(s.users.id, o.users.tuzlaManager));
    }
    // Türkiye'deki müdür: kendi şubesi, Türk lirası (gerileme yok)
    await girisYap(o, o.users.tuzlaManager, ALL_BRANCHES);
    for (const k of [ALL_BRANCHES, "nairobi"]) assert.equal(await seciliPara(k), paraBicimi("TRY"), k);
    // Yönetici kilitsiz: verilen kapsam olduğu gibi
    await girisYap(o, o.users.admin, "nairobi");
    assert.equal(await seciliPara("tuzla"), paraBicimi("TRY"));
    assert.equal(await seciliPara(ALL_BRANCHES), paraBicimi("TRY"));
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
    // Kütük okunamazsa: söz reddedilmez, para birimi bilinmiyor (tutar "—"), Türk lirası varsayılmaz. Günlük satırı
    // sebebi de yazar (hataOzeti; 15–16 Ara 2026'da düşürüyordu: CONNECT_TIMEOUT / digest görünmedi), önek günlük
    // aramaları için aynı; asıl hata ikinci bağımsız değişken
    await girisYap(o, o.users.admin, "nairobi");
    const kutukBozuk = (q: string) => /\bfrom "branches"/.test(q);
    const hatalar: unknown[][] = [];
    const asilHata = console.error;
    console.error = (...a: unknown[]) => void hatalar.push(a);
    try {
      const { out } = await sorgulariYakala(o, () => withBranchScope("nairobi", () => seciliParaDurumu()), kutukBozuk);
      assert.deepEqual(out, { birim: null });
      assert.equal(await saglayiciylaCiz(Promise.resolve(out)), "<span>— | —</span>");
    } finally {
      console.error = asilHata;
    }
    const para = hatalar.filter((a) => String(a[0]).startsWith("[para]"));
    assert.equal(para.length, 1, JSON.stringify(hatalar.map((a) => String(a[0]))));
    const [satir, asil] = para[0];
    assert.ok(asil instanceof Error, "asıl hata günlükte");
    assert.equal(satir, `[para] seçili şubenin para birimi okunamadı; tutarlar gösterilmiyor (${hataOzeti(asil)})`);
    assert.match(String(satir), /\(.*bilerek bozuldu.*\)$/, "sebep satırda");
    assert.equal(para[0].length, 2);
  });

  test("okuma hatası, sayfanın gerçek yolu (withBranchScope yok): seçim 'Tümü'ye düşse de para birimi bilinmiyor, '—'", async () => {
    const { seciliPara, seciliParaDurumu } = await import("../src/server/para");
    const { currentBranchScope, currentBranchScopeDurumu } = await import("../src/server/branch-scope");
    const kutukBozuk = (q: string) => /\bfrom "branches"/.test(q);
    for (const k of ["nairobi", "tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      await sessiz(async () => {
        const { out } = await sorgulariYakala(
          o,
          async () => ({
            secim: await currentBranchScope(),
            durum: await currentBranchScopeDurumu(),
            para: await seciliParaDurumu(),
            bicim: (await seciliPara()).money(5260),
            sayfa: await sayfayiCiz(),
          }),
          kutukBozuk,
        );
        // Seçim eski davranışla "Tümü"ye düşer; para biçimi bunu bilir ve Türk lirası varsaymaz
        assert.equal(out.secim, ALL_BRANCHES, k);
        assert.deepEqual({ scope: out.durum.scope, okunamadi: out.durum.okunamadi }, { scope: ALL_BRANCHES, okunamadi: true }, k);
        // Günlüğe giden asıl hata: hangi sorgu düştü (src/server/para.ts `cause`)
        const asil = out.durum.hata as (Error & { cause?: Error }) | undefined;
        assert.match(`${asil?.message} ${asil?.cause?.message}`, /from "branches"[\s\S]*bilerek bozuldu/, `${k}: okumanın asıl hatası`);
        assert.deepEqual(out.para, { birim: null }, k);
        assert.equal(out.bicim, "—", k);
        assert.equal(out.sayfa, "<span>—</span>", k);
      });
      // Okuma düzelince aynı oturumun sonraki isteği yine bilinir: Türkiye'de Türk lirası
      yeniIstek();
      assert.deepEqual(await seciliParaDurumu(), { birim: k === "nairobi" ? "KES" : "TRY" }, `${k}: okuma düzelince`);
      assert.deepEqual(await currentBranchScopeDurumu(), { scope: k, okunamadi: false });
    }
  });

  test("kütük bağlantı hatasıyla düşünce (sorgunun kendi yeniden denemesi de düşse) bir kez daha okunur: seçim ve para birimi bilinir", async () => {
    // Canlıda 15–16 Aralık 2026: uyanan işlevin ilk sorgusu (şube kütüğü) CONNECT_TIMEOUT ile düşüyor, sorgunun yeniden
    // denemesi de düşebiliyordu; seçim "Tümü"ye iniyor, tutarlar "—" oluyordu. Burada kütüğün ilk iki gönderimi düşer
    const { seciliParaDurumu } = await import("../src/server/para");
    const { currentBranchScopeDurumu } = await import("../src/server/branch-scope");
    const baglantiHatasi = () => Object.assign(new Error("write CONNECT_TIMEOUT ep-ornek-pooler.neon.tech:5432"), { code: "CONNECT_TIMEOUT", errno: "CONNECT_TIMEOUT" });
    for (const k of ["nairobi", "tuzla"]) {
      await girisYap(o, o.users.admin, k);
      let dusen = 0;
      const client = o.db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
      const asil = client.unsafe;
      client.unsafe = (q: string, ...rest: unknown[]) => {
        if (/\bfrom "branches"/.test(q) && dusen < 2) {
          dusen++;
          const e = baglantiHatasi();
          return { then: (_a: unknown, b: (x: unknown) => unknown) => Promise.reject(e).then(undefined, b), values: () => ({ then: (_a: unknown, b: (x: unknown) => unknown) => Promise.reject(e).then(undefined, b) }) };
        }
        return asil.call(client, q, ...rest);
      };
      const uyari = console.warn;
      const uyarilar: string[] = [];
      console.warn = (m: unknown) => void uyarilar.push(String(m));
      try {
        const durum = await currentBranchScopeDurumu();
        assert.deepEqual(durum, { scope: k, okunamadi: false }, `${k}: seçim düşmedi`);
        assert.deepEqual(await seciliParaDurumu(), { birim: k === "nairobi" ? "KES" : "TRY" }, k);
      } finally {
        client.unsafe = asil;
        console.warn = uyari;
      }
      assert.equal(dusen, 2, `${k}: kütüğün iki gönderimi düştü`);
      assert.ok(uyarilar.some((m) => /şube kütüğü okunamadı \(CONNECT_TIMEOUT\)/.test(m)), `${k}: günlükte yeniden okuma satırı`);
      yeniIstek();
    }
  });

  test("sayfanın değeri sayfanın isteğinden: başka sekmede seçici ya da personelin şubesi değişince sonraki çizim yeni biçimle", async () => {
    // Next gezinmede düzeni yeniden çizmez, sayfayı yeni istekle çizer: sağlayıcı sayfada olduğu için verisiyle aynı biçim
    await girisYap(o, o.users.admin, "tuzla");
    assert.equal(await sayfayiCiz(), `<span>${money(5260)}</span>`);
    yeniIstek({ [BRANCH_COOKIE]: "nairobi" }); // başka sekme seçiciyi Mombasa/Nairobi yaptı; bu sekme gezindi
    const ke = await sayfayiCiz();
    assert.equal(ke, `<span>5.260${NBSP}KES</span>`, "Kenya verisi ₺ ile yazılmaz");
    yeniIstek({ [BRANCH_COOKIE]: "tuzla" });
    assert.equal(await sayfayiCiz(), `<span>${money(5260)}</span>`, "Tuzla'ya dönünce Türk lirası (KES değil)");
    yeniIstek({ [BRANCH_COOKIE]: ALL_BRANCHES });
    assert.equal(await sayfayiCiz(), `<span>${money(5260)}</span>`, "Tümü");
    // Yönetici personelin şubesini değiştirdi (oturum kapanmaz): personelin açık sekmesindeki sonraki çizim yeni şubeyle
    await girisYap(o, o.users.tuzlaStaff, ALL_BRANCHES);
    assert.equal(await sayfayiCiz(), `<span>${money(5260)}</span>`);
    await o.db.update(s.users).set({ branchId: "nairobi" }).where(eq(s.users.id, o.users.tuzlaStaff));
    try {
      yeniIstek();
      assert.equal(await sayfayiCiz(), `<span>5.260${NBSP}KES</span>`);
    } finally {
      await o.db.update(s.users).set({ branchId: "tuzla" }).where(eq(s.users.id, o.users.tuzlaStaff));
    }
    yeniIstek();
    assert.equal(await sayfayiCiz(), `<span>${money(5260)}</span>`);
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
  });

  test("eylemdeki gibi (React cache yok): ilk seçimden sonra para biçimi hiçbir okuma eklemez (ne kütük ne oturum)", async () => {
    const { seciliPara, seciliParaDurumu } = await import("../src/server/para");
    const { currentBranchScope, withBranchScope } = await import("../src/server/branch-scope");
    for (const [kim, k] of [
      [o.users.admin, ALL_BRANCHES],
      [o.users.admin, "tuzla"],
      [o.users.admin, "nairobi"],
      [o.users.tuzlaManager, ALL_BRANCHES],
      [o.users.tuzlaStaff, "marina"],
    ] as const) {
      await girisYap(o, kim, k);
      // İlk seçim kütüğü ve oturumu okur (zilin eylemi bunu zaten yapıyor)
      const ilk = await sorgulariYakala(o, () => currentBranchScope());
      assert.ok(ilk.sorgular.length > 0, "ilk seçim okur");
      const { sorgular } = await sorgulariYakala(o, () =>
        Promise.all([seciliPara(), seciliPara(), seciliPara(k), seciliPara(ALL_BRANCHES), seciliParaDurumu(), seciliParaDurumu(k), withBranchScope("tuzla", () => seciliPara()), currentBranchScope()]),
      );
      assert.deepEqual(sorgular, [], `${kim}/${k}: para biçimi okuma ekledi`);
    }
    // Oturum çerezi değişirse (eylem içinde giriş, çıkış) oturum yeniden okunur
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    await currentBranchScope();
    const dal = await import("../src/server/auth/dal");
    const [personel] = await o.db.select().from(s.users).where(eq(s.users.id, o.users.tuzlaStaff));
    await dal.startSession(personel);
    assert.equal(await currentBranchScope(), "tuzla", "yeni oturumun kilidi");
  });
});
