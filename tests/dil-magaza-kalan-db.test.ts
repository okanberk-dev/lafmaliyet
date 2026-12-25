// İndirilen dosyalar ve uçların düz metin iletileri kişinin dilinde (docs/DIL.md › İndirilen dosyalar), veritabanıyla. Altının
// veritabanı ve "verili" uydurma şube (tests/helpers/para-altin-db.ts). Türkçe altın değişiklikten ÖNCEKİ kodla yazıldı ve
// yeniden üretilmez.
//
// DIL_MAGAZA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-magaza-kalan-db.test.ts

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";

import { ALL_BRANCHES } from "../src/lib/branches";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as s from "../src/server/db/schema";

import { tamDokum } from "./helpers/kenya-kitap";
import { altin } from "./helpers/para-altin";
import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const TURKCE = new Set<string>(TURKCE_ASCII);
interface Cikti {
  durum: number;
  ad?: string;
  metin?: string;
  kitap?: { sekmeler: { ad: string; hucreler: [string, unknown][] }[] };
}

const URL_ = process.env.DIL_MAGAZA_TEST_DATABASE_URL;

describe("indirilen dosyalar ve uçların iletileri", { skip: !URL_ && "DIL_MAGAZA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_dil_magaza_${process.pid}`, "verili");
  });
  after(async () => {
    await o?.kapat();
  });

  const UCLAR = {
    export: () => import("../src/app/api/export/route"),
    aylik: () => import("../src/app/api/muhasebe/yabanci-aylik/route"),
    paket: () => import("../src/app/api/muhasebe/paket/route"),
  };

  async function iste(uc: keyof typeof UCLAR, sorgu: string): Promise<Response> {
    const { GET } = await UCLAR[uc]();
    return GET({ nextUrl: new URL(`http://panel.test/api/${uc}?${sorgu}`) } as never);
  }

  async function dokum(res: Response): Promise<unknown> {
    const ad = res.headers.get("Content-Disposition");
    const tur = res.headers.get("Content-Type");
    if (!ad) return { durum: res.status, tur, metin: await res.text() };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    return { durum: res.status, tur, ad, kitap: tamDokum(wb) };
  }

  /** Yöneticinin istekleri: iki dosya ve uçların ret metinleri */
  async function hepsi(): Promise<Record<string, unknown>> {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const out: Record<string, unknown> = {};
    for (const [ad, uc, sorgu] of [
      ["kitap", "export", `ay=${o.ay}&sube=nairobi`],
      ["aylik dosya", "aylik", `ay=${o.ay}&sube=nairobi`],
      ["aylik dosya, şubesiz", "aylik", `ay=${o.ay}`],
      ["aylik dosya, bozuk ay", "aylik", "ay=2026-13&sube=nairobi"],
      ["aylik dosya, tanınmayan şube", "aylik", `ay=${o.ay}&sube=yok`],
      ["aylik dosya, Türk lirası şubesi", "aylik", `ay=${o.ay}&sube=tuzla`],
      ["paket", "paket", `ay=${o.ay}&sube=nairobi`],
    ] as const)
      out[ad] = await dokum(await iste(uc, sorgu));
    await o.db.update(s.branches).set({ currency: "XYZ" }).where(eq(s.branches.id, "nairobi"));
    try {
      out["kitap, tanınmayan para birimi"] = await dokum(await iste("export", `ay=${o.ay}&sube=nairobi`));
      out["aylik dosya, tanınmayan para birimi"] = await dokum(await iste("aylik", `ay=${o.ay}&sube=nairobi`));
    } finally {
      await o.db.update(s.branches).set({ currency: "KES" }).where(eq(s.branches.id, "nairobi"));
    }
    return out;
  }

  test("altın: Türkçe kullanan yöneticinin dosyaları ve uçların metinleri değişmedi", async () => {
    altin("dil-magaza/uclar", await hepsi());
  });

  test("dili İngilizce yöneticinin kitabı İngilizce, rakamları aynı; muhasebenin dosyası değişmez", async () => {
    const tr = (await hepsi()) as Record<string, Cikti>;
    await o.db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, o.users.admin));
    try {
      const en = (await hepsi()) as Record<string, Cikti>;
      if (process.env.DIL_MAGAZA_YAZ) writeFileSync(process.env.DIL_MAGAZA_YAZ, JSON.stringify(en, null, 1));
      assert.deepEqual(en["aylik dosya"], tr["aylik dosya"]);
      assert.equal(en.kitap.ad, tr.kitap.ad, "dosyanın adı");
      assert.deepEqual(en.kitap.kitap!.sekmeler.map((x) => x.ad), ["How to read", "Summary", `Income & expenses ${o.ay.slice(0, 4)}`, "Sales", "Fixed expenses", "Monthly spending"]);
      for (const [i, sekme] of en.kitap.kitap!.sekmeler.entries())
        for (const [k, [yer, deger]] of sekme.hucreler.entries()) {
          const [asilYer, asil] = tr.kitap.kitap!.sekmeler[i].hucreler[k];
          assert.equal(yer, asilYer);
          if (typeof deger !== "string") assert.deepEqual(deger, asil, `${sekme.ad} ${yer}`);
          // Kayıtta yazan ad ve not olduğu gibi; dosyanın kendi sözünde Türkçe kalmaz
          else if (deger !== asil) assert.deepEqual(turkceKalanlar(deger, TURKCE), [], `${sekme.ad} ${yer}: ${deger}`);
        }
    } finally {
      await o.db.update(s.users).set({ locale: null }).where(eq(s.users.id, o.users.admin));
    }
  });
});
