// Faturalar: "Belgesi yok" süzgeci (?durum=belgesiz; src/app/panel/faturalar/rules.ts). Belgesi yok = Paraşüt'e bağlı
// değil ve panelden dosya yüklenmemiş (document-rules.ts canHaveDocument'in tersi). Öteki dört durumun sonucu ve
// sayaçları belge sayısından bağımsız kalır.
// Çalıştırma: npx tsx --test tests/faturalar-belgesiz.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { canHaveDocument } from "../src/app/panel/faturalar/document-rules";
import { isUndocumented, matchesStatus, parseStatus, statusCounts, type InvoiceStatus } from "../src/app/panel/faturalar/rules";

type Row = {
  id: number;
  date: string;
  unpaid: boolean;
  needsReview?: boolean;
  branchId?: string | null;
  companyWide?: boolean;
  externalId?: string | null;
  eInvoiceId?: string | null;
};

const rows: Row[] = [
  // Paraşüt'e bağlı gider faturası: belge Paraşüt'ten gelir
  { id: 1, date: "2026-11-03", unpaid: true, needsReview: true, externalId: "123", branchId: "tuzla" },
  // E-faturadan gelen (Paraşüt'te içeri alınmamış): e-fatura PDF'i Paraşüt'ten gelir
  { id: 2, date: "2026-11-10", unpaid: false, eInvoiceId: "e-9", companyWide: true },
  // Elle girilmiş, fotoğrafı yüklenmiş
  { id: 3, date: "2026-11-15", unpaid: true, branchId: "marina" },
  // Elle girilmiş, dosyası yok: muhasebeciye gidecek eksik
  { id: 4, date: "2026-11-20", unpaid: false, needsReview: true },
  // Elle girilmiş, dosyası yok, başka ay
  { id: 5, date: "2026-12-01", unpaid: true, branchId: "tuzla" },
];
const docs: Record<number, number> = { 1: 1, 3: 2 };
const docCountOf = (r: Row) => docs[r.id] ?? 0;
const ids = (list: Row[], s: InvoiceStatus) => list.filter((r) => matchesStatus(r, s, docCountOf(r))).map((r) => r.id);

test("parseStatus: 'belgesiz' tanınır; bozuk ya da eskimiş değer yine tümüne düşer", () => {
  assert.equal(parseStatus("belgesiz"), "belgesiz");
  assert.equal(parseStatus("BELGESIZ"), "tumu");
  assert.equal(parseStatus("belgesi-yok"), "tumu");
  assert.equal(parseStatus("belgesiz "), "tumu");
  // Bugün, bildirimler, Yardım ve Paraşüt ekranının bağlantıları aynı kalır
  assert.equal(parseStatus("odenmedi"), "odenmedi");
  assert.equal(parseStatus("kontrol"), "kontrol");
  assert.equal(parseStatus("subesiz"), "subesiz");
  assert.equal(parseStatus("odendi"), "odendi");
  assert.equal(parseStatus(null), "tumu");
});

test("isUndocumented: Paraşüt'e bağlı, e-faturadan gelen ve dosyalı fatura belgeli; dosyasız elle girilen belgesiz", () => {
  assert.equal(isUndocumented({ externalId: "123" }, 0), false, "Paraşüt'e bağlı (dosya yüklenmemiş olsa da)");
  assert.equal(isUndocumented({ eInvoiceId: "e-9", externalId: null }, 0), false, "e-faturadan gelen");
  assert.equal(isUndocumented({ externalId: null, eInvoiceId: null }, 1), false, "dosyalı");
  assert.equal(isUndocumented({ externalId: null, eInvoiceId: null }, 0), true, "dosyasız");
  assert.equal(isUndocumented({}, 0), true, "alanları hiç olmayan elle girilmiş kayıt");
});

test("isUndocumented satırdaki 'Belgeyi aç' kuralının tam tersi", () => {
  for (const externalId of [null, "123"]) {
    for (const eInvoiceId of [null, "e-9"]) {
      for (const n of [0, 1, 3]) {
        assert.equal(isUndocumented({ externalId, eInvoiceId }, n), !canHaveDocument({ externalId, eInvoiceId }, n), `${externalId}/${eInvoiceId}/${n}`);
      }
    }
  }
});

test("matchesStatus('belgesiz'): yalnız Paraşüt'e bağlı olmayan ve dosyası yüklenmemiş faturalar", () => {
  assert.deepEqual(ids(rows, "belgesiz"), [4, 5]);
  // Belge sayısı verilmezse dosyası yok sayılır
  assert.equal(matchesStatus(rows[2], "belgesiz"), true);
  assert.equal(matchesStatus(rows[2], "belgesiz", 2), false);
});

