// Raporların dışa aktarılan dosyası (.xlsx) (docs/RAPORLAR.md › Dışa aktarma), gerçek Postgres'te. Para altınının kurulumu
// (tests/helpers/para-altin-db.ts, "verili": Tuzla, Marina ve şilinle çalışan mağaza Nairobi):
// - her raporun ekranı çizilir, ekrandaki düğmenin adresi uçtan indirilir; dosyanın her satırı ekrandakiyle aynıdır (sayı
//   ekranın biçimiyle yazılınca ekrandaki metni verir), toplamlar dahil;
// - yetki uçta: personel hiçbirini, müdür yalnız İşçilik / ciro'yu (kendi şubesi, tutarsız, günlük görünümsüz) alır; sınırlı
//   yönetici yalnız şubelerini; bilinmeyen rapor, bilinmeyen, kapalı ve görülmeyen şube aynı reddi alır;
// - para biriminde kapalı rapor dosya olarak da kapalı; mağazanın Kaçak raporu ve Kayıp önleme şubenin parasıyla, TL yok;
// - Kaçak raporu "Tümü"de toplamın dışında kalan şubeyi öbür raporlar gibi yazar;
// - formüle benzeyen kişi ve malzeme adı düz metin.
//
// RAPOR_DOSYASI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/rapor-dosyasi-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, mock, test } from "node:test";

import { and, eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { tutucuyla } from "../src/server/auth/istek-tutucusu";
import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam, SIMDI, yeniIstek } from "./helpers/para-altin-db";
import { dosyaTablolari, type DosyaTablosu, ekranTablolari, type EkranTablosu, kitapYazisi } from "./helpers/rapor-dosyasi";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.RAPOR_DOSYASI_TEST_DATABASE_URL;
const DB_NAME = `lm_rapor_dosyasi_${process.pid}`;
/** Formüle benzeyen adlar: kasayı sayan ve malzeme */
const FORMUL_KISI = "=1+1 Kasa";
const FORMUL_MALZEME = "+Süt @1";

type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
type Rapor = "karsilastirma" | "iscilik" | "kacak" | "kayip";
const MODUL: Record<Rapor, string> = { karsilastirma: "page", iscilik: "iscilik/page", kacak: "kacak/page", kayip: "kayip/page" };

