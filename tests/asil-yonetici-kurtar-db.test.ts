// Asıl yönetici kurtarma betiği, gerçek Postgres'te (scripts/asil-yonetici-kurtar.ts; docs/DEPLOY.md › Asıl yönetici
// kilitlenirse):
// - kuru çalışma (varsayılan) hiçbir şey yazmaz, ne yapılacağını söyler;
// - --uygula iki adımlıyı sıfırlar (anahtar, son adım, kurtarma kodları), hesap ve cihaz kilitlerini açar, oturum
//   sürümünü artırır, işlem geçmişine yazar; parolaya, adrese, role ve erişime dokunmaz; öteki hesaplar değişmez;
// - hesap yoksa ya da yönetici değilse durur, hiçbir şey yazmaz; bilinmeyen seçenekte durur;
// - ekrana sır yazılmaz (parola özeti, iki adımlı anahtarı, kurtarma kodu özeti).
// - --uygula her kipte LADMIN_ANA_ADMIN ister (yönetici şube kapsamı K16): değişkensiz --uygula, kodun varsayılan
//   adresinde yönetici olsa da hiçbir şey yazmaz; kuru çalışma değişkensiz de olur.
// - --sifirlama-baglantisi: kuru çalışmada bağlantı ÜRETİLMEZ; --uygula ile 2 saatlik tek kullanımlık bağlantı (önceki
//   bağlantıların süresi biter), bağlantı log'a değil dönen değere; pasif hesapta durur.
// - --eposta: kuru çalışma yazmaz; başka hesabın adresinde ya da aynı adreste durur; --uygula ile adres değişir,
//   bağlantılar biter, oturumlar kapanır, işlem geçmişine yazılır; çıktı LADMIN_ANA_ADMIN ve aradaki kesintiyi söyler.
//
// ASIL_KURTAR_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen kullanıcı):
// test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/asil-yonetici-kurtar-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import {
  asilEpostayiDegistir,
  asilYoneticiyiKurtar,
  BAGLANTI_KAYDI,
  EPOSTA_KAYDI,
  KURTARMA_KAYDI,
  KURTARMA_YAPAN,
  KurtarmaHatasi,
  parseKurtarArgs,
  sifirlamaBaglantisiUret,
} from "../scripts/asil-yonetici-kurtar";
import { ANA_ADMIN_EMAIL } from "../src/lib/asilpos/kurulum";
import { hashToken } from "../src/server/auth/tokens";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ASIL_KURTAR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_asil_kurtar_${process.pid}`;
const ASIL = "asil@ornek.com";
const ENV = { LADMIN_ANA_ADMIN: ASIL };
const HASH = "scrypt$test$parola-ozeti-degismemeli";
const TOTP = "sealed-totp-anahtari-yazdirilmamali";
const CODES = ["kod-ozeti-1-yazdirilmamali", "kod-ozeti-2", "kod-ozeti-3"];

describe("Asıl yönetici kurtarma betiği: veritabanında", { skip: !SERVER_URL && "ASIL_KURTAR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  const ids = { ana: 0, ali: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const { createDb } = await import("../src/server/db");
    db = createDb(url.href, 1);
    await migrate(db, { migrationsFolder: "drizzle" });
    const locked = new Date(Date.now() + 10 * 60_000);
    const [a] = await db
      .insert(s.users)
      .values({
        name: "Asıl",
        email: ASIL,
        role: "admin",
        passwordHash: HASH,
        totpEnabled: true,
        totpSecret: TOTP,
        totpLastStep: 12345,
        recoveryCodes: CODES,
        failedLogins: 5,
        lockedUntil: locked,
        sessionVersion: 7,
      })
      .returning({ id: s.users.id });
    // Öteki yönetici: kilitli ve iki adımlı; betik ona dokunmamalı
    const [b] = await db
      .insert(s.users)
      .values({ name: "Ali", email: "ali@ornek.com", role: "admin", passwordHash: HASH, totpEnabled: true, totpSecret: TOTP, failedLogins: 5, lockedUntil: locked, sessionVersion: 3 })
      .returning({ id: s.users.id });
    ids.ana = a.id;
    ids.ali = b.id;
    await db.insert(s.loginDeviceLocks).values([
      { userId: a.id, deviceId: "cihaz-1", failedLogins: 10, lockedUntil: locked },
      { userId: a.id, deviceId: "cihaz-2", failedLogins: 3, lockedUntil: null },
      { userId: b.id, deviceId: "cihaz-3", failedLogins: 10, lockedUntil: locked },
    ]);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const user = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
  const deviceLocks = async (id: number) => db.$count(s.loginDeviceLocks, eq(s.loginDeviceLocks.userId, id));
  const logRows = async () => db.select().from(s.activityLog).orderBy(desc(s.activityLog.id));
  /** Bütün tabloların izi: kuru çalışma ve durdurulan çalışma bunu değiştirmemeli */
  const fingerprint = async () => JSON.stringify([await db.select().from(s.users).orderBy(s.users.id), await db.select().from(s.loginDeviceLocks), await logRows()]);

  test("seçenekler: --uygula, --sifirlama-baglantisi, --eposta <adres>; başka her şeyde durur", () => {
    const yalin = { uygula: false, sifirlamaBaglantisi: false, eposta: null };
    assert.deepEqual(parseKurtarArgs([]), yalin);
    assert.deepEqual(parseKurtarArgs(["--uygula"]), { ...yalin, uygula: true });
    assert.deepEqual(parseKurtarArgs(["--sifirlama-baglantisi"]), { ...yalin, sifirlamaBaglantisi: true });
    assert.deepEqual(parseKurtarArgs(["--sifirlama-baglantisi", "--uygula"]), { ...yalin, sifirlamaBaglantisi: true, uygula: true });
    assert.deepEqual(parseKurtarArgs(["--eposta", " Yeni@Ornek.com "]), { ...yalin, eposta: "yeni@ornek.com" });
    assert.deepEqual(parseKurtarArgs(["--eposta=yeni@ornek.com", "--uygula"]), { ...yalin, eposta: "yeni@ornek.com", uygula: true });
    assert.throws(() => parseKurtarArgs(["--sil"]), KurtarmaHatasi);
    assert.throws(() => parseKurtarArgs(["baska@ornek.com"]), KurtarmaHatasi);
    assert.throws(() => parseKurtarArgs(["--eposta"]), KurtarmaHatasi, "adres eksik");
    assert.throws(() => parseKurtarArgs(["--eposta", "--uygula"]), KurtarmaHatasi, "adres yerine seçenek");
    assert.throws(() => parseKurtarArgs(["--eposta", "adres-degil"]), KurtarmaHatasi);
    assert.throws(() => parseKurtarArgs(["--sifirlama-baglantisi", "--eposta", "yeni@ornek.com"]), KurtarmaHatasi, "ikisi birlikte olmaz");
  });

  test("kuru çalışma hiçbir şey yazmaz; ne yapılacağını söyler; sır yazmaz", async () => {
    const before = await fingerprint();
    const lines: string[] = [];
    const r = await asilYoneticiyiKurtar(db, { uygula: false, env: ENV, log: (l) => lines.push(l) });
    assert.deepEqual(r, { yazildi: false, email: ASIL, userId: ids.ana });
    assert.equal(await fingerprint(), before, "veritabanı değişmedi");
    const out = lines.join("\n");
    assert.match(out, /İki adımlı doğrulama kapatılır; 3 kurtarma kodu silinir/);
    assert.match(out, /Hesap kilidi açılır/);
    assert.match(out, /2 cihaz kilidi silinir/);
    assert.match(out, /Oturum sürümü 7 → 8/);
    assert.match(out, /Parolaya dokunulmaz/);
    assert.match(out, /Kuru çalışma: hiçbir şey yazılmadı/);
    for (const secret of [HASH, TOTP, ...CODES]) assert.ok(!out.includes(secret), "sır yazılmadı");
  });

  test("yanlış hesap: adres yoksa ya da yönetici değilse durur, hiçbir şey yazmaz (--uygula ile de)", async () => {
    const before = await fingerprint();
    await assert.rejects(asilYoneticiyiKurtar(db, { uygula: true, env: { LADMIN_ANA_ADMIN: "yok@ornek.com" } }), (e: Error) => e instanceof KurtarmaHatasi && /yok@ornek\.com adresinde hesap yok\. Hiçbir şey yazılmadı/.test(e.message));
    // Varsayılan adres (info@nextgenlab.com.tr) bu veritabanında yok (kuru çalışma: --uygula değişkensiz zaten durur)
    await assert.rejects(asilYoneticiyiKurtar(db, { uygula: false, env: {} }), (e: Error) => e instanceof KurtarmaHatasi && /info@nextgenlab\.com\.tr adresinde hesap yok/.test(e.message));
    // Adres bir personelin
    await db.insert(s.users).values({ name: "Ayşe", email: "ayse@ornek.com", role: "staff", passwordHash: HASH, totpEnabled: true, totpSecret: TOTP, sessionVersion: 2 });
    const withStaff = await fingerprint();
    await assert.rejects(asilYoneticiyiKurtar(db, { uygula: true, env: { LADMIN_ANA_ADMIN: "ayse@ornek.com" } }), (e: Error) => e instanceof KurtarmaHatasi && /yönetici değil \(rol: staff\)\. Hiçbir şey yazılmadı/.test(e.message));
    assert.equal(await fingerprint(), withStaff, "personele dokunulmadı");
    await db.delete(s.users).where(eq(s.users.email, "ayse@ornek.com"));
    assert.equal(await fingerprint(), before);
  });

  test("--uygula: iki adımlı sıfır, kilitler açık, oturumlar kapalı, işlem geçmişinde; parola, adres, rol, erişim ve öteki hesap aynı", async () => {
    const ali = await user(ids.ali);
    const lines: string[] = [];
    const r = await asilYoneticiyiKurtar(db, { uygula: true, env: ENV, log: (l) => lines.push(l) });
    assert.deepEqual(r, { yazildi: true, email: ASIL, userId: ids.ana });
    const a = await user(ids.ana);
    assert.deepEqual(
      [a.totpEnabled, a.totpSecret, a.totpLastStep, a.recoveryCodes, a.failedLogins, a.lockedUntil, a.sessionVersion],
      [false, null, null, null, 0, null, 8],
    );
    assert.deepEqual([a.passwordHash, a.email, a.role, a.active, a.name], [HASH, ASIL, "admin", true, "Asıl"], "parola ve hesap aynı");
    assert.equal(await deviceLocks(ids.ana), 0, "cihaz kilitleri silindi");
    // Öteki yönetici hiç değişmedi
    assert.deepEqual(await user(ids.ali), ali);
    assert.equal(await deviceLocks(ids.ali), 1);
    const [log] = await logRows();
    assert.deepEqual([log.action, log.detail, log.userName, log.userId, log.branchId], [KURTARMA_KAYDI, ASIL, KURTARMA_YAPAN, null, null]);
    assert.equal(KURTARMA_KAYDI, "Asıl yönetici hesabı kurtarıldı (komut satırı)");
    const out = lines.join("\n");
    assert.match(out, /✓ Uygulandı/);
    for (const secret of [HASH, TOTP, ...CODES]) assert.ok(!out.includes(secret), "sır yazılmadı");

    // Yeniden çalıştırmak güvenli: oturum sürümü bir daha artar, kayıt bir daha düşer
    await asilYoneticiyiKurtar(db, { uygula: true, env: { LADMIN_ANA_ADMIN: " ASIL@ornek.com " } });
    assert.equal((await user(ids.ana)).sessionVersion, 9, "adresin harf büyüklüğü ve boşluğu fark etmez");
    assert.equal((await logRows()).filter((x) => x.action === KURTARMA_KAYDI).length, 2);
  });
  const tokens = async (id: number) => db.select().from(s.userTokens).where(eq(s.userTokens.userId, id)).orderBy(s.userTokens.id);

  test("--sifirlama-baglantisi: kuru çalışma bağlantı üretmez; --uygula 2 saatlik tek bağlantı, öncekiler biter, bağlantı log'a yazılmaz", async () => {
    const now = new Date("2026-12-17T10:00:00Z");
    // Önceden geçerli bir bağlantı (ör. e-postayla istenmiş): süresi bitmeli
    await db.insert(s.userTokens).values({ userId: ids.ana, kind: "reset", tokenHash: "eski-ozet", expiresAt: new Date(now.getTime() + 3_600_000) });
    const before = JSON.stringify([await fingerprint(), await tokens(ids.ana)]);
    const kuru: string[] = [];
    const r0 = await sifirlamaBaglantisiUret(db, { uygula: false, env: ENV, log: (l) => kuru.push(l), now });
    assert.deepEqual(r0, { yazildi: false, email: ASIL, userId: ids.ana, link: null, expiresAt: null });
    assert.equal(JSON.stringify([await fingerprint(), await tokens(ids.ana)]), before, "kuru çalışma hiçbir şey yazmadı");
    assert.match(kuru.join("\n"), /Kuru çalışma: bağlantı üretilmedi/);
    assert.match(kuru.join("\n"), /Geçerli 1 bağlantının süresi hemen biter/);

    const prevApp = process.env.APP_URL;
    process.env.APP_URL = "https://panel.ornek.test/";
    const lines: string[] = [];
    try {
      const r = await sifirlamaBaglantisiUret(db, { uygula: true, env: ENV, log: (l) => lines.push(l), now });
      assert.equal(r.yazildi, true);
      assert.ok(r.link?.startsWith("https://panel.ornek.test/davet?t="), "bağlantı APP_URL'in /davet'i");
      assert.equal(r.expiresAt?.getTime(), now.getTime() + 2 * 3_600_000, "2 saat");
      const raw = decodeURIComponent(r.link!.split("t=")[1]);
      const t = await tokens(ids.ana);
      assert.equal(t.length, 2);
      assert.equal(t[0].expiresAt.getTime(), now.getTime(), "eski bağlantının süresi bitti");
      assert.deepEqual([t[1].kind, t[1].tokenHash, t[1].usedAt], ["reset", hashToken(raw), null], "yalnız özeti saklandı");
      assert.ok(!lines.join("\n").includes(raw), "bağlantı log'a yazılmadı (yalnız dönen değerde)");
      const [log] = await logRows();
      assert.deepEqual([log.action, log.userName, log.userId], [BAGLANTI_KAYDI, KURTARMA_YAPAN, null]);
      assert.ok(!log.detail?.includes(raw));
    } finally {
      if (prevApp === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevApp;
    }

    // Pasif hesapta bağlantı çalışmaz: durur, yazmaz
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, ids.ana));
    const pasif = JSON.stringify(await tokens(ids.ana));
    await assert.rejects(sifirlamaBaglantisiUret(db, { uygula: true, env: ENV, now }), (e: Error) => e instanceof KurtarmaHatasi && /pasif/.test(e.message));
    assert.equal(JSON.stringify(await tokens(ids.ana)), pasif);
    await db.update(s.users).set({ active: true }).where(eq(s.users.id, ids.ana));
    await assert.rejects(sifirlamaBaglantisiUret(db, { uygula: true, env: { LADMIN_ANA_ADMIN: "yok@ornek.com" } }), KurtarmaHatasi);
  });

  test("değişkensiz --uygula hiçbir şey yazmaz: kodun varsayılan adresindeki yönetici de kurtarılmaz", async () => {
    // LADMIN_ANA_ADMIN başka bir adresse kodun varsayılan adresi sıradan bir yöneticidir
    await db.insert(s.users).values({ name: "Varsayılan adres", email: ANA_ADMIN_EMAIL, role: "admin", passwordHash: HASH, totpEnabled: true, totpSecret: TOTP, failedLogins: 5, sessionVersion: 4 });
    const once = await fingerprint();
    for (const env of [{}, { LADMIN_ANA_ADMIN: "  " }]) {
      await assert.rejects(asilYoneticiyiKurtar(db, { uygula: true, env }), (e: Error) => e instanceof KurtarmaHatasi && /Hesap kurtarma --uygula ile LADMIN_ANA_ADMIN ister.*Hiçbir şey yazılmadı/.test(e.message));
    }
    assert.equal(await fingerprint(), once, "hiçbir şey yazılmadı");
    // Kuru çalışma değişkensiz de olur: varsayılan adrese bakar, yazmaz
    const r = await asilYoneticiyiKurtar(db, { uygula: false, env: {} });
    assert.equal(r.yazildi, false);
    assert.equal(r.email, ANA_ADMIN_EMAIL);
    assert.equal(await fingerprint(), once);
    await db.delete(s.users).where(eq(s.users.email, ANA_ADMIN_EMAIL));
  });

  test("--uygula ile --sifirlama-baglantisi ve --eposta LADMIN_ANA_ADMIN ister; kuru çalışma istemez", async () => {
    const before = JSON.stringify([await fingerprint(), await tokens(ids.ana)]);
    await assert.rejects(sifirlamaBaglantisiUret(db, { uygula: true, env: {} }), (e: Error) => e instanceof KurtarmaHatasi && /--sifirlama-baglantisi --uygula ile LADMIN_ANA_ADMIN ister/.test(e.message));
    await assert.rejects(asilEpostayiDegistir(db, { yeni: "yeni@ornek.com", uygula: true, env: { LADMIN_ANA_ADMIN: "  " } }), (e: Error) => e instanceof KurtarmaHatasi && /--eposta --uygula ile LADMIN_ANA_ADMIN ister/.test(e.message));
    // Kuru çalışma bu yüzden durmaz: varsayılan adrese bakar (bu veritabanında yok)
    await assert.rejects(sifirlamaBaglantisiUret(db, { uygula: false, env: {} }), (e: Error) => e instanceof KurtarmaHatasi && /info@nextgenlab\.com\.tr adresinde hesap yok/.test(e.message));
    await assert.rejects(asilEpostayiDegistir(db, { yeni: "yeni@ornek.com", uygula: false, env: {} }), (e: Error) => e instanceof KurtarmaHatasi && /adresinde hesap yok/.test(e.message));
    assert.equal(JSON.stringify([await fingerprint(), await tokens(ids.ana)]), before, "hiçbir şey yazılmadı");
  });

  test("--eposta: kuru çalışma yazmaz; başka hesabın adresinde durur; --uygula adresi değiştirir, bağlantılar biter, oturumlar kapanır", async () => {
    await db.insert(s.userTokens).values({ userId: ids.ana, kind: "reset", tokenHash: "eposta-oncesi", expiresAt: new Date(Date.now() + 3_600_000) });
    const before = JSON.stringify([await fingerprint(), await tokens(ids.ana)]);
    const kuru: string[] = [];
    const r0 = await asilEpostayiDegistir(db, { yeni: "Yeni@Ornek.com", uygula: false, env: ENV, log: (l) => kuru.push(l) });
    assert.deepEqual(r0, { yazildi: false, eski: ASIL, yeni: "yeni@ornek.com", userId: ids.ana });
    assert.equal(JSON.stringify([await fingerprint(), await tokens(ids.ana)]), before, "kuru çalışma yazmadı");
    const out = kuru.join("\n");
    assert.match(out, /LADMIN_ANA_ADMIN = yeni@ornek\.com/);
    assert.match(out, /asıl yönetici işleri ve Yönetim konsolu kapalıdır/);
    assert.match(out, /Kuru çalışma: hiçbir şey yazılmadı/);
    for (const secret of [HASH, TOTP, ...CODES]) assert.ok(!out.includes(secret));

    // Başka hesabın adresi (harf büyüklüğü fark etmez) ve aynı adres: durur, yazmaz
    await assert.rejects(asilEpostayiDegistir(db, { yeni: "ALI@ornek.com", uygula: true, env: ENV }), (e: Error) => e instanceof KurtarmaHatasi && /başka bir hesapta kayıtlı/.test(e.message));
    await assert.rejects(asilEpostayiDegistir(db, { yeni: ASIL, uygula: true, env: ENV }), (e: Error) => e instanceof KurtarmaHatasi && /zaten/.test(e.message));
    await assert.rejects(asilEpostayiDegistir(db, { yeni: "yeni@ornek.com", uygula: true, env: { LADMIN_ANA_ADMIN: "yok@ornek.com" } }), KurtarmaHatasi);
    assert.equal(JSON.stringify([await fingerprint(), await tokens(ids.ana)]), before);

    const sv = (await user(ids.ana)).sessionVersion;
    const ali = await user(ids.ali);
    const r = await asilEpostayiDegistir(db, { yeni: "yeni@ornek.com", uygula: true, env: ENV });
    assert.equal(r.yazildi, true);
    const a = await user(ids.ana);
    assert.deepEqual([a.email, a.sessionVersion, a.passwordHash, a.role], ["yeni@ornek.com", sv + 1, HASH, "admin"]);
    assert.ok((await tokens(ids.ana)).every((t) => t.usedAt || t.expiresAt.getTime() <= Date.now()), "bekleyen bağlantılar bitti");
    assert.deepEqual(await user(ids.ali), ali, "öteki hesap aynı");
    const [log] = await logRows();
    assert.deepEqual([log.action, log.detail, log.userName], [EPOSTA_KAYDI, `${ASIL} → yeni@ornek.com`, KURTARMA_YAPAN]);
    // LADMIN_ANA_ADMIN yeni adrese çevrilince betik hesabı yeni adresle bulur (geri almak da aynı yol)
    await asilEpostayiDegistir(db, { yeni: ASIL, uygula: true, env: { LADMIN_ANA_ADMIN: "yeni@ornek.com" } });
    assert.equal((await user(ids.ana)).email, ASIL);
  });
});
