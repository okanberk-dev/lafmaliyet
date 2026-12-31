// Düşen eylemin iletisi (docs/UYARILAR.md; src/server/actions/util.ts › attempt, src/server/db/yazim-izi.ts), gerçek istemciyle
// (postgres.js ve drizzle; tests/helpers/sahte-postgres.ts): "Kaydedilmedi" yalnız hiçbir satır yazılmadığı kesinken yazılır,
// yazımı yapılmış ya da yanıtı kaybolmuş eylemde "yapılmış olabilir" denir. İleti hatanın kendi metnini taşımaz; kayıt numarası
// ekranda, sunucu günlüğünde ve hata kaydında aynıdır.
// Çalıştırma: npx tsx --test tests/uyari-eylem.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";

import { eq, sql } from "drizzle-orm";

import type { Dil } from "../src/lib/dil";
import { uyariOku } from "../src/lib/uyari/cumle";
import { createDb, type DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { GIZLI, sahtePostgres, type Ret, type SahtePostgres } from "./helpers/sahte-postgres";

const KOTA: Ret = { kod: "53000", ileti: "Your account or project has exceeded the compute time quota.", onem: "ERROR" };
const DOLU: Ret = { kod: "53300", ileti: "sorry, too many clients already", islev: "InitProcess" };

let dil: Dil | "bozuk" = "tr";
let cerez: string | undefined;
const kayitlar: { hata: unknown; digest?: string }[] = [];
const gunluk: string[] = [];
let util: typeof import("../src/server/actions/util");
let pg: SahtePostgres;
let db: DB;

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/headers", { cookies: async () => ({ get: (ad: string) => (ad === "ladmin-oturum-dil" && cerez ? { value: cerez } : undefined) }), headers: async () => new Headers() });
  stub(require.resolve("../src/server/dil"), {
    __esModule: true,
    istekDili: async () => {
      if (dil === "bozuk") throw new Error("oturum okunamadı");
      return dil;
    },
  });
  stub(require.resolve("../src/server/errors/action"), { reportActionError: (hata: unknown, digest?: string) => void kayitlar.push({ hata, digest }) });
  util = await import("../src/server/actions/util");
  pg = await sahtePostgres(KOTA);
  db = createDb(pg.url, 1);
});
beforeEach(async () => {
  dil = "tr";
  cerez = undefined;
  kayitlar.length = gunluk.length = 0;
  await kopar();
  await db.$client.end({ timeout: 0 });
  db = createDb(pg.url, 1);
});
after(async () => {
  await db.$client.end({ timeout: 0 });
  await pg.kapat();
});

/** Boştaki bağlantı kapanır; kapanışı istemciye ulaşsın diye beklenir (sonraki sorgu yeni bağlantı açar) */
async function kopar(yeni?: Ret) {
  pg.kes();
  if (yeni) pg.reddet(yeni);
  await new Promise((r) => setTimeout(r, 50));
}

async function dene(fn: () => Promise<unknown>) {
  const { error, info, warn } = console;
  console.error = console.warn = console.info = (...a: unknown[]) => void gunluk.push(a.map(String).join(" "));
  try {
    const r = await util.attempt(fn);
    assert.equal(r.ok, false);
    return r as Extract<typeof r, { ok: false }>;
  } finally {
    Object.assign(console, { error, info, warn });
  }
}
const yaz = (d: Pick<DB, "insert"> = db) => d.insert(s.integrationState).values({ key: "k", value: "v" });
const oku = () => db.select().from(s.users).where(eq(s.users.email, "ayse@ornek.test"));
const KESIN = /Kaydedilmedi|hiçbir şey yazılmadı/;
const BELKI = /yapılmış olabilir|yapılıp yapılmadığına bakın/;

