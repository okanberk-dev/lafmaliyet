// Yabancı para birimli şubede işlem kartları ve dışa aktarım dosyası (PN10; docs/PARA-BICIMI.md › PN10). Türkiye
// altınının veritabanı (tests/helpers/para-altin-db.ts) ve "Kenya şubesi var, verisi var" eki (Nairobi, KES; işaretli
// tutar 777.777):
//
// (a) Türkiye kimliği: Tuzla, Marina ve "Tümü"de dışa aktarım dosyası ile kasadan çıkan, harcama ve hatırlatıcı kartları
//     (kart, plana giden değerler ve asistana dönen özetin para etkisi) değişiklikten ÖNCEKİ kodla alınmış özetlerle
//     (sha256) bayt bayt aynı. Özetler bu dosyaya PN10'dan önceki ağaçta koşularak yazıldı; yeniden üretilmez.
// (b) Nairobi'de kasadan çıkan ve harcama kartı şubenin para birimiyle açılır (₺, "TL" yok; para etkisi "KES"), küsurat
//     reddedilir, onay kaydı Nairobi'ye yazar ve işlem geçmişi şilinle. İşletme geneli (Türk lirası) ve başka para birimli
//     şube (Nairobi'den Tuzla, "Tümü"den Nairobi) reddedilir. Fiş fotoğrafı açık: okuması kaydın şubesinin parasıyla
//     (tests/asistan-fis-sube-parasi-db.test.ts); burada yalnız fiş kimliği denetimden geçer (fotoğrafı olmayan kimlik).
// (c) Hatırlatıcı kartları kapalı kalır; "Tümü"den ya da Tuzla'dan adıyla seçilen Nairobi hatırlatıcısının ödendi kartı da
//     kapalı (eskiden Türk lirası işaretiyle açılıyordu).
// (d) Nairobi'nin dışa aktarım dosyası şilinle: yalnız hazır ekranların sekmeleri (Özet, Gelir-Gider, Satış, Sabit
//     Giderler, Aylık Harcamalar), hiçbir Türk lirası izi ve Türkiye şubesinin verisi yok, toplamlar ekranın rakamları.
//     Muhasebe paketi Nairobi'de kapalı kalır (409).
//
// YABANCI_KART_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-kart-dosya-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { desc, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";

