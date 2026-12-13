// Mağazanın ürün ekranlarının ölçümü (KP-23; docs/PERAKENDE-KATALOG.md §9.7): Madame Coco ölçeğinde 3.500 ürünlük katalogda
// (600 grup × 2–8 çeşit, 4 seviyeli kategori, renk ve ebat nitelikleri, her ürünün stok özeti) veri katmanının süreleri.
//
// Ölçülen (her biri 3 ısınmadan sonra 20 kez; ortanca ve p95, milisaniye):
//   liste       ilk sayfa (50), ad araması ("duvet"), barkod araması, stok kodu öneki, kategori süzgeci (2. seviye), son
//               sayfa; ve Ürünler sayfasının bütün verisi (liste + ağaç + 50 ürünün son bilinen stoğu)
//   ağaç        kategori ağacı (yol başına sayı)
//   barkod      okutulan barkodla ürün (Ürünler'in okutması) ve Ürün bul'un kartı (ürün, çeşitleri, stoğu)
//   toplu       3.500 ürünün önizlemesi (süzgecin tamamı) ve uygulaması (tek işlem; 5 kez, %+10 ve %-10 sırayla)
//   içe aktarma (KP-21; §10.11) exceljs ile üretilmiş XLSX: 3.500 satırın önizlemesi (okuma + plan + taslak), 3.500
//               güncellemenin uygulaması, aynı dosyanın ikinci önizlemesi ve geri alma (aynı katalogda 1 ısınma + 5 tur);
//               3.500 yeni ürünün uygulaması ve geri alınması (5 boş şube); 10.000 satırın önizlemesi ve uygulaması, 10.000
//               satırlık dosyanın ve raporun boyutu (yalnız raporlanır); 10.000 ürünün indirilen katalog dosyası ve
//               raporu (yazma süresi ve base64 boyutu: yanıt hedefi < 3 MB); sürecin en yüksek rss'i
// Hedefler: liste ve arama < 300 ms, barkod < 100 ms (ortanca); içe aktarmanın önizlemeleri < 2 sn, uygulama ve geri alma
// < 3 sn (p95). Aşan satır "AŞTI" yazılır; çıkış kodu 1 olur.
//
// Betik yalnız bu bilgisayardaki sunucuya bağlanır (localhost; başka adres reddedilir) ve o sunucuda KENDİ geçici
// veritabanını açar (lm_urun_olcum_<pid>), sonunda siler: başka veritabanına dokunmaz.
//   OLCUM_SUNUCU_URL=postgres://ci:ci@localhost:5432/postgres npx tsx scripts/perakende-urun-olcum.ts
// Çıktı stdout'a markdown tablo.

import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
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

