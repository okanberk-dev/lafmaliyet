// Asistanın onay kartlarının veritabanı testlerinin ortak tezgâhı (docs/ASISTAN-ISLEMLER.md): kendi geçici veritabanı,
// taklit oturum ve next/cache, duran saat; kart aç, onayla, geri al yardımcıları ve her kartın geçmesi gereken beş ortak test.
// Kartın kendi kayıtlarını ve okunan tabloları test dosyası verir.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, mock, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../../src/lib/assistant/ask";
import type { OpAracAdi, OpName } from "../../src/lib/assistant/op-specs";
import { QUESTION_MARK } from "../../src/lib/assistant/question";
import { lineText, OP_UNDO_MS, type OnayIstegi, type OpCard, type OpOutcome, type OpVerify } from "../../src/lib/assistant/ops";
import { DEFAULT_BRANCHES } from "../../src/lib/branches";
import type { Dil } from "../../src/lib/dil";
import { ToolInputError } from "../../src/lib/mcp/answers/common";
import { type Capability, can } from "../../src/lib/roles";
import { type YuzeySinifi, yuzeyAcik } from "../../src/lib/yonetici-kapsami";
import * as s from "../../src/server/db/schema";
import { ikiOnayli } from "./asistan-onay";
import { dalCapabilities } from "./dal-stub";

export type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId?: string | null; subeKapsami?: string[]; anaIsletme?: boolean };
type Olay = () => Promise<unknown>;
type Tablolar = Record<string, unknown>;

export interface Vaka {
  kur: Olay;
  arac: OpAracAdi;
  girdi: Record<string, unknown>;
  baslik: string;
  satirlar: string[];
  /** Onaydan sonra kartta yazan ileti */
  sonuc: string;
  /** Kart açıkken olursa hiçbir şey yazılmaz; `yalnizOnce`: yalnız onayın bayatlık denetimi görür, yazımla yarışmaz */
  bayat: [ad: string, olay: Olay, yalnizOnce?: true][];
  /** Geri al'ı reddettiren sonraki değişiklikler; geri alınamayan kartta null */
  sonradan: [ad: string, olay: Olay][] | null;
  /** İşlem geçmişinin satırı; bilerek yazmayan eylemde null */
  gecmis: RegExp | null;
  en: RegExp;
  /** Müdüre de açık (yalnız kendi şubesinde) */
  mudur?: true;
  /**
   * Eylemi şubelerle sınırlı yöneticiye de açık (kendi şubesinde, ekranından): onu kartta onay düğmesinin kapısı durdurur
   * (src/server/actions/assistant-ops.ts), burada denenmez
   */
  subelik?: true;
  /** Türk lirası olmayan şubede de açık (para dışı kart) */
  yabancidaAcik?: true;
  /** Geri al birebir eski hâli değil bunu bırakır (yeni bulgu silinmez, çözüldü olur) */
  geriSonrasi?: (once: Tablolar, simdi: Tablolar) => void;
}

