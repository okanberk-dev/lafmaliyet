// Kişinin dilini seçmesi (docs/DIL.md), gerçek Postgres'te: Hesabım, Kullanıcılar ve girişteki soru.
// - Kendi dili: parola istemez, oturumları kapatmaz, işlem geçmişine yazılmaz; ayna çerezi yalnız İngilizcede durur.
// - Kullanıcılar: dil gönderilmediyse satır aynı kalır; yönetici başkasının dilini verir ve geri alır.
// - Davet ve parola bağlantısı: kişinin dili İngilizceyse adreste `dil=en`, değilse bugünkü adres; pencerede, e-postada ve
//   kurulum e-postasında aynı.
// - İngilizce mağazanın müdürü seçmeden İngilizce görür; Türkçeyi seçer, seçimini kaldırınca mağazasının diline döner.
// - Giriş: soru yalnız dil düğmesini bu girişte kullanan, dil seçmemiş kişiye bir kez sorulur; iletiler formun dilinde.
//
// DIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, getTableName, type Table } from "drizzle-orm";

import { DIL_ONERI_CEREZI, OTURUM_DILI_CEREZI } from "../src/lib/dil/cerez";
import * as s from "../src/server/db/schema";

import { dilOrtami, type DilOrtami } from "./helpers/dil-db";

const SERVER_URL = process.env.DIL_TEST_DATABASE_URL;
const PAROLA = "Dil-Denemesi-4821";
const KISILER = {
  asil: { name: "Asıl", email: "asil@ornek.com", role: "admin", branchId: null },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null },
  mudur: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "tuzla" },
  magaza: { name: "Nadia", email: "nadia@ornek.com", role: "manager", branchId: "nairobi" },
  personel: { name: "Pınar", email: "pinar@ornek.com", role: "staff", branchId: "tuzla" },
  magazaPersoneli: { name: "Joy", email: "joy@ornek.com", role: "staff", branchId: "nairobi" },
} as const;
type Kisi = keyof typeof KISILER;

const form = (alanlar: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(alanlar)) f.set(k, v);
  return f;
};

