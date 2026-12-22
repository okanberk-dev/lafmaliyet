// Kişisel hatırlatıcıların sunucu eylemleri gerçek Postgres'te, oturum ve next/cache taklit edilerek
// (src/server/actions/user-reminders.ts; P4: tests/hatirlaticilarim.test.ts'in eylem kaynağına bakan denetimlerinin yerine):
// - serinin saat çapası: ekleme ve düzenleme yazar; ertelenmiş dönemin saatiyle yalnız başlık düzeltilirse çapa kalır;
//   "Yaptım" sıradaki döneme serinin saatiyle geçer; erteleme ve geri al çapaya dokunmaz;
// - ses: varsayılan "tek";
// - atama: başkasına yalnız yönetici, yalnız etkin kişiye kurar; kendine kurulanda "kim kurdu" yazılmaz; sahip sonradan
//   değişmez, başkasının kaydı düzenlenemez.
//
// HATIRLATICILARIM_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: HATIRLATICILARIM_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/hatirlaticilarim-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { isValidElement, type ReactElement } from "react";

import { todayTR } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { coz } from "./helpers/sunucu-cizimi";

/** Çözülmüş sunucu ağacında adı verilen bileşenin öğesi */
function oge(n: unknown, ad: string): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(n)) {
    for (const x of n) {
      const b = oge(x, ad);
      if (b) return b;
    }
    return null;
  }
  if (!isValidElement(n)) return null;
  const el = n as ReactElement<Record<string, unknown>>;
  if ((el.type as { name?: string }).name === ad) return el;
  for (const v of Object.values(el.props ?? {})) {
    const b = oge(v, ad);
    if (b) return b;
  }
  return null;
}

const SERVER_URL = process.env.HATIRLATICILARIM_TEST_DATABASE_URL;
const DB_NAME = `laffogato_hatirlaticilarim_${process.pid}`;

