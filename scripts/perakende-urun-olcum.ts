// Mağazanın ürün ekranlarının ölçümü (KP-23; docs/PERAKENDE-KATALOG.md §9.7): Madame Coco ölçeğinde 3.500 ürünlük katalogda
// (600 grup × 2–8 çeşit, 4 seviyeli kategori, renk ve ebat nitelikleri, her ürünün stok özeti) veri katmanının süreleri.
//
// Ölçülen (her biri 3 ısınmadan sonra 20 kez; ortanca ve p95, milisaniye):
//   liste       ilk sayfa (50), ad araması ("duvet"), barkod araması, stok kodu öneki, kategori süzgeci (2. seviye), son
//               sayfa; ve Ürünler sayfasının bütün verisi (liste + ağaç + 50 ürünün son bilinen stoğu)
//   ağaç        kategori ağacı (yol başına sayı)
//   barkod      okutulan barkodla ürün (Ürünler'in okutması) ve Ürün bul'un kartı (ürün, çeşitleri, stoğu)
//   toplu       3.500 ürünün önizlemesi (süzgecin tamamı) ve uygulaması (tek işlem; 5 kez, %+10 ve %-10 sırayla)
// Hedefler: liste ve arama < 300 ms, barkod < 100 ms (ortanca). Aşan satır "AŞTI" yazılır; çıkış kodu 1 olur.
//
// Betik yalnız bu bilgisayardaki sunucuya bağlanır (localhost; başka adres reddedilir) ve o sunucuda KENDİ geçici
// veritabanını açar (lm_urun_olcum_<pid>), sonunda siler: başka veritabanına dokunmaz.
//   OLCUM_SUNUCU_URL=postgres://ci:ci@localhost:5432/postgres npx tsx scripts/perakende-urun-olcum.ts
// Çıktı stdout'a markdown tablo.

import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const SUNUCU = process.env.OLCUM_SUNUCU_URL ?? "";
const DB_NAME = `lm_urun_olcum_${process.pid}`;
const URUN = 3500;
const GRUP = 600;

