// Yöneticinin şube kapsamı: bildirim kitleleri, sabah özeti, bildirim adresleri, zil, Ayarlar ve işlem geçmişi (docs/ROLLER.md ›
// Şubelerle sınırlı yönetici; docs/BILDIRIMLER.md), gerçek Postgres'te:
// - kitle: onay, vardiya ve defter bildirimi yalnız olayın şubesini gören yöneticiye; haftalık özet kapsamına göre;
// - sabah özeti (K19): yurt dışı şubesinin personel belgesi yalnız firmaya giden e-postada ve o şubenin adresinde; şubeleri açıkça
//   yazılmış adreste yok; sınırlı yöneticinin firma adresi düşer; işletme geneli onun olmayanın e-postasında işletme geneli kalem yok;
// - önizleme kişinin alacağı e-posta; firmaya giden e-postanın önizlemesi, "şimdi gönder", deneme ve ayar kapalı;
// - adresler: yalnız bütün şubeleri onun olan adres görünür, yazılır; boş (bütün şubeler) adres açılmaz;
// - zil, Ayarlar ve işlem geçmişinde öbür şubenin izi, başka işletmenin kişisi yok; bütün şubeleri gören yönetici hepsini görür.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir; e-posta gönderimi taklit.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-bildirim-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, inArray, like } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { ANA_GRUP_ADI, ANA_GRUP_NOTU } from "../src/lib/notify-recipients";
import { addDays, todayTR } from "../src/lib/reminders";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { agacMetni, coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_bildirim_${process.pid}`;
const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");
const PAROLA = randomBytes(12).toString("hex");
const { KAYIT, YAZIM, GENEL, API } = KAPSAM_METINLERI.tr;

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

type Key = "ana" | "genel" | "n" | "t" | "l" | "mudur" | "kenyaMuduru";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager"; branchId: string | null; branchScoped: boolean }> = {
  // Bayrağı açık kalmış asıl yönetici: bayraktan bağımsız kapsamsız (K3)
  ana: { name: "Asıl Kişi", email: ASIL, role: "admin", branchId: null, branchScoped: true },
  genel: { name: "Genel Kişi", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  // Bütün Türk lirası şubeleri (işletme geneli de onun)
  n: { name: "Nehir Kişi", email: "n@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Tek kafe şubesi
  t: { name: "Tek Kişi", email: "t@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Tek yurt dışı şubesi
  l: { name: "Lale Kişi", email: "l@ornek.com", role: "admin", branchId: null, branchScoped: true },
  mudur: { name: "Mert Müdür", email: "mert@ornek.com", role: "manager", branchId: "marina", branchScoped: false },
  kenyaMuduru: { name: "Kamau Müdür", email: "kamau@ornek.com", role: "manager", branchId: "nairobi", branchScoped: false },
};

describe("Yöneticinin şube kapsamı: bildirimler, sabah özeti, zil, Ayarlar", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;
  const adres = {} as Record<"firma" | "acik" | "tuzla" | "nairobi", number>;
  const bugun = todayTR();
  const gun = businessDate();
  const fetchAsil = globalThis.fetch;
  /** Taklit gönderimin aldığı e-postalar */
  let giden: { to: string[]; subject: string; html: string; text: string }[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL, RESEND_API_KEY: "deneme-anahtari" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    istemciKancalari("/panel");
    globalThis.fetch = (async (adresi: unknown, o?: { body?: string }) => {
      const m = JSON.parse(o?.body ?? "{}") as { to?: string | string[]; subject: string; html: string; text: string };
      if (String(adresi).includes("resend.com") && m.to) giden.push({ to: [m.to].flat(), subject: m.subject, html: m.html, text: m.text });
      return new Response(JSON.stringify({ id: "deneme" }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", features: [], active: true });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    for (const k of Object.keys(BASE) as Key[]) ids[k] = (await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id }))[0].id;
    await db.insert(s.userBranchScopes).values([...["online", "tuzla", "marina"].map((branchId) => ({ userId: ids.n, branchId })), { userId: ids.t, branchId: "tuzla" }, { userId: ids.l, branchId: "nairobi" }]);

    // Her şubede 10 gün içinde biten bir personel belgesi, bir ödeme (yurt dışında yok) ve işlem geçmişi satırı
    for (const b of ["tuzla", "marina", "nairobi"] as const) {
      const [p] = await db.insert(s.staff).values({ name: `IZ-${b} personel`, netSalary: 1000, branchId: b }).returning({ id: s.staff.id });
      await db.insert(s.staffDocuments).values({ staffId: p.id, kind: "hijyen", validUntil: addDays(bugun, 10), createdByName: `IZ-${b}` });
      if (b !== "nairobi") await db.insert(s.reminders).values({ title: `IZ-${b} ödeme`, amount: 60, dueDate: bugun, anchorDate: bugun, repeat: "none", branchId: b });
      await db.insert(s.cashReports).values({ date: addDays(gun, -1), branchId: b, zTotal: 100, cash: 100, countedCash: 93, cashDiff: -7, note: `IZ-${b} rapor`, submittedByName: `IZ-${b}`, countedByName: `IZ-${b}`, revision: 1 });
      await db.insert(s.activityLog).values({ userName: b === "nairobi" ? BASE.kenyaMuduru.name : BASE.mudur.name, userId: b === "nairobi" ? ids.kenyaMuduru : ids.mudur, action: "Kasa raporu", detail: `IZ-${b} kaydı`, branchId: b });
    }
    await db.insert(s.reminders).values({ title: "IZ-ortak ödeme", amount: 60, dueDate: bugun, anchorDate: bugun, repeat: "none", branchId: null });
    // Şubesiz kayıtlar: hesap işleri (sağlayıcının) ve kişinin kendi işi
    await db.insert(s.activityLog).values([
      { userName: BASE.genel.name, userId: ids.genel, action: "Kullanıcı eklendi", detail: "IZ-hesap kaydı", branchId: null },
      { userName: BASE.n.name, userId: ids.n, action: "Profil güncellendi", detail: "Nehir'in kendi kaydı", branchId: null },
    ]);
    // Paraşüt hesabının hatası işletme genelinin
    await db.insert(s.parasutSyncRuns).values({ trigger: "cron", status: "error", message: "IZ-ortak eşitleme hatası", finishedAt: new Date() });
    for (const [k, email, branchIds] of [
      ["firma", "firma@ornek.com", []],
      ["acik", "acik@ornek.com", ["tuzla", "marina"]],
      ["tuzla", "tuzla-adres@ornek.com", ["tuzla"]],
      ["nairobi", "nairobi-adres@ornek.com", ["nairobi"]],
    ] as const)
      adres[k] = (await db.insert(s.notificationRecipients).values({ email, branchIds: [...branchIds], active: true }).returning({ id: s.notificationRecipients.id }))[0].id;
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
  });

  after(async () => {
    globalThis.fetch = fetchAsil;
    delete process.env.RESEND_API_KEY;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const signIn = async (k: Key | number, cerez: string | null = null) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, typeof k === "number" ? k : ids[k]));
    await dal.startSession(u);
    if (cerez !== null) jar.set(BRANCH_COOKIE, cerez);
    reqHeaders = new Headers({ "next-action": "test" });
  };
  type Sonuc<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
  const ret = async (p: Promise<unknown>, beklenen: string | RegExp, ne: string) => {
    const r = (await p) as Sonuc;
    assert.equal(r.ok, false, ne);
    if (r.ok) return;
    if (typeof beklenen === "string") assert.equal(r.error, beklenen, ne);
    else assert.match(r.error, beklenen, ne);
    assert.doesNotMatch(r.error, /IZ-|nairobi|marina/i, `${ne}: metin şubeyi söylemez`);
  };
  const gecer = async <T>(p: Promise<Sonuc<T>>, ne: string): Promise<T> => {
    const r = await p;
    assert.ok(r.ok, `${ne}: ${r.ok ? "" : r.error}`);
    return r.data;
  };
  const kapaliEylem = async (fn: () => Promise<unknown>, ne: string) => {
    await assert.rejects(fn, (e: Error & { to?: string }) => e.message === "NEXT_REDIRECT" && e.to === dal.KAPSAM_DISI_YOLU, ne);
  };
  const adresler = async () => new Map((await db.select().from(s.notificationRecipients)).map((r) => [r.email, r]));

  test("kitle: olayın şubesini gören yöneticiler; şubesiz olay işletme geneliyle; asıl yönetici bayrağına bakılmaz", async () => {
    const { yoneticiAlicilari } = await import("../src/server/notify/reachable");
    const kimler = async (sube: string | null, haric?: number) => (await yoneticiAlicilari(db, sube, haric)).map((id) => (Object.keys(ids) as Key[]).find((k) => ids[k] === id)).sort();
    assert.deepEqual(await kimler("tuzla"), ["ana", "genel", "n", "t"]);
    assert.deepEqual(await kimler("marina"), ["ana", "genel", "n"]);
    assert.deepEqual(await kimler("nairobi"), ["ana", "genel", "l"]);
    assert.deepEqual(await kimler(null), ["ana", "genel", "n"]);
    assert.deepEqual(await kimler("tuzla", ids.n), ["ana", "genel", "t"]);
    const { weeklyRecipients } = await import("../src/server/weekly/send");
    assert.deepEqual((await weeklyRecipients()).map((r) => r.email), [ASIL, BASE.genel.email, BASE.n.email]);
    assert.deepEqual((await weeklyRecipients("nairobi")).map((r) => r.email), [ASIL, BASE.genel.email, BASE.l.email]);
  });

  test("haftalık özet: işletme geneli özette yalnız Türk lirası şubelerinin kontrol listeleri; yurt dışı şubesininki kendi özetinde", async () => {
    const { weekInfo } = await import("../src/lib/weekly/core");
    const { collectWeekly, collectForeignWeekly, subeOzetTabani } = await import("../src/server/weekly/collect");
    const { listBranchesTam } = await import("../src/server/branches");
    const { lastFrom } = weekInfo(gun);
    const acik = new Date("2026-01-01T00:00:00Z");
    const sablonlar: number[] = [];
    /** Geçen hafta her gün yapılmayan, ilk günü sorunla işaretlenen liste */
    const liste = async (name: string, branchId: string | null, kopyalar: string[]) => {
      const [t] = await db.insert(s.checklistTemplates).values({ name, branchId, opensAt: "08:00", dueAt: "11:00", activeFrom: acik }).returning({ id: s.checklistTemplates.id });
      sablonlar.push(t.id);
      const [m] = await db.insert(s.checklistItems).values({ templateId: t.id, label: `${name} maddesi`, type: "check" }).returning({ id: s.checklistItems.id });
      for (const b of kopyalar) {
        const [run] = await db
          .insert(s.checklistRuns)
          .values({ templateId: t.id, date: lastFrom, branchId: b, name, opensAt: "08:00", dueAt: "11:00", completedAt: new Date(`${lastFrom}T07:00:00Z`), items: [{ id: m.id, label: `${name} maddesi`, type: "check", section: null, hint: null, required: true, unit: null, min: null, max: null }] as never })
          .returning({ id: s.checklistRuns.id });
        await db.insert(s.checklistAnswers).values({ runId: run.id, itemId: m.id, status: "issue", note: "sorun", answeredByName: "Deneme" });
      }
    };
    const etkin = await db.update(s.checklistTemplates).set({ active: false }).where(eq(s.checklistTemplates.active, true)).returning({ id: s.checklistTemplates.id });
    try {
      await liste("IZ-nairobi listesi", "nairobi", ["nairobi"]);
      const kontrol = async () => (await collectWeekly(new Date(), { budgetMs: 20_000 })).items.filter((i) => i.source === "kontrol");
      assert.deepEqual(await kontrol(), [], "yalnız yurt dışı şubesinin listesi varken madde yok");
      await liste("IZ-tuzla listesi", "tuzla", ["tuzla"]);
      const firma = JSON.stringify(await kontrol());
      assert.match(firma, /IZ-tuzla listesi/);
      assert.doesNotMatch(firma, /nairobi/i);
      // Ortak listenin yurt dışı kopyası da sayılmaz: iki kafe, üç değil
      const tek = await kontrol();
      await liste("Ortak liste", null, []);
      const ortakli = JSON.stringify(await kontrol());
      assert.doesNotMatch(ortakli, /nairobi/i);
      assert.notDeepEqual(ortakli, JSON.stringify(tek));
      assert.match(ortakli, /\b20 /, "ortak liste iki kafede yedişer gün, Tuzla'nın listesi altı gün");
      const nairobi = (await listBranchesTam()).find((b) => b.id === "nairobi")!;
      const kendi = JSON.stringify((await collectForeignWeekly(new Date(), nairobi, await subeOzetTabani("nairobi"), { budgetMs: 20_000 })).items);
      assert.match(kendi, /IZ-nairobi listesi/);
      assert.doesNotMatch(kendi, /IZ-tuzla/);

      // Gönderilen e-posta: bütün Türk lirası şubeleri onun olan sınırlı yöneticinin aldığı özet
      const { sendWeeklySampleTo } = await import("../src/server/weekly/send");
      await signIn("n");
      const me = await tutucu.kisiDeposu.run({}, () => dal.requireUser("sube"));
      giden = [];
      const r = await sendWeeklySampleTo(me, new Date());
      assert.ok(r.ok, r.ok ? "" : r.error);
      const posta = giden.find((g) => g.to.includes(BASE.n.email))!;
      assert.ok(posta);
      assert.doesNotMatch(`${posta.subject}${posta.html}${posta.text}`, /nairobi/i);
    } finally {
      giden = [];
      await db.delete(s.checklistRuns).where(inArray(s.checklistRuns.templateId, sablonlar));
      await db.delete(s.checklistTemplates).where(inArray(s.checklistTemplates.id, sablonlar));
      for (const e of etkin) await db.update(s.checklistTemplates).set({ active: true }).where(eq(s.checklistTemplates.id, e.id));
    }
  });

  test("isteğin sonucu: isteyen sonradan sınırlı yönetici olduysa yalnız kendi şubesinin isteğinin sonucu gider; e-postanın markası şubelerinden", async () => {
    const { sendDecisionPush } = await import("../src/server/staff-requests/push");
    const sonuc = async (kim: Key, sube: string) => {
      const [r] = await db
        .insert(s.staffRequests)
        .values({ kind: "kasa-silme", subject: `gun:2026-11-25:${sube}`, day: "2026-11-25", title: "25 Kasım kasa raporunun silinmesi", payload: {}, status: "approved", requestedBy: ids[kim], requestedByName: BASE[kim].name, reviewedBy: ids.ana })
        .returning({ id: s.staffRequests.id });
      const p = await sendDecisionPush(db, r.id);
      await db.delete(s.staffRequests).where(eq(s.staffRequests.id, r.id));
      return p !== null;
    };
    assert.deepEqual([await sonuc("t", "tuzla"), await sonuc("t", "marina"), await sonuc("n", "marina"), await sonuc("genel", "marina")], [true, false, true, true]);
    const { hesapMarkasi } = await import("../src/server/notify/hesap-markasi");
    assert.deepEqual([await hesapMarkasi(ids.l, db), await hesapMarkasi(ids.n, db), await hesapMarkasi(ids.genel, db), await hesapMarkasi(ids.ana, db)], ["asil", "laffogato", "laffogato", "laffogato"]);
  });

  test("asistanın önerisi sınırlı yöneticiye kapalı: iki düğmenin eylemi de", async () => {
    const oneri = await import("../src/server/actions/asistan-onerisi");
    await signIn("n");
    await kapaliEylem(() => oneri.asistanOnerisiniAc({}), "kartı aç");
    await kapaliEylem(() => oneri.asistanOnerisiniKapat({}), "kapat");
  });

  test("yazılı asistan kafesi olan sınırlı yöneticiye açık; yalnız yurt dışı mağazası olana kapalı: hesabı sınırlanmadan önce açılmış kart da onaylanamaz, kayıt değişmez", async () => {
    const { liveAssistantDeps } = await import("../src/server/ai/assistant/service");
    const { planOp } = await import("../src/server/assistant-ops/plan");
    const kartlar = await import("../src/server/actions/assistant-ops");
    const [r] = await db.insert(s.reminders).values({ title: "Kart denemesi", amount: 60, dueDate: addDays(bugun, 20), anchorDate: addDays(bugun, 20), repeat: "none", branchId: "tuzla" }).returning();
    const kart = await planOp({ id: ids.l, role: "admin", branchId: null }, "hatirlatici_kapat", { hatirlatici: "Kart denemesi" }, { scope: "tuzla" });
    const user = () => tutucu.kisiDeposu.run({}, () => liveAssistantDeps.user());
    await signIn("l");
    assert.equal(await user(), null);
    for (const [ne, fn] of [["onayla", () => kartlar.confirmAssistantOp(kart.id)], ["vazgeç", () => kartlar.cancelAssistantOp(kart.id)], ["oku", () => kartlar.readAssistantOp(kart.id)], ["geri al", () => kartlar.undoAssistantOp(kart.id, true)]] as const) {
      const r = await fn();
      assert.deepEqual([r.status, r.message], ["refused", sinirMetin.tr.kapali], ne);
    }
    assert.deepEqual((await db.select().from(s.reminders).where(eq(s.reminders.id, r.id)))[0], r);
    assert.equal((await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, kart.id)))[0].status, "pending");
    for (const kisi of ["genel", "n", "t"] as const) {
      await signIn(kisi);
      assert.deepEqual(await user(), { id: ids[kisi], role: "admin" });
    }
    await db.delete(s.assistantOps).where(eq(s.assistantOps.id, kart.id));
    await db.delete(s.reminders).where(eq(s.reminders.id, r.id));
  });

  test("özellik bildiriminin kitlesi: sınırlı yönetici yalnız özelliği açık şubesi varsa", async () => {
    const { featureAudienceIds } = await import("../src/server/branches");
    const yemek = await featureAudienceIds("yemek_karti");
    assert.ok(yemek.includes(ids.n) && yemek.includes(ids.genel));
    assert.ok(!yemek.includes(ids.l), "yurt dışı mağazasının yöneticisi almaz");
  });

  test("adresler: sınırlı yönetici yalnız kendi adreslerini görür ve yazar; firmanın ve başka şubenin adresi ona kapalı", async () => {
    const r = await import("../src/server/actions/reminders");
    const { loadRecipientsInScope } = await import("../src/server/notify/recipients");
    const gorur = async (k: Key, cerez: string | null = null) => {
      await signIn(k, cerez);
      return tutucu.kisiDeposu.run({}, async () => {
        await dal.requireUser("sube");
        const { currentBranchScope } = await import("../src/server/branch-scope");
        return (await loadRecipientsInScope(db, await currentBranchScope())).map((x) => x.email);
      });
    };
    assert.deepEqual(await gorur("n"), ["acik@ornek.com", "tuzla-adres@ornek.com"]);
    assert.deepEqual(await gorur("t"), ["tuzla-adres@ornek.com"]);
    assert.deepEqual(await gorur("l"), ["nairobi-adres@ornek.com"]);
    assert.equal((await gorur("genel")).length, 4);

    await signIn("n");
    await ret(r.setRecipientActive(adres.firma, false), GENEL, "firmanın adresi");
    await ret(r.deleteRecipient(adres.nairobi), KAYIT, "başka işletmenin adresi");
    await ret(r.setRecipientBranches(adres.acik, []), GENEL, "adres bütün şubelere açılmaz");
    await ret(r.setRecipientBranches(adres.acik, ["nairobi"]), YAZIM, "öbür şubeye bağlanmaz");
    await ret(r.addRecipient("firma@ornek.com", null), /bu listeye eklenemiyor/, "listedeki adresin varlığı nedeniyle söylenmez");
    await ret(r.addRecipient(BASE.kenyaMuduru.email, null), /bu listeye eklenemiyor/, "başka işletmenin hesabı olduğu söylenmez");
    await gecer(r.addRecipient("yeni@ornek.com", "Yeni"), "kendi adresi");
    assert.deepEqual((await adresler()).get("yeni@ornek.com")!.branchIds, ["tuzla", "marina"], "yeni adres kendi şubelerine bağlı doğar");
    await gecer(r.setRecipientBranches((await adresler()).get("yeni@ornek.com")!.id, ["marina"]), "daraltır");
    await gecer(r.deleteRecipient((await adresler()).get("yeni@ornek.com")!.id), "siler");
    for (const [ad, fn] of [
      ["ayar", () => r.saveNotificationSettings({ emailEnabled: false, from: null, invoiceDaysBefore: 1, invoiceTermDays: 1 })],
      ["deneme", () => r.sendTestNotification()],
      ["şimdi gönder", () => r.runDigestNow()],
    ] as const)
      await kapaliEylem(fn, ad);
    const h = await import("../src/server/actions/weekly");
    await kapaliEylem(() => h.saveWeeklyEnabled(false), "haftalık özet ayarı");
    assert.equal((await adresler()).size, 4);
    assert.equal(giden.length, 0);
  });

  test("kasa raporu alıcısı: sınırlı yöneticiye adresin hesabı ve türü söylenmez, metin hep aynı; genel yönetici nedenini görür", async () => {
    const rapor = await import("../src/server/actions/cash-report");
    const [pasif] = await db.insert(s.users).values({ name: "Pasif Kişi", email: "pasif@ornek.com", role: "admin", active: false, passwordHash: "x" }).returning({ id: s.users.id });
    try {
      const yaz = (email: string) => rapor.updateCashSettings({ branchId: "tuzla", recipients: email, emailEnabled: true });
      for (const k of ["t", "n"] as const) {
        await signIn(k);
        for (const email of [BASE.kenyaMuduru.email, BASE.l.email, BASE.mudur.email, "pasif@ornek.com"]) assert.deepEqual(await yaz(email), { ok: false, error: `${email} bu listeye eklenemiyor. Gerekirse asıl yöneticiye başvurun.` }, `${k} ${email}`);
      }
      await signIn("genel");
      const r = await yaz(BASE.mudur.email);
      assert.match(r.ok ? "" : r.error, /müdür hesabının adresi/);
    } finally {
      await db.delete(s.users).where(eq(s.users.id, pasif.id));
    }
  });

  test("genel yönetici: yurt dışı kasa varken Türk lirası şubelerinin hepsi açık listeyle kalır; sınırlı yöneticinin adresi kendi şubeleriyle eklenir", async () => {
    const r = await import("../src/server/actions/reminders");
    await signIn("genel");
    await gecer(r.setRecipientBranches(adres.acik, ["tuzla", "marina"]), "seçilir");
    assert.deepEqual((await adresler()).get("acik@ornek.com")!.branchIds, ["tuzla", "marina"], "boş listeye (firmaya giden) dönmez");
    await gecer(r.addRecipient(BASE.t.email, null), "sınırlı yöneticinin adresi");
    const t = (await adresler()).get(BASE.t.email)!;
    assert.deepEqual(t.branchIds, ["tuzla"]);
    await ret(r.setRecipientBranches(t.id, []), /yalnız kendi şubelerinin e-postası gider/, "firmaya giden e-posta ona bağlanmaz");
    await gecer(r.addRecipient(BASE.n.email, null), "işletme geneli onun olanın adresi");
    assert.deepEqual((await adresler()).get(BASE.n.email)!.branchIds, ["tuzla", "marina"]);
    await gecer(r.addRecipient("duz@ornek.com", null), "hesapsız adres");
    assert.deepEqual((await adresler()).get("duz@ornek.com")!.branchIds, [], "hesapsız adres bugünkü gibi bütün şubeler");
    await gecer(r.deleteRecipient((await adresler()).get("duz@ornek.com")!.id), "siler");
  });

  test("önizleme: sınırlı yönetici yalnız alacağı e-postayı görür; firmaya giden e-posta hiç", async () => {
    const r = await import("../src/server/actions/reminders");
    await signIn("n", ALL_BRANCHES);
    const ana = await gecer(r.previewDigest(), "Tümü");
    assert.equal(ana.group, ANA_GRUP_ADI);
    assert.match(ana.html, /IZ-tuzla personel/);
    assert.match(ana.html, /IZ-ortak ödeme/, "işletme geneli kalem bu grupta");
    assert.match(ana.html, new RegExp(ANA_GRUP_NOTU.slice(0, 40)));
    assert.doesNotMatch(ana.html, /nairobi/i);
    await signIn("n", "tuzla");
    const tek = await gecer(r.previewDigest(), "tek şube");
    assert.equal(tek.group, "Tuzla");
    assert.doesNotMatch(tek.html, /IZ-marina|IZ-nairobi|IZ-ortak ödeme/);
    await signIn("t");
    const t = await gecer(r.previewDigest(), "tek şubeli");
    assert.equal(t.group, "Tuzla");
    assert.match(t.html, /IZ-tuzla ödeme/);
    assert.doesNotMatch(t.html, /IZ-marina|IZ-nairobi|IZ-ortak/);
    await signIn("l");
    const l = await gecer(r.previewDigest(), "yurt dışı");
    assert.match(l.html, /IZ-nairobi personel/);
    assert.doesNotMatch(l.html, /IZ-tuzla|IZ-marina|IZ-ortak/);
    await signIn("genel", ALL_BRANCHES);
    const g = await gecer(r.previewDigest(), "genel");
    assert.equal(g.group, null);
    assert.match(g.html, /IZ-nairobi personel/, "firmaya giden e-posta bugünkü gibi");
    // Haftalık özet: işletme geneli yalnız o da onunsa
    const h = await import("../src/server/actions/weekly");
    await signIn("t");
    await ret(h.previewWeekly(), API, "işletme geneli özet");
    await kapaliEylem(() => h.sendWeeklySample(), "örnek");
    await signIn("l");
    const hl = await gecer(h.previewWeekly(), "yurt dışı şubesinin özeti");
    assert.doesNotMatch(hl.html, /IZ-tuzla|IZ-marina|Marina/);
  });

  test("sabah e-postası: yurt dışı şubesinin belgesi yalnız firmaya giden e-postada ve o şubenin adresinde; kapsam dışı adres düşer", async () => {
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { blockedRecipientsNow } = await import("../src/server/notify/recipients");
    // l'nin adresi firmaya giden listede (hesap sonradan sınırlanmış gibi)
    await db.insert(s.notificationRecipients).values({ email: BASE.l.email, branchIds: [], active: true });
    assert.deepEqual((await blockedRecipientsNow(db)).digest, [{ email: BASE.l.email, reason: "kapsamli" }]);
    giden = [];
    const r = await runReminderDigest("cron");
    assert.equal(r.status, "sent");
    const metni = (email: string) => giden.filter((m) => m.to.includes(email)).map((m) => `${m.subject}\n${m.text}\n${m.html}`);
    const [firma] = metni("firma@ornek.com");
    assert.match(firma, /IZ-nairobi personel/);
    assert.match(firma, /IZ-marina personel/);
    for (const e of ["acik@ornek.com", BASE.n.email]) {
      const [m, ...baska] = metni(e);
      assert.equal(baska.length, 0, `${e}: tek e-posta`);
      assert.match(m, /IZ-tuzla personel/, e);
      assert.match(m, /IZ-marina personel/, e);
      assert.match(m, /IZ-ortak ödeme/, e);
      assert.doesNotMatch(m, /nairobi/i, e);
    }
    const [tuzla] = metni("tuzla-adres@ornek.com");
    assert.doesNotMatch(tuzla, /IZ-marina|IZ-nairobi|IZ-ortak ödeme/);
    assert.match(firma, /IZ-ortak eşitleme hatası/);
    assert.match(tuzla.replace(/IZ-ortak eşitleme hatası/g, ""), /Tuzla ve işletme geneli/, "hesapsız adres bugünkü gibi");
    const [t] = metni(BASE.t.email);
    assert.match(t, /Yalnız Tuzla: işletme geneli kayıtlar/);
    assert.match(t, /IZ-tuzla ödeme/);
    assert.doesNotMatch(t, /IZ-marina|IZ-nairobi|IZ-ortak/);
    const [nairobi] = metni("nairobi-adres@ornek.com");
    assert.match(nairobi, /IZ-nairobi personel/);
    assert.doesNotMatch(nairobi, /IZ-tuzla|IZ-marina|IZ-ortak/);
    assert.deepEqual(metni(BASE.l.email), [], "firmaya giden e-posta sınırlı yöneticiye gitmez");
    await db.delete(s.notificationRecipients).where(eq(s.notificationRecipients.email, BASE.l.email));
  });

  test("sınırlı yöneticinin eklediği hesapsız adres: yalnız onun şubelerinin e-postası; işletme geneli bölümler ve sistem uyarısı gitmez", async () => {
    const r = await import("../src/server/actions/reminders");
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { sendSystemEmail } = await import("../src/server/jobs/alerts");
    // İki kafesi var, online kanalı yok: işletme geneli onun değil (yurt dışı kasa varken de)
    const [iki] = await db.insert(s.users).values({ name: "İpek Kişi", email: "iki@ornek.com", role: "admin", branchId: null, branchScoped: true, passwordHash: "x" }).returning({ id: s.users.id });
    await db.insert(s.userBranchScopes).values(["tuzla", "marina"].map((branchId) => ({ userId: iki.id, branchId })));
    const yeni = async (e: string) => (await adresler()).get(e)!;
    const eklenen = ["ek-tuzla@ornek.com", "ek-iki@ornek.com", "iki@ornek.com", "ek-ana@ornek.com", "ek-acik@ornek.com"];
    await signIn("t");
    await gecer(r.addRecipient("ek-tuzla@ornek.com", null), "tek şubeli");
    await signIn(iki.id, ALL_BRANCHES);
    await gecer(r.addRecipient("ek-iki@ornek.com", null), "iki kafeli");
    await gecer(r.addRecipient("iki@ornek.com", null), "kendi hesabının adresi");
    assert.deepEqual((await yeni("ek-iki@ornek.com")).branchIds, ["tuzla", "marina"]);
    const onizleme = await gecer(r.previewDigest(), "iki kafenin önizlemesi");
    assert.match(onizleme.html, /IZ-marina ödeme/);
    assert.doesNotMatch(onizleme.html, /IZ-ortak|IZ-nairobi/);
    await signIn("n");
    await gecer(r.addRecipient("ek-ana@ornek.com", null), "işletme geneli onun olan");
    // Bütün şubeleri gören yöneticinin şubeye bağladığı adres bugünkü gibi; duraklatıp açmak da değiştirmez
    await signIn("genel");
    await gecer(r.addRecipient("ek-acik@ornek.com", null), "genel");
    const acikId = (await yeni("ek-acik@ornek.com")).id;
    await gecer(r.setRecipientBranches(acikId, ["marina"]), "genel bağlar");
    for (const on of [false, true]) await gecer(r.setRecipientActive(acikId, on), "genel duraklatır, açar");

    const gonder = async () => {
      await db.delete(s.notificationLog);
      giden = [];
      assert.equal((await runReminderDigest("cron")).status, "sent");
      return (email: string) => giden.filter((m) => m.to.includes(email)).map((m) => `${m.subject}\n${m.text}\n${m.html}`);
    };
    let metni = await gonder();
    for (const [e, sube] of [["ek-tuzla@ornek.com", /IZ-tuzla ödeme/], ["ek-iki@ornek.com", /IZ-marina ödeme/], ["iki@ornek.com", /IZ-marina ödeme/]] as const) {
      const [m, ...baska] = metni(e);
      assert.equal(baska.length, 0, `${e}: tek e-posta`);
      assert.match(m, sube, e);
      assert.match(m, /işletme geneli kayıtlar \(ortak ödemeler/, `${e}: kapsam notu`);
      assert.doesNotMatch(m, /IZ-ortak|IZ-nairobi/, `${e}: işletme geneli yok`);
    }
    assert.match(metni("ek-ana@ornek.com")[0], /IZ-ortak ödeme/, "işletme geneli onun olan yöneticinin adresi");
    assert.match(metni("ek-acik@ornek.com")[0], /IZ-ortak eşitleme hatası/, "genel yöneticinin bağladığı adres bugünkü gibi");

    // Sistem uyarısı bütün işletmenin: sınırlı yöneticinin eklediği adrese gitmez, öbür adresler bugünkü gibi
    const ortam = { VERCEL_ENV: process.env.VERCEL_ENV, NODE_ENV: process.env.NODE_ENV };
    Object.assign(process.env, { VERCEL_ENV: "production" });
    try {
      giden = [];
      assert.equal(await sendSystemEmail([{ key: "deneme:1", title: "Deneme uyarısı", body: "Ayrıntı" }]), "sent");
    } finally {
      for (const [k, v] of Object.entries(ortam)) if (v === undefined) delete (process.env as Record<string, string | undefined>)[k];
    }
    const uyari = giden.flatMap((m) => m.to);
    for (const e of ["ek-tuzla@ornek.com", "ek-iki@ornek.com", "iki@ornek.com"]) assert.ok(!uyari.includes(e), `${e}: sistem uyarısı gitmez`);
    for (const e of ["firma@ornek.com", "ek-ana@ornek.com", "ek-acik@ornek.com", "tuzla-adres@ornek.com"]) assert.ok(uyari.includes(e), `${e}: sistem uyarısı bugünkü gibi`);

    // Şubesini seçmek ve yeniden açmak da aynı kural; genel yönetici şubelerini yeniden seçerse adres genel kurala döner
    await signIn(iki.id);
    await gecer(r.setRecipientBranches(acikId, ["tuzla"]), "sınırlı yönetici bağlar");
    await gecer(r.setRecipientActive(adres.tuzla, false), "duraklatır");
    await gecer(r.setRecipientActive(adres.tuzla, true), "yeniden açar");
    metni = await gonder();
    for (const e of ["ek-acik@ornek.com", "tuzla-adres@ornek.com"]) assert.doesNotMatch(metni(e)[0], /IZ-ortak|IZ-marina/, e);
    await signIn("genel");
    await gecer(r.setRecipientBranches(adres.tuzla, ["tuzla"]), "genel yeniden seçer");
    metni = await gonder();
    assert.match(metni("tuzla-adres@ornek.com")[0], /IZ-ortak eşitleme hatası/);

    for (const e of eklenen) await db.delete(s.notificationRecipients).where(eq(s.notificationRecipients.email, e));
    // Eylemlerin geçmiş satırları sonraki testlerin saydığı kişi ve kayıtlara karışmasın
    await db.delete(s.activityLog).where(like(s.activityLog.action, "Bildirim adresi%"));
    await db.delete(s.users).where(eq(s.users.id, iki.id));
  });

  test("zil: sınırlı yöneticide yalnız kendi şubelerinin satırları; genel yöneticide hepsi", async () => {
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const zil = async (k: Key, cerez: string | null = null) => {
      await signIn(k, cerez);
      const rows = await loadPanelNotifications();
      return { rows, metin: JSON.stringify(rows) };
    };
    const n = await zil("n");
    assert.match(n.metin, /Tuzla/);
    assert.match(n.metin, /IZ-marina ödeme/);
    assert.match(n.metin, /2 personel belgesi 30 gün içinde bitiyor/, "kendi şubelerinin belgeleri");
    assert.doesNotMatch(n.metin, /nairobi/i);
    assert.doesNotMatch(n.metin, /yüklenemedi/);
    const t = await zil("t");
    assert.match(t.metin, /IZ-tuzla/);
    assert.doesNotMatch(t.metin, /marina|nairobi|IZ-ortak/i);
    assert.doesNotMatch(t.metin, /yüklenemedi/);
    const l = await zil("l");
    // Personel belgeleri ekranı o para biriminde kapalı: satırı da yok (bütün şubeleri gören yöneticinin kuralıyla aynı)
    assert.match(l.metin, /IZ-nairobi rapor/);
    assert.doesNotMatch(l.metin, /tuzla|marina|IZ-ortak/i);
    assert.doesNotMatch(l.metin, /yüklenemedi/);
    for (const z of [n, t, l]) assert.ok(z.rows.every((r) => !/#(isler|hatalar|donem|veritabani|yedek)/.test(r.href)), "sistem bölümüne giden satır yok");
    // Bütün şubeleri gören yönetici: seçtiği şubenin satırları bugünkü gibi
    const g = await zil("genel", "nairobi");
    assert.match(g.metin, /IZ-nairobi rapor/);
    const tumu = (await zil("genel", ALL_BRANCHES)).metin;
    assert.match(tumu, /IZ-tuzla ödeme/);
    assert.match(tumu, /personel belgesi 30 gün içinde bitiyor/, "bütün şubeleri gören yöneticide de belge satırı");
  });

  test("Ayarlar: işletme geneli onun değilse yalnız kendi kartları; sistem bölümleri hiç; öbür şubenin izi yok", async () => {
    const Sayfa = ((await import("../src/app/panel/ayarlar/page")) as { default: () => unknown }).default;
    const agac = async (k: Key) => {
      await signIn(k);
      reqHeaders = new Headers();
      return tutucu.kisiDeposu.run({}, async () => agacMetni(await coz(Sayfa())));
    };
    const n = await agac("n");
    assert.match(n, /IZ-marina kaydı/);
    assert.match(n, /Nehir'in kendi kaydı/, "kendi şubesiz kaydı");
    assert.doesNotMatch(n, /IZ-hesap|genel@ornek\.com|Genel Kişi/, "başkasının şubesiz kaydı ve kişileri yok");
    assert.doesNotMatch(n, /nairobi|kamau/i);
    assert.match(n, /"monthValues":/, "işletme geneli onun: oranlar ve ölçüler");
    const t = await agac("t");
    assert.match(t, /IZ-tuzla kaydı/);
    assert.doesNotMatch(t, /IZ-marina|IZ-hesap|nairobi|kamau|genel@ornek\.com/i);
    assert.doesNotMatch(t, /"monthValues":|"effectiveMonths":|"categories":/, "oranlar ve kategoriler çizilmez, okunmaz");
    for (const b of ["acilis-oncesi", "site", "fatura-kategorileri", "hammadde-kategorileri"]) assert.doesNotMatch(t, new RegExp(`"id":"${b}","icon"`), b);
    for (const a of [n, t]) for (const b of ["isler", "hatalar", "donem", "veritabani", "foto"]) assert.doesNotMatch(a, new RegExp(`"id":"${b}","icon"`), b);
    const g = await agac("genel");
    assert.match(g, /IZ-nairobi kaydı/);
    assert.match(g, /IZ-hesap kaydı/);
  });

  test("daha eski kayıtlar: kapsam ve kişi seçenekleri karttakiyle aynı", async () => {
    const { eskiIslemKayitlari } = await import("../src/server/actions/islem-gecmisi");
    const oku = async (k: Key) => {
      await signIn(k);
      const r = await gecer(eskiIslemKayitlari({ aralik: "ozel", bas: addDays(bugun, -2), bit: addDays(bugun, 1) }), k);
      return { detay: r.kayitlar.map((x) => x.detail ?? ""), kisiler: JSON.stringify(r.kisiler) };
    };
    const n = await oku("n");
    assert.ok(n.detay.some((d) => d.includes("IZ-tuzla")) && n.detay.some((d) => d.includes("Nehir'in")));
    assert.ok(!n.detay.some((d) => /IZ-nairobi|IZ-hesap/.test(d)));
    assert.doesNotMatch(n.kisiler, /Kamau|Lale|Tek Kişi/);
    const t = await oku("t");
    assert.ok(t.detay.some((d) => d.includes("IZ-tuzla")) && !t.detay.some((d) => /IZ-marina|IZ-nairobi|IZ-hesap/.test(d)));
    const g = await oku("genel");
    assert.ok(g.detay.some((d) => d.includes("IZ-nairobi")) && g.detay.some((d) => d.includes("IZ-hesap")));
    assert.match(g.kisiler, /Kamau/);
  });

  test("ayarlar: oran yazmak işletme geneliyle; tek şubeli yöneticiye kapalı", async () => {
    const a = await import("../src/server/actions/settings");
    await signIn("t");
    await kapaliEylem(() => a.saveSettings({ potGr: 61 }), "tek şubeli");
    await signIn("l");
    await kapaliEylem(() => a.saveSettings({ potGr: 61 }), "yurt dışı");
    await signIn("n");
    await gecer(a.saveSettings({ potGr: 61 }), "işletme geneli onun");
    const e = await import("../src/server/actions/error-log");
    await kapaliEylem(() => e.resolveErrorEntry(1), "hata kaydı");
  });
});
