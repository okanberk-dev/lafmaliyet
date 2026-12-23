// Yabancı para birimli şubede işlem kartları ve dışa aktarım dosyası (PN10; docs/PARA-BICIMI.md › PN10), veritabanısız
// yarısı. Veritabanlı yarısı ve Türkiye kimliği: tests/yabanci-kart-dosya-db.test.ts.
//
// 1. Para etkisi satırının yazısı (signedPara): birimsiz satır signedTL'in kendisi (Türkiye kartı bayt bayt aynı), "KES"
//    satırı şubenin biçimiyle ve kesirsiz; tanınmayan birimde tutar yok. moneyLines birimi metin olmayan satırı düşürür.
// 2. Kartın şube çözücüsü: hazır kartta (kasadan çıkan, harcama) kaydın şubesi seçimin para biriminde olmalı; yabancı
//    şubenin görünümünden işletme geneli (Türk lirası) kayıt yazılmaz; Türkiye kapsamında sonuçlar değişmez. Para kartı
//    (hatırlatıcı) yabancı şubede kapalı kalır.
// 3. Yabancı şubenin kitabı (buildYabanciWorkbook): yalnız hazır ekranların sekmeleri, para hücreleri şubenin biçimiyle,
//    hiçbir hücrede, biçimde ya da notta Türk lirası izi yok; toplamlar tamsayı kuruşta.
// 4. Vardiya kartının part-time farkı (partTimeMoney): yabancı para birimli şubede Para etkisi satırı çizilmez, kartın
//    uyarısı nedenini söyler (part-time ücreti Türkiye bordrosuyla hesaplanır, ülkeye göre bordro yok).
//
// Çalıştırma: npx tsx --test tests/yabanci-kart-dosya.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { moneyLines, signedPara, signedTL } from "../src/lib/assistant/op-contract";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { paraBicimi } from "../src/lib/format";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import type { yabanciAySummary, yabanciYilSummary } from "../src/lib/mcp/answers/yabanci-ay";
import { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI } from "../src/lib/yabanci-rapor";

// Asistanın çözücüsü "server-only" içe aktarır; testte boş modülle değiştirilir
const requireModule = createRequire(import.meta.url);
{
  const p = requireModule.resolve("server-only");
  requireModule.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
}

const TL_IZI = /₺|\bTL\b|\b[Ll]ira\b|\bTRY\b/;
const NBSP = /[  ]/g;

test("1. signedPara: birimsiz satır signedTL'in aynısı; KES şubenin biçimiyle; tanınmayan birimde tutar yok", () => {
  for (const v of [0, 1, -1, 0.004, -0.004, 0.005, 12.345, -80, 1250, 1250.5, -15000.5, 777777, 1e9 + 0.25]) assert.equal(signedPara(v), signedTL(v), String(v));
  assert.equal(signedPara(-2500, "KES").replace(NBSP, " "), "−2.500 KES");
  assert.equal(signedPara(2500, "KES").replace(NBSP, " "), "+2.500 KES");
  assert.equal(signedPara(0, "KES").replace(NBSP, " "), "0 KES");
  assert.equal(signedPara(777777, "KES").replace(NBSP, " "), "+777.777 KES");
  // Kesirsiz para biriminde ondalık yazılmaz (kart küsuratı zaten reddeder)
  assert.doesNotMatch(signedPara(1250.75, "KES"), /,/);
  assert.equal(signedPara(10, "XYZ"), "—");
  assert.equal(signedPara(10, ""), "—");
  for (const v of [-2500, 0, 2500]) assert.doesNotMatch(signedPara(v, "KES"), TL_IZI);
});

test("1. moneyLines: birim metinse satır kalır, değilse düşer; birimsiz satır değişmez", () => {
  assert.deepEqual(moneyLines([{ label: "Kasım gideri", delta: 10 }]), [{ label: "Kasım gideri", delta: 10 }]);
  assert.deepEqual(moneyLines([{ label: "Nairobi kasası", delta: -2500, birim: "KES" }]), [{ label: "Nairobi kasası", delta: -2500, birim: "KES" }]);
  assert.deepEqual(moneyLines([{ label: "bozuk", delta: 1, birim: 5 }, { label: "iyi", delta: 2 }]), [{ label: "iyi", delta: 2 }]);
});