test("bağlantı hiç kurulamadı, eylem hiçbir şey yazmadı: 'Kaydedilmedi', nedeni ve kodu; numara yok, hata kaydına kendi koduyla", async () => {
  pg.reddet(KOTA);
  const r = await dene(async () => {
    await yaz();
  });
  assert.equal(r.error, "Kaydedilmedi: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Önceki kayıtlarınız duruyor. (P-101)");
  assert.equal(r.kod, "P-101");
  assert.equal(Object.hasOwn(r, "kayit"), false);
  assert.equal(kayitlar.length, 1);
  assert.equal(kayitlar[0].digest, undefined, "kaydın kapısı veritabanı hatasının kendi koduna bakar");
});

test("önce yazıp sonra düşen eylem 'Kaydedilmedi' demez: tek yazım, tamamlanan işlem, iç içe eylemin yazımı", async () => {
  const yollar: Record<string, () => Promise<unknown>> = {
    "tek yazım": async () => {
      await yaz();
      await kopar(KOTA);
      await oku();
    },
    "ham yazım": async () => {
      await db.execute(sql`with x as (select 1) update integration_state set value = 'v'`);
      await kopar(KOTA);
      await yaz();
    },
    "tamamlanan işlem": async () => {
      await db.transaction(async (tx) => {
        await yaz(tx);
      });
      await kopar(KOTA);
      await yaz();
    },
    "iç içe eylem": async () => {
      await util.attempt(async () => {
        await yaz();
      });
      await kopar(KOTA);
      await yaz();
    },
  };
  for (const [ad, is] of Object.entries(yollar)) {
    pg.kabul();
    const r = await dene(is);
    assert.equal(r.kod, "P-101", ad);
    assert.doesNotMatch(r.error, KESIN, ad);
    assert.match(r.error, BELKI, ad);
  }
});

test("yalnız okumuş ya da geri alınmış işlemli eylem hiçbir şey yazmamıştır", async () => {
  const yollar: Record<string, () => Promise<unknown>> = {
    okuma: async () => {
      await oku();
      await kopar(KOTA);
      await yaz();
    },
    "geri alınan işlem": async () => {
      await db
        .transaction(async (tx) => {
          await yaz(tx);
          throw new Error("vazgeç");
        })
        .catch(() => {});
      await kopar(KOTA);
      await yaz();
    },
  };
  for (const [ad, is] of Object.entries(yollar)) {
    pg.kabul();
    assert.match((await dene(is)).error, KESIN, ad);
  }
});

test("yanıtı kaybolan yazım: 'yapılmış olabilir' (yazıldı, yanıt yolda düştü); veritabanı yoğunken de", async () => {
  pg.sessiz();
  const bekleyen = dene(async () => {
    await yaz();
  });
  while (!pg.yanitsiz()) await new Promise((r) => setTimeout(r, 10));
  pg.kes();
  const r = await bekleyen;
  assert.equal(r.kod, "P-107");
  assert.equal(r.error, "Veritabanı yanıt vermedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, yoksa yeniden deneyin. (P-107)");
  // Yanıtı kaybolan sorgunun bağlantısı sonrakini bekletebiliyor (sürücü): yeni istemciyle
  const yeni = createDb(pg.url, 1);
  pg.reddet(DOLU);
  const d = await dene(async () => {
    await yaz(yeni);
  });
  await yeni.$client.end({ timeout: 0 });
  assert.equal(d.kod, "P-102");
  assert.doesNotMatch(d.error, KESIN);
});

test("yakalanan yanıtsız yazımdan sonra düşen eylem de kesin konuşmaz", async () => {
  pg.sessiz();
  const once = pg.yanitsiz();
  const yeni = createDb(pg.url, 1);
  const bekleyen = dene(async () => {
    await yaz().catch(() => {});
    pg.reddet(KOTA);
    await yaz(yeni);
  });
  while (pg.yanitsiz() === once) await new Promise((r) => setTimeout(r, 10));
  pg.kes();
  const r = await bekleyen;
  await yeni.$client.end({ timeout: 0 });
  assert.equal(r.kod, "P-101");
  assert.doesNotMatch(r.error, KESIN);
});