function yerelMi(raw: string): boolean {
  try {
    const u = new URL(raw);
    return /^postgres(ql)?:$/.test(u.protocol) && ["localhost", "127.0.0.1", "[::1]", "::1"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Tohumlu sözde rastgele (her koşuda aynı katalog) */
function tohum(n: number) {
  let x = n >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

/** EAN-13 (sağlama haneli) */
function ean13(govde12: string): string {
  const t = [...govde12].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return govde12 + String((10 - (t % 10)) % 10);
}

const KOKLER = ["Bedroom", "Bath", "Living", "Kitchen", "Kids", "Decor"];
const ORTA = ["Bed Linen", "Towels", "Curtains", "Table Linen", "Cushions", "Rugs"];
const ALT = ["Premium", "Everyday", "Organic", "Hotel"];
const YAPRAK = ["Cotton", "Satin", "Linen", "Microfibre", "Bamboo"];
const ADLAR = ["Duvet Cover", "Fitted Sheet", "Pillow Case", "Bath Towel", "Hand Towel", "Curtain", "Tablecloth", "Cushion Cover", "Throw", "Rug", "Bathrobe", "Blanket"];
const RENKLER = ["White", "Beige", "Grey", "Navy", "Sage", "Rose", "Sand", "Charcoal"];
const EBATLAR = ["50x70", "160x220", "200x220", "240x260", "70x140", "140x260", "90x190", "180x200"];

function ozetle(sureler: number[]): { ortanca: number; p95: number } {
  const s = [...sureler].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return { ortanca: q(0.5), p95: q(0.95) };
}

async function olc(f: () => Promise<unknown>, n = 20, isinma = 3): Promise<{ ortanca: number; p95: number }> {
  for (let i = 0; i < isinma; i++) await f();
  const sureler: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    await f();
    sureler.push(performance.now() - t);
  }
  return ozetle(sureler);
}

async function main() {
  if (!yerelMi(SUNUCU)) {
    console.error("OLCUM_SUNUCU_URL bu bilgisayardaki bir Postgres olmalı (ör. postgres://ci:ci@localhost:5432/postgres)");
    process.exit(2);
  }
  const yonetici = postgres(SUNUCU, { max: 1, onnotice: () => {} });
  await yonetici.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  await yonetici.unsafe(`CREATE DATABASE ${DB_NAME}`);
  const url = new URL(SUNUCU);
  url.pathname = `/${DB_NAME}`;
  Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "urun-olcumu-icin-en-az-otuz-iki-karakterlik-gizli-anahtar" });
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
    const k = await import("../src/server/perakende/katalog");
    const bul = await import("../src/server/perakende/urun-bul");
    const kasa = await import("../src/server/perakende/stok-kasa");
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] });
    const kisi = async (name: string, email: string, role: "admin" | "manager" | "staff", branchId: string | null) => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    const mudur = await kisi("Wanjiru", "wanjiru@olcum.test", "manager", "nairobi");
    const personel = await kisi("Otieno", "otieno@olcum.test", "staff", "nairobi");

    // ---------------------------------------------------------------- Tohum: 600 grup × 2–8 çeşit = 3.500 ürün
    const r = tohum(23);
    const sayilar = Array.from({ length: GRUP }, () => 2 + Math.floor(r() * 7));
    let toplam = sayilar.reduce((a, b) => a + b, 0);
    while (toplam !== URUN) {
      const i = Math.floor(r() * GRUP);
      if (toplam < URUN && sayilar[i] < 8) {
        sayilar[i]++;
        toplam++;
      } else if (toplam > URUN && sayilar[i] > 2) {
        sayilar[i]--;
        toplam--;
      }
    }
    const satirlar: (typeof s.perakendeUrunler.$inferInsert)[] = [];
    let n = 0;
    for (let g = 0; g < GRUP; g++) {
      const ad = ADLAR[g % ADLAR.length];
      const kategori = [KOKLER[g % KOKLER.length], ORTA[Math.floor(g / 6) % ORTA.length], ALT[Math.floor(g / 36) % ALT.length], YAPRAK[Math.floor(g / 144) % YAPRAK.length]].join(" > ");
      const fiyat = (500 + Math.floor(r() * 120) * 50) * 100;
      for (let c = 0; c < sayilar[g]; c++) {
        n++;
        satirlar.push({
          branchId: "nairobi",
          ad: `${ad} ${String(g + 1).padStart(3, "0")}`,
          barkod: ean13(`868${String(n).padStart(9, "0")}`),
          sku: `MC-${String(g + 1).padStart(3, "0")}-${String(c + 1).padStart(2, "0")}`,
          grupKodu: `MC-${String(g + 1).padStart(3, "0")}`,
          nitelikler: [
            { name: "Colour", value: RENKLER[c % RENKLER.length] },
            { name: "Size", value: EBATLAR[(g + c) % EBATLAR.length] },
          ],
          kategoriYolu: kategori,
          fiyat,
          listeFiyati: c % 5 === 0 ? fiyat + 500_00 : null,
          vergiKodu: "B",
          alisMaliyeti: Math.round(fiyat * 0.45),
          aktif: n % 40 !== 0,
          arsivlendiAt: n % 97 === 0 ? new Date() : null,
          olusturanId: mudur.id,
        });
      }
    }
    for (let i = 0; i < satirlar.length; i += 500) await db.insert(s.perakendeUrunler).values(satirlar.slice(i, i + 500));
    await db.execute("analyze perakende_urunler");
    const urunler = await db.select({ id: s.perakendeUrunler.id, barkod: s.perakendeUrunler.barkod }).from(s.perakendeUrunler);
    await kasa.kasaOzetiYaz("nairobi", { kasa: "KASA-0001-olcum", anahtar: "olcum-ozet-0001", egitim: false, an: new Date(), neden: "gun_sonu", gun: "2026-12-11", bakiyeler: urunler.map((u, i) => [u.id, (i * 7) % 23] as [number, number]), disarida: 0 }, db);
    const ornekBarkod = urunler[1733].barkod!;
    const sonSayfa = Math.ceil((await k.katalogListele(mudur, "nairobi", {}, db)).toplam / 50);

    // ---------------------------------------------------------------- Ölçüm
    const sonuc: { ne: string; hedef: number | null; o: { ortanca: number; p95: number } }[] = [];
    const ekle = async (ne: string, hedef: number | null, f: () => Promise<unknown>, tekrar?: number) => sonuc.push({ ne, hedef, o: await olc(f, tekrar) });
    await ekle("Liste: ilk sayfa (50)", 300, () => k.katalogListele(mudur, "nairobi", {}, db));
    await ekle('Liste: ad araması ("duvet")', 300, () => k.katalogListele(mudur, "nairobi", { arama: "duvet" }, db));
    await ekle("Liste: barkod araması", 300, () => k.katalogListele(mudur, "nairobi", { arama: ornekBarkod }, db));
    await ekle("Liste: stok kodu öneki (MC-12)", 300, () => k.katalogListele(mudur, "nairobi", { arama: "MC-12" }, db));
    await ekle("Liste: kategori süzgeci (Bedroom > Bed Linen)", 300, () => k.katalogListele(mudur, "nairobi", { kategori: "Bedroom > Bed Linen" }, db));
    await ekle(`Liste: son sayfa (${sonSayfa}.)`, 300, () => k.katalogListele(mudur, "nairobi", { sayfa: sonSayfa }, db));
    await ekle("Kategori ağacı", 300, () => k.katalogAgaci(mudur, "nairobi", "acik", db));
    await ekle("Ürünler sayfasının verisi (liste + ağaç + 50 stok)", 300, async () => {
      const [l] = await Promise.all([k.katalogListele(mudur, "nairobi", {}, db), k.katalogAgaci(mudur, "nairobi", "acik", db)]);
      await bul.stokGorunumleri(mudur, "nairobi", l.urunler, db);
    });
    await ekle("Barkodla ürün (Ürünler'in okutması)", 100, () => k.koduylaBul(mudur, "nairobi", ornekBarkod, db, ["katalog.yonet"]));
    await ekle("Ürün bul kartı (ürün, çeşitler, stok; personel)", 100, () => bul.urunBul(personel, "nairobi", ornekBarkod, db));
    await ekle("Toplu önizleme: 3.500 ürün (süzgecin tamamı)", null, () => k.topluOnizle(mudur, "nairobi", { suzgec: { durum: "hepsi" } }, { tur: "yuzde", yuzde: 10 }, db), 10);
    // Uygulama: her seferde yeni önizleme (hedef), süre yalnız uygulamanın
    const uygulamaSureleri: number[] = [];
    let uygulanan = 0;
    for (let i = 0; i < 5; i++) {
      const islem = { tur: "yuzde", yuzde: i % 2 ? -10 : 10 } as const;
      const on = await k.topluOnizle(mudur, "nairobi", { suzgec: { durum: "hepsi" } }, islem, db);
      const t = performance.now();
      const u = await k.topluUygula(mudur, "nairobi", islem, on.hedef, db);
      uygulamaSureleri.push(performance.now() - t);
      uygulanan = u.uygulanan;
    }
    sonuc.push({ ne: `Toplu uygulama: ${uygulanan.toLocaleString("tr-TR")} ürün (tek işlem)`, hedef: null, o: ozetle(uygulamaSureleri) });

    const ms = (v: number) => v.toFixed(1).replace(".", ",");
    console.log(`Katalog: ${URUN.toLocaleString("tr-TR")} ürün, ${GRUP} grup, 4 seviyeli kategori; stok özeti ${urunler.length.toLocaleString("tr-TR")} ürün. Node ${process.version}.\n`);
    console.log("| Ölçüm | Ortanca (ms) | p95 (ms) | Hedef |");
    console.log("| --- | ---: | ---: | --- |");
    for (const x of sonuc) {
      const durum = x.hedef == null ? "–" : x.o.ortanca < x.hedef ? `< ${x.hedef} ms` : `AŞTI (< ${x.hedef} ms)`;
      if (x.hedef != null && x.o.ortanca >= x.hedef) kod = 1;
      console.log(`| ${x.ne} | ${ms(x.o.ortanca)} | ${ms(x.o.p95)} | ${durum} |`);
    }
    console.log(`\nJSON ${JSON.stringify(sonuc.map((x) => ({ ne: x.ne, ortanca: Math.round(x.o.ortanca * 10) / 10, p95: Math.round(x.o.p95 * 10) / 10 })))}`);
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
