// Yerel yuvarlama kopyası yasağı (EX1 PR 7): para yuvarlamasının tek yeri src/lib/money.ts'tir. src'de yeni bir yerel
// yuvarlama yardımcısı (r2, round2, roundKurus, kurus adıyla tanım), satır içi Math.round(x * 100) / 100 ya da
// toleranslı bir kopya (Math.round(... + 1e-N), Number.EPSILON) eklemek bu testi kırar: money.ts'in `kurus`, `toKurus`,
// `sumKurus`, `dagit` işlevlerini kullanın.
//
// Henüz taşınmamış kopyalar aşağıdaki izin listesindedir (dosya → satır sayısı, etiket). Liste YALNIZ KÜÇÜLÜR: bir kopya
// taşınınca ya da silinince listedeki sayı da düşer (test, listede fazla yazan dosyayı da yakalar). Etiketler:
//   "PR 11a/11b/11c/11d" düz Math.round para kopyası, EX1 plan §PR 11'in grubu (a: cari, kasa, harcamalar; b: satış,
//                        asilpos, modpos, mcp; c: dışa aktarım ve muhasebe paketi; d: closed-period)
//   "PR 11"              düz Math.round para kopyası, PR 11'de grubu atanacak (ürünler, bildirim, atık, vb.)
//   "yarı toleranslı"    Number.EPSILON'lu kopya; düz Math.round'dan farkı yarım kuruş sınırında, PR 11'de karakterizasyonla
//   "dış sistem"         Paraşüt UBL / e-fatura / eşleme: dış sistemin hesabıyla eşleşmek zorunda, ayrıca doğrulanır
//   "para değil"         gösterge, tarama, güven puanı, yüzde: para yuvarlaması değil
// Yeni dosya eklemek için neden yazın; "kopya yeni değil" diye listeyi şişirmeyin: kural yeni kopyayı yasaklamaktır.
// İzin listesini yeniden üretmek (yalnız küçülttükten sonra, farkı okuyarak):
//   PARA_YASAGI_YAZ=/tmp/izin.json npx tsx --test tests/para-yuvarlama-yasagi.test.ts
// Çalıştırma: npx tsx --test tests/para-yuvarlama-yasagi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const root = join(__dirname, "..");
const SRC = join(root, "src");
/** Tek yuvarlama yeri: burada tanım serbesttir */
const MONEY = "src/lib/money.ts";

/** Yasaklı kalıplar; bir satır hangisine uyarsa uysun bir kez sayılır */
const KALIPLAR: { ad: string; re: RegExp }[] = [
  // Toleranslı kopya: Math.round(v * 100 + 1e-7), Math.round((v + Number.EPSILON) * 100), Math.sign ile
  { ad: "toleranslı yuvarlama (1e-N, Number.EPSILON, Math.sign)", re: /Math\.round\([^\n]*(?:\*\s*100[^\n]*(?:\+|-)\s*1e-\d+|Number\.EPSILON[^\n]*\*\s*100|\*\s*100[^\n]*Math\.sign)/ },
  // Yerel yardımcı tanımı: const r2 = ..., function round2(...), let kurus ...
  { ad: "yerel tanım (r2, round2, roundKurus, kurus)", re: /\b(?:function\s+(?:r2|round2|roundKurus|kurus)\s*[(<]|(?:const|let|var)\s+(?:r2|round2|roundKurus|kurus)\b[^=\n]*=\s*(?:async\s*)?(?:\([^)]*\)\s*(?::\s*[\w<>\[\]| ]+)?\s*=>|function\b|\w+\s*=>))/ },
  // Satır içi düz kuruş yuvarlaması: Math.round(x * 100) / 100
  { ad: "satır içi Math.round(x * 100) / 100", re: /Math\.round\([^\n]*\*\s*100\s*\)\s*\/\s*100\b/ },
];

function ts(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const yol = join(dir, e.name);
    if (e.isDirectory()) out.push(...ts(yol));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(yol);
  }
  return out;
}

const yorum = (satir: string) => /^\s*(?:\/\/|\/\*|\*)/.test(satir);

