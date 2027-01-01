// Sesli asistanın iş ucu ve yazılı asistana köprüsü (docs/ASISTAN-SES.md › Sesle iş yapma; src/server/asistan-ses/islem.ts), sahte
// bağımlılıklarla: kapı sırası, görüşmenin kişiye, süreye ve şubeye bağlılığı, deneme şubesi, sözün sunucuya gidişi, ret ve soru
// yanıtları, süre ölçümü, aylık tutar sınırı, köprünün hafızasız ve ayrı sayaçlı çalışması. Veritabanı ve ağ yok.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { KartReddi, QuestionError } from "../src/lib/assistant/ask";
import { onizlemeMetin } from "../src/lib/assistant/onizleme-metin";
import type { OpCard } from "../src/lib/assistant/ops";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { kisininSozu } from "../src/lib/assistant/sorma-sinifi";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { createLimiter } from "../src/server/auth/rate-limit";
import type { AssistantDeps, AssistantSetup } from "../src/server/ai/assistant/handler";
import { handleAssistantPost } from "../src/server/ai/assistant/handler";
import { AYLIK_TAVAN_EN_COK_USD, asistanSesAyariOf, VARSAYILAN_ASISTAN_SES_AYARI, type AsistanSesAyari } from "../src/server/asistan-ses/bayrak";
import { gorusmeIzni, kopruIzni, ISLEM_METINLERI, ISLEM_SINIRI, islemIstegi, SOZLU_BEKLE_MS, type IslemDeps, type SesGorusmesi } from "../src/server/asistan-ses/islem";
import type { SesKullanici } from "../src/server/asistan-ses/kapi";
import { oturumIstegi, type OturumDeps } from "../src/server/asistan-ses/oturum";
import { KAYITSIZ_GORUSME_USD, SES_DAKIKA_USD, sesHarcamasi, tavanDoldu } from "../src/server/asistan-ses/tavan";

const ENV = {
  AGENT_TOOL_SECRET: "arac-gizli-degeri-en-az-otuz-iki-karakter-uzun-1",
  AGENT_SESSION_SECRET: "oturum-imza-anahtari-en-az-otuz-iki-karakter-uzun-2",
  ELEVENLABS_API_KEY: "sk_sahte",
  ELEVENLABS_PANEL_AGENT_ID: "agent_panel_ornek_0001",
};
const sube = (id: string, name: string, active = true): BranchRow => ({ id, name, kind: "fiziksel", posSource: "asilpos", active, country: "TR", currency: "TRY", sortOrder: 0 }) as unknown as BranchRow;
const SUBELER = [sube("deneme", "Deneme Şubesi"), sube("ikinci", "İkinci Şube")];
const kisi = (id: number, role: SesKullanici["role"], over: Partial<SesKullanici> = {}): SesKullanici => ({ id, name: `Kişi ${id}`, role, active: true, sessionVersion: 1, branchId: role === "manager" ? "ikinci" : null, branchActive: role === "manager" ? true : null, sinirli: false, ...over });
const KISILER: Record<number, SesKullanici> = { 1: kisi(1, "admin"), 2: kisi(2, "manager"), 4: kisi(4, "staff"), 7: kisi(7, "admin") };
const DENEME: AsistanSesAyari = { ...VARSAYILAN_ASISTAN_SES_AYARI, enabled: true, deneme: true, denemeSubesi: "deneme", mikrofon: true };
const ACIK: AsistanSesAyari = { ...DENEME, deneme: false, roller: ["admin", "manager"] };
const SIMDI = Date.UTC(2027, 0, 1, 9, 0, 0);
const OTURUM = "oturum-kimligi-aaaaaaaa";
const GORUSME: SesGorusmesi = { id: 11, userId: 1, sube: "ikinci", createdAt: new Date(SIMDI - 60_000) };
const KART = { id: "k1", tool: "urun_tukendi_yap", title: "t", subject: "Latte", branch: "İkinci Şube" } as unknown as OpCard;