test("Belge yüklenince satır süzgeçten düşer, sayaç bir azalır", () => {
  const before = statusCounts(rows, docCountOf);
  assert.equal(before.undocumented, 2);
  docs[4] = 1;
  try {
    assert.deepEqual(ids(rows, "belgesiz"), [5]);
    assert.equal(statusCounts(rows, docCountOf).undocumented, 1);
  } finally {
    delete docs[4];
  }
});

test("Öteki dört durumun sonucu belge sayısından bağımsız ve eskisiyle aynı", () => {
  for (const s of ["tumu", "kontrol", "subesiz", "odenmedi", "odendi"] as const) {
    const old = rows.filter((r) => matchesStatus(r, s)).map((r) => r.id);
    assert.deepEqual(ids(rows, s), old, s);
    // Belge sayısı ne olursa olsun
    assert.deepEqual(rows.filter((r) => matchesStatus(r, s, 7)).map((r) => r.id), old, `${s} (7 dosya)`);
  }
  assert.deepEqual(ids(rows, "kontrol"), [1, 4]);
  assert.deepEqual(ids(rows, "subesiz"), [4]);
  assert.deepEqual(ids(rows, "odenmedi"), [1, 3, 5]);
  assert.deepEqual(ids(rows, "odendi"), [2, 4]);
  assert.deepEqual(ids(rows, "tumu"), [1, 2, 3, 4, 5]);
});

test("statusCounts: belge sayısı verilmezse sonuç eskisiyle aynı (yeni alan yok)", () => {
  const plain = statusCounts(rows);
  assert.deepEqual(plain, { all: 5, review: 2, unpaid: 3, paid: 2, unassigned: 1 });
  assert.equal("undocumented" in plain, false);
  assert.deepEqual(statusCounts([]), { all: 0, review: 0, unpaid: 0, paid: 0, unassigned: 0 });
});

test("statusCounts: belge sayısıyla 'Belgesi yok' sayacı; öteki sayaçlar aynı", () => {
  const withDocs = statusCounts(rows, docCountOf);
  assert.deepEqual(withDocs, { all: 5, review: 2, unpaid: 3, paid: 2, unassigned: 1, undocumented: 2 });
  const { undocumented, ...rest } = withDocs;
  assert.equal(undocumented, 2);
  assert.deepEqual(rest, statusCounts(rows));
  assert.deepEqual(statusCounts([], docCountOf), { all: 0, review: 0, unpaid: 0, paid: 0, unassigned: 0, undocumented: 0 });
});

test("Sayaç öbür süzgeçlere uyar: liste önce ayla, aramayla süzülür", () => {
  // Ay süzgeci (Kasım): yalnız 4 kalır
  const november = rows.filter((r) => r.date.startsWith("2026-11"));
  assert.equal(statusCounts(november, docCountOf).undocumented, 1);
  assert.deepEqual(ids(november, "belgesiz"), [4]);
  // Ödenmemiş ve belgesiz aynı listede ayrı sayılır (durum tek seçimdir)
  const unpaidOnly = rows.filter((r) => r.unpaid);
  assert.equal(statusCounts(unpaidOnly, docCountOf).undocumented, 1);
  // Hiçbiri belgesiz değilse sayaç 0
  assert.equal(statusCounts(rows.slice(0, 3), docCountOf).undocumented, 0);
});

test("Faturalar ekranı sayaca ve süzgece belge sayısını verir; Belge ekle yalnız bu süzgeçte (kaynak)", () => {
  const src = readFileSync(join(process.cwd(), "src/app/panel/faturalar/invoices-client.tsx"), "utf8");
  // Sayaç durum dışındaki süzgeçlerden geçmiş listeden, belge sayısıyla
  assert.match(src, /statusCounts\(filtered, docCountOf\)/);
  assert.match(src, /filtered\.filter\(\(i\) => matchesStatus\(i, status, docCountOf\(i\)\)\)/);
  // Masaüstü çipi ve telefonun süzgeç sayfası aynı sayıyı gösterir
  assert.match(src, /value: "belgesiz" as const, label: STATUS_LABEL\.belgesiz, count: filteredUndocumented/);
  assert.match(src, /<FilterChip active=\{status === "belgesiz"\}[^\n]*count=\{filteredUndocumented\}>/);
  assert.match(src, /belgesiz: "Belgesi yok"/);
  // Belgesiz satırda düğme yalnız "Belgesi yok" süzgecinde; öteki görünümler eskisi gibi
  assert.match(src, /if \(!has && status !== "belgesiz"\) return null;/);
});