/** dosya → eşleşen satırlar */
function tara(): Map<string, { no: number; kalip: string; metin: string }[]> {
  const sonuc = new Map<string, { no: number; kalip: string; metin: string }[]>();
  for (const yol of ts(SRC).sort()) {
    const dosya = relative(root, yol).split("\\").join("/");
    if (dosya === MONEY) continue;
    const satirlar = readFileSync(yol, "utf8").split("\n");
    satirlar.forEach((metin, i) => {
      if (yorum(metin)) return;
      const k = KALIPLAR.find((x) => x.re.test(metin));
      if (!k) return;
      const liste = sonuc.get(dosya) ?? [];
      liste.push({ no: i + 1, kalip: k.ad, metin: metin.trim().slice(0, 140) });
      sonuc.set(dosya, liste);
    });
  }
  return sonuc;
}

type Giris = { sayi: number; etiket: string };

/** İzin listesi: bugün taşınmamış kopyalar. Yalnız küçülür. */
const IZIN: Record<string, Giris> = {
  "src/app/api/export/workbook.ts": { sayi: 1, etiket: "PR 11c" },
  "src/app/panel/dashboard-daily.ts": { sayi: 1, etiket: "PR 11" },
  "src/app/panel/dashboard-tasks.tsx": { sayi: 1, etiket: "PR 11" },
  "src/app/panel/faturalar/invoice-dialog.tsx": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/faturalar/rules.ts": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/hatirlaticilar/branch-area.tsx": { sayi: 1, etiket: "PR 11" },
  "src/app/panel/kasa/cash-form.tsx": { sayi: 5, etiket: "PR 11a" },
  "src/app/panel/kasa/cash-history.tsx": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/kasa/cash-out-dialog.tsx": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/kasa/okc-form.ts": { sayi: 2, etiket: "PR 11a" },
  "src/app/panel/komisyonlar/channel-month-dialog.tsx": { sayi: 2, etiket: "PR 11" },
  "src/app/panel/komisyonlar/page.tsx": { sayi: 1, etiket: "PR 11" },
  "src/app/panel/komisyonlar/texts.ts": { sayi: 2, etiket: "PR 11" },
  "src/app/panel/satislar/sales-logic.ts": { sayi: 3, etiket: "PR 11b" },
  "src/app/panel/tedarikciler/[cari]/page.tsx": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/tedarikciler/breakdowns.ts": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/tedarikciler/cari-ui.tsx": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/tedarikciler/logic.ts": { sayi: 2, etiket: "PR 11a" },
  "src/app/panel/tedarikciler/shared-cari.tsx": { sayi: 1, etiket: "PR 11a" },
  "src/app/panel/urunler/fiyatlar/bulk-editor.tsx": { sayi: 1, etiket: "PR 11" },
  "src/app/panel/urunler/price-text.ts": { sayi: 1, etiket: "PR 11" },
  "src/app/panel/urunler/site/site-menu-matching.tsx": { sayi: 1, etiket: "PR 11" },
  "src/components/akmanos/gauge/gauge.tsx": { sayi: 1, etiket: "para değil" },
  "src/components/panel/scan-editor.tsx": { sayi: 1, etiket: "para değil" },
  "src/components/ui/gauge.tsx": { sayi: 1, etiket: "para değil" },
  "src/lib/asilpos/bank-pos.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/day.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/devir.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/diffs.ts": { sayi: 2, etiket: "PR 11b" },
  "src/lib/asilpos/gun-ayrinti.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/gun-sonu.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/ikram.ts": { sayi: 2, etiket: "PR 11b" },
  "src/lib/asilpos/modpos-gunler.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/modpos-ice-aktarim.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/asilpos/prefill.ts": { sayi: 2, etiket: "PR 11b" },
  "src/lib/asilpos/sales.ts": { sayi: 3, etiket: "PR 11b" },
  "src/lib/branch-day.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/calc/duplicate-expense.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/calc/engine.ts": { sayi: 2, etiket: "PR 11" },
  "src/lib/cari/account.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cari/balance.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cari/branch-account.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-ladmin.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-modpos.ts": { sayi: 2, etiket: "PR 11a" },
  "src/lib/cash-month.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-outs.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-plan-branch.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-plan.ts": { sayi: 2, etiket: "PR 11a" },
  "src/lib/cash-report.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-requests.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/cash-revenue.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/closed-days.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/closed-period.ts": { sayi: 1, etiket: "PR 11d" },
  "src/lib/commission/report.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/count-item.ts": { sayi: 2, etiket: "PR 11" },
  "src/lib/format.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/investments.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/invoice-lines.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/invoice-split-compare.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/iscilik.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/kacak.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/kasa-gunden-gune.ts": { sayi: 1, etiket: "PR 11a" },
  "src/lib/kayip-onleme.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/kdv.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/kiyas.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/mcp/answers/common.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/modpos/compare.ts": { sayi: 4, etiket: "PR 11b" },
  "src/lib/modpos/foy.ts": { sayi: 1, etiket: "PR 11b" },
  "src/lib/modpos/z.ts": { sayi: 2, etiket: "PR 11b" },
  "src/lib/muhasebe/paket.ts": { sayi: 1, etiket: "PR 11c" },
  "src/lib/okc-z.ts": { sayi: 2, etiket: "PR 11" },
  "src/lib/photo-read/common.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/photo-scan.ts": { sayi: 1, etiket: "para değil" },
  "src/lib/reminders.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/scan/enhance.ts": { sayi: 1, etiket: "para değil" },
  "src/lib/scan/quality.ts": { sayi: 1, etiket: "para değil" },
  "src/lib/scan/stitch.ts": { sayi: 2, etiket: "para değil" },
  "src/lib/site-menu/plan.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/staff-advances.ts": { sayi: 1, etiket: "yarı toleranslı" },
  "src/lib/sube-karsilastirma.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/teslim.ts": { sayi: 2, etiket: "PR 11" },
  "src/lib/upcoming-scope.ts": { sayi: 1, etiket: "PR 11" },
  "src/lib/weekly/items.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/actions/cash-plan.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/actions/commission.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/actions/recipe-requests.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/asilpos/foto.ts": { sayi: 1, etiket: "PR 11b" },
  "src/server/asilpos/gun-sonu.ts": { sayi: 1, etiket: "PR 11b" },
  "src/server/asilpos/modpos-gecmis.ts": { sayi: 1, etiket: "PR 11b" },
  "src/server/cash/blind-count.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/cash/late-chain.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/cash/report-store.ts": { sayi: 2, etiket: "PR 11a" },
  "src/server/closed-days.ts": { sayi: 2, etiket: "PR 11a" },
  "src/server/data/asilpos-sales.ts": { sayi: 1, etiket: "PR 11b" },
  "src/server/data/cash-late.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/data/cash-out-requests.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/data/cash-plan.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/data/cash-reports.ts": { sayi: 4, etiket: "PR 11a" },
  "src/server/data/cash-requests.ts": { sayi: 1, etiket: "PR 11a" },
  "src/server/data/commission.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/data/count-item.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/data/iscilik.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/data/kayip-onleme.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/data/waste-requests.ts": { sayi: 3, etiket: "PR 11" },
  "src/server/data/waste.ts": { sayi: 3, etiket: "PR 11" },
  "src/server/notify/digest.ts": { sayi: 3, etiket: "PR 11" },
  "src/server/parasut/einvoice.ts": { sayi: 1, etiket: "dış sistem" },
  "src/server/parasut/mapping.ts": { sayi: 1, etiket: "dış sistem" },
  "src/server/parasut/sync.ts": { sayi: 2, etiket: "PR 11" },
  "src/server/parasut/ubl.ts": { sayi: 1, etiket: "dış sistem" },
  "src/server/staff-advances.ts": { sayi: 1, etiket: "PR 11" },
  "src/server/weekly/collect.ts": { sayi: 1, etiket: "PR 11" },
};