function deps(over: Partial<IslemDeps> = {}) {
  const plan: Parameters<IslemDeps["planla"]>[] = [];
  const olcum: unknown[] = [];
  const d: IslemDeps = {
    env: ENV,
    ayar: async () => ACIK,
    sameOrigin: () => true,
    oturum: async () => ({ id: 1 }),
    kullanici: async (id) => KISILER[id] ?? null,
    subeler: async () => SUBELER,
    ekranSubesi: async (raw) => raw ?? "ikinci",
    gorusme: async (kimlik) => (kimlik === OTURUM ? GORUSME : null),
    planla: async (...a) => {
      plan.push(a);
      return KART;
    },
    olc: async (...a) => void olcum.push(a),
    sinir: createLimiter(ISLEM_SINIRI),
    now: () => SIMDI,
    ...over,
  };
  return { d, plan, olcum };
}
const KART_ISTEGI = { is: "kart", oturum: OTURUM, arac: "urun_tukendi_yap", girdi: { urun: "Latte" }, soz: "latte bitti", onceki: ["bugün ciro kaç"], temiz: true, sube: "ikinci" };
const istek = (govde: unknown) => new Request("http://localhost/api/asistan-ses/islem", { method: "POST", body: JSON.stringify(govde) });
const cagir = async (d: IslemDeps, govde: unknown = KART_ISTEGI) => {
  const r = await islemIstegi(istek(govde), d);
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

describe("iş ucu: kapı", () => {
  test("kapalıyken 404; başka köken 403; oturumsuz 401; müdür, personel ve pasif 403; hız 429", async () => {
    assert.equal((await cagir(deps({ ayar: async () => ({ ...ACIK, enabled: false }) }).d)).status, 404);
    assert.equal((await cagir(deps({ env: { ...ENV, ELEVENLABS_PANEL_AGENT_ID: "" } }).d)).status, 404);
    assert.equal((await cagir(deps({ sameOrigin: () => false }).d)).status, 403);
    assert.equal((await cagir(deps({ oturum: async () => null }).d)).status, 401);
    for (const id of [2, 4, 99]) assert.equal((await cagir(deps({ oturum: async () => ({ id }) }).d)).status, 403, `kişi ${id}`);
    assert.equal((await cagir(deps({ sinir: createLimiter({ limit: 0, windowMs: 1000 }) }).d)).status, 429);
  });

  test("gövde: bilinmeyen araç, ücret işi, uzun söz ve fazladan alan 400; hiç kart istenmez", async () => {
    const { d, plan } = deps();
    for (const g of [{ ...KART_ISTEGI, arac: "personel_ise_giris" }, { ...KART_ISTEGI, arac: "cok_adimli_plan" }, { ...KART_ISTEGI, arac: "tedarikci_odemesi_ekle" }, { ...KART_ISTEGI, soz: "a".repeat(2001) }, { ...KART_ISTEGI, soz: " " }, { ...KART_ISTEGI, rol: "admin" }, {}]) {
      assert.equal((await cagir(d, g)).status, 400, JSON.stringify(g).slice(0, 80));
    }
    assert.equal(plan.length, 0);
  });

  test("görüşme kişinin, yeni ve aynı şubenin olmalı", async () => {
    const dene = async (over: Partial<SesGorusmesi> | null, govde: Record<string, unknown> = {}) => {
      const { d, plan } = deps({ gorusme: async () => (over ? { ...GORUSME, ...over } : null) });
      const r = await cagir(d, { ...KART_ISTEGI, ...govde });
      assert.equal(plan.length, r.status === 200 ? 1 : 0);
      return r;
    };
    assert.equal((await dene({})).status, 200);
    assert.deepEqual(await dene(null), { status: 409, body: { hata: ISLEM_METINLERI.gorusmeBitti } });
    assert.equal((await dene({ userId: 7 })).status, 409, "başkasının görüşmesi");
    assert.equal((await dene({ createdAt: new Date(SIMDI - 16 * 60_000) })).status, 409, "bitmiş görüşme");
    assert.deepEqual(await dene({}, { sube: "deneme" }), { status: 409, body: { hata: ISLEM_METINLERI.subeDegisti } });
    assert.equal((await dene({ sube: null })).status, 409, "şubesi yazılmamış (eski) görüşme");
  });
});

describe("iş ucu: kart", () => {
  test("yalnız son söz istektir; önceki sözler bağlam olarak ayrı, seçenekli soru zinciri kurulmaz", async () => {
    const { d, plan } = deps();
    const r = await cagir(d);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { tur: "kart", kart: KART });
    const [me, arac, girdi, ctx] = plan[0];
    assert.deepEqual(me, { id: 1, role: "admin" });
    assert.equal(arac, "urun_tukendi_yap");
    assert.deepEqual(girdi, { urun: "Latte" });
    assert.equal(ctx.kanal, "ses");
    assert.equal(ctx.scope, "ikinci");
    assert.equal(ctx.temiz, true);
    assert.equal(ctx.yalnizSube, undefined);
    assert.equal(kisininSozu(ctx.turns).soz, "latte bitti");
    assert.equal(ctx.turns!.length, 3);
  });

  test("deneme modunda kapsam deneme şubesi; ekranda başka şube varken iş yok", async () => {
    const g = { gorusme: async () => ({ ...GORUSME, sube: ALL_BRANCHES }), ayar: async () => DENEME };
    const a = deps(g);
    assert.equal((await cagir(a.d, { ...KART_ISTEGI, sube: ALL_BRANCHES })).status, 200);
    assert.equal(a.plan[0][3].scope, "deneme");
    assert.equal(a.plan[0][3].yalnizSube, "deneme");
    const b = deps({ ...g, gorusme: async () => GORUSME });
    const r = await cagir(b.d);
    assert.equal(r.status, 409);
    assert.match(String(r.body.hata), /Deneme Şubesi/);
    assert.equal(b.plan.length, 0);
  });

  test("eksik alan ajana alan adıyla döner; ret ve seçenekli soru kişiye", async () => {
    const eksik = await cagir(deps().d, { ...KART_ISTEGI, girdi: {} });
    assert.equal(eksik.body.tur, "eksik");
    assert.deepEqual(eksik.body, { tur: "eksik", alanlar: ["urun"], soyle: "Hangi ürün?" });
    // Model için yazılmış hata kişiye gitmez: ajana alan adı, kişiye soru
    const model = await cagir(deps({ planla: async () => Promise.reject(new ToolInputError("Yeni hatırlatıcının baslik ve tarih alanları gerekli. Eksik olanı kullanıcıya sor.")) }).d, { ...KART_ISTEGI, arac: "hatirlaticim_kaydet", girdi: { baslik: "Sütçüyü ara" } });
    assert.deepEqual(model, { status: 200, body: { tur: "eksik", alanlar: ["tarih"], soyle: "Hangi gün hatırlatayım?" } });
    const ret = await cagir(deps({ planla: async () => Promise.reject(new KartReddi("Menüde 'Late' yok.")) }).d);
    assert.deepEqual(ret, { status: 200, body: { tur: "ret", metin: "Menüde 'Late' yok." } });
    const soru = { text: "Hangi latte?", options: [{ label: "Latte", value: "Latte" }] };
    const q = await cagir(deps({ planla: async () => Promise.reject(new QuestionError("Belirsiz", soru as never)) }).d);
    assert.equal(q.body.tur, "soru");
    assert.deepEqual((q.body.soru as { text: string }).text, "Hangi latte?");
    const sessiz = console.error;
    console.error = () => {};
    try {
      const h = await cagir(deps({ planla: async () => Promise.reject(new Error("select * from gizli")) }).d);
      assert.deepEqual(h, { status: 500, body: { hata: ISLEM_METINLERI.hata } });
    } finally {
      console.error = sessiz;
    }
  });

  test("kişi panelin dilinden başka dilde söylediyse: eksik sorusu o dilde, soru ve redde ekrandakinin yanında söylenecek hâli; ikinci kart hazırlanmaz", async () => {
    const cagrilar: { dil: string; iptal: boolean }[] = [];
    const iki = (hata: (dil: string) => Error): IslemDeps =>
      deps({
        planla: async (...[, , , ctx]) => {
          cagrilar.push({ dil: ctx.dil, iptal: ctx.signal?.aborted === true });
          throw hata(ctx.dil);
        },
      }).d;
    const g = { ...KART_ISTEGI, soz: "latte sold out", dil: "en" };
    assert.deepEqual((await cagir(deps().d, { ...g, girdi: {} })).body, { tur: "eksik", alanlar: ["urun"], soyle: "Which product?" });
    const soru = (d: string) => ({ field: "urun", text: d === "en" ? "Which latte?" : "Hangi latte?", options: [{ label: "Latte", value: "Latte" }] }) as never;
    assert.deepEqual((await cagir(iki((d) => new QuestionError("x", soru(d))), g)).body, { tur: "soru", soru: soru("tr"), sozlu: soru("en") });
    assert.deepEqual((await cagir(iki((d) => new KartReddi(d === "en" ? "No such product." : "Ürün yok.")), g)).body, { tur: "ret", metin: "Ürün yok.", sozlu: "No such product." });
    // İkinci deneme yalnız cümle içindir: süresi dolmuş sayılır, kayıt açamaz
    assert.deepEqual(cagrilar, [{ dil: "tr", iptal: false }, { dil: "en", iptal: true }, { dil: "tr", iptal: false }, { dil: "en", iptal: true }]);
    // Sonuç ikinci denemede başka çıktıysa o dildeki cümle verilmez
    assert.deepEqual((await cagir(iki((d) => (d === "en" ? new QuestionError("x", soru("en")) : new KartReddi("Ürün yok."))), g)).body, { tur: "ret", metin: "Ürün yok." });
    // Arada veri değiştiyse: kişi ekrandakinden başka soruyu ya da "zamanında hazırlanamadı"yı duymaz
    for (const baska of [{ ...(soru("en") as object), field: "boy" }, { ...(soru("en") as object), options: [] }]) {
      assert.deepEqual((await cagir(iki((d) => new QuestionError("x", d === "en" ? (baska as never) : soru("tr"))), g)).body, { tur: "soru", soru: soru("tr") });
    }
    assert.deepEqual((await cagir(iki((d) => new KartReddi(d === "en" ? onizlemeMetin("en").red.zaman : "Ürün yok.")), g)).body, { tur: "ret", metin: "Ürün yok." });
    cagrilar.length = 0;
    assert.deepEqual((await cagir(iki(() => new KartReddi("Ürün yok.")), { ...g, dil: "tr" })).body, { tur: "ret", metin: "Ürün yok." });
    assert.equal(cagrilar.length, 1, "aynı dilde ikinci deneme yok");
    assert.equal((await cagir(deps().d, { ...g, dil: "de" })).status, 400);
  });

  test("öbür dildeki söz gecikirse yanıt onu beklemez: kişi sabit cümleyi duyar", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { d } = deps({ planla: (...[, , , ctx]) => (ctx.dil === "en" ? new Promise(() => undefined) : Promise.reject(new KartReddi("Ürün yok."))) });
    const y = cagir(d, { ...KART_ISTEGI, soz: "latte sold out", dil: "en" });
    for (let i = 0; i < 50; i++) await Promise.resolve();
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(SOZLU_BEKLE_MS);
    assert.deepEqual((await y).body, { tur: "ret", metin: "Ürün yok." });
  });

  test("ekrandan seçilen: girdiye panel ekler, ajanın verdiğinin yerine geçer; faturanın düğmesi fatura numarası alanına", async () => {
    const dene = async (arac: string, girdi: object, secim: Record<string, string>) => {
      const { d, plan } = deps();
      const r = await cagir(d, { ...KART_ISTEGI, arac, girdi, secim });
      return { r, girdi: plan[0]?.[2] };
    };
    const alim = "Süt · 28.12.2026 · 1.250,00 ₺";
    assert.deepEqual((await dene("faturasiz_alim_ertele", { tedarikci: "Süt", sure: "hafta" }, { tedarikci: "Süt A.Ş.", alim })).girdi, { tedarikci: "Süt A.Ş.", alim, sure: "hafta" });
    const fatura = "02.01.2027 · KS-104 · 12.345,67 ₺";
    assert.deepEqual((await dene("fatura_vadesi_ertele", { tedarikci: "Kuzey", sure: "hafta" }, { fatura })).girdi, { tedarikci: "Kuzey", faturaNo: fatura, sure: "hafta" });
    // Girdiye yazılamayan seçim (alanı yok, biçimi uymuyor): ajanın verdiğiyle kart açılmaz, soru yinelenir
    for (const [arac, girdi, secim, alanlar] of [
      ["urun_fiyati_degistir", { urun: "Latte", boy: "M", yeniFiyat: 90 }, { boy: "M boy" }, ["boy"]],
      ["faturasiz_alim_vadesi", { tedarikci: "Süt", vade: "2027-01-06" }, { tedarikci: "Süt A.Ş.", gun: "Gelecek hafta Çarşamba (13 Ocak 2027)" }, ["gun"]],
      ["urun_tukendi_yap", { urun: "Latte" }, { baska: "x", constructor: "y" }, ["baska", "constructor"]],
    ] as const) {
      const x = await dene(arac, girdi, secim as Record<string, string>);
      assert.equal(x.girdi, undefined, "kart hazırlanmadı");
      assert.deepEqual(x.r, { status: 200, body: { tur: "eksik", alanlar, soyle: "Seçtiğinizi karta yazamadım. Hangisi olduğunu söyler misiniz?" } });
    }
    for (const secim of [{ "a b": "x" }, { urun: " " }, { urun: "a".repeat(161) }] as Record<string, string>[]) assert.equal((await dene("urun_tukendi_yap", { urun: "Latte" }, secim)).r.status, 400);
  });

  test("ölçüm: yalnız süre ve hata, görüşmenin satırına", async () => {
    const { d, olcum, plan } = deps();
    const r = await cagir(d, { is: "olcum", oturum: OTURUM, ms: 2345, hata: false });
    assert.equal(r.status, 200);
    assert.deepEqual(olcum, [[11, 2345, false]]);
    assert.equal(plan.length, 0);
    assert.equal((await cagir(d, { is: "olcum", oturum: OTURUM, ms: -1, hata: false })).status, 400);
    assert.equal((await cagir(d, { is: "olcum", oturum: OTURUM, ms: 10, hata: false, soz: "gizli" })).status, 400);
  });

  test("köprünün izni aynı kapı; ayrıca aylık sınır", async () => {
    assert.equal(gorusmeIzni(GORUSME, 1, "ikinci", SIMDI), null);
    assert.equal(gorusmeIzni(GORUSME, 1, ALL_BRANCHES, SIMDI), ISLEM_METINLERI.subeDegisti);
    const izin = (over: Partial<IslemDeps> & { tavanDolduMu?: () => Promise<boolean> } = {}, sube = "ikinci", kim = 1) => kopruIzni(kim, OTURUM, sube, { ...deps(over).d, tavanDolduMu: over.tavanDolduMu ?? (async () => false) });
    assert.deepEqual(await izin(), { ok: true });
    assert.deepEqual(await izin({ ayar: async () => DENEME, gorusme: async () => ({ ...GORUSME, sube: ALL_BRANCHES }) }, ALL_BRANCHES), { ok: true, yalnizSube: "deneme" });
    const durum = async (x: ReturnType<typeof izin>) => ((r) => (r.ok ? 200 : r.status))(await x);
    assert.equal(await durum(izin({}, "deneme")), 409);
    assert.equal(await durum(izin({}, "ikinci", 2)), 403);
    assert.equal(await durum(izin({ ayar: async () => ({ ...ACIK, enabled: false }) })), 404);
    assert.equal(await durum(izin({ tavanDolduMu: async () => true })), 429);
  });
});

