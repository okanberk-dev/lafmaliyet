// Kullanıcılar gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md): Türkçesi ekran çevrilmeden önceki çıktıyla aynı
// (tests/fixtures/para-altin/dil-kullanici-sube), İngilizcede Türkçe kalmaz; tam ve şubelerle sınırlı yönetici, Tümü ve mağaza.
//
// DIL_KULLANICI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-kullanici-sube-db.test.ts

import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { createElement } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import * as s from "../src/server/db/schema";

import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { balonlariAc, ciz, istemciKancalari } from "./helpers/sunucu-cizimi";

const URL_ = process.env.DIL_KULLANICI_TEST_DATABASE_URL;

describe("Kullanıcılar okuyanın dilinde", { skip: !URL_ && "DIL_KULLANICI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  const kisi: Record<"tam" | "sinirli" | "ikiSubeli" | "asil", number> = { tam: 0, sinirli: 0, ikiSubeli: 0, asil: 0 };

  before(async () => {
    istemciKancalari("/panel/kullanicilar");
    balonlariAc();
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    o = await kur(URL_!, `lm_dil_kullanici_${process.pid}`, "verili");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    const ekle = async (deger: Partial<typeof s.users.$inferInsert> & { name: string }) =>
      (await o.db.insert(s.users).values({ email: `${deger.name.toLowerCase().replace(/\W+/g, "-")}@ornek.com`, role: "staff", passwordHash: "x", ...deger } as typeof s.users.$inferInsert).returning({ id: s.users.id }))[0].id;
    kisi.asil = await ekle({ name: "Asil", role: "admin" });
    kisi.tam = await ekle({ name: "Alex Full", role: "admin" });
    kisi.sinirli = await ekle({ name: "Sam Limited", role: "admin", branchScoped: true });
    kisi.ikiSubeli = await ekle({ name: "Toni Limited", role: "admin", branchScoped: true });
    await o.db.insert(s.userBranchScopes).values([
      { userId: kisi.sinirli, branchId: KENYA.id },
      { userId: kisi.ikiSubeli, branchId: "tuzla" },
      { userId: kisi.ikiSubeli, branchId: "marina" },
    ]);
    await ekle({ name: "Mary Manager", role: "manager", branchId: KENYA.id, lastLoginAt: new Date("2026-11-24T06:15:00Z"), totpEnabled: true });
    const davetli = await ekle({ name: "Ian Invited", branchId: KENYA.id, passwordHash: (await import("../src/server/auth/tokens")).INVITE_PASSWORD_HASH });
    await o.db.insert(s.userTokens).values({ userId: davetli, kind: "invite", tokenHash: "uydurma", expiresAt: new Date("2026-11-27T10:00:00Z") } as typeof s.userTokens.$inferInsert);
    await ekle({ name: "Lee Locked", branchId: KENYA.id, lockedUntil: new Date("2026-11-25T08:00:00Z") });
  });
  after(async () => {
    await o?.kapat();
  });

  /** Kişi `kim`, dili `dil` (Türkçe: dil seçmemiş), seçicide `sube` */
  async function sayfa(kim: number, dil: Dil, sube: string, yol = "/panel/kullanicilar"): Promise<string> {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kim));
    await girisYap(o, kim, sube);
    istemciKancalari(yol);
    const mod = (await import(`../src/app${yol}/page`)) as { default: unknown };
    return tutucuyla(() => ciz(createElement(mod.default as never, { searchParams: Promise.resolve({}) } as never)));
  }
  const DURUMLAR = [
    ["tam yönetici, Tümü", "tam", ALL_BRANCHES],
    ["tam yönetici, Tuzla", "tam", "tuzla"],
    ["tam yönetici, mağaza", "tam", KENYA.id],
    ["asıl yönetici, Tümü", "asil", ALL_BRANCHES],
    ["sınırlı yönetici, mağaza", "sinirli", KENYA.id],
    ["sınırlı yönetici, iki şubesinden Tuzla", "ikiSubeli", "tuzla"],
  ] as const;

  test("Kullanıcılar'ın Türkçesi ekran çevrilmeden önceki gibi", async () => {
    const izler: Record<string, unknown> = {};
    for (const [ad, kim, sube] of DURUMLAR) izler[ad] = turkceIz(await sayfa(kisi[kim], "tr", sube));
    altin("dil-kullanici-sube/kullanicilar-sayfasi", izler);
  });
});
