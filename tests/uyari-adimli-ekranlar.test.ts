// Birkaç eylemden oluşan işler gerçek ekranlarıyla (docs/UYARILAR.md): borcu ve ödemesini geri al, şubesi seçilmemiş faturalar, reçete önerisi,
// tedarikçinin "hep hammadde değil" kuralı, stok sayımı ve ek kalemleri. Bir adım düşünce bildirim önce yapılanı söyler, iş orada durur, ekran sonucu
// yapılmış gibi göstermez. Sunucu eylemleri taklit; sonuçlarını `sunucu.cevap` verir.
// Çalıştırma: npx tsx --test tests/uyari-adimli-ekranlar.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, beforeEach, test } from "node:test";

import type { ReactElement } from "react";
import { toast } from "sonner";

import { sahne, sahteOrtam, turAdi, yazi, type Sahne, type SahteOrtam } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};

type Sonuc = { ok: true; data: unknown } | { ok: false; error: string };
/** Çağrılan eylemler sırasıyla ve yanıtları; yanıtı olmayan eylem beklenmiyor demektir */
const sunucu = { cagrilar: [] as [string, Record<string, unknown>][], cevap: {} as Record<string, (girdi: Record<string, unknown>, kacinci: number) => Sonuc | Promise<Sonuc>> };
const eylemler = (...adlar: string[]) =>
  Object.fromEntries(
    adlar.map((ad) => [
      ad,
      async (girdi: Record<string, unknown>) => {
        const kacinci = sunucu.cagrilar.filter(([a]) => a === ad).length;
        sunucu.cagrilar.push([ad, girdi]);
        const cevap = sunucu.cevap[ad];
        assert.ok(cevap, `beklenmeyen eylem: ${ad}`);
        return cevap(girdi, kacinci);
      },
    ]),
  );
const tamam = (data: unknown = {}): Sonuc => ({ ok: true, data });
const P101 = "Kaydedilmedi: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Önceki kayıtlarınız duruyor. (P-101)";
const kapali = (): Sonuc => ({ ok: false, error: P101 });
/** Yanıt yolda kaldı */
const kopuk = (): Promise<Sonuc> => Promise.reject(new TypeError("Failed to fetch"));
const P202 = /^Panelden yanıt gelmedi; kayıt yapılmış olabilir\. .+\(P-202\)$/;

stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }), usePathname: () => "/panel", useSearchParams: () => new URLSearchParams() });
stub("../src/server/actions/cari", eylemler("deleteSupplierEntry", "dismissCashOut", "payDebt", "removeAllocations", "saveSupplierDebt"));
stub("../src/server/actions/cari-options", { loadDebtOptions: async () => tamam({ expenses: [], digerMal: null }) });
stub("../src/server/actions/invoices", eylemler("setInvoiceBranch"));
stub("../src/server/actions/reminders", {});
stub("../src/server/actions/recipe-requests", eylemler("proposeRecipeChanges", "withdrawRecipeChange"));
stub("../src/server/actions/parasut", eylemler("setSupplierIgnoreRule"));
stub("../src/server/actions/suppliers", {});
stub("../src/server/actions/stock", eylemler("saveStockCounts", "saveStockExtras"));
stub("../src/app/panel/sayim/actions", eylemler("addCountItem", "saveStaffStockExtras"));

let m: {
  DebtDialog: typeof import("../src/app/panel/tedarikciler/[cari]/debt-dialog").DebtDialog;
  UnassignedBox: typeof import("../src/app/panel/faturalar/unassigned-box").UnassignedBox;
  ChangeEditor: typeof import("../src/app/panel/receteler/change-editor").ChangeEditor;
  IgnoreRuleRow: typeof import("../src/app/panel/tedarikciler/[cari]/supplier-client").IgnoreRuleRow;
  usePaymentActions: typeof import("../src/app/panel/hatirlaticilar/payment-ui").usePaymentActions;
  StockCountForm: typeof import("../src/app/panel/sayim/stock-form").StockCountForm;
};
let ortam: SahteOrtam;
const { requestAnimationFrame: rAF, cancelAnimationFrame: cAF } = globalThis;
before(async () => {
  Object.assign(globalThis, { requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout });
  const { DebtDialog } = await import("../src/app/panel/tedarikciler/[cari]/debt-dialog");
  const { UnassignedBox } = await import("../src/app/panel/faturalar/unassigned-box");
  const { ChangeEditor } = await import("../src/app/panel/receteler/change-editor");
  const { IgnoreRuleRow } = await import("../src/app/panel/tedarikciler/[cari]/supplier-client");
  const { usePaymentActions } = await import("../src/app/panel/hatirlaticilar/payment-ui");
  const { StockCountForm } = await import("../src/app/panel/sayim/stock-form");
  m = { DebtDialog, UnassignedBox, ChangeEditor, IgnoreRuleRow, usePaymentActions, StockCountForm };
});
after(() => void Object.assign(globalThis, { requestAnimationFrame: rAF, cancelAnimationFrame: cAF }));