describe("kişisel hatırlatıcı eylemleri: veritabanında", { skip: !SERVER_URL && "HATIRLATICILARIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let eylem: typeof import("../src/server/actions/user-reminders");
  type Who = { id: number; name: string; email: string; role: "admin" | "staff" };
  const users: Record<"ali" | "ayse" | "eski", Who> = {
    ali: { id: 0, name: "Ali", email: "ali@laffogato.net", role: "admin" },
    ayse: { id: 0, name: "Ayşe", email: "ayse@laffogato.net", role: "staff" },
    eski: { id: 0, name: "Eski", email: "eski@laffogato.net", role: "staff" },
  };
  let me: Who = users.ali;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "hatirlatici-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const session = async () => ({ id: me.id, name: me.name, email: me.email, role: me.role });
    stub(require.resolve("../src/server/auth/dal"), { getCurrentUser: session, requireUser: session, ...dalCapabilities(session) });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const k of Object.keys(users) as (keyof typeof users)[]) {
      const [u] = await db
        .insert(s.users)
        .values({ email: users[k].email, name: users[k].name, passwordHash: "x", role: users[k].role, active: k !== "eski" })
        .returning({ id: s.users.id });
      users[k].id = u.id;
    }
    eylem = await import("../src/server/actions/user-reminders");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    me = users.ali;
    await db.execute(sql`TRUNCATE user_reminders RESTART IDENTITY CASCADE`);
  });

  const ok = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
    if (!r.ok) assert.fail(r.error);
    return r.data;
  };
  const satir = async (id: number) => {
    const [r] = await db.select().from(s.userReminders).where(eq(s.userReminders.id, id));
    assert.ok(r, `hatırlatıcı ${id}`);
    return r;
  };
  const son = async () => {
    const [r] = await db.select().from(s.userReminders).orderBy(sql`id desc`).limit(1);
    assert.ok(r, "kayıt yok");
    return r;
  };
  const kaydet = (o: Partial<Parameters<typeof eylem.saveUserReminder>[0]> = {}) =>
    eylem.saveUserReminder({ id: null, title: "Su iç", note: null, dueDate: todayTR(), dueTime: "09:00", repeat: "daily", ...o });

  test("serinin saati: ekleme çapayı yazar; ertelenmiş dönemin saatiyle düzeltme çapayı ezmez, elle değişen saat yeni çapa; Yaptım serinin saatiyle ilerler; erteleme ve geri al çapaya dokunmaz", async () => {
    ok(await kaydet());
    const ilk = await son();
    assert.deepEqual({ anchorDate: ilk.anchorDate, anchorTime: ilk.anchorTime }, { anchorDate: todayTR(), anchorTime: "09:00" }, "ekleme çapayı yazar");

    // "1 saat sonra hatırlat": yalnız bu dönemin saati kayar
    const ertele = ok(await eylem.postponeUserReminder(ilk.id, "hour"));
    let r = await satir(ilk.id);
    assert.equal(r.dueTime, ertele.dueTime);
    assert.notEqual(r.dueTime, "09:00", "dönemin saati kaydı");
    assert.deepEqual({ anchorDate: r.anchorDate, anchorTime: r.anchorTime }, { anchorDate: todayTR(), anchorTime: "09:00" }, "erteleme çapaya dokunmaz");

    // Ertelenmiş dönemin formu (saat alanında erteleme saati) yalnız başlık düzeltilerek kaydedilir: çapa kalır
    ok(await kaydet({ id: ilk.id, title: "Su iç (2 bardak)", dueDate: r.dueDate, dueTime: r.dueTime }));
    r = await satir(ilk.id);
    assert.equal(r.title, "Su iç (2 bardak)");
    assert.equal(r.anchorTime, "09:00", "yalnız başlık düzeltildi: serinin saati aynı");

    // Geri al: ertelemeden önceki hâl; çapa yine aynı
    ok(await eylem.restoreUserReminder(ilk.id, ertele.prev));
    r = await satir(ilk.id);
    assert.equal(r.dueTime, "09:00");
    assert.equal(r.anchorTime, "09:00");

    // Saat elle değişirse serinin saati de değişir
    ok(await kaydet({ id: ilk.id, dueDate: r.dueDate, dueTime: "11:30" }));
    r = await satir(ilk.id);
    assert.equal(r.anchorTime, "11:30", "elle değişen saat yeni çapa");

    // Yaptım: sıradaki döneme serinin saatiyle (ertelemenin saatiyle değil)
    ok(await eylem.postponeUserReminder(ilk.id, "hour"));
    // Gece 23:00'ten sonra "1 saat sonra" ertesi güne düşer: geri alınca beklenen gün ertelenen dönemin günüdür, bugün değil
    const ertelenenGun = (await satir(ilk.id)).dueDate;
    const tamam = ok(await eylem.completeUserReminder(ilk.id));
    r = await satir(ilk.id);
    assert.ok(r.dueDate > todayTR(), `sıradaki gün: ${r.dueDate}`);
    assert.equal(tamam.next, r.dueDate);
    assert.equal(r.dueTime, "11:30", "seri kendi saatine döner");
    assert.equal(r.active, true);
    assert.ok(r.doneAt, "tamamlanma anı yazılır");
    assert.deepEqual({ anchorDate: r.anchorDate, anchorTime: r.anchorTime }, { anchorDate: todayTR(), anchorTime: "11:30" });
    // Geri al: tamamlamadan önceki hâl; çapa değişmez
    ok(await eylem.restoreUserReminder(ilk.id, tamam.prev));
    r = await satir(ilk.id);
    assert.equal(r.dueDate, ertelenenGun);
    assert.equal(r.doneAt, null);
    assert.equal(r.anchorTime, "11:30");

    // Tek seferlik: Yaptım kapatır
    ok(await kaydet({ title: "Kirayı yatır", repeat: "none", dueTime: null }));
    const tek = await son();
    assert.equal(tek.anchorTime, null, "saatsiz eklemenin çapası boş");
    ok(await eylem.completeUserReminder(tek.id));
    assert.equal((await satir(tek.id)).active, false);
  });

  test("ses: varsayılan 'tek' (eski kayıtlar ve sesi seçilmeden kurulan bir kez çalar); seçilen ses yazılır", async () => {
    // Şemanın varsayılanı: sesi verilmeden yazılan satır (göçten önceki kayıtlar gibi)
    const [eski] = await db.insert(s.userReminders).values({ userId: users.ali.id, title: "Eski", dueDate: todayTR(), anchorDate: todayTR(), repeat: "none" }).returning();
    assert.equal(eski.sound, "tek");
    ok(await kaydet({ title: "Sessiz" }));
    assert.equal((await son()).sound, "tek", "formdan sessiz gelen istek de bir kez çalar");
    ok(await kaydet({ title: "Alarm", sound: "surekli" }));
    assert.equal((await son()).sound, "surekli");
  });

  test("sayfa: Kime'nin kişi listesi yalnız yöneticide yüklenir (kendisi ve etkin olmayan hariç); personelde boş", async () => {
    const { default: Sayfa } = await import("../src/app/panel/hatirlaticilarim/page");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const kisiler = async () => {
      const agac = await withBranchScope("tuzla", async () => coz(Sayfa()));
      const liste = oge(agac, "MyReminders");
      assert.ok(liste, "liste çizildi");
      return liste.props.people;
    };
    me = users.ali;
    assert.deepEqual(await kisiler(), [{ id: users.ayse.id, name: "Ayşe" }]);
    me = users.ayse;
    assert.deepEqual(await kisiler(), [], "personel başkasına kuramaz: liste yüklenmez");
  });

  test("atama: başkasına yalnız yönetici ve yalnız etkin kişiye kurar; kendine kurulanda 'kim kurdu' yok; sahip sonradan değişmez", async () => {
    // Personel başkasına kuramaz; kendi kimliğini vermesi serbest
    me = users.ayse;
    assert.deepEqual(await kaydet({ forUserId: users.ali.id }), { ok: false, error: "Hatırlatıcıyı yalnız kendinize kurabilirsiniz" });
    ok(await kaydet({ title: "Kendime", forUserId: users.ayse.id }));
    let r = await son();
    assert.deepEqual({ userId: r.userId, createdBy: r.createdBy, createdByName: r.createdByName }, { userId: users.ayse.id, createdBy: null, createdByName: null });

    // Yönetici: etkin olmayan kişiye kuramaz; Ayşe'ye kurunca kayıt Ayşe'nin, kuran Ali
    me = users.ali;
    assert.deepEqual(await kaydet({ forUserId: users.eski.id }), { ok: false, error: "Kişi bulunamadı" });
    ok(await kaydet({ title: "Süt siparişi", forUserId: users.ayse.id }));
    r = await son();
    assert.deepEqual({ userId: r.userId, createdBy: r.createdBy, createdByName: r.createdByName }, { userId: users.ayse.id, createdBy: users.ali.id, createdByName: "Ali" });
    const atanan = r.id;
    // Kendine kurduğunda "kim kurdu" yazılmaz
    ok(await kaydet({ title: "Ali'nin notu", forUserId: users.ali.id }));
    r = await son();
    assert.deepEqual({ userId: r.userId, createdBy: r.createdBy }, { userId: users.ali.id, createdBy: null });

    // Atayan sonradan değiştiremez (kayıt artık Ayşe'nin): bulunamadı, satır aynı
    assert.deepEqual(await kaydet({ id: atanan, title: "Değişti" }), { ok: false, error: "Hatırlatıcı bulunamadı" });
    assert.equal((await satir(atanan)).title, "Süt siparişi");
    // Ayşe düzenlerken forUserId gönderse de sahip değişmez, "kim kurdu" kalır
    me = users.ayse;
    ok(await kaydet({ id: atanan, title: "Süt siparişi (2 koli)", forUserId: users.ali.id }));
    r = await satir(atanan);
    assert.deepEqual({ title: r.title, userId: r.userId, createdBy: r.createdBy, createdByName: r.createdByName }, { title: "Süt siparişi (2 koli)", userId: users.ayse.id, createdBy: users.ali.id, createdByName: "Ali" });
  });
});
