// Fotoğraf okumasının şube parası (docs/PARA-BICIMI.md › Yabancı şubenin artıkları), gerçek Postgres'te. Para altınının
// "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES). Okuma kayıtlı yanıtla (AI_REPLAY; tests/fixtures/foto):
// - Türkiye şubesinde kasa Z'sinin okuması bu işten önceki kadar sorgu atar (kasanın şubesi önceki Z için zaten okunuyordu);
//   fiş istemi şubenin parasını ister, kütük bir kez okunur (isteğin belleğinden; yöneticide seçimle birlikte oturum da).
//   Sayılar bu işten önceki okuyucuyla ölçüldü; artış yalnız bu kadar;
// - Nairobi'de fişin denetim metni şilinle, Tuzla'da bugünkü Türk lirası metni.
//
// FOTO_SUBE_PARASI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/foto-sube-parasi-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { BRANCH_ROLES } from "../src/lib/roles";
import type { ReceiptReading } from "../src/lib/photo-read/receipt";
import * as s from "../src/server/db/schema";

import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.FOTO_SUBE_PARASI_TEST_DATABASE_URL;
const TL_IZI = /₺|\bTL\b/;
/** Kayıtlı fiş yanıtının günü ve tutarı (tests/fixtures/foto/fis-soluk.json) */
const FIS_GUNU = "2026-10-21";
const FIS_TUTARI = 412.5;

