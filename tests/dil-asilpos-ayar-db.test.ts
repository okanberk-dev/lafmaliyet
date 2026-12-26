// AsilPOS bağlantısının eylemleri ve sayfaları gerçek Postgres'te (docs/DIL.md): yazılan satır, işlem geçmişi ve hangi işin
// geçtiği eylemi yapanın diline bağlı değil; Türkçe iletiler ve çizim ekran çevrilmeden önceki gibi (tests/fixtures/para-altin/
// dil-asilpos-ayar). Anahtar değeri hiçbir çıktıda yok.
//
// DIL_ASILPOS_AYAR_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-asilpos-ayar-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { createElement } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as s from "../src/server/db/schema";

import { okunanSozler } from "./helpers/kafe-sozu";
import { sade, turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { balonlariAc, ciz, istemciKancalari } from "./helpers/sunucu-cizimi";

const URL_ = process.env.DIL_ASILPOS_AYAR_TEST_DATABASE_URL;
const PAROLA = "Dil-Testi-Parolasi-4821";
/** Uydurma değerler: uzunluk kuralını geçen harf dizileri */
const DEGER = { a: "a".repeat(40), b: "b".repeat(40), site: "s".repeat(40) };
const STORE = KENYA.id;
const KURULUM = { guncel: "c".repeat(24), eski: "d".repeat(24), yabanci: "e".repeat(24) };
const kurulum = (x: object) => ({ id: KURULUM.guncel, sube: STORE, kod: null, ad: "Till 1", surum: "0.120.0", build: 10, sonGorulme: 1, lastSeen: 2000, gunAcik: false, kip: null, sabit: null, istek: null, lisans: { durum: "aktif", state: "aktif" }, ...x });

type Kisi = "asil" | "tam" | "sinirli";

describe("AsilPOS bağlantısı okuyanın dilinde", { skip: !URL_ && "DIL_ASILPOS_AYAR_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  const kisi: Record<Kisi, number> = { asil: 0, tam: 0, sinirli: 0 };
  /** AsilPOS Uzaktan ve sitenin yanıtı: yol → durum ve gövde */
  let uc: (yol: string, govde: { islem?: string }) => [number, unknown, Record<string, string>?] = () => [200, {}];

  before(async () => {
    istemciKancalari("/panel/subeler");
    balonlariAc();
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    o = await kur(URL_!, `lm_dil_asilpos_ayar_${process.pid}`, "verili");
    Object.assign(process.env, {
      LADMIN_ANA_ADMIN: "asil@ornek.com",
      ASILPOS_CLOUD_URL: "https://uzaktan.ornek.com",
      ASILPOS_CLOUD_SECRET: DEGER.a,
      ASILPOS_SITE_URL: "https://site.ornek.com",
      ASILPOS_SITE_SECRET: DEGER.b,
      ASILPOS_UZAKTAN_PANEL_SECRET: "p".repeat(40),
      KARAOKE_SYNC_SECRET: DEGER.site,
    });
    delete process.env.ASILPOS_SYNC_SECRET;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (!u.hostname.endsWith(".ornek.com")) throw new Error("dış istek yok");
      const [status, govde, basliklar] = uc(u.pathname, init?.body ? JSON.parse(String(init.body)) : {});
      return new Response(JSON.stringify(govde), { status, headers: { "Content-Type": "application/json", ...basliklar } });
    }) as typeof fetch;
    const { hashPassword } = await import("../src/server/auth/password");
    const passwordHash = await hashPassword(PAROLA);
    const ekle = async (deger: Partial<typeof s.users.$inferInsert> & { name: string }) =>
      (await o.db.insert(s.users).values({ email: `${deger.name.toLowerCase().replace(/\W+/g, "-")}@ornek.com`, role: "admin", passwordHash, ...deger } as typeof s.users.$inferInsert).returning({ id: s.users.id }))[0].id;
    kisi.asil = await ekle({ name: "Asil" });
    kisi.tam = await ekle({ name: "Alex Full" });
    kisi.sinirli = await ekle({ name: "Sam Limited", branchScoped: true });
    await o.db.insert(s.userBranchScopes).values({ userId: kisi.sinirli, branchId: STORE });
    // Silinenler: biri kayıtsız (kalıcı silinir), biri engelli, birinin adı yeniden kullanılmış
    const silinen = { kind: "fiziksel", posSource: "asilpos", active: false, deletedAt: new Date("2026-11-20T09:00:00Z"), deletedBy: "Asil", businessType: "perakende", sector: "ev_yasam", country: "KE", currency: "KES", locale: "en" } as const;
    await o.db.insert(s.branches).values([
      { id: "gone", name: "Gone", sortOrder: 20, ...silinen },
      { id: "blocked", name: "Blocked", sortOrder: 21, ...silinen },
      { id: "twin", name: "Nairobi", sortOrder: 22, ...silinen },
    ] as (typeof s.branches.$inferInsert)[]).onConflictDoNothing();
    const engelli = await ekle({ name: "Only Blocked", branchScoped: true });
    await o.db.insert(s.userBranchScopes).values({ userId: engelli, branchId: "blocked" });
    await ekle({ name: "Blocked Manager", role: "manager", branchId: "blocked" });
    await o.db.insert(s.branchSettings).values({ branchId: STORE, grp: "isletme.takvim", sameAs: "blocked", value: {} } as never);
  });
  after(async () => {
    await o?.kapat();
  });

  /** Kişinin oturumu (panel; asıl yöneticide konsol da) ve dili (Türkçe: dil seçmemiş) */
  async function gir(kim: Kisi, dil: Dil, secili: string) {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kisi[kim]));
    await girisYap(o, kisi[kim], secili);
    if (kim !== "asil") return;
    const dal = await import("../src/server/auth/dal");
    const [u] = await o.db.select().from(s.users).where(eq(s.users.id, kisi[kim]));
    await dal.startYonetimSession(u);
  }

  /** Yanıttaki okunan sözler: ileti, özet, engeller (tablo adları hariç) */
  const sozler = (v: unknown, k = ""): string[] => (typeof v === "string" ? (["tablo", "id", "name"].includes(k) || v.startsWith("→ ") ? [] : [v]) : v && typeof v === "object" ? Object.entries(v).flatMap(([a, x]) => sozler(x, Array.isArray(v) ? k : a)) : []);

  // ---------------------------------------------------------------- Eylemler

  /** Kişinin bu ekranlardan yapabildiği her iş ve her ret; sonra her satır eski hâline döner */
  async function senaryo(kim: Kisi, dil: Dil) {
    const { saveAsilposSwitchDay, deleteAsilposDay, testAsilposKeys } = await import("../src/server/actions/asilpos");
    const { saveAsilposSecret } = await import("../src/server/actions/branch-settings");
    const kg = await import("../src/server/actions/kasa-guncelleme");
    const b = await import("../src/server/actions/branches");
    const { CLOSED_PERIODS_KEY } = await import("../src/lib/closed-period");
    const tablolar = [s.branches, s.branchSettings, s.integrationState, s.posDayReports, s.posDailySales, s.settings] as const;
    const once = await Promise.all(tablolar.map((t) => o.db.select().from(t as typeof s.branches)));
    const gecmisSonu = Math.max(0, ...(await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).map((x) => x.id));
    await gir(kim, dil, kim === "sinirli" ? STORE : ALL_BRANCHES);
    const yanitlar: [string, unknown][] = [];
    const yap = async (ad: string, fn: () => Promise<unknown>) => {
      const r = await tutucuyla(fn).catch((e: Error & { to?: string }) => {
        if (e.message !== "NEXT_REDIRECT") throw e;
        return { ok: false as const, error: `→ ${e.to}` };
      });
      yanitlar.push([ad, r]);
    };
    const P = { password: PAROLA };

    // Geçiş günü
    await yap("geçiş günü", () => saveAsilposSwitchDay({ branchId: STORE, day: "2026-11-20" }));
    await yap("geçiş günü, değişmeden", () => saveAsilposSwitchDay({ branchId: STORE, day: "2026-11-20" }));
    await yap("geçiş günü, ileride", () => saveAsilposSwitchDay({ branchId: STORE, day: "2026-12-05" }));
    await yap("geçiş günü kaldır", () => saveAsilposSwitchDay({ branchId: STORE, day: null }));
    await yap("kafenin geçiş günü", () => saveAsilposSwitchDay({ branchId: "marina", day: "2026-11-02" }));
    await yap("ret: gün erken", () => saveAsilposSwitchDay({ branchId: STORE, day: "2026-01-01" }));
    await yap("ret: gün geç", () => saveAsilposSwitchDay({ branchId: STORE, day: "2027-06-01" }));
    await yap("ret: gün yok", () => saveAsilposSwitchDay({ branchId: STORE, day: "2026-13-40" }));
    await yap("ret: olmayan şube", () => saveAsilposSwitchDay({ branchId: "yok", day: "2026-11-20" }));
    await yap("ret: kasası AsilPOS değil", () => saveAsilposSwitchDay({ branchId: "online", day: "2026-11-20" }));
    await o.db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { "2026-10": { at: "2026-11-05T09:00:00.000Z", by: "Asil" } } } } as never);
    await yap("ret: kapalı ay", () => saveAsilposSwitchDay({ branchId: STORE, day: "2026-10-20" }));
    await o.db.delete(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY));

    // Günü silme
    const [gun] = await o.db.select().from(s.posDayReports).where(eq(s.posDayReports.branchId, STORE));
    const zNo = (gun.z as { zNo: number }).zNo;
    await yap("ret: parolasız", () => deleteAsilposDay({ branchId: STORE, date: gun.date, zNo }));
    await yap("ret: yanlış parola", () => deleteAsilposDay({ branchId: STORE, date: gun.date, zNo }, { password: "yanlis" }));
    await yap("ret: Z değişti", () => deleteAsilposDay({ branchId: STORE, date: gun.date, zNo: zNo + 1 }, P));
    await yap("gün sil", () => deleteAsilposDay({ branchId: STORE, date: gun.date, zNo }, P));
    await yap("ret: gün yok, silme", () => deleteAsilposDay({ branchId: STORE, date: gun.date, zNo }, P));

    // Uçların anahtarı
    const eski = process.env.ASILPOS_SITE_URL;
    uc = (yol) => (yol === "/api/health" ? [200, {}] : yol.startsWith("/api/uzaktan") ? [200, {}, { "x-laf-anahtar": "simdiki" }] : [401, {}]);
    await yap("anahtarları sına", () => testAsilposKeys());
    await yap("anahtarları sına, hemen yeniden", () => testAsilposKeys());
    await o.db.delete(s.integrationState).where(eq(s.integrationState.key, "asilpos-anahtar-uyumu"));
    uc = (yol) => (yol.startsWith("/api/uzaktan") ? [200, {}, { "x-laf-anahtar": "onceki" }] : [502, {}]);
    await yap("anahtarları sına, panelinki eski", () => testAsilposKeys());
    process.env.ASILPOS_SITE_URL = "";
    const eskiUzak = process.env.ASILPOS_CLOUD_URL;
    process.env.ASILPOS_CLOUD_URL = "";
    await yap("ret: dağıtılan anahtar yok", () => testAsilposKeys());
    Object.assign(process.env, { ASILPOS_SITE_URL: eski, ASILPOS_CLOUD_URL: eskiUzak });

    // Şubenin kasa anahtarı
    await yap("ret: anahtar kısa", () => saveAsilposSecret({ branchId: STORE, secret: "x" }, P));
    await yap("ret: anahtar uzun", () => saveAsilposSecret({ branchId: STORE, secret: "x".repeat(300) }, P));
    await yap("ret: sitenin anahtarı", () => saveAsilposSecret({ branchId: STORE, secret: DEGER.site }, P));
    await yap("ret: silinecek anahtar yok", () => saveAsilposSecret({ branchId: STORE, secret: null }, P));
    await yap("ret: anahtar, parolasız", () => saveAsilposSecret({ branchId: STORE, secret: DEGER.a }));
    await yap("ret: kasası AsilPOS olmayan şubenin anahtarı", () => saveAsilposSecret({ branchId: "online", secret: DEGER.a }, P));
    await yap("anahtar kaydet", () => saveAsilposSecret({ branchId: STORE, secret: DEGER.a }, P));
    await yap("ret: başka şubenin anahtarı", () => saveAsilposSecret({ branchId: "marina", secret: DEGER.a }, P));
    await yap("anahtar sil", () => saveAsilposSecret({ branchId: STORE, secret: null }, P));

    // Kasanın güncellemesi (AsilPOS Uzaktan'ın ucu taklit)
    const liste = { ok: true, enYeni: { build: 12, version: "0.125.0" }, kurulumlar: [kurulum({}), kurulum({ id: KURULUM.eski, lastSeen: 1000 }), kurulum({ id: KURULUM.yabanci, sube: "elsewhere" })], surumler: [{ build: 11, surum: "0.124.0", tarih: "2026-11-20", not: null }] };
    const kasaUcu = (yanit: [number, unknown]) => {
      uc = (_yol, govde) => (govde.islem === "liste" ? [200, liste] : yanit);
    };
    const simdi = () => kg.kasaSimdiGuncelle({ kurulum: KURULUM.guncel }, P);
    for (const [ad, yanit] of Object.entries<[number, unknown]>({
      istendi: [200, { sonuc: "istendi", surum: "0.125.0" }],
      "istendi, notlu": [200, { sonuc: "istendi", not: "Kasanın notu." }],
      güncel: [200, { sonuc: "guncel" }],
      "ret: kip": [200, { sonuc: "kip" }],
      "ret: sabit": [200, { sonuc: "sabit" }],
      "ret: gönderilmedi": [200, {}],
      "ret: uç yok": [404, {}],
      "ret: yanıt yok": [500, {}],
      "ret: ucun kendi iletisi": [400, { error: "Refused" }],
      ...Object.fromEntries(["not_configured", "panel_key_invalid", "unauthorized", "forbidden", "replay", "not_found", "license_inactive", "pin_changed", "not_pinned"].map((code): [string, [number, unknown]] => [`ret: ${code}`, [409, { code }]])),
    })) {
      kasaUcu(yanit);
      await yap(`şimdi güncelle, ${ad}`, simdi);
    }
    kasaUcu([200, { ok: true }]);
    await yap("sabitle", () => kg.kasaSurumuSabitle({ kurulum: KURULUM.guncel, build: 11 }, P));
    await yap("sabitle, listede olmayan derleme", () => kg.kasaSurumuSabitle({ kurulum: KURULUM.guncel, build: 9 }, P));
    await yap("sabitlemeyi kaldır", () => kg.kasaSabitlemeyiKaldir({ kurulum: KURULUM.guncel, at: 5 }, P));
    await yap("ret: eski kurulum", () => kg.kasaSimdiGuncelle({ kurulum: KURULUM.eski }, P));
    await yap("ret: eşleşmeyen kasa", () => kg.kasaSimdiGuncelle({ kurulum: KURULUM.yabanci }, P));
    await yap("ret: listede olmayan kasa", () => kg.kasaSimdiGuncelle({ kurulum: "f".repeat(24) }, P));
    await yap("ret: kasa anlaşılamadı", () => kg.kasaSimdiGuncelle({ kurulum: "?" }, P));
    uc = () => [200, { ok: false }];
    await yap("ret: liste okunamadı", simdi);
    uc = () => {
      throw new Error("ağ");
    };
    await yap("ret: bağlanılamadı", simdi);
    uc = () => {
      throw Object.assign(new Error("süre"), { name: "TimeoutError" });
    };
    await yap("ret: zaman aşımı", simdi);
    const panelSecret = process.env.ASILPOS_UZAKTAN_PANEL_SECRET;
    delete process.env.ASILPOS_UZAKTAN_PANEL_SECRET;
    await yap("ret: panelde tanımlı değil", simdi);
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET = panelSecret;

    // Silinenler
    await yap("geri al", () => b.restoreBranch({ id: "gone" }));
    await yap("ret: Silinenler'de değil", () => b.restoreBranch({ id: "gone" }));
    await yap("ret: aynı adda şube", () => b.restoreBranch({ id: "twin" }));
    await yap("ret: geri al, olmayan şube", () => b.restoreBranch({ id: "yok" }));
    await yap("ret: açık şubenin önizlemesi", () => b.purgePreview({ id: "marina" }));
    await yap("ret: Silinenler'de olmayanın önizlemesi", () => b.purgePreview({ id: STORE }));
    await yap("önizleme, engelli", () => b.purgePreview({ id: "blocked" }));
    await yap("ret: engelli şube", () => b.purgeBranch({ id: "blocked", confirmName: "Blocked" }));
    await o.db.update(s.branches).set({ deletedAt: new Date("2026-11-20T09:00:00Z"), deletedBy: "Asil" }).where(eq(s.branches.id, "gone"));
    await yap("önizleme", () => b.purgePreview({ id: "gone" }));
    await yap("ret: ad tutmuyor", () => b.purgeBranch({ id: "gone", confirmName: "Gon" }));
    await yap("kalıcı sil", () => b.purgeBranch({ id: "gone", confirmName: " gone " }));

    const gecmis = (await o.db.select().from(s.activityLog).orderBy(s.activityLog.id)).filter((x) => x.id > gecmisSonu).map((x) => ({ action: x.action, detail: x.detail, branchId: x.branchId }));
    const satirlar = async (t: (typeof tablolar)[number]) => (await o.db.select().from(t as typeof s.branches)).map((r) => ({ ...(r as object), updatedAt: undefined, secrets: undefined, sifreli: (r as { secrets?: object | null }).secrets ? Object.keys((r as unknown as { secrets: object }).secrets) : undefined }));
    const yazilan = { subeler: (await satirlar(s.branches)).map((x) => (x as { id?: string }).id).sort(), ayarlar: await satirlar(s.branchSettings), gunler: (await o.db.select().from(s.posDayReports)).map((g) => `${g.branchId} ${g.date}`).sort(), gecmis };
    // Sonraki senaryo aynı yerden başlar (şubeler önce: öbür satırlar ona bağlı)
    for (const t of [s.branchSettings, s.integrationState, s.posDailySales, s.posDayReports, s.settings]) await o.db.delete(t);
    for (const [i, t] of tablolar.entries()) if (once[i].length) await o.db.insert(t as typeof s.branches).values(once[i]).onConflictDoNothing();
    await o.db.update(s.branches).set({ deletedAt: new Date("2026-11-20T09:00:00Z"), deletedBy: "Asil" }).where(eq(s.branches.id, "gone"));
    const { forgetPosBranches, forgetPosKeys } = await import("../src/server/asilpos/branch");
    forgetPosBranches();
    forgetPosKeys();
    await o.db.update(s.users).set({ locale: null }).where(eq(s.users.id, kisi[kim]));
    return { yanitlar, yazilan };
  }

  test("eylemlerin Türkçe iletileri, yazılan satırlar ve işlem geçmişi çeviriden önceki gibi", async () => {
    altin("dil-asilpos-ayar/eylemler", { asil: await senaryo("asil", "tr"), tam: await senaryo("tam", "tr"), sinirli: await senaryo("sinirli", "tr") });
  });

  // ---------------------------------------------------------------- Sayfalar

  /** Şubenin ayarları (panel) ve Yönetim konsolunun şube sayfaları; kasanın günü, açık ve bekleyen retleri var */
  const SAYFALAR: readonly (readonly [ad: string, kim: Kisi, yol: "panel" | "konsol" | "konsol-liste", id?: string])[] = [
    ["mağaza, asıl yönetici", "asil", "panel", STORE],
    ["mağaza, tam yönetici", "tam", "panel", STORE],
    ["mağaza, mağazayla sınırlı", "sinirli", "panel", STORE],
    ["kafe, tam yönetici", "tam", "panel", "marina"],
    ["konsol, mağaza", "asil", "konsol", STORE],
    ["konsol, kafe", "asil", "konsol", "marina"],
    ["konsol, silinen", "asil", "konsol", "blocked"],
    ["konsol, şubeler", "asil", "konsol-liste"],
  ];
  async function sayfa([, kim, yol, id]: (typeof SAYFALAR)[number], dil: Dil): Promise<string> {
    await gir(kim, dil, kim === "sinirli" ? STORE : ALL_BRANCHES);
    istemciKancalari(yol === "panel" ? `/panel/subeler/${id}` : `/yonetim/sube/${id ?? ""}`);
    const mod = (yol === "panel" ? await import("../src/app/panel/subeler/[id]/page") : yol === "konsol" ? await import("../src/app/yonetim/(konsol)/sube/[id]/page") : await import("../src/app/yonetim/(konsol)/subeler/page")) as { default: unknown };
    return tutucuyla(() => ciz(createElement(mod.default as never, { params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never)));
  }
  async function retleriYaz() {
    const { stateKeysOf } = await import("../src/lib/asilpos/status");
    const e = { at: "2026-11-25T01:00:00.000Z", status: 409, error: "z_conflict", field: null, date: "2026-11-23", zNo: 5, sentZNo: 6, clearedAt: null };
    const value = { lastOk: null, lastError: null, rejections: { "2026-11-23": e, "2026-11-22": { ...e, status: 400, error: "invalid", field: "z.total", date: "2026-11-22" } }, unverified: { count: 3, lastAt: "2026-11-25T01:00:00.000Z", lastStatus: 401 } };
    for (const b of [STORE, "marina"]) await o.db.insert(s.integrationState).values({ key: stateKeysOf(b).write, value } as never).onConflictDoUpdate({ target: s.integrationState.key, set: { value } as never });
  }

  test("sayfaların Türkçesi ekran çevrilmeden önceki gibi", async () => {
    await retleriYaz();
    const izler: Record<string, unknown> = {};
    for (const x of SAYFALAR) izler[x[0]] = turkceIz(sade(await sayfa(x, "tr")));
    altin("dil-asilpos-ayar/sayfalar", izler);
  });

  test("İngilizce gören kişide aynı iş geçer, aynı satır ve işlem geçmişi yazılır; iletide Türkçe söz kalmaz", async () => {
    /** Düğmesi bu kişide olmayan işin kapısı (asıl yönetici, konsol oturumu) her ekranın ortağıdır; burada yalnız sonucu */
    for (const kim of ["asil", "tam", "sinirli"] as const) {
      const tr = await senaryo(kim, "tr");
      const en = await senaryo(kim, "en");
      assert.deepEqual(en.yazilan, tr.yazilan, `${kim}: yazılan`);
      const sonuc = (r: unknown) => (r as { ok: boolean }).ok;
      assert.deepEqual(en.yanitlar.map(([ad, r]) => [ad, sonuc(r)]), tr.yanitlar.map(([ad, r]) => [ad, sonuc(r)]), `${kim}: geçen ve reddedilen`);
      const kalan = en.yanitlar.flatMap(([ad, r]) => turkceKalanlar(sozler(r).join(" "), TURKCE_ASCII).map((t) => `${kim}, ${ad}: "${t}" … ${sozler(r).join(" ")}`));
      assert.deepEqual(kalan, []);
      // Sayılar, sürüm ve alan adları iki dilde aynı
      const sayilar = (r: unknown) => JSON.stringify(r, (k, v) => (["metin", "ozet", "change", "error"].includes(k) ? undefined : v));
      assert.deepEqual(en.yanitlar.map(([, r]) => sayilar(r)), tr.yanitlar.map(([, r]) => sayilar(r)), `${kim}: verinin kendisi`);
    }
  });

  /** `id`li öğenin HTML'i, kapanışına kadar (aynı adlı iç öğeler sayılır) */
  function ogesi(html: string, id: string): string {
    const m = new RegExp(`<(section|details)[^>]*\\bid="${id}"`).exec(html);
    if (!m) return "";
    let derinlik = 0;
    for (const e of html.slice(m.index).matchAll(new RegExp(`<(/?)${m[1]}\\b`, "g"))) {
      derinlik += e[1] ? -1 : 1;
      if (derinlik === 0) return html.slice(m.index, m.index + e.index);
    }
    return html.slice(m.index);
  }
  /** Kartlar: kasanın bağlantısı ve anahtarı, geçiş günü, Silinenler. Konsolun gerisi Türkçedir (P4) */
  const KARTLAR = ["asilpos", "gecis-gunu", "silinenler"];

  test("İngilizce gören kişide kasa kartları İngilizce", async () => {
    await retleriYaz();
    const kalan: string[] = [];
    const cizilen = new Set<string>();
    for (const x of SAYFALAR) {
      const html = await sayfa(x, "en");
      for (const id of KARTLAR) {
        const kart = okunanSozler(ogesi(html, id));
        if (kart) cizilen.add(`${x[2]}: ${id}`);
        for (const t of turkceKalanlar(kart, TURKCE_ASCII)) kalan.push(`${x[0]}, #${id}: "${t}" … ${kart.slice(Math.max(0, kart.indexOf(t) - 60), kart.indexOf(t) + 60)}`);
      }
    }
    assert.deepEqual(kalan, []);
    assert.deepEqual([...cizilen].sort(), ["konsol-liste: silinenler", "konsol: asilpos", "konsol: gecis-gunu", "panel: asilpos"]);
  });
});
