// Paraşüt'te iadeler (docs/PARASUT.md §2a): sitenin (laffogato.net e-Arşiv / e-Fatura) ya da kafenin faturaladığı
// satışın iadesi gider faturası olarak gelir, gider sayılmaz (müşteri kartı, sitenin LAF- ürünleri, gelen iade
// e-faturası); tedarikçi kartlı iade faturası eskisi gibi eksi gider; kafenin tedarikçiye iadesi (giden iade
// e-faturası) panele girmez, listelenir ve Faturalar'a eksi tutarla girilince listeden düşer.
// Çalıştırma: npx tsx --test tests/parasut-iade.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { returnSenderCard, supplierResolver } from "../src/app/panel/tedarikciler/logic";
import { belgeParasi } from "../src/lib/format";
import { eInvoiceToDraft, foreignCurrency, isSupplierReturn, shouldImportEInvoice } from "../src/server/parasut/einvoice";
import type { Resource } from "../src/server/parasut/jsonapi";
import { billToDraft, customerContactBill, eDocumentOf, invoicedFrom, isSalesReturn, refundKindUnknown, SALES_RETURN, salesReturnSender, shouldImport } from "../src/server/parasut/mapping";
import { dismissReturn, enteredReturns, fromSupplier, mergeReturns, parseReturnLog, preferBillSender, returnKeys, returnMatchesInvoice, returnTotals, salesReturnEntry, type EnteredInvoice } from "../src/server/parasut/returns";

/** Tek iade Faturalar'a eksi tutarla girilmiş mi (topluca eşlemenin tek girdili hâli) */
const supplierReturnEntered = <R extends Parameters<typeof enteredReturns>[0][number]>(r: R, invoices: EnteredInvoice[]) => enteredReturns([r], invoices).has(r);

/** Sitenin bir siparişinin iadesi: Paraşüt'te satış faturasından "İade oluştur" (gider listesine düşer) */
function siteRefund(over: { itemType?: string; accountType?: string; code?: string; eDoc?: Record<string, unknown>; currency?: string; rate?: string } = {}) {
  const bill: Resource = {
    id: "5001",
    type: "purchase_bills",
    attributes: {
      item_type: over.itemType ?? "refund",
      issue_date: "2026-11-15",
      invoice_no: null,
      currency: over.currency ?? "TRL",
      ...(over.rate !== undefined ? { exchange_rate: over.rate } : {}),
      gross_total: "1000.0",
      total_vat: "200.0",
      net_total: "1200.0",
      remaining: "0.0",
      payment_status: "paid",
    },
    relationships: {
      supplier: { data: { id: "c9", type: "contacts" } },
      details: { data: [{ id: "d9", type: "purchase_bill_details" }] },
      ...(over.eDoc ? { active_e_document: { data: { id: "e9", type: "e_invoices" } } } : {}),
    },
  };
  const included: Resource[] = [
    { id: "c9", type: "contacts", attributes: { name: "Ayşe Yılmaz", account_type: over.accountType ?? "customer", tax_number: "11111111111" } },
    { id: "d9", type: "purchase_bill_details", attributes: { quantity: "1", unit_price: "1000", vat_rate: "20", net_total: "1000" }, relationships: { product: { data: { id: "p55", type: "products" } } } },
    { id: "p55", type: "products", attributes: { name: "Mağaza ürünü (KDV %20)", code: over.code ?? "LAF-MAGAZA-20", unit: "Adet" } },
    ...(over.eDoc ? [{ id: "e9", type: "e_invoices", attributes: over.eDoc }] : []),
  ];
  return billToDraft(bill, included);
}

test("satış iadesi gider faturası olarak gelir ama gider sayılmaz: müşteri kartı, sitenin ürünü, gelen iade e-faturası", () => {
  const d = siteRefund();
  assert.equal(d.contactType, "customer");
  assert.equal(d.siteProducts, true);
  assert.equal(isSalesReturn(d), true);
  assert.deepEqual(shouldImport(d), { ok: false, reason: SALES_RETURN });
  // Tek işaret yeter: sitenin ürünü olmasa da müşteri kartlı iade
  assert.deepEqual(shouldImport(siteRefund({ code: "X-1" })), { ok: false, reason: SALES_RETURN });
  // Tedarikçi kartlı ama kalemleri sitenin ürünü (satış faturasından açılmış)
  assert.deepEqual(shouldImport(siteRefund({ accountType: "supplier" })), { ok: false, reason: SALES_RETURN });
  // Şirket müşterisinin gelen iade e-faturası içeri alınmış (kalem kodu yok, kart tedarikçi seçilmiş)
  const imported = siteRefund({ accountType: "supplier", code: "KOD", eDoc: { direction: "inbound", invoice_type_code: "IADE", from_vkn: "7810030532" } });
  assert.equal(imported.eDocumentKind, "IADE");
  assert.deepEqual(shouldImport(imported), { ok: false, reason: SALES_RETURN });
  // Giden e-belge (sitenin kendi faturası) türü sayılmaz
  assert.equal(siteRefund({ accountType: "supplier", code: "KOD", eDoc: { direction: "outbound", invoice_type_code: "IADE" } }).eDocumentKind, null);
});

test("sitenin ürün kodu yalnız sitenin biçimi (LAF-<grup>-<oran>): muhasebecinin LAF- kodlu alışı gider kalır", () => {
  for (const code of ["LAF-KAFE-10", "LAF-MAGAZA-20", "LAF-TESLIMAT-20", "LAF-HIZMET-20", "LAF-KARAOKE-20", "laf-kafe-0"]) {
    assert.equal(siteRefund({ accountType: "supplier", code }).siteProducts, true, code);
  }
  for (const code of ["LAF-SUT-1L", "LAF-KAFE", "LAF-KAFE-10-B", "LAF-SHOP-20", "XLAF-KAFE-10", "LAF-"]) {
    assert.equal(siteRefund({ accountType: "supplier", code }).siteProducts, false, code);
  }
  // Tedarikçinin süt faturası, kalemleri muhasebecinin "LAF-SUT-1L" ürünü: normal alış, gider olarak alınır
  const milk = siteRefund({ itemType: "purchase_bill", accountType: "supplier", code: "LAF-SUT-1L" });
  assert.equal(isSalesReturn(milk), false);
  assert.deepEqual(shouldImport(milk), { ok: true });
  assert.equal(customerContactBill(milk), false);
});

test("tedarikçi kartlı iade faturası eskisi gibi eksi gider; müşteri kartlı alış kontrol bekler", () => {
  const supplierRefund = siteRefund({ accountType: "supplier", code: "SUT1" });
  assert.equal(isSalesReturn(supplierRefund), false);
  assert.deepEqual(shouldImport(supplierRefund), { ok: true });
  assert.equal(supplierRefund.payable, -1200);
  assert.equal(supplierRefund.vat, -200);
  assert.equal(supplierRefund.amount - supplierRefund.discount, -1000);
  // Müşteri kartıyla girilmiş normal alış: sessizce atılmaz, kontrol bekler
  const purchase = siteRefund({ itemType: "purchase_bill", code: "SUT1" });
  assert.deepEqual(shouldImport(purchase), { ok: true });
  assert.equal(customerContactBill(purchase), true);
  assert.equal(customerContactBill(supplierRefund), false);
  // Kişi kartı okunamadı (eski önbellek): tür bilinmez, yalnız diğer işaretler bakılır
  assert.equal(customerContactBill({ ...purchase, contactType: null }), false);
});

