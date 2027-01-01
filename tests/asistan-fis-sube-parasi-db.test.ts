// Sohbetteki fiş okuması şubenin para biriminde; yabancı şubenin kartında fiş fotoğrafı (docs/PARA-BICIMI.md › PN10,
// docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı). Türkiye altınının veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts):
//
// (a) Türkiye kimliği: Tuzla, Marina ve "Tümü"de sohbetin fiş veri bloğu (doğrudan ve sohbet ucunun bağımlılığıyla) ile
//     fişli kasadan çıkan ve harcama kartları değişiklikten ÖNCEKİ kodla alınmış özetlerle (sha256) bayt bayt aynı.
//     Özetler bu dosya değişiklikten önceki ağaçta (origin/main) FIS_ONCEKI_YAZ=1 ile koşularak yazıldı; yeniden üretilmez.
// (b) Nairobi: veri bloğu şilinle (₺, "TL" yok); tekrar denetimi yalnız Nairobi'nin kayıtlarıyla (Türk lirası kayıtla
//     karşılaştırılmaz); kesirsiz parada küsuratlı okunan toplam yuvarlanıp yazılmaz. Sohbet ucu ekranın şubesinin parasını
//     alır (çerez ya da sayfanın şubesi).
// (c) Nairobi'nin kasadan çıkan ve harcama kartında fiş fotoğrafı açılır: uyarılar ve KDV satırı şilinle, onay kaydı
//     Nairobi'ye fotoğrafıyla yazar.
// (d) Fatura kuralı şubenin profilinden: Paraşüt'ün olmadığı şubede (Nairobi) fatura türü fişin veri bloğu "Paraşüt'e de
//     gelecekse" demez, yönerge fatura için de Aylık harcamalar'a yazdırır, harcama kartı Paraşüt uyarısı vermez;
//     Türkiye'de üçü de bugünkü gibi.
//
// FIS_SUBE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/asistan-fis-sube-parasi-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { eq, like } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { ikiOnayli } from "./helpers/asistan-onay";
import { BUGUN, girisYap, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { kararli } from "./helpers/para-altin";

const URL_ = process.env.FIS_SUBE_TEST_DATABASE_URL;

/** Türk lirasının her izi (tests/yabanci-kart-dosya-db.test.ts ile aynı) */
const TL_IZI = /₺|\bTL\b|\b[Ll]ira\b|\bTRY\b/;
const NBSP = /[\u00a0\u202f]/g;
const duz = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v)).replace(/\\u00a0|\\u202f/g, " ").replace(NBSP, " ");
const ozet = (v: unknown) => createHash("sha256").update(kararli(v)).digest("hex");

/**
 * Değişiklikten önceki kodla alınan özetler (a). Anahtar: çıktı › kapsam. Yeniden üretilmez: Türkiye çıktısı değiştiyse
 * değişiklik geri alınır, sabit değil
 */
const ONCEKI: Record<string, string> = {
  "blok › tuzla": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "uc › tuzla": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "ucSayfa › tuzla": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "kasadanCikan › tuzla": "df2971f64ed5973482f2d9840b2cafca50ef529f92c7e0a54c5357b60a2efb78",
  "kasadanCikanFarkli › tuzla": "1e4650df96968bd7d588a1ae92fccd1cab2e3d47f3b4128af32f6732c94c58ce",
  "harcama › tuzla": "d0b915119fdfdb762ec2fec283a83e8881c4d4ca5a4b7a35d09455c68ada8f38",
  "harcamaGenel › tuzla": "6875e5fb56ecd59aaf7b2c368d4c159685c5b8c28045c6d96c8444afcec3673e",
  "blok › marina": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "uc › marina": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "ucSayfa › marina": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "kasadanCikan › marina": "c5532970793f1aee2ba1b8ffda3aaa12b6f0f3b3a82837a3065c5965c2543327",
  "kasadanCikanFarkli › marina": "1e4650df96968bd7d588a1ae92fccd1cab2e3d47f3b4128af32f6732c94c58ce",
  "harcama › marina": "3c0a4591e207336913201d1f8f416b0fa22cf60423c78cf3fb4ef7157a5343ac",
  "harcamaGenel › marina": "6875e5fb56ecd59aaf7b2c368d4c159685c5b8c28045c6d96c8444afcec3673e",
  "blok › hepsi": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "uc › hepsi": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "ucSayfa › hepsi": "9872bf16de1fc27b67cabcad0597c7d43c00e6b62559f24297da487e24fbb233",
  "kasadanCikan › hepsi": "513586e0162c23ac7df9e4c6e04ec487cc29725876175f438415faccf1166d08",
  "kasadanCikanFarkli › hepsi": "1e4650df96968bd7d588a1ae92fccd1cab2e3d47f3b4128af32f6732c94c58ce",
  "harcama › hepsi": "b6ee7f07d39d83906fea886cae1396f9e951e54edc73033d2175cd19271abc82",
  "harcamaGenel › hepsi": "6875e5fb56ecd59aaf7b2c368d4c159685c5b8c28045c6d96c8444afcec3673e",
};

