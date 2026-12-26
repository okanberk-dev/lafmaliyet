// Kullanıcılar gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md): Türkçesi ekran çevrilmeden önceki çıktıyla aynı
// (tests/fixtures/para-altin/dil-kullanici-sube), İngilizcede Türkçe kalmaz; tam ve şubelerle sınırlı yönetici, Tümü ve mağaza.
// Kullanıcı eylemleri: yazılan satır, bağlantı, işlem geçmişi ve kişiye giden e-posta eylemi yapanın diline bağlı değil.
//
// DIL_KULLANICI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-kullanici-sube-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, inArray, notInArray } from "drizzle-orm";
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

  // ---------------------------------------------------------------- Eylemler

  /** Yanıttaki tek kullanımlık anahtar, parolanın mühürlü kopyası ve hesap numarası her koşuda başkadır */
  const sabitle = (x: unknown): unknown =>
    JSON.parse(
      JSON.stringify(x, (k, v) => (k === "handle" ? Boolean(v) : k === "userId" || k === "id" || k === "token" ? undefined : v)).replace(/([?&#/](?:t|token|davet)[=/])[\w-]{20,}/g, "$1ANAHTAR").replace(/[\w-]{43}/g, "ANAHTAR"),
    );

  /**
   * Bir yöneticinin ekrandan yapabildiği her kayıt, sırasıyla: ekleme, davet, değişmeyen kayıt, ad, rol, şube, parola, e-posta ve
   * dil değişikliği, pasif ve yeniden aktif, bağlantı, e-posta, kilit, iki adımlı, oturumlar, silme; sonra retler. `kim`: "tam" ya da
   * mağazayla "sinirli" yönetici
   */
  async function senaryo(kim: "tam" | "sinirli", dil: Dil) {
    const a = await import("../src/server/actions/settings");
    const { createAccessLink, emailAccess } = await import("../src/server/actions/invites");
    const onceki = (await o.db.select({ id: s.users.id }).from(s.users)).map((u) => u.id);
    const gecmisSonu = Math.max(0, ...(await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).map((x) => x.id));
    const gidenSonu = o.giden.length;
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kisi[kim]));
    await girisYap(o, kisi[kim], kim === "tam" ? ALL_BRANCHES : KENYA.id);
    const yanitlar: [string, unknown][] = [];
    /** Açamayacağı işte kişi yönlendirilir (Next'in yönlendirmesi atılır): o da yanıttır */
    const yap = async <T extends { ok: boolean }>(ad: string, fn: () => Promise<T>): Promise<T | { ok: false; error: string }> => {
      const r = await tutucuyla(fn).catch((e: Error & { to?: string }) => {
        if (e.message !== "NEXT_REDIRECT") throw e;
        return { ok: false as const, error: `→ ${e.to}` };
      });
      yanitlar.push([ad, sabitle(r)]);
      return r;
    };
    const satir = async (email: string) => (await o.db.select().from(s.users).where(eq(s.users.email, email)))[0];
    const kaydet = async (ad: string, email: string, ek: Partial<Parameters<typeof a.saveUser>[0]> = {}) => {
      const u = await satir(email);
      const seen = { name: u.name, email: u.email, role: u.role, active: u.active, branchId: u.branchId };
      return yap(ad, () => a.saveUser({ id: u.id, name: u.name, email: u.email, role: u.role as "staff", active: u.active, branchId: u.branchId, seen, ...ek }));
    };
    const PAROLA = "Uydurma-Parola-4821";
    const yeni = { name: "Nora New", email: "nora@ornek.com", role: "staff" as const, active: true as const, branchId: KENYA.id };
    await yap("ekle, parolayla", () => a.createUser({ mode: "password", ...yeni, password: PAROLA }));
    await yap("ekle, İngilizce gören kişi, pasif", () => a.createUser({ mode: "password", ...yeni, name: "Paul Passive", email: "paul@ornek.com", active: false, password: PAROLA, locale: "en" }));
    const davet = await yap("davet et, müdür", () => a.createUser({ mode: "invite", ...yeni, name: "Ivy Invited", email: "ivy@ornek.com", role: "manager" }));
    if (davet.ok && davet.data.token) {
      const { userId, token } = davet.data;
      await yap("davet e-postası", () => emailAccess({ userId, kind: "invite", secret: token }));
    }
    await kaydet("değişmeden kaydet", "nora@ornek.com");
    await kaydet("adını değiştir", "nora@ornek.com", { name: "Nora Newer" });
    await kaydet("müdür yap", "nora@ornek.com", { role: "manager" });
    await kaydet("personel yap", "nora@ornek.com", { role: "staff" });
    await kaydet("dilini seç", "nora@ornek.com", { locale: "en" });
    const parola = await kaydet("parolasını değiştir", "nora@ornek.com", { password: `${PAROLA}-2` });
    const nora = (await satir("nora@ornek.com")).id;
    if (parola.ok && parola.data.handle) {
      const secret = parola.data.handle;
      await yap("giriş bilgileri e-postası", () => emailAccess({ userId: nora, kind: "password", secret, reason: "changed" }));
    }
    await kaydet("e-postasını değiştir", "nora@ornek.com", { email: "nora.new@ornek.com" });
    await yap("pasif yap", () => a.setUserActive(nora, false));
    await yap("yeniden pasif", () => a.setUserActive(nora, false));
    await yap("pasife bağlantı", () => createAccessLink(nora));
    await yap("yeniden aktif", () => a.setUserActive(nora, true));
    await yap("sıfırlama bağlantısı", () => createAccessLink(nora));
    await o.db.update(s.users).set({ totpEnabled: true, lockedUntil: new Date("2026-11-25T08:00:00Z"), failedLogins: 10 }).where(eq(s.users.id, nora));
    await yap("kilidi aç", () => a.unlockUser(nora));
    await yap("iki adımlıyı sıfırla", () => a.resetUserTwoFactor(nora));
    await yap("oturumlarını kapat", () => a.signOutUserEverywhere(nora));
    await yap("sil", async () => a.deleteUser((await satir("paul@ornek.com")).id));
    if (kim === "tam") {
      await kaydet("şubesini değiştir", "nora.new@ornek.com", { branchId: "tuzla" });
      await kaydet("bütün şubeler", "nora.new@ornek.com", { branchId: null });
      // Kasa raporunun alıcı listesindeki adres (tohum): uyarı okuyanın, kafenin personeline giden mesaj personelin dilinde
      const kasaci = { ...yeni, name: "Kemal Kasa", email: "kasa@ornek.com", branchId: "tuzla" };
      const kemal = await yap("alıcı listesindeki adresle davet et", () => a.createUser({ mode: "invite", ...kasaci }));
      if (kemal.ok && kemal.data.token) {
        const { userId, token } = kemal.data;
        await yap("davet e-postası, Türkçe", () => emailAccess({ userId, kind: "invite", secret: token }));
        await yap("alıcı listesindeki hesabı pasif yap", () => a.setUserActive(userId, false));
      }
      await kaydet("alıcı listesindeki adresi değiştir", "kasa@ornek.com", { email: "kemal@ornek.com" });
      const bagli = (await satir("kemal@ornek.com")).id;
      const [maas] = await o.db.insert(s.staff).values({ name: "Kemal Kasa", role: "Barista", userId: bagli } as never).returning({ id: s.staff.id });
      await yap("ret: maaş satırına bağlı hesabı sil", () => a.deleteUser(bagli));
      await o.db.delete(s.staff).where(eq(s.staff.id, maas.id));
    }

    // Retler
    await yap("ret: e-posta kayıtlı", () => a.createUser({ mode: "password", ...yeni, email: "nora.new@ornek.com", password: PAROLA }));
    await yap("ret: e-posta geçersiz", () => a.createUser({ mode: "password", ...yeni, email: "yok", password: PAROLA }));
    await yap("ret: ad boş", () => a.createUser({ mode: "password", ...yeni, name: " ", password: PAROLA }));
    await yap("ret: parola kısa", () => a.createUser({ mode: "password", ...yeni, email: "x1@ornek.com", password: "kisa" }));
    await yap("ret: davetli pasif", () => a.createUser({ mode: "invite", ...yeni, email: "x1@ornek.com", active: false as true }));
    await yap("ret: müdüre şube", () => a.createUser({ mode: "password", ...yeni, email: "x1@ornek.com", role: "manager", branchId: null, password: PAROLA }));
    await yap("ret: olmayan şube", () => a.createUser({ mode: "password", ...yeni, email: "x1@ornek.com", branchId: "yok", password: PAROLA }));
    await yap("ret: şubesiz personel", () => a.createUser({ mode: "password", ...yeni, email: `x-${kim}@ornek.com`, branchId: kim === "tam" ? "kapali" : null, password: PAROLA }));
    await yap("ret: muhasebeci", () => a.createUser({ mode: "password", ...yeni, email: "x1@ornek.com", role: "accountant" as "staff", password: PAROLA }));
    await yap("ret: yönetici", () => a.createUser({ mode: "password", ...yeni, email: "x1@ornek.com", role: "admin", password: PAROLA }));
    await yap("ret: asıl yöneticinin adresi", () => a.createUser({ mode: "password", ...yeni, email: "asil@ornek.com", password: PAROLA }));
    await kaydet("ret: bu arada değişti", "nora.new@ornek.com", { seen: { name: "Old", email: "nora.new@ornek.com", role: "staff", active: true, branchId: KENYA.id } });
    await kaydet("ret: müdürün şubesi yok", "ivy@ornek.com", { branchId: null });
    await kaydet("ret: yönetici yap", "nora.new@ornek.com", { role: "admin" });
    await kaydet("ret: asıl yönetici", "asil@ornek.com", { active: false });
    const [ben, asil] = [kisi[kim], kisi.asil];
    for (const [hedef, id] of [["kendisi", ben], ["asıl yönetici", asil], ["olmayan", 999_999], ["Tuzla personeli", o.users.tuzlaStaff]] as const) {
      if (hedef === "Tuzla personeli" && kim === "tam") continue;
      await yap(`ret: ${hedef}, pasif`, () => a.setUserActive(id, false));
      await yap(`ret: ${hedef}, bağlantı`, () => createAccessLink(id));
      await yap(`ret: ${hedef}, iki adımlı`, () => a.resetUserTwoFactor(id));
      await yap(`ret: ${hedef}, oturumlar`, () => a.signOutUserEverywhere(id));
      await yap(`ret: ${hedef}, sil`, () => a.deleteUser(id));
      if (hedef !== "kendisi") await yap(`ret: ${hedef}, kilit`, () => a.unlockUser(id));
      await yap(`ret: ${hedef}, geçersiz bağlantı`, () => emailAccess({ userId: id, kind: "invite", secret: "gecersiz-anahtar" }));
      await yap(`ret: ${hedef}, süresi geçen parola`, () => emailAccess({ userId: id, kind: "password", secret: "gecersiz-kopya" }));
    }

    const adi = new Map((await o.db.select({ id: s.users.id, email: s.users.email }).from(s.users)).map((u) => [u.id, u.email]));
    const satirlar = (await o.db.select().from(s.users).orderBy(s.users.email)).map((u) => ({
      email: u.email, name: u.name, role: u.role, active: u.active, branchId: u.branchId, branchScoped: u.branchScoped, totp: u.totpEnabled, failed: u.failedLogins, locked: u.lockedUntil,
      parola: u.passwordHash === "!davet-bekliyor" ? "davet" : u.passwordHash.slice(0, 7),
      // Eylemi yapanın kendi dili senaryonun girdisidir
      locale: u.id === ben ? undefined : u.locale,
      oturum: onceki.includes(u.id) ? undefined : u.sessionVersion,
    }));
    const baglantilar = (await o.db.select().from(s.userTokens).orderBy(s.userTokens.id)).filter((t) => !onceki.includes(t.userId)).map((t) => ({ kim: adi.get(t.userId), kind: t.kind, bitti: t.expiresAt <= new Date() }));
    const gecmis = (await o.db.select().from(s.activityLog).orderBy(s.activityLog.id)).filter((x) => x.id > gecmisSonu).map((x) => ({ kim: x.userName, action: x.action, detail: x.detail, branchId: x.branchId }));
    const epostalar = o.giden.slice(gidenSonu).map(({ to, from, subject, text }) => sabitle({ to, from, subject, text }));
    // Sonraki senaryo aynı yerden başlar
    await o.db.delete(s.users).where(notInArray(s.users.id, onceki));
    await o.db.update(s.users).set({ locale: null }).where(eq(s.users.id, ben));
    return { yanitlar, yazilan: { satirlar, baglantilar, gecmis, epostalar } };
  }

  test("kullanıcı eylemleri: Türkçe iletiler ve yazılanlar çeviriden önceki gibi; İngilizcede ileti İngilizce, yazılanlar aynı", async () => {
    // Sayfa testleri bu kişilere dil seçmişti
    await o.db.update(s.users).set({ locale: null }).where(inArray(s.users.id, Object.values(kisi)));
    const tr: Record<string, Awaited<ReturnType<typeof senaryo>>> = {};
    for (const kim of ["tam", "sinirli"] as const) tr[kim] = await senaryo(kim, "tr");
    altin("dil-kullanici-sube/kullanici-eylemleri", tr);
    const kusur: string[] = [];
    for (const kim of ["tam", "sinirli"] as const) {
      const en = await senaryo(kim, "en");
      assert.deepEqual(en.yazilan, tr[kim].yazilan, `${kim}: satırlar, bağlantılar, işlem geçmişi ve e-postalar`);
      assert.deepEqual(en.yanitlar.map(([ad, r]) => [ad, (r as { ok: boolean }).ok]), tr[kim].yanitlar.map(([ad, r]) => [ad, (r as { ok: boolean }).ok]), "aynı iş geçer, aynı iş reddedilir");
      // Adres, kişinin adı ve yönlendirilen yol çeviri değildir
      for (const [ad, r] of en.yanitlar) {
        const { error, data } = r as { error?: string; data?: { notice?: string | null } | null };
        for (const t of turkceKalanlar([error, data?.notice].filter(Boolean).join(" · ").replace(/→ \S+|\S+@\S+|Kemal Kasa/g, ""), TURKCE_ASCII)) kusur.push(`${kim}, ${ad}: ${t} (${error ?? data?.notice})`);
      }
    }
    assert.deepEqual(kusur, []);
  });
});