let gecmis = 0;
beforeEach(() => {
  ortam = sahteOrtam({ window: { location: { pathname: "/panel", reload() {} }, setTimeout, clearTimeout }, document: { documentElement: { lang: "tr" } }, navigator: { onLine: true, userAgent: "", maxTouchPoints: 0 } });
  sunucu.cagrilar = [];
  sunucu.cevap = {};
  gecmis = toast.getHistory().length;
});
afterEach(() => {
  toast.dismiss();
  ortam.kaldir();
});

interface Bildirim {
  type?: string;
  title?: unknown;
  description?: unknown;
  action?: { label: string; onClick: () => unknown };
}
const bildirimler = () => (toast.getHistory() as Bildirim[]).slice(gecmis);
const adlar = () => sunucu.cagrilar.map(([ad]) => ad);
/** Yalnız bir hata bildirimi: başlığı önce yapılan, açıklaması düşen adımın nedeni ve kodu */
function hataBildirimi(once: string | null, neden: string | RegExp) {
  const hatalar = bildirimler().filter((b) => b.type !== "success");
  assert.equal(hatalar.length, 1, JSON.stringify(hatalar));
  const metin = String(once === null ? hatalar[0].title : hatalar[0].description);
  if (once !== null) assert.equal(hatalar[0].title, once);
  if (typeof neden === "string") assert.equal(metin, neden);
  else assert.match(metin, neden);
}
type Oge = ReactElement<Record<string, unknown>>;
const dugme = <P extends object>(s: Sahne<P>, ad: RegExp): Oge => s.tek((el) => (turAdi(el) === "Button" || el.type === "button") && ad.test(yazi(el)), String(ad));
const bas = async <P extends object>(s: Sahne<P>, ad: RegExp) => {
  const d = dugme(s, ad);
  assert.ok(!d.props.disabled, `${ad} kapalı`);
  (d.props.onClick as () => void)();
  await s.bekle();
};

// ---------------------------------------------------------------- Borcu geri al

type BorcProps = Parameters<typeof import("../src/app/panel/tedarikciler/[cari]/debt-dialog").DebtDialog>[0];
const borc = (ek: Partial<BorcProps> = {}): BorcProps =>
  ({
    target: { cardId: 5 },
    supplierName: "Örnek Gıda",
    names: ["Örnek Gıda"],
    today: "2026-12-28",
    businessDay: "2026-12-28",
    termDays: 30,
    categories: [],
    defaultCategoryId: null,
    defaultMode: "fatura",
    defaultMethod: "havale",
    credit: 0,
    unpaidInvoices: [],
    tills: { options: [], defaultId: null },
    expenseBranches: { options: [], defaultId: "", ask: false },
    onClose: () => {},
    ...ek,
  }) as BorcProps;
const yaz = <P extends object>(s: Sahne<P>, id: string, value: string) => (s.tek((el) => el.props.id === id, id).props.onChange as (e: unknown) => void)({ target: { value } });
const kayitSonucu = (ek: Record<string, unknown> = {}) => tamam({ id: 40, cardId: 5, slug: "ornek-gida", created: true, paymentId: null, apart: [], credited: 0, paidAmount: 0, effects: [], creditAllocationIds: [], ...ek });
/** Borcu kaydeder (`sonuc`), bildirimindeki "Geri al"a dokunur; `eskiHali`: geri alırken borcun yeniden kaydının yanıtı */
async function geriAl(ek: Partial<BorcProps>, sonuc: Sonuc, eskiHali: Sonuc = tamam()): Promise<void> {
  sunucu.cevap.saveSupplierDebt = () => sonuc;
  const s = sahne(m.DebtDialog, borc(ek));
  if (!ek.debt) {
    yaz(s, "db-amount", "1200");
    yaz(s, "db-what", "Kaşar");
  }
  await bas(s, /^Kaydet$/);
  const b = bildirimler().at(-1)!;
  assert.equal(b.type, "success", JSON.stringify(b));
  assert.equal(b.action?.label, "Geri al");
  sunucu.cagrilar = [];
  sunucu.cevap.saveSupplierDebt = () => eskiHali;
  gecmis = toast.getHistory().length;
  await b.action!.onClick();
  s.kaldir();
}