/** exceljs ile tek sayfalık XLSX */
async function kitap(basliklar: string[], satirlar: unknown[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(basliklar);
  for (const r of satirlar) ws.addRow(r);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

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
    const boyutlar: string[] = [];
    const sonuc: { ne: string; hedef: number | null; olcut?: "p95"; o: { ortanca: number; p95: number } }[] = [];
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

    // ---------------------------------------------------------------- İçe aktarma (KP-21)
    const ice = await import("../src/server/perakende/ice-aktarma");
    let rssEnCok = process.memoryUsage().rss;
    const rss = () => void (rssEnCok = Math.max(rssEnCok, process.memoryUsage().rss));
    const sure = async <T>(liste: number[] | null, f: () => Promise<T>): Promise<T> => {
      const t = performance.now();
      const v = await f();
      liste?.push(performance.now() - t);
      rss();
      return v;
    };
    const onizleme = async (x: typeof mudur, sube: string, bayt: Uint8Array, liste: number[] | null) => {
      const on = await sure(liste, () => ice.iceAktarmaOnizle(x, sube, { ad: "products.xlsx", bayt }, db));
      if (on.tur !== "onizleme") throw new Error(`önizleme olmadı: ${JSON.stringify(on).slice(0, 300)}`);
      return on;
    };
    const ana = await kisi("Asıl", "asil@olcum.test", "admin", null);
    const U = s.perakendeUrunler;
    const MAGAZA = { kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] } as const;
    const BASLIK = ["SKU", "Barcode", "Name", "Price (KES)", "Category", "Attribute: Colour", "Attribute: Size"];
    const yeniSatirlar = (adet: number, onek: string) =>
      Array.from({ length: adet }, (_, i) => [`${onek}-${String(i + 1).padStart(5, "0")}`, ean13(`869${String(i + 1).padStart(9, "0")}`), `${ADLAR[i % ADLAR.length]} ${onek} ${i + 1}`, 990 + (i % 40) * 10, "Bedroom > Bed Linen > Premium > Cotton", RENKLER[i % RENKLER.length], EBATLAR[i % EBATLAR.length]]);

    // Güncelleme: Nairobi'nin 3.500 ürünü (arşiv ve liste fiyatı kalkar, fiyat tam KES), dosyada her ürünün fiyatı +10 KES
    await db.execute(sql`update perakende_urunler set fiyat = greatest(100, round(fiyat / 100.0)::int * 100), liste_fiyati = null, arsivlendi_at = null where branch_id = 'nairobi'`);
    const katalog = await db.select().from(U).where(eq(U.branchId, "nairobi")).orderBy(asc(U.id));
    const nit = (u: (typeof katalog)[number], ad: string) => u.nitelikler.find((x) => x.name === ad)?.value ?? null;
    const guncelDosya = await kitap(
      BASLIK,
      katalog.map((u) => [u.sku, u.barkod, u.ad, u.fiyat / 100 + 10, u.kategoriYolu, nit(u, "Colour"), nit(u, "Size")]),
    );
    const iOnizleme: number[] = [];
    const iGuncel: number[] = [];
    const iIkinci: number[] = [];
    const iGeriGuncel: number[] = [];
    for (let tur = 0; tur < 6; tur++) {
      const olc = tur > 0;
      const on = await onizleme(mudur, "nairobi", guncelDosya, olc ? iOnizleme : null);
      if (on.sayilar.guncel !== URUN || on.sayilar.hatali) throw new Error(`güncelleme sayısı ${JSON.stringify(on.sayilar)}`);
      const u = await sure(olc ? iGuncel : null, () => ice.iceAktarmaUygula(mudur, "nairobi", on.aktarmaId, on.planOzeti, db));
      const iki = await onizleme(mudur, "nairobi", guncelDosya, olc ? iIkinci : null);
      if (iki.sayilar.guncel || iki.sayilar.yeni) throw new Error(`ikinci önizleme ${JSON.stringify(iki.sayilar)}`);
      const g = await ice.iceAktarmaGeriAlOnizle(mudur, "nairobi", u.aktarmaId, db);
      const r = await sure(olc ? iGeriGuncel : null, () => ice.iceAktarmaGeriAl(mudur, "nairobi", u.aktarmaId, g.planOzeti, db));
      if (r.geriDonen !== URUN) throw new Error(`geri alma ${JSON.stringify(r)}`);
    }
    sonuc.push({ ne: "İçe aktarma: 3.500 satır önizleme (okuma + plan + taslak)", hedef: 2000, olcut: "p95", o: ozetle(iOnizleme) });
    sonuc.push({ ne: "İçe aktarma: 3.500 güncellemenin uygulanması", hedef: 3000, olcut: "p95", o: ozetle(iGuncel) });
    sonuc.push({ ne: "İçe aktarma: aynı dosyanın ikinci önizlemesi (0 işlem)", hedef: 2000, olcut: "p95", o: ozetle(iIkinci) });
    sonuc.push({ ne: "İçe aktarma: 3.500 güncellemenin geri alınması", hedef: 3000, olcut: "p95", o: ozetle(iGeriGuncel) });

    // Yeni ürün: her turda boş bir şube (5 şube), 3.500 yeni ürün; geri alma 3.500 ürünü arşivler
    const yeniDosya = await kitap(BASLIK, yeniSatirlar(URUN, "NW"));
    const iYeni: number[] = [];
    const iGeriYeni: number[] = [];
    for (let tur = 0; tur < 5; tur++) {
      const sube = `olcum${tur + 1}`;
      await db.insert(s.branches).values({ id: sube, name: `Olcum ${tur + 1}`, sortOrder: 10 + tur, ...MAGAZA, features: [...MAGAZA.features] });
      const on = await onizleme(ana, sube, yeniDosya, null);
      if (on.sayilar.yeni !== URUN) throw new Error(`yeni ürün sayısı ${JSON.stringify(on.sayilar)}`);
      const u = await sure(iYeni, () => ice.iceAktarmaUygula(ana, sube, on.aktarmaId, on.planOzeti, db));
      const g = await ice.iceAktarmaGeriAlOnizle(ana, sube, u.aktarmaId, db);
      const r = await sure(iGeriYeni, () => ice.iceAktarmaGeriAl(ana, sube, u.aktarmaId, g.planOzeti, db));
      if (r.arsivlenen !== URUN) throw new Error(`geri alma ${JSON.stringify(r)}`);
    }
    sonuc.push({ ne: "İçe aktarma: 3.500 yeni ürünün uygulanması", hedef: 3000, olcut: "p95", o: ozetle(iYeni) });
    sonuc.push({ ne: "İçe aktarma: 3.500 yeni ürünün geri alınması (arşiv)", hedef: 3000, olcut: "p95", o: ozetle(iGeriYeni) });

    // 10.000 satır: boş şubede önizleme ve uygulama (bir kez; yalnız raporlanır), dosyanın ve raporun boyutu
    await db.insert(s.branches).values({ id: "onbin", name: "On bin", sortOrder: 20, ...MAGAZA, features: [...MAGAZA.features] });
    const onBin = await kitap(BASLIK, yeniSatirlar(10_000, "TK"));
    const bOnizleme: number[] = [];
    const bUygulama: number[] = [];
    const on10 = await onizleme(ana, "onbin", onBin, bOnizleme);
    if (on10.sayilar.yeni !== 10_000) throw new Error(`10.000 satır ${JSON.stringify(on10.sayilar)}`);
    const raporBayt = Number(((await db.execute(sql`select octet_length(rapor::text) as n from perakende_ice_aktarmalar where id = ${on10.aktarmaId}`)) as unknown as { n: number }[])[0].n);
    const girdiBayt = Number(((await db.execute(sql`select octet_length(girdi::text) as n from perakende_ice_aktarmalar where id = ${on10.aktarmaId}`)) as unknown as { n: number }[])[0].n);
    await sure(bUygulama, () => ice.iceAktarmaUygula(ana, "onbin", on10.aktarmaId, on10.planOzeti, db));
    const onBinSayi = (await db.select({ n: sql<number>`count(*)` }).from(U).where(and(eq(U.branchId, "onbin")))).map((r) => Number(r.n))[0];
    if (onBinSayi !== 10_000) throw new Error(`10.000 ürün yazılmadı: ${onBinSayi}`);
    sonuc.push({ ne: "İçe aktarma: 10.000 satır önizleme (bir kez)", hedef: null, o: ozetle(bOnizleme) });
    sonuc.push({ ne: "İçe aktarma: 10.000 yeni ürünün uygulanması (bir kez)", hedef: null, o: ozetle(bUygulama) });
    // İndirilen dosyalar (eylemin yanıtı base64): 10.000 ürünün kataloğu (yöneticinin, Cost ile) ve 10.000 satırlık raporu
    const bKatalog: number[] = [];
    const bRapor: number[] = [];
    const katalog10 = await sure(bKatalog, () => ice.iceAktarmaDosyasi(ana, "onbin", "katalog", null, db));
    const rapor10 = await sure(bRapor, () => ice.iceAktarmaDosyasi(ana, "onbin", "rapor", on10.aktarmaId, db));
    sonuc.push({ ne: "İçe aktarma: 10.000 ürünün kataloğunu yazma (bir kez)", hedef: null, o: ozetle(bKatalog) });
    sonuc.push({ ne: "İçe aktarma: 10.000 satırlık raporu yazma (bir kez)", hedef: null, o: ozetle(bRapor) });
    const mb = (v: number) => (v / 1024 / 1024).toFixed(2).replace(".", ",");
    const base64 = (v: number) => Math.ceil(v / 3) * 4;
    const YANIT_HEDEFI = 3 * 1024 * 1024;
    for (const [ad, d] of [
      ["10.000 ürünün katalog dosyası", katalog10],
      ["10.000 satırlık rapor dosyası", rapor10],
    ] as const) {
      const b64 = base64(d.bayt.length);
      if (b64 >= YANIT_HEDEFI) kod = 1;
      boyutlar.push(`${ad} (.xlsx): ${mb(d.bayt.length)} MB, base64 ${mb(b64)} MB${b64 >= YANIT_HEDEFI ? " AŞTI (< 3 MB)" : " (hedef < 3 MB)"}`);
    }
    boyutlar.push(
      `10.000 satırlık XLSX (exceljs, 7 sütun): ${mb(onBin.length)} MB, base64 ${mb(base64(onBin.length))} MB`,
      `10.000 satırlık aktarmanın taslak girdisi (JSON): ${mb(girdiBayt)} MB; fark raporu (JSON): ${mb(raporBayt)} MB, base64 ${mb(base64(raporBayt))} MB`,
      `Sürecin en yüksek rss'i (içe aktarma ölçümleri boyunca): ${mb(rssEnCok)} MB`,
    );

    const ms = (v: number) => v.toFixed(1).replace(".", ",");
    console.log(`Katalog: ${URUN.toLocaleString("tr-TR")} ürün, ${GRUP} grup, 4 seviyeli kategori; stok özeti ${urunler.length.toLocaleString("tr-TR")} ürün. Node ${process.version}.\n`);
    console.log("| Ölçüm | Ortanca (ms) | p95 (ms) | Hedef |");
    console.log("| --- | ---: | ---: | --- |");
    for (const x of sonuc) {
      const deger = x.olcut === "p95" ? x.o.p95 : x.o.ortanca;
      const hedef = x.hedef == null ? "" : `< ${x.hedef} ms${x.olcut === "p95" ? " (p95)" : ""}`;
      const durum = x.hedef == null ? "–" : deger < x.hedef ? hedef : `AŞTI (${hedef})`;
      if (x.hedef != null && deger >= x.hedef) kod = 1;
      console.log(`| ${x.ne} | ${ms(x.o.ortanca)} | ${ms(x.o.p95)} | ${durum} |`);
    }
    if (boyutlar.length) console.log(`\n${boyutlar.map((x) => `- ${x}`).join("\n")}`);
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
