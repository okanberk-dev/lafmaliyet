// Tedarikçi dökümünün ölçümü (KP-21b; docs/PERAKENDE-KATALOG.md §10.11 ve §10.14): bir tedarikçi dökümü (ör. Madame Coco'nun
// ürün dökümü) boş bir Kenya mağazasına içe aktarılır ve kasaya giden liste (KP-22) ölçülür.
//
// Ölçülen: önizleme (okuma + ön geçiş + plan + taslak; 1 ısınma + 5 tur), uygulama (3 boş şubede birer kez), aynı dosyanın
// ikinci önizlemesi (0 işlem beklenir; 5 tur), geri alma (bir kez); sayılar (satır, yeni, birleştirilen, hatalı, uyarılı,
// kategorisiz); kasaya giden listenin kalem ve kategori sayısı, sayfa sayısı ve yanıt gövdesinin boyutu (JSON ve gzip).
//
// GİZLİLİK: dosya yalnız yereldedir ve depoya girmez. Betik ürün adı, barkod ve fiyat YAZMAZ; yalnız sayılar ve süreler.
//
// Betik yalnız bu bilgisayardaki sunucuya bağlanır (localhost) ve o sunucuda KENDİ geçici veritabanını açar
// (lm_dokum_olcum_<pid>), sonunda siler:
//   OLCUM_SUNUCU_URL=postgres://postgres:postgres@localhost:5432/postgres DOKUM_DOSYASI=/yol/dokum.xlsx npx tsx scripts/perakende-dokum-olcum.ts

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename } from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";