describe("fotoğraf okuması: şubenin parası", { skip: !URL_ && "FOTO_SUBE_PARASI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  const env = process.env as Record<string, string | undefined>;
  const onceki = { NODE_ENV: env.NODE_ENV, AI_REPLAY: env.AI_REPLAY };

  before(async () => {
    o = await kur(URL_!, `laffogato_foto_sube_${process.pid}`, "verili");
    // Fişin "zaten eklenmiş olabilir" denetimi tutarı yazsın: aynı tutarlı kasadan çıkan Nairobi'de (yönetici işletme
    // genelinde arar)
    await o.db.insert(s.cashOuts).values({ date: FIS_GUNU, branchId: "nairobi", kind: "harcama", amount: FIS_TUTARI, store: "Migros", description: "süt", createdBy: o.users.admin, createdByName: "Yönetici" });
    Object.assign(env, { NODE_ENV: "development", AI_REPLAY: "1" });
  });
  after(async () => {
    Object.assign(env, onceki);
    await o?.kapat();
  });

  /** `kim` `secim`'de oturum açar (yeni istek) ve fotoğrafı okur; okumanın sorguları yakalanır */
  async function oku(kim: number, secim: string, kind: "fis" | "kasa-z", day: string, ekranSubesi?: string) {
    await girisYap(o, kim, secim);
    const read = await import("../src/server/photo-read/read");
    // Rotanın verdiği kişi (getCurrentUser'ın alanları; personelin ve müdürün şubesi)
    const [u] = await o.db.select().from(s.users).where(eq(s.users.id, kim));
    const me = { id: u.id, name: u.name, email: u.email, role: u.role, branchId: (BRANCH_ROLES as readonly string[]).includes(u.role) ? u.branchId : null, subeKapsami: null, anaIsletme: false };
    const [p] = await o.db
      .insert(s.photos)
      .values({ kind, storageKey: `${kind}/2099/${kim}-${Math.random()}.jpg`, contentType: "image/jpeg", sizeBytes: 100, createdBy: me.id, createdByName: me.name, expiresAt: new Date("2100-01-01T00:00:00Z") })
      .returning({ id: s.photos.id });
    const client = o.db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
    const unsafe = client.unsafe;
    const sorgular: string[] = [];
    client.unsafe = (q: string, ...rest: unknown[]) => {
      sorgular.push(q);
      return unsafe.call(client, q, ...rest);
    };
    try {
      const out = await read.readPhotoFor(kind, { photoId: p.id, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), contentType: "image/jpeg", day, me, ...(ekranSubesi ? { ekranSubesi } : {}) });
      assert.equal(out.readError, null, JSON.stringify(out));
      return { out, sorgular, kutuk: sorgular.filter((q) => /\bfrom "branches"/.test(q)).length };
    } finally {
      client.unsafe = unsafe;
    }
  }

  test("Türkiye: kasa Z'sinin okuması bu işten önceki kadar sorgu atar; fiş şubenin parası için kütüğü yalnız bir kez okur", async () => {
    // [kişi, seçim, tür, toplam sorgu, kütük okuması]
    const durumlar = [
      ["personel", o.users.tuzlaStaff, "tuzla", "fis", ek(ONCEKI.personelFis, FIS_EKI.subeli)],
      ["müdür", o.users.tuzlaManager, "tuzla", "fis", ek(ONCEKI.mudurFis, FIS_EKI.subeli)],
      ["yönetici Tümü", o.users.admin, ALL_BRANCHES, "fis", ek(ONCEKI.yoneticiTumuFis, FIS_EKI.secimle)],
      ["yönetici Tuzla", o.users.admin, "tuzla", "fis", ek(ONCEKI.yoneticiTuzlaFis, FIS_EKI.secimle)],
      ["muhasebe Tuzla", o.users.accountant, "tuzla", "fis", ek(ONCEKI.muhasebeFis, FIS_EKI.subeli)],
      ["yönetici Tuzla", o.users.admin, "tuzla", "kasa-z", ONCEKI.yoneticiZ],
      ["personel", o.users.tuzlaStaff, "tuzla", "kasa-z", ONCEKI.personelZ],
    ] as const;
    const olculen = [];
    for (const [ad, kim, secim, kind] of durumlar) {
      const { sorgular, kutuk } = await oku(kim, secim, kind, kind === "fis" ? FIS_GUNU : "2026-11-24");
      olculen.push(`${ad} ${kind}: ${sorgular.length} sorgu, ${kutuk} kütük`);
    }
    assert.deepEqual(olculen, durumlar.map(([ad, , , kind, [toplam, kutuk]]) => `${ad} ${kind}: ${toplam} sorgu, ${kutuk} kütük`));
  });

  test("fişin denetim metni şubenin parasıyla: Nairobi'de şilin, Tuzla'da bugünkü Türk lirası metni", async () => {
    const metin = async (secim: string) => {
      const { out } = await oku(o.users.admin, secim, "fis", FIS_GUNU);
      const r = out.reading as ({ kind: "fis" } & ReceiptReading) | null;
      assert.ok(r?.ok);
      // Yanıt fişin okunduğu para birimini de verir (Panel asistanının fiş çipi tutarı bununla yazar)
      assert.equal(out.paraBirimi, secim === "nairobi" ? "KES" : "TRY");
      const satir = r.checks.find((c) => c.text.startsWith("Bu fiş zaten eklenmiş olabilir"));
      assert.ok(satir, JSON.stringify(r.checks));
      return satir.text.replace(/ /g, " ");
    };
    assert.equal(await metin("tuzla"), "Bu fiş zaten eklenmiş olabilir: Migros · 412,50 ₺ · 21.10.2026.");
    const nairobi = await metin("nairobi");
    assert.doesNotMatch(nairobi, TL_IZI);
    assert.match(nairobi, /KES/);
  });

  test("yüklemenin gönderdiği ekranın şubesi yöneticinin fiş okumasının parasını seçer (çerez başka sekmede değişmiş olabilir)", async () => {
    const birim = async (kim: number, cerez: string, ekran?: string) => (await oku(kim, cerez, "fis", FIS_GUNU, ekran)).out.paraBirimi;
    // Çerez Tuzla'da, asistanın ekranı Nairobi: şilin; tersinde Türk lirası; "Tümü" ekranında ana para birimi
    assert.equal(await birim(o.users.admin, "tuzla", "nairobi"), "KES");
    assert.equal(await birim(o.users.admin, "nairobi", "tuzla"), "TRY");
    assert.equal(await birim(o.users.admin, "nairobi", ALL_BRANCHES), "TRY");
    // Ekranın şubesi çerezle aynıysa ya da tanınmıyorsa çerezdeki seçim (bugünkü okuma)
    assert.equal(await birim(o.users.admin, "nairobi", "nairobi"), "KES");
    assert.equal(await birim(o.users.admin, "nairobi", "yok-boyle-sube"), "KES");
    assert.equal(await birim(o.users.admin, "tuzla", "yok-boyle-sube"), "TRY");
    // Yetki vermez: personelin ve müdürün okuması kendi şubesinin parasında kalır
    assert.equal(await birim(o.users.tuzlaStaff, "tuzla", "nairobi"), "TRY");
    assert.equal(await birim(o.users.tuzlaManager, "tuzla", "nairobi"), "TRY");
  });
});

/** Bu işten önceki okuyucunun (istem Türk lirasında sabit) sorgu sayıları: [toplam sorgu, şube kütüğü okuması] */
const ONCEKI = {
  personelFis: [6, 0],
  mudurFis: [7, 0],
  yoneticiTumuFis: [7, 0],
  yoneticiTuzlaFis: [7, 0],
  muhasebeFis: [6, 0],
  yoneticiZ: [8, 2],
  personelZ: [8, 2],
} as const;

/**
 * Fişin istemi şubenin parasını ister; fiş yolunda şubenin satırı önceden okunmuyordu, para birimi yalnız kütükte. Ek okuma
 * (ölçülen): kütük bir kez; yöneticinin seçiminde bir sorgu daha (seçimin oturum okuması)
 */
const FIS_EKI = { subeli: [1, 1], secimle: [2, 1] } as const;
const ek = (a: readonly [number, number], b: readonly [number, number]) => [a[0] + b[0], a[1] + b[1]] as const;