describe("Kişinin dilini seçmesi", { skip: !SERVER_URL && "DIL_TEST_DATABASE_URL yok" }, () => {
  let o: DilOrtami;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let dil: typeof import("../src/server/actions/dil");
  let settings: typeof import("../src/server/actions/settings");
  let auth: typeof import("../src/server/actions/auth");
  let hash = "";
  const ids = {} as Record<Kisi, number>;

  const istek = <T>(fn: () => Promise<T>): Promise<T> => {
    o.yeniIstek();
    return tutucu.kisiDeposu.run({}, fn);
  };
  const satir = async (id: number) => (await o.db.select().from(s.users).where(eq(s.users.id, id)))[0];
  const gir = async (k: Kisi) => {
    o.yeniTarayici();
    await dal.startSession(await satir(ids[k]));
  };
  /** Giriş formu; başarılı giriş yönlendirmeyle biter */
  const girisYap = async (alanlar: Record<string, string>) => {
    try {
      return await istek(() => auth.loginAction({}, form(alanlar)));
    } catch (e) {
      if ((e as Error).message === "NEXT_REDIRECT") return { hedef: (e as { to?: string }).to };
      throw e;
    }
  };

  before(async () => {
    o = await dilOrtami(SERVER_URL!, `lm_dil_hesap_${process.pid}`, KISILER.asil.email);
    hash = await (await import("../src/server/auth/password")).hashPassword(PAROLA);
    for (const k of Object.keys(KISILER) as Kisi[]) {
      const [r] = await o.db.insert(s.users).values({ ...KISILER[k], passwordHash: hash, lastLoginAt: new Date() }).returning({ id: s.users.id });
      ids[k] = r.id;
    }
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    dil = await import("../src/server/actions/dil");
    settings = await import("../src/server/actions/settings");
    auth = await import("../src/server/actions/auth");
  });
  after(async () => o?.kapat());
  beforeEach(async () => {
    await o.db.update(s.users).set({ locale: null });
  });

  test("kendi dili: yalnız dil değişir; oturum açık kalır, işlem geçmişine yazılmaz, ayna çerezi Türkçede silinir", async () => {
    await gir("mudur");
    const once = await satir(ids.mudur);
    const gecmis = (await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).length;
    assert.deepEqual(await istek(() => dil.kisiDiliniKaydet("en")), { ok: true, data: { dil: "en" } });
    assert.deepEqual(await satir(ids.mudur), { ...once, locale: "en" });
    assert.equal(o.jar().get(OTURUM_DILI_CEREZI)?.value, "en");
    assert.equal((await istek(() => dal.getCurrentUser()))?.locale, "en", "aynı oturum");
    assert.deepEqual(await istek(() => dil.kisiDiliniKaydet(null)), { ok: true, data: { dil: "tr" } });
    assert.equal(o.jar().get(OTURUM_DILI_CEREZI), undefined);
    assert.equal((await satir(ids.mudur)).locale, null);
    assert.equal((await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).length, gecmis);
    const kotu = await istek(() => dil.kisiDiliniKaydet("de" as never));
    assert.equal(kotu.ok, false);
  });

  test("Kullanıcılar: dil gönderilmediyse aynı kalır; yönetici dili verir ve geri alır; ileti yöneticinin dilinde", async () => {
    await gir("genel");
    const kayit = async (ek: Record<string, unknown>) => {
      const u = await satir(ids.mudur);
      const seen = { name: u.name, email: u.email, role: u.role, active: u.active, branchId: u.branchId };
      return istek(() => settings.saveUser({ id: u.id, name: u.name, email: u.email, role: "manager", active: true, branchId: u.branchId, seen, ...ek } as Parameters<typeof settings.saveUser>[0], { password: PAROLA }));
    };
    assert.ok((await kayit({ locale: "en" })).ok, "dil verildi");
    assert.equal((await satir(ids.mudur)).locale, "en");
    assert.ok((await kayit({ name: "Mert Bey" })).ok, "ad değişti");
    assert.equal((await satir(ids.mudur)).locale, "en", "dil gönderilmedi: aynı");
    assert.ok((await kayit({ locale: null })).ok, "seçim kaldırıldı");
    assert.equal((await satir(ids.mudur)).locale, null);
    const yeni = await istek(() => settings.createUser({ mode: "password", name: "Nur", email: "nur@ornek.com", role: "staff", active: true, branchId: "tuzla", password: PAROLA, locale: "en" } as Parameters<typeof settings.createUser>[0], { password: PAROLA }));
    assert.ok(yeni.ok, JSON.stringify(yeni));
    const [nur] = await o.db.select().from(s.users).where(eq(s.users.email, "nur@ornek.com"));
    assert.equal(nur.locale, "en");
    await o.db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, ids.genel));
    const bos = await kayit({ name: "" });
    assert.deepEqual(bos, { ok: false, error: "Name is required" });
  });

  test("davet ve parola bağlantısı: dili İngilizce olan kişide dil=en taşır, Türkçede ve seçimsizde bugünkü adres", async () => {
    const { iletiDiliOf } = await import("../src/server/dil");
    const invites = await import("../src/server/actions/invites");
    const { sendInstallMail } = await import("../src/server/asilpos/kurulum");
    const onay = { password: PAROLA };
    const EN = /\/davet\?t=[\w-]+&dil=en$/;
    const BUGUNKU = /\/davet\?t=[\w-]+$/;
    const gercek = globalThis.fetch;
    const giden: { text: string; html: string }[] = [];
    process.env.RESEND_API_KEY = "re_deneme";
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
      giden.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "mail" }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    /** Giden son e-postadaki bağlantı: düz metinde ve düğmenin adresinde aynı */
    const postadaki = () => {
      const m = giden.at(-1)!;
      const link = /https?:\/\/\S+\/davet\?t=\S+/.exec(m.text)?.[0] ?? "";
      assert.ok(m.html.includes(`href="${link.replaceAll("&", "&amp;")}"`), `düğmenin adresi: ${link}`);
      return link;
    };
    try {
      await gir("asil");
      for (const [i, [locale, beklenen]] of ([["en", EN], ["tr", BUGUNKU], [null, BUGUNKU]] as const).entries()) {
        const ad = `${locale ?? "seçimsiz"}`;
        const yeni = await istek(() => settings.createUser({ mode: "invite", name: "Davetli", email: `davetli${i}@ornek.com`, role: "staff", active: true, branchId: "tuzla", ...(locale ? { locale } : {}) }, onay));
        assert.ok(yeni.ok, JSON.stringify(yeni));
        assert.match(yeni.data.link ?? "", beklenen, `${ad}: yeni kullanıcı`);
        const { userId } = yeni.data;
        assert.ok((await istek(() => invites.emailAccess({ userId, kind: "invite", secret: yeni.data.token!, reason: "new" }))).ok, `${ad}: e-posta`);
        assert.match(postadaki(), beklenen, `${ad}: davet e-postası`);
        const yenilenen = await istek(() => invites.createAccessLink(userId, onay));
        assert.ok(yenilenen.ok, JSON.stringify(yenilenen));
        assert.match(yenilenen.data.link ?? "", beklenen, `${ad}: yenilenen bağlantı`);
        const kur = { to: "sube@ornek.com", branchName: "Deneme", sube: { id: "tuzla", country: "TR", businessType: "kafe" as const }, link: "https://ornek.com/k", expiresAt: new Date() };
        assert.ok((await sendInstallMail({ ...kur, davet: { raw: yenilenen.data.token!, dil: await iletiDiliOf(userId) } })).ok, `${ad}: kurulum`);
        assert.match(postadaki(), beklenen, `${ad}: kurulum e-postası`);

        await o.db.update(s.users).set({ locale }).where(eq(s.users.id, ids.mudur));
        const sifirlama = await istek(() => invites.requestPasswordReset({}, form({ email: KISILER.mudur.email })));
        assert.equal(sifirlama.tone, "ok");
        const once = giden.length;
        await o.yanittanSonra();
        assert.equal(giden.length, once + 1, `${ad}: sıfırlama e-postası gitti`);
        assert.match(postadaki(), beklenen, `${ad}: "Parolamı unuttum"`);
      }
    } finally {
      globalThis.fetch = gercek;
      delete process.env.RESEND_API_KEY;
    }
  });

  test("girişteki soru: yalnız düğmeyi bu girişte kullanan ve dil seçmemiş kişiye; sonraki giriş siler", async () => {
    const alanlar = { email: KISILER.mudur.email, password: PAROLA };
    o.yeniTarayici();
    await girisYap({ ...alanlar, dil: "en" });
    assert.equal(o.jar().get(DIL_ONERI_CEREZI), undefined, "düğme bu girişte kullanılmadı");
    await girisYap({ ...alanlar, dil: "tr", dilSecildi: "1" });
    assert.equal(o.jar().get(DIL_ONERI_CEREZI), undefined, "zaten Türkçe görüyor");
    await girisYap({ ...alanlar, dil: "en", dilSecildi: "1" });
    assert.equal(o.jar().get(DIL_ONERI_CEREZI)?.value, "en");
    assert.ok((await istek(() => dil.dilOnerisiniYanitla(true))).ok, "evet");
    assert.equal((await satir(ids.mudur)).locale, "en");
    assert.equal(o.jar().get(DIL_ONERI_CEREZI), undefined, "bir kez sorulur");
    await girisYap({ ...alanlar, dil: "tr", dilSecildi: "1" });
    assert.equal(o.jar().get(DIL_ONERI_CEREZI), undefined, "dilini seçmiş kişiye sorulmaz");
    // Hayır: hesap değişmez
    await o.db.update(s.users).set({ locale: null });
    await girisYap({ ...alanlar, dil: "en", dilSecildi: "1" });
    assert.ok((await istek(() => dil.dilOnerisiniYanitla(false))).ok, "hayır");
    assert.equal((await satir(ids.mudur)).locale, null);
    // Soru yanıtsızken aynı tarayıcıdan başkası girerse soru ona geçmez
    await girisYap({ ...alanlar, dil: "en", dilSecildi: "1" });
    await girisYap({ email: KISILER.genel.email, password: PAROLA, dil: "tr" });
    assert.equal(o.jar().get(DIL_ONERI_CEREZI), undefined);
  });

  test("İngilizce mağazanın müdürü: seçmeden İngilizce; Türkçeyi seçer, girişteki soruda da, ve mağazasının diline döner", async () => {
    const { istekDiliCoz } = await import("../src/lib/dil");
    const alanlar = { email: KISILER.magaza.email, password: PAROLA };
    const gordugu = async () => istekDiliCoz((await istek(() => dal.getCurrentUser()))!);
    const ayna = () => o.jar().get(OTURUM_DILI_CEREZI)?.value;
    const soru = () => o.jar().get(DIL_ONERI_CEREZI)?.value;
    o.yeniTarayici();
    await girisYap({ ...alanlar, dil: "tr" });
    assert.deepEqual([await gordugu(), ayna(), soru()], ["en", "en", undefined]);
    await girisYap({ ...alanlar, dil: "en", dilSecildi: "1" });
    assert.equal(soru(), undefined, "zaten İngilizce görüyor");
    // Hesabım'da Türkçe
    assert.deepEqual(await istek(() => dil.kisiDiliniKaydet("tr")), { ok: true, data: { dil: "tr" } });
    assert.deepEqual([await gordugu(), ayna(), (await satir(ids.magaza)).locale], ["tr", undefined, "tr"]);
    await girisYap({ ...alanlar, dil: "en", dilSecildi: "1" });
    assert.deepEqual([await gordugu(), ayna(), soru()], ["tr", undefined, undefined], "seçimi sonraki girişte de geçerli");
    // Seçimini kaldırınca mağazasının dili
    assert.deepEqual(await istek(() => dil.kisiDiliniKaydet(null)), { ok: true, data: { dil: "en" } });
    assert.deepEqual([await gordugu(), ayna()], ["en", "en"]);
    // Girişte TR'yi seçen: panel İngilizce açılır, Türkçe isteyip istemediği sorulur
    await girisYap({ ...alanlar, dil: "tr", dilSecildi: "1" });
    assert.deepEqual([await gordugu(), soru()], ["en", "tr"]);
    assert.ok((await istek(() => dil.dilOnerisiniYanitla(true))).ok);
    assert.deepEqual([await gordugu(), ayna(), soru()], ["tr", undefined, undefined]);
  });

  test("dil için ek şube sorgusu yok: giriş şubeyi bir kez okur, ad ve parola değişikliği hiç okumaz", async () => {
    const gercek = o.db.select;
    let okunan = 0;
    o.db.select = ((...a: unknown[]) => {
      const q = (gercek as unknown as (...x: unknown[]) => { from(t: Table): unknown }).apply(o.db, a);
      const from = q.from.bind(q);
      q.from = (t) => {
        // Şube kütüğünün listesi (adıyla okunur, işlem geçmişi ve yetki için) sayılmaz: yalnız kişinin kendi şubesi
        if (getTableName(t) === "branches" && !("name" in ((a[0] as object | undefined) ?? {}))) okunan++;
        return from(t);
      };
      return q;
    }) as unknown as typeof gercek;
    const say = async (is: () => Promise<unknown>) => {
      okunan = 0;
      await is();
      return okunan;
    };
    try {
      for (const k of ["personel", "magazaPersoneli"] as const) {
        const alanlar = { email: KISILER[k].email, password: PAROLA };
        o.yeniTarayici();
        await girisYap({ ...alanlar, dil: "tr" });
        // İkinci giriş: bilinen cihaz (yeni cihazın uyarısı şubeyi ayrıca okur)
        assert.equal(await say(() => girisYap({ ...alanlar, dil: "tr" })), 1, `${k}: giriş`);
        assert.equal(await say(() => girisYap({ ...alanlar, dil: "en", dilSecildi: "1" })), 1, `${k}: dil düğmesiyle giriş`);
        assert.equal(o.jar().get(OTURUM_DILI_CEREZI)?.value, k === "personel" ? undefined : "en", `${k}: ayna`);
        const u = { name: KISILER[k].name, email: KISILER[k].email };
        assert.equal(await say(async () => assert.ok((await istek(() => auth.updateProfile({ ...u, password: PAROLA }))).ok)), 0, `${k}: ad`);
        assert.equal(await say(async () => assert.ok((await istek(() => auth.signOutOtherSessions(PAROLA))).ok)), 0, `${k}: öbür oturumlar`);
        assert.equal(o.jar().get(OTURUM_DILI_CEREZI)?.value, k === "personel" ? undefined : "en", `${k}: ayna aynı`);
      }
    } finally {
      o.db.select = gercek;
    }
  });

  test("giriş iletisi formun dilinde; formda dil yoksa bugünkü Türkçe söz", async () => {
    o.yeniTarayici();
    const yanlis = { email: "yok@ornek.com", password: "yanlis" };
    assert.deepEqual(await girisYap(yanlis), { error: "E-posta ya da parola hatalı", email: yanlis.email });
    const en = (await girisYap({ ...yanlis, dil: "en" })) as { error: string };
    assert.ok(en.error && !/[çğıöşüÇĞİÖŞÜ]|parola/.test(en.error), en.error);
  });
});