export function kartTezgahi(o: { ad: string; url: string | undefined; now: string; bosalt: string; tablolar: () => Promise<Tablolar>; tohum?: () => Promise<unknown> }) {
  const DB_NAME = `lm_${o.ad}_${process.pid}`;
  let admin: postgres.Sql;
  let plan: typeof import("../../src/server/assistant-ops/plan");
  let confirm: typeof import("../../src/server/assistant-ops/confirm");
  const ali: Kisi = { id: 0, name: "Ali Yönetici", role: "admin" };
  const mert: Kisi = { id: 0, name: "Mert Müdür", role: "manager", branchId: "tuzla" };
  const ayse: Kisi = { id: 0, name: "Ayşe", role: "staff", branchId: "tuzla" };
  const t = { me: ali, db: undefined as unknown as import("../../src/server/db").DB };
  const realFetch = globalThis.fetch;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(o.now) });
    admin = postgres(o.url!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(o.url!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-kart-tezgahi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const k of ["LAFFOGATO_URL", "KARAOKE_SYNC_SECRET", "RESEND_API_KEY"]) delete process.env[k];
    // Kartların hiçbiri dışarı istek göndermez
    globalThis.fetch = (async (input: string | URL | Request) => {
      throw new Error(`beklenmeyen istek: ${String(input instanceof Request ? input.url : input)}`);
    }) as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const oturum = async () => ({ ...t.me, branchId: t.me.branchId ?? null });
    // dal.ts'in kapsam kapısı: şubelerle sınırlı yönetici sınıfsız yüzeye giremez
    const kapsam = async (sinif?: YuzeySinifi) => {
      if (!yuzeyAcik({ ...t.me, subeKapsami: t.me.subeKapsami ?? null, anaIsletme: t.me.anaIsletme ?? true }, sinif)) throw new Error("NEXT_REDIRECT kapsam dışı");
      return oturum();
    };
    stub(require.resolve("../../src/server/auth/dal"), {
      requireAdmin: async (sinif?: YuzeySinifi) => {
        if (t.me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
        return kapsam(sinif);
      },
      requireUser: kapsam,
      getCurrentUser: oturum,
      ...dalCapabilities(oturum),
      requireCan: async (cap: Capability, sinif?: YuzeySinifi) => {
        if (!can(t.me.role, cap)) throw new Error(`NEXT_REDIRECT yetkisiz (${cap})`);
        return kapsam(sinif);
      },
    });
    t.db = (await import("../../src/server/db")).getDb();
    await migrate(t.db, { migrationsFolder: "drizzle" });
    await t.db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    await t.db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "kafe", sortOrder: 9 },
      { id: "eskisube", name: "Eski Şube", kind: "fiziksel", posSource: "asilpos", active: false, sortOrder: 10 },
    ]);
    for (const [eposta, k] of [["ali", ali], ["mert", mert], ["ayse", ayse]] as const) {
      const [u] = await t.db.insert(s.users).values({ email: `${eposta}@test.local`, name: k.name, passwordHash: "x", role: k.role, branchId: k.branchId ?? null }).returning({ id: s.users.id });
      k.id = u.id;
    }
    await o.tohum?.();
    plan = await import("../../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../../src/server/assistant-ops/confirm"));
  });

  after(async () => {
    mock.timers.reset();
    globalThis.fetch = realFetch;
    await t.db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const saat = (ms = 0) => mock.timers.setTime(Date.parse(o.now) + ms);
  const temizle = async () => {
    await t.db.execute(sql.raw(`truncate ${o.bosalt}, assistant_ops, activity_log, integration_state restart identity cascade`));
  };
  beforeEach(async () => {
    t.me = ali;
    saat();
    await temizle();
  });

  /** `soz`: kişinin o anki sözü, verilmezse kart en az bir kez sorar; `oncesi`: asistanın seçenekli soruyla yanıtladığı önceki sözleri */
  const ac = (arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil; soz?: string; oncesi?: readonly string[] } = {}): Promise<OpCard> =>
    plan.planOp((x.kim ?? t.me) as never, arac, girdi, { scope: x.kapsam ?? "tuzla", dil: x.dil, ...(x.soz ? { temiz: true, turns: [...(x.oncesi ?? []).flatMap((soz) => [{ role: "user" as const, text: soz }, { role: "assistant" as const, text: QUESTION_MARK }]), { role: "user", text: x.soz }] } : {}) });
  const onayla = (kart: OpCard, x: { dil?: Dil; istek?: OnayIstegi } = {}): Promise<OpOutcome> => confirm.confirmOp(t.me as never, kart.id, undefined, (kart.confirmAmounts ?? []).map((a) => String(a.amount).replace(".", ",")), x.dil, x.istek);
  const geriAl = (kart: OpCard, x: { dil?: Dil } = {}): Promise<OpOutcome> => confirm.undoOp(t.me as never, kart.id, undefined, true, x.dil);
  /** Onayın bayatlık denetiminden sonra, yazımdan önce `olay` olur (başka sekme, başka kişi) */
  async function aradaBuOlurken(ad: OpName, olay: Olay, kart: OpCard): Promise<OpOutcome> {
    const { PREVIEWS } = await import("../../src/server/assistant-ops/preview");
    const kapi = PREVIEWS[ad] as unknown as { stale: (...a: unknown[]) => Promise<string | null> };
    const { stale } = kapi;
    kapi.stale = async (...a) => {
      const r = await stale(...a);
      await olay();
      return r;
    };
    try {
      return await onayla(kart);
    } finally {
      kapi.stale = stale;
    }
  }
  const planSatiri = async (id: string) => (await t.db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const planSayisi = async () => (await t.db.select({ id: s.assistantOps.id }).from(s.assistantOps)).length;
  const gecmis = async (bas = 0) => (await t.db.select().from(s.activityLog).orderBy(s.activityLog.id)).slice(bas);
  async function tuttu(kart: OpCard) {
    const { result } = await planSatiri(kart.id);
    assert.deepEqual((result as { verify: OpVerify }).verify, { state: "match" }, JSON.stringify(result));
  }
  /** Kart açılıp onaylanır; yazılan yeniden okununca tutmalı */
  async function yap(arac: OpAracAdi, girdi: unknown, x: { kapsam?: string; dil?: Dil } = {}) {
    const kart = await ac(arac, girdi, x);
    const out = await onayla(kart, x);
    assert.equal(out.status, "done", out.message);
    await tuttu(kart);
    return { kart, out };
  }
  /** Kart açılmaz: modele dönen metin (soruysa seçenekleriyle); plan satırı ve kayıt yazılmaz */
  async function acilmaz(arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil } = {}) {
    const [satir, once] = [await planSayisi(), await o.tablolar()];
    try {
      await ac(arac, girdi, x);
    } catch (e) {
      assert.ok(e instanceof ToolInputError, String(e));
      assert.equal(await planSayisi(), satir, "plan yazılmaz");
      assert.deepEqual(await o.tablolar(), once);
      return { message: e.message, secenek: e instanceof QuestionError ? e.question.options.map((x) => x.value) : null };
    }
    return assert.fail(`${arac}: kart açıldı`);
  }
  /** Bölünmez boşluk düz boşluk olarak karşılaştırılır */
  const duz = (x: string) => x.replace(/\u00a0/g, " ");
  const satirlari = (k: OpCard) => k.lines.map((l) => duz(`${l.label}: ${lineText(l)}`));

  /** Her kartın beş ortak testi */
  function ortakTestler(vakalar: Partial<Record<OpName, Vaka>>) {
    const { tablolar } = o;
    for (const [ad, v] of Object.entries(vakalar) as [OpName, Vaka][]) {
      test(`${ad}: kart eskiyi ve yeniyi gösterir, yazmaz; onay bir kez yazar ve tutar; plan kartın kendi adıyla`, async () => {
        await v.kur();
        const once = await tablolar();
        const k = await ac(v.arac, v.girdi);
        assert.equal(duz(k.title), v.baslik);
        assert.deepEqual(satirlari(k), v.satirlar);
        assert.deepEqual(await tablolar(), once, "kart yazmaz");
        assert.equal((await planSatiri(k.id)).tool, ad);
        assert.equal(k.undoable, v.sonradan !== null);
        assert.match(duz((await ac(v.arac, v.girdi, { dil: "en" })).title), v.en);
        const out = await onayla(k);
        assert.equal(out.status, "done", out.message);
        await tuttu(k);
        const sonra = await tablolar();
        assert.equal(duz(out.message), v.sonuc);
        assert.notDeepEqual(sonra, once);
        const satirlar = await gecmis();
        if (v.gecmis) assert.ok(satirlar.some((g) => v.gecmis!.test(g.action)), JSON.stringify(satirlar));
        else assert.deepEqual(satirlar, []);
        await onayla(k);
        assert.deepEqual(await tablolar(), sonra, "ikinci onay yazmaz");
      });

      test(`${ad}: kart açıkken değişen kayda hiçbir şey yazılmaz; onayla yazım arasında değişirse de`, async () => {
        for (const arada of [false, true]) {
          for (const [ne, olay, yalnizOnce] of v.bayat) {
            if (arada && yalnizOnce) continue;
            await temizle();
            await v.kur();
            const k = await ac(v.arac, v.girdi);
            let once: unknown;
            const degis = async () => {
              await olay();
              once = await tablolar();
            };
            const out = arada ? await aradaBuOlurken(ad, degis, k) : (await degis(), await onayla(k));
            assert.notEqual(out.status, "done", `${ne}: ${out.message}`);
            if (!arada) assert.match(out.message, /Hiçbir şey yazılmadı/i, `${ne}: ${out.message}`);
            assert.deepEqual(await tablolar(), once, ne);
          }
        }
      });

      test(`${ad}: rolü yetmeyen, şubeyle sınırlı yönetici ve yabancı para birimli şube reddedilir`, async () => {
        await v.kur();
        for (const kim of v.mudur ? [ayse] : [mert, ayse]) await assert.rejects(ac(v.arac, v.girdi, { kim }), () => true, kim.role);
        const k = await ac(v.arac, v.girdi);
        const once = await tablolar();
        // Kartı açmamış kişi onaylayamaz: müdüre açık kartta da
        for (const kim of [mert, ayse, ...(v.subelik ? [] : [{ ...ali, subeKapsami: ["marina"], anaIsletme: false }])]) {
          t.me = kim;
          assert.notEqual((await onayla(k)).status, "done", kim.role);
          assert.deepEqual(await tablolar(), once, kim.role);
        }
        t.me = ali;
        if (!v.yabancidaAcik) await acilmaz(v.arac, v.girdi, { kapsam: "nairobi" });
      });

      test(`${ad}: Geri al eski hâli döndürür; sonradan değiştiyse, bir saat geçtiyse ve ikinci kez yazmaz`, async () => {
        await v.kur();
        const once = await tablolar();
        const { kart: k } = await yap(v.arac, v.girdi);
        if (!v.sonradan) {
          const yazili = await tablolar();
          assert.notEqual((await geriAl(k)).status, "undone");
          assert.deepEqual(await tablolar(), yazili);
          return;
        }
        const n = (await gecmis()).length;
        const g = await geriAl(k);
        assert.equal(g.status, "undone", g.message);
        if (v.geriSonrasi) v.geriSonrasi(once, await tablolar());
        else assert.deepEqual(await tablolar(), once);
        if (v.gecmis) assert.ok((await gecmis(n)).length >= 1, "geri alma işlem geçmişinde");
        const donen = await tablolar();
        assert.notEqual((await geriAl(k)).status, "undone");
        assert.deepEqual(await tablolar(), donen);
        for (const [ne, olay] of [...v.sonradan, ["bir saat geçti", async () => saat(OP_UNDO_MS + 60_000)] as [string, Olay]]) {
          await temizle();
          saat();
          await v.kur();
          const { kart: k2 } = await yap(v.arac, v.girdi);
          await olay();
          const simdi = await tablolar();
          assert.notEqual((await geriAl(k2)).status, "undone", ne);
          assert.deepEqual(await tablolar(), simdi, ne);
        }
      });

      test(`${ad}: iki kart aynı anda onaylanırsa bir kez yazılır`, async () => {
        await v.kur();
        const [a, b] = [await ac(v.arac, v.girdi), await ac(v.arac, v.girdi)];
        const sonuc = await Promise.all([onayla(a), onayla(b)]);
        assert.equal(sonuc.filter((x) => x.status === "done").length, 1, JSON.stringify(sonuc.map((x) => x.message)));
      });
    }
  }

  return { t, ali, mert, ayse, saat, temizle, ac, onayla, geriAl, aradaBuOlurken, planSatiri, gecmis, yap, acilmaz, duz, satirlari, ortakTestler };
}
