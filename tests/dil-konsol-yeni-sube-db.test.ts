// Yeni şube (Yönetim konsolu › Yeni şube) gerçek Postgres'te: açılan şubeye yazılan her şey açanın diline bağlı değil
// (docs/DIL.md). Sihirbazın kendi taslağı ve girdisi (src/lib/sube-sihirbazi.ts) Türkçe ve İngilizce kullanan asıl yöneticiyle
// aynı eyleme gider; şubenin adı ve kimliği geçen her tablonun her satırı (şube, ayarları, menünün kaynağı, ilk personel,
// şubenin hesabı, işlem geçmişi) ve şubeye giden e-posta karşılaştırılır. Dile bağlı olan yalnız ekrana dönen rettir.
//
// DIL_YENI_SUBE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-konsol-yeni-sube-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as sihirbaz from "../src/lib/sube-sihirbazi";
import * as s from "../src/server/db/schema";

import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.DIL_YENI_SUBE_TEST_DATABASE_URL;

/** Dilden dile aynı ada izin yok: şube her dilde başka adla açılır, karşılaştırmada ikisi de aynı işarete çevrilir */
const AD: Record<Dil, string> = { tr: "Limanbir", en: "Limaniki" };
const kimlik = (dil: Dil) => AD[dil].toLowerCase();
const { BOS_TASLAK, sihirbazGirdisi, tipSec, ulkeSec } = sihirbaz;

const PERSONEL = [
  { rol: "patron" as const, ad: "Alex", pin: "4821" },
  { rol: "mudur" as const, ad: "", pin: "" },
  { rol: "kasiyer" as const, ad: "Sam", pin: "7395" },
];
/** Sihirbazdan geçen taslaklar; oran kişinin yazımıyla */
const TASLAKLAR: Record<string, (dil: Dil) => sihirbaz.Taslak> = {
  "kafe, yalnız ad": () => tipSec(BOS_TASLAK, "kafe"),
  "kafe, hepsi dolu": (dil) => ({
    ...tipSec(BOS_TASLAK, "kafe"), posRate: dil === "en" ? "2.75" : "2,75", email: `${kimlik(dil)}@ornek.com`, personel: PERSONEL, isletme: "Liman Ltd", fisUst: "Liman\nMerkez", openedOn: "2026-12-01",
  }),
  "mağaza, Kenya": (dil) => ({
    ...ulkeSec(tipSec(BOS_TASLAK, "ev_yasam"), "KE"), posRate: dil === "en" ? "1.5" : "1,5", email: `${kimlik(dil)}@ornek.com`, personel: PERSONEL, isletme: "Liman Ltd", fisUst: "Liman", adres: "Pier 4",
    sahiplik: "franchise", sahipAdi: "Robin", sahipEposta: "robin@ornek.com",
  }),
};

