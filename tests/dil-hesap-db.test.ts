// Kişinin dilini seçmesi (docs/DIL.md), gerçek Postgres'te: Hesabım, Kullanıcılar ve girişteki soru.
// - Kendi dili: parola istemez, oturumları kapatmaz, işlem geçmişine yazılmaz; ayna çerezi yalnız İngilizcede durur.
// - Kullanıcılar: dil gönderilmediyse satır aynı kalır; yönetici başkasının dilini verir ve geri alır.
// - Giriş: soru yalnız dil düğmesini bu girişte kullanan, dil seçmemiş kişiye bir kez sorulur; iletiler formun dilinde.
//
// DIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { DIL_ONERI_CEREZI, OTURUM_DILI_CEREZI } from "../src/lib/dil/cerez";
import * as s from "../src/server/db/schema";

import { dilOrtami, type DilOrtami } from "./helpers/dil-db";

const SERVER_URL = process.env.DIL_TEST_DATABASE_URL;
const PAROLA = "Dil-Denemesi-4821";
const KISILER = {
  asil: { name: "Asıl", email: "asil@ornek.com", role: "admin", branchId: null },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null },
  mudur: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "tuzla" },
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

  test("giriş iletisi formun dilinde; formda dil yoksa bugünkü Türkçe söz", async () => {
    o.yeniTarayici();
    const yanlis = { email: "yok@ornek.com", password: "yanlis" };
    assert.deepEqual(await girisYap(yanlis), { error: "E-posta ya da parola hatalı", email: yanlis.email });
    const en = (await girisYap({ ...yanlis, dil: "en" })) as { error: string };
    assert.ok(en.error && !/[çğıöşüÇĞİÖŞÜ]|parola/.test(en.error), en.error);
  });
});