test("veritabanının geri çevirdiği yazım: nedenleri ayrı, kısıt redleri numarasız ve kayda girmez", async () => {
  const olay: readonly [Ret, string, string][] = [
    [{ kod: "23505", ileti: 'duplicate key value violates unique constraint "x"', onem: "ERROR", islev: "_bt_check_unique" }, "P-301", "Kaydedilmedi: aynı ad, numara, gün ya da fotoğrafla bir kayıt zaten var. (P-301)"],
    [
      { kod: "23503", ileti: 'update or delete on table "suppliers" violates foreign key constraint "f" on table "invoices"', onem: "ERROR", islev: "ri_ReportViolation" },
      "P-302",
      "Bu kayıt başka yerlerde kullanıldığı için silinemez (P-302)",
    ],
    [
      { kod: "23503", ileti: 'insert or update on table "invoices" violates foreign key constraint "f"', onem: "ERROR", islev: "ri_ReportViolation" },
      "P-303",
      "Kaydedilmedi: seçtiğiniz kayıtlardan biri bu arada silinmiş. Sayfayı yenileyin. (P-303)",
    ],
  ];
  for (const [ret, kod, metin] of olay) {
    pg.sorguHatasi(ret);
    const r = await dene(async () => {
      await yaz();
    });
    assert.deepEqual(r, { ok: false, error: metin, kod });
  }
  assert.equal(kayitlar.length, 0);
  assert.equal(gunluk.length, 0);
});

test("kısıt reddinden önce başka bir yazım yapılmışsa ileti yarım kalmış olabileceğini söyler", async () => {
  pg.kabul();
  const r = await dene(async () => {
    await yaz();
    pg.sorguHatasi({ kod: "23505", ileti: "duplicate key", onem: "ERROR", islev: "_bt_check_unique" });
    await yaz();
  });
  assert.equal(r.error, "Aynı ad, numara, gün ya da fotoğrafla bir kayıt zaten var; işin bir bölümü yapılmış olabilir. Sayfayı yenileyip bakın. (P-301)");
});

test("yer kalmadı, süre doldu, eski tablo, çakışma ve tanınmayan: kodu ve aynı numara ekranda, günlükte, hata kaydında", async () => {
  const olay: readonly [() => Promise<unknown>, string][] = [
    ...(
      [
        ["53100", "P-109"],
        ["57014", "P-110"],
        ["42P01", "P-111"],
        ["40P01", "P-304"],
        ["22P02", "P-900"],
      ] as const
    ).map(([kod, beklenen]) => [async () => (pg.sorguHatasi({ kod, ileti: "Ayşe Örnek 0532 000 00 00", onem: "ERROR", islev: "f" }), await yaz()), beklenen] as [() => Promise<unknown>, string]),
    [
      async () => {
        throw new TypeError("Cannot read properties of undefined (reading 'Ayşe Örnek 0532 000 00 00')");
      },
      "P-900",
    ],
  ];
  for (const [is, kod] of olay) {
    kayitlar.length = gunluk.length = 0;
    const r = await dene(is);
    assert.equal(r.kod, kod);
    assert.match(r.kayit ?? "", /^\d{6}$/);
    assert.deepEqual(uyariOku(r.error), { kod, kayit: r.kayit });
    assert.equal(kayitlar[0].digest, `${kod}.${r.kayit}`);
    assert.ok(gunluk.some((x) => x.includes(`${kod}.${r.kayit}`)), "sunucu günlüğü");
    assert.doesNotMatch(r.error, new RegExp([...GIZLI, "Ayşe", "0532", "undefined", "insert"].join("|")), "hatanın kendi metni");
  }
});

test("dili okunamayan kişi: oturumunun dil çerezi, o da yoksa Türkçe", async () => {
  dil = "bozuk";
  cerez = "en";
  pg.reddet(KOTA);
  const is = async () => {
    await yaz();
  };
  assert.equal((await dene(is)).error, "Not saved: the panel can’t reach its database (monthly quota used up). Your earlier records are safe. (P-101)");
  cerez = "xx";
  assert.match((await dene(is)).error, /^Kaydedilmedi/);
  cerez = undefined;
  assert.match((await dene(is)).error, /^Kaydedilmedi/);
});