test("borcu geri al: ödeme silindi, borç silinemedi → bildirim ödemenin silindiğini söyler, 'Borç silindi' demez", async () => {
  sunucu.cevap.deleteSupplierEntry = ({ id }) => (id === 41 ? tamam() : kapali());
  await geriAl({}, kayitSonucu({ paymentId: 41 }));
  assert.deepEqual(sunucu.cagrilar.map(([ad, g]) => [ad, g.id]), [["deleteSupplierEntry", 41], ["deleteSupplierEntry", 40]]);
  hataBildirimi("Ödeme silindi, borç silinirken sorun çıktı", P101);
  assert.equal(bildirimler().length, 1);
});

test("borcu geri al: ilk adım düşerse iş durur, bildirim yalnız nedeni; hepsi olunca 'Borç silindi'", async () => {
  sunucu.cevap.deleteSupplierEntry = kapali;
  await geriAl({}, kayitSonucu({ paymentId: 41 }));
  assert.deepEqual(adlar(), ["deleteSupplierEntry"], "ödeme silinemediyse borca dokunulmaz");
  hataBildirimi(null, P101);

  sunucu.cevap.deleteSupplierEntry = () => tamam({});
  await geriAl({}, kayitSonucu({ paymentId: 41 }));
  assert.deepEqual(adlar(), ["deleteSupplierEntry", "deleteSupplierEntry"]);
  assert.deepEqual(bildirimler().map((b) => [b.type, b.title]), [["success", "Borç silindi"]]);
});

test("borcu geri al: borç silindi, ayrı tutulan kasa satırının yanıtı gelmedi → borcun silindiği yazar", async () => {
  sunucu.cevap.deleteSupplierEntry = () => tamam({});
  sunucu.cevap.dismissCashOut = kopuk;
  await geriAl({}, kayitSonucu({ apart: [7, 8] }));
  assert.deepEqual(adlar(), ["deleteSupplierEntry", "dismissCashOut"]);
  hataBildirimi("Borç silindi, kasa satırı geri alınırken sorun çıktı", P202);
});

test("düzeltmeyi geri al: sayılan para hesaba döndü, borç eski hâline dönemedi → ikisi de yazar; geçmiş ay onayında da", async () => {
  const debt = { id: 40, date: "2026-12-20", amount: 900, description: "Kaşar", costMode: "fatura", categoryId: null, dueDate: null, note: null, counted: 0, adoptedExpenseId: null, photoId: null } as BorcProps["debt"];
  const once = "Sayılan para hesaba döndü, borç eski hâline dönerken sorun çıktı";
  sunucu.cevap.removeAllocations = () => tamam({});
  await geriAl({ debt }, kayitSonucu({ created: false, creditAllocationIds: [3] }), kapali());
  assert.deepEqual(adlar(), ["removeAllocations", "saveSupplierDebt"]);
  hataBildirimi(once, P101);

  toast.dismiss();
  gecmis = toast.getHistory().length;
  sunucu.cagrilar = [];
  await geriAl({ debt }, kayitSonucu({ created: false, creditAllocationIds: [3] }), tamam({ needs: "past", effects: [] }));
  hataBildirimi(once, "Geri almak geçmiş ayı değiştiriyor; kaydı Hesap hareketleri'nden düzeltin.");
});

// ---------------------------------------------------------------- Ödemeler: faturasız borcun ödemesini geri al