import { and, eq, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const SUNUCU = process.env.OLCUM_SUNUCU_URL ?? "";
const DOSYA = process.env.DOKUM_DOSYASI ?? "";
const DB_NAME = `lm_dokum_olcum_${process.pid}`;

function ozet(sureler: number[]): string {
  const s = [...sureler].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return `${q(0.5).toFixed(1)} | ${q(0.95).toFixed(1)}`;
}

async function main() {
  if (!isLocalDbUrl(SUNUCU)) {
    console.error("OLCUM_SUNUCU_URL bu bilgisayardaki bir Postgres olmalı (ör. postgres://ci:ci@localhost:5432/postgres)");
    process.exit(2);
  }
  if (!DOSYA) {
    console.error("DOKUM_DOSYASI gerekli (yerel .xlsx)");
    process.exit(2);
  }
  const bayt = new Uint8Array(readFileSync(DOSYA));
  const ad = basename(DOSYA);
  const yonetici = postgres(SUNUCU, { max: 1, onnotice: () => {} });
  await yonetici.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  await yonetici.unsafe(`CREATE DATABASE ${DB_NAME}`);
  const url = new URL(SUNUCU);
  url.pathname = `/${DB_NAME}`;
  Object.assign(process.env, { ...yalnizBuAdres(url.href), AUTH_SECRET: "dokum-olcumu-icin-en-az-otuz-iki-karakterlik-gizli-anahtar" });
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  let kod = 0;
  const { getDb } = await import("../src/server/db");
  const db = getDb();
  try {
    const s = await import("../src/server/db/schema");
    const ice = await import("../src/server/perakende/ice-aktarma");
    const menu = await import("../src/server/asilpos/menu");
    const { posMenuPage } = await import("../src/lib/menu/pos-menu");
    await migrate(db, { migrationsFolder: "drizzle" });
    const subeler = ["olcum1", "olcum2", "olcum3"];
    for (const [i, id] of subeler.entries()) {
      await db.insert(s.branches).values({ id, name: `Olcum ${i + 1}`, sortOrder: 10 + i, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] });
    }
    const id = (await db.insert(s.users).values({ name: "Olcum", email: "olcum@olcum.test", role: "admin", passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    const kisi = { id, name: "Olcum", role: "admin" as const, branchId: null };
    const onizle = async (sube: string) => {
      const r = await ice.iceAktarmaOnizle(kisi, sube, { ad, bayt }, db);
      if (r.tur !== "onizleme") throw new Error(`dosya hatası: ${r.hatalar.map((h) => h.kod).join(", ")}`);
      return r;
    };

    // Önizleme: 1 ısınma + 5 tur (her tur kişinin önceki taslağını siler)
    await onizle("olcum1");
    const onizlemeSureleri: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      await onizle("olcum1");
      onizlemeSureleri.push(performance.now() - t);
    }
    // Uygulama: 3 boş şubede birer kez
    const uygulamaSureleri: number[] = [];
    let ilk: Awaited<ReturnType<typeof onizle>> | null = null;
    for (const sube of subeler) {
      const on = await onizle(sube);
      ilk ??= on;
      const t = performance.now();
      await ice.iceAktarmaUygula(kisi, sube, on.aktarmaId, on.planOzeti, db);
      uygulamaSureleri.push(performance.now() - t);
    }
    // Aynı dosyanın ikinci önizlemesi: 0 işlem
    const ikinciSureleri: number[] = [];
    let ikinci: Awaited<ReturnType<typeof onizle>> | null = null;
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      ikinci = await onizle("olcum1");
      ikinciSureleri.push(performance.now() - t);
    }
    const n = ilk!.sayilar;
    const not = (k: string) => ilk!.dosyaNotlari.find((x) => x.kod === k)?.param ?? {};
    const urunSayisi = Number((await db.select({ n: sql<number>`count(*)` }).from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, "olcum1"), isNull(s.perakendeUrunler.arsivlendiAt))))[0].n);
    const kategorisiz = Number((await db.select({ n: sql<number>`count(*)` }).from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, "olcum1"), isNull(s.perakendeUrunler.kategoriYolu))))[0].n);

    // Kasaya giden liste (KP-22): içerik ve sayfalar (emniyet sınırı 2.000 kalem)
    const now = new Date();
    const icerik = await menu.loadPosMenuContent(db, "olcum1", now);
    const sayfalar: { kalem: number; json: number; gzip: number }[] = [];
    // Sonraki sayfanın işareti uçta sorgudan okunur (parsePosMenuQuery); burada sayfanın verdiği değer aynen geri verilir
    let after: Parameters<typeof posMenuPage>[1] = null;
    for (;;) {
      const p = posMenuPage(icerik.items, after);
      const govde = JSON.stringify({ version: 1, now: now.toISOString(), sube: "olcum1", kaynak: "panel", isaret: "1-0", nextPriceAt: null, complete: p.complete, ...(p.nextAfter ? { nextAfter: p.nextAfter } : {}), imageBase: null, categories: icerik.categories, items: p.items });
      const b = Buffer.from(govde);
      sayfalar.push({ kalem: p.items.length, json: b.length, gzip: gzipSync(b).length });
      if (p.complete || !p.nextAfter) break;
      after = p.nextAfter as Parameters<typeof posMenuPage>[1];
    }

    // Geri alma (bir kez)
    const g = await ice.iceAktarmaGeriAlOnizle(kisi, "olcum2", (await db.select({ id: s.perakendeIceAktarmalar.id }).from(s.perakendeIceAktarmalar).where(and(eq(s.perakendeIceAktarmalar.branchId, "olcum2"), eq(s.perakendeIceAktarmalar.durum, "uygulandi"))))[0].id, db);
    const tg = performance.now();
    await ice.iceAktarmaGeriAl(kisi, "olcum2", g.aktarmaId, g.planOzeti, db);
    const geriSure = performance.now() - tg;

    const kb = (x: number) => (x / 1024).toFixed(1);
    console.log(`Dosya: ${(bayt.length / 1024).toFixed(0)} KB, ${n.satir + Number(not("dokum_yinelenen").sayi ?? 0)} veri satırı`);
    console.log(`Biçim notu: ${ilk!.dosyaNotlari.map((x) => x.kod).join(", ")}`);
    console.log(
      `Sayılar: ${n.satir} satır (birleşen ${not("dokum_yinelenen").sayi ?? 0}), ${n.yeni} yeni, ${n.guncel} güncel, ${n.hatali} hatalı, ${n.uyarili} uyarılı; ` +
        `katalogda ${urunSayisi} ürün, kategorisiz ${kategorisiz} (notta ${not("dokum_kategori").bulunmayan ?? "-"})`,
    );
    console.log(`İkinci önizleme: ${ikinci!.sayilar.yeni} yeni, ${ikinci!.sayilar.guncel} güncel, ${ikinci!.sayilar.degismeyen} değişmeyen`);
    console.log("\n| Ölçüm | Ortanca (ms) | p95 (ms) |\n| --- | ---: | ---: |");
    console.log(`| Önizleme (5 tur) | ${ozet(onizlemeSureleri)} |`);
    console.log(`| Uygulama (3 boş şube) | ${ozet(uygulamaSureleri)} |`);
    console.log(`| Aynı dosyanın ikinci önizlemesi (5 tur) | ${ozet(ikinciSureleri)} |`);
    console.log(`| Geri alma (bir kez) | ${geriSure.toFixed(1)} | – |`);
    console.log(`\nKasaya giden liste: ${icerik.items.length} kalem, ${icerik.categories.length} kategori, ${sayfalar.length} sayfa`);
    for (const [i, p] of sayfalar.entries()) console.log(`- sayfa ${i + 1}: ${p.kalem} kalem, JSON ${kb(p.json)} KB, gzip ${kb(p.gzip)} KB`);
    if (ikinci!.sayilar.yeni + ikinci!.sayilar.guncel !== 0) {
      console.log("İKİNCİ ÖNİZLEME 0 İŞLEM DEĞİL");
      kod = 1;
    }
  } finally {
    await db.$client.end();
    await yonetici.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await yonetici.end();
  }
  process.exit(kod);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
