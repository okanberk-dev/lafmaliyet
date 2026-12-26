// Kullanıcılar gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md): Türkçesi ekran çevrilmeden önceki çıktıyla aynı
// (tests/fixtures/para-altin/dil-kullanici-sube), İngilizcede Türkçe kalmaz; tam ve şubelerle sınırlı yönetici, Tümü ve mağaza.
//
// DIL_KULLANICI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-kullanici-sube-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { createElement } from "react";

import { adminTwoFactorRequired } from "../src/lib/admin-security";
import { IsYeriSaglayici } from "../src/components/panel/is-yeri";
import type { IsYeri } from "../src/lib/branch-features";
import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as s from "../src/server/db/schema";

import { magazaKusurlari, okunanSozler } from "./helpers/kafe-sozu";
import { sade, turkceIz } from "./helpers/kullanici-cizimleri";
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
    // Mağaza seçiliyken yalnız Roller kartı mağazanın sözüyle (docs/DIL.md › Mağazanın sözü): kart kafeninkiyle
    // değiştirilince sayfanın kalanı bayt bayt aynı
    const kart = async (isYeri: IsYeri) => {
      const { RolesCard } = await import("../src/app/panel/kullanicilar/users-client");
      return sade(await ciz(createElement(IsYeriSaglayici, { deger: isYeri }, createElement(RolesCard, { twoFactorRequired: adminTwoFactorRequired() }))));
    };
    for (const [ad, kim, sube] of DURUMLAR) {
      let html = sade(await sayfa(kisi[kim], "tr", sube));
      if (sube === KENYA.id) {
        const [magaza, kafe] = [await kart("magaza"), await kart("kafe")];
        assert.equal(html.split(magaza).length, 2, `${ad}: mağazanın Roller kartı`);
        html = html.replace(magaza, () => kafe);
      }
      izler[ad] = turkceIz(html);
    }
    altin("dil-kullanici-sube/kullanicilar-sayfasi", izler);
  });

  test("İngilizcesinde Türkçe söz kalmaz; mağazada iki dilde kafe sözü yok", async () => {
    // Tohumun kişi ve şube adları veridir, çevrilmez; avatarın baş harfleri de
    const ADLAR = [...(await o.db.select({ name: s.users.name }).from(s.users)).map((u) => u.name), "Tuzla", "Marina"].sort((a, b) => b.length - a.length);
    const kusur: string[] = [];
    for (const [ad, kim, sube] of DURUMLAR) {
      // İskeletin adı sunucuda Türkçe, tarayıcıda sayfanın dilinde (src/components/dil/yukleniyor.tsx; tests/dil-iskelet.test.ts)
      const en = (await sayfa(kisi[kim], "en", sube)).replaceAll('aria-label="Yükleniyor"', "").replace(/>\p{Lu}{1,2}</gu, "><");
      assert.match(okunanSozler(en), /Users & roles.*2-step.*Permission/, ad);
      if (sube === KENYA.id) {
        kusur.push(...magazaKusurlari(en, "en", ADLAR).map((x) => `${ad} en: ${x}`), ...magazaKusurlari(await sayfa(kisi[kim], "tr", sube), "tr", ADLAR).map((x) => `${ad} tr: ${x}`));
      } else {
        const soz = okunanSozler(ADLAR.reduce((h, a) => h.replaceAll(a, "X"), en));
        kusur.push(...turkceKalanlar(soz, TURKCE_ASCII).map((t) => `${ad}: ${t} … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`));
      }
    }
    assert.deepEqual(kusur, []);
  });
});