/** Etiketi yol kuralından türetir (liste üretirken; liste yazıldıktan sonra elle düzeltilir) */
function etiketOner(dosya: string): string {
  if (/parasut\/(ubl|einvoice|mapping)\.ts$/.test(dosya)) return "dış sistem";
  if (/gauge|\/scan\/|scan-editor|photo-scan|karaoke/.test(dosya)) return "para değil";
  if (/staff-advances\.ts$/.test(dosya) && dosya.startsWith("src/lib/")) return "yarı toleranslı";
  if (/closed-period\.ts$/.test(dosya)) return "PR 11d";
  if (/api\/export\/workbook\.ts$|muhasebe\/paket\.ts$/.test(dosya)) return "PR 11c";
  if (/lib\/cari\/|cash|kasa|harcama|closed-days|tedarikciler|giderler|faturalar|invoice/.test(dosya)) return "PR 11a";
  if (/satislar|asilpos|modpos|\/mcp\/|sales/.test(dosya)) return "PR 11b";
  return "PR 11";
}

test("yeni yerel yuvarlama kopyası yok: izin listesi dışında hiçbir dosyada kalıp bulunmaz", () => {
  const bulunan = tara();
  if (process.env.PARA_YASAGI_YAZ) {
    const yaz = Object.fromEntries([...bulunan].map(([d, l]) => [d, { sayi: l.length, etiket: etiketOner(d) }]));
    writeFileSync(process.env.PARA_YASAGI_YAZ, JSON.stringify(yaz, null, 2));
  }
  const yeni: string[] = [];
  for (const [dosya, liste] of bulunan) {
    const izin = IZIN[dosya]?.sayi ?? 0;
    if (liste.length > izin) {
      yeni.push(`${dosya}: izin ${izin}, bulunan ${liste.length}\n` + liste.map((s) => `    satır ${s.no} [${s.kalip}]: ${s.metin}`).join("\n"));
    }
  }
  assert.equal(
    yeni.length,
    0,
    "Yeni yerel yuvarlama kopyası. Para yuvarlaması src/lib/money.ts'te tek yerdedir: kurus(), toKurus(), sumKurus(), dagit() kullanın.\n" + yeni.join("\n"),
  );
});

