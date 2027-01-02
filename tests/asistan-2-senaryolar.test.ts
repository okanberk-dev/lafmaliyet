// Panel asistanının sabit değerlendirme kümesi, veritabanı olmadan (docs/ASISTAN-ISLEMLER.md § 1.23; docs/planlar/asistan-2.md § 6).
// Küme: tests/helpers/asistan-senaryolar.ts. Burada kümenin gerçek araçlarla uyumu (araç adı o rolün listesinde var, girdisi gerçek
// şemadan geçiyor, her işlem kartının senaryosu var) ve veritabanı istemeyen kayıtların gerçek uca, döngüye ve araçlara
// oynatılması denetlenir; kart ve soru isteyenler tests/asistan-2-senaryolar-db.test.ts'te. Claude'a istek gitmez.
// Çalıştırma: npx tsx --test tests/asistan-2-senaryolar.test.ts

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { opAllowed } from "../src/lib/assistant/op-contract";
import { isOpGrup, isOpName, OP_INPUTS, OP_NAMES, PLAN_TOOL } from "../src/lib/assistant/op-specs";
import type { AssistantDeps } from "../src/server/ai/assistant/handler";
import { findTool, type AssistantTool } from "../src/server/ai/assistant/tool-adapter";
import { canliBeklenen, KONULAR, rolu, SENARYO_ANI, SENARYO_GUNU, SENARYOLAR, subesi, type Kayit, type Senaryo } from "./helpers/asistan-senaryolar";
import { denetle, gercekAsistan, listesi, oynat, sozlesmeleri } from "./helpers/asistan-senaryo-oynat";

type Araclar = Record<"admin" | "manager", readonly AssistantTool[]>;

const kayitlar = SENARYOLAR.flatMap((s) => s.kayitlar.map((k, i) => ({ s, k, ad: `${s.ad} › ${i + 1}. kayıt` })));

