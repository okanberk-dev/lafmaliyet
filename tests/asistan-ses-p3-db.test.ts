// Sesten gelen iş gerçek Postgres'te (docs/ASISTAN-SES.md › Sesle iş yapma): ücret işi kartta ve planın adımında açılmaz, kişiye bağlı
// satırlı kart açılmaz; deneme modunda başka şubenin kaydına kart yok, işletme geneli sorulur; tam söylenen iş `hemen`dir ve
// önceki söz onu tetiklemez; sesli soru yazılı hakkı yemez; aylık harcama ve iş ölçümü satırlardan toplanır.
//
// ASISTAN_SES_TEST_DATABASE_URL verilmezse atlanır; kendi geçici veritabanını açar ve siler.
// Çalıştırma: TEST_DATABASE_URL=… npm run test:db -- tests/asistan-ses-p3-db.test.ts

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";

import { KartReddi } from "../src/lib/assistant/ask";
import { onizlemeMetin } from "../src/lib/assistant/onizleme-metin";
import { OP_META } from "../src/lib/assistant/op-contract";
import { OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { ALL_BRANCHES } from "../src/lib/branches";
import { gorusmeListesi, islemOlc, oturumKaydet, sesAyToplami, sesGorusmesi } from "../src/server/asistan-ses/kayit";
import * as s from "../src/server/db/schema";
import { kartTezgahi } from "./helpers/kart-db";

const URL_ = process.env.ASISTAN_SES_TEST_DATABASE_URL;
const NOW = "2027-01-06T09:00:00Z";

describe("sesten gelen iş: veritabanında", { skip: !URL_ && "ASISTAN_SES_TEST_DATABASE_URL yok" }, () => {
  const x = kartTezgahi({ ad: "ses_islem", url: URL_, now: NOW, bosalt: "reminders, asistan_oturumlari, asistan_gorusmeleri, ai_calls", tablolar: async () => ({}) });
  const db = () => x.t.db;
  const plan = () => import("../src/server/assistant-ops/plan");
  const red = onizlemeMetin.tr.red;
  const planlar = async () => (await db().select({ id: s.assistantOps.id }).from(s.assistantOps)).length;

  test("ücret işi sesle açılmaz: tek kartta da planın adımında da", async () => {
    const { planOp, planSteps } = await plan();
    const ucret = OP_NAMES.filter((n) => OP_META[n].moneyPersonal);
    assert.equal(ucret.length, 7);
    for (const n of ucret) {
      await assert.rejects(planOp(x.t.me, n, {}, { scope: "tuzla", kanal: "ses" }), (e: Error) => e instanceof KartReddi && e.message === red.sesUcret, n);
      const adimlar = [{ islem: "hatirlatici_ekle", girdi: JSON.stringify({ baslik: "Çay al", tur: "diger", ilkTarih: "2027-01-08", tekrar: "none" }) }, { islem: n, girdi: "{}" }];
      await assert.rejects(planSteps(x.t.me, { adimlar }, { scope: "tuzla", kanal: "ses" }), (e: Error) => e instanceof KartReddi && e.message === red.sesUcret, `plan: ${n}`);
      // Yazılı asistanda aynı çağrı kanal kilidine takılmaz
      await assert.rejects(planOp(x.t.me, n, {}, { scope: "tuzla" }), (e: Error) => e.message !== red.sesUcret, `yazılı: ${n}`);
    }
    assert.equal(await planlar(), 0);
  });

  const HATIRLATICI = { baslik: "Çay al", tur: "diger", ilkTarih: "2027-01-08", tekrar: "none" } as const;
  const ac = async (girdi: Record<string, unknown>, soz: string[], over: { yalnizSube?: string; scope?: string } = {}) => {
    const { planOp } = await plan();
    const turns: AssistantTurn[] = soz.flatMap((text, i): AssistantTurn[] => (i < soz.length - 1 ? [{ role: "user", text }, { role: "assistant", text: "…" }] : [{ role: "user", text }]));
    return planOp(x.t.me, "hatirlatici_ekle" as OpName, girdi, { scope: "tuzla", kanal: "ses", temiz: true, turns, ...over });
  };

  test("son sözde adıyla istenen iş hemen; aynı istek önceki sözde kalmışsa sorulur", async () => {
    const soz = "8 Ocak için çay al hatırlatıcısı ekle";
    assert.equal((await ac(HATIRLATICI, [soz])).sinif, "hemen");
    assert.equal((await ac(HATIRLATICI, [soz, "bugünkü ciro kaç"])).sinif, "birKez");
  });

  test("deneme modunda başka şubeye kart yok; işletme geneli sorulmadan yazılmaz", async () => {
    const soz = "8 Ocak için çay al hatırlatıcısı ekle";
    const d = { yalnizSube: "tuzla" };
    assert.equal((await ac(HATIRLATICI, [soz], d)).sinif, "hemen");
    const once = await planlar();
    await assert.rejects(ac({ ...HATIRLATICI, sube: "Marina" }, [`Marina'ya ${soz}`], d), (e: Error) => e instanceof KartReddi && e.message === red.denemeSubesi);
    assert.equal(await planlar(), once);
    const genel = await ac({ ...HATIRLATICI, sube: "işletme geneli" }, [`işletme geneli ${soz}`], d);
    assert.equal(genel.sinif, "birKez");
  });

  test("faturanın düğmesi: seçilen metin iki dilde de aynı faturayı bulur", async () => {
    const { planOp } = await plan();
    const { QuestionError } = await import("../src/lib/assistant/ask");
    const fatura = (date: string, invoiceNo: string | null, payable: number) => ({ date, supplier: "Kuzey Süt A.Ş.", invoiceNo, category: "Gıda", amount: payable, payable, unpaid: true, branchId: "tuzla" });
    await db().insert(s.invoices).values([fatura("2027-01-02", "KS-104", 12345.67), fatura("2027-01-03", "KS-105", 80), fatura("2027-01-04", null, 90)]);
    const girdi = { tedarikci: "Kuzey Süt", sure: "hafta" };
    for (const dil of ["tr", "en"] as const) {
      const ac_ = (g: object) => planOp(x.t.me, "fatura_vadesi_ertele", g, { scope: "tuzla", kanal: "ses", dil });
      const soru = await ac_(girdi).then(() => assert.fail("soru bekleniyordu"), (e: unknown) => e as InstanceType<typeof QuestionError>);
      assert.ok(soru instanceof QuestionError);
      assert.equal(soru.question.options.length, 3);
      const adlar = ["KS-104", "KS-105", /2027|Jan/];
      for (const [i, o] of soru.question.options.entries()) {
        const kart = await planOp(x.t.me, "fatura_vadesi_ertele", { ...girdi, faturaNo: o.value }, { scope: "tuzla", kanal: "ses", dil: dil === "tr" ? "en" : "tr" });
        assert.match(JSON.stringify(kart.lines), new RegExp(adlar[i]), o.value);
      }
    }
    await db().delete(s.invoices);
  });

  test("kişiye bağlı satırı olan kart sesle açılmaz", async () => {
    const { sesKartDenetimi } = await import("../src/server/assistant-ops/ses-kanali");
    const satir = { label: "Tahmin", to: "1", from: null };
    assert.doesNotThrow(() => sesKartDenetimi({ lines: [satir], money: [] }, ["tuzla"], { kanal: "ses" }, "tr"));
    assert.throws(() => sesKartDenetimi({ lines: [{ ...satir, personal: true }], money: [] }, ["tuzla"], { kanal: "ses" }, "tr"), { message: red.sesUcret });
    assert.throws(() => sesKartDenetimi({ lines: [], money: [{ label: "x", delta: 1, personal: true }] }, ["tuzla"], { kanal: "ses" }, "tr"), { message: red.sesUcret });
    assert.doesNotThrow(() => sesKartDenetimi({ lines: [{ ...satir, personal: true }], money: [] }, ["tuzla"], {}, "tr"));
    assert.doesNotThrow(() => sesKartDenetimi({ lines: [], money: [] }, [null, ALL_BRANCHES, "tuzla"], { kanal: "ses", yalnizSube: "tuzla" }, "tr"));
  });

  test("sesli soru yazılı hakkı yemez; iki sayaç ayrı dolar", async () => {
    const { startAssistantCall } = await import("../src/server/ai/claude");
    // Satırın anını veritabanı yazar: gün onun saatiyle
    const [{ an }] = await db().execute<{ an: string }>(sql`select now()::text as an`);
    const now = new Date(an);
    const ses = (n: number) => startAssistantCall(x.t.me.id, n, now, { ses: true });
    assert.ok((await ses(2)) !== null && (await ses(2)) !== null, "iki sesli soru");
    assert.equal(await ses(2), null, "sesli sınır doldu");
    assert.ok((await startAssistantCall(x.t.me.id, 1, now)) !== null, "yazılı hak duruyor");
    assert.equal(await startAssistantCall(x.t.me.id, 1, now), null);
    assert.ok((await ses(3)) !== null, "yazılı sınır sesi kapatmaz");
  });

  test("aylık harcama: bu ayın sesli görüşmeleri, kaydı gelmeyenler ve köprü", async () => {
    const now = new Date(NOW);
    const ac_ = (kimlik: string, kanal: "sesli" | "yazili", an = now) => oturumKaydet(db(), { kimlik, userId: x.t.me.id, userName: "A", rol: "admin", kanal, kapsam: "hepsi", sube: "tuzla" }, 99, an);
    const a = await ac_("oturum-a-aaaaaaaaaa", "sesli");
    await ac_("oturum-b-aaaaaaaaaa", "sesli");
    await ac_("oturum-c-aaaaaaaaaa", "yazili");
    await ac_("oturum-d-aaaaaaaaaa", "sesli", new Date("2026-12-20T09:00:00Z"));
    assert.ok(a.ok, "oturum yazıldı");
    const g = (conversationId: string, o: Partial<typeof s.asistanGorusmeleri.$inferInsert>) => ({ conversationId, kanal: "sesli" as const, createdAt: now, ...o });
    await db()
      .insert(s.asistanGorusmeleri)
      .values([
        g("c1", { oturumId: a.id, usd: 1.5, kredi: 900, sureSn: 60 }),
        g("c2", { kredi: 2000, sureSn: 120 }),
        g("c3", { sureSn: 30 }),
        g("c4", { usd: 50, kanal: "yazili" }),
        g("c5", { usd: 70, createdAt: new Date("2026-12-20T09:00:00Z") }),
      ]);
    await db().insert(s.aiCalls).values([
      { feature: "asistan_ses", model: "m", status: "ok", costUsd: 0.25, at: now },
      { feature: "asistan", model: "m", status: "ok", costUsd: 9, at: now },
    ] as never);
    assert.deepEqual(await sesAyToplami(db(), now), { usd: 1.5, kredi: 2000, usdsuzSn: 150, kredisizSn: 30, kayitsiz: 1, kopruUsd: 0.25 });
  });

  test("görüşmenin şubesi ve iş ölçümü", async () => {
    const now = new Date(NOW);
    const o = await oturumKaydet(db(), { kimlik: "oturum-olcum-aaaaaa", userId: x.t.me.id, userName: "A", rol: "admin", kanal: "sesli", kapsam: "hepsi", sube: "tuzla" }, 99, now);
    assert.ok(o.ok, "oturum yazıldı");
    const g = await sesGorusmesi(db(), "oturum-olcum-aaaaaa");
    assert.deepEqual([g?.userId, g?.sube, g?.createdAt.getTime()], [x.t.me.id, "tuzla", now.getTime()]);
    assert.equal(await sesGorusmesi(db(), "yok-yok-yok-yok-yok"), null);
    await Promise.all([islemOlc(db(), o.id, 1200, false), islemOlc(db(), o.id, 3400, true), islemOlc(db(), o.id, 800, false)]);
    const [r] = await db().select().from(s.asistanOturumlari).where(eq(s.asistanOturumlari.id, o.id));
    assert.deepEqual([r.islemSayisi, r.islemMs, r.islemEnUzunMs, r.islemHatasi], [3, 5400, 3400, 1]);
    // Görüşmeler ekranı ölçümü oturumdan okur; oturumu silinmiş eski görüşme de listede kalır
    await db().insert(s.asistanGorusmeleri).values([{ conversationId: "olcum-1", oturumId: o.id, kanal: "sesli", createdAt: now }, { conversationId: "olcum-2", kanal: "sesli", createdAt: now }]);
    const liste = (await gorusmeListesi(db(), 10)).filter((l) => l.conversationId.startsWith("olcum-"));
    assert.deepEqual(liste.map((l) => [l.conversationId, l.islemSayisi, l.islemMs, l.islemHatasi]), [["olcum-2", null, null, null], ["olcum-1", 3, 5400, 1]]);
  });
});