describe("Raporların dışa aktarılan dosyası (.xlsx), veritabanında", { skip: !SERVER_URL && "RAPOR_DOSYASI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let GET: (r: never) => Promise<Response>;
  const sayfa = {} as Record<Rapor, Sayfa>;
  let sinirli = 0;

  const ekran = async (r: Rapor, sp: Record<string, string> = {}) => {
    const dis = sayfa[r]({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    // Şubelerle sınırlı yöneticinin oturumu yalnız tutucu içinde okunur (Next'te sayfanın çizimi kurar)
    return tutucuyla(() => ciz(dis.props.children));
  };
  const dugme = (html: string): string | null => /href="(\/api\/export\/rapor[^"]*)"/.exec(html)?.[1] ?? null;
  const indir = (adres: string) => GET({ nextUrl: new URL(`http://panel.test${adres}`) } as never);
  const kitap = async (res: Response) => {
    assert.equal(res.status, 200, res.status === 200 ? "" : await res.clone().text());
    assert.match(res.headers.get("Content-Type") ?? "", /spreadsheetml/);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    for (const ws of wb.worksheets) ws.eachRow((r) => r.eachCell((c) => assert.ok(!(Number.isInteger(c.value) && c.numFmt === "#,##0.###"), `${ws.name} ${c.address}: tam sayı "5," görünür`)));
    return wb;
  };
  const dosyaAdi = (res: Response) => /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  /** Ekranı çizer, ekrandaki düğmenin adresini indirir */
  const ikisi = async (r: Rapor, sp: Record<string, string> = {}) => {
    const html = await ekran(r, sp);
    const adres = dugme(html);
    assert.ok(adres, `${r} ${JSON.stringify(sp)}: indirme düğmesi yok\n${metin(html).slice(0, 400)}`);
    const res = await indir(adres);
    return { html, adres, ad: dosyaAdi(res), wb: await kitap(res) };
  };
  const secim = async (kim: number, sube: string, locale: Dil | null = "tr") => {
    await o.db.update(s.users).set({ locale }).where(eq(s.users.id, kim));
    await girisYap(o, kim, sube);
  };

  /** Dosyanın sayısı ekranın biçimiyle: tutar, yüzde, adet; boş hücre ekranın "—"si */
  const yaz = (c: ExcelJS.Cell, dil: Dil, birim: string): string => {
    const b = ortakBicim(dil);
    const v = c.value;
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v !== "number") return String(v);
    if (/%/.test(c.numFmt)) return b.pct(v, /\.0/.test(c.numFmt) ? 1 : 0);
    if (/₺|KES/.test(c.numFmt)) return b.paraBicimi(birim).tl(v);
    return b.num(v, 2);
  };
  const bosluksuz = (x: string) => x.replace(/\s+/g, "");
  /** Ekranın ve dosyanın aynı başlıklı sütunları satır satır aynı ("+" işareti ekranın süsü) */
  const ayni = (e: EkranTablosu, d: DosyaTablosu, dil: Dil = "tr", birim = "TRY", o2: { atla?: string[]; ilkSutun?: boolean } = {}) => {
    const yer = `${d.sayfa} [${d.sutunlar.join(", ")}]`;
    assert.equal(d.satirlar.length, e.satirlar.length, `${yer}: satır sayısı`);
    let bakilan = 0;
    e.sutunlar.forEach((ad, i) => {
      if (o2.atla?.includes(ad)) return;
      const j = d.sutunlar.indexOf(ad);
      assert.ok(j >= 0, `${yer}: ekrandaki “${ad}” sütunu dosyada yok`);
      e.satirlar.forEach((satir, r) => {
        // Etiket hücresinin altındaki gri döküm ve rozet dosyada ayrı sütundadır
        if (i === 0) return assert.ok(satir[0].startsWith(yaz(d.satirlar[r][j], dil, birim).trim()), `${yer} ${r}: “${satir[0]}”`);
        const ekranda = (satir[i] ?? "") === "" ? "—" : satir[i].replace(/^\+/, "");
        assert.equal(bosluksuz(yaz(d.satirlar[r][j], dil, birim)), bosluksuz(ekranda), `${yer} satır ${r} (${satir[0]}) “${ad}”`);
        bakilan++;
      });
    });
    return bakilan;
  };

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    const [y] = await o.db.insert(s.users).values({ name: "Sınırlı Yönetici", email: "sinirli@ornek.com", role: "admin", branchId: null, branchScoped: true, passwordHash: "x" }).returning({ id: s.users.id });
    sinirli = y.id;
    await o.db.insert(s.userBranchScopes).values(["marina", KENYA.id].map((branchId) => ({ userId: sinirli, branchId })));
    // Marina'nın kasasını sayan formüle benzeyen adla
    await o.db.update(s.cashReports).set({ countedBy: null, countedByName: FORMUL_KISI, submittedBy: null, submittedByName: FORMUL_KISI, cashDiff: -120 }).where(and(eq(s.cashReports.branchId, "marina"), eq(s.cashReports.date, o.seed.d1)));
    // Kayıp önleme'nin "Çalıştığı günler"i: Tuzla'nın on Eylül günü; Can ilk beşinde (kasa eksik), Deniz tek gün çalıştı
    for (let g = 1; g <= 10; g++) {
      const date = `2026-09-${String(g).padStart(2, "0")}`;
      const eksik = g <= 5 ? -300 - g : g % 2;
      await o.db.insert(s.cashReports).values({ date, branchId: "tuzla", receipts: 50, zTotal: 5_000, cash: 2_000, card: 3_000, countedCash: 2_000 + eksik, cashDiff: eksik, discounts: 10 * g, offRevenue: 0, countedByName: "Can", submittedByName: "Can" });
      const kim = [g <= 5 ? "Can" : "Ece", ...(g === 3 ? ["Deniz"] : [])];
      await o.db.insert(s.shifts).values(kim.map((ad) => ({ branchId: "tuzla", date, personRef: `n:${ad}`, personName: ad, kind: "work" as const, startMin: 540, endMin: 1020 })));
    }
    // Kafenin Kaçak raporu Ocak'ta okunur: Marina 1 Kasım'da geçti, Kasım ve Aralık sonu sayıldı (tests/raporlar-db.test.ts'in kurgusu)
    const [sut] = await o.db.insert(s.ingredients).values({ name: FORMUL_MALZEME, category: "Süt", unit: "ml", countUnit: "LT", packageSize: 1000, packagePrice: 40 }).returning();
    const [cay] = await o.db.insert(s.ingredients).values({ name: "Fiyatsız çay", category: "Çay", unit: "gr", countUnit: "KG", packageSize: 1000, packagePrice: 0 }).returning();
    const [seker] = await o.db.insert(s.ingredients).values({ name: "Şeker", category: "Kuru", unit: "gr", countUnit: "KG", packageSize: 1000, packagePrice: 25 }).returning();
    const [kat] = await o.db.select({ id: s.categories.id }).from(s.categories).limit(1);
    const [latte] = await o.db.insert(s.products).values({ categoryId: kat.id, name: "Deneme Latte", size: "Tek", price: 100 }).returning();
    await o.db.insert(s.recipeItems).values({ productId: latte.id, ingredientId: sut.id, qty: 200 });
    await o.db.insert(s.stockCounts).values([
      { month: "2026-11", branchId: "marina", ingredientId: sut.id, qty: 10, factor: 1000 },
      { month: "2026-12", branchId: "marina", ingredientId: sut.id, qty: 5, factor: 1000 },
      { month: "2026-11", branchId: "marina", ingredientId: cay.id, qty: 1, factor: 1000 },
      { month: "2026-12", branchId: "marina", ingredientId: cay.id, qty: 2, factor: 1000 },
      { month: "2026-11", branchId: "marina", ingredientId: seker.id, qty: 1, factor: 1000 },
      { month: "2026-12", branchId: "marina", ingredientId: seker.id, qty: 3.5, factor: 1000 },
    ]).onConflictDoNothing();
    await o.db.insert(s.posDailySales).values({ date: "2026-12-10", branchId: "marina", posName: "DENEME LATTE", productId: latte.id, qty: 20, revenue: 2_000 });
    // Mağazanın Kaçak raporu: bir onaylı sayım
    await o.db.update(s.branches).set({ features: ["stok"] }).where(eq(s.branches.id, KENYA.id));
    const urun = async (ad: string, sku: string, alisMaliyeti: number | null) =>
      (await o.db.insert(s.perakendeUrunler).values({ branchId: KENYA.id, ad, sku, fiyat: 500_000, alisMaliyeti }).returning({ id: s.perakendeUrunler.id }))[0].id;
    const [havlu, carsaf, yastik] = [await urun("=Towel", "TW-1", 120_000), await urun("Bedsheet", "BS-2", 250_000), await urun("Pillow", "PL-3", null)];
    const an = new Date(`${o.ay}-10T09:00:00Z`);
    const [b] = await o.db.insert(s.magazaStokBelgeleri).values({ branchId: KENYA.id, tur: "sayim", durum: "uygulandi", surum: 1, kapsam: "tam", acilis: false, egitim: false, bittiAt: an, onaylandiAt: an }).returning({ id: s.magazaStokBelgeleri.id });
    await o.db.insert(s.magazaStokBelgeSatirlari).values([
      { belgeId: b.id, urunId: havlu, sayilan: 7, beklenen: 10, fark: -3 },
      { belgeId: b.id, urunId: carsaf, sayilan: 12, beklenen: 10, fark: 2 },
      { belgeId: b.id, urunId: yastik, sayilan: 1, beklenen: 3, fark: -2 },
    ]);
    istemciKancalari("/panel/raporlar");
    for (const r of Object.keys(MODUL) as Rapor[]) sayfa[r] = (await import(`../src/app/panel/raporlar/${MODUL[r]}`)).default as Sayfa;
    GET = (await import("../src/app/api/export/rapor/route")).GET as never;
  });
  after(async () => {
    await o?.kapat();
  });

  test("Şube karşılaştırma: her dönemin her satırı ekrandakiyle aynı; Tümü'de toplamın dışındaki şube yazılı", async () => {
    for (const [sube, sp] of [[ALL_BRANCHES, {}], [ALL_BRANCHES, { ay: "2026-10", sure: "1" }], ["marina", { sure: "6" }]] as [string, Record<string, string>][]) {
      await secim(o.users.admin, sube);
      const { html, wb, ad } = await ikisi("karsilastirma", sp);
      const e = ekranTablolari(html);
      const d = dosyaTablolari(wb);
      assert.equal(d.length, e.length, `${sube}: dönem sayısı`);
      assert.ok(e.length >= 1 && e.reduce((a, t, i) => a + ayni(t, d[i]), 0) >= 19, sube);
      assert.match(ad ?? "", /^laffogato-sube-karsilastirma-2026-\d\d(-2026-\d\d)?(-marina)?\.xlsx$/);
      const yazi = kitapYazisi(wb);
      assert.equal(/Toplamda yok: Nairobi \(Kenya şilini\)/.test(yazi), sube === ALL_BRANCHES, `${sube}: toplamda yok`);
      assert.equal(/data-toplamda-yok/.test(html), sube === ALL_BRANCHES);
    }
  });

  test("İşçilik / ciro: haftalık ve günlük görünüm, ay satırı ve Şubelerin toplamı ekrandakiyle aynı", async () => {
    for (const sp of [{}, { gorunum: "gun" }, { ay: "2026-10", gorunum: "gun" }] as Record<string, string>[]) {
      await secim(o.users.admin, ALL_BRANCHES);
      const { html, wb } = await ikisi("iscilik", sp);
      const e = ekranTablolari(html);
      const d = dosyaTablolari(wb);
      assert.equal(d.length, e.length, "ay ve şube tabloları");
      assert.ok(d[0].sutunlar.includes("İşçilik"), "yönetici tutarı görür");
      assert.equal(String(d[0].satirlar.at(-1)![0].value), "Şubelerin toplamı");
      assert.ok(e.reduce((a, t, i) => a + ayni(t, d[i]), 0) > 10);
      if (sp.gorunum) assert.ok(d.some((t) => t.satirlar.some((x) => x[0].value === "Günlerin toplamı")), "günlerin toplamı");
    }
  });

  test("dosyanın adı: Yan yana kipinde şube seçiliyken dosya bütün şubelerin, adında tek şube yok; tek şubenin dosyasında var", async () => {
    await secim(o.users.admin, "marina");
    try {
      for (const [mod, tek] of [["firma", false], ["sube", true]] as const) {
        await o.db.update(s.users).set({ branchView: { karsilastirma: mod } }).where(eq(s.users.id, o.users.admin));
        for (const [r, sutun] of [["karsilastirma", (t: DosyaTablosu) => t.sutunlar], ["iscilik", (t: DosyaTablosu) => t.satirlar.map((x) => String(x[0].value))]] as [Rapor, (t: DosyaTablosu) => string[]][]) {
          yeniIstek();
          const { wb, ad } = await ikisi(r, { ay: "2026-10", sure: "1" });
          assert.equal(sutun(dosyaTablolari(wb)[0]).includes("Tuzla"), !tek, `${r} ${mod}: Tuzla`);
          assert.equal(/-marina\.xlsx$/.test(ad ?? ""), tek, `${r} ${mod}: ${ad}`);
        }
      }
    } finally {
      await o.db.update(s.users).set({ branchView: {} }).where(eq(s.users.id, o.users.admin));
    }
  });

  test("İşçilik / ciro, müdür: yalnız kendi şubesi, tutarsız; günlük görünüm adresle istense de haftalık; öbür şube reddedilir", async () => {
    await secim(o.users.marinaManager, "marina");
    const { html, adres, wb } = await ikisi("iscilik", { gorunum: "gun" });
    assert.doesNotMatch(adres, /gorunum=gun/);
    const d = dosyaTablolari(wb);
    ekranTablolari(html).forEach((t, i) => ayni(t, d[i]));
    for (const x of [wb, await kitap(await indir(`/api/export/rapor?rapor=iscilik&ay=${o.ay}&gorunum=gun&sube=marina`)), await kitap(await indir("/api/export/rapor?rapor=iscilik"))]) {
      for (const t of dosyaTablolari(x)) {
        assert.ok(!t.sutunlar.includes("İşçilik") && t.sutunlar[0] !== "Gün", t.sutunlar.join(", "));
        // Tam hassas oran × kuruşlu ciro işçiliğin tutarını verirdi: müdürün dosyasında ikisi de ekrandaki yuvarlamayla
        for (const c of t.satirlar.flat()) if (typeof c.value === "number") assert.equal(c.value, /%/.test(c.numFmt) ? Number(c.value.toFixed(3)) : Math.round(c.value), `${t.sayfa} ${c.address}: ekrandan ayrıntılı`);
      }
      assert.doesNotMatch(kitapYazisi(x), /Tuzla|TZMARK|Nairobi/, "öbür şube yok");
    }
    const [ay] = d;
    assert.ok(ay.satirlar.some((x) => typeof x[1].value === "number" && typeof x[2].value === "number"), "örnekte ciro ve oran var");
    // Yöneticinin dosyası olduğu gibi: yuvarlanmamış
    await secim(o.users.admin, "marina");
    const [yonetici] = dosyaTablolari((await ikisi("iscilik")).wb);
    assert.ok(yonetici.satirlar[0].some((c) => typeof c.value === "number" && c.value !== Number(c.value.toFixed(3))), "yöneticininki yuvarlanmaz");
    await secim(o.users.marinaManager, "marina");
    const ret = await indir(`/api/export/rapor?rapor=iscilik&ay=${o.ay}&sube=tuzla`);
    assert.deepEqual([ret.status, await ret.text()], [404, "Şube bulunamadı."]);
    for (const r of ["karsilastirma", "kacak", "kayip"]) assert.equal((await indir(`/api/export/rapor?rapor=${r}&sube=marina`)).status, 403, r);
  });

  test("Kayıp önleme: dört tablo ekrandakiyle aynı; formüle benzeyen kişi adı düz metin; şilinle çalışan mağazada TL yok", async () => {
    for (const [sube, sp] of [[ALL_BRANCHES, {}], ["marina", { sure: "1" }]] as [string, Record<string, string>][]) {
      await secim(o.users.admin, sube);
      const { html, wb } = await ikisi("kayip", sp);
      const e = ekranTablolari(html);
      const d = dosyaTablolari(wb);
      assert.equal(d.length, e.length, `${sube}: tablo sayısı`);
      // Ekranın "AsilPOS'tan gelmeyenler" bildirimi dosyada da; eski kasanın cümlesi yalnız eski kasa günü olan dönemde
      const dosyada = kitapYazisi(wb);
      const bildirim = /AsilPOS şunları göndermiyor:.*?çalıştığı günlerle karşılaştırılır\./.exec(metin(html).replace(/\s+/g, " "))?.[0];
      assert.ok(bildirim && dosyada.includes(`AsilPOS'tan gelmeyenler: kişiye yazılamaz: ${bildirim}`), `${sube}: ${bildirim}`);
      assert.equal(dosyada.includes("Eski kasa günleri de iptal göndermez"), sube === ALL_BRANCHES, sube);
      assert.doesNotMatch(dosyada, /▲/, "dosyada işaret değil Dikkat sütunu var");
      const olcu = ["Kasa farkı", "İptal", "İkram / ödenmez", "İndirim"];
      e.forEach((t, i) => {
        // Çalıştığı günler: ekran hücresi "ortalama sapma …" iki satırdır, dosyada iki sütun
        const gunler = t.sutunlar.includes(olcu[0]);
        ayni(t, d[i], "tr", "TRY", gunler ? { atla: olcu } : {});
        if (!gunler) return;
        if (sube === ALL_BRANCHES) {
          const sutun = (ad: string) => d[i].satirlar.map((x) => x[d[i].sutunlar.indexOf(ad)].value);
          assert.deepEqual(sutun("Kişi").sort(), ["Can", "Deniz", "Ece"], "çalışanlar");
          assert.ok(sutun("Dikkat").includes("Kasa farkı") && sutun("İptal").includes("gelmiyor") && sutun("Kasa farkı · Sapma").includes("az gün"), "sapma, gelmeyen ölçü ve az gün örnekte");
          assert.equal(sutun("Dikkat").flatMap((x) => (x ? String(x).split(", ") : [])).length, html.match(/▲ sapma/g)?.length, "ekranın ▲ işaretleri");
        }
        for (const ad of olcu) {
          const [a, b] = [t.sutunlar.indexOf(ad), d[i].sutunlar.indexOf(ad)];
          t.satirlar.forEach((satir, r) => {
            const [deger, sapma] = [d[i].satirlar[r][b], d[i].satirlar[r][b + 1]];
            const beklenen = `${yaz(deger, "tr", "TRY")}${sapma.value === null ? "" : typeof sapma.value === "number" ? `sapma${yaz(sapma, "tr", "TRY")}` : sapma.value}`;
            assert.equal(bosluksuz(satir[a]).replace(/\+/g, ""), bosluksuz(beklenen), `${ad} ${satir[0]}`);
          });
        }
      });
      const kisi = d.flatMap((t) => t.satirlar.map((x) => x[0])).find((c) => c.value === FORMUL_KISI);
      assert.equal(kisi?.type, ExcelJS.ValueType.String, "formüle benzeyen ad metin hücresi");
      assert.equal(/Tuzla|TZMARK/.test(kitapYazisi(wb)), sube === ALL_BRANCHES, `${sube}: öbür şube yalnız Tümü'de`);
    }
    await secim(o.users.admin, KENYA.id);
    const { html, wb, ad } = await ikisi("kayip");
    const d = dosyaTablolari(wb);
    ekranTablolari(html).forEach((t, i) => ayni(t, d[i], "tr", "KES", { atla: ["Kasa farkı", "İptal", "İkram / ödenmez", "İndirim"] }));
    assert.match(ad ?? "", /^asil-panel-kayip-onleme-.*-nairobi\.xlsx$/);
    const bicimler = wb.worksheets.flatMap((ws) => ws.getRows(1, ws.rowCount)!.flatMap((r) => [1, 2, 3, 4, 5, 6, 7, 8].map((c) => String(r.getCell(c).numFmt ?? ""))));
    assert.doesNotMatch(`${kitapYazisi(wb)}\n${bicimler.join("\n")}`, /₺|\bTL\b/);
  });

  test("Kaçak raporu, kafe: üç toplam ve bütün kalemler ekrandakiyle aynı; malzeme adı düz metin; şube seçilmeden dosya yok", async () => {
    mock.timers.setTime(new Date("2027-01-10T12:00:00+03:00").getTime());
    try {
      await secim(o.users.admin, "marina");
      const { html, wb, ad } = await ikisi("kacak", { ay: "2026-12" });
      assert.equal(ad, "laffogato-kacak-raporu-2026-12-marina.xlsx");
      const [ozet, kalemler] = dosyaTablolari(wb);
      const yazi = metin(html).replace(/\s+/g, " ");
      const [kacak, fazla, net] = ozet.satirlar.map((x) => ({ ad: String(x[0].value), deger: yaz(x[1], "tr", "TRY") }));
      for (const x of [kacak, fazla, net]) assert.ok(bosluksuz(yazi).includes(bosluksuz(`${x.ad}${x.deger}`)), `${x.ad} ${x.deger}\n${yazi.slice(0, 900)}`);
      assert.deepEqual(ozet.satirlar.map((x) => x[1].value), [32, 62.5, 30.5], "kaçak, fazla ve net ayrı rakamlar");
      const e = ekranTablolari(html).at(-1)!;
      // Ekranda miktar birimiyle yazılır ("5,8 LT"); dosyada birim ayrı sütunda, sayı sayıdır
      const miktar = ["Tahmini", "Sayılan", "Fark"];
      const birimli: EkranTablosu = { ...e, satirlar: e.satirlar.map((x) => x.map((h, i) => (miktar.includes(e.sutunlar[i]) ? h.replace(/ \S+$/, "") : h))) };
      const j = (k: string) => kalemler.sutunlar.indexOf(k);
      for (const x of kalemler.satirlar) for (const k of miktar) x[j(k)].value = Math.round((x[j(k)].value as number) * 100) / 100;
      ayni(birimli, kalemler, "tr", "TRY", { atla: ["Birim maliyet"] });
      const sut = kalemler.satirlar.find((x) => x[0].value === FORMUL_MALZEME)!;
      assert.equal(sut[0].type, ExcelJS.ValueType.String);
      assert.deepEqual([sut[j("Birim")].value, sut[j("Birim maliyet")].value], ["LT", 40]);
      const cay = kalemler.satirlar.find((x) => x[0].value === "Fiyatsız çay")!;
      assert.equal(cay[j("Birim maliyet")].value, "fiyat yok");
      assert.match(kitapYazisi(wb), /Fiyatı olmayan 1 kalemin farkı TL'ye çevrilmedi/, "rapora girmeyenler dosyada da");

      // "Tümü": şube sorulur, düğme yok, uç da dosya vermez
      await secim(o.users.admin, ALL_BRANCHES);
      assert.equal(dugme(await ekran("kacak", { ay: "2026-12" })), null);
      const ret = await indir("/api/export/rapor?rapor=kacak&ay=2026-12&sube=hepsi");
      assert.equal(ret.status, 404);
      assert.match(await ret.text(), /^Bu seçimde rapor yok/);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  });

  test("Kaçak raporu, “Toplamda yok”: Tümü'de öbür raporlardaki satır; şube seçiliyken ve o şubeyi görmeyende yok", async () => {
    await secim(o.users.admin, ALL_BRANCHES);
    const satir = (html: string) => /<p[^>]*data-toplamda-yok[\s\S]*?<\/p>/.exec(html)?.[0] ?? null;
    const [kacak, karsilastirma] = [satir(await ekran("kacak")), satir(await ekran("karsilastirma"))];
    assert.ok(kacak && karsilastirma, "iki ekranda da satır var");
    assert.equal(metin(kacak).replace(/\s+/g, " ").trim(), "Toplamda yok: Nairobi (Kenya şilini)");
    assert.equal(metin(kacak), metin(karsilastirma), "öbür raporlarla aynı söz");
    assert.match(kacak, /href="\/panel\/raporlar\/kacak\?sube=nairobi"/, "şubenin adı o şubenin Kaçak raporunu açar");
    await secim(o.users.admin, "marina");
    assert.equal(satir(await ekran("kacak")), null);
    await secim(o.users.admin, KENYA.id);
    assert.equal(satir(await ekran("kacak")), null);
    await o.db.delete(s.userBranchScopes).where(and(eq(s.userBranchScopes.userId, sinirli), eq(s.userBranchScopes.branchId, KENYA.id)));
    await secim(sinirli, ALL_BRANCHES);
    assert.equal(satir(await ekran("kacak")), null, "görmediği şubenin adı yazılmaz");
    await o.db.insert(s.userBranchScopes).values({ userId: sinirli, branchId: KENYA.id });
  });

  test("Kaçak raporu, mağaza: toplamlar ve ürünler şilinle ekrandakiyle aynı, mağazanın dilinde; TL yok", async () => {
    for (const [locale, dil, onek] of [["tr", "tr", "asil-panel-kacak-raporu"], [null, "en", "asil-panel-leakage-report"]] as const) {
      await secim(o.users.admin, KENYA.id, locale);
      const { html, wb, ad } = await ikisi("kacak", { ay: o.ay });
      assert.equal(ad, `${onek}-${o.ay}-nairobi.xlsx`);
      const [ozet, urunler] = dosyaTablolari(wb);
      const yazi = bosluksuz(metin(html));
      for (const x of ozet.satirlar) assert.ok(yazi.includes(bosluksuz(`${x[0].value}${yaz(x[1], dil, "KES")}`)), String(x[0].value));
      assert.deepEqual(ozet.satirlar.map((x) => x[1].value), [3_600, 5_000, 1_400]);
      ayni(ekranTablolari(html).at(-1)!, urunler, dil, "KES");
      assert.equal(urunler.satirlar.find((x) => x[0].value === "=Towel")?.[0].type, ExcelJS.ValueType.String);
      const bicimler = urunler.satirlar.flatMap((x) => x.map((c) => String(c.numFmt ?? "")));
      assert.doesNotMatch(`${kitapYazisi(wb)}\n${bicimler.join("\n")}`, /₺|\bTL\b/);
      if (dil === "en") assert.doesNotMatch(kitapYazisi(wb), /[çğışöü]/i, "Türkçe harf");
    }
  });

  test("dil: İngilizce gören yöneticinin dosyası ve adı İngilizce, sayılar aynı", async () => {
    await secim(o.users.admin, "marina", "en");
    for (const [r, onek] of [["karsilastirma", "branch-comparison"], ["iscilik", "labour-revenue"], ["kayip", "loss-prevention"]] as [Rapor, string][]) {
      const { html, wb, ad } = await ikisi(r, { ay: o.ay, sure: "1" });
      assert.equal(ad, `laffogato-${onek}-${o.ay}-marina.xlsx`);
      const d = dosyaTablolari(wb);
      const olcu = ["Cash difference", "Cancellations", "Comp / no charge", "Discounts"];
      ekranTablolari(html).forEach((t, i) => ayni(t, d[i], "en", "TRY", { atla: r === "kayip" ? olcu : [] }));
      assert.doesNotMatch(kitapYazisi(wb).replaceAll(FORMUL_KISI, "").replace(/Ayşe[^\n]*/g, ""), /[çğışö]/, `${r}: Türkçe harf`);
    }
    await o.db.update(s.users).set({ locale: "tr" }).where(eq(s.users.id, o.users.admin));
  });

  test("yetki ve ret: personel hiçbirini almaz; bilinmeyen rapor, şube ve ay; para biriminde kapalı rapor; oturumsuz", async () => {
    await secim(o.users.marinaStaff, "marina");
    for (const r of ["karsilastirma", "iscilik", "kacak", "kayip", "olmayan"]) {
      const res = await indir(`/api/export/rapor?rapor=${r}&ay=${o.ay}&sube=marina`);
      assert.equal(res.status, 403, `personel ${r}`);
      assert.doesNotMatch(await res.text(), /₺|\d{3}/);
    }
    await secim(o.users.admin, ALL_BRANCHES);
    const ret = async (q: string) => {
      const res = await indir(`/api/export/rapor?${q}`);
      return [res.status, (await res.text()).split(".")[0]];
    };
    assert.deepEqual(await ret("rapor=olmayan"), [404, "Rapor bulunamadı"]);
    assert.deepEqual(await ret(""), [404, "Rapor bulunamadı"]);
    for (const x of ["olmayan", "kapali"]) assert.deepEqual(await ret(`rapor=kayip&sube=${x}`), [404, "Şube bulunamadı"], x);
    assert.deepEqual((await ret("rapor=kayip&ay=2026-13"))[0], 400);
    for (const r of ["karsilastirma", "iscilik"]) {
      const [durum, yazi] = await ret(`rapor=${r}&sube=${KENYA.id}`);
      assert.equal(durum, 409, r);
      assert.match(String(yazi), /^Nairobi başka para birimiyle \(KES\) çalışıyor/);
    }
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    yeniIstek({ [(await import("../src/server/auth/session")).SESSION_COOKIE]: "" });
    assert.equal((await indir("/api/export/rapor?rapor=kayip")).status, 403, "oturumsuz");
  });

  test("şubelerle sınırlı yönetici: yalnız şubeleri; öbür şube reddedilir, adı geçmez", async () => {
    await secim(sinirli, ALL_BRANCHES);
    const { html, wb } = await ikisi("kayip");
    const d = dosyaTablolari(wb);
    ekranTablolari(html).forEach((t, i) => ayni(t, d[i], "tr", "TRY", { atla: ["Kasa farkı", "İptal", "İkram / ödenmez", "İndirim"] }));
    assert.match(kitapYazisi(wb), /Marina/);
    assert.doesNotMatch(kitapYazisi(wb), /Tuzla|TZMARK/);
    for (const r of ["karsilastirma", "iscilik", "kacak", "kayip"]) {
      const res = await indir(`/api/export/rapor?rapor=${r}&ay=${o.ay}&sube=tuzla`);
      assert.deepEqual([res.status, await res.text()], [404, "Şube bulunamadı."], r);
    }
    for (const r of ["karsilastirma", "iscilik"]) {
      const wb2 = await kitap(await indir(`/api/export/rapor?rapor=${r}&ay=${o.ay}&sube=hepsi`));
      assert.doesNotMatch(kitapYazisi(wb2), /Tuzla|TZMARK/, r);
    }
  });
});