test("izin listesi güncel: taşınan ya da silinen kopya listeden de düşer (liste yalnız küçülür)", () => {
  const bulunan = tara();
  const eski: string[] = [];
  for (const [dosya, g] of Object.entries(IZIN)) {
    const gercek = bulunan.get(dosya)?.length ?? 0;
    if (gercek < g.sayi) eski.push(`${dosya}: listede ${g.sayi}, dosyada ${gercek} (listeyi küçültün ya da dosyayı listeden çıkarın)`);
  }
  assert.equal(eski.length, 0, eski.join("\n"));
});

test("izin listesindeki her girişin geçerli bir etiketi var ve money.ts listede değil", () => {
  const gecerli = new Set(["PR 11", "PR 11a", "PR 11b", "PR 11c", "PR 11d", "yarı toleranslı", "dış sistem", "para değil"]);
  for (const [dosya, g] of Object.entries(IZIN)) {
    assert.ok(gecerli.has(g.etiket), `${dosya}: geçersiz etiket "${g.etiket}"`);
    assert.ok(g.sayi > 0, `${dosya}: sayı 0`);
    assert.notEqual(dosya, MONEY);
  }
});

test("toleranslı kopya kalmadı: Math.round(... + 1e-N) ve Number.EPSILON yalnız izin listesindeki 'yarı toleranslı' dosyada", () => {
  const bulunan = tara();
  const toleransli = [...bulunan].flatMap(([d, l]) => l.filter((s) => s.kalip.startsWith("toleranslı")).map((s) => `${d}:${s.no}`));
  const izinli = Object.entries(IZIN).filter(([, g]) => g.etiket === "yarı toleranslı").map(([d]) => d);
  for (const t of toleransli) assert.ok(izinli.some((d) => t.startsWith(`${d}:`)), `toleranslı kopya: ${t}`);
});
