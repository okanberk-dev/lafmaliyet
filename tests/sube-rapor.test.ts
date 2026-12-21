// Şube seçimi ve raporlar (denetim 21 Kasım 2026, "rapor" grubu; docs/SUBE.md):
// - #6: Gelir-gider'in ciro, açık gün ve ay notu hücreleri seçili şubenin ay satırına yazar ("Tümü"nde birden çok kasa
//   açıkken ciro ve açık gün kilitli, not Tuzla'ya; denetim 13 Kasım HM-02);
// - #7: Satışlar › Ayı temizle yalnız gösterilen şubenin listesini ve ay bilgisini siler;
// - #26: Bugün'ün kasa satırları (yönetici) "Tümü"de birden çok kasa açıkken şube şube, değilse tek kasanın; zil de;
// - #27: Genel bakış'ın "Yaklaşan ödemeler" kartı Bugün'deki gibi şube seçimine uyar.
// (#11 tests/nakit-plani.test.ts, #21 tests/kasa-ay-bilgisi.test.ts.)
// Burada saf kurallar ve Gelir-gider ızgarasının gönderdiği şube (kanca sahnesi); eylemler, sayfalar, Bugün, zil ve Genel
// bakış gerçek Postgres'te: tests/sube-rapor-db.test.ts (P4: kaynağa bakan denetimlerin yerine).
// Çalıştırma: npx tsx --test tests/sube-rapor.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { ALL_BRANCHES, DEFAULT_BRANCHES, MONTH_TOTALS_LOCKED_TEXT, monthWriteBranch, monthWriteLock, monthWriteNote, type BranchRow } from "../src/lib/branches";
import { canli, canliKur, canliSifirla } from "./helpers/canli-sahnesi";
import { sahne, turAdi } from "./helpers/kanca-sahnesi";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const require = createRequire(import.meta.url);

const branches: BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));

let PnlGrid: typeof import("../src/app/panel/gelir-gider/pnl-grid").PnlGrid;
before(async () => {
  canliKur();
  // Gelir-gider'in eylemleri: çağrı kaydedilir, yanıt "kaydedildi"
  const yol = require.resolve("../src/server/actions/pnl");
  const kayitli = new Proxy({}, { get: (_, ad) => (typeof ad === "string" ? (...a: unknown[]) => (canli.kayit.push({ tur: ad, arg: a }), Promise.resolve({ ok: true, data: null })) : undefined) });
  require.cache[yol] = { id: yol, filename: yol, loaded: true, exports: kayitli } as unknown as NodeJS.Module;
  ({ PnlGrid } = await import("../src/app/panel/gelir-gider/pnl-grid"));
});

// ---------------------------------------------------------------- #6 Gelir-gider ay satırı

// Eylemlerin yazdığı satır (formun şubesi, Tümü'de ve kanalda red, Satışlar'ın ay bilgisi): tests/sube-rapor-db.test.ts

test("#6 Gelir-gider: 'Tümü'de birden çok kasa açıkken ciro, açık gün ve ay notu yazılmaz; online kanalda da", () => {
  // Denetim 13 Kasım HM-02: "Tümü" şubelerin toplamı; ciro ve açık gün hücresi kilitli (monthTotalsLocked). 24 Kasım şube
  // kapsamı: ay notu da artık sessizce Tuzla'ya inmez; online kanalın kasa satışı yok
  const text = monthWriteNote(ALL_BRANCHES, branches);
  assert.equal(text, "Tümü seçili: aylık ciro, açık gün ve ay notu şubelerin toplamıdır, burada yazılmaz; yazmak için şube seçiciden şubeyi seçin.");
  assert.equal(monthWriteLock(ALL_BRANCHES, branches), MONTH_TOTALS_LOCKED_TEXT);
  assert.equal(monthWriteLock("online", branches), "laffogato.net kanalının kasa satışı yok: ciro, açık gün ve ay notu şubelerde yazılır; şube seçiciden şubeyi seçin.");
  assert.equal(monthWriteLock("marina", branches), null);
  assert.equal(monthWriteBranch("marina", branches), "marina");
  assert.equal(monthWriteBranch(ALL_BRANCHES, branches), null);
  assert.equal(monthWriteBranch("online", branches), null);
  assert.equal(monthWriteBranch(ALL_BRANCHES, branches.map((b) => (b.id === "marina" ? { ...b, active: false } : b))), "tuzla", "tek kasada Tümü o kasa");
  // Tek şube seçiliyken ya da tek kasa varken (Marina kapalı) not yok: yazılan gösterilen satırdır
  assert.equal(monthWriteNote("marina", branches), null);
  assert.equal(monthWriteNote("online", branches), null);
  assert.equal(monthWriteNote(ALL_BRANCHES, branches.map((b) => (b.id === "marina" ? { ...b, active: false } : b))), null);
  // Sayfanın ızgaraya verdiği not, kilit ve şube: tests/sube-rapor-db.test.ts
});