/** Borcu Ödemeler'den öder, bildirimindeki "Geri al"a dokunur (ödeme kaydı 9, hesaptan sayılan `sayilan`) */
async function odemeyiGeriAl(ek: { paymentId?: number | null; sayilan?: number[] } = {}): Promise<void> {
  const { paymentId = 9, sayilan = [4] } = ek;
  sunucu.cevap.payDebt = () => tamam({ paymentId, creditAllocationIds: sayilan, method: "havale", credited: sayilan.length ? 100 : 0, amount: 300 });
  let api!: ReturnType<typeof m.usePaymentActions>;
  const s = sahne(() => {
    api = m.usePaymentActions(() => {});
    return null;
  }, {});
  api.pay({ source: "cari", sourceId: 1, kind: "cari", title: "Örnek Gıda", amount: 300, dueDate: "2026-12-28", href: null } as unknown as Parameters<typeof api.pay>[0]);
  await s.bekle();
  const b = bildirimler().at(-1)!;
  assert.deepEqual([b.type, b.action?.label], ["success", "Geri al"], JSON.stringify(b));
  sunucu.cagrilar = [];
  gecmis = toast.getHistory().length;
  b.action!.onClick();
  await s.bekle();
  await new Promise((r) => setTimeout(r, 5));
  s.kaldir();
}

test("ödemeyi geri al: ödeme silindi, hesaptan sayılan geri alınamadı → bildirim ödemenin silindiğini söyler", async () => {
  sunucu.cevap.deleteSupplierEntry = () => tamam();
  for (const [cevap, neden] of [[kapali, P101], [kopuk, P202]] as const) {
    sunucu.cevap.removeAllocations = cevap;
    await odemeyiGeriAl();
    assert.deepEqual(adlar(), ["deleteSupplierEntry", "removeAllocations"]);
    hataBildirimi("Ödeme silindi, hesaptan sayılan geri alınırken sorun çıktı", neden);
    assert.equal(bildirimler().length, 1, "'Ödeme geri alındı' yazmaz");
    toast.dismiss();
    sunucu.cagrilar = [];
    gecmis = toast.getHistory().length;
  }
});

test("ödemeyi geri al: önce bir şey yapılmadıysa yalnız neden yazar; hepsi olunca 'Ödeme geri alındı'", async () => {
  // İlk adım düştü: hesaptan sayılana dokunulmaz
  sunucu.cevap.deleteSupplierEntry = kapali;
  await odemeyiGeriAl();
  assert.deepEqual(adlar(), ["deleteSupplierEntry"]);
  hataBildirimi(null, P101);
  // Borcun tamamı hesaptan sayılmış, ödeme kaydı yok: silinen bir şey de yok
  sunucu.cagrilar = [];
  gecmis = toast.getHistory().length;
  sunucu.cevap.removeAllocations = kapali;
  await odemeyiGeriAl({ paymentId: null });
  assert.deepEqual(adlar(), ["removeAllocations"]);
  hataBildirimi(null, P101);

  sunucu.cagrilar = [];
  gecmis = toast.getHistory().length;
  sunucu.cevap.deleteSupplierEntry = () => tamam();
  sunucu.cevap.removeAllocations = () => tamam();
  await odemeyiGeriAl();
  assert.deepEqual(sunucu.cagrilar.map(([ad, g]) => [ad, g.id ?? g.allocationIds]), [["deleteSupplierEntry", 9], ["removeAllocations", [4]]]);
  assert.deepEqual(bildirimler().map((b) => [b.type, b.title]), [["success", "Ödeme geri alındı"]]);
});

// ---------------------------------------------------------------- Şubesi seçilmemiş faturalar

const kutu = () => {
  const grup = (supplier: string, ids: number[]) => ({ supplier, ids, total: 100, invoices: ids.map(() => ({ date: "2026-12-20" })), suggestion: { value: "tuzla", kind: "varsayilan", reason: "" } });
  const groups = [grup("Örnek Gıda", [1, 2]), grup("Örnek Süt", [3]), grup("Örnek Ambalaj", [4])];
  return { box: { count: 4, total: 300, groups }, options: [{ value: "tuzla", label: "Tuzla" }] } as unknown as Parameters<typeof m.UnassignedBox>[0];
};
/** "Önerilenleri uygula"nın penceresindeki onay */
const hepsiniUygula = async (s: Sahne<Parameters<typeof m.UnassignedBox>[0]>) => {
  await bas(s, /^Önerilenleri uygula/);
  (s.tek((el) => turAdi(el) === "ConfirmDialog", "onay penceresi").props.onConfirm as () => void)();
  await s.bekle();
};