const B = (id: string, o: Partial<BranchRow> = {}): BranchRow => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, ...o });
const SUBELER: BranchRow[] = [B("tuzla"), B("marina", { sortOrder: 2 }), B("online", { kind: "online", posSource: "yok", sortOrder: 3 }), B("nairobi", { name: "Nairobi", sortOrder: 4, country: "KE", currency: "KES" })];

function hata(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof ToolInputError, String(e));
    return e.message;
  }
  assert.fail("hata bekleniyordu");
}

test("2. çözücü: hazır kartın şubesi seçimin para biriminde; yabancı şubede işletme geneli yok; Türkiye sonuçları aynı", async () => {
  const { expenseBranch, physicalBranch } = await import("../src/server/assistant-ops/resolve");
  // Nairobi seçili: kayıt Nairobi'ye (eskiden "Tümü"nün sorusu dönüyordu)
  assert.deepEqual(expenseBranch(undefined, "nairobi", SUBELER, "islem:harcama_ekle"), { branchId: "nairobi", scope: "nairobi", label: "Nairobi" });
  assert.deepEqual(expenseBranch("Nairobi", "nairobi", SUBELER, "islem:harcama_ekle"), { branchId: "nairobi", scope: "nairobi", label: "Nairobi" });
  assert.equal(physicalBranch(undefined, "nairobi", SUBELER, "islem:kasadan_cikan_ekle").id, "nairobi");
  assert.equal(hata(() => expenseBranch("işletme geneli", "nairobi", SUBELER, "islem:harcama_ekle")), YABANCI_ISLETME_GENELI);
  // Para birimleri karışmaz: Nairobi'den Tuzla, Türkiye kapsamından Nairobi
  assert.equal(hata(() => expenseBranch("Tuzla", "nairobi", SUBELER, "islem:harcama_ekle")), BASKA_PARA_KAYDI);
  assert.equal(hata(() => physicalBranch("Marina", "nairobi", SUBELER, "islem:kasadan_cikan_ekle")), BASKA_PARA_KAYDI);
  for (const k of [ALL_BRANCHES, "tuzla", "online"]) {
    assert.equal(hata(() => physicalBranch("Nairobi", k, SUBELER, "islem:kasadan_cikan_ekle")), BASKA_PARA_KAYDI, k);
    assert.equal(hata(() => expenseBranch("Nairobi", k, SUBELER, "islem:harcama_ekle")), BASKA_PARA_KAYDI, k);
  }
  // Etkin kasası olmayan yabancı şube seçiliyken kayıt Türk lirası varsayılanına düşmez (işletme geneli kayıt sessizce
  // açılırdı)
  const pasif = B("mombasa", { name: "Mombasa", active: false, sortOrder: 5, country: "KE", currency: "KES" });
  assert.equal(hata(() => expenseBranch(undefined, "mombasa", [B("tuzla"), pasif], "islem:harcama_ekle")), BASKA_PARA_KAYDI);
  assert.equal(hata(() => expenseBranch(undefined, "mombasa", [...SUBELER, pasif], "islem:harcama_ekle")), BASKA_PARA_KAYDI);
  // Para kartı (hatırlatıcı) Nairobi'de kapalı kalır: kapalı metin
  assert.match(hata(() => expenseBranch(undefined, "nairobi", SUBELER, "islem:hatirlatici_ekle")), /^Nairobi başka para birimiyle \(KES\) çalışıyor; hatırlatıcı kartı/);
  assert.match(hata(() => physicalBranch("Nairobi", ALL_BRANCHES, SUBELER, "islem:hatirlatici_ekle")), /^Nairobi başka para birimiyle \(KES\) çalışıyor/);
  // Para dışı kart (vardiya) Nairobi'de açık, "Tümü"de adıyla da
  assert.equal(physicalBranch("Nairobi", ALL_BRANCHES, SUBELER, "islem:vardiya_hucre_yaz").id, "nairobi");
  // Türkiye: bugünkü sonuçlar
  assert.deepEqual(expenseBranch(undefined, "marina", SUBELER, "islem:harcama_ekle"), { branchId: "marina", scope: "marina", label: "Marina" });
  assert.deepEqual(expenseBranch("işletme geneli", ALL_BRANCHES, SUBELER, "islem:harcama_ekle"), { branchId: null, scope: ALL_BRANCHES, label: "İşletme geneli" });
  assert.deepEqual(expenseBranch("işletme geneli", "tuzla", SUBELER, "islem:harcama_ekle"), { branchId: null, scope: ALL_BRANCHES, label: "İşletme geneli" });
  assert.deepEqual(expenseBranch("Tuzla", ALL_BRANCHES, SUBELER, "islem:harcama_ekle"), { branchId: "tuzla", scope: "tuzla", label: "Tuzla" });
  assert.match(hata(() => expenseBranch(undefined, ALL_BRANCHES, SUBELER, "islem:harcama_ekle")), /\(Tuzla, Marina ya da işletme geneli\); kendin seçme/);
  assert.match(hata(() => physicalBranch(undefined, ALL_BRANCHES, SUBELER, "islem:kasadan_cikan_ekle")), /\(Tuzla, Marina\); kendin seçme/);
  assert.equal(physicalBranch("Marina", "tuzla", SUBELER, "islem:kasadan_cikan_ekle").id, "marina");
});