describe("aylık tutar sınırı", () => {
  test("harcama: bildirilen tutar, yoksa kredi oranı, o da yoksa süre; kaydı gelmeyen görüşme sayılır; köprü eklenir", () => {
    const bos = { usd: 0, kredisizSn: 0, kredi: 0, usdsuzSn: 0, kayitsiz: 0, kopruUsd: 0 };
    assert.equal(sesHarcamasi(bos, null), 0);
    assert.equal(sesHarcamasi({ ...bos, usd: 3, kopruUsd: 2 }, null), 5);
    assert.equal(sesHarcamasi({ ...bos, usdsuzSn: 600, kredi: 1000 }, null), 10 * SES_DAKIKA_USD);
    assert.equal(sesHarcamasi({ ...bos, usdsuzSn: 600, kredi: 1000 }, 0.5), 0.5);
    assert.equal(sesHarcamasi({ ...bos, kayitsiz: 4 }, null), 4 * KAYITSIZ_GORUSME_USD);
    assert.equal(tavanDoldu({ ...bos, usd: 99.99 }, { ...ACIK, aylikTavanUsd: 100 }), false);
    assert.equal(tavanDoldu({ ...bos, usd: 100 }, { ...ACIK, aylikTavanUsd: 100 }), true);
  });

  test("ayar: varsayılan 100; bozuk değer varsayılana", () => {
    assert.equal(asistanSesAyariOf({}).aylikTavanUsd, 100);
    assert.equal(asistanSesAyariOf({ aylikTavanUsd: 40 }).aylikTavanUsd, 40);
    for (const x of [0, -5, AYLIK_TAVAN_EN_COK_USD + 1, "40", NaN]) assert.equal(asistanSesAyariOf({ aylikTavanUsd: x }).aylikTavanUsd, 100, String(x));
  });

  const oturumDeps = (over: Partial<OturumDeps> = {}) => {
    const kayit: Parameters<OturumDeps["kaydet"]>[0][] = [];
    const d: OturumDeps = {
      env: ENV,
      ayar: async () => ACIK,
      sameOrigin: () => true,
      oturum: async () => ({ id: 1 }),
      kullanici: async (id) => KISILER[id] ?? null,
      subeler: async () => SUBELER,
      bugunkuSayi: async () => 0,
      kaydet: async (g) => {
        kayit.push(g);
        return { ok: true, id: 1 };
      },
      signedUrl: async () => "wss://ornek.test/x",
      now: () => SIMDI,
      sinir: createLimiter({ limit: 50, windowMs: 1000 }),
      ekranSubesi: async (raw) => raw ?? "ikinci",
      ...over,
    };
    return { d, kayit };
  };
  const ac = async (d: OturumDeps, govde: unknown) => {
    const r = await oturumIstegi(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(govde) }), d);
    return (await r.json()) as Record<string, unknown>;
  };

  test("sınır dolunca sesli görüşme açılmaz, yazılı açılır; okunamazsa da yazılı", async () => {
    const acik = oturumDeps({ tavanDolduMu: async () => false });
    assert.equal((await ac(acik.d, { kanal: "sesli" })).kanal, "sesli");
    const dolu = oturumDeps({ tavanDolduMu: async () => true });
    const y = await ac(dolu.d, { kanal: "sesli" });
    assert.equal(y.kanal, "yazili");
    assert.equal(y.tavan, true);
    assert.equal(dolu.kayit[0].kanal, "yazili");
    assert.equal((await ac(dolu.d, { kanal: "yazili" })).tavan, undefined, "yazılı istekte sınır söylenmez");
    const sessiz = console.error;
    console.error = () => {};
    try {
      assert.equal((await ac(oturumDeps({ tavanDolduMu: async () => Promise.reject(new Error("db")) }).d, { kanal: "sesli" })).kanal, "yazili");
    } finally {
      console.error = sessiz;
    }
  });

  test("görüşme başladığı ekranın şubesine bağlanır", async () => {
    const { d, kayit } = oturumDeps();
    const y = await ac(d, { kanal: "sesli", sube: "ikinci" });
    assert.equal(kayit[0].sube, "ikinci");
    assert.deepEqual(y.sube, { id: "ikinci", ad: "İkinci Şube" });
    const hepsi = await ac(d, { kanal: "yazili", sube: ALL_BRANCHES });
    assert.equal(kayit[1].sube, ALL_BRANCHES);
    assert.deepEqual(hepsi.sube, { id: ALL_BRANCHES, ad: null });
  });
});