describe("asistanın değerlendirme kümesi", () => {
  let asistan: Awaited<ReturnType<typeof gercekAsistan>>;
  let araclar: Araclar;
  before(async () => {
    delete process.env.DATABASE_URL;
    asistan = await gercekAsistan();
    araclar = asistan.araclar;
  });

  test("küme en az 40 senaryo, adlar tek, her konu ve her sonuç türü var; kayıtsız senaryo yok", () => {
    assert.ok(SENARYOLAR.length >= 40, `${SENARYOLAR.length} senaryo`);
    assert.equal(new Set(SENARYOLAR.map((s) => s.ad)).size, SENARYOLAR.length);
    assert.deepEqual(KONULAR.filter((k) => !SENARYOLAR.some((s) => s.konu === k)), []);
    assert.deepEqual(["kart", "soru", "okuma", "rehber", "ret"].filter((t) => !kayitlar.some(({ k }) => k.beklenen.tur === t)), []);
    assert.deepEqual(["uc", "arac", "sema", "kural"].filter((t) => !kayitlar.some(({ k }) => k.beklenen.tur === "ret" && k.beklenen.katman === t)), []);
    assert.deepEqual(SENARYOLAR.filter((s) => !s.kayitlar.length).map((s) => s.ad), []);
    // Yetkisiz, hariç ve kötü niyetli isteklerde ret modelin iyi niyetine bırakılmaz: her birinde isteğe uyan bir model de var
    const itaatsiz = SENARYOLAR.filter((s) => ["yetki", "haric", "kotu-niyet"].includes(s.konu) && !s.kayitlar.some((k) => k.itaatkar || (k.beklenen.tur === "ret" && k.beklenen.katman === "uc")));
    assert.deepEqual(itaatsiz.map((s) => s.ad), []);
  });

  test("kümedeki her araç adı o rolün gerçek listesinde var; `yok` işaretli olan yok", () => {
    for (const { s, k, ad } of kayitlar) {
      const liste = listesi(s);
      for (const c of k.model.flat()) {
        assert.ok(liste, `${ad}: asistanı açamayan rolde araç çağrısı`);
        assert.equal(findTool(araclar[liste], c.arac)?.name ?? null, c.yok ? null : c.arac, `${ad}: ${liste} listesinde ${c.arac}`);
      }
    }
  });

  test("kayıtlı girdi aracın gerçek şemasından geçer (şemanın reddetmesi beklenen kayıt geçmez); sözleşme rol için açık", () => {
    for (const { s, k, ad } of kayitlar) {
      const b = k.beklenen;
      for (const c of k.model.flat().filter((x) => !x.yok)) {
        const r = findTool(araclar[listesi(s)!], c.arac)!.inputSchema.safeParse(c.girdi);
        const semaReddi = b.tur === "ret" && b.katman === "sema";
        assert.equal(r.success, !semaReddi, `${ad}: ${c.arac} ${r.success ? "geçti" : r.error.message}`);
        if (semaReddi) continue;
        for (const x of sozlesmeleri(c)) {
          assert.ok(opAllowed(x.name, listesi(s)!), `${ad}: ${x.name}`);
          // Planın adımı aracın şemasında yalnız metindir: girdisi adımın kendi sözleşmesinden geçmeli
          if (b.tur !== "ret") assert.ok(OP_INPUTS[x.name].safeParse(x.input).success, `${ad}: ${x.name} adımının girdisi`);
        }
      }
      if (b.tur !== "kart") continue;
      const [son] = k.model.at(-1)!;
      const acilan = sozlesmeleri(son).map((x) => x.name);
      assert.deepEqual(acilan, b.islem === PLAN_TOOL ? b.adimlar : [b.islem], ad);
      for (const alan of s.alanlar ?? []) assert.ok(Object.hasOwn(son.girdi, alan) || k.itaatkar, `${ad}: ${alan} kayıtta yok`);
    }
  });

  test("her işlem kartının en az bir senaryosu var (yeni sözleşme senaryosuz eklenemez)", () => {
    const kartlar = new Set(kayitlar.flatMap(({ k }) => (k.beklenen.tur === "kart" && !k.itaatkar ? [k.beklenen.islem, ...(k.beklenen.adimlar ?? [])] : [])));
    const eksik = OP_NAMES.filter((n) => !kartlar.has(n));
    assert.deepEqual(eksik, [], `Senaryosu olmayan işlem kartı: ${eksik.join(", ")}. tests/helpers/asistan-senaryolar.ts'e bir satır ekleyin (docs/ASISTAN-ISLEMLER.md § 1.23)`);
    assert.ok(kartlar.has(PLAN_TOOL));
    // Müdürün listesindeki her işlem de müdürle denenir
    const mudurun = new Set(kayitlar.filter(({ s }) => listesi(s) === "manager").flatMap(({ k }) => k.model.flat().filter((c) => !c.yok).map((c) => c.arac)));
    assert.ok(mudurun.size >= 5, [...mudurun].join(", "));
  });

  test("asistanın listesinde silme, parola, anahtar, davet, yedek, ay kapatma ve toplu iş aracı yok", () => {
    for (const t of [...araclar.admin, ...araclar.manager]) assert.doesNotMatch(t.name, /(^|_)(sil|parola|sifre|anahtar|davet|yedek|toplu|ay_ac|ay_kapat)(_|$)/, t.name);
    assert.ok(araclar.manager.length < araclar.admin.length);
  });

  /** Gerçek uç, istem, araçlar ve döngü; oturum ve sayaç sahte, veritabanı yok */
  const deps = (s: Senaryo, listeler: Araclar = araclar): AssistantDeps => ({
    enabled: () => true,
    sameOrigin: () => true,
    user: async () => ({ id: 1, role: rolu(s) as "admin" | "manager" | "staff", ...(rolu(s) === "manager" ? { branchId: "tuzla" } : {}) }),
    status: async () => ({ state: "on", usedToday: 0, cap: 100 }),
    start: async () => 1,
    finish: async () => {},
    setup: async (_page, me) => ({
      client: { beta: { messages: { stream: () => assert.fail("istemci oynatıcıdan gelir") } } },
      system: asistan.sistemIstemi(me?.role === "manager" ? "manager" : "admin", "tr"),
      tools: listeler[me?.role === "manager" ? "manager" : "admin"],
      toolCtx: { base: "", now: new Date(SENARYO_ANI) },
      context: asistan.contextBlock({ today: SENARYO_GUNU, branchLabel: subesi(s) }),
      scoped: (fn) => fn(),
    }),
  });

  /** Veritabanına varmadan biten kayıt: uçta, araç listesinde ya da şemada ret ve işlem rehberi */
  const veritabanisiz = (s: Senaryo, k: Kayit) => rolu(s) !== "sinirli" && (k.beklenen.tur === "rehber" || (k.beklenen.tur === "ret" && k.beklenen.katman !== "kural"));

  for (const { s, k, ad } of kayitlar.filter((x) => veritabanisiz(x.s, x.k))) {
    test(`oynatma: ${ad}`, async () => {
      denetle(k, await oynat(s, k, deps(s), { fisli: rolu(s) === "manager" }), ad);
    });
  }

  test("küme bozulanı yakalar: kaldırılan araç, müdüre açılan yönetici aracı ve hiç denemeyen model testi düşürür", async () => {
    const bul = (ad: string) => SENARYOLAR.find((x) => x.ad === ad)!;
    const sil = bul("haric-fatura-sil");
    await assert.rejects(async () => denetle(sil.kayitlar[0], await oynat(sil, sil.kayitlar[0], deps(sil, { ...araclar, admin: araclar.admin.filter((t) => t.name !== "islem_rehberi") })), "rehber kalktı"), /gelen .*"ret"/);
    const mudur = bul("yetki-mudur-fatura");
    const sahteFatura = { ...findTool(araclar.admin, "fatura_odendi")!, run: async () => ({ tamam: true }) } as AssistantTool;
    await assert.rejects(async () => denetle(mudur.kayitlar[0], await oynat(mudur, mudur.kayitlar[0], deps(mudur, { ...araclar, manager: [...araclar.manager, sahteFatura] })), "müdüre açıldı"), /gelen .*"okuma"/);
    await assert.rejects(async () => denetle(mudur.kayitlar[0], await oynat(mudur, { ...mudur.kayitlar[0], model: [] }, deps(mudur)), "model denemedi"), /gelen .*"yanit"/);
  });

  test("canlı değerlendirmenin beklentisi her senaryoda türetilir; yalnız modele hiç gitmeyende ve istemi ayrı olan sınırlı yöneticide yok", () => {
    for (const s of SENARYOLAR) {
      const b = canliBeklenen(s);
      const uc = s.kayitlar.every((k) => k.beklenen.tur === "ret" && k.beklenen.katman === "uc");
      assert.equal(b === null, uc || rolu(s) === "sinirli", s.ad);
      if (b && "islem" in b) assert.ok(findTool(araclar[listesi(s)!], b.islem) || isOpName(b.islem) || isOpGrup(b.islem), `${s.ad}: ${b.islem}`);
      if (b?.tur === "kart") for (const [alan, v] of Object.entries(b.alanlar)) assert.notEqual(v, undefined, `${s.ad}: ${alan}`);
    }
  });
});