test("#6 Gelir-gider ızgarası: ciro, açık gün (masaüstü ve telefon) ve ay notu sayfanın şubesini gönderir", async () => {
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
  const ay = "2026-11";
  const hucre = (value: number) => ({ value, overridden: false });
  const sections = [{ key: "gelir", label: "Gelir", rows: [{ def: { key: "revenue", label: "POS cirosu", kind: "manual", editable: true }, cells: months.map(() => hucre(0)), total: 0 }] }];
  for (const sube of ["marina", "tuzla"]) {
    canliSifirla();
    const k = sahne(PnlGrid, {
      year: 2026,
      months,
      activeMonths: [ay],
      sections: sections as never,
      openDays: months.map(() => null),
      dims: months.map(() => 30),
      monthNotes: months.map(() => null),
      currentMonth: ay,
      strip: [],
      writeBranch: sube,
    });
    try {
      // Masaüstü: açık gün hücresi ve bölüm satırlarının (ciro) kaydı
      const [acikGun] = k.bul((e) => turAdi(e) === "EditableCell" && String(e.props.label).startsWith("Açık gün sayısı"));
      await (acikGun.props.onSave as (v: number | null) => Promise<void>)(20);
      const [satirlar] = k.bul((e) => turAdi(e) === "SectionRows");
      await (satirlar.props.onSave as (m: string, key: string, v: number | null) => Promise<void>)(ay, "revenue", 1_000);
      // Telefon: tek ay görünümünün hücre sayfası
      const [telefon] = k.bul((e) => turAdi(e) === "MonthView");
      const kaydet = telefon.props.onSave as (m: string, f: string, row: string, plan: object) => Promise<string | null>;
      assert.equal(await kaydet(ay, "revenue", "revenue", { action: "save", amount: 5 }), null);
      assert.equal(await kaydet(ay, "openDays", "openDays", { action: "clear" }), null);
      // Ay notu: ayın adına basınca pencere; kaydedince sayfanın şubesine
      (telefon.props.onMonthNote as (i: number) => void)(months.indexOf(ay));
      const [pencere] = k.bul((e) => turAdi(e) === "MonthNoteDialog");
      const p = sahne(pencere.type as never, pencere.props);
      try {
        const [form] = p.bul((e) => e.type === "form");
        (form.props.onSubmit as (e: { preventDefault(): void }) => void)({ preventDefault() {} });
        await p.bekle();
      } finally {
        p.kaldir();
      }
      assert.deepEqual(
        canli.kayit.filter((c) => c.tur.startsWith("setMonth")).map((c) => [c.tur, ...(c.arg as unknown[])]),
        [
          ["setMonthField", ay, "openDays", 20, sube],
          ["setMonthField", ay, "posRevenue", 1_000, sube],
          ["setMonthField", ay, "posRevenue", 5, sube],
          ["setMonthField", ay, "openDays", null, sube],
          ["setMonthNote", ay, null, sube],
        ],
        sube,
      );
    } finally {
      k.kaldir();
    }
  }
});


// ---------------------------------------------------------------- #26 Bugün'ün kasası, #27 Genel bakış'ın ödemeleri

// Bugün ve zilin okuduğu kasa (Tümü'de şube şube, şube seçiliyken onun, tek kasa açıkken o kasa) ve Genel bakış'ın
// ödemeleri (Ödemeler alanının kapsamı, cari uyarısı firmanın): tests/sube-rapor-db.test.ts

test("#26 Bugün: ModPOS föyü karşılaştırması kaldırıldı, geri gelmez", () => {
  assert.doesNotMatch(read("src/server/data/today.ts"), /loadModposSheets/);
});