test("şubesi seçilmemiş faturalar: üçüncü grup düşerse ilk ikisinin yazıldığı söylenir; ilk grup düşerse yalnız neden", async () => {
  const s = sahne(m.UnassignedBox, kutu());
  sunucu.cevap.setInvoiceBranch = (g, kacinci) => (kacinci < 2 ? tamam({ changed: (g.ids as number[]).length }) : kapali());
  await hepsiniUygula(s);
  assert.equal(sunucu.cagrilar.length, 3);
  hataBildirimi("3 faturanın şubesi seçildi, kalanında sorun çıktı", P101);
  assert.equal(bildirimler().length, 1, "başarı bildirimi yok");

  toast.dismiss();
  gecmis = toast.getHistory().length;
  sunucu.cagrilar = [];
  sunucu.cevap.setInvoiceBranch = kopuk;
  await hepsiniUygula(s);
  assert.equal(sunucu.cagrilar.length, 1, "ilk grup düşünce ötekilere geçilmez");
  hataBildirimi(null, P202);

  toast.dismiss();
  gecmis = toast.getHistory().length;
  sunucu.cevap.setInvoiceBranch = (g) => tamam({ changed: (g.ids as number[]).length });
  await hepsiniUygula(s);
  assert.deepEqual(bildirimler().map((b) => [b.type, b.title]), [["success", "4 faturanın şubesi seçildi"]]);
  s.kaldir();
});

// ---------------------------------------------------------------- Reçete değişiklik önerisi

test("reçete önerisi: gönderildi, öteki boyun geri çekilmesi düştü → gönderilen boy yazar ve pencere açık kalır", async () => {
  const recete = (note: string | null) => ({ note, items: [] });
  let kapandi = 0;
  const props = {
    productName: "Latte",
    // M'nin bekleyen önerisi bugünkü reçeteyle aynı hâle gelmiş (geri çekilecek), L'ninki yok
    variants: [
      { id: 1, size: "M", current: recete("bugünkü"), myPending: { id: 9, after: recete("bugünkü") } },
      { id: 2, size: "L", current: recete("bugünkü"), myPending: null },
    ],
    kit: { ingredients: [], categories: [], params: [] },
    onClose: () => void (kapandi += 1),
  } as unknown as Parameters<typeof m.ChangeEditor>[0];
  const ac = () => {
    const s = sahne(m.ChangeEditor, props);
    (s.tek((el) => turAdi(el) === "Segmented", "boylar").props.onChange as (v: string) => void)("2");
    yaz(s, "onr-not-2", "L = doppio");
    return s;
  };
  sunucu.cevap.proposeRecipeChanges = () => tamam();
  sunucu.cevap.withdrawRecipeChange = kapali;
  let s = ac();
  await bas(s, /^Onaya gönder$/);
  assert.deepEqual(adlar(), ["proposeRecipeChanges", "withdrawRecipeChange"]);
  hataBildirimi("Large önerisi gönderildi; kalanında sorun çıktı", P101);
  assert.equal(kapandi, 0);
  assert.ok(!dugme(s, /^Onaya gönder$/).props.disabled, "düğme geri gelir");
  s.kaldir();

  // Geri çekmenin yanıtı yolda kaldı
  toast.dismiss();
  gecmis = toast.getHistory().length;
  sunucu.cevap.withdrawRecipeChange = kopuk;
  s = ac();
  await bas(s, /^Onaya gönder$/);
  hataBildirimi("Large önerisi gönderildi; kalanında sorun çıktı", P202);
  assert.equal(kapandi, 0);

  // Gönderme düştüyse geri çekmeye geçilmez
  toast.dismiss();
  gecmis = toast.getHistory().length;
  sunucu.cagrilar = [];
  sunucu.cevap.proposeRecipeChanges = kapali;
  await bas(s, /^Onaya gönder$/);
  assert.deepEqual(adlar(), ["proposeRecipeChanges"]);
  hataBildirimi(null, P101);
  s.kaldir();
});

// ---------------------------------------------------------------- Tedarikçinin kuralı

test("'hep hammadde değil' kuralı: ikinci ad düşerse ilkinin değiştiği yazar; hepsi olunca seçici yeni değerde", async () => {
  const s = sahne(m.IgnoreRuleRow, { rule: { reason: null, names: ["Örnek Gıda", "Örnek Gıda A.Ş."] } });
  const secici = () => s.tek((el) => turAdi(el) === "Select", "seçici");
  const sec = async (value: string) => {
    (secici().props.onChange as (e: unknown) => void)({ target: { value } });
    await s.bekle();
  };
  const neden = String((s.bul((el) => el.type === "option").at(-1)!.props as { value: string }).value);
  sunucu.cevap.setSupplierIgnoreRule = (_g, kacinci) => (kacinci ? kapali() : tamam());
  await sec(neden);
  assert.deepEqual(sunucu.cagrilar.map(([, g]) => [g.supplier, g.reason]), [["Örnek Gıda", neden], ["Örnek Gıda A.Ş.", neden]]);
  hataBildirimi("Kural Örnek Gıda için değişti, kalanında sorun çıktı", P101);
  assert.equal(bildirimler().length, 1, "başarı bildirimi yok");

  toast.dismiss();
  gecmis = toast.getHistory().length;
  sunucu.cevap.setSupplierIgnoreRule = () => tamam();
  await sec(neden);
  assert.equal(secici().props.value, neden);
  assert.deepEqual(bildirimler().map((b) => b.type), ["success"]);
  s.kaldir();
});