test("3. yabancı şubenin kitabı: hazır ekranların sekmeleri, şubenin para biçimi, Türk lirası izi yok", async () => {
  const { buildYabanciWorkbook, yabanciParaBicimi, yabanciSekmeler } = await import("../src/app/api/export/yabanci-kitap");
  const para = paraBicimi("KES");
  assert.equal(yabanciParaBicimi(para), '#,##0 "KES";[Red]-#,##0 "KES"');
  assert.equal(yabanciParaBicimi({ kesir: 2, kod: "EUR" }), '#,##0.00 "EUR";[Red]-#,##0.00 "EUR"');
  // Özet ve yıl: PN08'in saf özetinin biçimi (model yerine elle kurulmuş özet; burada yalnız kitabın yazımı denetlenir)
  const ozet = {
    ay: "2026-11",
    ayAdi: "Kasım 2026",
    durum: "bitti",
    paraBirimi: "KES",
    kdvOrani: 0.16,
    acikGun: 28,
    ayinGunSayisi: 30,
    gerceklesen: { ciroKdvDahil: 1_160_000, ciroKdvHaric: 1_000_000, kdv: 160_000, sabitGiderler: 300_000, aylikHarcamalar: 120_000, toplamGider: 420_000, kar: 580_000, karMarjiYuzde: 58 },
    not: { baslik: "KDV hariç ciro", metin: "Kenya şubesinde ciro KDV dahil girilir." },
    uyarilar: [],
    hesap: ["Kayıtlı giderler = 300.000 KES + 120.000 KES = 420.000 KES"],
    kaynak: ["Tutarlar KES; para dönüşümü yok"],
    veriOlanAylar: ["2026-11"],
    panelAdresi: "",
    gelirGiderAdresi: "",
  } satisfies ReturnType<typeof yabanciAySummary>;
  const yil = {
    yil: 2026,
    paraBirimi: "KES",
    kdvOrani: 0.16,
    aylar: [{ ay: "2026-11", ayAdi: "Kasım 2026", ciroKdvDahil: 1_160_000, ciroKdvHaric: 1_000_000, gider: 420_000, kar: 580_000 }],
    toplam: { ciroKdvDahil: 1_160_000, ciroKdvHaric: 1_000_000, gider: 420_000, kar: 580_000 },
    not: { baslik: "Gelir-gider", metin: "Şubenin para biriminde." },
    hesap: [],
    kaynak: [],
    panelAdresi: "",
  } satisfies ReturnType<typeof yabanciYilSummary>;
  const girdi: Parameters<typeof buildYabanciWorkbook>[0] = {
    sube: "Nairobi",
    para,
    ay: "2026-11",
    ozet,
    yil,
    satis: {
      satirlar: [
        { ad: "Espresso", adet: 10, ciro: 2_000, not: null, asilposGun: null },
        { ad: "Latte", adet: 5.5, ciro: 1_500, not: "akşam", asilposGun: 3 },
      ],
      komisyon: { tutar: 35, kart: 1_750, oran: 0.02 },
      not: { title: "Satışlar", text: "Satırlar elle girilir." },
    },
    sabit: {
      kalemler: [{ ad: "Kira", bolum: "Kira", donem: "Aylık", tutar: 300_000, aylik: 300_000, baslangic: "2026-01", bitis: null, not: null }],
      yatirimlar: [{ ad: "Kahve makinesi", tutar: 777_777, tarih: "2026-11-02", not: null }],
      not: { title: "Sabit giderler", text: "Şubenin kendi kalemleri." },
    },
    harcamalar: {
      satirlar: [
        { tarih: "2026-11-03", kategori: "Temizlik", aciklama: "deterjan", odeme: "Nakit", tutar: 1_200, not: null },
        { tarih: "2026-11-04", kategori: "Market", aciklama: null, odeme: null, tutar: 800, not: "fiş" },
      ],
      not: { title: "Aylık harcamalar", text: "Şubenin kayıtları." },
    },
    now: new Date("2026-12-16T09:00:00.000Z"),
  };
  const wb = buildYabanciWorkbook(girdi);
  // Kitabın adı şubenin markasıyla (docs/MUHASEBE-PAKETI.md › Dosyanın adı ve markası): verilmezse bugünkü
  const adi = (w: typeof wb) => [w.creator, w.worksheets[0].getCell("A1").value];
  assert.deepEqual(adi(wb), ["L'Affogato", "L'Affogato – Nairobi şubesi raporu"]);
  assert.deepEqual(adi(buildYabanciWorkbook({ ...girdi, marka: "asil" })), ["Asil yönetim paneli", "Asil yönetim paneli – Nairobi şubesi raporu"]);
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    yabanciSekmeler("2026-11"),
  );
  const hucreler: string[] = [];
  const bicimler = new Set<string>();
  for (const ws of wb.worksheets) {
    ws.eachRow((r) =>
      r.eachCell((c) => {
        hucreler.push(`${ws.name}!${c.address} ${typeof c.value === "object" && c.value !== null && !(c.value instanceof Date) ? JSON.stringify(c.value) : String(c.value)}`);
        if (c.numFmt) bicimler.add(c.numFmt);
      }),
    );
  }
  const hepsi = `${hucreler.join("\n")}\n${[...bicimler].join("\n")}`;
  assert.doesNotMatch(hepsi, TL_IZI);
  assert.ok(bicimler.has('#,##0 "KES";[Red]-#,##0 "KES"'), [...bicimler].join(" | "));
  // Toplamlar tamsayı kuruşta: harcamalar 2.000, satış cirosu 3.500, yatırım 777.777
  const deger = (sekme: string, ilk: string, sutun: number) => {
    const ws = wb.getWorksheet(sekme)!;
    let v: unknown;
    ws.eachRow((r) => {
      if (r.getCell(1).value === ilk) v = r.getCell(sutun).value;
    });
    return v;
  };
  assert.equal(deger("Aylık Harcamalar", "TOPLAM", 5), 2_000);
  assert.equal(deger("Satış", "TOPLAM", 3), 3_500);
  assert.equal(deger("Satış", "TOPLAM", 2), 15.5);
  assert.equal(deger("Satış", "Kart komisyonu", 3), 35);
  assert.equal(deger("Özet", "Toplam gider", 2), 420_000);
  assert.equal(deger("Gelir-Gider 2026", "TOPLAM", 5), 580_000);
  assert.ok(hucreler.some((h) => /Sabit Giderler!B\d+ 777777$/.test(h)), "yatırım tutarı");
  assert.match(hepsi.replace(NBSP, " "), /Tutarlar KES; para dönüşümü yok\./);
});

test("4. vardiya kartının part-time farkı: yabancı para birimli şubede Para etkisi satırı yok, not var (veritabanına gitmeden)", async () => {
  const { partTimeMoney, YABANCI_PART_TIME_NOTU } = await import("../src/server/assistant-ops/shift-week");
  const degisen = [{ ref: "n:wanjiru", name: "Wanjiru", old: [null, null, null, null, null, null, null], next: [{ kind: "work" as const, startMin: 600, endMin: 1080, note: null }, null, null, null, null, null, null] }];
  // Şubenin profilinden: Kenya şilini, panelin tanımadığı para birimi; Türkiye satırı bu yoldan geçmez (veritabanı ister)
  for (const sube of [SUBELER[3], B("tanimsiz", { currency: "XYZ" })]) {
    const r = await partTimeMoney(sube, "2026-11-30", degisen);
    assert.deepEqual(r, { money: [], note: YABANCI_PART_TIME_NOTU }, sube.id);
    assert.doesNotMatch(JSON.stringify(r), TL_IZI);
  }
  assert.doesNotMatch(YABANCI_PART_TIME_NOTU, /\d/);
});