const eBase = {
  id: "777",
  type: "e_invoices",
  attributes: {
    external_id: "ABC2026000000777",
    direction: "inbound",
    contact_name: "ÖRNEK GIDA A.Ş.",
    from_vkn: "7810030532",
    to_vkn: "1111111111",
    issue_date: "2026-11-10",
    net_total: "600",
    total_vat: "100",
    currency: "TRL",
    invoice_type_code: "IADE",
  },
};

test("gelen iade e-faturası satış iadesidir (tevkifatlı iade de); giden iade e-faturası tedarikçiye iadedir", () => {
  const inbound = eInvoiceToDraft(eBase);
  assert.equal(inbound.refund, true);
  assert.deepEqual(shouldImportEInvoice(inbound), { ok: false, reason: SALES_RETURN });
  // TEVKIFATIADE eskiden artı gider yazılıyordu
  const withholding = eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, invoice_type_code: "TEVKIFATIADE" } });
  assert.equal(withholding.refund, true);
  assert.equal(withholding.withholding, false);
  assert.equal(withholding.payable, -600);
  assert.deepEqual(shouldImportEInvoice(withholding), { ok: false, reason: SALES_RETURN });
  assert.equal(isSupplierReturn(inbound), false);
  // Kafenin tedarikçiye iadesi: giden, iade türünde; alıcının vergi nosu to_vkn
  const outbound = eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, direction: "outbound", contact_name: "SÜTAŞ A.Ş.", to_vkn: "7810030532" } });
  assert.equal(isSupplierReturn(outbound), true);
  assert.equal(outbound.receiverTaxNo, "7810030532");
  assert.deepEqual(shouldImportEInvoice(outbound), { ok: false, reason: "giden fatura" });
  // Sitenin giden satış faturası iade değildir
  assert.equal(isSupplierReturn(eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, direction: "outbound", invoice_type_code: "SATIS" } })), false);
  // Normal gelen e-fatura eskisi gibi
  assert.deepEqual(shouldImportEInvoice(eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, invoice_type_code: "SATIS" } })), { ok: true });
});