describe("Yeni şubeye yazılanlar açanın diline bağlı değil", { skip: !URL_ && "DIL_YENI_SUBE_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let asil = 0;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  let eylem: typeof import("../src/server/actions/branches");
  let muhurAc: (muhur: string) => string | null;

  before(async () => {
    o = await kur(URL_!, `lm_dil_yeni_sube_${process.pid}`, "yok");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    eylem = await import("../src/server/actions/branches");
    const { open } = await import("../src/server/secret-box");
    const { ILK_PERSONEL_AMACI } = await import("../src/server/asilpos/ilk-personel");
    muhurAc = (m) => open(m, ILK_PERSONEL_AMACI);
    [{ id: asil }] = await o.db.insert(s.users).values({ name: "Asil", email: "asil@ornek.com", role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
  });
  after(async () => {
    await o?.kapat();
  });

  /** Asıl yönetici konsolda, dili `dil` (Türkçe: seçmemiş) */
  async function konsolda<T>(dil: Dil, fn: () => Promise<T>): Promise<T> {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, asil));
    await girisYap(o, asil, ALL_BRANCHES);
    const dal = await import("../src/server/auth/dal");
    await dal.startYonetimSession((await o.db.select().from(s.users).where(eq(s.users.id, asil)))[0]);
    return tutucuyla(fn);
  }

  /** Her koşuda değişen değerler (kimlik numarası, sıra, an, anahtar) ve şubenin adı dışında satırın kendisi */
  const sabitle = (x: unknown, dil: Dil): unknown =>
    JSON.parse(
      JSON.stringify(x, (k, v) => (k === "muhur" ? JSON.parse(muhurAc(v as string)!) : /^(id|user_id|sort_order)$/.test(k) && typeof v === "number" ? undefined : v))
        .replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d(:?\d\d)?)?/g, "AN")
        .replaceAll(AD[dil], "SUBE").replaceAll(kimlik(dil), "sube")
        .replace(/[\w-]{16}\.[\w-]{22}\.[\w-]{20,}/g, "MUHUR").replace(/[\w-]{40,}/g, "ANAHTAR"),
    );

  /** Şubenin kimliği, adı ya da e-postası geçen bütün satırlar, tablo adıyla */
  async function yazilanlar(dil: Dil): Promise<Record<string, unknown[]>> {
    const out: Record<string, unknown[]> = {};
    const tablolar = await o.db.execute<{ t: string }>(sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`);
    for (const { t } of tablolar) {
      const satirlar = await o.db.execute<{ j: unknown }>(sql`select to_jsonb(x) as j from ${sql.identifier(t)} x where to_jsonb(x)::text ilike ${`%${kimlik(dil)}%`}`);
      if (satirlar.length) out[t] = satirlar.map((r) => sabitle(r.j, dil)).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    }
    return out;
  }
  const sil = async (dil: Dil) => {
    const tablolar = await o.db.execute<{ t: string }>(sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'branches' order by 1`);
    await o.db.delete(s.userTokens);
    for (const { t } of tablolar) await o.db.execute(sql`delete from ${sql.identifier(t)} x where to_jsonb(x)::text ilike ${`%${kimlik(dil)}%`}`);
    await o.db.delete(s.branches).where(eq(s.branches.id, kimlik(dil)));
    (await import("../src/server/asilpos/branch")).forgetPosBranches();
  };

  test("sihirbazın girdisi, şubenin satırları, işlem geçmişi ve şubeye giden e-posta iki dilde aynı", async () => {
    for (const [ad, taslak] of Object.entries(TASLAKLAR)) {
      const sonuc: Partial<Record<Dil, { yanit: unknown; tablolar: Record<string, unknown[]>; eposta: unknown }>> = {};
      for (const dil of ["tr", "en"] as const) {
        const giden = o.giden.length;
        const girdi = sihirbazGirdisi({ ...taslak(dil), name: AD[dil], id: kimlik(dil) }, dil);
        const r = await konsolda(dil, () => eylem.createBranch(girdi));
        assert.equal(r.ok, true, `${ad}, ${dil}: ${JSON.stringify(r)}`);
        sonuc[dil] = { yanit: sabitle(r, dil), tablolar: await yazilanlar(dil), eposta: sabitle(o.giden.slice(giden), dil) };
        await sil(dil);
      }
      assert.deepEqual(sonuc.en, sonuc.tr, ad);

      const { tablolar, eposta } = sonuc.en!;
      const [sube] = tablolar.branches as Record<string, unknown>[];
      const gecmis = (tablolar.activity_log as { action: string }[]).map((x) => x.action);
      if (ad === "kafe, yalnız ad") {
        assert.deepEqual([sube.country, sube.currency, sube.business_type, sube.locale, sube.pos_rate, sube.features], ["TR", "TRY", "kafe", "tr", 0.02, ["yemek_karti"]], "İngilizce kullanan yöneticinin kafesi de Türkçe");
        assert.deepEqual([gecmis, eposta], [["Menünün kaynağı", "Şube eklendi"], []]);
      } else {
        // İlk personel mühürden çıktı: ad ve PIN yazıldığı gibi
        assert.match(JSON.stringify(tablolar.integration_state), /"ad":"Alex","pin":"4821"/);
        assert.deepEqual(gecmis, ["AsilPOS kurulumu gönderildi", "İlk personel ayarlandı", "Menünün kaynağı", "Şube eklendi"]);
        assert.match(JSON.stringify(tablolar.branch_settings), /Liman Ltd/);
        assert.equal((eposta as unknown[]).length, 1);
        assert.deepEqual([sube.locale, sube.pos_rate], ad === "mağaza, Kenya" ? ["en", 0.015] : ["tr", 0.0275], ad);
      }
    }
  });

  test("ret açanın dilinde, aynı alana gider ve hiçbir şey yazılmaz", async () => {
    const taslak = { ...tipSec(BOS_TASLAK, "kafe"), name: AD.en, id: kimlik("en") };
    const { ozellikler: _o, ...temel } = sihirbazGirdisi(taslak);
    void _o;
    const RETLER: [ad: string, girdi: Partial<sihirbaz.SubeGirdisi>, tr: string, en: string, alan: sihirbaz.AlanAdi | null][] = [
      ["aynı ad", { name: "Tuzla" }, "Bu adda bir şube zaten var", "A branch with this name already exists", "ad"],
      ["aynı kimlik", { id: "tuzla" }, "Bu kimlikte bir şube zaten var", "A branch with this ID already exists", "kimlik"],
      ["kimlik ayrılmış", { id: "hepsi" }, "Bu kimlik ayrılmış; başka bir kimlik seçin", "This ID is reserved; choose another ID", null],
      ["kimliksiz mağaza", { isTuru: "perakende", sektor: "ev_yasam" }, "Bu şube işletme adı ve fiş başlığı girilmeden açılamaz", "This branch can’t be opened without a business name and a receipt header", "isletme"],
      ["kapalı sektör", { isTuru: "perakende", sektor: "market" }, "Market sektörü henüz açılmadı", "The Grocery sector isn’t open yet", null],
      ["sahipsiz franchise", { sahiplik: "franchise" }, "Franchise sahibinin adını yazın", "Enter the franchise owner’s name", "sahipAdi"],
      ["sahibin e-postası", { sahiplik: "franchise", sahipAdi: "Robin", sahipEposta: "robin" }, "Sahibin e-posta adresi geçersiz", "The owner’s email address isn’t valid", "sahipEposta"],
      ["yöneticinin e-postası", { email: "asil@ornek.com" }, "Bu e-posta başka bir hesapta kayıtlı; şube için ayrı bir adres yazın", "This email belongs to another account; use a separate address for the branch", "eposta"],
      ["tek şubelik özellik", { ozellikler: ["karaoke"] }, "Karaoke Tuzla şubesinde açık; önce oradan kapatın (yalnız bir şubede olabilir)", "Karaoke is on in Tuzla; turn it off there first (only one branch can have it)", "ozellik"],
      ["PIN aynı", { personel: [{ rol: "patron", ad: "Alex", pin: "4821" }, { rol: "kasiyer", ad: "Sam", pin: "4821" }] }, "Üç PIN birbirinden farklı olmalı", "The three PINs must all be different", null],
      ["PIN kısa", { personel: [{ rol: "mudur", ad: "Alex", pin: "48" }] }, "Müdür: PIN 4-6 rakam olmalı", "Manager: the PIN must be 4 to 6 digits", null],
    ];
    const [{ n: once }] = await o.db.execute<{ n: number }>(sql`select count(*)::int as n from branches`);
    for (const [ad, ek, tr, en, alan] of RETLER) {
      const girdi = { ...temel, ...ek };
      assert.deepEqual(await konsolda("tr", () => eylem.createBranch(girdi)), { ok: false, error: tr }, ad);
      assert.deepEqual(await konsolda("en", () => eylem.createBranch(girdi)), { ok: false, error: en }, ad);
      assert.deepEqual([sihirbaz.sunucuHatasiAlani(tr), sihirbaz.sunucuHatasiAlani(en)], [alan, alan], ad);
      assert.deepEqual(turkceKalanlar(en.replace("Tuzla", ""), TURKCE_ASCII), [], ad);
    }
    const [{ n: sonra }] = await o.db.execute<{ n: number }>(sql`select count(*)::int as n from branches`);
    assert.equal(sonra, once, "hiçbir ret şube yazmaz");
    assert.deepEqual(await yazilanlar("en"), {});
  });
});
