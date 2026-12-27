// Yönetim konsolu › Yöneticiler gerçek Postgres'te (docs/DIL.md): yöneticinin şubelerini değiştirme, yönetici ekleme, yöneticilik
// verme ve alma, parola kurtarma kodları. Yazılan satırlar ve işlem geçmişi eylemi yapanın diline bağlı değil (Türkçe kalır);
// ret okuyanın dilinde döner.
//
// DIL_KONSOL_YONETICI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-konsol-yonetici-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { asc, eq, ne, sql } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { kapsamParmakIzi, type KapsamSecimi } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.DIL_KONSOL_YONETICI_TEST_DATABASE_URL;
const PAROLA = randomBytes(12).toString("hex");
const PW = { password: PAROLA };
const TUM: KapsamSecimi = { tur: "tum" };
const sec = (...subeler: string[]): KapsamSecimi => ({ tur: "secili", subeler });

type Yanit = { ok: true; data?: unknown } | { ok: false; error: string };

describe("Konsol › Yöneticiler: yazılan Türkçe, ret okuyanın dilinde", { skip: !URL_ && "DIL_KONSOL_YONETICI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let asil = 0;
  let hash = "";
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;

  before(async () => {
    o = await kur(URL_!, `lm_dil_konsol_yonetici_${process.pid}`, "yok");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    hash = await (await import("../src/server/auth/password")).hashPassword(PAROLA);
    [{ id: asil }] = await o.db.insert(s.users).values({ name: "Asil", email: "asil@ornek.com", role: "admin", passwordHash: hash }).returning({ id: s.users.id });
  });
  after(async () => {
    await o?.kapat();
  });

  /** Aynı iş baştan sona, asıl yöneticinin dili `dil` (Türkçe: seçmemiş): yanıtlar, işlem geçmişi ve hesapların satırları */
  async function senaryo(dil: Dil) {
    const { yoneticiKapsaminiKaydet, subeyiYoneticiyeEkle, yoneticiyiSubeyleSinirla } = await import("../src/server/actions/yonetici-kapsami");
    const { createUser, saveUser } = await import("../src/server/actions/settings");
    const { konsolParolaKodlariniOlustur } = await import("../src/server/actions/yonetim-hesap");
    const dal = await import("../src/server/auth/dal");
    await o.db.execute(sql`TRUNCATE activity_log, user_tokens, user_branch_scopes RESTART IDENTITY CASCADE`);
    await o.db.delete(s.users).where(ne(s.users.id, asil));
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null, passwordRecoveryCodes: null }).where(eq(s.users.id, asil));
    const ekle = async (name: string, role: "admin" | "manager", ek: Partial<typeof s.users.$inferInsert> = {}) =>
      (await o.db.insert(s.users).values({ name, email: `${name.toLowerCase()}@ornek.com`, role, passwordHash: hash, ...ek }).returning({ id: s.users.id }))[0].id;
    const alex = await ekle("Alex", "admin");
    const robin = await ekle("Robin", "admin", { branchScoped: true });
    await o.db.insert(s.userBranchScopes).values({ userId: robin, branchId: "tuzla" });
    const sam = await ekle("Sam", "manager", { branchId: "marina" });

    const yanitlar: Record<string, Yanit> = {};
    const yap = async (ad: string, fn: () => Promise<unknown>) => {
      // Asıl yönetici konsolda: her eylem yeni istek
      await girisYap(o, asil, ALL_BRANCHES);
      await dal.startYonetimSession((await o.db.select().from(s.users).where(eq(s.users.id, asil)))[0]);
      yanitlar[ad] = (await tutucuyla(fn as () => Promise<Yanit>)) as Yanit;
    };
    const seen = async (id: number) => {
      const [u] = await o.db.select().from(s.users).where(eq(s.users.id, id));
      return { name: u.name, email: u.email, role: u.role, active: u.active, branchId: u.branchId };
    };
    await yap("daralt", () => yoneticiKapsaminiKaydet(alex, sec("tuzla", "marina"), kapsamParmakIzi(TUM), PW));
    await yap("genişlet", () => yoneticiKapsaminiKaydet(robin, TUM, kapsamParmakIzi(sec("tuzla")), PW));
    await yap("eskimiş pencere", () => yoneticiKapsaminiKaydet(robin, sec("tuzla"), "eski", PW));
    await yap("olmayan hesap", () => yoneticiKapsaminiKaydet(999_999, TUM, "x", PW));
    await yap("yönetici değil", () => yoneticiKapsaminiKaydet(sam, TUM, "x", PW));
    await yap("asıl yönetici", () => yoneticiKapsaminiKaydet(asil, sec("tuzla"), "x", PW));
    await yap("zaten görüyor", () => subeyiYoneticiyeEkle("tuzla", robin, kapsamParmakIzi(TUM), PW));
    await yap("zaten sınırlı", () => yoneticiyiSubeyleSinirla("tuzla", alex, kapsamParmakIzi(sec("tuzla", "marina")), PW));
    await yap("parolasız", () => yoneticiKapsaminiKaydet(robin, sec("tuzla"), kapsamParmakIzi(TUM)));
    await yap("ekle, şubesiz seçim", () => createUser({ mode: "invite", name: "Toni", email: "toni@ornek.com", role: "admin", active: true, branchId: null, kapsam: sec() } as never, PW));
    await yap("ekle", () => createUser({ mode: "invite", name: "Toni", email: "toni@ornek.com", role: "admin", active: true, branchId: null, kapsam: sec("marina") } as never, PW));
    const samGorulen = await seen(sam);
    await yap("yöneticilik ver", () => saveUser({ id: sam, name: "Sam", email: "sam@ornek.com", role: "admin", active: true, branchId: null, kapsam: sec("tuzla"), seen: samGorulen } as never, PW));
    await yap("kodlar, yanlış parola", () => konsolParolaKodlariniOlustur("yanlis-parola"));
    await yap("kodlar", () => konsolParolaKodlariniOlustur(PAROLA));

    const gecmis = await o.db.select({ eylem: s.activityLog.action, ayrinti: s.activityLog.detail }).from(s.activityLog).orderBy(asc(s.activityLog.id));
    const hesaplar = await o.db.select({ name: s.users.name, role: s.users.role, branchId: s.users.branchId, sinirli: s.users.branchScoped }).from(s.users).orderBy(asc(s.users.name));
    const satirlar = (await o.db.select({ ad: s.users.name, sube: s.userBranchScopes.branchId }).from(s.userBranchScopes).innerJoin(s.users, eq(s.users.id, s.userBranchScopes.userId))).map((r) => `${r.ad}: ${r.sube}`).sort();
    return { yanitlar, yazilan: { gecmis, hesaplar, satirlar } };
  }

  test("işlem geçmişi ve satırlar iki dilde aynı ve Türkçe; ret İngilizce kullanana İngilizce", async () => {
    const tr = await senaryo("tr");
    const en = await senaryo("en");
    assert.deepEqual(en.yazilan, tr.yazilan);
    const gecen = Object.entries(tr.yanitlar).filter(([, r]) => r.ok);
    assert.deepEqual(gecen.map(([ad]) => ad), ["daralt", "genişlet", "ekle", "yöneticilik ver", "kodlar"]);
    const ayrintilar = tr.yazilan.gecmis.map((g) => `${g.eylem} | ${g.ayrinti}`).join("\n");
    assert.match(ayrintilar, /Yöneticinin şubeleri değişti \| Alex \(alex@ornek\.com\): Bütün şubeler → \S+ ve \S+/);
    assert.match(ayrintilar, /Kullanıcı davet edildi \| Toni .*gördüğü şubeler: /);
    assert.match(ayrintilar, /Kullanıcı güncellendi \| Sam .*gördüğü şubeler: /);
    assert.match(ayrintilar, /Parola kurtarma kodları oluşturuldu \| asil@ornek\.com · 8 kod/);

    for (const [ad, r] of Object.entries(en.yanitlar)) {
      const t = tr.yanitlar[ad];
      assert.equal(r.ok, t.ok, ad);
      if (r.ok || t.ok) continue;
      assert.notEqual(r.error, t.error, ad);
      assert.deepEqual(turkceKalanlar(r.error, TURKCE_ASCII), [], `${ad}: ${r.error}`);
    }
    const ret = (ad: string) => (en.yanitlar[ad] as { error: string }).error;
    assert.equal(ret("olmayan hesap"), "User not found");
    assert.equal((tr.yanitlar["olmayan hesap"] as { error: string }).error, "Kullanıcı bulunamadı");
    assert.equal(ret("kodlar, yanlış parola"), "Wrong password");
  });
});
