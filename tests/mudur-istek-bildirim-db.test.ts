// Yeni onay isteğinin telefon bildirimi müdüre de gider, gerçek Postgres'te (docs/ONAYLAR.md › Bildirimler;
// src/server/staff-requests/push.ts). Gerçek sendPush çalışır; bildirim servisine giden istek yakalanır, gövdesi deneme
// cihazının anahtarıyla açılır.
// - Müdür yalnız karar verebildiği isteği alır (kural kararınki: reviewBranchRefusal, yöneticinin kategorisindeki satır,
//   yöneticiye özel karaoke sayacı isteği): öbür şubenin, şubesi bilinmeyen ve kendi isteği gitmez.
// - "Onay bildirimleri" anahtarı müdürde de geçer (yeni istek ve mağaza belgesi); kendi isteğinin sonucu anahtara bakmaz.
//
// MUDUR_ISTEK_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/mudur-istek-bildirim-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { StaffRequestKind } from "../src/lib/staff-requests";
import * as s from "../src/server/db/schema";
import { denemeCihazi } from "./helpers/push-oku";

const SERVER_URL = process.env.MUDUR_ISTEK_TEST_DATABASE_URL;
const DB_NAME = `lm_mudur_istek_${process.pid}`;
const GUN = "2026-12-16";

type KisiAdi = "asil" | "tuzlaMuduru" | "marinaMuduru" | "nairobiMuduru" | "tuzlali" | "marinali" | "nairobili";
interface Kisi {
  id: number;
  name: string;
  role: "admin" | "manager" | "staff";
  branchId: string | null;
}
interface Gelen {
  cihaz: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  kind: string;
  dil?: string;
}