test("iade listesi: ilk görülme anı korunur, yalnız yeniler sayılır, eskiler ve bozuk kayıtlar düşer", () => {
  const stored = parseReturnLog({
    sales: [{ id: "5001", date: "2026-11-15", amount: 1200, invoiceNo: null, seenAt: "2026-11-16T05:00:00.000Z" }, { id: "x", date: "bozuk", amount: 1 }],
    supplier: "bozuk",
  });
  assert.equal(stored.sales.length, 1);
  assert.deepEqual(stored.supplier, []);
  const { log, fresh } = mergeReturns(
    stored,
    {
      sales: [
        { id: "5001", date: "2026-11-15", amount: 1200, invoiceNo: null },
        { id: "ei:777", date: "2026-11-10", amount: 600, invoiceNo: "ABC2026000000777" },
        { id: "eski", date: "2026-06-01", amount: 50, invoiceNo: null },
      ],
      supplier: [{ id: "ei:888", date: "2026-11-12", amount: 2200, invoiceNo: "LAF2026000000001", supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" }],
    },
    { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" },
  );
  assert.deepEqual(fresh, { sales: 2, supplier: 1 });
  assert.deepEqual(log.sales.map((e) => e.id), ["5001", "ei:777"], "en yeni önce; 120 günden eski düşer");
  assert.equal(log.sales[0].seenAt, "2026-11-16T05:00:00.000Z", "ilk görülme anı korunur");
  assert.equal(log.supplier[0].seenAt, "2026-11-17T05:00:00.000Z");
  // Satış iadesinde müşterinin adı yok (KVKK): yalnız tarih, tutar, belge no
  assert.equal("supplier" in log.sales[1], false);
});

test("tedarikçiye iade Faturalar'a eksi tutarla girilince listeden düşer (ad ya da vergi no, ±31 gün, ±1 ₺)", () => {
  const r = { date: "2026-11-12", amount: 2200, supplier: "SÜTAŞ SÜT ÜRÜNLERİ A.Ş.", taxNumber: "7810030532" };
  const inv = (over: Partial<{ date: string; supplier: string; payable: number; supplierTaxNumber: string | null }>) => ({ date: "2026-11-14", supplier: "Sütaş", payable: -2200, supplierTaxNumber: null, ...over });
  assert.equal(supplierReturnEntered(r, [inv({})]), true, "kısa adla");
  assert.equal(supplierReturnEntered(r, [inv({ supplier: "Başka", supplierTaxNumber: "7810030532" })]), true, "vergi noyla");
  assert.equal(supplierReturnEntered(r, [inv({ payable: 2200 })]), false, "artı tutar iade değil");
  assert.equal(supplierReturnEntered(r, [inv({ payable: -2150 })]), false, "tutar tutmuyor");
  assert.equal(supplierReturnEntered(r, [inv({ date: "2026-12-20" })]), false, "31 günden uzak");
  assert.equal(supplierReturnEntered(r, [inv({ supplier: "Kaldi" })]), false, "başka tedarikçi");
});

// EA-9.4: sitenin carisine (laffogato.net'in e-Fatura kestiği şirket) gelen İADE e-faturası gider değil satış iadesidir;
// tedarikçiden (Tedarikçiler'de kartı olan) gelen İADE bugünkü gibi gider sayılmaz ama elle incelensin diye ayrı listelenir
test("EA-9.4: İADE + satış carisi → satış iadesi (gider ve indirilecek KDV değil), gönderen satış carisi", () => {
  // İçeri alınmış: müşteri kartı (sitenin carisi), kalem kodu yok
  const imported = siteRefund({ code: "KOD", eDoc: { direction: "inbound", invoice_type_code: "IADE", from_vkn: "7810030532" } });
  assert.deepEqual(shouldImport(imported), { ok: false, reason: SALES_RETURN }, "panele gider olarak girmez: KDV'si indirilecek KDV'ye de girmez");
  assert.equal(salesReturnSender({ siteProducts: imported.siteProducts, contactType: imported.contactType, knownSupplier: false }), "customer");
  // Müşteri kartı, Tedarikçiler'de aynı vergi nolu kart olsa da satış carisidir (Paraşüt kartın türünü söylüyor)
  assert.equal(salesReturnSender({ contactType: "customer", knownSupplier: true }), "customer");
  // Kalemleri sitenin ürünü: kart türü ne olursa olsun satış carisi
  assert.equal(salesReturnSender({ siteProducts: true, contactType: "supplier", knownSupplier: true }), "customer");
  // İçeri alınmamış gelen iade e-faturası, gönderen panelde tanınmıyor: GİB kuralı, satış carisi
  const inbound = eInvoiceToDraft(eBase);
  assert.deepEqual(shouldImportEInvoice(inbound), { ok: false, reason: SALES_RETURN });
  assert.equal(salesReturnSender({ knownSupplier: false }), "customer");
  // Paraşüt'ün tedarikçi kartı tek başına tedarikçi yapmaz ("içeri al" şirket müşterisine tedarikçi kartı seçtirebilir)
  assert.equal(salesReturnSender({ contactType: "supplier", knownSupplier: false }), "customer");
  // Kaydında müşterinin adı ve vergi nosu yok (KVKK)
  const e = salesReturnEntry({ id: "ei:777", date: "2026-11-10", amount: 600, invoiceNo: "ABC2026000000777" }, "customer", { supplier: "ÖRNEK GIDA A.Ş.", taxNumber: "7810030532" });
  assert.deepEqual(e, { id: "ei:777", date: "2026-11-10", amount: 600, invoiceNo: "ABC2026000000777", sender: "customer" });
  assert.equal(fromSupplier(e), false);
});

test("EA-9.4: İADE + tedarikçi → bugünkü gibi gider sayılmaz; ayrı listelenir, eksi fatura girilince düşer", () => {
  // Tedarikçi kartlı, içeri alınmış İADE: kayıt bugünkü gibi (satış iadesi, gider değil)
  const imported = siteRefund({ accountType: "supplier", code: "SUT1", eDoc: { direction: "inbound", invoice_type_code: "IADE", from_vkn: "7810030532" } });
  assert.deepEqual(shouldImport(imported), { ok: false, reason: SALES_RETURN });
  assert.equal(salesReturnSender({ siteProducts: imported.siteProducts, contactType: imported.contactType, knownSupplier: true }), "supplier");
  // İçeri alınmamış: e-fatura yolu da bugünkü gibi
  assert.deepEqual(shouldImportEInvoice(eInvoiceToDraft(eBase)), { ok: false, reason: SALES_RETURN });
  assert.equal(salesReturnSender({ knownSupplier: true }), "supplier");
  const e = salesReturnEntry({ id: "ei:777", date: "2026-11-10", amount: 600, invoiceNo: "ABC2026000000777" }, "supplier", { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" });
  assert.deepEqual(e, { id: "ei:777", date: "2026-11-10", amount: 600, invoiceNo: "ABC2026000000777", sender: "supplier", supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" });
  assert.equal(fromSupplier(e), true);
  // Faturalar'a eksi tutarla girilince listeden düşer (tedarikçiye iadeyle aynı kural)
  assert.equal(supplierReturnEntered(e, [{ date: "2026-11-11", supplier: "Sütaş", payable: -600, supplierTaxNumber: null }]), true);
  assert.equal(supplierReturnEntered(e, [{ date: "2026-11-11", supplier: "Sütaş", payable: 600, supplierTaxNumber: null }]), false);
  // İADE türünde olmayan tedarikçi kartlı iade faturası eskisi gibi eksi gider
  assert.deepEqual(shouldImport(siteRefund({ accountType: "supplier", code: "SUT1" })), { ok: true });
});

test("EA-9.4: SATIS ve öbür türler bugünkü gibi gider", () => {
  for (const type of ["SATIS", "TEVKIFAT", "ISTISNA", "TEMELFATURA", "", null]) {
    const d = eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, invoice_type_code: type } });
    assert.equal(d.refund, false, String(type));
    assert.ok(d.payable > 0, String(type));
    assert.deepEqual(shouldImportEInvoice(d), { ok: true }, String(type));
  }
  // Gider faturasına bağlı gelen e-belge SATIS: tedarikçi kartlı alış gider olarak alınır
  const bill = siteRefund({ itemType: "purchase_bill", accountType: "supplier", code: "SUT1", eDoc: { direction: "inbound", invoice_type_code: "SATIS", from_vkn: "7810030532" } });
  assert.equal(bill.eDocumentKind, "SATIS");
  assert.deepEqual(shouldImport(bill), { ok: true });
});

test("EA-9.4: aynı iade iki yoldan görülürse gider faturası yolunun göndereni kalır; yalnız yeni tedarikçi iadeleri sayılır", () => {
  const base = { id: "5001", date: "2026-11-15", amount: 1200, invoiceNo: null };
  const fromBill = salesReturnEntry({ ...base, senderBy: "bill" }, "customer");
  const fromList = salesReturnEntry({ ...base, senderBy: "einvoice", eInvoiceId: "811" }, "supplier", { supplier: "ÖRNEK GIDA A.Ş.", taxNumber: "1234567891" });
  assert.deepEqual(preferBillSender(fromBill, fromList), { ...fromBill, eInvoiceId: "811" }, "e-fatura yolu gider faturası yolunu ezmez");
  assert.deepEqual(preferBillSender(fromList, fromBill), { ...fromBill, eInvoiceId: "811" }, "gider faturası yolu sonra gelse de kazanır");
  assert.deepEqual(preferBillSender(undefined, fromList), fromList);
  // Eski kayıt (gönderensiz) satış carisi sayılır
  assert.equal(fromSupplier({}), false);
  const stored = parseReturnLog({ sales: [{ id: "eski", date: "2026-11-01", amount: 100, invoiceNo: null, seenAt: "2026-11-02T05:00:00.000Z" }], supplier: [] });
  const { log, fresh, freshFromSupplier } = mergeReturns(
    stored,
    { sales: [salesReturnEntry({ ...base, id: "ei:1" }, "supplier", { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" }), salesReturnEntry({ ...base, id: "ei:2" }, "customer")], supplier: [] },
    { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" },
  );
  assert.deepEqual([fresh.sales, freshFromSupplier], [2, 1]);
  assert.deepEqual(log.sales.map((e) => [e.id, e.sender ?? null]), [["ei:1", "supplier"], ["ei:2", "customer"], ["eski", null]]);
  assert.equal("supplier" in log.sales[1], false, "satış carisinin adı saklanmaz");
});

// İnceleme: kartsız tedarikçi (Tedarikçiler'de kart elle açılır) panelde faturasıyla tanınır
test("EA-9.4: Tedarikçiler'de kartı olmayan ama panelde faturası olan firmanın İADE'si tedarikçiden sayılır", () => {
  const existing = [
    { externalId: "4001", supplier: "SÜTAŞ SÜT ÜRÜNLERİ A.Ş.", supplierTaxNumber: "7810030532", eInvoiceId: null },
    { externalId: null, supplier: "Ahmet Usta", supplierTaxNumber: null, eInvoiceId: null },
    // İadenin kendisi (daha önce gider olarak alınmış): sayılmaz
    { externalId: "5001", supplier: "ÖRNEK GIDA A.Ş.", supplierTaxNumber: "1234567891", eInvoiceId: "811" },
  ];
  // Vergi noyla (ad farklı yazılmış)
  assert.equal(invoicedFrom({ supplier: "Sütaş", taxNumber: "7810030532" }, existing), true);
  // Adla (vergi nosu yok)
  assert.equal(invoicedFrom({ supplier: "AHMET USTA", taxNumber: null }, existing), true);
  // İadenin kendi kaydı tedarikçi yapmaz (gider faturası ya da e-fatura kimliğiyle)
  assert.equal(invoicedFrom({ supplier: "ÖRNEK GIDA A.Ş.", taxNumber: "1234567891" }, existing, { billId: "5001" }), false);
  assert.equal(invoicedFrom({ supplier: "ÖRNEK GIDA A.Ş.", taxNumber: "1234567891" }, existing, { eInvoiceId: "811" }), false);
  // Panelde hiç bilinmeyen gönderen: satış carisi (GİB kuralı)
  assert.equal(invoicedFrom({ supplier: "YENİ ŞİRKET LTD.", taxNumber: "9990000001" }, existing), false);
  assert.equal(invoicedFrom({ supplier: "", taxNumber: null }, [{ externalId: "1", supplier: "", supplierTaxNumber: null }]), false, "boş ad eşleşmez");
  assert.equal(salesReturnSender({ knownSupplier: invoicedFrom({ supplier: "Sütaş", taxNumber: "7810030532" }, existing) }), "supplier");
  // Müşteri kartı yine önce gelir
  assert.equal(salesReturnSender({ contactType: "customer", knownSupplier: true }), "customer");
});

// İnceleme: gider faturası yolunun sınıflaması sonraki çalışmada (e-fatura yolu tek başına) kaybolmaz
test("EA-9.4: saklanan gider faturası göndereni sonraki çalışmada e-fatura yolunca ezilmez", () => {
  const base = { id: "5001", date: "2026-11-15", amount: 1200, invoiceNo: null };
  const opts1 = { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20" };
  const opts2 = { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" };
  const run1 = mergeReturns({ sales: [], supplier: [] }, { sales: [salesReturnEntry({ ...base, senderBy: "bill", eInvoiceId: "811" }, "customer")], supplier: [] }, opts1);
  const onlyList = salesReturnEntry({ ...base, senderBy: "einvoice", eInvoiceId: "811" }, "supplier", { supplier: "ÖRNEK GIDA A.Ş.", taxNumber: "1234567891" });
  const run2 = mergeReturns(run1.log, { sales: [onlyList], supplier: [] }, opts2);
  assert.equal(run2.log.sales.length, 1);
  assert.equal(run2.log.sales[0].sender, "customer");
  assert.equal(run2.log.sales[0].senderBy, "bill");
  assert.equal("supplier" in run2.log.sales[0], false, "satış carisinin adı yazılmaz");
  assert.deepEqual([run2.fresh.sales, run2.freshFromSupplier], [0, 0]);
  // Eski kayıt (senderBy yok): yeni görülen geçerli
  const legacy = parseReturnLog({ sales: [{ id: "5001", date: "2026-11-15", amount: 1200, invoiceNo: null, sender: "customer", seenAt: "2026-11-16T05:00:00.000Z" }], supplier: [] });
  assert.equal(mergeReturns(legacy, { sales: [onlyList], supplier: [] }, opts2).log.sales[0].sender, "supplier");
});

// İnceleme: içeri alınmadan "ei:<kimlik>" ile yazılan iade, içeri alınınca gider faturasının kimliğiyle ikinci kez sayılmaz
test("EA-9.4: içeri alınan iade e-faturası ei: girdisinin yerini alır, yeni sayılmaz", () => {
  const opts1 = { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20" };
  const opts2 = { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" };
  const who = { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" };
  const day1 = salesReturnEntry({ id: "ei:811", date: "2026-11-15", amount: 1200, invoiceNo: "ABC2026000000811", senderBy: "einvoice", eInvoiceId: "811" }, "supplier", who);
  const run1 = mergeReturns({ sales: [], supplier: [] }, { sales: [day1], supplier: [] }, opts1);
  assert.deepEqual([run1.fresh.sales, run1.freshFromSupplier], [1, 1]);
  // 2. gün: Paraşüt'te içeri alındı; iki yol da gider faturasının kimliğiyle yazar
  const bill = salesReturnEntry({ id: "5001", date: "2026-11-15", amount: 1200, invoiceNo: "ABC2026000000811", senderBy: "bill", eInvoiceId: "811" }, "supplier", who);
  const run2 = mergeReturns(run1.log, { sales: [bill], supplier: [] }, opts2);
  assert.deepEqual(run2.log.sales.map((e) => e.id), ["5001"], "aynı belge tek satır");
  assert.equal(run2.log.sales[0].seenAt, opts1.now, "ilk görülme anı korunur");
  assert.deepEqual([run2.fresh.sales, run2.freshFromSupplier], [0, 0], "özet yeniden yeni saymaz");
  // Aynı çalışmada iki girdi birden gelirse de tek satır, bir kez yeni
  const both = mergeReturns({ sales: [], supplier: [] }, { sales: [day1, bill], supplier: [] }, opts1);
  assert.deepEqual(both.log.sales.map((e) => e.id), ["5001"]);
  assert.deepEqual([both.fresh.sales, both.freshFromSupplier], [1, 1]);
  // Eski sürümün saklanan ei: girdisi (eInvoiceId'siz) de yeni girdiye katılır
  const legacy = parseReturnLog({ sales: [{ id: "ei:811", date: "2026-11-15", amount: 1200, invoiceNo: null, seenAt: "2026-11-10T05:00:00.000Z" }], supplier: [] });
  const run3 = mergeReturns(legacy, { sales: [bill], supplier: [] }, opts2);
  assert.deepEqual(run3.log.sales.map((e) => [e.id, e.seenAt]), [["5001", "2026-11-10T05:00:00.000Z"]]);
  assert.equal(run3.fresh.sales, 0);
});

// İnceleme (EA-9.4): ad eşleşmesi yanlış tedarikçi saymasın
test("EA-9.4: invoicedFrom: farklı geçerli vergi no, Paraşüt'ün geçici adı ve eksi kayıt tedarikçi yapmaz", () => {
  const SUTAS_VKN = "7810030532";
  const OTHER_VKN = "4000000004"; // geçerli, başka firma
  const existing = [{ externalId: "4001", supplier: "ÖRNEK GIDA A.Ş.", supplierTaxNumber: SUTAS_VKN, eInvoiceId: null, payable: 1100 }];
  // Aynı ad, iki yanda da geçerli ve farklı vergi no: aynı adlı başka firma
  assert.equal(invoicedFrom({ supplier: "Örnek Gıda", taxNumber: OTHER_VKN }, existing), false);
  // Aynı ad, bir yanda vergi no yok ya da geçersiz: ad yeter
  assert.equal(invoicedFrom({ supplier: "Örnek Gıda", taxNumber: null }, existing), true);
  assert.equal(invoicedFrom({ supplier: "Örnek Gıda", taxNumber: "1234567891" }, existing), true, "kontrol hanesi tutmayan no ayırmaz");
  assert.equal(invoicedFrom({ supplier: "Örnek Gıda", taxNumber: OTHER_VKN }, [{ ...existing[0], supplierTaxNumber: null }]), true);
  // Aynı vergi no, ad farklı: tedarikçi
  assert.equal(invoicedFrom({ supplier: "Başka Ad", taxNumber: SUTAS_VKN }, existing), true);
  // Paraşüt'ün geçici adı ("Paraşüt tedarikçisi") adından kimseyle eşleşmez
  const placeholder = [{ externalId: "4002", supplier: "Paraşüt tedarikçisi", supplierTaxNumber: null, eInvoiceId: null, payable: 500 }];
  assert.equal(invoicedFrom({ supplier: "Paraşüt tedarikçisi", taxNumber: null }, placeholder), false);
  assert.equal(invoicedFrom({ supplier: "Paraşüt tedarikçisi", taxNumber: null }, existing), false);
  assert.equal(invoicedFrom({ supplier: "Paraşüt tedarikçisi", taxNumber: SUTAS_VKN }, existing), true, "vergi nosuyla yine tanınır");
  // Eksi tutarlı kayıt (daha önce gider olarak alınmış bir iade) alış değil
  const refundOnly = [{ externalId: "4003", supplier: "Ayşe Ticaret", supplierTaxNumber: null, eInvoiceId: null, payable: -600 }];
  assert.equal(invoicedFrom({ supplier: "Ayşe Ticaret", taxNumber: null }, refundOnly), false);
  assert.equal(invoicedFrom({ supplier: "Ayşe Ticaret", taxNumber: null }, [...refundOnly, { ...refundOnly[0], externalId: "4004", payable: 900 }]), true);
});

// İnceleme (EA-9.4): Paraşüt'te silinip yeniden içeri alınan iade yeni gider faturası kimliğiyle gelir
test("EA-9.4: yeniden içeri alınan iade (yeni kimlik) tek satır: e-fatura kimliği ya da tam numara + tarih + tutar", () => {
  const opts1 = { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20" };
  const opts2 = { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" };
  const base = { date: "2026-11-15", amount: 1200, invoiceNo: "ABC2026000000811", senderBy: "bill" as const };
  // Aynı e-fatura, yeni gider faturası kimliği
  const run1 = mergeReturns({ sales: [], supplier: [] }, { sales: [salesReturnEntry({ ...base, id: "5001", eInvoiceId: "811" }, "customer")], supplier: [] }, opts1);
  const run2 = mergeReturns(run1.log, { sales: [salesReturnEntry({ ...base, id: "5002", eInvoiceId: "811" }, "customer")], supplier: [] }, opts2);
  assert.deepEqual(run2.log.sales.map((e) => [e.id, e.seenAt]), [["5002", opts1.now]]);
  assert.equal(run2.fresh.sales, 0);
  // E-fatura bağı okunamadı (eInvoiceId yok): tam numara, tarih ve tutar aynı
  const n1 = mergeReturns({ sales: [], supplier: [] }, { sales: [salesReturnEntry({ ...base, id: "6001" }, "customer")], supplier: [] }, opts1);
  const n2 = mergeReturns(n1.log, { sales: [salesReturnEntry({ ...base, id: "6002", invoiceNo: "abc-2026000000811" }, "customer")], supplier: [] }, opts2);
  assert.deepEqual(n2.log.sales.map((e) => e.id), ["6002"]);
  assert.equal(n2.fresh.sales, 0);
  // Tutar ya da tarih farklı: başka iade
  assert.equal(mergeReturns(n1.log, { sales: [salesReturnEntry({ ...base, id: "6003", amount: 1300 }, "customer")], supplier: [] }, opts2).log.sales.length, 2);
  assert.equal(mergeReturns(n1.log, { sales: [salesReturnEntry({ ...base, id: "6003", date: "2026-11-14" }, "customer")], supplier: [] }, opts2).log.sales.length, 2);
  // GİB portalının numarası mükellefler arasında çakışır: kimlik sayılmaz
  assert.deepEqual(returnKeys({ id: "7001", invoiceNo: "GIB2026000000001", date: "2026-11-15", amount: 100 }), []);
  const g1 = mergeReturns({ sales: [], supplier: [] }, { sales: [salesReturnEntry({ ...base, id: "7001", invoiceNo: "GIB2026000000001" }, "customer")], supplier: [] }, opts1);
  assert.equal(mergeReturns(g1.log, { sales: [salesReturnEntry({ ...base, id: "7002", invoiceNo: "GIB2026000000001" }, "customer")], supplier: [] }, opts2).log.sales.length, 2);
  // Aynı çalışmada iki kimlik birden (eski ve yeni gider faturası): tek satır, bir kez yeni
  const both = mergeReturns(
    { sales: [], supplier: [] },
    { sales: [salesReturnEntry({ ...base, id: "5001", eInvoiceId: "811" }, "supplier", { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" }), salesReturnEntry({ ...base, id: "5002", eInvoiceId: "811" }, "supplier", { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" })], supplier: [] },
    opts1,
  );
  assert.deepEqual(both.log.sales.map((e) => e.id), ["5002"]);
  assert.deepEqual([both.fresh.sales, both.freshFromSupplier], [1, 1]);
});

test("EA-9.4: reddedilen / arşivlenen iade e-faturası (drop) saklanan listeden de çıkar", () => {
  const who = { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" };
  const e = salesReturnEntry({ id: "ei:831", date: "2026-11-15", amount: 600, invoiceNo: null, senderBy: "einvoice", eInvoiceId: "831" }, "supplier", who);
  const run1 = mergeReturns({ sales: [], supplier: [] }, { sales: [e], supplier: [] }, { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20" });
  assert.equal(run1.log.sales.length, 1);
  const run2 = mergeReturns(run1.log, { sales: [], supplier: [] }, { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20", drop: ["ei:831"] });
  assert.deepEqual(run2.log.sales, []);
  // Aynı çalışmada görülse de yazılmaz
  const run3 = mergeReturns({ sales: [], supplier: [] }, { sales: [e], supplier: [] }, { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20", drop: ["ei:831"] });
  assert.deepEqual([run3.log.sales.length, run3.fresh.sales, run3.freshFromSupplier], [0, 0, 0]);
});

test("EA-9.4: Kapat yalnız tedarikçiden gelen iadede; geri alınır, eşitleme korur", () => {
  const opts = { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20" };
  const who = { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" };
  const sup = salesReturnEntry({ id: "ei:851", date: "2026-11-15", amount: 600, invoiceNo: null, senderBy: "einvoice", eInvoiceId: "851" }, "supplier", who);
  const cus = salesReturnEntry({ id: "ei:852", date: "2026-11-15", amount: 700, invoiceNo: null }, "customer");
  const { log } = mergeReturns({ sales: [], supplier: [] }, { sales: [sup, cus], supplier: [] }, opts);
  const by = { name: "Okan", at: "2026-11-16T09:00:00.000Z" };
  assert.equal(dismissReturn(log, "ei:852", by), null, "satış carisinin iadesi kapatılmaz");
  assert.equal(dismissReturn(log, "ei:yok", by), null);
  const d = dismissReturn(log, "ei:851", by)!;
  assert.deepEqual([d.entry.dismissedAt, d.entry.dismissedBy], [by.at, "Okan"]);
  assert.equal(log.sales.find((e) => e.id === "ei:851")!.dismissedAt, undefined, "saklanan liste değişmeden kopyalanır");
  // Sonraki eşitleme (aynı belge, e-fatura yolu ya da içeri alınınca gider faturası yolu) Kapat'ı korur
  const again = mergeReturns(d.log, { sales: [sup], supplier: [] }, { ...opts, now: "2026-11-17T05:00:00.000Z" });
  assert.equal(again.log.sales.find((e) => e.id === "ei:851")!.dismissedBy, "Okan");
  const imported = salesReturnEntry({ id: "5851", date: "2026-11-15", amount: 600, invoiceNo: null, senderBy: "bill", eInvoiceId: "851" }, "supplier", who);
  const after = mergeReturns(d.log, { sales: [imported], supplier: [] }, { ...opts, now: "2026-11-17T05:00:00.000Z" });
  assert.deepEqual(after.log.sales.map((e) => [e.id, e.dismissedAt ?? null]), [["5851", by.at], ["ei:852", null]]);
  // Geri al
  const undo = dismissReturn(d.log, "ei:851", null)!;
  assert.equal("dismissedAt" in undo.entry, false);
  assert.equal("dismissedBy" in undo.entry, false);
});

// PARASUT-IADE 4: döviz iadesi ham tutarıyla ₺ diye görünüyordu. Kendi para birimiyle saklanır ve gösterilir, Türk
// lirasına çevrilmez; gider faturası yolunda Paraşüt'ün kendi kuruyla Türk lirası karşılığı yanında durur
test("PARASUT-IADE 4: döviz iadesi kendi para biriminde; Türk lirası iadesinin kaydı eskisiyle aynı", () => {
  // Gelen döviz iade e-faturası: e-fatura listesi kur vermez, tutar kendi para biriminde kalır
  const usd = eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, currency: "usd" } });
  assert.equal(foreignCurrency(usd), "USD");
  assert.equal(foreignCurrency(eInvoiceToDraft(eBase)), null, "TRL");
  assert.equal(foreignCurrency(eInvoiceToDraft({ ...eBase, attributes: { ...eBase.attributes, currency: "TRY" } })), null);
  assert.deepEqual(shouldImportEInvoice(usd), { ok: false, reason: SALES_RETURN }, "iade yine satış iadesi (döviz denetiminden önce)");
  const e = salesReturnEntry({ id: "ei:777", date: "2026-11-10", amount: Math.abs(usd.payable), currency: "USD", invoiceNo: "ABC2026000000777" }, "customer");
  assert.deepEqual(e, { id: "ei:777", date: "2026-11-10", amount: 600, invoiceNo: "ABC2026000000777", sender: "customer", currency: "USD" });
  // Türk lirası iadesinin girdisi eskisiyle bayt bayt aynı (para birimi alanı yok)
  const tl = salesReturnEntry({ id: "ei:778", date: "2026-11-10", amount: 600, invoiceNo: null }, "customer");
  assert.equal(JSON.stringify(tl), '{"id":"ei:778","date":"2026-11-10","amount":600,"invoiceNo":null,"sender":"customer"}');
  // Türk lirası karşılığı yalnız döviz girdisinde
  assert.equal("amountTry" in salesReturnEntry({ id: "x", date: "2026-11-10", amount: 600, amountTry: 600, invoiceNo: null }, "customer"), false);

  // Gider faturası yolu: Paraşüt'ün kuruyla Türk lirası (payable) ve kendi para birimindeki tutar (foreign)
  const bill = siteRefund({ currency: "USD", rate: "34.5" });
  assert.deepEqual(bill.foreign, { currency: "USD", payable: -1200 });
  assert.equal(bill.payable, -41400, "kayıttaki tutar Paraşüt kuruyla Türk lirası (eskisi gibi)");
  // Kur okunamadı: Türk lirası karşılığı yok (kur 1 sayılmış tutar Türk lirası diye yazılmaz)
  const noRate = siteRefund({ currency: "EUR" });
  assert.deepEqual([noRate.foreign, noRate.missingRate], [{ currency: "EUR", payable: -1200 }, "EUR"]);
  assert.equal(siteRefund().foreign, null, "Türk lirası faturası");

  // Aynı döviz iadesi iki yoldan: e-fatura yolu gider faturası yolunun Türk lirası karşılığını silmez
  const fromBill = salesReturnEntry({ id: "5001", date: "2026-11-15", amount: 1200, currency: "USD", amountTry: 41400, invoiceNo: null, senderBy: "bill", eInvoiceId: "811" }, "customer");
  const fromList = salesReturnEntry({ id: "5001", date: "2026-11-15", amount: 1200, currency: "USD", invoiceNo: null, senderBy: "einvoice", eInvoiceId: "811" }, "customer");
  assert.equal(preferBillSender(fromBill, fromList).amountTry, 41400);
  assert.equal(preferBillSender(fromList, fromBill).amountTry, 41400);
  const run = mergeReturns({ sales: [{ ...fromBill, seenAt: "2026-11-16T05:00:00.000Z" }], supplier: [] }, { sales: [fromList], supplier: [] }, { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" });
  assert.deepEqual([run.log.sales[0].currency, run.log.sales[0].amount, run.log.sales[0].amountTry], ["USD", 1200, 41400]);
  // Tutar ya da para birimi değiştiyse eski karşılık taşınmaz
  assert.equal(preferBillSender(fromBill, { ...fromList, amount: 1300 }).amountTry, undefined);
  assert.equal(preferBillSender(fromBill, { ...fromList, currency: "EUR" }).amountTry, undefined);

  // Saklanan liste para birimini okur; eski kayıt (para birimi yok) Türk lirası
  const log = parseReturnLog({ sales: [{ id: "a", date: "2026-11-10", amount: 600, currency: "USD", invoiceNo: null, seenAt: "x" }, { id: "b", date: "2026-11-11", amount: 1200, invoiceNo: null, seenAt: "x" }], supplier: [] });
  assert.equal(log.sales[0].currency, "USD");

  // Toplam: Türk lirası ayrı, her döviz ayrı; çevrilmez
  assert.deepEqual(returnTotals(log.sales), { total: 1200, foreign: [{ currency: "USD", total: 600 }] });
  assert.deepEqual(returnTotals([{ amount: 1200 }, { amount: 300.5 }]), { total: 1500.5, foreign: [] });
  assert.deepEqual(returnTotals([{ amount: 10, currency: "USD" }, { amount: 5, currency: "EUR" }, { amount: 2.25, currency: "USD" }]), {
    total: 0,
    foreign: [
      { currency: "EUR", total: 5 },
      { currency: "USD", total: 12.25 },
    ],
  });
  // Faturalar'daki eksi faturayla (Türk lirası) yalnız Paraşüt kuruyla Türk lirası karşılığı varsa eşleşir
  const neg = [{ date: "2026-11-16", supplier: "Sütaş", payable: -41400, supplierTaxNumber: null }];
  const who = { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" };
  assert.equal(supplierReturnEntered({ ...fromBill, ...who }, neg), true, "Paraşüt kuruyla karşılık");
  assert.equal(supplierReturnEntered({ ...fromList, ...who }, neg), false, "karşılık yok: tutarla eşleşmez");
  assert.equal(supplierReturnEntered({ ...fromList, ...who }, [{ ...neg[0], payable: -1200 }]), false, "döviz tutarı Türk lirası sayılmaz");
  // Gösterim: belgenin koduyla, sayı panelin diliyle
  assert.equal(belgeParasi(1250.5, "USD"), "1.250,50\u00a0USD");
  assert.equal(belgeParasi(600, "eur"), "600\u00a0EUR");
  assert.equal(belgeParasi(600, ""), "—");
  assert.equal(belgeParasi(null, "USD"), "–");
});

// PARASUT-IADE 2: Tedarikçiler kartı adla eşleşince kartın vergi nosu gönderenin geçerli ve farklı vergi nosuyla çelişse
// de tedarikçi sayılıyordu (kural yalnız invoicedFrom'daydı). Kural yalnız iade yolunda değişir
test("PARASUT-IADE 2: adla bulunan kartın vergi nosu gönderenin geçerli ve farklı vergi nosuyla çelişirse kart sayılmaz", () => {
  const SUTAS_VKN = "7810030532";
  const OTHER_VKN = "4000000004"; // geçerli, başka firma
  const cards = [{ id: 1, name: "Örnek Gıda", aliases: ["ÖRNEK GIDA A.Ş."], taxNumber: SUTAS_VKN }];
  const { resolve } = supplierResolver(cards, []);
  // Cari ve Faturalar'ın kuralı (ad önce) değişmez: kart adla bulunur
  assert.equal(resolve("ÖRNEK GIDA A.Ş.", OTHER_VKN).card?.id, 1);
  // İade yolunda: aynı ad, iki yanda da geçerli ve farklı vergi no → aynı adlı başka firma
  assert.equal(returnSenderCard(resolve, "ÖRNEK GIDA A.Ş.", OTHER_VKN), null);
  assert.equal(returnSenderCard(resolve, "Örnek Gıda", OTHER_VKN), null, "kartın adıyla da");
  // Aynı vergi no, gönderenin vergi nosu yok ya da geçersiz, kartın vergi nosu yok: ad yeter (invoicedFrom gibi)
  assert.equal(returnSenderCard(resolve, "ÖRNEK GIDA A.Ş.", SUTAS_VKN)?.id, 1);
  assert.equal(returnSenderCard(resolve, "ÖRNEK GIDA A.Ş.", null)?.id, 1);
  assert.equal(returnSenderCard(resolve, "ÖRNEK GIDA A.Ş.", "1234567891")?.id, 1, "kontrol hanesi tutmayan no ayırmaz");
  const noTax = supplierResolver([{ ...cards[0], taxNumber: null }], []).resolve;
  assert.equal(returnSenderCard(noTax, "ÖRNEK GIDA A.Ş.", OTHER_VKN)?.id, 1);
  // Vergi noyla bulunan kart (ad farklı) çelişmez
  assert.equal(returnSenderCard(resolve, "Başka Ad Ltd.", SUTAS_VKN)?.id, 1);
  assert.equal(returnSenderCard(resolve, "Başka Ad Ltd.", OTHER_VKN), null, "kartsız");
  // Gönderenin vergi nosu kartın bir alış faturasında o adla geçmiş: aynı tedarikçinin ikinci numarası, çelişki yok
  const refs = [{ supplier: "ÖRNEK GIDA A.Ş.", supplierTaxNumber: OTHER_VKN }];
  const withRef = supplierResolver(cards, refs).resolve;
  assert.equal(returnSenderCard(withRef, "ÖRNEK GIDA A.Ş.", OTHER_VKN)?.id, 1);
  // Numara yalnız eksi tutarlı bir faturada (iadenin kendisi ya da başka bir iade) geçiyorsa karta bağlamaz
  assert.equal(returnSenderCard(withRef, "ÖRNEK GIDA A.Ş.", OTHER_VKN, resolve), null);
  // Çelişkide gönderenin vergi nosu başka bir kartta yazılıysa gönderen o karttır (adı başka kartla eşleşse de)
  const two = supplierResolver([...cards, { id: 2, name: "Başka Firma", aliases: [], taxNumber: OTHER_VKN }], []).resolve;
  assert.equal(returnSenderCard(two, "ÖRNEK GIDA A.Ş.", OTHER_VKN)?.id, 2);
  assert.equal(returnSenderCard(two, "ÖRNEK GIDA A.Ş.", SUTAS_VKN)?.id, 1);
  // Satış carisi (kart yok ve panelde faturası yok) → GİB kuralı
  assert.equal(salesReturnSender({ knownSupplier: returnSenderCard(resolve, "ÖRNEK GIDA A.Ş.", OTHER_VKN) !== null }), "customer");
});

// PARASUT-IADE 3: tek eksi fatura kurala uyan bütün iadeleri kapatıyordu (aynı tedarikçi, ±31 gün, ±1 ₺)
test("PARASUT-IADE 3: her eksi fatura tek iadeyi kapatır; liste topluca, en yakın tutar ve tarihle eşlenir", () => {
  const who = { supplier: "SÜTAŞ SÜT ÜRÜNLERİ A.Ş.", taxNumber: "7810030532" };
  const a = { id: "ei:1", date: "2026-11-10", amount: 2200, invoiceNo: null, ...who };
  const b = { id: "ei:2", date: "2026-11-20", amount: 2200, invoiceNo: null, ...who };
  const inv = (date: string, payable = -2200): EnteredInvoice => ({ date, supplier: "Sütaş", payable, supplierTaxNumber: null });
  // Tek eksi fatura iki iadeye de uyuyor: yalnız biri (tarihi en yakın) kapanır
  assert.deepEqual([...enteredReturns([a, b], [inv("2026-11-18")])].map((e) => e.id), ["ei:2"]);
  assert.equal(returnMatchesInvoice(a, inv("2026-11-18")), true, "kural tek başına ikisine de uyar");
  // İki eksi fatura: ikisi de kapanır, her biri kendine en yakını alır
  assert.deepEqual([...enteredReturns([a, b], [inv("2026-11-18"), inv("2026-11-11")])].map((e) => e.id).sort(), ["ei:1", "ei:2"]);
  // Tutarı en yakın olan önce: 2.199,50 ₺ 2.200'e, 2.100 ₺'lik iade 2.100,40'a
  const c = { ...a, id: "ei:3", amount: 2100 };
  const close = enteredReturns([a, c], [inv("2026-11-10", -2100.4), inv("2026-11-10", -2199.5)]);
  assert.deepEqual([...close].map((e) => e.id).sort(), ["ei:1", "ei:3"]);
  // En çok iade kapanacak biçimde: ilk fatura ikisine, ikinci yalnız birine uyuyorsa ikisi de kapanır
  const near = { ...a, id: "ei:4", date: "2026-11-15" };
  const far = { ...a, id: "ei:5", date: "2026-12-10" };
  const both = enteredReturns([near, far], [inv("2026-11-20"), inv("2026-10-20")]);
  assert.deepEqual([...both].map((e) => e.id).sort(), ["ei:4", "ei:5"], "ei:5 yalnız 20 Kasım'a uyar, ei:4 20 Ekim'e kayar");
  // Tedarikçiye iade ve tedarikçiden gelen iade aynı faturayı iki kez kullanmaz; kimlikleri çakışsa da karışmaz
  const out = { ...a, id: "ei:9" };
  const inc = { ...a, id: "ei:9", sender: "supplier" as const };
  const once = enteredReturns([out, inc], [inv("2026-11-10")]);
  assert.equal(once.size, 1);
  assert.equal(once.has(out) !== once.has(inc), true);
  // Eksi fatura yok, artı tutar ya da başka tedarikçi: kapanmaz
  assert.equal(enteredReturns([a, b], []).size, 0);
  assert.equal(enteredReturns([a], [inv("2026-11-10", 2200), { ...inv("2026-11-10"), supplier: "Kaldi" }]).size, 0);
});

// PARASUT-IADE 5: iadenin etiketi sonraki eşitlemede değişebiliyordu (müşteri → tedarikçi), özette duyurulmuyordu
test("PARASUT-IADE 5: bilinen iadenin göndereni değişince ayrı sayılır (yeni sayılmaz); Kapat denmiş olan sayılmaz", () => {
  const opts1 = { now: "2026-11-16T05:00:00.000Z", cutoff: "2026-07-20" };
  const opts2 = { now: "2026-11-17T05:00:00.000Z", cutoff: "2026-07-20" };
  const who = { supplier: "SÜTAŞ A.Ş.", taxNumber: "7810030532" };
  const base = { id: "ei:811", date: "2026-11-15", amount: 1200, invoiceNo: null, senderBy: "einvoice" as const, eInvoiceId: "811" };
  const asCustomer = salesReturnEntry(base, "customer");
  const asSupplier = salesReturnEntry(base, "supplier", who);
  const run1 = mergeReturns({ sales: [], supplier: [] }, { sales: [asCustomer], supplier: [] }, opts1);
  assert.deepEqual(run1.relabeled, { toSupplier: 0, toCustomer: 0 }, "ilk görülen yeni sayılır, değişmiş değil");
  // Ertesi gün gönderenin kartı Tedarikçiler'de açıldı: aynı belge tedarikçiden
  const run2 = mergeReturns(run1.log, { sales: [asSupplier], supplier: [] }, opts2);
  assert.deepEqual([run2.fresh.sales, run2.freshFromSupplier], [0, 0], "yeni değil");
  assert.deepEqual(run2.relabeled, { toSupplier: 1, toCustomer: 0 });
  // Aynı gönderenle yeniden görülünce sayılmaz
  assert.deepEqual(mergeReturns(run2.log, { sales: [asSupplier], supplier: [] }, opts2).relabeled, { toSupplier: 0, toCustomer: 0 });
  // Tersi: tedarikçiden → satış carisi (uyarıdan çıktı)
  assert.deepEqual(mergeReturns(run2.log, { sales: [asCustomer], supplier: [] }, opts2).relabeled, { toSupplier: 0, toCustomer: 1 });
  // İçeri alınınca yeni kimlik (gider faturası yolu): saklanan "ei:" girdisinin göndereni ona taşınır
  const imported = salesReturnEntry({ ...base, id: "5001", senderBy: "bill" }, "supplier", who);
  const run3 = mergeReturns(run1.log, { sales: [imported], supplier: [] }, opts2);
  assert.deepEqual(run3.log.sales.map((e) => [e.id, e.sender]), [["5001", "supplier"]]);
  assert.deepEqual([run3.fresh.sales, run3.relabeled.toSupplier], [0, 1]);
  // Aynı çalışmada iki yol birden (e-fatura yolu müşteri, gider faturası yolu tedarikçi): bir kez sayılır
  const run4 = mergeReturns(run1.log, { sales: [asCustomer, imported], supplier: [] }, opts2);
  assert.deepEqual([run4.log.sales.length, run4.relabeled.toSupplier, run4.relabeled.toCustomer], [1, 1, 0]);
  // Eski kayıt (gönderen yok: satış carisi sayılır) tedarikçiden gelirse değişmiş sayılır
  const legacy = parseReturnLog({ sales: [{ id: "ei:811", date: "2026-11-15", amount: 1200, invoiceNo: null, seenAt: "2026-11-10T05:00:00.000Z" }], supplier: [] });
  assert.equal(mergeReturns(legacy, { sales: [asSupplier], supplier: [] }, opts2).relabeled.toSupplier, 1);
  // Kapat denmiş tedarikçi iadesi uyarıda görünmez: göndereni değişse de duyurulmaz
  const dismissed = dismissReturn(run2.log, "ei:811", { name: "Okan", at: "2026-11-17T09:00:00.000Z" })!.log;
  const back = mergeReturns(dismissed, { sales: [asCustomer], supplier: [] }, opts2);
  assert.deepEqual(back.relabeled, { toSupplier: 0, toCustomer: 0 });
  assert.equal(mergeReturns(back.log, { sales: [asSupplier], supplier: [] }, opts2).relabeled.toSupplier, 0);
  // Tedarikçiye iade listesinde gönderen yok: sayılmaz
  const out = { id: "ei:900", date: "2026-11-15", amount: 50, invoiceNo: null, ...who };
  const s1 = mergeReturns({ sales: [], supplier: [] }, { sales: [], supplier: [out] }, opts1);
  assert.deepEqual(mergeReturns(s1.log, { sales: [], supplier: [out] }, opts2).relabeled, { toSupplier: 0, toCustomer: 0 });
});

// PARASUT-IADE 1: ilk include reddedilince (active_e_document yok) tedarikçi kartlı içeri alınmış İADE eksi gider yazılıyordu
test("PARASUT-IADE 1: e-belge bağı okunmadıysa iade faturasının türü tamamlanmadan yazılmaz; tek okuma türü verir", () => {
  // Liste e-belge bağını içermedi: tedarikçi kartlı iade faturası tür bilinmeden eksi gider sayılırdı
  const listed = siteRefund({ accountType: "supplier", code: "SUT1" });
  assert.equal(listed.eDocumentKind, null);
  assert.equal(refundKindUnknown(listed, false), true);
  assert.equal(refundKindUnknown(listed, true), false, "liste bağı içerdiyse tür biliniyor (eskisi gibi)");
  // Satış iadesi olduğu öbür işaretlerden belli ya da fatura iade değil: tür gerekmez
  assert.equal(refundKindUnknown(siteRefund(), false), false, "müşteri kartı ve sitenin ürünü");
  assert.equal(refundKindUnknown(siteRefund({ accountType: "supplier", code: "LAF-KAFE-10" }), false), false, "sitenin ürünü");
  assert.equal(refundKindUnknown(siteRefund({ itemType: "purchase_bill", accountType: "supplier", code: "SUT1" }), false), false, "alış faturası");

  // Tek okuma (include=active_e_document): bağlı gelen iade e-faturası → satış iadesi, gider değil
  const withDoc = (eDoc: Record<string, unknown> | null, include = true) => {
    const bill: Resource = {
      id: "5001",
      type: "purchase_bills",
      attributes: { item_type: "refund", issue_date: "2026-11-15", currency: "TRL", net_total: "1200.0", total_vat: "200.0" },
      relationships: include ? { active_e_document: { data: eDoc ? { id: "e9", type: "e_invoices" } : null } } : {},
    };
    return eDocumentOf(bill, eDoc ? [{ id: "e9", type: "e_invoices", attributes: eDoc }] : []);
  };
  const doc = withDoc({ direction: "inbound", invoice_type_code: "IADE", from_vkn: "7810030532" })!;
  assert.deepEqual(doc, { eDocument: { type: "e_invoices", id: "e9" }, eDocumentKind: "IADE", eDocumentTaxNo: "7810030532" });
  const completed = { ...listed, ...doc };
  assert.equal(refundKindUnknown(completed, false), false);
  assert.deepEqual(shouldImport(completed), { ok: false, reason: SALES_RETURN });
  // E-belgesiz iade faturası (bağ boş): tedarikçinin iade faturası, eskisi gibi eksi gider
  const none = withDoc(null)!;
  assert.deepEqual(none, { eDocument: null, eDocumentKind: null, eDocumentTaxNo: null });
  assert.deepEqual(shouldImport({ ...listed, ...none }), { ok: true });
  // Bağ hiç gelmedi ya da bağlı e-fatura included'da yok: tür bilinmiyor
  assert.equal(withDoc(null, false), null);
  assert.equal(eDocumentOf({ id: "5001", type: "purchase_bills", attributes: {}, relationships: { active_e_document: { data: { id: "e9", type: "e_invoices" } } } }, []), null);
  // Giden e-belge (e-arşiv) türü sayılmaz: bağ var, tür yok
  assert.deepEqual(eDocumentOf({ id: "5001", type: "purchase_bills", attributes: {}, relationships: { active_e_document: { data: { id: "a1", type: "e_archives" } } } }, [])?.eDocumentKind, null);
});