import { moneyLines, signedPara } from "../src/lib/assistant/op-contract";
import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { ikiOnayli } from "./helpers/asistan-onay";
import { girisYap, KENYA_IZ, KENYA_TUTAR, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { kararli, kitapDokumu } from "./helpers/para-altin";

const URL_ = process.env.YABANCI_KART_TEST_DATABASE_URL;

/** Türk lirasının her izi (tests/para-sizinti-gun-db.test.ts ile aynı) */
const TL_IZI = /₺|\bTL\b|\b[Ll]ira\b|\bTRY\b/;
const KAPALI = /^Nairobi başka para birimiyle \(KES\) çalışıyor; .+ henüz bu para biriminde (verilmiyor|hazırlanamıyor)\.$/;
const NBSP = /[  ]/g;
const duz = (v: unknown) => JSON.stringify(v).replace(/\\u00a0|\\u202f/g, " ").replace(NBSP, " ");

/**
 * Değişiklikten önceki kodla alınan özetler (a). Anahtar: çıktı › kapsam. Yeniden üretilmez: Türkiye çıktısı değiştiyse
 * değişiklik geri alınır, sabit değil.
 *
 * Tek bilinçli değişiklik (DP5-b, para altınlarıyla birlikte): Aylık Alımlar'ın kafe dışı iki satırının (15 ve 16) ay
 * hücrelerinde SUMIFS ölçütü `$A15` / `$A16` yerine kategorinin adı. Dışa aktarım özetleri, eski kodun dökümünde yalnız bu
 * ölçütler adla değiştirilince bulunan özetlerdir (başka hücre, sonuç değeri, TOPLAM ve Mal maliyeti aynı)
 */
const ONCEKI: Record<string, string> = {
  "disa-aktarim › tuzla": "9e44ea6726eee1e337ac0a9747896c67c3cde5d91e72f4f683ea09908e3c9d98",
  "disa-aktarim › marina": "99512f849638d4c28a8137a9cbfbfeb78733820a26c6e981f8665b49276ed210",
  "disa-aktarim › hepsi": "eb5e5a7ddf07fc2694a6fd93547c8392fc4ea5dcf639044ecfb0522d3f686d85",
  "kasadanCikan › tuzla": "be23fa8f58fbe4520fbc606b5a938b5f0278e404d886c768674050188dce67a9",
  "kasadanCikan › marina": "45a43f1a2b1638a65095f1270e0f05b69a4af7c2645f94dfd8382273e568c3ef",
  "kasadanCikan › hepsi": "513586e0162c23ac7df9e4c6e04ec487cc29725876175f438415faccf1166d08",
  "kasadanCikanTuzla › tuzla": "495219639c45432492fbafecfb3b2b3026cea859ca1a1d3796ac44dc03e31fbc",
  "kasadanCikanTuzla › marina": "495219639c45432492fbafecfb3b2b3026cea859ca1a1d3796ac44dc03e31fbc",
  "kasadanCikanTuzla › hepsi": "495219639c45432492fbafecfb3b2b3026cea859ca1a1d3796ac44dc03e31fbc",
  "kasadanCikanTeslim › tuzla": "2b25111ac319185ca62d44dfb9ca867c578e454954047ca1aef711af9dc2725a",
  "kasadanCikanTeslim › marina": "2b25111ac319185ca62d44dfb9ca867c578e454954047ca1aef711af9dc2725a",
  "kasadanCikanTeslim › hepsi": "2b25111ac319185ca62d44dfb9ca867c578e454954047ca1aef711af9dc2725a",
  "harcama › tuzla": "6b6db0a3e6d1a49cdedab6a0804133bd87881cbcc3c9e2b0a5ca20a1654984c7",
  "harcama › marina": "64377c43727b90b8a55eb294d1bfb71814acdf86e41d90dd326b1e29d550d698",
  "harcama › hepsi": "b6ee7f07d39d83906fea886cae1396f9e951e54edc73033d2175cd19271abc82",
  "harcamaGenel › tuzla": "9797fb3c00443ee96582ec42b1e00ef68894a631669baa27a36e4b9662ef994e",
  "harcamaGenel › marina": "9797fb3c00443ee96582ec42b1e00ef68894a631669baa27a36e4b9662ef994e",
  "harcamaGenel › hepsi": "9797fb3c00443ee96582ec42b1e00ef68894a631669baa27a36e4b9662ef994e",
  "harcamaMarina › tuzla": "e4e719de3f027a73dfa2d707af459d5e25151aa7ea0ce9e7e0bc3ec282c49321",
  "harcamaMarina › marina": "e4e719de3f027a73dfa2d707af459d5e25151aa7ea0ce9e7e0bc3ec282c49321",
  "harcamaMarina › hepsi": "e4e719de3f027a73dfa2d707af459d5e25151aa7ea0ce9e7e0bc3ec282c49321",
  "hatirlaticiEkle › tuzla": "d209a98f2c85cfb099fc3a7536fd3b081a07555ce511ac78f2bac683a1ea2a54",
  "hatirlaticiEkle › marina": "52257bae00faaf17487495ce79e4b185cf770f5493715f59651c783d72e0028a",
  "hatirlaticiEkle › hepsi": "b6ee7f07d39d83906fea886cae1396f9e951e54edc73033d2175cd19271abc82",
  "hatirlaticiEkleTuzla › tuzla": "404326727bf322433cc0b3a4fb979ce1e4eda435be70a1f754513e8fc8e32c49",
  "hatirlaticiEkleTuzla › marina": "404326727bf322433cc0b3a4fb979ce1e4eda435be70a1f754513e8fc8e32c49",
  "hatirlaticiEkleTuzla › hepsi": "404326727bf322433cc0b3a4fb979ce1e4eda435be70a1f754513e8fc8e32c49",
  "hatirlaticiOdendi › tuzla": "ece77745312f09029225435f075de03a93bb1b67b018c19ee707dc530b173d73",
  "hatirlaticiOdendi › marina": "ece77745312f09029225435f075de03a93bb1b67b018c19ee707dc530b173d73",
  "hatirlaticiOdendi › hepsi": "ece77745312f09029225435f075de03a93bb1b67b018c19ee707dc530b173d73",
  "hatirlaticiOdendiGenel › tuzla": "400d6a0dac7ca059dc07c7cdb90a777badbf77f92607358d88ed55e93fbee9d1",
  "hatirlaticiOdendiGenel › marina": "400d6a0dac7ca059dc07c7cdb90a777badbf77f92607358d88ed55e93fbee9d1",
  "hatirlaticiOdendiGenel › hepsi": "400d6a0dac7ca059dc07c7cdb90a777badbf77f92607358d88ed55e93fbee9d1",
};

/**
 * (e) Tuzla'nın vardiya kartları (part-time farkı ₺ ile), vardiya kartının şube para birimine bakmasından ÖNCEKİ kodla
 * alınmış özetler. Yeniden üretilmez: haftalık kartın iki kez sorulunca değişen cümlesi eski hâline çevrilip özetlenir
 */
const oncekiSoz = <T>(r: T): T => JSON.parse(JSON.stringify(r).replaceAll("Onayınız bütün hücreleri birlikte yazar", "Tek Onayla bütün hücreleri birlikte yazar")) as T;
const VARDIYA_ONCEKI: Record<string, string> = {
  "vardiyaHucre › tuzla": "e3a558ee919d7436c685fbe69d64c106b417608d53c1d992e37dfcedc8844ab8",
  "vardiyaHucre › hepsi": "e3a558ee919d7436c685fbe69d64c106b417608d53c1d992e37dfcedc8844ab8",
  "vardiyaHafta › tuzla": "7d2cef543834348af926b8cc5981e7e5b5ae7b4f8ff96ccf5e04a08e87d224a0",
  "vardiyaHafta › hepsi": "7d2cef543834348af926b8cc5981e7e5b5ae7b4f8ff96ccf5e04a08e87d224a0",
};

const KAPSAMLAR = ["tuzla", "marina", ALL_BRANCHES] as const;

const ozet = (v: unknown) => createHash("sha256").update(kararli(v)).digest("hex");

describe("yabancı para birimli şubede işlem kartları ve dışa aktarım (PN10)", { skip: !URL_ && "YABANCI_KART_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let yonetici: { id: number; name: string; role: "admin" };

  before(async () => {
    o = await kur(URL_!, `laffogato_yabanci_kart_${process.pid}`, "verili");
    const [u] = await o.db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(eq(s.users.id, o.users.admin));
    yonetici = { id: u.id, name: u.name, role: "admin" };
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

  type KartSonucu = { kart: Record<string, unknown>; args: unknown; branch: unknown; ozet: Record<string, unknown> } | { hata: string };

  /** Kartın önizlemesi (plan satırı yazılmaz): kart, plana giden değerler ve asistana dönen özet; açılmazsa metni */
  async function kart(scope: string, op: string, input: Record<string, unknown>, now: Date = SIMDI): Promise<KartSonucu> {
    return kapsamda(scope, async () => {
      const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
      const { OP_INPUTS } = await import("../src/lib/assistant/op-specs");
      const { listBranches } = await import("../src/server/branches");
      const { cardResult } = await import("../src/server/ai/assistant/op-tools");
      const ops = PREVIEWS as unknown as Record<string, { preview: (i: unknown, c: unknown) => Promise<{ card: Record<string, unknown>; args: unknown; branch: unknown }> }>;
      const girdi = (OP_INPUTS as unknown as Record<string, { parse: (v: unknown) => unknown }>)[op].parse(input);
      const ctx = { userId: o.users.admin, scope, branches: await listBranches(), now };
      try {
        const p = await ops[op].preview(girdi, ctx);
        const tam = { ...p.card, id: "kimlik", tool: op, note: null, expiresAt: SIMDI.toISOString() };
        return { kart: p.card, args: p.args, branch: p.branch, ozet: cardResult(tam as never) };
      } catch (e) {
        return { hata: (e as Error).message };
      }
    });
  }

  function acik(r: KartSonucu, ne: string): Extract<KartSonucu, { kart: unknown }> {
    assert.ok(!("hata" in r), `${ne}: kart açılmadı: ${"hata" in r ? r.hata : ""}`);
    return r as Extract<KartSonucu, { kart: unknown }>;
  }

  async function disaAktarim(sube: string | null): Promise<Response> {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { GET } = await import("../src/app/api/export/route");
    return GET({ nextUrl: new URL(`http://panel.test/api/export?ay=${o.ay}${sube ? `&sube=${sube}` : ""}`) } as never);
  }

  async function kitap(res: Response): Promise<Record<string, unknown>> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    return kitapDokumu(wb);
  }

  // ---------------------------------------------------------------- (a) Türkiye kimliği

  test("(a) Türkiye: Tuzla, Marina ve Tümü'nün dışa aktarım dosyası değişiklikten önceki özetle aynı", async () => {
    const simdi: Record<string, string> = {};
    for (const k of KAPSAMLAR) {
      const res = await disaAktarim(k === ALL_BRANCHES ? null : k);
      assert.equal(res.status, 200, k);
      const dosya = { durum: res.status, ad: res.headers.get("Content-Disposition"), tur: res.headers.get("Content-Type"), kitap: await kitap(res) };
      assert.doesNotMatch(kararli(dosya), KENYA_IZ, `${k}: Nairobi'nin tutarı`);
      simdi[`disa-aktarim › ${k}`] = ozet(dosya);
    }
    assert.deepEqual(simdi, pick(ONCEKI, Object.keys(simdi)));
  });

  test("(a) Türkiye: kasadan çıkan, harcama ve hatırlatıcı kartları ve kart özeti değişiklikten önceki özetle aynı", async () => {
    // Türkiye'nin hatırlatıcıları (tohumda yok): şubenin kirası (küsuratlı) ve işletme geneli vergi
    await o.db.insert(s.reminders).values([
      { title: "PN10 Tuzla kira", kind: "kira", amount: 15_000.5, dueDate: o.seed.d1, anchorDate: o.seed.d1, repeat: "monthly", branchId: "tuzla" },
      { title: "PN10 vergi", kind: "vergi", amount: 2_300, dueDate: o.seed.d1, anchorDate: o.seed.d1, repeat: "none", branchId: null },
    ]);
    const d1 = o.seed.d1;
    const girdiler: [string, string, Record<string, unknown>][] = [
      ["kasadanCikan", "kasadan_cikan_ekle", { tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }],
      ["kasadanCikanTuzla", "kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 85.5, yer: "Migros", aciklama: "süt", belge: "fis", kategori: "Temizlik", harcamalaraYaz: true }],
      ["kasadanCikanTeslim", "kasadan_cikan_ekle", { sube: "Marina", tur: "teslim", tutar: 1_000, yer: "Ali", belge: "yok", harcamalaraYaz: false }],
      ["harcama", "harcama_ekle", { kategori: "Temizlik", tutar: 480.25, tarih: d1 }],
      ["harcamaGenel", "harcama_ekle", { kategori: "Temizlik", tutar: 240, tarih: d1, odemeSekli: "kart", sube: "işletme geneli" }],
      ["harcamaMarina", "harcama_ekle", { kategori: "Temizlik", tutar: 60, tarih: d1, sube: "Marina", aciklama: "kalem" }],
      ["hatirlaticiEkle", "hatirlatici_ekle", { baslik: "Kira", tur: "kira", tutar: 12_500, ilkTarih: "2026-12-01", tekrar: "monthly" }],
      ["hatirlaticiEkleTuzla", "hatirlatici_ekle", { baslik: "Aidat", tur: "odeme", tutar: 1_250.75, ilkTarih: "2026-12-05", tekrar: "none", sube: "Tuzla" }],
      ["hatirlaticiOdendi", "hatirlatici_odendi", { hatirlatici: "PN10 Tuzla kira" }],
      ["hatirlaticiOdendiGenel", "hatirlatici_odendi", { hatirlatici: "PN10 vergi" }],
    ];
    const simdi: Record<string, string> = {};
    for (const k of KAPSAMLAR) {
      for (const [ad, op, girdi] of girdiler) {
        const r = await kart(k, op, girdi);
        assert.doesNotMatch(kararli(r), KENYA_IZ, `${ad} › ${k}`);
        simdi[`${ad} › ${k}`] = ozet(r);
      }
    }
    assert.deepEqual(simdi, pick(ONCEKI, Object.keys(simdi)));
  });

  // ---------------------------------------------------------------- (b) Nairobi'de açılan kartlar

  test("(b) Nairobi: kasadan çıkan ve harcama kartı şilinle açılır; ₺ ve TL yok, para etkisi KES", async () => {
    const cikan = acik(await kart("nairobi", "kasadan_cikan_ekle", { tur: "harcama", tutar: 2_500, yer: "Market", belge: "fis", kategori: "Temizlik", harcamalaraYaz: true }), "kasadan çıkan");
    assert.equal(cikan.kart.branch, "Nairobi");
    assert.equal(cikan.branch, "nairobi");
    assert.doesNotMatch(kararli(cikan), TL_IZI);
    const c = duz(cikan);
    assert.match(c, /Nairobi kasasından 2\.500 KES çıkış eklenecek/);
    assert.match(c, /"label":"Tutar","to":"2\.500 KES"/);
    const para = cikan.kart.money as { label: string; delta: number; birim?: string }[];
    assert.deepEqual(
      para.map((m) => [m.delta, m.birim]),
      [
        [-2_500, "KES"],
        [2_500, "KES"],
      ],
    );
    assert.deepEqual((cikan.ozet.paraEtkisi as string[]).map((x) => x.replace(NBSP, " ")), [`Nairobi kasasındaki nakit: −2.500 KES`, `${para[1].label}: +2.500 KES`]);

    const harcama = acik(await kart("nairobi", "harcama_ekle", { kategori: "Temizlik", tutar: 4_800, tarih: o.seed.d1, odemeSekli: "nakit" }), "harcama");
    assert.equal(harcama.kart.branch, "Nairobi");
    assert.equal((harcama.args as { branchId: string | null }).branchId, "nairobi");
    assert.doesNotMatch(kararli(harcama), TL_IZI);
    assert.match(duz(harcama), /Temizlik & sarf malzemesi gideri eklenecek: 4\.800 KES/);
    assert.deepEqual((harcama.ozet.paraEtkisi as string[]).map((x) => x.replace(NBSP, " ")), [`${(harcama.kart.money as { label: string }[])[0].label}: +4.800 KES`]);
    // Adıyla kendi şubesi de aynı kart
    const adiyla = acik(await kart("nairobi", "harcama_ekle", { sube: "Nairobi", kategori: "Temizlik", tutar: 4_800, tarih: o.seed.d1, odemeSekli: "nakit" }), "harcama adıyla");
    assert.equal(kararli(adiyla.kart), kararli(harcama.kart));
  });

  test("(b) Nairobi: küsurat, işletme geneli ve başka para birimli şube reddedilir (tutar yazılmaz); fiş kapısı yok", async () => {
    const { KESIRSIZ_TUTAR } = await import("../src/lib/para");
    const { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI } = await import("../src/lib/yabanci-rapor");
    const red = async (scope: string, op: string, input: Record<string, unknown>, metin: string) => {
      const r = await kart(scope, op, input);
      assert.ok("hata" in r, `${op} ${JSON.stringify(input)}: kart açıldı`);
      assert.equal(r.hata, metin, `${op} ${JSON.stringify(input)}`);
      assert.doesNotMatch(r.hata, TL_IZI);
    };
    const cikan = { tur: "harcama", yer: "Market", belge: "fis", harcamalaraYaz: false };
    await red("nairobi", "kasadan_cikan_ekle", { ...cikan, tutar: 250.5 }, KESIRSIZ_TUTAR);
    await red("nairobi", "harcama_ekle", { kategori: "Temizlik", tutar: 480.25, tarih: o.seed.d1 }, KESIRSIZ_TUTAR);
    await red("nairobi", "harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1, sube: "işletme geneli" }, YABANCI_ISLETME_GENELI);
    // Nairobi seçiliyken Türkiye şubesinin kaydı (Türk lirası) ve "Tümü"den Nairobi'nin kaydı (şilin): para birimleri karışmaz
    await red("nairobi", "kasadan_cikan_ekle", { ...cikan, tutar: 250, sube: "Tuzla" }, BASKA_PARA_KAYDI);
    await red("nairobi", "harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1, sube: "Marina" }, BASKA_PARA_KAYDI);
    for (const k of [ALL_BRANCHES, "tuzla"]) {
      await red(k, "kasadan_cikan_ekle", { ...cikan, tutar: 250, sube: "Nairobi" }, BASKA_PARA_KAYDI);
      await red(k, "harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1, sube: "Nairobi" }, BASKA_PARA_KAYDI);
    }
    // Fiş fotoğrafı yabancı şubede de eklenir (okuması şubenin parasıyla): eskiden para birimi kapısında düşen kart artık
    // fotoğrafın kendisinin denetimine ulaşır (kimlik 1'in fotoğrafı yok), tutar yazılmaz
    const { RECEIPT_GONE } = await import("../src/server/assistant-ops/receipt");
    for (const [op, input] of [
      ["kasadan_cikan_ekle", { ...cikan, tutar: 250, fisFotografi: 1 }],
      ["harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1, fisFotografi: 1 }],
    ] as const) {
      const r = await kart("nairobi", op, input);
      assert.ok("hata" in r && r.hata === RECEIPT_GONE, `${op}: ${JSON.stringify(r)}`);
      assert.doesNotMatch(JSON.stringify(r), /\d/);
    }
  });

  test("(b) Nairobi: onay kaydı Nairobi'ye şilinle yazar; işlem geçmişinde ₺ ve TL yok", async () => {
    const plan = await import("../src/server/assistant-ops/plan");
    const confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    const onayla = async (op: Parameters<typeof plan.planOp>[1], input: Record<string, unknown>) => {
      await girisYap(o, o.users.admin, "nairobi");
      const card = await plan.planOp({ id: yonetici.id, role: "admin" }, op, input, { scope: "nairobi", now: SIMDI });
      assert.doesNotMatch(JSON.stringify(card), TL_IZI);
      const out = await confirm.confirmOp(yonetici, card.id, SIMDI);
      assert.equal(out.status, "done", out.message);
      return out;
    };
    const oncekiLog = (await o.db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0]?.id ?? 0;
    await onayla("kasadan_cikan_ekle", { tur: "harcama", tutar: 3_100, yer: "Naivas", belge: "fis", harcamalaraYaz: false });
    await onayla("harcama_ekle", { kategori: "Temizlik", tutar: 4_900, tarih: o.seed.d1, odemeSekli: "nakit" });
    const cikan = await o.db.select().from(s.cashOuts).where(eq(s.cashOuts.amount, 3_100));
    assert.deepEqual(
      cikan.map((r) => r.branchId),
      ["nairobi"],
    );
    const gider = await o.db.select().from(s.expenseEntries).where(eq(s.expenseEntries.amount, 4_900));
    assert.deepEqual(
      gider.map((r) => r.branchId),
      ["nairobi"],
    );
    const log = (await o.db.select({ id: s.activityLog.id, action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).orderBy(s.activityLog.id)).filter((l) => l.id > oncekiLog);
    assert.ok(log.length >= 2, JSON.stringify(log));
    for (const l of log) assert.doesNotMatch(`${l.action} ${l.detail ?? ""}`, TL_IZI, l.action);
    assert.ok(log.some((l) => /3\.100 KES/.test((l.detail ?? "").replace(NBSP, " "))), JSON.stringify(log));
    assert.ok(log.some((l) => /4\.900 KES/.test((l.detail ?? "").replace(NBSP, " "))), JSON.stringify(log));
  });

  // ---------------------------------------------------------------- (c) Kapalı kalan kartlar

  test("(c) hatırlatıcı kartları kapalı: Nairobi'de açılmaz; Tümü'den ya da Tuzla'dan adıyla seçilen Nairobi hatırlatıcısı da", async () => {
    await o.db.insert(s.reminders).values({ title: "Nairobi kira", kind: "kira", amount: KENYA_TUTAR, dueDate: o.seed.d1, anchorDate: o.seed.d1, repeat: "monthly", branchId: "nairobi" });
    for (const [op, input] of [
      ["hatirlatici_ekle", { baslik: "Kira", tur: "kira", tutar: 12_500, ilkTarih: "2026-12-01", tekrar: "monthly" }],
      ["hatirlatici_odendi", { hatirlatici: "Nairobi kira" }],
    ] as const) {
      const r = await kart("nairobi", op, input);
      assert.ok("hata" in r && KAPALI.test(r.hata), `${op}: ${JSON.stringify(r)}`);
    }
    for (const k of [ALL_BRANCHES, "tuzla", "marina"]) {
      const r = await kart(k, "hatirlatici_odendi", { hatirlatici: "Nairobi kira" });
      assert.ok("hata" in r && KAPALI.test(r.hata), `${k}: ${JSON.stringify(r)}`);
      assert.doesNotMatch(JSON.stringify(r), KENYA_IZ);
    }
    // Türkiye'nin hatırlatıcısı Tümü'de açılmaya devam eder
    acik(await kart(ALL_BRANCHES, "hatirlatici_odendi", { hatirlatici: "PN10 vergi" }), "PN10 vergi");
  });

  // ---------------------------------------------------------------- (d) Dosyalar

  test("(d) Nairobi'nin dışa aktarım dosyası şilinle: hazır ekranların sekmeleri, Türk lirası izi ve Türkiye verisi yok", async () => {
    const res = await disaAktarim("nairobi");
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(res.headers.get("Content-Type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    assert.equal(res.headers.get("Content-Disposition"), `attachment; filename="asil-panel-${o.ay}-nairobi.xlsx"`, "adı şubenin markasıyla, indiren kim olursa olsun");
    const dokum = await kitap(res);
    assert.deepEqual(Object.keys(dokum), ["Nasıl Okunur", "Özet", `Gelir-Gider ${o.ay.slice(0, 4)}`, "Satış", "Sabit Giderler", "Aylık Harcamalar"]);
    const metin = kararli(dokum);
    assert.doesNotMatch(metin, TL_IZI);
    assert.doesNotMatch(metin, /Tuzla|Marina/);
    assert.match(metin, /KES/);
    // Para hücreleri şubenin biçimiyle (kesirsiz, kod sonda)
    assert.match(metin, /\[#,##0 \\"KES\\";\[Red\]-#,##0 \\"KES\\"\]/);
    // Nairobi'nin işaretli tutarı (gider, satış satırı, yatırım) dosyada
    for (const sekme of ["Satış", "Aylık Harcamalar", "Sabit Giderler"]) assert.match(kararli(dokum[sekme]), /777777/, sekme);
    // Özet'in rakamları ekranın (yabanciAySummary) rakamları
    const { yabanciAySummary } = await import("../src/lib/mcp/answers/yabanci-ay");
    const { loadModel } = await import("../src/server/data/dataset");
    const { paraBicimi } = await import("../src/lib/format");
    const ay = await kapsamda("nairobi", async () => yabanciAySummary(await loadModel(), o.ay, { base: "http://panel.test" }, paraBicimi("KES"), "Kenya şubesinde"));
    assert.ok(ay.gerceklesen, "ayın rakamları var");
    const ozetSekme = (dokum["Özet"] as string[]).join("\n");
    for (const v of [ay.gerceklesen.ciroKdvDahil, ay.gerceklesen.sabitGiderler, ay.gerceklesen.aylikHarcamalar, ay.gerceklesen.toplamGider]) {
      assert.ok(v !== null && new RegExp(`:\\d+ ${v} \\[`).test(ozetSekme), `Özet'te ${v} yok:\n${ozetSekme}`);
    }
  });

  test("(d) muhasebe paketi Nairobi'de kapalı kalır (409, tutar yok)", async () => {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { GET } = await import("../src/app/api/muhasebe/paket/route");
    const res = await GET({ nextUrl: new URL(`http://panel.test/api/muhasebe/paket?ay=${o.ay}&sube=nairobi`) } as never);
    assert.equal(res.status, 409);
    assert.equal(res.headers.get("Content-Disposition"), null);
    const metin = await res.text();
    assert.match(metin, KAPALI);
    assert.doesNotMatch(metin, /\d|₺|\bTL\b/);
  });

  test("(b) panelin tanımadığı para birimli şubede tutarlı kart açılmaz (tutar \"—\" görünürdü)", async () => {
    const { PARA_TANINMIYOR } = await import("../src/server/assistant-ops/preview");
    await o.db.insert(s.branches).values({ id: "tanimsiz", name: "Tanımsız", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 9, country: "KE", currency: "XYZ", businessType: "perakende", locale: "en", features: [] });
    try {
      for (const [op, input] of [
        ["harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1 }],
        ["kasadan_cikan_ekle", { tur: "harcama", yer: "Market", belge: "fis", harcamalaraYaz: false, tutar: 250 }],
      ] as const) {
        const r = await kart("tanimsiz", op, input);
        assert.ok("hata" in r, `${op}: kart açıldı: ${JSON.stringify(r)}`);
        assert.equal(r.hata, PARA_TANINMIYOR, op);
      }
    } finally {
      await o.db.delete(s.branches).where(eq(s.branches.id, "tanimsiz"));
    }
  });

  // ---------------------------------------------------------------- (e) Vardiya kartının part-time farkı

  test("(e) vardiya kartı: Nairobi'de eski part-time kaydı varken Para etkisi satırı yok, ₺ yok, not neden söyler; Tuzla'nın part-time farkı aynı", async () => {
    // Part-time kişi iki şubede: Tuzla'da Vardiya'ya bağlı (günlük 1.500 ₺), Nairobi'de P10c'den önce yazılmış eski kayıt
    // (bugün personel yazımı ana para kilidinden geçer; kayıt doğrudan eklenir). Hafta iki aya bölünür (Kasım/Aralık)
    const gun = (i: number) => `2026-${i === 0 ? "11-30" : `12-0${i}`}`;
    const kisiler = [
      { branchId: "tuzla", name: "Zeynep Part", ref: "n:zeynep part" },
      { branchId: "nairobi", name: "Wanjiru Part", ref: "n:wanjiru part" },
    ];
    const vardiyalar = await o.db
      .insert(s.shifts)
      .values(kisiler.map((k) => ({ branchId: k.branchId, date: gun(1), personRef: k.ref, userId: null, personName: k.name, kind: "work" as const, startMin: 600, endMin: 1080, updatedByName: "Ali" })))
      .returning({ id: s.shifts.id });
    const personel = await o.db
      .insert(s.staff)
      .values(kisiler.map((k) => ({ branchId: k.branchId, name: k.name, kind: "part_time" as const, dailyWage: 1500, personRef: k.ref, startMonth: "2026-01" })))
      .returning({ id: s.staff.id });
    try {
      const tek = (kisi: string, sube?: string) => ({ ...(sube ? { sube } : {}), kisi, gunler: [{ gun: gun(0), metin: "10-18" }, { gun: gun(2), metin: "12-20" }] });
      const toplu = (kisi: string, sube?: string) => ({ ...(sube ? { sube } : {}), kisiler: [{ kisi, gunler: [{ gun: gun(0), metin: "10-18" }, { gun: gun(3), metin: "izin" }, { gun: gun(4), metin: "09-17" }] }] });

      // Türkiye: Tuzla'nın kartları (part-time farkı ₺ ile) değişiklikten önceki kodla alınan özetle aynı
      const simdi: Record<string, string> = {};
      for (const k of ["tuzla", ALL_BRANCHES]) {
        const sube = k === ALL_BRANCHES ? "Tuzla" : undefined;
        for (const [ad, op, girdi] of [
          ["vardiyaHucre", "vardiya_hucre_yaz", tek("Zeynep Part", sube)],
          ["vardiyaHafta", "vardiya_hafta_yaz", toplu("Zeynep Part", sube)],
        ] as const) {
          const r = acik(await kart(k, op, girdi), `${ad} › ${k}`);
          const para = r.kart.money as { delta: number; birim?: string }[];
          assert.ok(para.length > 0 && para.every((m) => m.birim === undefined), `${ad} › ${k}: ${JSON.stringify(para)}`);
          // Kartın Para etkisi satırı ekranda signedPara ile yazılır: birimsiz satır Türk lirasıyla
          assert.ok(para.every((m) => signedPara(m.delta, m.birim).endsWith(" ₺")), `${ad} › ${k}`);
          assert.ok("paraEtkisi" in r.ozet, `${ad} › ${k}: ${JSON.stringify(r.ozet)}`);
          simdi[`${ad} › ${k}`] = ozet(oncekiSoz(r));
        }
      }
      assert.deepEqual(simdi, pick(VARDIYA_ONCEKI, Object.keys(simdi)));

      // Nairobi: Para etkisi satırı yok, ₺ ve TL yok; uyarı part-time ücretinin bu şubede hesaplanmadığını söyler
      const { YABANCI_PART_TIME_NOTU } = await import("../src/server/assistant-ops/shift-week");
      for (const [k, sube] of [
        ["nairobi", undefined],
        [ALL_BRANCHES, "Nairobi"],
      ] as const) {
        for (const [op, girdi] of [
          ["vardiya_hucre_yaz", tek("Wanjiru Part", sube)],
          ["vardiya_hafta_yaz", toplu("Wanjiru Part", sube)],
        ] as const) {
          const r = acik(await kart(k, op, girdi), `${op} › ${k}`);
          assert.equal(r.kart.branch, "Nairobi");
          assert.deepEqual(r.kart.money ?? [], [], `${op} › ${k}: ${JSON.stringify(r.kart.money)}`);
          assert.ok((r.kart.warnings as string[]).includes(YABANCI_PART_TIME_NOTU), `${op} › ${k}: ${JSON.stringify(r.kart.warnings)}`);
          assert.doesNotMatch(kararli(r), TL_IZI, `${op} › ${k}`);
          assert.ok(!("paraEtkisi" in r.ozet), `${op} › ${k}: ${JSON.stringify(r.ozet)}`);
          const ekranda = moneyLines(r.kart.money as never).map((m) => signedPara(m.delta, m.birim));
          assert.deepEqual(ekranda, [], `${op} › ${k}`);
        }
      }

      // Geçmiş günlü toplu kart (bugün haftadan sonra): Nairobi'nin uyarısı part-time, yemek kartı, Maaşlar ve Gelir-gider
      // demez (orada bordro yok, Maaşlar kapalı); Tuzla'nın aynı kartı Türkiye cümlesini korur
      const SONRA = new Date("2026-12-19T09:30:00+03:00");
      const TR_GECMIS = /part-time ücreti ve yemek kartı|Maaşlar ve Gelir-gider/;
      for (const [k, sube] of [
        ["nairobi", undefined],
        [ALL_BRANCHES, "Nairobi"],
      ] as const) {
        const r = acik(await kart(k, "vardiya_hafta_yaz", toplu("Wanjiru Part", sube), SONRA), `geçmiş › ${k}`);
        const uyarilar = r.kart.warnings as string[];
        assert.ok(uyarilar.includes("Geçmiş günler değişiyor."), `geçmiş › ${k}: ${JSON.stringify(uyarilar)}`);
        assert.ok(uyarilar.includes(YABANCI_PART_TIME_NOTU), `geçmiş › ${k}: ${JSON.stringify(uyarilar)}`);
        assert.ok(!uyarilar.some((u) => TR_GECMIS.test(u)), `geçmiş › ${k}: ${JSON.stringify(uyarilar)}`);
      }
      const tr = acik(await kart("tuzla", "vardiya_hafta_yaz", toplu("Zeynep Part"), SONRA), "geçmiş › tuzla");
      assert.ok(
        (tr.kart.warnings as string[]).includes("Geçmiş günler değişiyor: part-time ücreti ve yemek kartı Vardiya'dan sayılır, Maaşlar ve Gelir-gider de değişir."),
        JSON.stringify(tr.kart.warnings),
      );
    } finally {
      await o.db.delete(s.shifts).where(inArray(s.shifts.id, vardiyalar.map((r) => r.id)));
      await o.db.delete(s.staff).where(inArray(s.staff.id, personel.map((r) => r.id)));
    }
  });
});

function pick(o: Record<string, string>, keys: string[]): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, o[k] ?? "(önceki özet yok)"]));
}