describe("yazılı asistana köprü", () => {
  const kur = (over: Partial<AssistantDeps> = {}) => {
    const log: string[] = [];
    const araclar: string[] = [];
    let turns: unknown;
    const d: AssistantDeps = {
      enabled: () => true,
      sameOrigin: () => true,
      user: async () => ({ id: 1, role: "admin" }),
      status: async (id, o) => {
        log.push(`status:${id}:${o?.ses === true}`);
        return { state: "on", usedToday: 0, cap: 40 };
      },
      start: async (id, o) => {
        log.push(`start:${id}:${o.ses === true}`);
        return 5;
      },
      finish: async () => {},
      sesIzni: async (_me, oturum) => (oturum === OTURUM ? { ok: true, yalnizSube: "deneme" } : { ok: false, status: 409, error: "bitti" }),
      setup: async (_p, _m, ses) => {
        log.push(`setup:${ses?.yalnizSube ?? "-"}`);
        return {
          client: {
            beta: {
              messages: {
                stream: (p: { tools?: { name?: string }[] }) => {
                  araclar.push(...(p.tools ?? []).map((t) => t.name ?? ""));
                  throw new Error("dur");
                },
              },
            },
          } as unknown as AssistantSetup["client"],
          tools: [],
          toolCtx: { base: "", now: new Date(SIMDI) },
          context: "",
          scoped: async (fn) => {
            turns = true;
            return fn();
          },
        };
      },
      ...over,
    };
    return { d, log, turns: () => turns };
  };
  const post = (d: AssistantDeps, govde: unknown) => handleAssistantPost(new Request("http://localhost/api/asistan", { method: "POST", body: JSON.stringify(govde) }), d);

  test("ses isteği görüşmeye bağlı, ayrı sayaçta; fiş, derin analiz ve oturumsuz istek reddedilir", async () => {
    const sessiz = console.error;
    console.error = () => {};
    try {
      const { d, log } = kur();
      const r = await post(d, { message: "kirayı güncelle", kanal: "ses", oturum: OTURUM });
      assert.equal(r.status, 200);
      await r.text();
      assert.deepEqual(log, ["status:1:true", "setup:deneme", "start:1:true"]);
      assert.equal((await post(kur().d, { message: "x", kanal: "ses", oturum: "baska-oturum-kimligi-00" })).status, 409);
      assert.equal((await post(kur().d, { message: "x", kanal: "ses" })).status, 400, "oturumsuz");
      assert.equal((await post(kur().d, { message: "x", kanal: "ses", oturum: OTURUM, deep: true })).status, 400);
      assert.equal((await post(kur().d, { message: "x", kanal: "ses", oturum: OTURUM, photo: { id: 3 } })).status, 400);
      assert.equal((await post(kur({ sesIzni: undefined }).d, { message: "x", kanal: "ses", oturum: OTURUM })).status, 404, "köprü yoksa");
      const yazili = kur();
      await (await post(yazili.d, { message: "merhaba" })).text();
      assert.deepEqual(yazili.log, ["status:1:false", "setup:-", "start:1:false"], "yazılı asistan eskisi gibi");
    } finally {
      console.error = sessiz;
    }
  });
});