// ---------------------------------------------------------------- Stok sayımı: önce kalemler, sonra listede olmayanlar

type SayimProps = Parameters<typeof m.StockCountForm>[0];
/** Bir kalemi ve bir ek kalemi olan sayım formu; `kalem`: listedeki kalem de sayılır. İkisini değiştirip Kaydet'e dokunur */
async function sayimiKaydet({ isAdmin, kalem }: { isAdmin: boolean; kalem: boolean }) {
  const depo = { getItem: () => null, setItem() {}, removeItem() {} };
  Object.assign(ortam.window, { setInterval, clearInterval, localStorage: depo, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), scrollBy() {}, innerHeight: 800 });
  Object.assign(ortam.document, { visibilityState: "visible", hidden: false, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null, activeElement: null });
  const line = { id: 7, name: "Örnek kalem", packageDesc: null, countUnit: "KG", unitNow: "KG", archived: false, archivedReason: null, passiveInUse: false, unitChanged: false, prevQty: null, prevUnit: null, qty: null, factor: 1, unitPrice: 10, vatRate: 0.01, priceNow: 10, factorNow: 1 };
  const s = sahne(m.StockCountForm, {
    branchId: "tuzla", month: "2026-12", monthLabel: "Aralık 2026", prevMonthLabel: "Kasım 2026", isAdmin, groups: [{ key: "G", name: "G", rate: 0.01, mismatches: [], lines: [line] }],
    extras: [{ name: "Ek", unit: "KG", qty: 1, unitPrice: 5 }], prevExtras: [], hasPrev: false, history: [], prevTotal: null, closingOverride: null, counter: null, addItem: { groups: [] },
  } as unknown as SayimProps);
  if (kalem) (s.bul((el) => turAdi(el) === "CountRow")[0].props.onChange as (id: number, v: string) => void)(7, "4");
  (s.bul((el) => "data-extra-name" in el.props && turAdi(el) === "NumberInput")[0].props.onChange as (e: unknown) => void)({ target: { value: "2" } });
  (s.bul((el) => turAdi(el) === "Button" && /Kaydet/.test(yazi(el)))[0].props.onClick as () => void)();
  await s.bekle();
  await s.bekle();
  s.kaldir();
}

test("stok sayımı: kalemler yazıldı, ek kalemlerin sonucu belirsiz ya da kesin → başlık yazılanı, açıklama dönen nedeni söyler", async () => {
  const P107 = "Veritabanı yanıt vermedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, yoksa yeniden deneyin. (P-107)";
  sunucu.cevap.saveStockCounts = () => tamam(null);
  for (const [isAdmin, ekEylem] of [[true, "saveStockExtras"], [false, "saveStaffStockExtras"]] as const) {
    for (const neden of [P107, P101]) {
      sunucu.cevap[ekEylem] = () => ({ ok: false, error: neden });
      await sayimiKaydet({ isAdmin, kalem: true });
      assert.deepEqual(adlar(), ["saveStockCounts", ekEylem]);
      hataBildirimi("Kalemlerin sayımı kaydedildi, ek kalemlerde sorun çıktı", neden);
      assert.doesNotMatch(JSON.stringify(bildirimler()), /ek kalemler kaydedilemedi/);
      toast.dismiss();
      sunucu.cagrilar = [];
      gecmis = toast.getHistory().length;
      // Listedeki kalemler değişmediyse yazılan bir şey yok: yalnız neden
      await sayimiKaydet({ isAdmin, kalem: false });
      assert.deepEqual(adlar(), [ekEylem]);
      hataBildirimi(null, neden);
      toast.dismiss();
      sunucu.cagrilar = [];
      gecmis = toast.getHistory().length;
    }
  }
});
