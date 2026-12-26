// Mağaza belgelerinin "onay bekliyor" bildirimi gerçek Postgres'te: zilin mağaza satırları (src/server/bell/magaza.ts,
// loadPanelNotifications oturumla) ve telefon bildirimi (src/server/notify/magaza-belge-push.ts; sendPush sahtesiyle).
// Kişiler: yönetici, Nairobi müdürü, Nairobi personeli, şubesiz personel, Mombasa müdürü, Tuzla (kafe) müdürü ve personeli.
// - Zil: yönetici seçili kapsamın mağazalarını görür ("Tümü"de hepsi, tek mağazada o, kafede hiçbiri); müdür yalnız kendi
//   mağazasını; personel ve şubesiz personel hiçbirini. Kafe şubesinde ve personelde mağaza tablolarına sorgu gitmez; Tuzla'nın
//   zili mağazada belge bekleyince de bayt bayt aynı. Şube kütüğü okunamazsa kafe kullanıcısının ziline mağaza satırı
//   ("yüklenemedi" dahil) düşmez; kapsamda mağaza varken mağaza tablosunun okuması düşerse hata yükselir.
// - Telefon: kasa sayımın farkını yazınca (imzalı uç) bir kez; aynı sonucun yeniden gönderimi göndermez; "saymaya devam"dan sonra
//   yeniden onaya düşen sayım yeni sürümle bir kez daha. Personelin taslak çıkışa ilk okutması bir kez; sonraki ve yinelenen
//   gönderim, yetkilinin okutması göndermez. Alıcılar yöneticiler ve o mağazanın müdürü.
//
// MAGAZA_BILDIRIM_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-bildirim-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.MAGAZA_BILDIRIM_TEST_DATABASE_URL;
const DB_NAME = `lm_kp53_bildirim_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = "https://panel.ornek.test";
const KASA_ANAHTARI = "nairobi-kasa-anahtari-en-az-otuz-iki-karakter";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
}
type KisiAdi = "ana" | "nairobiMuduru" | "nairobiPersoneli" | "subesiz" | "mombasaMuduru" | "tuzlaMuduru" | "tuzlaPersoneli";
interface Itme {
  topic: string;
  message: { kind: string; title: string; body: string; url: string; tag: string };
  opts: { userIds?: number[]; ttl?: number; urgency?: string };
}

describe("mağaza belgelerinin bildirimi, veritabanında", { skip: !SERVER_URL && "MAGAZA_BILDIRIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let zil: typeof import("../src/server/actions/notifications");
  let mb: typeof import("../src/server/bell/magaza");
  let push: typeof import("../src/server/notify/magaza-belge-push");
  let eylem: typeof import("../src/server/actions/stok-belgesi");
  let uc: typeof import("../src/server/asilpos/stok-belgesi");
  let jar = new Jar();
  let reqHeaders = new Headers({ "next-action": "test", host: HOST });
  const kisi = {} as Record<KisiAdi, Kisi>;
  /** `after` ile yanıttan sonraya bırakılan işler (bildirim) */
  const sonraya: (() => unknown)[] = [];
  /** sendPush sahtesinin aldıkları */
  const itilen: Itme[] = [];
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  const realInfo = console.info;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-bildirim-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: (fn: () => unknown) => void sonraya.push(fn) });
    const send = require("../src/server/push/send") as typeof import("../src/server/push/send");
    stub(require.resolve("../src/server/push/send"), {
      ...send,
      sendPush: async (topic: string, message: Itme["message"], opts: Itme["opts"] = {}) => {
        itilen.push({ topic, message, opts });
        return { sent: opts.userIds?.length ?? 0, removed: 0, failed: 0 };
      },
    });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword("Guclu-Parola-2026!x");
    const u = async (ad: KisiAdi, name: string, role: Rol, branchId: string | null) => {
      const email = ad === "ana" ? ASIL : `${ad.toLowerCase()}@ornek.com`;
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: hash }).returning({ id: s.users.id }))[0].id;
      kisi[ad] = { id, name, role, branchId };
    };
    await u("ana", "Asıl", "admin", null);
    await u("nairobiMuduru", "Wanjiru", "manager", "nairobi");
    await u("nairobiPersoneli", "Otieno", "staff", "nairobi");
    await u("subesiz", "Şubesiz", "staff", null);
    await u("mombasaMuduru", "Achieng", "manager", "mombasa");
    await u("tuzlaMuduru", "Mehmet", "manager", "tuzla");
    await u("tuzlaPersoneli", "Ayşe", "staff", "tuzla");
    session = await import("../src/server/auth/session");
    b = await import("../src/server/perakende/stok-belgesi");
    zil = await import("../src/server/actions/notifications");
    mb = await import("../src/server/bell/magaza");
    push = await import("../src/server/notify/magaza-belge-push");
    eylem = await import("../src/server/actions/stok-belgesi");
    uc = await import("../src/server/asilpos/stok-belgesi");
    const k = await import("../src/server/perakende/katalog");
    for (const sube of ["nairobi", "mombasa"]) await k.urunOlustur(kisi.ana, sube, { ad: "Duvet Cover Beige", barkod: "8680000000013", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_c, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
    // Kasa uçlarının günlük satırı test çıktısını kalabalıklaştırmasın
    console.info = () => {};
  });

  after(async () => {
    console.info = realInfo;
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // ---------------------------------------------------------------- Yardımcılar

  /** Kişinin panel oturumu yeni çerez kabında; `sube` verilirse şube çerezi de (yöneticinin seçimi) */
  const oturum = async (k0: Kisi, sube?: string) => {
    jar = new Jar();
    reqHeaders = new Headers({ "next-action": "test", host: HOST });
    const sv = (await db.select().from(s.users).where(eq(s.users.id, k0.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k0.id), name: k0.name, role: k0.role, sv }));
    if (sube) jar.set(BRANCH_COOKIE, sube);
  };
  /** Kişinin zilinin mağaza satırları (kimlik, başlık, bağlantı) */
  const magazaSatirlari = async (k0: Kisi, sube?: string) => {
    await oturum(k0, sube);
    return (await zil.loadPanelNotifications()).filter((r) => r.id.startsWith("magaza-")).map((r) => [r.id, r.title, r.href, r.group]);
  };
  const CIHAZ = "tel-0123456789abcdef0053";
  const simdi = () => new Date().toISOString();
  const olay = () => ({ id: randomUUID(), barkod: "8680000000013", adet: 1, zaman: simdi() });
  const gonderim = (olaylar = [olay()]) => ({ cihaz: CIHAZ, gonderim: simdi(), olaylar });
  /** Yanıttan sonraya bırakılanları çalıştırır, kaç tane olduğunu döner */
  const sonrakiler = async () => {
    const n = sonraya.length;
    for (const fn of sonraya.splice(0)) await fn();
    return n;
  };
  const alicilar = (i: Itme) => [...(i.opts.userIds ?? [])].sort((x, y) => x - y);
  const yetkililer = (sube: "nairobi" | "mombasa") => [kisi.ana.id, (sube === "nairobi" ? kisi.nairobiMuduru : kisi.mombasaMuduru).id].sort((x, y) => x - y);

  /** Kasanın imzalı `sonuc` bildirimi (src/server/asilpos/stok-belgesi.ts) */
  const kasaSonucu = async (belge: number, surum: number, anahtar: string) => {
    const url = new URL(`${BASE}/api/panel/pos/stok/belge/sonuc?sube=nairobi`);
    const body = JSON.stringify({ v: 1, sube: "nairobi", kasa: "KASA-nairobi-0001", anahtar, belge, surum, egitim: false, satirlar: [], sayilmayanlar: [] });
    const h = signedHeaders(KASA_ANAHTARI, "POST", url, body, Date.now());
    return uc.receivePosStokBildirimi("sonuc", { secret: KASA_ANAHTARI, branchId: "nairobi", url, body, timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER] }, { db, limiter: { hit: () => true } });
  };
  const surumu = async (id: number) => (await db.select({ surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0].surum;

  // ---------------------------------------------------------------- Testler

  let tuzlaOnce: { yonetici: string; personel: string };
  let sayim = 0;
  let cikis = 0;
  let mombasaCikis = 0;

  test("bekleyen yokken mağaza satırı yok; Tuzla'nın zili (yönetici Tuzla seçiliyken ve Tuzla personeli) kaydedilir", async () => {
    for (const x of Object.values(kisi)) assert.deepEqual(await magazaSatirlari(x), [], x.name);
    await oturum(kisi.ana, "tuzla");
    const yonetici = JSON.stringify(await zil.loadPanelNotifications());
    await oturum(kisi.tuzlaPersoneli);
    tuzlaOnce = { yonetici, personel: JSON.stringify(await zil.loadPanelNotifications()) };
  });

  test("sayım: kasa farkı yazınca yöneticiye ve Nairobi müdürüne bir kez; aynı sonucun yeniden gönderimi göndermez", async () => {
    sayim = (await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam" })).id;
    await b.okutmalariYaz(kisi.nairobiPersoneli, sayim, gonderim());
    await sonrakiler();
    const bitti = await b.sayimiBitir(kisi.nairobiPersoneli, sayim);
    assert.equal(await sonrakiler(), 0, "Bitir (kasada) henüz onay beklemiyor: bildirim yok");
    itilen.length = 0;
    const r = await kasaSonucu(sayim, bitti.surum, "sonuc-anahtari-0001");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tekrar, false);
    assert.equal(await sonrakiler(), 1, "yanıttan sonra tek bildirim");
    assert.equal(itilen.length, 1);
    assert.equal(itilen[0].topic, "approvals");
    assert.deepEqual(itilen[0].message, {
      kind: "approvals",
      title: "A count is waiting for your approval · Nairobi",
      body: "The till has worked out the differences; review and approve them.",
      url: `/panel/magaza/sayim/${sayim}?sube=nairobi`,
      tag: `magaza-belge-${sayim}`,
    });
    assert.deepEqual(alicilar(itilen[0]), yetkililer("nairobi"), "yönetici ve Nairobi müdürü; personel, Mombasa müdürü ve kafe yok");
    // Aynı anahtarla ve başka anahtarla aynı sürüme ikinci sonuç: tekrar, bildirim yok
    for (const anahtar of ["sonuc-anahtari-0001", "sonuc-anahtari-0002"]) {
      const t = await kasaSonucu(sayim, bitti.surum, anahtar);
      assert.deepEqual([t.status, t.body.tekrar], [200, true], anahtar);
      assert.equal(await sonrakiler(), 0, `${anahtar}: tekrar bildirmez`);
    }
    assert.equal(itilen.length, 1);
  });

  test("çıkış: personelin ilk okutması bir kez; sonraki ve yinelenen gönderim, yetkilinin okutması göndermez", async () => {
    await oturum(kisi.nairobiPersoneli);
    cikis = (await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "cikis", neden: "hasar" })).id;
    assert.equal(await sonrakiler(), 0, "açınca bildirim yok");
    itilen.length = 0;
    const ilk = gonderim([olay(), olay()]);
    const r1 = await eylem.stokOkutmalariGonder(cikis, ilk);
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.equal(await sonrakiler(), 1);
    assert.equal(itilen.length, 1, "ilk okutma bildirir");
    assert.deepEqual(itilen[0].message, {
      kind: "approvals",
      title: "A stock removal is waiting for you to complete it · Nairobi",
      body: "Check the scanned items and complete it.",
      url: `/panel/magaza/stok-cikisi/${cikis}?sube=nairobi`,
      tag: `magaza-belge-${cikis}`,
    });
    assert.deepEqual(alicilar(itilen[0]), yetkililer("nairobi"));
    // İkinci gönderim: yeni okutma yazılır ama ilk değil
    assert.equal((await eylem.stokOkutmalariGonder(cikis, gonderim())).ok, true);
    await sonrakiler();
    // Yanıtı kaybolan ilk gönderimin yeniden denenmesi: yeni yazılan yok
    assert.equal((await eylem.stokOkutmalariGonder(cikis, { ...ilk, gonderim: simdi() })).ok, true);
    assert.equal(await sonrakiler(), 0, "yinelenen gönderim bildirimi denemez");
    assert.equal(itilen.length, 1, "en çok bir kez");
    // Yetkilinin (müdürün) kendi çıkışı: bildirim yok
    await oturum(kisi.mombasaMuduru);
    mombasaCikis = (await b.belgeAc(kisi.mombasaMuduru, "mombasa", { tur: "cikis", neden: "hasar" })).id;
    assert.equal((await eylem.stokOkutmalariGonder(mombasaCikis, gonderim())).ok, true);
    assert.equal(await sonrakiler(), 0, "yetkili kendisi tamamlar");
    assert.equal(itilen.length, 1);
    // Personelin sayıma okutması çıkış bildirimi değil (belgenin türü denetlenir)
    assert.equal(await push.magazaBelgePush(db, { tur: "cikis", belgeId: sayim, olaylar: [] }, async () => assert.fail("sayım çıkış değil")), null);
  });

  test("zil: yönetici kapsamın mağazalarını, müdür yalnız kendi mağazasını görür; personel ve şubesiz hiçbirini", async () => {
    const [nS, nC] = [await surumu(sayim), await surumu(cikis)];
    const mC = await surumu(mombasaCikis);
    const nairobiSatirlari = [
      [`magaza-sayim-nairobi-1-${nS}`, "A count is waiting for your approval · Nairobi", `/panel/magaza/sayim/${sayim}?sube=nairobi`, "onay"],
      [`magaza-cikis-nairobi-1-${nC}`, "1 stock removal waiting to be completed · Nairobi", `/panel/magaza/stok-cikisi/${cikis}?sube=nairobi`, "onay"],
    ];
    const mombasaSatiri = [`magaza-cikis-mombasa-1-${mC}`, "1 stock removal waiting to be completed · Mombasa", `/panel/magaza/stok-cikisi/${mombasaCikis}?sube=mombasa`, "onay"];
    assert.deepEqual(await magazaSatirlari(kisi.ana), [...nairobiSatirlari, mombasaSatiri], "yönetici, Tümü");
    assert.deepEqual(await magazaSatirlari(kisi.ana, ALL_BRANCHES), [...nairobiSatirlari, mombasaSatiri], "yönetici, Tümü (çerez)");
    assert.deepEqual(await magazaSatirlari(kisi.ana, "mombasa"), [mombasaSatiri], "yönetici, Mombasa seçili");
    assert.deepEqual(await magazaSatirlari(kisi.ana, "tuzla"), [], "yönetici, Tuzla seçili");
    assert.deepEqual(await magazaSatirlari(kisi.nairobiMuduru), nairobiSatirlari, "Nairobi müdürü");
    assert.deepEqual(await magazaSatirlari(kisi.nairobiMuduru, "mombasa"), nairobiSatirlari, "müdürün kilidi çerezi yok sayar");
    assert.deepEqual(await magazaSatirlari(kisi.mombasaMuduru), [mombasaSatiri], "Mombasa müdürü");
    for (const x of [kisi.nairobiPersoneli, kisi.subesiz, kisi.tuzlaPersoneli]) assert.deepEqual(await magazaSatirlari(x), [], x.name);
  });

  test("kafe ve personel: mağaza tablolarına sorgu yok; Tuzla'nın zili mağazada belge beklerken de bayt bayt aynı", async () => {
    for (const [x, sube] of [
      [kisi.nairobiPersoneli, undefined],
      [kisi.subesiz, undefined],
      [kisi.tuzlaPersoneli, undefined],
      [kisi.tuzlaMuduru, undefined],
      [kisi.ana, "tuzla"],
    ] as const) {
      await oturum(x, sube);
      gunluk.length = 0;
      assert.deepEqual(await mb.magazaBell(x, gunlukluDb), [], x.name);
      assert.deepEqual(
        gunluk.filter((q) => /magaza_stok_/.test(q)),
        [],
        `${x.name}: mağaza tablosuna sorgu yok`,
      );
    }
    await oturum(kisi.ana, "tuzla");
    assert.equal(JSON.stringify(await zil.loadPanelNotifications()), tuzlaOnce.yonetici, "yönetici, Tuzla seçili");
    await oturum(kisi.tuzlaPersoneli);
    assert.equal(JSON.stringify(await zil.loadPanelNotifications()), tuzlaOnce.personel, "Tuzla personeli");
  });

  test("şube kütüğü okunamazsa kafe kullanıcısının ziline mağaza satırı düşmez; mağaza tablosu düşerse hata yükselir", async () => {
    const zamanAsimi = async (): Promise<never> => {
      throw new Error("zaman aşımı");
    };
    const gercekHata = console.error;
    const hatalar: unknown[][] = [];
    console.error = (...a: unknown[]) => void hatalar.push(a);
    try {
      // Tuzla müdürü ve Tuzla seçili yönetici: kütük düşse de satır yok, hata yükselmez (zil "yüklenemedi" koymaz)
      for (const [x, sube] of [
        [kisi.tuzlaMuduru, undefined],
        [kisi.ana, "tuzla"],
        [kisi.nairobiMuduru, undefined],
      ] as const) {
        await oturum(x, sube);
        assert.deepEqual(await mb.magazaBell(x, db, zamanAsimi), [], x.name);
      }
    } finally {
      console.error = gercekHata;
    }
    assert.equal(hatalar.length, 3, "her düşüş günlüğe yazılır");
    assert.match(String(hatalar[0][0]), /şube kütüğü okunamadı/);
    // Kapsamda mağaza yokken mağaza tablosuna gidilmez (bozuk bağlantıya dokunulmaz); varken düşüş yükselir
    const bozuk = {
      select: () => {
        throw new Error("zaman aşımı");
      },
    } as unknown as DB;
    for (const [x, sube] of [
      [kisi.tuzlaMuduru, undefined],
      [kisi.ana, "tuzla"],
    ] as const) {
      await oturum(x, sube);
      assert.deepEqual(await mb.magazaBell(x, bozuk), [], x.name);
    }
    await oturum(kisi.nairobiMuduru);
    await assert.rejects(mb.magazaBell(kisi.nairobiMuduru, bozuk), /zaman aşımı/);
  });

  test("yeni çıkış satırı yeniden okunmamış yapar (kimlik değişir); tamamlanınca ve onaylanınca satır kalkar", async () => {
    const once = (await magazaSatirlari(kisi.nairobiMuduru)).map((r) => r[0]);
    const ikinci = (await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "cikis", neden: "kayip", not: "Raf devrildi" })).id;
    // Boş taslak (okutması yok) ve bütün okutmaları geri alınmış taslak bekleyen sayılmaz: satır aynen eskisi
    assert.deepEqual((await magazaSatirlari(kisi.nairobiMuduru)).map((r) => r[0]), once, "boş taslak sayılmaz");
    const yanlis = olay();
    await b.okutmalariYaz(kisi.nairobiPersoneli, ikinci, gonderim([yanlis]));
    assert.equal((await magazaSatirlari(kisi.nairobiMuduru))[1][1], "2 stock removals waiting to be completed · Nairobi", "okutunca sayılır");
    await b.okutmalariYaz(kisi.nairobiPersoneli, ikinci, { cihaz: CIHAZ, gonderim: simdi(), olaylar: [{ id: randomUUID(), barkod: yanlis.barkod, adet: -1, zaman: simdi(), geriAlinan: yanlis.id }] });
    assert.deepEqual((await magazaSatirlari(kisi.nairobiMuduru)).map((r) => r[0]), once, "yalnız geri alınmış okutması olan taslak sayılmaz");
    await b.okutmalariYaz(kisi.nairobiPersoneli, ikinci, gonderim());
    const sonra = await magazaSatirlari(kisi.nairobiMuduru);
    assert.equal(sonra.length, 2);
    assert.notEqual(sonra[1][0], once[1], "kimlik değişti");
    assert.equal(sonra[1][1], "2 stock removals waiting to be completed · Nairobi");
    assert.equal(sonra[1][2], "/panel/magaza/stok-cikisi?sube=nairobi", "birden çok: liste");
    await b.belgeyiIptalEt(kisi.nairobiMuduru, ikinci, "Yanlış belge");
    await b.belgeyiTamamla(kisi.nairobiMuduru, cikis);
    await b.belgeyiIptalEt(kisi.mombasaMuduru, mombasaCikis, "Yanlış belge");
    assert.deepEqual((await magazaSatirlari(kisi.ana)).map((r) => r[0]), [`magaza-sayim-nairobi-1-${await surumu(sayim)}`]);
  });

  test("saymaya devam ve yeniden Bitir: sayım yeni sürümle yeniden onaya düşünce bir kez daha bildirir; onaydan sonra zil boş", async () => {
    await b.saymayaDevam(kisi.nairobiMuduru, sayim);
    assert.deepEqual(await magazaSatirlari(kisi.nairobiMuduru), [], "sayılıyor: onay beklemiyor");
    const bitti = await b.sayimiBitir(kisi.nairobiPersoneli, sayim);
    await sonrakiler();
    itilen.length = 0;
    assert.equal((await kasaSonucu(sayim, bitti.surum, "sonuc-anahtari-0003")).status, 200);
    assert.equal(await sonrakiler(), 1);
    assert.equal(itilen.length, 1, "yeni sürüm: bir kez daha");
    assert.equal(itilen[0].message.tag, `magaza-belge-${sayim}`, "telefonda öncekinin yerine geçer");
    assert.equal((await magazaSatirlari(kisi.ana))[0][0], `magaza-sayim-nairobi-1-${bitti.surum}`, "satır yeni sürümle yeniden okunmamış");
    // Gönderim anında artık beklemiyorsa (arada onaylandı) bildirim gitmez
    await b.sayimiOnayla(kisi.nairobiMuduru, sayim, await bakilmisOnay(b, kisi.nairobiMuduru, sayim, "degistirme", db));
    assert.equal(await push.magazaBelgePush(db, { tur: "sayim", belgeId: sayim, subeId: "nairobi" }, async () => assert.fail("onaylı sayım bildirilmez")), null);
    // Başka şubenin kimliğiyle de gitmez
    assert.equal(await push.magazaBelgePush(db, { tur: "sayim", belgeId: sayim, subeId: "mombasa" }, async () => assert.fail("başka şube")), null);
    assert.deepEqual(await magazaSatirlari(kisi.ana), [], "onaydan sonra zil boş");
  });
});