describe("yeni istek bildirimi müdüre, veritabanında", { skip: !SERVER_URL && "MUDUR_ISTEK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let push: typeof import("../src/server/staff-requests/push");
  let magaza: typeof import("../src/server/notify/magaza-belge-push");
  let kc: typeof import("../src/server/cash-outs/requests");
  let br: typeof import("../src/server/staff-requests/branch");
  const realFetch = globalThis.fetch;
  const kisi = {} as Record<KisiAdi, Kisi>;
  const cihazlar = new Map<string, ReturnType<typeof denemeCihazi>>();
  let gelenler: Gelen[] = [];
  const kategori = { personelin: 0, yoneticinin: 0 };
  let sira = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "mudur-istek-testi-icin-en-az-otuz-iki-karakterlik-anahtar", LADMIN_ANA_ADMIN: "asil@ornek.com" });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const hedef = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
      if (hedef.hostname !== "fcm.googleapis.com") throw new Error(`beklenmeyen istek: ${hedef.hostname}`);
      const cihaz = hedef.pathname.split("/").pop()!;
      gelenler.push({ cihaz, ...cihazlar.get(cihaz)!.oku(init!.body as Uint8Array) });
      return new Response(null, { status: 201 });
    }) as typeof fetch;

    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] });
    const ekle = async (ad: KisiAdi, name: string, role: Kisi["role"], branchId: string | null) => {
      const email = `${ad.toLowerCase()}@ornek.com`;
      const [u] = await db.insert(s.users).values({ email, name, passwordHash: "x", role, branchId }).returning({ id: s.users.id, v: s.users.sessionVersion });
      kisi[ad] = { id: u.id, name, role, branchId };
      const c = denemeCihazi();
      cihazlar.set(ad, c);
      await db.insert(s.pushSubscriptions).values({ userId: u.id, endpoint: `https://fcm.googleapis.com/fcm/send/${ad}`, ...c.abonelik, sessionVersion: u.v });
    };
    await ekle("asil", "Asıl Yönetici", "admin", null);
    await ekle("tuzlaMuduru", "Mert Müdür", "manager", "tuzla");
    await ekle("marinaMuduru", "Meral Müdür", "manager", "marina");
    await ekle("nairobiMuduru", "Omar Manager", "manager", "nairobi");
    await ekle("tuzlali", "Deniz Personel", "staff", "tuzla");
    await ekle("marinali", "Can Personel", "staff", "marina");
    await ekle("nairobili", "Nia Staff", "staff", "nairobi");
    for (const [ad, section, panelGroup] of [["personelin", "mal", "diger"], ["yoneticinin", "personel", "personel"]] as const)
      kategori[ad] = (await db.insert(s.expenseCategories).values({ name: `Deneme ${ad}`, section, panelGroup }).returning({ id: s.expenseCategories.id }))[0].id;
    push = await import("../src/server/staff-requests/push");
    magaza = await import("../src/server/notify/magaza-belge-push");
    kc = await import("../src/server/cash-outs/requests");
    br = await import("../src/server/staff-requests/branch");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    gelenler = [];
    await db.update(s.branches).set({ active: true, deletedAt: null });
    await db.update(s.pushSubscriptions).set({ approvals: true, managerApprovals: true });
    await db.update(s.users).set({ active: true });
    // Aynı kişinin aynı güne iki açık isteği olamaz: testler birbirinin isteğine takılmasın
    await db.delete(s.staffRequests);
  });

  // ---------------------------------------------------------------- Yardımcılar

  const istek = async (kind: StaffRequestKind, subject: string, payload: Record<string, unknown>, o: { kim?: KisiAdi; title?: string; status?: "pending" | "approved" | "rejected"; day?: string | null } = {}) => {
    const kim = kisi[o.kim ?? "tuzlali"];
    const [r] = await db
      .insert(s.staffRequests)
      .values({ kind, subject, day: o.day === undefined ? GUN : o.day, title: o.title ?? "16 Aralık denemesi", payload, message: "gizli neden 1.234,56 ₺", requestedBy: kim.id, requestedByName: kim.name, status: o.status ?? "pending", ...(o.status && o.status !== "pending" ? { reviewedBy: kisi.asil.id, reviewedByName: kisi.asil.name, reviewedAt: new Date() } : {}) })
      .returning({ id: s.staffRequests.id });
    return r.id;
  };
  const kapaliGun = (sube: string, kim?: KisiAdi) => istek("kapali-gun", `gun:${GUN}:${sube}`, { date: GUN, reason: "gizli neden", branchId: sube }, { kim, title: "16 Aralık kapalı gün" });
  /** Kasadan çıkan satır, harcama kaydı verilen kategoride */
  const cikan = async (kategoriId: number, sube = "tuzla") => {
    const [c] = await db.insert(s.cashOuts).values({ branchId: sube, date: GUN, kind: "harcama", amount: 1234.56, store: "Bakkal", description: "süt", createdByName: "Asıl Yönetici" }).returning({ id: s.cashOuts.id });
    await db.insert(s.expenseEntries).values({ branchId: sube, categoryId: kategoriId, cashOutId: c.id, date: GUN, amount: 1234.56, description: "süt" });
    return c.id;
  };
  const satir = { kind: "harcama", amount: 1234.56, store: "Bakkal", description: "süt", receiptDate: null, receiptNo: null, vat: null, docType: "yok", categoryId: null, photoId: null };
  const cikanSil = (cashOutId: number, kategoriId: number, sube = "tuzla") => {
    const at = `${GUN}T12:00:00.000Z`;
    const before = { ...satir, categoryId: kategoriId, updatedAt: at, createdByName: "Asıl Yönetici", expense: { id: 1, categoryId: kategoriId, updatedAt: at } };
    return istek("kasa-cikan", `cikan:${cashOutId}`, { op: "sil", day: GUN, cashOutId, line: null, before, branchId: sube }, { title: "16 Aralık kasadan çıkan silme" });
  };
  const gonder = async (id: number) => {
    gelenler = [];
    const r = await push.sendRequestPush(db, id);
    return { r, kim: gelenler.map((g) => g.cihaz).sort() };
  };
  /** Anahtarın kapalısı: müdürünki kendi sütununda (eylem de böyle yazar: tests/kontrol-bildirim-db.test.ts) */
  const anahtariKapat = (...kimler: KisiAdi[]) => Promise.all(kimler.map((k) => db.update(s.pushSubscriptions).set(kisi[k].role === "manager" ? { managerApprovals: false } : { approvals: false }).where(eq(s.pushSubscriptions.userId, kisi[k].id))));
  /** Nairobi mağazasında onay bekleyen sayım belgesinin bildirimini alan cihazlar */
  const sayimBelgesi = async () => {
    await db.delete(s.magazaStokBelgeleri);
    const [belge] = await db
      .insert(s.magazaStokBelgeleri)
      .values({ branchId: "nairobi", tur: "sayim", durum: "incelemede", surum: 1, kapsam: "tam", acanId: kisi.nairobili.id })
      .returning({ id: s.magazaStokBelgeleri.id });
    gelenler = [];
    await magaza.magazaBelgePush(db, { tur: "sayim", belgeId: belge.id, subeId: "nairobi" });
    return gelenler.map((g) => g.cihaz).sort();
  };

  // ---------------------------------------------------------------- Yeni istek

  test("isteğin şubesinin müdürü alır, öbür müdürler ve personel almaz; metin yöneticininki: tutar ve neden yok", async () => {
    const t = await gonder(await kapaliGun("tuzla"));
    assert.deepEqual(t.kim, ["asil", "tuzlaMuduru"]);
    const [a, m] = ["asil", "tuzlaMuduru"].map((c) => gelenler.find((g) => g.cihaz === c)!);
    assert.deepEqual([m.title, m.body, m.url, m.tag, m.kind], [a.title, a.body, a.url, a.tag, "approvals"]);
    assert.match(m.url, /^\/panel\/onaylar#istek-\d+$/);
    assert.match(m.body, /Deniz Personel/);
    assert.doesNotMatch(JSON.stringify(gelenler), /gizli|1\.234|1234|₺/);
    assert.deepEqual((await gonder(await kapaliGun("marina", "marinali"))).kim, ["asil", "marinaMuduru"]);
  });

  test("mağazanın müdürü kendi mağazasının isteğini kendi dilinde alır, kafelerin müdürü almaz", async () => {
    const n = await gonder(await kapaliGun("nairobi", "nairobili"));
    assert.deepEqual(n.kim, ["asil", "nairobiMuduru"]);
    const [a, m] = ["asil", "nairobiMuduru"].map((c) => gelenler.find((g) => g.cihaz === c)!);
    assert.equal(m.dil, "en");
    assert.equal(a.dil, undefined);
    assert.notEqual(m.title, a.title);
    assert.doesNotMatch(m.title + m.body, /[çğıöşüÇĞİÖŞÜ]/);
    assert.equal(m.tag, a.tag);
  });

  test("müdürün karar veremediği istek ona gitmez: karaoke sayacının silinmesi ve yöneticinin kategorisindeki satır", async () => {
    // Karaoke Tuzla'da: şubesi müdürün şubesi, ama kararı yalnız yönetici verir (reviewKaraokeDeleteRequest)
    const karaoke = await istek("karaoke-sil", "karaoke:1", { sessionId: 1, startsAt: `${GUN}T18:00:00.000Z`, endsAt: `${GUN}T20:00:00.000Z` });
    assert.equal(await br.reviewBranchRefusal(db, kisi.tuzlaMuduru, karaoke), null, "şube kuralı geçer: eleme türünden");
    assert.deepEqual((await gonder(karaoke)).kim, ["asil"]);

    const maas = await cikanSil(await cikan(kategori.yoneticinin), kategori.yoneticinin);
    assert.deepEqual((await gonder(maas)).kim, ["asil"]);
    const mudur = { id: kisi.tuzlaMuduru.id, name: kisi.tuzlaMuduru.name, role: "admin" as const, realRole: "manager" as const };
    const red = (id: number) => kc.reviewCashOutRequestCore(db, mudur, { id, seenVersion: 1, decision: "reject", note: null });
    await assert.rejects(red(maas), /yönetici/i, "çekirdek de müdürü geri çevirir");

    // Karşı sınama: personelin kategorisindeki satırın isteği müdüre gider ve müdür karara bağlar
    const sut = await cikanSil(await cikan(kategori.personelin), kategori.personelin);
    assert.deepEqual((await gonder(sut)).kim, ["asil", "tuzlaMuduru"]);
    assert.equal((await red(sut)).status, "rejected");
    // Ekleme isteğinin satırı yok: müdüre gider
    const ekle = await istek("kasa-cikan", `cikan-yeni:${++sira}`, { op: "ekle", day: GUN, cashOutId: null, line: satir, before: null, branchId: "tuzla" });
    assert.deepEqual((await gonder(ekle)).kim, ["asil", "tuzlaMuduru"]);
  });

  test("yükü okunamayan kasadan çıkan isteği müdüre gitmez (satırın kategorisi bilinmez), yöneticiye gider", async () => {
    const bozuk = await istek("kasa-cikan", `cikan:0:${++sira}`, { op: "sil", branchId: "tuzla" });
    assert.deepEqual((await gonder(bozuk)).kim, ["asil"]);
  });

  test("şubesi bilinmeyen istek hiçbir müdüre gitmez (raporu ya da kaydı silinmiş)", async () => {
    const foto = await istek("foto-kaldir", "foto:9999", { photoId: 9999, photoKind: "kasa-z", reportId: 9999, day: GUN });
    assert.deepEqual((await gonder(foto)).kim, ["asil"]);
    const zayi = await istek("zayi-sil", "zayi:9999", { entryId: 9999, entry: { date: GUN, kind: "zayi", name: "Süt", qty: 1, unit: "adet", reason: null, note: null, createdBy: null, createdByName: "Deniz", createdAt: `${GUN}T10:00:00.000Z` } });
    assert.deepEqual((await gonder(zayi)).kim, ["asil"]);
  });

  test("isteyen müdürün kendisiyse ona gitmez (sonradan müdür olan personel)", async () => {
    assert.deepEqual((await gonder(await kapaliGun("tuzla", "tuzlaMuduru"))).kim, ["asil"]);
  });

  test("şubesi kapanan müdür almaz; şube Silinenler'deyse kimse almaz", async () => {
    const id = await kapaliGun("marina", "marinali");
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "marina"));
    assert.deepEqual((await gonder(id)).kim, ["asil"]);
    await db.update(s.branches).set({ deletedAt: new Date() }).where(eq(s.branches.id, "marina"));
    assert.deepEqual(await gonder(id), { r: null, kim: [] });
  });

  test("bildirim alabilen yönetici yokken müdüre yine gider; ikisi de yoksa gönderilmez", async () => {
    await db.update(s.users).set({ active: false }).where(eq(s.users.role, "admin"));
    const id = await kapaliGun("marina", "marinali");
    assert.deepEqual((await gonder(id)).kim, ["marinaMuduru"]);
    await db.update(s.users).set({ active: false }).where(eq(s.users.role, "manager"));
    assert.deepEqual(await gonder(id), { r: null, kim: [] });
  });

  // ---------------------------------------------------------------- "Onay bildirimleri" anahtarı

  test("müdürün 'Onay bildirimleri' anahtarı yeni istekte ve mağaza belgesinde geçer", async () => {
    await anahtariKapat("tuzlaMuduru", "nairobiMuduru");
    assert.deepEqual((await gonder(await kapaliGun("tuzla"))).kim, ["asil"]);
    assert.deepEqual(await sayimBelgesi(), ["asil"]);
    await db.update(s.pushSubscriptions).set({ managerApprovals: true });
    assert.deepEqual(await sayimBelgesi(), ["asil", "nairobiMuduru"]);
    assert.deepEqual((await gonder(await kapaliGun("tuzla", "marinali"))).kim, ["asil", "tuzlaMuduru"]);
  });

  test("müdürün cihazında önceki rolden ya da önceki kişiden kalmış 'kapalı' onay seçimi onu susturmaz", async () => {
    // Bu sürüme dek anahtar yalnız yöneticide görünürdü: müdürün kaydındaki kapalı değer onun seçimi değildir
    await db.update(s.pushSubscriptions).set({ approvals: false });
    assert.deepEqual((await gonder(await kapaliGun("tuzla"))).kim, ["tuzlaMuduru"], "yönetici kendi seçimiyle susar");
    assert.deepEqual(await sayimBelgesi(), ["nairobiMuduru"]);
  });

  test("kendi isteğinin sonucu müdüre ve personele anahtar kapalıyken de gider; yöneticide anahtara bakar", async () => {
    const sonuc = async (kim: KisiAdi) => {
      const [r] = await db
        .insert(s.staffRequests)
        .values({ kind: "kapali-gun", subject: `gun:${GUN}:tuzla:${++sira}`, day: GUN, title: "16 Aralık kapalı gün", payload: { date: GUN, reason: null, branchId: "tuzla" }, requestedBy: kisi[kim].id, requestedByName: kisi[kim].name, status: "approved", reviewedBy: null, reviewedByName: "Asıl Yönetici", reviewedAt: new Date() })
        .returning({ id: s.staffRequests.id });
      gelenler = [];
      await push.sendDecisionPush(db, r.id);
      return gelenler.map((g) => [g.cihaz, g.kind, g.tag === `istek-${r.id}-sonuc`]);
    };
    await anahtariKapat("asil", "tuzlaMuduru", "tuzlali");
    assert.deepEqual(await sonuc("tuzlaMuduru"), [["tuzlaMuduru", "approvals", true]]);
    assert.deepEqual(await sonuc("tuzlali"), [["tuzlali", "approvals", true]]);
    assert.deepEqual(await sonuc("asil"), []);
    await db.update(s.pushSubscriptions).set({ approvals: true });
    assert.deepEqual(await sonuc("asil"), [["asil", "approvals", true]]);
  });

  test("alıcısız çağrı kişiye özel konularda herkese gitmez", async () => {
    const { sendPush } = await import("../src/server/push/send");
    await db.update(s.pushSubscriptions).set({ checklists: true });
    for (const topic of ["shifts", "decision", "checklists"] as const) assert.deepEqual(await sendPush(topic, { kind: "test", title: "Deneme", body: "", url: "/panel", tag: "deneme" }), { sent: 0, removed: 0, failed: 0 }, topic);
    assert.deepEqual(gelenler, []);
    await db.update(s.pushSubscriptions).set({ checklists: false });
  });
});