const KAPSAMLAR = ["tuzla", "marina", ALL_BRANCHES] as const;

describe("sohbetteki fiş okuması şubenin parasında; yabancı kartta fiş fotoğrafı", { skip: !URL_ && "FIS_SUBE_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let yonetici: { id: number; name: string; role: "admin" };
  let temizlik: number;
  const foto: Record<string, number> = {};

  const tutar = (value: number) => ({ text: String(value), value, confidence: "high" as const });

  /** Sohbete yüklenmiş fiş: fotoğraf satırı ve kasanın fiş okumasının kaydı (/api/foto'nun yazdığı gibi) */
  async function fis(store: string, total: number, vat: number | null, receiptNo: string, ek: { documentType?: string; items?: number[] } = {}): Promise<number> {
    const [p] = await o.db
      .insert(s.photos)
      .values({ kind: "fis", storageKey: `fis/2099/${receiptNo}-${Math.random()}.jpg`, contentType: "image/jpeg", sizeBytes: 100, createdBy: yonetici.id, createdByName: yonetici.name, expiresAt: new Date("2100-01-01T00:00:00Z") })
      .returning({ id: s.photos.id });
    const raw = {
      documentType: ek.documentType ?? "purchase_receipt",
      readable: true,
      store,
      storeTaxNo: null,
      date: BUGUN,
      time: "10:12",
      receiptNo,
      total: tutar(total),
      vatTotal: vat === null ? { text: null, value: null, confidence: "high" } : tutar(vat),
      vatLines: [],
      paymentMethod: "cash",
      items: (ek.items ?? []).map((v, i) => ({ name: `kalem ${i + 1}`, amount: tutar(v) })),
      itemSummary: "süt, buz",
      categoryId: temizlik,
      issues: [],
    };
    await o.db.insert(s.aiCalls).values({ feature: "fis", model: "haiku", status: "ok", userId: yonetici.id, photoId: p.id, result: raw });
    return p.id;
  }

  before(async () => {
    o = await kur(URL_!, `laffogato_fis_sube_${process.pid}`, "verili");
    const [u] = await o.db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(eq(s.users.id, o.users.admin));
    yonetici = { id: u.id, name: u.name, role: "admin" };
    const [c] = await o.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).where(like(s.expenseCategories.name, "Temizlik%"));
    temizlik = c.id;
    // Tekrar denetiminin kayıtları: Tuzla'da Türkiye fişinin eşi; Nairobi'de şilinli fişin eşi; Tuzla'da (Türk lirası)
    // şilinli ikinci fişle aynı sayı ve mağaza (Nairobi'nin okuması onunla karşılaştırmamalı)
    await o.db.insert(s.cashOuts).values([
      { date: BUGUN, branchId: "tuzla", kind: "harcama", amount: 412.5, store: "Migros", description: "süt", createdBy: yonetici.id, createdByName: yonetici.name },
      { date: BUGUN, branchId: "nairobi", kind: "harcama", amount: 5_260, store: "Naivas", description: "milk", createdBy: yonetici.id, createdByName: yonetici.name },
      { date: BUGUN, branchId: "tuzla", kind: "harcama", amount: 3_333, store: "Carrefour", description: "buz", createdBy: yonetici.id, createdByName: yonetici.name },
    ]);
    foto.tr = await fis("MİGROS", 412.5, 22.32, "0042");
    foto.trKart = await fis("MİGROS", 412.5, 22.32, "0043");
    foto.ke = await fis("NAIVAS", 5_260, 725.52, "K-1");
    foto.keCarrefour = await fis("CARREFOUR", 3_333, null, "K-2");
    foto.keKesir = await fis("NAIVAS", 5_260.5, null, "K-3");
    foto.keOnay = await fis("QUICKMART", 1_800, 248.28, "K-4");
    // Sona eklenir: yukarıdaki fotoğrafların kimlikleri (Türkiye özetlerindeki `fisFotografi`) değişmesin
    foto.keKesirBuyuk = await fis("NAIVAS", 65_000.5, null, "K-5", { items: [12_000, 8_000] });
    foto.keFatura = await fis("NAIVAS", 7_400, null, "INV-7", { documentType: "invoice" });
  });
  after(async () => {
    await o?.kapat();
  });

  /** Yönetici, seçici `k`, işin kapsamı `k` */
  async function kapsamda<T>(k: string, fn: () => Promise<T>): Promise<T> {
    await girisYap(o, o.users.admin, k);
    const { withBranchScope } = await import("../src/server/branch-scope");
    return withBranchScope(k, fn);
  }

  /** Sohbetin veri bloğu, kapsamın şubesiyle (yeni kodda üçüncü bağımsız değişken; öncekinde yok sayılır) */
  async function blok(k: string, photoId: number) {
    const { chatReceiptBlock } = await import("../src/server/assistant-ops/receipt");
    const { listBranches } = await import("../src/server/branches");
    const sube = k === ALL_BRANCHES ? null : ((await listBranches()).find((b) => b.id === k) ?? null);
    return (chatReceiptBlock as (u: number, p: number, sube: unknown) => ReturnType<typeof chatReceiptBlock>)(yonetici.id, photoId, sube);
  }

  /** Sohbet ucunun bağımlılığı (src/server/ai/assistant/service.ts): çerezde `cerez`, sayfanın şubesi `sayfa` */
  async function uctanBlok(cerez: string, photoId: number, sayfa?: string) {
    await girisYap(o, o.users.admin, cerez);
    const { liveAssistantDeps } = await import("../src/server/ai/assistant/service");
    return liveAssistantDeps.receipt!(yonetici.id, photoId, sayfa ? { path: "/panel/kasa", branch: sayfa } : undefined);
  }

  type KartSonucu = { kart: Record<string, unknown>; args: unknown; branch: unknown } | { hata: string };

  /** Kartın önizlemesi (plan satırı yazılmaz); açılmazsa metni */
  async function kart(scope: string, op: string, input: Record<string, unknown>): Promise<KartSonucu> {
    return kapsamda(scope, async () => {
      const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
      const { OP_INPUTS } = await import("../src/lib/assistant/op-specs");
      const { listBranches } = await import("../src/server/branches");
      const ops = PREVIEWS as unknown as Record<string, { preview: (i: unknown, c: unknown) => Promise<{ card: Record<string, unknown>; args: unknown; branch: unknown }> }>;
      const girdi = (OP_INPUTS as unknown as Record<string, { parse: (v: unknown) => unknown }>)[op].parse(input);
      const ctx = { userId: yonetici.id, scope, branches: await listBranches(), now: SIMDI };
      try {
        const p = await ops[op].preview(girdi, ctx);
        return { kart: p.card, args: p.args, branch: p.branch };
      } catch (e) {
        return { hata: (e as Error).message };
      }
    });
  }

  function acik(r: KartSonucu, ne: string): Extract<KartSonucu, { kart: unknown }> {
    assert.ok(!("hata" in r), `${ne}: kart açılmadı: ${"hata" in r ? r.hata : ""}`);
    return r as Extract<KartSonucu, { kart: unknown }>;
  }

  // ---------------------------------------------------------------- (a) Türkiye kimliği

  test("(a) Türkiye: fiş veri bloğu ve fişli kartlar değişiklikten önceki özetle aynı", async () => {
    const simdi: Record<string, string> = {};
    const cikan = { tur: "harcama", tutar: 412.5, yer: "Migros", aciklama: "süt, buz", belge: "fis", kategori: "Temizlik", harcamalaraYaz: true };
    for (const k of KAPSAMLAR) {
      simdi[`blok › ${k}`] = ozet(await blok(k, foto.tr));
      simdi[`uc › ${k}`] = ozet(await uctanBlok(k, foto.tr));
      simdi[`ucSayfa › ${k}`] = ozet(await uctanBlok(ALL_BRANCHES, foto.tr, k));
      simdi[`kasadanCikan › ${k}`] = ozet(await kart(k, "kasadan_cikan_ekle", { ...cikan, fisFotografi: foto.tr }));
      simdi[`kasadanCikanFarkli › ${k}`] = ozet(await kart(k, "kasadan_cikan_ekle", { ...cikan, sube: "Marina", tutar: 400, fisFotografi: foto.tr }));
      simdi[`harcama › ${k}`] = ozet(await kart(k, "harcama_ekle", { kategori: "Temizlik", tutar: 412.5, tarih: BUGUN, odemeSekli: "nakit", fisFotografi: foto.trKart }));
      simdi[`harcamaGenel › ${k}`] = ozet(await kart(k, "harcama_ekle", { kategori: "Temizlik", tutar: 410, tarih: BUGUN, sube: "işletme geneli", fisFotografi: foto.trKart }));
    }
    for (const [ad, v] of Object.entries(simdi)) assert.ok(v, ad);
    if (process.env.FIS_ONCEKI_YAZ === "1") {
      console.log(JSON.stringify(simdi, null, 2));
      return;
    }
    // Özetlenenler gerçekten açılan kartlar (Tümü'de şube sorusu da çıktıdır)
    for (const k of ["tuzla", "marina"]) {
      acik(await kart(k, "kasadan_cikan_ekle", { ...cikan, fisFotografi: foto.tr }), `kasadan çıkan › ${k}`);
      acik(await kart(k, "harcama_ekle", { kategori: "Temizlik", tutar: 412.5, tarih: BUGUN, odemeSekli: "nakit", fisFotografi: foto.trKart }), `harcama › ${k}`);
    }
    // Örnek içerik: bugünkü Türk lirası metni (tekrar uyarısı Tuzla'nın kaydından)
    const tuzla = await blok("tuzla", foto.tr);
    assert.ok(tuzla.ok);
    assert.match(duz(tuzla.text), /Toplam: 412,50 ₺/);
    assert.match(duz(tuzla.text), /Bu fiş zaten eklenmiş olabilir: Migros · 412,50 ₺/);
    assert.deepEqual(simdi, Object.fromEntries(Object.keys(simdi).map((k) => [k, ONCEKI[k] ?? "(önceki özet yok)"])));
  });

  // ---------------------------------------------------------------- (b) Nairobi'nin veri bloğu

  test("(b) Nairobi: veri bloğu şilinle; tekrar denetimi yalnız Nairobi'nin kayıtlarıyla", async () => {
    const r = await blok("nairobi", foto.ke);
    assert.ok(r.ok, r.ok ? "" : r.error);
    const t = duz(r.text);
    assert.doesNotMatch(t, TL_IZI);
    assert.match(t, /Toplam: 5\.260 KES/);
    assert.match(t, /KDV: 726 KES/);
    assert.match(t, /Bu fiş zaten eklenmiş olabilir: Naivas · 5\.260 KES · 25\.11\.2026\./);
    // Tuzla'nın (Türk lirası) 3.333'lük Carrefour kaydı Nairobi'nin fişiyle karşılaştırılmaz; Tuzla'da okunsa eşleşirdi
    const ke = await blok("nairobi", foto.keCarrefour);
    assert.ok(ke.ok);
    assert.doesNotMatch(ke.text, /zaten eklenmiş/);
    assert.doesNotMatch(duz(ke.text), TL_IZI);
    const tr = await blok("tuzla", foto.keCarrefour);
    assert.ok(tr.ok);
    assert.match(duz(tr.text), /Bu fiş zaten eklenmiş olabilir: Carrefour · 3\.333 ₺/);
  });

  test("(b) Nairobi: küsuratlı okunan toplam yuvarlanıp yazılmaz; model tutarı kullanıcıya sorar", async () => {
    const { KESIRLI_TOPLAM_BLOK } = await import("../src/lib/assistant/receipt");
    const r = await blok("nairobi", foto.keKesir);
    assert.ok(r.ok);
    assert.match(r.text, new RegExp(`Toplam: ${KESIRLI_TOPLAM_BLOK}`));
    assert.doesNotMatch(duz(r.text), /5\.26[01]/);
    // Türkiye'de aynı fiş kuruşuyla
    const tr = await blok("tuzla", foto.keKesir);
    assert.ok(tr.ok);
    assert.match(duz(tr.text), /Toplam: 5\.260,50 ₺/);
  });

  test("(b) Nairobi: küsuratlı toplam okumanın denetim metinlerine de yuvarlanıp yazılmaz (büyük tutar, tutmayan kalemler)", async () => {
    const r = await blok("nairobi", foto.keKesirBuyuk);
    assert.ok(r.ok);
    const t = duz(r.text);
    assert.match(t, /Toplam: küsuratlı okundu/);
    // Fişte 65.000,50 yazıyor: 65.001 (yuvarlanmış) da 65.000 de fişin tutarı değil; hiçbir satırda yok
    assert.doesNotMatch(t, /65\.00[01]/);
    assert.match(t, /- Tutar alışılmadık büyük; fişle karşılaştırın\./);
    assert.match(t, /- Kalemlerin toplamı fiş toplamını tutmuyor; toplamı fişle karşılaştırın\./);
    assert.doesNotMatch(t, TL_IZI);
    // Kartın uyarıları da aynı okumadan: yuvarlanmış tutar karta da sızmaz
    const k = acik(await kart("nairobi", "kasadan_cikan_ekle", { tur: "harcama", tutar: 65_000, yer: "Naivas", belge: "fis", harcamalaraYaz: false, fisFotografi: foto.keKesirBuyuk }), "küsuratlı büyük fiş");
    assert.doesNotMatch(duz(k.kart.warnings), /65\.001|Fişte okunan toplam/);
    assert.match(duz(k.kart.warnings), /Tutar alışılmadık büyük; fişle karşılaştırın\./);
    // Türkiye'de aynı fiş bugünkü metinle (kuruşuyla)
    const tr = await blok("tuzla", foto.keKesirBuyuk);
    assert.ok(tr.ok);
    assert.match(duz(tr.text), /- Kalemlerin toplamı 20\.000 ₺, fiş toplamı 65\.000,50 ₺; toplamı fişle karşılaştırın\./);
    assert.match(duz(tr.text), /- Tutar alışılmadık büyük \(65\.000,50 ₺\); fişle karşılaştırın\./);
  });

  test("(b) sohbet ucu ekranın şubesinin parasıyla: çerez ya da sayfanın şubesi; Tümü'de ana para birimi", async () => {
    const cerez = await uctanBlok("nairobi", foto.ke);
    assert.ok(cerez.ok);
    assert.match(duz(cerez.text), /Toplam: 5\.260 KES/);
    const sayfa = await uctanBlok("tuzla", foto.ke, "nairobi");
    assert.ok(sayfa.ok);
    assert.equal(sayfa.text, cerez.text);
    const tumu = await uctanBlok("nairobi", foto.ke, ALL_BRANCHES);
    assert.ok(tumu.ok);
    assert.match(duz(tumu.text), /Toplam: 5\.260 ₺/);
  });

  // ---------------------------------------------------------------- (c) Nairobi'nin fişli kartları

  test("(c) Nairobi: kasadan çıkan ve harcama kartında fiş fotoğrafı açılır; uyarılar ve KDV şilinle", async () => {
    const cikan = acik(
      await kart("nairobi", "kasadan_cikan_ekle", { tur: "harcama", tutar: 5_000, yer: "Naivas", belge: "fis", kategori: "Temizlik", harcamalaraYaz: true, fisFotografi: foto.ke }),
      "kasadan çıkan",
    );
    assert.equal(cikan.kart.photoId, foto.ke);
    assert.equal(cikan.branch, "nairobi");
    assert.doesNotMatch(kararli(cikan), TL_IZI);
    const c = duz(cikan.kart);
    assert.match(c, /"label":"Fiş fotoğrafı","to":"Ekli \(fişin tarihi 25\.11\.2026\)"/);
    assert.match(c, /Fişte okunan toplam 5\.260 KES, kartta 5\.000 KES; doğru olanı fişle karşılaştırın\./);
    assert.match(c, /Bu fiş zaten eklenmiş olabilir: Naivas · 5\.260 KES/);
    assert.deepEqual((cikan.args as { receipt: unknown }).receipt, { photoId: foto.ke, ownerId: yonetici.id, receiptDate: BUGUN, receiptNo: "K-1", vat: 725.52 });

    const harcama = acik(await kart("nairobi", "harcama_ekle", { kategori: "Temizlik", tutar: 5_260, tarih: BUGUN, odemeSekli: "nakit", fisFotografi: foto.ke }), "harcama");
    assert.doesNotMatch(kararli(harcama), TL_IZI);
    assert.match(duz(harcama.kart), /"label":"KDV \(fişten\)","to":"726 KES"/);
    assert.doesNotMatch(duz(harcama.kart), /Fişte okunan toplam/, "tutar tutuyor");
  });

  test("(c) Nairobi: küsuratlı okunan fişin kartı uyarır; küsuratlı kart tutarı yine reddedilir", async () => {
    const { KESIRLI_TOPLAM_KART } = await import("../src/lib/assistant/receipt");
    const { KESIRSIZ_TUTAR } = await import("../src/lib/para");
    const r = acik(await kart("nairobi", "kasadan_cikan_ekle", { tur: "harcama", tutar: 5_260, yer: "Naivas", belge: "fis", harcamalaraYaz: false, fisFotografi: foto.keKesir }), "küsuratlı fiş");
    assert.ok((r.kart.warnings as string[]).includes(KESIRLI_TOPLAM_KART), JSON.stringify(r.kart.warnings));
    assert.doesNotMatch(duz(r.kart), /5\.261|Fişte okunan toplam/);
    const red = await kart("nairobi", "kasadan_cikan_ekle", { tur: "harcama", tutar: 5_260.5, yer: "Naivas", belge: "fis", harcamalaraYaz: false, fisFotografi: foto.keKesir });
    assert.deepEqual(red, { hata: KESIRSIZ_TUTAR });
  });

  // ---------------------------------------------------------------- (d) Fatura kuralı şubenin profilinden

  test("(d) fatura türü fiş: Nairobi'de Paraşüt sözü yok, gider Aylık harcamalar'a yazdırılır; Türkiye'de bugünkü kural", async () => {
    const FATURA_YONERGESI = /faturaysa harcamalaraYaz false, değilse true/;
    const ke = await blok("nairobi", foto.keFatura);
    assert.ok(ke.ok, ke.ok ? "" : ke.error);
    assert.match(ke.text, /Belge: fatura/);
    assert.doesNotMatch(ke.text, /Paraşüt/);
    assert.doesNotMatch(ke.text, FATURA_YONERGESI);
    assert.match(ke.text, /Aylık harcamalar'a da yazılsın mı kullanıcıya sorma, harcamalaraYaz true\)/);
    assert.doesNotMatch(duz(ke.text), TL_IZI);
    // Sohbet ucu da aynı (ekranın şubesi Nairobi)
    const uc = await uctanBlok("tuzla", foto.keFatura, "nairobi");
    assert.ok(uc.ok);
    assert.equal(uc.text, ke.text);
    // Türkiye'de (şube ve "Tümü") aynı fiş bugünkü yönerge ve Paraşüt uyarısıyla
    for (const k of KAPSAMLAR) {
      const tr = await blok(k, foto.keFatura);
      assert.ok(tr.ok);
      assert.match(tr.text, FATURA_YONERGESI, k);
      assert.match(tr.text, /- Bu bir fatura\. Paraşüt'e de gelecekse Aylık harcamalar'a eklemeyin\./, k);
    }
    // Harcama kartı: Nairobi'nin kaydında Paraşüt uyarısı yok (kullanıcı Vazgeç'e yönlendirilmez); Tuzla'nın ve işletme
    // genelinin kaydında bugünkü uyarı
    const harcama = { kategori: "Temizlik", tutar: 7_400, tarih: BUGUN, odemeSekli: "kart", fisFotografi: foto.keFatura };
    const keKart = acik(await kart("nairobi", "harcama_ekle", harcama), "Nairobi harcama");
    assert.equal(keKart.branch, "nairobi");
    assert.doesNotMatch(kararli(keKart.kart), /Paraşüt/);
    assert.doesNotMatch(kararli(keKart), TL_IZI);
    const PARASUT_UYARISI = "Bu bir fatura: Paraşüt'e de gelecekse Aylık harcamalar'a ikinci kez yazılmasın; öyleyse Vazgeç deyin.";
    const trKart = acik(await kart("tuzla", "harcama_ekle", harcama), "Tuzla harcama");
    assert.ok((trKart.kart.warnings as string[]).includes(PARASUT_UYARISI), JSON.stringify(trKart.kart.warnings));
    const genel = acik(await kart("tuzla", "harcama_ekle", { ...harcama, sube: "işletme geneli" }), "işletme geneli harcama");
    assert.ok((genel.kart.warnings as string[]).includes(PARASUT_UYARISI), JSON.stringify(genel.kart.warnings));
    // Kasadan çıkan: Nairobi'de fatura türü fiş Aylık harcamalar'a yazılarak açılır (gider gelir-gidere düşer)
    const cikan = acik(
      await kart("nairobi", "kasadan_cikan_ekle", { tur: "harcama", tutar: 7_400, yer: "Naivas", belge: "fatura", kategori: "Temizlik", harcamalaraYaz: true, fisFotografi: foto.keFatura }),
      "Nairobi kasadan çıkan",
    );
    assert.deepEqual(cikan.kart.effects, ["kasa", "gelirGider"]);
    assert.doesNotMatch(kararli(cikan.kart), /Paraşüt/);
  });

  test("(c) Nairobi: fişli kartın onayı Nairobi'ye fotoğrafıyla yazar; işlem geçmişinde ₺ ve TL yok", async () => {
    const plan = await import("../src/server/assistant-ops/plan");
    const confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    await girisYap(o, o.users.admin, "nairobi");
    const card = await plan.planOp(
      { id: yonetici.id, role: "admin" },
      "kasadan_cikan_ekle",
      { tur: "harcama", tutar: 1_800, yer: "Quickmart", belge: "fis", kategori: "Temizlik", harcamalaraYaz: true, fisFotografi: foto.keOnay },
      { scope: "nairobi", now: SIMDI },
    );
    assert.doesNotMatch(JSON.stringify(card), TL_IZI);
    const out = await confirm.confirmOp(yonetici, card.id, SIMDI);
    assert.equal(out.status, "done", out.message);
    const [row] = await o.db.select().from(s.cashOuts).where(eq(s.cashOuts.photoId, foto.keOnay));
    assert.ok(row, "kasadan çıkan fotoğrafıyla yazıldı");
    assert.equal(row.branchId, "nairobi");
    assert.equal(row.amount, 1_800);
    assert.equal(row.receiptNo, "K-4");
    assert.equal(row.vat, 248.28);
    const [p] = await o.db.select({ linkedAt: s.photos.linkedAt }).from(s.photos).where(eq(s.photos.id, foto.keOnay));
    assert.ok(p.linkedAt, "fotoğraf kayda bağlandı");
    const log = await o.db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog);
    const satir = log.filter((l) => /1\.800 KES/.test(duz(l.detail ?? "")));
    assert.ok(satir.length, JSON.stringify(log.slice(-3)));
    for (const l of satir) assert.doesNotMatch(`${l.action} ${l.detail ?? ""}`, TL_IZI);
  });
});
