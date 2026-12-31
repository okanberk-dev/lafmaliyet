// Paraşüt eşitlemesinin veritabanı tarafı (src/server/parasut/sync.ts: applyDraft, retire, applyEInvoice,
// catchLateBills, istemcinin oturum ve 429 yolları), sahte bir Paraşüt'le gerçek Postgres'te. Her senaryo eşitlemeyi
// art arda çalıştırır ve paneldeki kayda bakar:
// - e-faturaya bağlı gider faturası Paraşüt'te silinir ya da iptal edilir: kayıt silinmez, ödeme durumu, kategori ve not
//   kalır (eskiden silinip "ödenmedi" geri geliyordu);
// - e-fatura Paraşüt'te yeniden içeri alınır (eski gider faturası silinmiş): tek kayıt yeni faturaya geçer; eski fatura
//   hâlâ duruyorsa yenisi kontrol bekler;
// - sitenin satış iadesi (müşteri kartı, LAF- ürünü) ve gelen iade e-faturası gider sayılmaz, eskiden alınmışsa kalkar;
//   tedarikçiye iade (giden iade e-faturası) panele girmez, listelenir;
// - tarihi pencereden eski, sonradan girilmiş fatura kimlik sırasıyla yakalanır;
// - tedarikçi geçmişinde eski faturası sorulamayan yeniden içeri alınmış e-fatura sonraki basışta kendi sayfasından denenir;
// - 429'da yeniden denenir; yenileme belirteci reddedilince bağlantı düşer ("yeniden bağlayın");
// - kayıtlı oturum yoksa istek atılmadan "hesabı bağlayın"; "Paraşüt hesabını bağla" yetki kodunu belirtece çevirir ve
//   sonraki eşitleme o oturumla gider.
//
// PARASUT_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen kullanıcı):
// test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler; verilen veritabanına dokunmaz.
// Çalıştırma: PARASUT_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/parasut-esitleme-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";
import { E_CURSOR_KEY } from "../src/server/parasut/keys";

const SERVER_URL = process.env.PARASUT_TEST_DATABASE_URL;
const DB_NAME = `laffogato_parasut_test_${process.pid}`;
const BASE = "https://parasut.test";
const COMPANY = "424242";

// ---------------------------------------------------------------- Sahte Paraşüt

interface FakeContact {
  id: string;
  name: string;
  accountType: "supplier" | "customer";
  taxNumber: string | null;
}
interface FakeLine {
  id: string;
  productId: string;
  name: string;
  code: string;
  qty: number;
  price: number;
  vatRate: number;
}
interface FakeBill {
  id: string;
  itemType: string;
  date: string;
  invoiceNo: string | null;
  contact: FakeContact;
  amount: number;
  vat: number;
  unpaid: boolean;
  /** Paraşüt'te kısmen ödenmiş: kalan (verilmezse ödenmemişte tamamı, ödenmişte 0) */
  remaining?: number;
  eInvoiceId?: string;
  lines: FakeLine[];
  /** Döviz faturası: para birimi ve kur (verilmezse TL) */
  currency?: string;
  exchangeRate?: string;
}
interface FakeEInvoice {
  id: string;
  direction: "inbound" | "outbound";
  type: string;
  date: string;
  invoiceNo: string;
  contactName: string;
  fromVkn: string | null;
  toVkn: string | null;
  net: number;
  vat: number;
  importedBillId?: string;
  /** Paraşüt'teki yanıt ("rejected": reddedildi) */
  responseType?: string;
  /** Paraşüt'te arşivlenmiş */
  archived?: boolean;
  /** Para birimi (verilmezse TL: "TRL") */
  currency?: string;
}

class FakeParasut {
  bills = new Map<string, FakeBill>();
  eInvoices = new Map<string, FakeEInvoice>();
  grants: string[] = [];
  requests: string[] = [];
  /** Sonraki N fatura listesi isteği 429 döner */
  throttle = 0;
  /** Yol → bu yola gelecek sonraki N istek bağlantı hatasıyla düşer (ağ, zaman aşımı) */
  failures = new Map<string, number>();
  rejectRefresh = false;
  /** Fatura listesi ürün bilgisi (details.product) istenince 400 verir: eşitleme ürünsüz include'a düşer */
  rejectProducts = false;
  /** Fatura listesi tedarikçi (supplier, belgelenmemiş include) istenince 400 verir: eşitleme tedarikçisiz include'a düşer */
  rejectSupplierInclude = false;
  /** Yalnız bu kişinin faturaları istenirken (filter[supplier_id]) tedarikçi include'u 400 verir: include kişi kişi düşer */
  rejectSupplierIncludeFor: string | null = null;
  /** Kişi araması (contacts, filter[tax_number]) faturalardaki kişileri bulur; kapalıyken eski testlerdeki gibi boş döner */
  searchContacts = false;
  /**
   * E-belge bağı (active_e_document) yalnız include edilince gelir (canlıdaki gibi; bağ `{ meta: {} }`, e-fatura
   * included'da yok). Kapalıyken eski testlerin sahtesi gibi her zaman gelir
   */
  strictEDocs = false;
  /** Tek fatura okumasında e-belge bağı istenince 400 verir (iade faturasının türü okunamaz) */
  rejectEDocShow = false;
  /** API isteklerinin taşıdığı erişim belirteçleri (hangi oturumla gidildi) */
  bearers: string[] = [];
  /** E-fatura kimliği → imzalı UBL belgesi (XML); yoksa Paraşüt belgeyi vermez (404) */
  ubls = new Map<string, string>();
  private tokens = 0;

  reset() {
    this.bills.clear();
    this.eInvoices.clear();
    this.grants = [];
    this.requests = [];
    this.throttle = 0;
    this.failures.clear();
    this.rejectRefresh = false;
    this.rejectProducts = false;
    this.rejectSupplierInclude = false;
    this.strictSupplier = false;
    this.tedarikciReddi = 0;
    this.rejectSupplierIncludeFor = null;
    this.searchContacts = false;
    this.strictEDocs = false;
    this.rejectEDocShow = false;
    this.bearers = [];
    this.ubls.clear();
  }

  private json(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  }

  private eDocResource(e: FakeEInvoice) {
    return {
      id: e.id,
      type: "e_invoices",
      attributes: {
        external_id: e.invoiceNo,
        uuid: `uuid-${e.id}`,
        direction: e.direction,
        contact_name: e.contactName,
        from_vkn: e.fromVkn,
        to_vkn: e.toVkn,
        issue_date: e.date,
        net_total: String(e.net),
        total_vat: String(e.vat),
        currency: e.currency ?? "TRL",
        invoice_type_code: e.type,
        response_type: e.responseType ?? null,
        archived: e.archived ?? false,
      },
      relationships: { invoice: { data: e.importedBillId ? { id: e.importedBillId, type: "purchase_bills" } : null } },
    };
  }

  /** Tedarikçi yalnız include edilince gelir (canlıdaki gibi: `{ meta: {} }`); kapalıyken eski testlerin sahtesi gibi hep gelir */
  strictSupplier = false;
  /** Tek fatura okumasında reddedilen tedarikçi include'u sayısı */
  tedarikciReddi = 0;

  private billResource(b: FakeBill, withProducts = true, include: string | null = null) {
    const tedarikcili = !this.strictSupplier || (include ?? "").split(",").includes("supplier");
    const withEDoc = !this.strictEDocs || (include ?? "").split(",").includes("active_e_document");
    const gross = b.amount;
    const net = b.amount + b.vat;
    const data = {
      id: b.id,
      type: "purchase_bills",
      attributes: {
        item_type: b.itemType,
        issue_date: b.date,
        due_date: null,
        invoice_no: b.invoiceNo,
        currency: b.currency ?? "TRL",
        ...(b.exchangeRate !== undefined ? { exchange_rate: b.exchangeRate } : {}),
        gross_total: String(gross),
        total_vat: String(b.vat),
        net_total: String(net),
        total_discount: "0",
        total_invoice_discount: "0",
        remaining: b.remaining !== undefined ? String(b.remaining) : b.unpaid ? String(net) : "0",
        payment_status: b.remaining !== undefined ? "partially_paid" : b.unpaid ? "unpaid" : "paid",
        archived: false,
      },
      relationships: {
        supplier: tedarikcili ? { data: { id: b.contact.id, type: "contacts" } } : { meta: {} },
        category: { data: null },
        details: { data: b.lines.map((l) => ({ id: l.id, type: "purchase_bill_details" })) },
        active_e_document: withEDoc ? { data: b.eInvoiceId ? { id: b.eInvoiceId, type: "e_invoices" } : null } : { meta: {} },
      },
    };
    const included: unknown[] = [
      ...(tedarikcili ? [{ id: b.contact.id, type: "contacts", attributes: { name: b.contact.name, account_type: b.contact.accountType, tax_number: b.contact.taxNumber } }] : []),
      ...b.lines.flatMap((l) => [
        {
          id: l.id,
          type: "purchase_bill_details",
          attributes: {
            quantity: String(l.qty),
            unit_price: String(l.price),
            vat_rate: String(l.vatRate),
            net_total: String(l.qty * l.price),
            ...(withProducts ? {} : { description: l.name }),
          },
          relationships: withProducts ? { product: { data: { id: l.productId, type: "products" } } } : {},
        },
        ...(withProducts ? [{ id: l.productId, type: "products", attributes: { name: l.name, code: l.code, unit: "Adet" } }] : []),
      ]),
    ];
    const e = b.eInvoiceId && withEDoc ? this.eInvoices.get(b.eInvoiceId) : undefined;
    if (e) included.push(this.eDocResource(e));
    return { data, included };
  }

  private page<T>(items: T[], url: URL) {
    const size = Number(url.searchParams.get("page[size]") ?? 25);
    const n = Number(url.searchParams.get("page[number]") ?? 1);
    return { items: items.slice((n - 1) * size, n * size), meta: { current_page: n, total_pages: Math.max(1, Math.ceil(items.length / size)), total_count: items.length } };
  }

  handle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== BASE) throw new Error(`Beklenmeyen istek: ${url.href}`);
    if (url.pathname === "/oauth/token") {
      const grant = new URLSearchParams(String(init?.body ?? "")).get("grant_type") ?? "";
      this.grants.push(grant);
      if (grant === "refresh_token" && this.rejectRefresh) return this.json({ error: "invalid_grant" }, 400);
      this.tokens++;
      const created = Math.floor(Date.now() / 1000);
      return this.json({ access_token: `t${this.tokens}`, refresh_token: `r${this.tokens}`, expires_in: 7200, created_at: created });
    }
    const prefix = `/v4/${COMPANY}/`;
    assert.ok(url.pathname.startsWith(prefix), url.pathname);
    const path = url.pathname.slice(prefix.length);
    this.requests.push(`${path}?${url.searchParams.get("sort") ?? ""}`);
    this.bearers.push(String((init?.headers as Record<string, string> | undefined)?.Authorization ?? "").replace(/^Bearer /, ""));
    const fails = this.failures.get(path) ?? 0;
    if (fails > 0) {
      this.failures.set(path, fails - 1);
      throw new TypeError("fetch failed");
    }
    if (path === "purchase_bills") {
      if (this.throttle > 0) {
        this.throttle--;
        return this.json({ errors: [{ detail: "Too many requests" }] }, 429, { "retry-after": "0" });
      }
      const include = url.searchParams.get("include") ?? "";
      const withProducts = include.includes("details.product");
      if (withProducts && this.rejectProducts) return this.json({ errors: [{ detail: "include desteklenmiyor" }] }, 400);
      const supplierId = url.searchParams.get("filter[supplier_id]");
      if (include.split(",").includes("supplier") && (this.rejectSupplierInclude || (supplierId !== null && supplierId === this.rejectSupplierIncludeFor)))
        return this.json({ errors: [{ detail: "include desteklenmiyor" }] }, 400);
      const sort = url.searchParams.get("sort") ?? "id";
      let list = [...this.bills.values()].filter((b) => !supplierId || b.contact.id === supplierId);
      const key = sort.replace(/^-/, "");
      list.sort((a, b) => (key === "issue_date" ? a.date.localeCompare(b.date) || Number(a.id) - Number(b.id) : Number(a.id) - Number(b.id)));
      if (sort.startsWith("-")) list = list.reverse();
      const { items, meta } = this.page(list, url);
      const res = items.map((b) => this.billResource(b, withProducts, include));
      return this.json({ data: res.map((r) => r.data), included: res.flatMap((r) => r.included), meta });
    }
    const show = /^purchase_bills\/(\w+)$/.exec(path);
    if (show) {
      const b = this.bills.get(show[1]);
      if (!b) return this.json({ errors: [{ title: "Not found" }] }, 404);
      const include = url.searchParams.get("include") ?? "";
      if (include.split(",").includes("supplier") && this.rejectSupplierInclude) this.tedarikciReddi++;
      if (include.split(",").includes("supplier") && this.rejectSupplierInclude) return this.json({ errors: [{ detail: "include desteklenmiyor" }] }, 400);
      if (include.split(",").includes("active_e_document") && this.rejectEDocShow) return this.json({ errors: [{ detail: "include desteklenmiyor" }] }, 400);
      return this.json(this.billResource(b, true, include));
    }
    if (path === "e_invoices") {
      const list = [...this.eInvoices.values()].sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));
      const { items, meta } = this.page(list, url);
      return this.json({ data: items.map((e) => this.eDocResource(e)), meta });
    }
    const signed = /^e_invoices\/(\w+)\/signed_ubl$/.exec(path);
    if (signed) {
      const xml = this.ubls.get(signed[1]);
      return xml ? new Response(xml, { status: 200, headers: { "content-type": "application/xml" } }) : this.json({ errors: [{ title: "Not found" }] }, 404);
    }
    const contact = /^contacts\/(\w+)$/.exec(path);
    if (contact) {
      const c = [...this.bills.values()].map((b) => b.contact).find((x) => x.id === contact[1]);
      return c ? this.json({ data: { id: c.id, type: "contacts", attributes: { name: c.name, account_type: c.accountType, tax_number: c.taxNumber } } }) : this.json({}, 404);
    }
    if (path === "contacts") {
      const tax = url.searchParams.get("filter[tax_number]");
      const found = this.searchContacts && tax ? [...new Map([...this.bills.values()].map((b) => [b.contact.id, b.contact])).values()].filter((c) => c.taxNumber === tax) : [];
      return this.json({ data: found.map((c) => ({ id: c.id, type: "contacts", attributes: { name: c.name, account_type: c.accountType, tax_number: c.taxNumber } })), meta: { total_pages: 1 } });
    }
    throw new Error(`Sahte Paraşüt bu isteği bilmiyor: ${path}`);
  };
}

// ---------------------------------------------------------------- Yardımcılar

const fake = new FakeParasut();
const realFetch = globalThis.fetch;

/** Bugünden n gün önce (YYYY-MM-DD, Türkiye saati) */
function daysAgo(n: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** Verilen günün (YYYY-MM-DD) ayından önceki ayın son günü */
function oncekiAyinSonGunu(gun: string): string {
  const d = new Date(`${gun.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

const SUTAS: FakeContact = { id: "c1", name: "SÜTAŞ SÜT ÜRÜNLERİ A.Ş.", accountType: "supplier", taxNumber: "7810030532" };
const CUSTOMER: FakeContact = { id: "c9", name: "Ayşe Yılmaz", accountType: "customer", taxNumber: "11111111111" };
const milk = (id: string): FakeLine => ({ id: `l${id}`, productId: "p1", name: "Süt 1 L", code: "SUT1", qty: 10, price: 100, vatRate: 10 });

function bill(id: string, over: Partial<FakeBill> = {}): FakeBill {
  return { id, itemType: "purchase_bill", date: daysAgo(5), invoiceNo: `SUT2026${id.padStart(9, "0")}`, contact: SUTAS, amount: 1000, vat: 100, unpaid: true, lines: [milk(id)], ...over };
}

/** Gelen e-faturanın imzalı UBL belgesi: tek kalem süt (10 adet × 100 ₺), KDV hariç 1000 ₺; `withholding`: tevkifat tutarı */
function signedUbl(o: { vat: number; payable: number; withholding?: number; type?: string }): string {
  const withholding = o.withholding ? `<cac:WithholdingTaxTotal><cbc:TaxAmount currencyID="TRY">${o.withholding}</cbc:TaxAmount></cac:WithholdingTaxTotal>` : "";
  return `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:ID>SUT2026000000001</cbc:ID><cbc:InvoiceTypeCode>${o.type ?? "SATIS"}</cbc:InvoiceTypeCode><cac:TaxTotal><cbc:TaxAmount currencyID="TRY">${o.vat}</cbc:TaxAmount></cac:TaxTotal>${withholding}<cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="TRY">1000</cbc:TaxExclusiveAmount><cbc:PayableAmount currencyID="TRY">${o.payable}</cbc:PayableAmount></cac:LegalMonetaryTotal><cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">10</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="TRY">1000</cbc:LineExtensionAmount><cac:Item><cbc:Name>Süt 1 L</cbc:Name></cac:Item><cac:Price><cbc:PriceAmount currencyID="TRY">100</cbc:PriceAmount></cac:Price></cac:InvoiceLine></Invoice>`;
}

function eInvoice(id: string, over: Partial<FakeEInvoice> = {}): FakeEInvoice {
  return { id, direction: "inbound", type: "SATIS", date: daysAgo(5), invoiceNo: `SUT2026${id.padStart(9, "0")}`, contactName: SUTAS.name, fromVkn: SUTAS.taxNumber, toVkn: null, net: 1100, vat: 100, ...over };
}

describe("Paraşüt eşitlemesi: veritabanında akış (sahte Paraşüt)", { skip: !SERVER_URL && "PARASUT_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let sync: typeof import("../src/server/parasut/sync");
  let db: import("../src/server/db").DB;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME}`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "parasut-esitleme-testi-icin-en-az-otuz-iki-karakter",
      PARASUT_CLIENT_ID: "test-istemci",
      PARASUT_CLIENT_SECRET: "test-sir",
      PARASUT_COMPANY_ID: COMPANY,
      // İlk eşitleme yıl başından okur: test faturaları günler öncesinin tarihlidir, ocakta geçen yılda kalır
      PARASUT_SYNC_FROM: `${daysAgo(120).slice(0, 4)}-01-01`,
      PARASUT_BASE_URL: BASE,
      // Uç noktalar elle verilir: keşif belgesi (/.well-known/openid-configuration) için ağa çıkılmaz
      PARASUT_ISSUER: BASE,
      PARASUT_AUTHORIZE_URL: `${BASE}/oauth/authorize`,
      PARASUT_TOKEN_URL: `${BASE}/oauth/token`,
    });
    // "server-only" Next'in sunucu derlemesi dışında hata fırlatır: test aynı modülleri doğrudan çalıştırır
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    // Fatura penceresinin kaydı (saveInvoice) da denenir: oturum ve sayfa yenileme taklit edilir
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    const [u] = await db.insert(s.users).values({ email: "parasut@laffogato.net", name: "Test", passwordHash: "x", role: "admin" }).returning();
    stub(require.resolve("../src/server/auth/dal"), { requireAdmin: async () => ({ ...u, role: "admin" }), requireUser: async () => ({ ...u, role: "admin" }) });
    const client = await import("../src/server/parasut/client");
    client.PACING.minGapMs = 0;
    client.PACING.retryBaseMs = 0;
    sync = await import("../src/server/parasut/sync");
    globalThis.fetch = fake.handle as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /**
   * Kayıtlı Paraşüt yetkisi (Authorization Code + PKCE akışının sonucu). Paraşüt grant_type=password'ü kaldırdığı
   * için istemci kendi başına giriş yapamaz: oturum her testte hazır bulunur.
   */
  async function seedToken(over: Partial<{ access: string; refresh: string | null; expiresAt: number; clientId: string }> = {}) {
    const { seal } = await import("../src/server/secret-box");
    const token = { access: "t0", refresh: "r0", expiresAt: Date.now() + 3_600_000, clientId: "test-istemci", issuer: BASE, refreshedAt: Date.now(), ...over };
    const value = { sealed: seal(JSON.stringify(token)) };
    await db
      .insert(s.integrationState)
      .values({ key: "parasut.token", value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  }

  /**
   * Canlıdaki gibi önceden eşitlenmiş hesap: e-fatura penceresi imleçten 75 gün geriye bakar. İmleç yokken ilk eşitleme
   * yılbaşından başlar (sync.ts) ve Ocak'ta geçen yılın e-faturasını hiç görmez; tarihi bugüne göre kurulan testler
   * yılın ilk haftalarında düşerdi.
   */
  async function eFaturaImleci(lastIssueDate = daysAgo(1)) {
    const value = { lastIssueDate };
    await db.insert(s.integrationState).values({ key: E_CURSOR_KEY, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  }

  beforeEach(async () => {
    fake.reset();
    await db.execute(sql`TRUNCATE invoices, parasut_sync_runs, integration_state, activity_log RESTART IDENTITY CASCADE`);
    await seedToken();
  });

  async function run() {
    const r = await sync.syncParasut("manual");
    assert.ok(r.ok, JSON.stringify(r));
    return r;
  }
  const rows = () => db.select().from(s.invoices).orderBy(s.invoices.id);

  /** E1 gelen e-faturası: önce içeri alınmadan açılır, sonra B1 olarak içeri alınır; kayıt ödendi işaretlenir */
  async function linkedAndPaid() {
    fake.eInvoices.set("801", eInvoice("801"));
    await run();
    fake.bills.set("101", bill("101", { eInvoiceId: "801" }));
    fake.eInvoices.get("801")!.importedBillId = "101";
    await run();
    const [r] = await rows();
    assert.equal(r.externalId, "101");
    assert.equal(r.eInvoiceId, "801");
    await db.update(s.invoices).set({ unpaid: false, paidAt: daysAgo(1), paidVia: "havale", category: "Hammadde & İçecek", note: "Havaleyle ödendi" }).where(eq(s.invoices.id, r.id));
    return r.id;
  }

  test("e-faturaya bağlı gider faturası Paraşüt'te silinir: kayıt kalır, ödeme durumu, kategori ve not korunur", async () => {
    const id = await linkedAndPaid();
    fake.bills.delete("101");
    delete fake.eInvoices.get("801")!.importedBillId;
    await run();
    const list = await rows();
    assert.equal(list.length, 1, "e-fatura yeni kayıt olarak geri gelmez");
    const [r] = list;
    assert.equal(r.id, id);
    assert.equal(r.externalId, null);
    assert.equal(r.eInvoiceId, "801");
    assert.equal(r.unpaid, false);
    assert.equal(r.paidVia, "havale");
    assert.equal(r.category, "Hammadde & İçecek");
    assert.equal(r.note, "Havaleyle ödendi");
    // Gider faturasının kalemi gitti; e-faturanın kalemleri sıradaki okumada belgeden okunur
    assert.equal(r.ublReadAt === null || r.ublReadAt instanceof Date, true);
    // Bir sonraki eşitleme de değiştirmez
    await run();
    assert.equal((await rows()).length, 1);
  });

  test("e-fatura yeniden içeri alınır (eski gider faturası silinmiş): tek kayıt yeni faturaya geçer, ödemesi korunur", async () => {
    const id = await linkedAndPaid();
    fake.bills.delete("101");
    fake.bills.set("102", bill("102", { eInvoiceId: "801" }));
    fake.eInvoices.get("801")!.importedBillId = "102";
    const r = await run();
    const list = await rows();
    assert.equal(list.length, 1, "çift kayıt açılmaz");
    assert.equal(list[0].id, id);
    assert.equal(list[0].externalId, "102");
    assert.equal(list[0].unpaid, false);
    assert.equal(list[0].note, "Havaleyle ödendi");
    assert.match(r.summary, /0 yeni/);
  });

  test("aynı e-fatura iki duran gider faturasında: yenisi açılır ama kontrol bekler", async () => {
    await linkedAndPaid();
    fake.bills.set("102", bill("102", { eInvoiceId: "801", invoiceNo: "SUT2026000000999" }));
    await run();
    const list = await rows();
    assert.equal(list.length, 2);
    const twin = list.find((x) => x.externalId === "102")!;
    assert.equal(twin.needsReview, true);
    assert.match(twin.note ?? "", /aynı e-fatura başka bir gider faturasında da var/);
    assert.equal(twin.eInvoiceId, null);
  });

  test("eski gider faturası Paraşüt'ten okunamaz (ağ hatası): yeni fatura ödenmedi ikinci kayıt açmaz, sonraki eşitlemede kayda geçer", async () => {
    const id = await linkedAndPaid();
    fake.bills.delete("101");
    fake.bills.set("102", bill("102", { eInvoiceId: "801" }));
    fake.eInvoices.get("801")!.importedBillId = "102";
    // Eski faturanın her okuması bu çalışmada düşer: taşıma denetimi, yeniden denetim, geç girilenler taraması
    fake.failures.set("purchase_bills/101", 3);
    await run();
    let list = await rows();
    assert.equal(list.length, 1, "aynı e-fatura için ikinci (ödenmedi) kayıt açılmaz");
    assert.equal(list[0].externalId, "101", "bilinmeyen durumda kayıt yerinde kalır");
    assert.equal(list[0].unpaid, false);
    const [mark] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.lastBillId"));
    assert.equal((mark.value as { id: number }).id, 101, "ertelenen fatura geç girilenler taramasında geçilmez");
    // Sonraki eşitleme eski faturayı okur (silinmiş): kayıt yeni faturaya geçer, ödemesi ve notu korunur
    await run();
    list = await rows();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, id);
    assert.equal(list[0].externalId, "102");
    assert.equal(list[0].eInvoiceId, "801");
    assert.equal(list[0].unpaid, false);
    assert.equal(list[0].note, "Havaleyle ödendi");
    const [mark2] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.lastBillId"));
    assert.equal((mark2.value as { id: number }).id, 102);
  });

  test("eski fatura aynı çalışmada yeniden denetimde silinmiş görülür: kayıt aynı çalışmada yeni faturaya geçer", async () => {
    const id = await linkedAndPaid();
    fake.bills.delete("101");
    fake.bills.set("102", bill("102", { eInvoiceId: "801" }));
    fake.eInvoices.get("801")!.importedBillId = "102";
    fake.failures.set("purchase_bills/101", 1);
    const r = await run();
    const list = await rows();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, id);
    assert.equal(list[0].externalId, "102");
    assert.equal(list[0].unpaid, false);
    assert.match(r.summary, /0 yeni/);
  });

  test("yeniden denetlenen eski fatura tedarikçisinin adını alır; Paraşüt tedarikçi include'unu reddederse ad kalır, fatura yine denetlenir", async () => {
    // Pencerenin dışında kalmış, ödenmemiş, adı okunamadan yazılmış iki fatura
    for (const id of ["301", "302"]) {
      fake.bills.set(id, bill(id, { date: daysAgo(100) }));
      await db.insert(s.invoices).values({ date: daysAgo(100), supplier: "Paraşüt tedarikçisi", category: "Hammadde & İçecek", amount: 1000, vat: 100, payable: 1100, unpaid: true, source: "parasut", origin: "parasut", externalId: id, invoiceNo: `SUT2026${id.padStart(9, "0")}` });
    }
    await db.insert(s.integrationState).values({ key: "parasut.cursor", value: { lastIssueDate: daysAgo(3) } });
    fake.strictSupplier = true;
    fake.rejectSupplierInclude = true;
    Object.assign(fake.bills.get("301")!, { amount: 900, vat: 90 });
    await run();
    const durum = async () => (await rows()).map((x) => [x.externalId, x.supplier, x.payable]);
    assert.deepEqual(await durum(), [["301", "Paraşüt tedarikçisi", 990], ["302", "Paraşüt tedarikçisi", 1100]]);
    assert.equal(fake.tedarikciReddi, 1, "reddedilen include bir kez sorulur");
    fake.rejectSupplierInclude = false;
    await run();
    assert.deepEqual((await durum()).map(([, ad]) => String(ad).toLocaleUpperCase("tr")), [SUTAS.name, SUTAS.name]);
  });

  test("iptal edilen gider faturası: e-faturası varsa kayıt kalır, yoksa kalkar", async () => {
    const id = await linkedAndPaid();
    fake.bills.set("103", bill("103", { invoiceNo: "SUT2026000000103", amount: 500, vat: 50 }));
    await run();
    assert.equal((await rows()).length, 2);
    fake.bills.get("101")!.itemType = "cancelled";
    fake.bills.get("103")!.itemType = "cancelled";
    await run();
    const list = await rows();
    assert.deepEqual(
      list.map((x) => x.id),
      [id],
      "e-faturasız iptal kalktı",
    );
    assert.equal(list[0].externalId, null);
    assert.equal(list[0].unpaid, false);
  });

  /** Elle girilmiş fatura (pencereden yazılmış gibi) */
  async function manual(p: Partial<typeof s.invoices.$inferInsert> & { invoiceNo: string; payable: number }) {
    const [r] = await db
      .insert(s.invoices)
      .values({ date: daysAgo(5), supplier: "Sütaş", category: "Hammadde & İçecek", amount: p.payable / 1.1, unpaid: false, paidAt: daysAgo(5), source: "manual", origin: "manual", ...p })
      .returning();
    return r;
  }

  test("FC-02: elle kaydın bağlı e-faturası reddedilince kayıt Paraşüt'ten çözülür: kaynağı elle, tutarı düzeltilebilir ve kalır", async () => {
    const invoices = await import("../src/server/actions/invoices");
    const { isParasutLinked } = await import("../src/app/panel/faturalar/rules");
    const m = await manual({ invoiceNo: "SUT2026000000801", payable: 1000 });
    fake.eInvoices.set("801", eInvoice("801", { net: 1100, vat: 100 }));
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.source, r.eInvoiceId, r.payable], [m.id, "parasut", "801", 1100], "e-faturaya bağlandı, tutarı e-faturanın");
    fake.eInvoices.get("801")!.responseType = "rejected";
    await run();
    [r] = await rows();
    assert.deepEqual([r.source, r.origin, r.eInvoiceId, r.externalId], ["manual", "manual", null, null]);
    assert.equal(isParasutLinked(r), false, "pencere tarih ve tutarları kilitlemez");
    assert.match(r.note ?? "", /Paraşüt'te e-fatura reddedildi — kontrol edin/);
    // Kullanıcı eski tutara döner: yazılır, Paraşüt'teki değer diye geri alınmaz; sonraki eşitleme de dokunmaz
    const saved = await invoices.saveInvoice({ id: r.id, date: r.date, supplier: r.supplier, description: r.description, invoiceNo: r.invoiceNo, category: r.category, amount: 909.09, discount: 0, payable: 1000, unpaid: false, note: r.note });
    assert.ok(saved.ok, saved.ok ? "" : saved.error);
    assert.deepEqual([saved.data.kept, saved.data.message], [[], null]);
    await run();
    [r] = await rows();
    assert.deepEqual([r.payable, r.source], [1000, "manual"]);
  });

  test("FC-02: tek seferlik onarım (0064) yalnız hiçbir Paraşüt belgesine bağlı olmayan elle / içe aktarılmış kaydın kaynağını geri döndürür", async () => {
    const broken = await manual({ invoiceNo: "A1", payable: 100, source: "parasut" });
    const excel = await manual({ invoiceNo: "A2", payable: 200, source: "parasut", origin: "excel" });
    const linked = await manual({ invoiceNo: "A3", payable: 300, source: "parasut", eInvoiceId: "77" });
    const bill = await manual({ invoiceNo: "A4", payable: 400, source: "parasut", externalId: "88" });
    const own = await manual({ invoiceNo: "A5", payable: 500, source: "parasut", origin: "parasut", eInvoiceId: "99" });
    const { readFileSync } = await import("node:fs");
    await db.execute(sql.raw(readFileSync("drizzle/0064_fatura_kaynagi_onarimi.sql", "utf8")));
    const by = new Map((await rows()).map((x) => [x.id, x.source]));
    assert.deepEqual(
      [broken, excel, linked, bill, own].map((x) => by.get(x.id)),
      ["manual", "excel", "parasut", "parasut", "parasut"],
    );
  });

  test("FC-03: GİB portalı numarası başka tedarikçinin elle faturasına bağlanmaz; gider faturası da e-fatura da yeni kayıt açılır", async () => {
    const ahmet = await manual({ supplier: "Ahmet Usta", invoiceNo: "GIB2026000000012", payable: 500, category: "Hizmet", note: "kombi bakımı" });
    const hasan = await manual({ supplier: "Hasan Elektrik", invoiceNo: "GIB2026000000007", payable: 300, date: daysAgo(8), category: "Hizmet" });
    const MEHMET: FakeContact = { id: "c5", name: "MEHMET TESİSAT", accountType: "supplier", taxNumber: "12345678950" };
    fake.bills.set("901", bill("901", { contact: MEHMET, invoiceNo: "GIB2026000000012", amount: 800, vat: 160, lines: [] }));
    fake.eInvoices.set("777", eInvoice("777", { date: daysAgo(5), invoiceNo: "GIB2026000000007", contactName: "VELİ BOYA SAN.", fromVkn: "1234567808", net: 300, vat: 50 }));
    await run();
    const list = await rows();
    assert.equal(list.length, 4, "iki yeni kayıt");
    const byId = new Map(list.map((x) => [x.id, x]));
    assert.deepEqual([byId.get(ahmet.id)!.payable, byId.get(ahmet.id)!.externalId, byId.get(ahmet.id)!.supplierTaxNumber, byId.get(ahmet.id)!.note], [500, null, null, "kombi bakımı"]);
    assert.deepEqual([byId.get(hasan.id)!.payable, byId.get(hasan.id)!.eInvoiceId], [300, null]);
    const mehmet = list.find((x) => x.externalId === "901")!;
    assert.deepEqual([mehmet.supplier, mehmet.payable, mehmet.unpaid], ["MEHMET TESİSAT", 960, true], "Mehmet'in ödenmemiş faturası açıldı");
    const veli = list.find((x) => x.eInvoiceId === "777")!;
    assert.equal(veli.unpaid, true, "Veli'nin e-faturası ayrı kayıt");
    // İkisi de aynı numaralı elle kaydı söyler, kontrol bekler (aynı fatura olabilir)
    assert.deepEqual([mehmet.needsReview, veli.needsReview], [true, true]);
    assert.match(mehmet.note ?? "", /aynı numaralı elle girilmiş fatura var \(Ahmet Usta, /);
    assert.match(veli.note ?? "", /aynı numaralı elle girilmiş fatura var \(Hasan Elektrik, /);
  });

  test("FC-03: aynı tedarikçinin GİB numaralı elle faturası Paraşüt faturasına bağlanır (adı farklı yazılmış olsa da)", async () => {
    const m = await manual({ supplier: "Ahmet Usta", invoiceNo: "GIB2026000000012", payable: 960, category: "Hizmet" });
    const AHMET: FakeContact = { id: "c6", name: "AHMET USTA TESİSAT", accountType: "supplier", taxNumber: "12345678950" };
    fake.bills.set("902", bill("902", { contact: AHMET, invoiceNo: "GIB2026000000012", amount: 800, vat: 160, lines: [] }));
    const r = await run();
    assert.match(r.summary, /0 yeni/);
    const [row] = await rows();
    assert.deepEqual([row.id, row.externalId, row.supplier], [m.id, "902", "Ahmet Usta"]);
  });

  test("FC-03: adı hiç tutmayan aynı usta Tedarikçiler kartıyla tanınır (diğer ad ya da vergi no); kartsızsa yeni kayıt kontrol bekler", async () => {
    const YILMAZ: FakeContact = { id: "c7", name: "AHMET YILMAZ", accountType: "supplier", taxNumber: "12345678950" };
    // Kartsız: tedarikçi tutmadı, yeni kayıt açılır ama elle girilmiş aynı numaralı kaydı söyler
    const m = await manual({ supplier: "Ahmet Usta", invoiceNo: "GIB2026000000012", payable: 960, category: "Hizmet", date: daysAgo(5) });
    fake.bills.set("903", bill("903", { contact: YILMAZ, invoiceNo: "GIB2026000000012", amount: 800, vat: 160, lines: [] }));
    await run();
    let list = await rows();
    assert.equal(list.length, 2);
    const copy = list.find((x) => x.externalId === "903")!;
    assert.equal(copy.needsReview, true);
    assert.match(copy.note ?? "", /aynı numaralı elle girilmiş fatura var \(Ahmet Usta, \d{2}\.\d{2}\.\d{4}\); aynı faturaysa birini silin/);
    // Kart yalnız vergi nosunu taşıyor (diğer ad yok): Paraşüt faturası elle kayda bağlanır, ikinci kayıt açılmaz
    await db.delete(s.invoices).where(eq(s.invoices.id, copy.id));
    const [card] = await db.insert(s.suppliers).values({ name: "Ahmet Usta", key: "ahmet usta", taxNumber: "12345678950" }).returning();
    try {
      await run();
      list = await rows();
      assert.deepEqual(
        list.map((x) => [x.id, x.externalId, x.supplier, x.unpaid]),
        [[m.id, "903", "Ahmet Usta", false]],
      );
      // Vergi nosu Paraşüt'te yok, kart Paraşüt'teki adı diğer ad olarak taşıyor: yine bağlanır
      const m2 = await manual({ supplier: "Ahmet Usta", invoiceNo: "GIB2026000000013", payable: 480, category: "Hizmet", date: daysAgo(4) });
      await db.update(s.suppliers).set({ taxNumber: null, aliases: ["AHMET YILMAZ"] }).where(eq(s.suppliers.id, card.id));
      fake.bills.set("904", bill("904", { contact: { ...YILMAZ, id: "c8", taxNumber: null }, invoiceNo: "GIB2026000000013", amount: 400, vat: 80, date: daysAgo(4), lines: [] }));
      await run();
      list = await rows();
      assert.equal(list.length, 2, "yeni kayıt açılmadı");
      assert.equal(list.find((x) => x.id === m2.id)?.externalId, "904");
    } finally {
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("FC-05: kuru gelmeyen döviz faturası kontrol bekler, notu söyler; onaylanınca sonraki eşitleme yeniden kontrole almaz", async () => {
    fake.bills.set("950", bill("950", { currency: "USD", amount: 100, vat: 20, lines: [] }));
    fake.bills.set("951", bill("951", { currency: "USD", exchangeRate: "34.5", amount: 100, vat: 20, lines: [] }));
    await run();
    const list = await rows();
    const noRate = list.find((x) => x.externalId === "950")!;
    assert.equal(noRate.needsReview, true);
    assert.match(noRate.note ?? "", /USD faturası: döviz kuru okunamadı, tutarı kontrol edin/);
    const withRate = list.find((x) => x.externalId === "951")!;
    assert.equal(withRate.payable, 4140);
    assert.doesNotMatch(withRate.note ?? "", /döviz kuru/);
    // Elle girilmiş kayda bağlanan kursuz döviz faturası da bir kez kontrole düşer
    await db.update(s.invoices).set({ needsReview: false }).where(eq(s.invoices.id, noRate.id));
    const m = await manual({ invoiceNo: "SUT2026000000952", payable: 120 });
    fake.bills.set("952", bill("952", { currency: "EUR", amount: 100, vat: 20, lines: [] }));
    await run();
    const linked = (await rows()).find((x) => x.id === m.id)!;
    assert.deepEqual([linked.externalId, linked.needsReview], ["952", true]);
    assert.match(linked.note ?? "", /EUR faturası: döviz kuru okunamadı/);
    assert.equal((await rows()).find((x) => x.id === noRate.id)!.needsReview, false, "onaylanan yeniden kontrole düşmez");
  });

  test("FC-X1: elle kayıt yalnız tarihi farklı e-faturaya bağlanınca not tarihin değiştiğini söyler", async () => {
    const m = await manual({ invoiceNo: "SUT2026000000555", payable: 1100, date: daysAgo(6) });
    fake.eInvoices.set("555", eInvoice("555", { date: daysAgo(4), net: 1100, vat: 100 }));
    await run();
    const [r] = await rows();
    assert.deepEqual([r.id, r.date, r.payable, r.needsReview], [m.id, daysAgo(4), 1100, true]);
    const [y, mo, d] = daysAgo(6).split("-");
    assert.equal(r.note, `tarih e-faturaya göre güncellendi (önce ${d}.${mo}.${y})`);
  });

  test("sitenin satış iadesi ve gelen iade e-faturası gider sayılmaz; tedarikçiye iade listelenir", async () => {
    // Eski davranışla gider olarak alınmış satış iadesi ve gelen iade e-faturası (kaldırılmalı)
    await db.insert(s.invoices).values([
      { date: daysAgo(3), supplier: "Ayşe Yılmaz", category: "Diğer", amount: -1000, vat: -200, payable: -1200, source: "parasut", origin: "parasut", externalId: "201" },
      { date: daysAgo(4), supplier: "ÖRNEK GIDA A.Ş.", category: "Diğer", amount: -500, vat: -100, payable: -600, source: "parasut", origin: "parasut", eInvoiceId: "802" },
    ]);
    fake.bills.set("201", bill("201", { itemType: "refund", contact: CUSTOMER, date: daysAgo(3), invoiceNo: null, lines: [{ ...milk("201"), name: "Mağaza ürünü (KDV %20)", code: "LAF-MAGAZA-20" }] }));
    fake.eInvoices.set("802", eInvoice("802", { type: "IADE", date: daysAgo(4), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: "1234567891", net: 600 }));
    fake.eInvoices.set("803", eInvoice("803", { direction: "outbound", type: "IADE", date: daysAgo(2), contactName: "SÜTAŞ A.Ş.", fromVkn: null, toVkn: SUTAS.taxNumber, net: 2200, vat: 200 }));
    const r = await run();
    assert.deepEqual(await rows(), [], "iki eski kayıt kalktı, yenisi açılmadı");
    assert.match(r.summary, /2 satış iadesi gider sayılmadı/);
    assert.match(r.summary, /1 tedarikçiye iade panele girmedi/);
    const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
    const log = state.value as { sales: { id: string; supplier?: string }[]; supplier: { id: string; supplier?: string; taxNumber?: string; amount: number }[] };
    assert.deepEqual(log.sales.map((e) => e.id).sort(), ["201", "ei:802"]);
    assert.ok(log.sales.every((e) => !("supplier" in e)), "müşterinin adı saklanmaz");
    assert.deepEqual(log.supplier.map((e) => [e.id, e.supplier, e.taxNumber, e.amount]), [["ei:803", "SÜTAŞ A.Ş.", "7810030532", 2200]]);
    // Ertesi gün aynı iadeler yeniden yazılmaz
    const again = await run();
    assert.doesNotMatch(again.summary, /iade/);
  });

  /** Faturaların ayını kapatır (Ayarlar › Dönem kapanışı); `at` kapanış anı: bundan önce açılan kayıt ayın rakamındadır */
  async function closeMonth(month: string, at: Date) {
    const value = { months: { [month]: { at: at.toISOString(), by: "Test" } } };
    await db.insert(s.integrationState).values({ key: "donem.kapali", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  }
  const KEPT = /dönemi kapalı olduğu için panelde silinmedi, ayın rakamı değişmedi/;
  const keptLogs = () => db.select().from(s.activityLog).where(eq(s.activityLog.action, "Sistem · Kapalı aydaki fatura korundu"));

  test("kapalı ay: Paraşüt'te iptal edilen, silinen ya da satış iadesi çıkan fatura silinmez, not düşülür; ay açılınca kalkar", async () => {
    const day = daysAgo(3);
    fake.bills.set("103", bill("103", { date: day, invoiceNo: "SUT2026000000103", amount: 500, vat: 50 }));
    fake.bills.set("104", bill("104", { date: day, invoiceNo: "SUT2026000000104", amount: 700, vat: 70 }));
    await run();
    await db.insert(s.invoices).values([
      { date: day, supplier: "Ayşe Yılmaz", category: "Diğer", amount: -1000, vat: -200, payable: -1200, source: "parasut", origin: "parasut", externalId: "201" },
      { date: day, supplier: "ÖRNEK GIDA A.Ş.", category: "Diğer", amount: -500, vat: -100, payable: -600, source: "parasut", origin: "parasut", eInvoiceId: "802" },
    ]);
    // Kapanış kayıtlardan sonra: dördü de ayın rakamında
    await closeMonth(day.slice(0, 7), new Date(Date.now() + 3_600_000));
    const before = await rows();
    assert.equal(before.length, 4);
    fake.bills.get("103")!.itemType = "cancelled";
    fake.bills.delete("104");
    fake.bills.set("201", bill("201", { itemType: "refund", contact: CUSTOMER, date: day, invoiceNo: null, lines: [{ ...milk("201"), name: "Mağaza ürünü (KDV %20)", code: "LAF-MAGAZA-20" }] }));
    fake.eInvoices.set("802", eInvoice("802", { type: "IADE", date: day, contactName: "ÖRNEK GIDA A.Ş.", fromVkn: "1234567891", net: 600 }));
    await run();
    const kept = await rows();
    assert.deepEqual(
      kept.map((x) => [x.id, x.payable, x.externalId]),
      before.map((x) => [x.id, x.payable, x.externalId]),
      "kapalı ayın kayıtları silinmedi, tutarları ve Paraşüt bağları yerinde",
    );
    for (const r of kept) {
      assert.match(r.note ?? "", KEPT, `${r.supplier}: not düşüldü`);
      assert.equal(r.needsReview, true);
    }
    assert.match(kept.find((x) => x.externalId === "103")!.note!, /Paraşüt'te iptal edildi/);
    assert.match(kept.find((x) => x.externalId === "104")!.note!, /Paraşüt'te silindi/);
    assert.match(kept.find((x) => x.externalId === "201")!.note!, /satış iadesi/);
    assert.equal((await keptLogs()).length, 4, "işlem geçmişine birer kez yazıldı");
    // Sonraki eşitleme notu ve işlem geçmişini çoğaltmaz
    await run();
    for (const r of await rows()) assert.equal((r.note ?? "").split("dönemi kapalı").length, 2, "not bir kez");
    assert.equal((await keptLogs()).length, 4);
    // Ay yeniden açılınca eşitleme kayıtları kaldırır
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    await run();
    assert.deepEqual(await rows(), [], "ay açıkken dördü de kalktı");
  });

  test("kapalı ay: kapanıştan sonra düşmüş, karar bekleyen kayıt hesapta değil; Paraşüt'te kalkınca eşitleme kaldırır", async () => {
    const day = daysAgo(3);
    await closeMonth(day.slice(0, 7), new Date(Date.now() - 3_600_000));
    await db.insert(s.invoices).values({ date: day, supplier: "Ayşe Yılmaz", category: "Diğer", amount: -1000, vat: -200, payable: -1200, source: "parasut", origin: "parasut", externalId: "201" });
    fake.bills.set("201", bill("201", { itemType: "refund", contact: CUSTOMER, date: day, invoiceNo: null, lines: [{ ...milk("201"), name: "Mağaza ürünü (KDV %20)", code: "LAF-MAGAZA-20" }] }));
    await run();
    assert.deepEqual(await rows(), []);
    assert.equal((await keptLogs()).length, 0);
  });

  test("kapalı ay: fiyat önerisi beklerken ay kapanır, önerinin faturası Paraşüt'te silinir: eşitleme faturayı siler, kapalı ayın alınanı geri gelir", async () => {
    const today = daysAgo(0);
    const closed = oncekiAyinSonGunu(today);
    fake.bills.set("102", bill("102", { date: today }));
    await run();
    const [b] = await rows();
    const [line] = await db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, b.id));
    const [ing] = await db.insert(s.ingredients).values({ name: "Süt (kapalı ay önerisi testi)", category: "Süt", unit: "ml", packagePrice: 100, packageSize: 1000, countUnit: "LT" }).returning({ id: s.ingredients.id });
    const quantities = async () => Object.fromEntries((await db.select().from(s.purchaseQuantities).where(eq(s.purchaseQuantities.ingredientId, ing.id))).map((r) => [r.month, r.qty]));
    try {
      await db.insert(s.parasutProductLinks).values({ productKey: line.productKey, productName: "Süt 1 L", ingredientId: ing.id, factor: 1000, updatePrice: true });
      // Kapanacak ayda elle girilmiş, aynı ürünün 2 adetlik faturası (Paraşüt'e bağlı değil; eşitleme dokunmaz)
      const [a] = await db
        .insert(s.invoices)
        .values({ date: closed, supplier: "Sütaş", category: "Hammadde & İçecek", amount: 200, vat: 0, payable: 200, unpaid: false, source: "manual", origin: "manual" })
        .returning();
      await db.insert(s.parasutBillLines).values({ invoiceId: a.id, externalId: "elle-1", productKey: line.productKey, productName: "Süt 1 L", quantity: 2, unit: "Adet", unitPrice: 100, netTotal: 200 });
      await db.insert(s.ingredientPriceHolds).values({ ingredientId: ing.id, invoiceId: b.id, productKey: line.productKey, productName: "Süt 1 L", factor: 1000, quantity: 10, unit: "Adet", netTotal: 1000, invoiceDate: today, supplier: b.supplier, packagePrice: 1000, packageSize: 1000, prevPackagePrice: 100, prevPackageSize: 1000 });
      await sync.recomputePurchaseQuantities();
      await closeMonth(closed.slice(0, 7), new Date(Date.now() + 3_600_000));
      await sync.recomputePurchaseQuantities();
      assert.deepEqual(await quantities(), {}, "öneri beklerken bağlantının kalemleri hiçbir ayda sayılmaz");
      fake.bills.delete("102");
      await run();
      assert.equal((await rows()).some((r) => r.id === b.id), false, "Paraşüt'te silinen fatura panelden de silindi");
      assert.equal((await db.select().from(s.ingredientPriceHolds)).length, 0, "öneri faturasıyla kalktı");
      assert.deepEqual(await quantities(), { [closed.slice(0, 7)]: 2000 }, "kapalı ayın alınanı geri geldi");
    } finally {
      await db.delete(s.parasutBillLines);
      await db.delete(s.parasutProductLinks);
      await db.delete(s.purchaseQuantities);
      await db.delete(s.ingredients).where(eq(s.ingredients.id, ing.id));
    }
  });

  test("kapalı ay: e-faturalı gider faturası Paraşüt'te silinir ya da iptal edilir: kayıt kalır, silme öğüdü yok; ay açılınca yalnız bağ çözülür", async () => {
    const day = daysAgo(3);
    // İki gelen e-fatura, ikisi de Paraşüt'e içeri alınmış (gider faturası + e-fatura aynı kayıtta)
    fake.eInvoices.set("801", eInvoice("801", { date: day }));
    fake.eInvoices.set("805", eInvoice("805", { date: day, invoiceNo: "SUT2026000000805" }));
    await run();
    fake.bills.set("101", bill("101", { date: day, eInvoiceId: "801" }));
    fake.bills.set("105", bill("105", { date: day, eInvoiceId: "805", invoiceNo: "SUT2026000000805" }));
    fake.eInvoices.get("801")!.importedBillId = "101";
    fake.eInvoices.get("805")!.importedBillId = "105";
    await run();
    const byBill = async () => (await rows()).sort((a, b) => (a.externalId ?? "").localeCompare(b.externalId ?? "") || (a.eInvoiceId ?? "").localeCompare(b.eInvoiceId ?? ""));
    const before = await byBill();
    assert.deepEqual(
      before.map((x) => [x.externalId, x.eInvoiceId]),
      [
        ["101", "801"],
        ["105", "805"],
      ],
    );
    const lines = () => db.select().from(s.parasutBillLines).orderBy(s.parasutBillLines.id);
    const linesBefore = await lines();
    assert.ok(linesBefore.length > 0);
    await closeMonth(day.slice(0, 7), new Date(Date.now() + 3_600_000));
    // 101 Paraşüt'te silinir (e-fatura içeri alınmamış hâline döner), 105 iptal edilir
    fake.bills.delete("101");
    delete fake.eInvoices.get("801")!.importedBillId;
    fake.bills.get("105")!.itemType = "cancelled";
    await run();
    const kept = await byBill();
    assert.deepEqual(
      kept.map((x) => [x.id, x.payable, x.externalId, x.eInvoiceId, x.unpaid, x.needsReview]),
      before.map((x) => [x.id, x.payable, x.externalId, x.eInvoiceId, x.unpaid, x.needsReview]),
      "kayıtlar, tutarları, bağları, ödeme durumu yerinde; kontrol istenmez (geçerli borç)",
    );
    assert.deepEqual(await lines(), linesBefore, "kalemlere dokunulmadı");
    const n101 = kept.find((x) => x.externalId === "101")!.note ?? "";
    const n105 = kept.find((x) => x.externalId === "105")!.note ?? "";
    assert.match(n101, /Paraşüt'te gider faturası silindi; e-fatura duruyor, kayıt kalıyor\. .+ dönemi kapalı olduğu için Paraşüt bağına ve kalemlere dokunulmadı/);
    assert.match(n105, /Paraşüt'te gider faturası iptal edildi; e-fatura duruyor, kayıt kalıyor/);
    for (const n of [n101, n105]) assert.doesNotMatch(n, /silinmedi|kaydı silin|ödemeyin/, "geçerli bir gideri sildirmeyi öğütlemez");
    assert.equal((await keptLogs()).length, 2);
    // Sonraki eşitleme notu ve işlem geçmişini çoğaltmaz
    await run();
    for (const r of await rows()) assert.equal((r.note ?? "").split("e-fatura duruyor").length, 2, "not bir kez");
    assert.equal((await keptLogs()).length, 2);
    // Ay yeniden açılınca kayıtlar silinmez: yalnız gider faturasının bağı çözülür (ay açıkkenki davranış)
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    await run();
    const open = (await rows()).sort((a, b) => (a.eInvoiceId ?? "").localeCompare(b.eInvoiceId ?? ""));
    assert.deepEqual(
      open.map((x) => [x.id, x.externalId, x.eInvoiceId, x.payable]),
      before.map((x) => [x.id, null, x.eInvoiceId, x.payable]),
    );
  });

  test("kapalı ay: elle girilmiş kaydın Paraşüt faturası iptal edilir: yalnız 'kontrol edin' yazılır, bağ ay açılınca çözülür", async () => {
    const day = daysAgo(3);
    const m = await manual({ date: day, invoiceNo: "SUT2026000000106", payable: 1100, source: "parasut", externalId: "106" });
    await closeMonth(day.slice(0, 7), new Date(Date.now() + 3_600_000));
    fake.bills.set("106", bill("106", { date: day, itemType: "cancelled" }));
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.externalId, r.source, r.payable], [m.id, "106", "parasut", 1100], "kapalı ayda bağ ve tutar yerinde");
    assert.match(r.note ?? "", /Paraşüt'te iptal edildi — kontrol edin \(.+ dönemi kapalı olduğu için Paraşüt bağına ve kalemlere dokunulmadı\)/);
    assert.doesNotMatch(r.note ?? "", /kaydı silin/);
    assert.equal(r.needsReview, true);
    await run();
    [r] = await rows();
    assert.equal((r.note ?? "").split("kontrol edin").length, 2, "not bir kez");
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    await run();
    [r] = await rows();
    assert.deepEqual([r.id, r.externalId, r.source], [m.id, null, "manual"], "ay açıkken elle kayıt silinmez, bağı çözülür");
  });

  test("kapalı ay: 'Bu aya al' kararı verilmiş kayıt açık ayda sayılır, kalkar; 'Kapalı aya işle' kararı verilmiş kayıt korunur", async () => {
    // 40 gün önce her zaman bugünden önceki bir ayda; karar günü bugün (açık ay)
    const day = daysAgo(40);
    await closeMonth(day.slice(0, 7), new Date(Date.now() - 3_600_000));
    // İkisi de kapanıştan sonra açıldı (kapalı döneme düştü), yönetici karar verdi
    await db.insert(s.invoices).values([
      { date: day, periodDate: daysAgo(0), supplier: "Sütaş", category: "Diğer", amount: -1000, vat: -100, payable: 1100, source: "parasut", origin: "parasut", externalId: "107" },
      { date: day, periodDate: day, supplier: "Sütaş", category: "Diğer", amount: -1000, vat: -100, payable: 1100, source: "parasut", origin: "parasut", externalId: "108" },
    ]);
    fake.bills.set("107", bill("107", { date: day, itemType: "cancelled" }));
    fake.bills.set("108", bill("108", { date: day, itemType: "cancelled" }));
    await run();
    const list = await rows();
    assert.deepEqual(
      list.map((x) => x.externalId),
      ["108"],
      "açık aya alınan kalktı, kapalı aya işlenen kaldı",
    );
    assert.match(list[0].note ?? "", KEPT);
    assert.equal((await keptLogs()).length, 1);
  });

  // Sahibin kararı: kapalı ayda sayılan faturanın Paraşüt'teki değişikliği kilitlenir, onaya düşer
  const WAITS = /dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor, kayıt ve ayın rakamı değişmedi/;
  const APPLIED = "Paraşüt'te bekleyen değişiklik yazıldı";
  const count = (text: string | null, part: string) => (text ?? "").split(part).length - 1;
  const linesOf = async (invoiceId: number) =>
    (await db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, invoiceId))).map((l) => [l.productKey, l.quantity, l.unitPrice, l.netTotal]);
  const trDay = (d: string) => d.split("-").reverse().join(".");

  test("kapalı ay: Paraşüt'te tutarı ve kalemleri değişen fatura yazılmaz, bekler; tekrar eşitleme çoğaltmaz; ay açılınca yazılır", async () => {
    const day = daysAgo(3);
    fake.bills.set("301", bill("301", { date: day }));
    await run();
    const [before] = await rows();
    const linesBefore = await linesOf(before.id);
    assert.equal(before.payable, 1100);
    await closeMonth(day.slice(0, 7), new Date(Date.now() + 3_600_000));
    // Paraşüt'te tutar ve kalem değişti, fatura da ödendi
    Object.assign(fake.bills.get("301")!, { amount: 1200, vat: 120, unpaid: false, lines: [{ ...milk("301"), qty: 12 }] });
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.date, r.amount, r.vat, r.payable], [before.id, before.date, before.amount, before.vat, before.payable], "tarih ve tutarlar yerinde");
    assert.deepEqual(await linesOf(r.id), linesBefore, "kalemler yerinde");
    assert.equal(r.parasutUnpaid, false, "Paraşüt'ün ödeme ipucu kapalı ayda da yazılır");
    assert.equal(r.externalId, "301");
    assert.match(r.note ?? "", WAITS);
    assert.match(r.note ?? "", /Paraşüt'te değişti \(tutar 1\.100,00\s₺ → 1\.320,00\s₺, KDV 100,00\s₺ → 120,00\s₺, kalemler: çıkan Süt 1 L 10 Adet × 100,00\s₺ %10 KDV, giren Süt 1 L 12 Adet × 100,00\s₺ %10 KDV\)/);
    assert.equal(r.needsReview, true, "kontrol bekler");
    assert.equal((await keptLogs()).length, 1, "işlem geçmişine yazıldı");
    // Kontrol edildi (onaylandı); sonraki eşitlemeler notu, kontrolü ve işlem geçmişini çoğaltmaz
    await db.update(s.invoices).set({ needsReview: false }).where(eq(s.invoices.id, r.id));
    await run();
    await run();
    [r] = await rows();
    assert.equal(count(r.note, "değişiklik bekliyor"), 1, "not bir kez");
    assert.equal(r.needsReview, false, "aynı değişiklik yeniden kontrole düşmez");
    assert.equal((await keptLogs()).length, 1);
    assert.equal(r.payable, 1100);
    // Ay yeniden açılınca sonraki eşitleme değişikliği yazar; not yazıldığını söyler (bir kez)
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    await run();
    await run();
    [r] = await rows();
    assert.deepEqual([r.amount, r.vat, r.payable], [1200, 120, 1320]);
    assert.deepEqual(
      (await linesOf(r.id)).map((l) => l[1]),
      [12],
    );
    assert.equal(count(r.note, APPLIED), 1);
  });

  test("kapalı ay: Paraşüt'te kapalı aya giren de kapalı aydan çıkan da tarih bekler; ay açılınca yazılır", async () => {
    const open = daysAgo(3);
    const closed = daysAgo(40);
    fake.bills.set("302", bill("302", { date: open }));
    fake.bills.set("303", bill("303", { date: closed, invoiceNo: "SUT2026000000303" }));
    await run();
    await closeMonth(closed.slice(0, 7), new Date(Date.now() + 3_600_000));
    // 302 açık aydan kapalı aya, 303 kapalı aydan açık aya taşındı
    fake.bills.get("302")!.date = closed;
    fake.bills.get("303")!.date = open;
    await run();
    const byExt = async (id: string) => (await rows()).find((x) => x.externalId === id)!;
    let into = await byExt("302");
    let out = await byExt("303");
    assert.equal(into.date, open, "kapalı aya giren tarih yazılmadı");
    assert.equal(out.date, closed, "kapalı aydan çıkan tarih yazılmadı");
    assert.match(into.note ?? "", WAITS);
    assert.match(out.note ?? "", WAITS);
    assert.ok((into.note ?? "").includes(`tarih ${trDay(open)} → ${trDay(closed)}`), into.note ?? "");
    assert.ok((out.note ?? "").includes(`tarih ${trDay(closed)} → ${trDay(open)}`), out.note ?? "");
    assert.equal((await keptLogs()).length, 2);
    await run();
    assert.equal((await keptLogs()).length, 2, "tekrar eşitleme çoğaltmaz");
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    await run();
    into = await byExt("302");
    out = await byExt("303");
    assert.deepEqual([into.date, out.date], [closed, open], "ay açılınca tarihler yazıldı");
  });

  test("kapalı ay: açık aydaki fatura ve kapanıştan sonra düşmüş bekleyen kayıt her zamanki gibi güncellenir", async () => {
    const open = daysAgo(3);
    const closed = daysAgo(40);
    fake.bills.set("304", bill("304", { date: open }));
    await run();
    // Kapalı ay başka bir ay; 305 o aya kapanıştan sonra düştü (karar bekliyor, hiçbir hesapta değil)
    await closeMonth(closed.slice(0, 7), new Date(Date.now() - 3_600_000));
    fake.bills.set("305", bill("305", { date: closed, invoiceNo: "SUT2026000000305" }));
    await run();
    const before = await rows();
    fake.bills.get("304")!.amount = 1500;
    fake.bills.get("305")!.amount = 1500;
    await run();
    const after = await rows();
    assert.deepEqual(
      after.map((x) => [x.externalId, x.payable, x.note, x.needsReview]),
      before.map((x) => [x.externalId, 1600, x.note, x.needsReview]),
      "tutar yazıldı, not ve kontrol değişmedi",
    );
    assert.equal((await keptLogs()).length, 0);
  });

  const SETTLED = "kayıt Paraşüt'teki ile aynı, bekleyen değişiklik kalmadı";
  const reopen = () => db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
  const later = () => new Date(Date.now() + 3_600_000);
  /** Notun son sözü bekleyen değişiklik mi (sonrasında "yazıldı" ya da "kalmadı" yok) */
  const changeOpen = (note: string | null) => {
    const n = note ?? "";
    return n.lastIndexOf("değişiklik bekliyor") > Math.max(n.lastIndexOf(APPLIED), n.lastIndexOf(SETTLED));
  };

  test("kapalı ay: yalnız kalemleri değişen fatura bekler; ay açılınca yazılır, not yazıldığını söyler; yeniden kapanınca yeni değişiklik yine onaya düşer", async () => {
    const day = daysAgo(3);
    fake.bills.set("311", bill("311", { date: day }));
    await run();
    await closeMonth(day.slice(0, 7), later());
    fake.bills.get("311")!.lines = [{ ...milk("311"), qty: 20, price: 50 }];
    await run();
    let [r] = await rows();
    assert.deepEqual((await linesOf(r.id)).map((l) => [l[1], l[2]]), [[10, 100]], "kalemler yerinde");
    assert.match(r.note ?? "", /Paraşüt'te değişti \(kalemler: çıkan Süt 1 L 10 Adet × 100,00\s₺ %10 KDV, giren Süt 1 L 20 Adet × 50,00\s₺ %10 KDV\)/);
    assert.equal(r.needsReview, true);
    assert.equal((await keptLogs()).length, 1);
    await db.update(s.invoices).set({ needsReview: false }).where(eq(s.invoices.id, r.id));
    await run();
    assert.equal((await keptLogs()).length, 1, "aynı değişiklik çoğalmaz");
    // Ay açıldı: kalemler yazılır, not "yazıldı" der (yalnız kalem değişikliğinde de)
    await reopen();
    await run();
    [r] = await rows();
    assert.deepEqual((await linesOf(r.id)).map((l) => [l[1], l[2]]), [[20, 50]]);
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    // Ay yeniden kapandı, Paraşüt'te kalemler yine değişti: yazılmaz, yeniden onaya düşer
    await closeMonth(day.slice(0, 7), later());
    fake.bills.get("311")!.lines = [{ ...milk("311"), qty: 25, price: 40 }];
    await run();
    [r] = await rows();
    assert.deepEqual((await linesOf(r.id)).map((l) => [l[1], l[2]]), [[20, 50]], "kalemler yerinde");
    assert.equal(r.needsReview, true, "yeni değişiklik kontrole düştü");
    assert.equal((await keptLogs()).length, 2, "işlem geçmişine yazıldı");
    assert.equal(count(r.note, "değişiklik bekliyor"), 2);
    assert.match(r.note ?? "", /çıkan Süt 1 L 20 Adet × 50,00\s₺ %10 KDV, giren Süt 1 L 25 Adet × 40,00\s₺ %10 KDV\)/);
    assert.ok(changeOpen(r.note));
  });

  test("kapalı ay: tutar gidip gelince her bekleyen değişiklik onaya düşer; kalan borç eski tutara göre kalır", async () => {
    const day = daysAgo(3);
    fake.bills.set("312", bill("312", { date: day }));
    await run();
    const amounts = async () => (await rows()).map((x) => [x.payable, x.outstanding, x.needsReview])[0];
    const steps: [number, number, number, number][] = [
      [1200, 120, 1100, 1320],
      [1000, 100, 1320, 1100],
      [1200, 120, 1100, 1320],
    ];
    for (const [i, [net, vat, from, to]] of steps.entries()) {
      await closeMonth(day.slice(0, 7), later());
      Object.assign(fake.bills.get("312")!, { amount: net, vat });
      await run();
      assert.deepEqual(await amounts(), [from, from, true], `${i + 1}. değişiklik bekliyor, kalan borç eski tutarın`);
      assert.equal((await keptLogs()).length, i + 1, `${i + 1}. değişiklik işlem geçmişinde`);
      const [r] = await rows();
      assert.ok(changeOpen(r.note), `${i + 1}. değişiklik notta bekliyor`);
      await db.update(s.invoices).set({ needsReview: false }).where(eq(s.invoices.id, r.id));
      await reopen();
      await run();
      assert.deepEqual(await amounts(), [to, to, false], `${i + 1}. değişiklik ay açılınca yazıldı`);
      assert.equal(changeOpen((await rows())[0].note), false, `${i + 1}. değişiklik notta yazıldı`);
    }
  });

  test("kapalı ay: bekleyen değişiklik Paraşüt'te başka değere geçerse yeniden onaya düşer; geri alınırsa not bekleyen kalmadığını söyler", async () => {
    const day = daysAgo(3);
    fake.bills.set("313", bill("313", { date: day }));
    await run();
    await closeMonth(day.slice(0, 7), later());
    const to = async (net: number, vat: number) => {
      Object.assign(fake.bills.get("313")!, { amount: net, vat });
      await run();
      const [r] = await rows();
      await db.update(s.invoices).set({ needsReview: false }).where(eq(s.invoices.id, r.id));
      return r;
    };
    let r = await to(1200, 120);
    assert.equal(r.needsReview, true);
    r = await to(1300, 130);
    assert.equal(r.needsReview, true, "başka bir değer: yeniden kontrole düştü");
    assert.match(r.note ?? "", /tutar 1\.100,00\s₺ → 1\.430,00\s₺/);
    r = await to(1200, 120);
    assert.equal(r.needsReview, true, "önceki değere dönüş de yeni değişiklik (notun son bekleyeni 1.430 diyordu)");
    assert.equal((await keptLogs()).length, 3);
    r = await to(1200, 120);
    assert.equal(r.needsReview, false, "aynı değişiklik çoğalmaz");
    assert.equal((await keptLogs()).length, 3);
    // Paraşüt'te geri alındı: kayıt zaten aynı, not bekleyen değişiklik kalmadığını söyler
    r = await to(1000, 100);
    assert.equal(r.payable, 1100);
    assert.ok((r.note ?? "").endsWith(SETTLED), r.note ?? "");
    assert.equal(changeOpen(r.note), false);
    assert.equal((await keptLogs()).length, 3);
  });

  test("kapalı ay: yalnız KDV ve matrahı değişen fatura bekler; ay açılınca yazılır, not yazıldığını söyler", async () => {
    const day = daysAgo(3);
    fake.bills.set("314", bill("314", { date: day }));
    await run();
    await closeMonth(day.slice(0, 7), later());
    // Ödenecek aynı (1.100), KDV 100 → 120
    Object.assign(fake.bills.get("314")!, { amount: 980, vat: 120 });
    await run();
    let [r] = await rows();
    assert.deepEqual([r.payable, r.vat, r.amount], [1100, 100, 1000]);
    assert.match(r.note ?? "", /Paraşüt'te değişti \(KDV 100,00\s₺ → 120,00\s₺\)/);
    assert.equal(r.needsReview, true);
    await reopen();
    await run();
    [r] = await rows();
    assert.deepEqual([r.payable, r.vat, r.amount], [1100, 120, 980]);
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
  });

  test("kapalı ay: elle girilmiş kayıt Paraşüt faturasına bağlanır; kalemleri bekler, not bağlandığını söyler", async () => {
    const day = daysAgo(5);
    // Fatura penceresinden açılmış kayıt: KDV sütunu 0 (KDV = ödenecek − net, purchaseVat); Paraşüt'te KDV 100 yazıyor
    const m = await manual({ invoiceNo: "SUT2026000000315", payable: 1100, amount: 1000, date: day });
    assert.equal(m.vat, 0);
    await closeMonth(day.slice(0, 7), later());
    fake.bills.set("315", bill("315", { date: day }));
    await run();
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.externalId, r.payable], [m.id, "315", 1100], "bağ yazıldı, tutar aynı");
    assert.deepEqual(await linesOf(r.id), [], "kalemler bekliyor");
    assert.match(r.note ?? "", /Paraşüt'teki faturasına bağlandı, kayıttan farklı \(kalemler: giren Süt 1 L 10 Adet × 100,00\s₺ %10 KDV\)/);
    assert.doesNotMatch(r.note ?? "", /Paraşüt'te değişti/);
    assert.doesNotMatch(r.note ?? "", /KDV [\d.,]+\s₺ →/, "ayın KDV'si iki yanda da 100: değişmiş sayılmaz");
    assert.equal(count(r.note, "değişiklik bekliyor"), 1, "sonraki eşitleme çoğaltmaz");
    assert.equal((await keptLogs()).length, 1);
    await reopen();
    await run();
    [r] = await rows();
    assert.equal((await linesOf(r.id)).length, 1);
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
  });

  test("kapalı ay: elle kaydın tutarı farklı e-faturaya ilk bağlanışı bekler (bağ da); ay açılınca bağlanır, yazılır", async () => {
    const day = daysAgo(5);
    const m = await manual({ invoiceNo: "SUT2026000000816", payable: 1000, date: day });
    await closeMonth(day.slice(0, 7), later());
    fake.eInvoices.set("816", eInvoice("816", { date: day, net: 1100, vat: 100 }));
    await run();
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.payable, r.needsReview], [m.id, null, 1000, true], "bağ ve tutar bekliyor, kontrolde");
    assert.match(r.note ?? "", /Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı \(tutar 1\.000,00\s₺ → 1\.100,00\s₺/);
    assert.equal(count(r.note, "değişiklik bekliyor"), 1, "sonraki eşitleme çoğaltmaz");
    assert.equal((await keptLogs()).length, 1);
    assert.equal((await rows()).length, 1, "e-faturadan yeni kayıt açılmadı");
    await reopen();
    await run();
    [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.payable], [m.id, "816", 1100]);
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
  });

  test("kapalı ay: gider faturası olmadan e-faturadan açılmış kaydın e-faturası değişirse yazılmaz, bekler; tekrar eşitleme çoğaltmaz; ay açılınca yazılır", async () => {
    const day = daysAgo(3);
    fake.eInvoices.set("830", eInvoice("830", { date: day, net: 1100, vat: 100 }));
    await run();
    let [r] = await rows();
    assert.deepEqual([r.eInvoiceId, r.externalId, r.origin, r.payable], ["830", null, "parasut", 1100], "e-faturadan açıldı");
    const readAt = r.ublReadAt;
    assert.ok(readAt, "kalemler okundu (belge yok)");
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.eInvoices.get("830")!, { net: 1320, vat: 120 });
    await run();
    await run();
    [r] = await rows();
    assert.deepEqual([r.payable, r.vat, r.needsReview], [1100, 100, true], "tutar yazılmadı, kontrol bekliyor");
    assert.match(r.note ?? "", /Paraşüt'te e-faturası değişti \(tutar 1\.100,00\s₺ → 1\.320,00\s₺, KDV 100,00\s₺ → 120,00\s₺\); .+ dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor/);
    assert.equal(count(r.note, "değişiklik bekliyor"), 1, "sonraki eşitleme çoğaltmaz");
    assert.equal(r.ublReadAt?.getTime(), readAt!.getTime(), "kalemler yeniden okunmadı");
    const logs = await keptLogs();
    assert.equal(logs.length, 1);
    assert.match(logs[0].detail ?? "", /Paraşüt'te e-faturası değişti \(tutar 1\.100,00\s₺ → 1\.320,00\s₺/);
    await reopen();
    await run();
    [r] = await rows();
    assert.deepEqual([r.payable, r.vat], [1320, 120], "ay açılınca yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    assert.doesNotMatch(r.note ?? "", /yazılması için/, "bekleyen söz kısaldı");
  });

  test("kapalı ay: e-faturadan açılmış kaydın e-faturası açık aydan kapalı aya kayarsa tarih bekler; değişiklik Paraşüt'te geri alınınca not bekleyen kalmadığını söyler", async () => {
    const day = daysAgo(3);
    const month = day.slice(0, 7);
    const [y, m] = month.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 10);
    fake.eInvoices.set("831", eInvoice("831", { date: day, net: 1100, vat: 100 }));
    await run();
    await closeMonth(prev.slice(0, 7), later());
    fake.eInvoices.get("831")!.date = prev;
    await run();
    let [r] = await rows();
    assert.deepEqual([r.date, r.payable, r.needsReview], [day, 1100, true], "kapalı aya giren tarih yazılmadı");
    assert.match(r.note ?? "", /Paraşüt'te e-faturası değişti \(tarih .+ → .+\); .+ dönemi kapalı/);
    fake.eInvoices.get("831")!.date = day;
    await run();
    [r] = await rows();
    assert.equal(r.date, day);
    assert.ok((r.note ?? "").endsWith(SETTLED), r.note ?? "");
    assert.equal((await keptLogs()).length, 1);
  });

  test("kapalı ay: e-faturadan açılmış kaydın açık aydaki e-fatura değişikliği her zamanki gibi yazılır, kalemler yeniden okunur", async () => {
    const day = daysAgo(3);
    const [y, m] = day.slice(0, 7).split("-").map(Number);
    await closeMonth(new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 7), later());
    fake.eInvoices.set("832", eInvoice("832", { date: day, net: 1100, vat: 100 }));
    await run();
    Object.assign(fake.eInvoices.get("832")!, { net: 1320, vat: 120 });
    await run();
    const [r] = await rows();
    assert.deepEqual([r.payable, r.vat], [1320, 120]);
    assert.doesNotMatch(r.note ?? "", /bekliyor/);
    assert.equal((await keptLogs()).length, 0);
  });

  test("kapalı ay: tevkifatlı e-faturaya bağlanan elle kaydın boş KDV'si yazılmaz, bekler (bağ kurulur); tekrar eşitleme çoğaltmaz; ay açılınca yazılır", async () => {
    const day = daysAgo(3);
    // Tevkifat 5/10: KDV hariç 1.000, KDV 200, tedarikçiye ödenecek 1.100; elle kayıtta KDV boş (ödenecek − net: 100)
    const m = await manual({ invoiceNo: "SUT2026000000840", payable: 1100, date: day });
    assert.ok(!(m.vat && m.vat > 0), "elle kaydın KDV'si boş");
    await closeMonth(day.slice(0, 7), later());
    fake.eInvoices.set("840", eInvoice("840", { type: "TEVKIFAT", date: day, net: 1100, vat: 200 }));
    await run();
    await run();
    let [r] = await rows();
    assert.equal(r.id, m.id);
    assert.equal(r.eInvoiceId, "840", "bağ kuruldu (tarih ve tutar aynı)");
    assert.ok(!(r.vat && r.vat > 0), "KDV yazılmadı");
    assert.equal(r.needsReview, true);
    assert.match(r.note ?? "", /Tevkifatlı e-faturasındaki KDV kayda yazılacak \(KDV 100,00\s₺ → 200,00\s₺\); .+ dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor/);
    assert.equal(count(r.note, "değişiklik bekliyor"), 1, "sonraki eşitleme çoğaltmaz");
    assert.doesNotMatch(r.note ?? "", /kalmadı/, "bağlanış bekleyen sözü sonuçlandırmaz");
    assert.equal((await keptLogs()).length, 1);
    await reopen();
    await run();
    [r] = await rows();
    assert.equal(r.vat, 200, "ay açılınca yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    await run();
    [r] = await rows();
    assert.ok((r.note ?? "").endsWith(APPLIED), "yeniden eşitleme notu değiştirmez");
  });

  // ---- kalem okuması ile eşitlemenin öbür bekleyen değişiklikleri aynı kayıtta (sahte Paraşüt imzalı belgeyi verir):
  // tek bekleyen söz yeri için çekişmezler, art arda eşitlemede not, kontrol ve işlem geçmişi yinelenmez

  const ublAsked = () => fake.requests.filter((r) => r.includes("signed_ubl")).length;
  const billLines = (id: number) => db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, id));
  /** Aynı eşitleme `n` kez: kayıt, notu ve işlem geçmişi her seferinde aynı kalmalı; sahibin "kontrol edildi"si de */
  async function runsKeep(n: number, id: number, logs: number) {
    await db.update(s.invoices).set({ needsReview: false }).where(eq(s.invoices.id, id));
    const [was] = await db.select().from(s.invoices).where(eq(s.invoices.id, id));
    for (let i = 0; i < n; i++) {
      const res = await run();
      const [now] = await db.select().from(s.invoices).where(eq(s.invoices.id, id));
      assert.equal(now.note, was.note, `${i + 1}. eşitleme notu değiştirmez`);
      assert.deepEqual([now.needsReview, now.ublReadAt, now.amount, now.vat, now.payable], [false, null, was.amount, was.vat, was.payable], `${i + 1}. eşitleme kaydı yeniden kontrole düşürmez`);
      assert.equal((await keptLogs()).length, logs, `${i + 1}. eşitleme işlem geçmişine yazmaz`);
      assert.match(res.summary, /· 0 güncellendi/, res.summary);
    }
  }

  test("kapalı ay: tevkifatlı e-faturaya bağlanan elle kaydın bekleyen KDV sözünü kalem okuması ezmez; art arda eşitlemede not, kontrol ve işlem geçmişi yinelenmez; ay açılınca KDV ve kalemler yazılır", async () => {
    const day = daysAgo(3);
    const m = await manual({ invoiceNo: "SUT2026000000850", payable: 1100, date: day });
    await closeMonth(day.slice(0, 7), later());
    fake.eInvoices.set("850", eInvoice("850", { type: "TEVKIFAT", date: day, net: 1100, vat: 200 }));
    fake.ubls.set("850", signedUbl({ type: "TEVKIFAT", vat: 200, payable: 1100, withholding: 100 }));
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.ublReadAt, r.needsReview], [m.id, "850", null, true]);
    assert.match(r.note ?? "", /^Tevkifatlı e-faturasındaki KDV kayda yazılacak \(KDV /);
    assert.doesNotMatch(r.note ?? "", /E-fatura belgesindeki kalemler/);
    assert.equal((await keptLogs()).length, 1, "işlem geçmişine bir kez");
    await runsKeep(3, m.id, 1);
    assert.equal(ublAsked(), 0, "kayıt beklerken belge istenmez");
    assert.equal((await billLines(m.id)).length, 0, "kapalı ayın kalemleri yazılmadı");
    await reopen();
    await run();
    [r] = await rows();
    assert.equal(r.vat, 200, "ay açılınca KDV yazıldı");
    assert.ok(r.ublReadAt, "kalemler okundu");
    assert.equal((await billLines(m.id)).length, 1);
    assert.ok((r.note ?? "").includes(APPLIED), r.note ?? "");
    assert.equal(count(r.note, "değişiklik bekliyor"), 1);
    assert.equal((await keptLogs()).length, 1);
    const settled = r.note;
    await run();
    [r] = await rows();
    assert.equal(r.note, settled, "yeniden eşitleme notu değiştirmez");
  });

  test("kapalı ay: e-faturadan açılmış kaydın bekleyen kalem okumasını eşitleme \"kalmadı\" diye sonuçlandırmaz; art arda eşitlemede not ve işlem geçmişi yinelenmez; ay açılınca kalemler yazılır", async () => {
    const day = daysAgo(3);
    fake.eInvoices.set("851", eInvoice("851", { date: day }));
    await run();
    let [r] = await rows();
    assert.ok(r.ublReadAt, "Paraşüt belgeyi vermedi: okunmuş sayıldı");
    // Belgesi yeniden okunacak kayıt (ör. geçici hatayla alınamamış), ayı bu arada kapandı
    await db.update(s.invoices).set({ ublReadAt: null }).where(eq(s.invoices.id, r.id));
    await closeMonth(day.slice(0, 7), later());
    fake.ubls.set("851", signedUbl({ vat: 100, payable: 1100 }));
    fake.requests = [];
    await run();
    [r] = await rows();
    assert.match(r.note ?? "", /E-fatura belgesindeki kalemler kayıttan farklı \(.*kalemler: giren Süt 1 L/);
    assert.deepEqual([r.ublReadAt, r.needsReview], [null, true]);
    assert.equal((await keptLogs()).length, 1);
    assert.equal(ublAsked(), 1);
    await runsKeep(3, r.id, 1);
    assert.equal(ublAsked(), 1, "ay açılana dek belge yeniden istenmez");
    [r] = await rows();
    assert.doesNotMatch(r.note ?? "", /kalmadı/, r.note ?? "");
    await reopen();
    await run();
    [r] = await rows();
    assert.ok(r.ublReadAt);
    assert.equal((await billLines(r.id)).length, 1, "ay açılınca kalemler yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    assert.equal((await keptLogs()).length, 1);
  });

  test("kapalı ay: kalem okumasının bekleyen sözü ay açılınca belge alınamazsa (404) \"kalmadı\" der, \"ayı açın\" demeyi sürdürmez", async () => {
    const day = daysAgo(3);
    fake.eInvoices.set("861", eInvoice("861", { date: day }));
    await run();
    let [r] = await rows();
    await db.update(s.invoices).set({ ublReadAt: null }).where(eq(s.invoices.id, r.id));
    await closeMonth(day.slice(0, 7), later());
    fake.ubls.set("861", signedUbl({ vat: 100, payable: 1100 }));
    await run();
    [r] = await rows();
    assert.match(r.note ?? "", /E-fatura belgesindeki kalemler kayıttan farklı/);
    await reopen();
    fake.ubls.delete("861");
    await run();
    [r] = await rows();
    assert.ok(r.ublReadAt, "Paraşüt belgeyi vermedi: okunmuş sayıldı");
    assert.equal((await billLines(r.id)).length, 0);
    assert.ok((r.note ?? "").endsWith(SETTLED), r.note ?? "");
    assert.doesNotMatch(r.note ?? "", /ayı Ayarlar › Dönem kapanışı'ndan açın/);
    const settled = r.note;
    await run();
    [r] = await rows();
    assert.equal(r.note, settled, "yeniden eşitleme notu değiştirmez");
  });

  test("kapalı ay: elle kaydın kalem okuması sözünün başı silinmişse ay açılınca kalemler yazılır, söz \"yazıldı\" der", async () => {
    const day = daysAgo(3);
    const m = await manual({ invoiceNo: "SUT2026000000863", payable: 1100, date: day, vat: 100, amount: 1000 });
    fake.eInvoices.set("863", eInvoice("863", { date: day, net: 1100, vat: 100 }));
    await run();
    await db.update(s.invoices).set({ ublReadAt: null }).where(eq(s.invoices.id, m.id));
    await closeMonth(day.slice(0, 7), later());
    fake.ubls.set("863", signedUbl({ vat: 100, payable: 1100 }));
    await run();
    let [r] = await db.select().from(s.invoices).where(eq(s.invoices.id, m.id));
    assert.match(r.note ?? "", /E-fatura belgesindeki kalemler kayıttan farklı \(/);
    await db
      .update(s.invoices)
      .set({ note: (r.note ?? "").replace("E-fatura belgesindeki kalemler kayıttan farklı ", "") })
      .where(eq(s.invoices.id, m.id));
    await reopen();
    await run();
    [r] = await db.select().from(s.invoices).where(eq(s.invoices.id, m.id));
    assert.ok(r.ublReadAt);
    assert.equal((await billLines(m.id)).length, 1, "ay açılınca kalemler yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    assert.doesNotMatch(r.note ?? "", /ayı Ayarlar › Dönem kapanışı'ndan açın/);
  });

  test("kapalı ay: e-faturası değişen, kalemleri de okunmamış kayıtta e-fatura değişikliğinin bekleyen sözünü kalem okuması ezmez; art arda eşitlemede yinelenmez", async () => {
    const day = daysAgo(3);
    fake.eInvoices.set("852", eInvoice("852", { date: day }));
    await run();
    let [r] = await rows();
    await db.update(s.invoices).set({ ublReadAt: null }).where(eq(s.invoices.id, r.id));
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.eInvoices.get("852")!, { net: 2200, vat: 200 });
    fake.ubls.set("852", signedUbl({ vat: 200, payable: 2200 }));
    fake.requests = [];
    await run();
    [r] = await rows();
    assert.match(r.note ?? "", /Paraşüt'te e-faturası değişti \(tutar 1\.100,00.₺ → 2\.200,00.₺/);
    assert.doesNotMatch(r.note ?? "", /E-fatura belgesindeki kalemler/);
    assert.deepEqual([r.payable, r.ublReadAt], [1100, null]);
    assert.equal((await keptLogs()).length, 1);
    await runsKeep(3, r.id, 1);
    assert.equal(ublAsked(), 0, "kayıt beklerken belge istenmez");
    await reopen();
    await run();
    [r] = await rows();
    assert.equal(r.payable, 2200, "ay açılınca e-faturadaki tutar yazıldı");
    assert.ok(r.ublReadAt);
    assert.equal((await billLines(r.id)).length, 1, "kalemler de okundu");
    assert.equal((await keptLogs()).length, 1);
  });

  test("kapalı döneme düşen, karar bekleyen kaydın okunan kalemleri de ürün bağlantılarını uygulatır: bağlı ürünü olan komisyon faturası kontrole düşer", async () => {
    const day = daysAgo(3);
    // Ay önceden kapalı: e-faturadan açılan kayıt kapalı döneme düşer, karar bekler (hiçbir ayda sayılmaz)
    await closeMonth(day.slice(0, 7), new Date(Date.now() - 3_600_000));
    fake.eInvoices.set("853", eInvoice("853", { date: day }));
    await run();
    let [r] = await rows();
    const { eInvoiceProductKey } = await import("../src/server/parasut/mapping");
    const { COMMISSION_CATEGORY } = await import("../src/lib/constants");
    const [ing] = await db.insert(s.ingredients).values({ name: "Süt (kalem okuması testi)", category: "Süt", unit: "ml", packagePrice: 100, packageSize: 1000, countUnit: "LT" }).returning({ id: s.ingredients.id });
    try {
      await db.insert(s.parasutProductLinks).values({ productKey: eInvoiceProductKey(r.supplier, null, "Süt 1 L"), productName: "Süt 1 L", ingredientId: ing.id, factor: 1000, updatePrice: false });
      // Belgesi yeniden okunacak; kayıt komisyon kategorisinde ve kontrol edilmiş
      await db.update(s.invoices).set({ ublReadAt: null, category: COMMISSION_CATEGORY, needsReview: false, note: null }).where(eq(s.invoices.id, r.id));
      fake.ubls.set("853", signedUbl({ vat: 100, payable: 1100 }));
      await run();
      [r] = await rows();
      assert.ok(r.ublReadAt, "karar bekleyen kayıt kilitli değil: kalemleri okundu");
      assert.equal((await billLines(r.id)).length, 1);
      assert.equal(r.needsReview, true, "stoğa girip gelir-gidere girmeyen fatura kontrole düştü (E-07)");
      assert.equal((await db.select().from(s.purchaseQuantities)).length, 0, "karar bekleyen kaydın kalemi hiçbir ayın alınan miktarına girmez");
    } finally {
      await db.delete(s.parasutBillLines);
      await db.delete(s.parasutProductLinks);
      await db.delete(s.purchaseQuantities);
      await db.delete(s.ingredients).where(eq(s.ingredients.id, ing.id));
    }
  });

  test("kapalı ay: KDV'nin yazılması beklerken e-faturanın tutarı değişirse (KDV hâlâ boş) söz \"kalmadı\" demez, bekler; tutar eski hâline dönüp ay açılınca KDV yazılır", async () => {
    const day = daysAgo(3);
    const m = await manual({ invoiceNo: "SUT2026000000842", payable: 1100, date: day });
    await closeMonth(day.slice(0, 7), later());
    fake.eInvoices.set("842", eInvoice("842", { type: "TEVKIFAT", date: day, net: 1100, vat: 200 }));
    await run();
    let [r] = await rows();
    assert.equal(r.eInvoiceId, "842");
    assert.match(r.note ?? "", /Tevkifatlı e-faturasındaki KDV kayda yazılacak/);
    Object.assign(fake.eInvoices.get("842")!, { net: 1200 });
    await run();
    await reopen();
    await run();
    [r] = await rows();
    assert.ok(!(r.vat && r.vat > 0), "KDV hâlâ boş (tutar e-faturayla tutmuyor)");
    assert.doesNotMatch(r.note ?? "", /kalmadı/, "KDV boşken bekleyen söz sonuçlanmaz");
    assert.ok((r.note ?? "").endsWith("(eski faturada Paraşüt › Tarihten eşitle)"), r.note ?? "");
    Object.assign(fake.eInvoices.get("842")!, { net: 1100 });
    await run();
    [r] = await rows();
    assert.deepEqual([r.id, r.payable, r.vat], [m.id, 1100, 200], "tutar tutunca KDV yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
  });

  test("kapalı ay: yönetici KDV'nin bekleyen sözünün başını nottan silmişse ay açılınca KDV yazılır ve söz yine sonuçlanır", async () => {
    const day = daysAgo(3);
    await manual({ invoiceNo: "SUT2026000000843", payable: 1100, date: day });
    await closeMonth(day.slice(0, 7), later());
    fake.eInvoices.set("843", eInvoice("843", { type: "TEVKIFAT", date: day, net: 1100, vat: 200 }));
    await run();
    let [r] = await rows();
    const lead = "Tevkifatlı e-faturasındaki KDV kayda yazılacak";
    assert.ok((r.note ?? "").includes(lead), r.note ?? "");
    await db.update(s.invoices).set({ note: (r.note ?? "").replace(lead, "Muhasebeci bakacak") }).where(eq(s.invoices.id, r.id));
    // Ay kapalıyken sonraki eşitleme sözü "kalmadı" diye sonuçlandırmaz (KDV hâlâ bekliyor)
    await run();
    [r] = await rows();
    assert.ok(!(r.vat && r.vat > 0));
    assert.doesNotMatch(r.note ?? "", /kalmadı/, r.note ?? "");
    await reopen();
    await run();
    [r] = await rows();
    assert.equal(r.vat, 200, "ay açılınca yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    assert.ok((r.note ?? "").includes("Muhasebeci bakacak"), "yöneticinin yazdığı kalır");
  });

  test("kapalı ay: tevkifatlı e-faturaya ilk bağlanışta tarih de farklıysa bağlanışın kuralı bekletir, ayrı KDV sözü düşülmez; ay açılınca bağlanır, tarih ve KDV yazılır", async () => {
    const ym = daysAgo(35).slice(0, 7);
    await eFaturaImleci();
    const m = await manual({ invoiceNo: "SUT2026000000844", payable: 1100, date: `${ym}-10` });
    await closeMonth(ym, later());
    fake.eInvoices.set("844", eInvoice("844", { type: "TEVKIFAT", date: `${ym}-12`, net: 1100, vat: 200 }));
    await run();
    await run();
    let [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.date, r.needsReview], [m.id, null, `${ym}-10`, true], "bağ ve tarih bekliyor");
    assert.ok(!(r.vat && r.vat > 0), "KDV yazılmadı");
    assert.match(r.note ?? "", /Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı/);
    assert.doesNotMatch(r.note ?? "", /Tevkifatlı e-faturasındaki KDV/, "ayrı KDV sözü yok");
    assert.equal(count(r.note, "değişiklik bekliyor"), 1);
    await reopen();
    await run();
    await run();
    [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.date, r.vat], [m.id, "844", `${ym}-12`, 200], "bağlandı, tarih ve KDV yazıldı");
    assert.doesNotMatch(r.note ?? "", /kalmadı/);
  });

  test("kapalı ay: yönetici bağlanışın bekleyen sözünün başını silmişse KDV yazılınca söz \"yazıldı\" demez; bağ beklerken bekler, bağlanınca sonuçlanır", async () => {
    // Kayıt A ayında, e-fatura B ayında (tarih farklı, tutar aynı); ikisi de kapalı: bağ, tarih ve KDV bekler. Kayıt B'den
    // önceki ayın son günü: iki tarih her gün farklı ayda ve en çok 31 gün arayla kalır (eşleşmenin ±31 gün kuralı,
    // src/server/parasut/mapping.ts). Önceki kurgu (35 gün önceki ayın 10'u) ayın çoğu gününde 31 günü aşıyordu.
    const dayB = daysAgo(3);
    const ymB = dayB.slice(0, 7);
    const dayA = oncekiAyinSonGunu(dayB);
    const ymA = dayA.slice(0, 7);
    await eFaturaImleci();
    const m = await manual({ invoiceNo: "SUT2026000000845", payable: 1100, date: dayA });
    const closeBoth = { months: { [ymA]: { at: later().toISOString(), by: "Test" }, [ymB]: { at: later().toISOString(), by: "Test" } } };
    await db.insert(s.integrationState).values({ key: "donem.kapali", value: closeBoth }).onConflictDoUpdate({ target: s.integrationState.key, set: { value: closeBoth } });
    fake.eInvoices.set("845", eInvoice("845", { type: "TEVKIFAT", date: dayB, net: 1100, vat: 200 }));
    await run();
    let [r] = await rows();
    const lead = "Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı";
    assert.deepEqual([r.id, r.eInvoiceId], [m.id, null], "bağ bekliyor");
    assert.ok((r.note ?? "").includes(lead), r.note ?? "");
    // Yönetici bekleyen sözün başını kendi notuyla değiştirir
    await db.update(s.invoices).set({ note: (r.note ?? "").replace(lead, "Muhasebeci bakacak") }).where(eq(s.invoices.id, r.id));
    // Yalnız kaydın ayı açılır: KDV yazılabilir, e-faturanın ayı kapalı olduğu için bağ ve tarih bekler
    await closeMonth(ymB, later());
    await run();
    [r] = await rows();
    assert.equal(r.vat, 200, "kaydın ayı açık: KDV yazıldı");
    assert.deepEqual([r.eInvoiceId, r.date], [null, dayA], "bağ ve tarih hâlâ bekliyor");
    assert.equal(count(r.note, APPLIED), 0, `bağ beklerken "yazıldı" denmez: ${r.note}`);
    assert.doesNotMatch(r.note ?? "", /kalmadı/, r.note ?? "");
    assert.ok(changeOpen(r.note), r.note ?? "");
    assert.ok((r.note ?? "").includes("Muhasebeci bakacak"), "yöneticinin yazdığı kalır");
    await run();
    [r] = await rows();
    assert.equal(count(r.note, APPLIED), 0, "sonraki eşitleme de yazıldı demez");
    await reopen();
    await run();
    [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.date, r.vat], [m.id, "845", dayB, 200], "bağlandı, tarih yazıldı");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    assert.ok((r.note ?? "").includes("Muhasebeci bakacak"), "yöneticinin yazdığı kalır");
  });

  test("tevkifatlı e-faturaya bağlanan elle kaydın boş KDV'si açık ayda her zamanki gibi dolar", async () => {
    const day = daysAgo(3);
    const [y, mo] = day.slice(0, 7).split("-").map(Number);
    await closeMonth(new Date(Date.UTC(y, mo - 2, 15)).toISOString().slice(0, 7), later());
    await manual({ invoiceNo: "SUT2026000000841", payable: 1100, date: day });
    fake.eInvoices.set("841", eInvoice("841", { type: "TEVKIFAT", date: day, net: 1100, vat: 200 }));
    await run();
    const [r] = await rows();
    assert.deepEqual([r.eInvoiceId, r.vat], ["841", 200]);
    assert.doesNotMatch(r.note ?? "", /bekliyor/);
    assert.equal((await keptLogs()).length, 0);
  });

  /**
   * Eşitleme kayda yazmak üzereyken (`fn`'in işlemi açılırken) yönetici kayda "Kapalı aya işle" kararı verir
   * (decideHeldRecord gibi): ayrı bir bağlantıda dönem kilidini (özel) alır, kaydı kapalı aya işler, biraz bekleyip işlemi
   * bitirir. Eşitlemenin işlemi bu sırada başlar, dönem kilidinde bekler; kilit bırakılınca kaydı yeniden okumalıdır
   */
  async function decideDuring(fn: string, id: number, day: string, during: () => Promise<unknown>) {
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const tx = db.transaction.bind(db);
    let decision: Promise<unknown> | null = null;
    Object.assign(db, {
      transaction: async (...args: Parameters<typeof db.transaction>) => {
        if (!decision && new Error().stack?.includes(fn)) {
          let locked!: () => void;
          const ready = new Promise<void>((r) => (locked = r));
          decision = other.begin(async (q) => {
            await q`select pg_advisory_xact_lock(hashtext('donem.kapali'))`;
            await q`update invoices set period_date = ${day} where id = ${id}`;
            locked();
            await new Promise((r) => setTimeout(r, 300));
          });
          await ready;
        }
        return tx(...args);
      },
    });
    try {
      await during();
    } finally {
      delete (db as { transaction?: unknown }).transaction;
      await decision;
      await other.end();
    }
    assert.ok(decision, "karar eşitlemenin işlemiyle aynı anda verildi");
  }

  test("kapalı ay: eşitleme sürerken kayda \"Kapalı aya işle\" kararı verilirse Paraşüt'teki değişiklik yine bekler", async () => {
    const day = daysAgo(3);
    // Kapanıştan sonra düşmüş, karar bekleyen kayıt (hiçbir ayda sayılmıyor)
    await closeMonth(day.slice(0, 7), new Date(Date.now() - 3_600_000));
    fake.bills.set("316", bill("316", { date: day }));
    await run();
    const [before] = await rows();
    assert.equal(before.periodDate, null);
    Object.assign(fake.bills.get("316")!, { amount: 1200, vat: 120 });
    await decideDuring("applyDraft", before.id, day, run);
    const [r] = await rows();
    assert.deepEqual([r.periodDate, r.payable, r.needsReview], [day, 1100, true], "kapalı aya işlenen kaydın tutarı yazılmadı, kontrolde");
    assert.match(r.note ?? "", WAITS);
  });

  test("kapalı ay: e-faturaya ilk bağlanırken kayda \"Kapalı aya işle\" kararı verilirse bağ ve tutar bekler", async () => {
    const day = daysAgo(3);
    await closeMonth(day.slice(0, 7), new Date(Date.now() - 3_600_000));
    // Kapanıştan sonra açılmış elle kayıt (karar bekliyor); e-faturası farklı tutarlı
    const m = await manual({ invoiceNo: "SUT2026000000817", payable: 1000, date: day });
    fake.eInvoices.set("817", eInvoice("817", { date: day, net: 1100, vat: 100 }));
    await decideDuring("applyEInvoice", m.id, day, run);
    const [r] = await rows();
    assert.deepEqual([r.periodDate, r.eInvoiceId, r.payable, r.needsReview], [day, null, 1000, true], "kapalı aya işlenen kayıt bağlanmadı, tutarı yazılmadı");
    assert.match(r.note ?? "", /Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı/);
  });

  test("kapalı ay: e-faturaya ilk bağlanışta KDV sütunu 0 olan elle kayıt yalnız değişen alanla bekler", async () => {
    const day = daysAgo(5);
    const other = daysAgo(6);
    const m = await manual({ invoiceNo: "SUT2026000000818", payable: 1100, amount: 1000, date: day });
    assert.equal(m.vat, 0);
    await closeMonth(day.slice(0, 7), later());
    // Aynı tutar, KDV 100 (kayıtta da ödenecek − net = 100); yalnız tarih farklı
    fake.eInvoices.set("818", eInvoice("818", { date: other, net: 1100, vat: 100 }));
    await run();
    const [r] = await rows();
    assert.deepEqual([r.id, r.eInvoiceId, r.date], [m.id, null, day]);
    assert.ok((r.note ?? "").includes(`(tarih ${trDay(day)} → ${trDay(other)});`), r.note ?? "");
    assert.doesNotMatch(r.note ?? "", /KDV [\d.,]+\s₺ →/);
  });

  test("kapalı ay: art arda bekleyen değişiklikler notu büyütmez (öncekinin yerine yazılır); fatura penceresi kaydeder", async () => {
    const day = daysAgo(3);
    const long = (i: number) => `UHT TAM YAĞLI SÜT 1 LT X 12 ADET KOLİ — ÜRÜN NUMARASI ${i}`;
    const lines = (qty: number) =>
      Array.from({ length: 5 }, (_, i) => ({ id: `l320-${i}`, productId: `p32${i}`, name: long(i), code: `K${i}`, qty, price: 20, vatRate: 10 }));
    fake.bills.set("320", bill("320", { date: day, amount: 1000, vat: 100, lines: lines(10) }));
    await run();
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.bills.get("320")!, { amount: 1200, vat: 120, lines: lines(12) });
    await run();
    Object.assign(fake.bills.get("320")!, { amount: 1400, vat: 140, lines: lines(14) });
    await run();
    const [r] = await rows();
    assert.equal(r.payable, 1100, "tutar bekliyor");
    assert.equal(count(r.note, "değişiklik bekliyor"), 1, "son bekleyen değişiklik öncekinin yerinde");
    assert.match(r.note ?? "", /tutar 1\.100,00\s₺ → 1\.540,00\s₺/);
    assert.match(r.note ?? "", /ve 4 kalem daha/);
    assert.ok((r.note ?? "").length < 700, `not kısa: ${(r.note ?? "").length}`);
    const logs = await keptLogs();
    assert.equal(logs.length, 2, "iki değişiklik de işlem geçmişinde");
    assert.match(logs[0].detail ?? "", /tutar 1\.100,00\s₺ → 1\.320,00\s₺/);
    // İşlem geçmişi satırı 500 karakterde kesilir: dönem ve tutarlar önde, kalemler sonda ve sığdığı kadar (giren de görünür)
    for (const l of logs) {
      const detail = l.detail ?? "";
      assert.ok(detail.length <= 500, `satır sığıyor: ${detail.length}`);
      assert.match(detail, /dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor, kayıt ve ayın rakamı değişmedi; kalemler: çıkan /);
      assert.match(detail, /, giren UHT TAM YAĞLI SÜT 1 LT X 12 ADET KOLİ — ÜRÜN NUMARASI \d/);
      assert.match(detail, /giren .* ve \d kalem daha$/);
    }
    // Ay açılınca bekleyen notlu kayıt pencereden kaydedilebilir (not sınırı 1000), sonraki eşitleme yazar; not "ne
    // yapılacağı" kısmını bırakır, yazıldığını söyler
    await reopen();
    const invoices = await import("../src/server/actions/invoices");
    const saved = await invoices.saveInvoice({
      id: r.id,
      date: r.date,
      supplier: r.supplier,
      description: r.description,
      invoiceNo: r.invoiceNo,
      category: "Diğer",
      amount: r.amount,
      discount: r.discount,
      payable: r.payable,
      unpaid: r.unpaid,
      note: r.note,
    });
    assert.ok(saved.ok, JSON.stringify(saved));
    await run();
    const [w] = await rows();
    assert.equal(w.payable, 1540);
    assert.ok((w.note ?? "").endsWith(APPLIED), w.note ?? "");
    assert.doesNotMatch(w.note ?? "", /Dönem kapanışı'ndan açın/);
  });

  test("kapalı ay: ürün bilgisi gelmeyen eşitleme kalemleri karşılaştırmaz, yazmaz; hayalî değişiklik onaya düşmez", async () => {
    const day = daysAgo(3);
    fake.bills.set("321", bill("321", { date: day }));
    await run();
    const [before] = await rows();
    const linesBefore = await linesOf(before.id);
    await closeMonth(day.slice(0, 7), later());
    fake.rejectProducts = true;
    await run();
    let [r] = await rows();
    assert.deepEqual([r.note, r.needsReview], [before.note, before.needsReview], "not ve kontrol yerinde");
    assert.deepEqual(await linesOf(r.id), linesBefore, "kalemler ürün anahtarıyla yerinde");
    assert.equal((await keptLogs()).length, 0);
    // Tutar değişirse yalnız tutar bekler (kalem sözü yok)
    Object.assign(fake.bills.get("321")!, { amount: 1200, vat: 120 });
    await run();
    [r] = await rows();
    assert.match(r.note ?? "", /Paraşüt'te değişti \(tutar 1\.100,00\s₺ → 1\.320,00\s₺, KDV 100,00\s₺ → 120,00\s₺\);/);
    assert.doesNotMatch(r.note ?? "", /kalemler:/);
    assert.deepEqual(await linesOf(r.id), linesBefore);
    // Sonraki ürünlü çalışma bekleyeni sonuçlandırmaz, çoğaltmaz (aynı değişiklik)
    fake.rejectProducts = false;
    await run();
    [r] = await rows();
    assert.equal(count(r.note, "değişiklik bekliyor"), 1);
    assert.ok(changeOpen(r.note));
    assert.equal((await keptLogs()).length, 1);
  });

  /** Fatura penceresinden kaydeder (not sınırı 1000 karakter) */
  async function saveFromDialog(r: typeof s.invoices.$inferSelect) {
    const invoices = await import("../src/server/actions/invoices");
    return invoices.saveInvoice({
      id: r.id,
      date: r.date,
      supplier: r.supplier,
      description: r.description,
      invoiceNo: r.invoiceNo,
      category: "Diğer",
      amount: r.amount,
      discount: r.discount,
      payable: r.payable,
      unpaid: r.unpaid,
      note: r.note,
    });
  }

  test("kapalı ay: ay her kapanıp açıldığında sonuçlanan söz kısalır, not 1000 karakteri aşmaz; fatura penceresi kaydeder", async () => {
    const day = daysAgo(3);
    const long = (i: number) => `UHT TAM YAĞLI SÜT 1 LT X 12 ADET KOLİ — ÜRÜN NUMARASI ${i}`;
    const lines = (qty: number) =>
      Array.from({ length: 5 }, (_, i) => ({ id: `l323-${i}`, productId: `p33${i}`, name: long(i), code: `K${i}`, qty, price: 20, vatRate: 10 }));
    fake.bills.set("323", bill("323", { date: day, amount: 1000, vat: 100, lines: lines(10) }));
    await run();
    // Dört döngü: kapanır, Paraşüt'te tutar ve kalemler değişir (bekler), ay açılır, sonraki eşitleme yazar
    for (let i = 1; i <= 4; i++) {
      await closeMonth(day.slice(0, 7), later());
      const net = 1000 + i * 200;
      Object.assign(fake.bills.get("323")!, { amount: net, vat: net / 10, lines: lines(10 + i * 2) });
      await run();
      let [r] = await rows();
      assert.equal(r.payable, 1100 + (i - 1) * 220, `${i}. döngü: kapalı ayın tutarı yerinde`);
      assert.ok(changeOpen(r.note), `${i}. döngü: değişiklik bekliyor`);
      assert.ok((r.note ?? "").length < 1000, `${i}. döngü bekleyen not kısa: ${(r.note ?? "").length}`);
      await reopen();
      const pending = await saveFromDialog(r);
      assert.ok(pending.ok, JSON.stringify(pending));
      await run();
      [r] = await rows();
      assert.equal(r.payable, 1100 + i * 220, `${i}. döngü: ay açılınca yazıldı`);
      assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
      assert.ok((r.note ?? "").length < 1000, `${i}. döngü sonuçlanan not kısa: ${(r.note ?? "").length}`);
      assert.doesNotMatch(r.note ?? "", /kalemler:|Dönem kapanışı'ndan açın/, "sonuçlanan sözde değişenler ve ne yapılacağı yok");
      assert.equal(count(r.note, APPLIED), 1, "aynı sonuçlanan söz bir kez");
      const ok = await saveFromDialog(r);
      assert.ok(ok.ok, JSON.stringify(ok));
    }
    const { monthTitle } = await import("../src/lib/closed-period");
    const [r] = await rows();
    assert.ok((r.note ?? "").endsWith(`Paraşüt'te değişti; ${monthTitle(day.slice(0, 7))} dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor · ${APPLIED}`), r.note ?? "");
    assert.equal((await keptLogs()).length, 4, "her değişiklik işlem geçmişinde");
  });

  test("kapalı ay: sahip bekleyen sözün başını silerse eski sonuçlanmış sözden başlanmaz, sahibin yazdığı kalır, kesik parça kalmaz", async () => {
    const day = daysAgo(3);
    fake.bills.set("324", bill("324", { date: day }));
    await run();
    // Bir değişiklik bekleyip ay açılınca yazıldı (sonuçlanmış söz), ay yeniden kapandı, yeni değişiklik bekliyor
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.bills.get("324")!, { amount: 1200, vat: 120 });
    await run();
    await reopen();
    await run();
    let [r] = await rows();
    const settled = r.note ?? "";
    assert.ok(settled.endsWith(APPLIED), settled);
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.bills.get("324")!, { amount: 1400, vat: 140 });
    await run();
    [r] = await rows();
    assert.ok(changeOpen(r.note));
    // Sahip notu pencereden düzeltir: araya kendi notunu yazar, bekleyen sözün başını ("Paraşüt'te değişti") siler
    const OWNER = "Muhasebeciye soruldu, cevap bekleniyor";
    const pending = (r.note ?? "").slice(settled.length + 3);
    assert.ok(pending.startsWith("Paraşüt'te değişti ("), pending);
    const edited = `${settled} · ${OWNER} · ${pending.slice("Paraşüt'te değişti ".length)}`;
    await db.update(s.invoices).set({ note: edited, needsReview: false }).where(eq(s.invoices.id, r.id));
    // Paraşüt'te başka bir değere geçti: yeni bekleyen yazılır, sahibin yazdığı ve eski sonuçlanmış söz kalır; başı
    // silinmiş eski bekleyenden kalan parça (panelin yazdığının harfi harfine sonu) notta kesik kalmaz
    Object.assign(fake.bills.get("324")!, { amount: 1500, vat: 150 });
    await run();
    [r] = await rows();
    assert.ok((r.note ?? "").startsWith(`${settled} · ${OWNER} · Paraşüt'te değişti (tutar 1.320,00`), r.note ?? "");
    assert.match(r.note ?? "", /Paraşüt'te değişti \(tutar 1\.320,00\s₺ → 1\.650,00\s₺/);
    assert.doesNotMatch(r.note ?? "", /1\.540,00/, "eski bekleyenin değerleri nottan çıktı");
    assert.equal(count(r.note, "değişiklik bekliyor"), count(settled, "değişiklik bekliyor") + 1, "eski bekleyenin kesik parçası çıktı");
    assert.equal(count(r.note, "Dönem kapanışı'ndan açın"), 1, "eski bekleyenin ne yapılacağı kısmı çıktı");
    assert.equal(r.needsReview, true);
    assert.equal(r.payable, 1320, "kapalı ayın tutarı yerinde");
    // Ay açılınca yazılır: sahibin yazdığı yine kalır
    await reopen();
    await run();
    [r] = await rows();
    assert.equal(r.payable, 1650);
    assert.ok((r.note ?? "").includes(OWNER), r.note ?? "");
    assert.ok((r.note ?? "").endsWith(APPLIED), r.note ?? "");
    assert.doesNotMatch(r.note ?? "", /Dönem kapanışı'ndan açın/);
  });

  test("kapalı ay: ürün bilgisi gelmeyen çalışmada geri alınan değişiklik \"kalmadı\" der, \"yazıldı\" demez", async () => {
    const day = daysAgo(3);
    fake.bills.set("325", bill("325", { date: day }));
    await run();
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.bills.get("325")!, { amount: 1200, vat: 120 });
    await run();
    let [r] = await rows();
    assert.ok(changeOpen(r.note));
    // Paraşüt'te geri alındı; ay açıldı; Paraşüt listeyi ürün bilgisi olmadan veriyor
    Object.assign(fake.bills.get("325")!, { amount: 1000, vat: 100 });
    await reopen();
    fake.rejectProducts = true;
    await run();
    [r] = await rows();
    assert.equal(r.payable, 1100);
    assert.ok((r.note ?? "").endsWith(SETTLED), r.note ?? "");
    assert.equal(count(r.note, APPLIED), 0);
  });

  test("kapalı ay: kayıt eşitleme sürerken silinirse yazım durur (kalem eklenmez, işlem geçmişine yazılmaz)", async () => {
    const day = daysAgo(3);
    fake.bills.set("322", bill("322", { date: day }));
    await run();
    const [before] = await rows();
    await closeMonth(day.slice(0, 7), later());
    Object.assign(fake.bills.get("322")!, { amount: 1200, vat: 120 });
    const tx = db.transaction.bind(db);
    let removed = false;
    Object.assign(db, {
      transaction: async (...args: Parameters<typeof db.transaction>) => {
        if (!removed && new Error().stack?.includes("applyDraft")) {
          removed = true;
          await db.delete(s.invoices).where(eq(s.invoices.id, before.id));
        }
        return tx(...args);
      },
    });
    try {
      await run();
    } finally {
      delete (db as { transaction?: unknown }).transaction;
    }
    assert.ok(removed);
    assert.deepEqual(await rows(), [], "silinen kayıt geri gelmedi");
    assert.deepEqual(await db.select().from(s.parasutBillLines), [], "sahipsiz kalem yok");
    assert.equal((await keptLogs()).length, 0);
  });

  test("EA-9.4: Tedarikçiler'de kartı olandan gelen İADE e-faturası gider sayılmaz, elle incelensin diye ayrı listelenir", async () => {
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      // Satış carisinden (panelde kartı yok) ve tedarikçiden (kartın vergi nosu) gelen iki iade e-faturası, bir normal e-fatura
      fake.eInvoices.set("811", eInvoice("811", { type: "IADE", date: daysAgo(4), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: "1234567891", net: 600 }));
      fake.eInvoices.set("812", eInvoice("812", { type: "IADE", date: daysAgo(3), net: 1200, vat: 200 }));
      fake.eInvoices.set("813", eInvoice("813", { type: "SATIS", date: daysAgo(2), net: 1100, vat: 100 }));
      const r = await run();
      const left = await rows();
      assert.deepEqual(left.map((x) => [x.eInvoiceId, x.payable]), [["813", 1100]], "yalnız SATIS gider olarak açıldı; iki İADE de girmedi");
      assert.match(r.summary, /1 satış iadesi gider sayılmadı/);
      assert.match(r.summary, /1 tedarikçiden iade e-faturası gider sayılmadı, kontrol edin/);
      const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
      const log = state.value as { sales: { id: string; sender?: string; supplier?: string; taxNumber?: string }[] };
      const byId = Object.fromEntries(log.sales.map((e) => [e.id, e]));
      assert.equal(byId["ei:811"].sender, "customer");
      assert.equal("supplier" in byId["ei:811"], false, "satış carisinin adı saklanmaz");
      assert.deepEqual([byId["ei:812"].sender, byId["ei:812"].supplier, byId["ei:812"].taxNumber], ["supplier", SUTAS.name, SUTAS.taxNumber]);
      const again = await run();
      assert.doesNotMatch(again.summary, /iade/, "ertesi gün yeniden yazılmaz");
    } finally {
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("EA-9.4: kartsız tedarikçinin İADE e-faturası panelde faturasıyla tanınır; içeri alınınca aynı belge bir kez listelenir", async () => {
    // Tedarikçiler'de kartı yok, panelde elle girilmiş alış faturası var
    await db.insert(s.invoices).values({ date: daysAgo(20), supplier: "Sütaş", category: "Diğer", amount: 1000, vat: 100, payable: 1100, source: "manual", origin: "manual", supplierTaxNumber: SUTAS.taxNumber });
    fake.eInvoices.set("821", eInvoice("821", { type: "IADE", date: daysAgo(4), net: 1200, vat: 200 }));
    const first = await run();
    assert.match(first.summary, /1 tedarikçiden iade e-faturası gider sayılmadı, kontrol edin/);
    assert.doesNotMatch(first.summary, /satış iadesi gider sayılmadı/);
    const log = async () => {
      const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
      return (state.value as { sales: { id: string; sender?: string; senderBy?: string; seenAt: string }[] }).sales;
    };
    const [day1] = await log();
    assert.deepEqual([day1.id, day1.sender], ["ei:821", "supplier"]);
    // Ertesi gün Paraşüt'te içeri alındı: gider faturasının kimliğiyle tek satır, yeniden yeni sayılmaz
    fake.bills.set("501", bill("501", { date: daysAgo(4), eInvoiceId: "821" }));
    fake.eInvoices.get("821")!.importedBillId = "501";
    const second = await run();
    assert.doesNotMatch(second.summary, /iade/, "aynı belge yeniden sayılmaz");
    const after = await log();
    assert.deepEqual(after.map((e) => [e.id, e.sender, e.senderBy]), [["501", "supplier", "bill"]]);
    assert.equal(after[0].seenAt, day1.seenAt, "ilk görülme anı korunur");
    assert.deepEqual((await rows()).map((x) => x.origin), ["manual"], "iade gider olarak açılmadı");
  });

  // İnceleme (EA-9.4): reddedilen ve içeri alınmadan arşivlenen İADE gerçekleşmiş bir iade değil, uyarıya düşmez
  test("EA-9.4: reddedilen ve arşivlenen İADE e-faturası listelenmez; sonradan reddedilenin girdisi çıkar", async () => {
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      const log = async () => {
        const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
        return ((state?.value as { sales: { id: string }[] } | undefined)?.sales ?? []).map((e) => e.id);
      };
      fake.eInvoices.set("831", eInvoice("831", { type: "IADE", date: daysAgo(4), net: 600 }));
      fake.eInvoices.set("832", eInvoice("832", { type: "IADE", date: daysAgo(4), net: 700, responseType: "rejected" }));
      fake.eInvoices.set("833", eInvoice("833", { type: "IADE", date: daysAgo(4), net: 800, archived: true }));
      const first = await run();
      assert.match(first.summary, /1 tedarikçiden iade e-faturası gider sayılmadı/);
      assert.deepEqual(await log(), ["ei:831"], "reddedilen ve arşivlenen listelenmez");
      // Ertesi gün 831 reddedildi: girdisi listeden çıkar, uyarıda kalmaz
      fake.eInvoices.get("831")!.responseType = "rejected";
      const second = await run();
      assert.doesNotMatch(second.summary, /iade/);
      assert.deepEqual(await log(), []);
      assert.deepEqual(await rows(), [], "hiçbiri gider olarak açılmadı");
    } finally {
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("EA-9.4: Kapat (bir şey yapılmayacak) iade girdisinde saklanır, sonraki eşitlemelerde de kalır", async () => {
    const { DEFAULT_PARASUT_ACCOUNT } = await import("../src/lib/parasut/accounts");
    const { dismissReturn } = await import("../src/server/parasut/returns");
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      fake.eInvoices.set("851", eInvoice("851", { type: "IADE", date: daysAgo(4), net: 600 }));
      await run();
      const at = "2026-12-03T09:00:00.000Z";
      const saved = await sync.updateReturnLog(DEFAULT_PARASUT_ACCOUNT, (l) => dismissReturn(l, "ei:851", { name: "Okan", at })?.log ?? null);
      assert.equal(saved?.sales[0].dismissedAt, at);
      // Satış carisinin girdisi ya da olmayan girdi kapatılamaz: yazılmaz
      assert.equal(await sync.updateReturnLog(DEFAULT_PARASUT_ACCOUNT, (l) => dismissReturn(l, "ei:yok", { name: "Okan", at })?.log ?? null), null);
      // Ertesi gün içeri alındı (gider faturasının kimliğiyle): Kapat korunur, yeniden sayılmaz
      fake.bills.set("551", bill("551", { date: daysAgo(4), eInvoiceId: "851" }));
      fake.eInvoices.get("851")!.importedBillId = "551";
      const again = await run();
      assert.doesNotMatch(again.summary, /iade/);
      const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
      const sales = (state.value as { sales: { id: string; dismissedAt?: string; dismissedBy?: string }[] }).sales;
      assert.deepEqual(sales.map((e) => [e.id, e.dismissedAt, e.dismissedBy]), [["551", at, "Okan"]]);
    } finally {
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  // İnceleme (EA-9.4): Paraşüt'te silinip yeniden içeri alınan iade yeni gider faturası kimliğiyle gelir, iki kez sayılmaz
  test("EA-9.4: yeniden içeri alınan iade (yeni gider faturası kimliği, aynı e-fatura) tek satır, yeniden sayılmaz", async () => {
    fake.eInvoices.set("841", eInvoice("841", { type: "IADE", date: daysAgo(4), net: 1100, vat: 100, importedBillId: "541" }));
    fake.bills.set("541", bill("541", { date: daysAgo(4), eInvoiceId: "841" }));
    const first = await run();
    assert.match(first.summary, /1 satış iadesi gider sayılmadı/);
    fake.bills.delete("541");
    fake.bills.set("542", bill("542", { date: daysAgo(4), eInvoiceId: "841" }));
    fake.eInvoices.get("841")!.importedBillId = "542";
    const second = await run();
    assert.doesNotMatch(second.summary, /iade/, "aynı belge yeniden sayılmaz");
    const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
    const sales = (state.value as { sales: { id: string; amount: number }[] }).sales;
    assert.deepEqual(sales.map((e) => [e.id, e.amount]), [["542", 1100]], "tek satır, tutar bir kez");
    assert.deepEqual(await rows(), [], "iade gider olarak açılmadı");
  });

  // PARASUT-IADE 4: döviz iade e-faturası ham tutarıyla ₺ diye görünüyordu
  test("PARASUT-IADE 4: döviz iadesi kendi para birimiyle listelenir, Türk lirasına çevrilmez; TL iadesinin kaydı eskisi gibi", async () => {
    const returnsLog = async () => {
      const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
      return state.value as { sales: Record<string, unknown>[]; supplier: Record<string, unknown>[] };
    };
    // Gelen döviz iade e-faturası (satış carisi), tedarikçiye döviz iadesi (giden), Türk lirası iade e-faturası
    fake.eInvoices.set("861", eInvoice("861", { type: "IADE", date: daysAgo(4), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: "1234567891", net: 600, vat: 100, currency: "USD" }));
    fake.eInvoices.set("862", eInvoice("862", { direction: "outbound", type: "IADE", date: daysAgo(3), contactName: "SÜTAŞ A.Ş.", fromVkn: null, toVkn: SUTAS.taxNumber, net: 2200, vat: 200, currency: "EUR" }));
    fake.eInvoices.set("863", eInvoice("863", { type: "IADE", date: daysAgo(2), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: "1234567891", net: 1200, vat: 200 }));
    // Müşteri kartlı döviz iade faturası: Paraşüt'ün kuru 34,5 (120 USD → 4.140 ₺) ve kuru gelmeyen EUR iadesi
    fake.bills.set("561", bill("561", { itemType: "refund", contact: CUSTOMER, date: daysAgo(5), invoiceNo: null, currency: "USD", exchangeRate: "34.5", amount: 100, vat: 20, unpaid: false }));
    fake.bills.set("562", bill("562", { itemType: "refund", contact: CUSTOMER, date: daysAgo(6), invoiceNo: null, currency: "EUR", amount: 50, vat: 10, unpaid: false }));
    const r = await run();
    assert.deepEqual(await rows(), [], "hiçbiri gider olarak açılmadı");
    assert.match(r.summary, /4 satış iadesi gider sayılmadı/);
    assert.match(r.summary, /1 tedarikçiye iade panele girmedi/);
    const log = await returnsLog();
    const byId = Object.fromEntries(log.sales.map((e) => [e.id, e]));
    assert.deepEqual([byId["ei:861"].amount, byId["ei:861"].currency, "amountTry" in byId["ei:861"]], [600, "USD", false], "e-fatura listesi kur vermez: çevrilmez");
    assert.deepEqual([byId["561"].amount, byId["561"].currency, byId["561"].amountTry], [120, "USD", 4140], "gider faturası yolunda Paraşüt'ün kuruyla Türk lirası yanında");
    assert.deepEqual([byId["562"].amount, byId["562"].currency, "amountTry" in byId["562"]], [60, "EUR", false], "kur okunamadı: Türk lirası karşılığı yazılmaz");
    assert.deepEqual(log.supplier.map((e) => [e.id, e.amount, e.currency]), [["ei:862", 2200, "EUR"]]);
    // Türk lirası iadesinin girdisi eskisiyle bayt bayt aynı: para birimi alanı yok (jsonb anahtarları kendi sırasıyla
    // saklar; aynı dizgi taban dalın koduyla da çıkar)
    const { seenAt, ...tlEntry } = byId["ei:863"];
    assert.ok(typeof seenAt === "string", "ilk görülme anı yazıldı");
    assert.equal(JSON.stringify(tlEntry), '{"id":"ei:863","date":"' + daysAgo(2) + '","amount":1200,"sender":"customer","senderBy":"einvoice","invoiceNo":"SUT2026000000863","eInvoiceId":"863"}');
    const again = await run();
    assert.doesNotMatch(again.summary, /iade/, "ertesi gün yeniden yazılmaz");
  });

  // PARASUT-IADE 2: kart adla eşleşince vergi nosu çelişse de tedarikçi sayılıyordu
  test("PARASUT-IADE 2: adla bulunan kartın vergi nosu gönderenin geçerli ve farklı vergi nosuyla çelişirse iade satış iadesi kalır", async () => {
    const OTHER_VKN = "4000000004"; // geçerli, başka firma
    const [card] = await db.insert(s.suppliers).values({ name: "Örnek Gıda", key: "örnek gıda", aliases: ["ÖRNEK GIDA A.Ş."], taxNumber: SUTAS.taxNumber }).returning();
    try {
      // Kartın adı, başka firmanın vergi nosu: aynı adlı başka firma (satış carisi); kartın vergi nosuyla gelen: tedarikçi
      fake.eInvoices.set("871", eInvoice("871", { type: "IADE", date: daysAgo(4), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: OTHER_VKN, net: 600 }));
      fake.eInvoices.set("872", eInvoice("872", { type: "IADE", date: daysAgo(3), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: SUTAS.taxNumber, net: 700 }));
      // Vergi nosu olmayan gönderen: ad yeter (invoicedFrom gibi)
      fake.eInvoices.set("873", eInvoice("873", { type: "IADE", date: daysAgo(2), contactName: "ÖRNEK GIDA A.Ş.", fromVkn: null, net: 800 }));
      const r = await run();
      assert.match(r.summary, /1 satış iadesi gider sayılmadı/);
      assert.match(r.summary, /2 tedarikçiden iade e-faturası gider sayılmadı, kontrol edin/);
      const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
      const sales = (state.value as { sales: { id: string; sender?: string; supplier?: string }[] }).sales;
      const byId = Object.fromEntries(sales.map((e) => [e.id, e]));
      assert.equal(byId["ei:871"].sender, "customer", "vergi nosu kartınkiyle çelişiyor: kart sayılmadı");
      assert.equal("supplier" in byId["ei:871"], false, "satış carisinin adı saklanmaz");
      assert.deepEqual([byId["ei:872"].sender, byId["ei:873"].sender], ["supplier", "supplier"]);
      assert.deepEqual(await rows(), [], "hiçbiri gider olarak açılmadı");
    } finally {
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  // PARASUT-IADE 5: iadenin etiketi sonraki eşitlemede değişiyor, özette duyurulmuyordu
  test("PARASUT-IADE 5: bilinen iadenin göndereni değişince özet söyler (satış carisi ↔ tedarikçi), bir kez", async () => {
    fake.eInvoices.set("881", eInvoice("881", { type: "IADE", date: daysAgo(4), net: 1200, vat: 200 }));
    const first = await run();
    assert.match(first.summary, /1 satış iadesi gider sayılmadı/, "gönderen panelde tanınmıyor: satış carisi");
    // Gönderenin kartı Tedarikçiler'de sonradan açıldı: aynı iade artık tedarikçiden
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      const second = await run();
      assert.match(second.summary, /1 satış iadesi artık tedarikçiden iade e-faturası sayıldı, kontrol edin \(Paraşüt sayfasında\)/);
      assert.doesNotMatch(second.summary, /gider sayılmadı/, "yeni sayılmaz");
      const third = await run();
      assert.doesNotMatch(third.summary, /iade/, "ertesi gün yeniden söylenmez");
    } finally {
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
    // Kart silindi: iade yine satış carisinin, uyarıdan çıktı
    const fourth = await run();
    assert.match(fourth.summary, /1 tedarikçiden iade e-faturası artık satış iadesi sayıldı \(Paraşüt sayfasında\)/);
    const [state] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.returns"));
    const sales = (state.value as { sales: { id: string; sender?: string; supplier?: string }[] }).sales;
    assert.deepEqual(sales.map((e) => [e.id, e.sender]), [["ei:881", "customer"]]);
    assert.equal("supplier" in sales[0], false, "satış carisinin adı saklanmaz");
  });

  // PARASUT-IADE 1: ilk include reddedilince (active_e_document yok) tedarikçi kartlı içeri alınmış İADE eksi gider yazılıyordu
  test("PARASUT-IADE 1: include reddedilince iade faturasının e-fatura türü tek okumayla tamamlanır; satış iadesi gider yazılmaz", async () => {
    fake.rejectSupplierInclude = true;
    fake.strictEDocs = true;
    // Şirket müşterisinin gelen iade e-faturası Paraşüt'te tedarikçi kartıyla içeri alınmış; tedarikçinin gerçek iade faturası
    fake.eInvoices.set("891", eInvoice("891", { type: "IADE", date: daysAgo(4), net: 1100, vat: 100, importedBillId: "591" }));
    fake.bills.set("591", bill("591", { itemType: "refund", date: daysAgo(4), eInvoiceId: "891", unpaid: false }));
    fake.bills.set("592", bill("592", { itemType: "refund", date: daysAgo(3), amount: 200, vat: 20, unpaid: false }));
    fake.bills.set("593", bill("593", { date: daysAgo(2), amount: 500, vat: 50 }));
    const r = await run();
    const list = (await rows()).sort((a, b) => a.externalId!.localeCompare(b.externalId!));
    assert.deepEqual(
      list.map((x) => [x.externalId, x.payable]),
      [
        ["592", -220],
        ["593", 550],
      ],
      "gelen iade e-faturası gider yazılmadı; e-belgesiz iade faturası eskisi gibi eksi gider; normal fatura değişmedi",
    );
    // Gönderenin panelde artı tutarlı faturası var (593): tedarikçiden gelen iade e-faturası, gider değil (EA-9.4)
    assert.match(r.summary, /1 tedarikçiden iade e-faturası gider sayılmadı, kontrol edin/);
    assert.doesNotMatch(r.summary, /türü okunamadı/);
    // Yalnız iade faturaları tek tek okundu (normal fatura için istek yok)
    assert.deepEqual(fake.requests.filter((x) => /^purchase_bills\/\d+\?/.test(x)).sort(), ["purchase_bills/591?", "purchase_bills/592?"]);
    // Ertesi gün aynı: yeniden yazılmaz, iade yeniden sayılmaz. Panelde kaydı olan iade faturası (592) yeniden okunmaz;
    // gider yazılmayan satış iadesi (591) pencerede kaldıkça okunur
    fake.requests = [];
    const again = await run();
    assert.doesNotMatch(again.summary, /iade/);
    assert.deepEqual(fake.requests.filter((x) => /^purchase_bills\/\d+\?/.test(x)), ["purchase_bills/591?"]);
    assert.deepEqual(
      (await rows()).sort((a, b) => a.externalId!.localeCompare(b.externalId!)).map((x) => [x.externalId, x.payable]),
      list.map((x) => [x.externalId, x.payable]),
    );
  });

  test("PARASUT-IADE 1: iade faturasının türü okunamazsa yazılmaz; panelde kaydı olan iade faturası eskisi gibi eşitlenir; sonraki eşitleme yazar", async () => {
    fake.rejectSupplierInclude = true;
    fake.strictEDocs = true;
    fake.rejectEDocShow = true;
    fake.bills.set("594", bill("594", { itemType: "refund", date: daysAgo(3), amount: 200, vat: 20, unpaid: false }));
    fake.bills.set("595", bill("595", { date: daysAgo(2), amount: 500, vat: 50 }));
    // Daha önce yazılmış iade faturası (eski çalışma): türü sorulmaz, kayıt eskisi gibi eşitlenir (düzeltme yazılmaz)
    fake.bills.set("596", bill("596", { itemType: "refund", date: daysAgo(5), amount: 300, vat: 30, unpaid: false }));
    await db.insert(s.invoices).values({ date: daysAgo(5), supplier: SUTAS.name, category: "Diğer", amount: -300, vat: -30, payable: -330, source: "parasut", origin: "parasut", externalId: "596", note: "Eski not" });
    const first = await run();
    assert.match(first.summary, /1 iade faturasının e-fatura türü okunamadı, gider yazılmadı \(sonraki eşitleme yeniden dener\)/);
    const after = await rows();
    assert.deepEqual(
      after.map((x) => [x.externalId, x.payable]),
      [
        ["596", -330],
        ["595", 550],
      ],
      "türü okunamayan yeni iade faturası yazılmadı; kayıtlı olan yerinde",
    );
    assert.equal(after[0].note, "Eski not", "kayıtlı iade faturasının notu korunur");
    assert.deepEqual(fake.requests.filter((x) => /^purchase_bills\/\d+\?/.test(x)), ["purchase_bills/594?"], "yalnız kaydı olmayan iade faturası soruldu");
    // Tek okuma düzeldi: iade faturası eskisi gibi eksi gider yazılır
    fake.rejectEDocShow = false;
    const second = await run();
    assert.doesNotMatch(second.summary, /türü okunamadı/);
    assert.deepEqual(
      (await rows()).map((x) => [x.externalId, x.payable]),
      [
        ["596", -330],
        ["595", 550],
        ["594", -220],
      ],
    );
  });

  test("PARASUT-IADE 1: include kabul edilince iade faturası için ayrıca istek atılmaz (Tuzla ve Marina'nın eşitlemesi aynı)", async () => {
    fake.strictEDocs = true;
    fake.bills.set("597", bill("597", { itemType: "refund", date: daysAgo(3), amount: 200, vat: 20, unpaid: false }));
    fake.bills.set("598", bill("598", { date: daysAgo(2), amount: 500, vat: 50 }));
    const r = await run();
    assert.deepEqual(
      (await rows()).map((x) => [x.externalId, x.payable]).sort(),
      [
        ["597", -220],
        ["598", 550],
      ],
    );
    assert.deepEqual(fake.requests.filter((x) => /^purchase_bills\/\d+\?/.test(x)), [], "tek fatura okuması yok");
    assert.doesNotMatch(r.summary, /iade/);
  });

  test("PARASUT-IADE 1: tedarikçi geçmişinde include kişi kişi düşer: e-belge bağıyla okunan kişinin iade faturası yeniden sorulmaz", async () => {
    fake.strictEDocs = true;
    fake.searchContacts = true;
    const USTA_A: FakeContact = { id: "c5", name: "MEHMET TESİSAT", accountType: "supplier", taxNumber: "12345678950" };
    const USTA_B: FakeContact = { id: "c6", name: "AHMET USTA TESİSAT", accountType: "supplier", taxNumber: "12345678950" };
    // İlk kişi tam include'la okunur; ikincisinin listesi tedarikçi include'unu reddeder (geri düşen seçenekte e-belge bağı yok)
    fake.rejectSupplierIncludeFor = "c6";
    fake.bills.set("611", bill("611", { contact: USTA_A, date: daysAgo(300), amount: 400, vat: 80, lines: [] }));
    fake.bills.set("612", bill("612", { contact: USTA_A, itemType: "refund", date: daysAgo(299), amount: 100, vat: 20, unpaid: false, lines: [] }));
    fake.bills.set("613", bill("613", { contact: USTA_B, date: daysAgo(298), amount: 500, vat: 100, lines: [] }));
    fake.bills.set("614", bill("614", { contact: USTA_B, itemType: "refund", date: daysAgo(297), amount: 50, vat: 10, unpaid: false, lines: [] }));
    const h = await sync.syncSupplierHistory({ label: "Usta", billIds: [], taxNumber: "12345678950", names: [], match: () => null });
    assert.ok(h.ok, JSON.stringify(h));
    assert.deepEqual(
      (await rows()).map((x) => [x.externalId, x.payable]).sort(),
      [
        ["611", 480],
        ["612", -120],
        ["613", 600],
        ["614", -60],
      ],
    );
    // Yalnız e-belge bağı gelmeyen kişinin iade faturası tek tek okundu
    assert.deepEqual(fake.requests.filter((x) => /^purchase_bills\/\d+\?/.test(x)), ["purchase_bills/614?"]);
    assert.doesNotMatch(h.summary, /türü okunamadı|yazılamadı/);
  });

  test("tarihi pencereden eski, sonradan girilen fatura kimlik sırasıyla alınır", async () => {
    fake.bills.set("301", bill("301", { date: daysAgo(3) }));
    await run();
    const [mark] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.lastBillId"));
    assert.equal((mark.value as { id: number }).id, 301, "ilk çalışma yalnız en büyük kimliği kaydeder");
    fake.bills.set("302", bill("302", { date: daysAgo(200), invoiceNo: "KAGIT-0042", amount: 300, vat: 30 }));
    const r = await run();
    assert.match(r.summary, /1 geç girilmiş eski fatura alındı/);
    const late = (await rows()).find((x) => x.externalId === "302");
    assert.ok(late, "eski tarihli fatura panelde");
    assert.equal(late!.date, daysAgo(200));
    const [mark2] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.lastBillId"));
    assert.equal((mark2.value as { id: number }).id, 302);
    // Bir sonraki çalışma aynı faturayı yeniden yazmaz
    const again = await run();
    assert.doesNotMatch(again.summary, /geç girilmiş/);
  });

  test("iki eşitleme arasında 100'den fazla fatura girilir: tarama kaldığı yerden sürer, eski tarihli fatura kaybolmaz", async () => {
    fake.bills.set("301", bill("301", { date: daysAgo(3) }));
    await run();
    // 302 ve 320 kâğıt faturalar (tarihleri pencereden eski); üstlerine ay sonunda topluca 120 fatura girilir
    fake.bills.set("302", bill("302", { date: daysAgo(200), invoiceNo: "KAGIT-0042", amount: 300, vat: 30 }));
    for (let n = 303; n <= 422; n++) fake.bills.set(String(n), bill(String(n), { date: daysAgo(2) }));
    fake.bills.get("320")!.date = daysAgo(250);
    const late = () => rows().then((list) => list.filter((x) => x.externalId === "302" || x.externalId === "320").map((x) => x.externalId));
    const mark = async () => {
      const [m] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.lastBillId"));
      return m.value as { id: number; scan?: { top: number; page: number; edge: number } };
    };
    const first = await run();
    assert.deepEqual(await late(), [], "ilk çalışma 4 sayfa okur (422…323), eski tarihlilere inemez");
    assert.doesNotMatch(first.summary, /geç girilmiş/, "pencere içinde yazılan faturalar geç girilmiş sayılmaz");
    assert.equal((await mark()).id, 301, "sınır ancak tarama bitince ilerler");
    assert.deepEqual((await mark()).scan, { top: 422, page: 4, edge: 323 }, "kalınan yer saklanır");
    // Bu arada işlenmiş faturalardan 30'u silinir: sayfalar yukarı kayar, işlenmemiş 322…318 önceki sayfaya geçer
    for (let n = 330; n < 360; n++) fake.bills.delete(String(n));
    const second = await run();
    assert.deepEqual((await late()).sort(), ["302", "320"], "tarama sürdü, kayan sayfada kalan fatura da alındı");
    assert.match(second.summary, /2 geç girilmiş eski fatura alındı/);
    assert.deepEqual(await mark().then((m) => [m.id, m.scan]), [422, undefined], "tarama bitti, yeni sınır en büyük kimlik");
    const third = await run();
    assert.doesNotMatch(third.summary, /geç girilmiş/, "aynı faturalar her sabah yeniden sayılmaz");
  });

  test("cari: takipli kartın yeni faturası taban 0 alır; tutarı düşen faturanın fazlası hesaba geçer; iptalde bağlar çözülür", async () => {
    const settle = await import("../src/server/cari/settle");
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      // Kartın ilk ödemesi: kart takipte (eşitleme yeni faturaya 0 yazar)
      const [pay] = await db.insert(s.supplierEntries).values({ supplierId: card.id, kind: "odeme", date: daysAgo(2), amount: 500, method: "havale", createdByName: "Test" }).returning();
      fake.bills.set("301", bill("301", { amount: 1000, vat: 100 }));
      await run();
      const [f] = await rows();
      assert.equal(f.ledgerBase, 0, "takipli kartın yeni faturası");
      assert.equal(f.allocated, 0);
      // Faturasız alım bu faturaya bağlanır (ödemesi faturaya geçer), ödemenin 100'ü de doğrudan faturaya sayılır
      const [debt] = await db.insert(s.supplierEntries).values({ supplierId: card.id, kind: "borc", date: daysAgo(6), amount: 300, costMode: "fatura", description: "süt", createdByName: "Test" }).returning();
      await db.transaction(async (tx) => {
        await settle.writeAllocations(tx, pay.id, [{ kind: "debt", id: debt.id, amount: 300 }], "Test");
        await settle.linkDebts(tx, [debt.id], f.id);
        await settle.writeAllocations(tx, pay.id, [{ kind: "invoice", id: f.id, amount: 100 }], "Test");
        await settle.recomputeAllocated(tx, [f.id]);
      });
      assert.equal((await rows())[0].allocated, 400);
      // Paraşüt'te tutar düşer (330 ödenecek): sayılan 400'ün 70'i hesaba geçer
      fake.bills.get("301")!.amount = 300;
      fake.bills.get("301")!.vat = 30;
      const r = await run();
      const [g] = await rows();
      assert.equal(g.payable, 330);
      assert.equal(g.allocated, 330);
      assert.equal(g.paidByLedger, true, "tamamen karşılandı: defterle kapandı");
      assert.match(r.summary, /Cari: 1 faturada ödeme hesaba geçti/);
      // Paraşüt'te iptal: fatura silinir, önce bağlar çözülür (borç bağsız, borçtan gelen 300 borca döner, 30 hesaba)
      fake.bills.get("301")!.itemType = "cancelled";
      await run();
      assert.equal((await rows()).length, 0);
      const [d] = await db.select().from(s.supplierEntries).where(eq(s.supplierEntries.id, debt.id));
      assert.deepEqual([d.invoiceId, d.costMode, d.linkPrev], [null, "fatura", null]);
      const allocs = await db.select().from(s.supplierAllocations);
      assert.deepEqual(allocs.map((a) => [a.debtId, a.invoiceId, a.amount]), [[debt.id, null, 300]]);
      assert.deepEqual([...(await settle.cardsWithCredit())], [[card.id, 200]]);
      const [log] = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Sistem · Paraşüt'te silinen fatura"));
      assert.match(log.detail ?? "", /1 faturasız alım yeniden açık/);
    } finally {
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, card.id));
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("cari: iptalde bağlar çözülemezse fatura silinmez (bağlı alım gidersiz kalmaz); sonraki eşitleme siler", async () => {
    const settle = await import("../src/server/cari/settle");
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      const [pay] = await db.insert(s.supplierEntries).values({ supplierId: card.id, kind: "odeme", date: daysAgo(2), amount: 600, method: "havale", createdByName: "Test" }).returning();
      fake.bills.set("302", bill("302", { amount: 545.45, vat: 54.55 }));
      await run();
      const [f] = await rows();
      const [debt] = await db.insert(s.supplierEntries).values({ supplierId: card.id, kind: "borc", date: daysAgo(6), amount: 600, costMode: "fatura", description: "peynir", createdByName: "Test" }).returning();
      await db.transaction(async (tx) => {
        await settle.writeAllocations(tx, pay.id, [{ kind: "debt", id: debt.id, amount: 600 }], "Test");
        await settle.linkDebts(tx, [debt.id], f.id);
      });
      await db.execute(sql`CREATE FUNCTION cari_fail() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'deadlock' USING ERRCODE = '40P01'; END $$ LANGUAGE plpgsql`);
      await db.execute(sql`CREATE TRIGGER cari_fail BEFORE UPDATE ON supplier_allocations FOR EACH ROW EXECUTE FUNCTION cari_fail()`);
      fake.bills.get("302")!.itemType = "cancelled";
      try {
        await run();
      } finally {
        await db.execute(sql`DROP TRIGGER cari_fail ON supplier_allocations`);
        await db.execute(sql`DROP FUNCTION cari_fail()`);
      }
      assert.equal((await rows()).length, 1, "fatura silinmedi");
      const [d1] = await db.select().from(s.supplierEntries).where(eq(s.supplierEntries.id, debt.id));
      assert.equal(d1.invoiceId, f.id, "borç hâlâ bağlı");
      await run();
      assert.equal((await rows()).length, 0, "sonraki eşitleme siler");
      const [d2] = await db.select().from(s.supplierEntries).where(eq(s.supplierEntries.id, debt.id));
      assert.deepEqual([d2.invoiceId, d2.costMode], [null, "fatura"]);
      assert.deepEqual((await db.select().from(s.supplierAllocations)).map((a) => [a.debtId, a.amount]), [[debt.id, 600]]);
    } finally {
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, card.id));
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("cari: takip başlamadan önceki tarihli fatura sonradan gelirse Paraşüt'te ödenen kısmı taban olur (Geçmiş faturaları al, geç girilmiş fatura); takip günü ve sonrasınınki 0", async () => {
    const bal = await import("../src/lib/cari/balance");
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber }).returning();
    try {
      fake.bills.set("301", bill("301", { date: daysAgo(3) }));
      await run();
      // Takip kartın ilk ödemesinin günüyle başlar (iki gün önce); sonraki ödemenin günü başlangıcı değiştirmez
      await db.insert(s.supplierEntries).values([
        { supplierId: card.id, kind: "odeme", date: daysAgo(1), amount: 200, method: "havale", createdByName: "Test" },
        { supplierId: card.id, kind: "odeme", date: daysAgo(2), amount: 500, method: "havale", createdByName: "Test" },
      ]);
      const view = (x: typeof s.invoices.$inferSelect) => ({ ledgerBase: x.ledgerBase, open: bal.openBalance(x), hint: bal.parasutDifference(x) });
      const byId = async (id: string) => {
        const r = (await rows()).find((x) => x.externalId === id);
        assert.ok(r, `${id} panelde`);
        return r;
      };

      // Geçmiş faturaları al: 2026-05'in faturası takip başlamadan Paraşüt'te kısmen ödenmiş (1.100'ün 600'ü kalmış)
      fake.bills.set("201", bill("201", { date: daysAgo(160), remaining: 600 }));
      const h = await sync.syncSupplierHistory({ label: "Sütaş", billIds: ["301"], taxNumber: SUTAS.taxNumber, names: ["Sütaş"], match: () => "same" });
      assert.ok(h.ok, JSON.stringify(h));
      const old = await byId("201");
      assert.equal(old.unpaid, true);
      assert.deepEqual(view(old), { ledgerBase: 500, open: 600, hint: null }, "Paraşüt'te takipten önce ödenen 500 sayılır, mor ipucu yok");
      assert.equal(bal.isPartiallyPaid(old), true);
      assert.equal((await byId("301")).ledgerBase, null, "var olan satırın tabanına eşitleme dokunmaz");

      // Kimlik sırasıyla yakalanan geç girilmiş eski fatura (330'un 130'u kalmış) da aynı kuralla
      fake.bills.set("302", bill("302", { date: daysAgo(200), invoiceNo: "KAGIT-0042", amount: 300, vat: 30, remaining: 130 }));
      // Takip günü ve sonrasının faturası: Paraşüt'ün kısmi ödemesi panelin ödemesi olabilir, yalnız panel sayar (taban 0)
      fake.bills.set("303", bill("303", { date: daysAgo(2), remaining: 600 }));
      fake.bills.set("304", bill("304", { date: daysAgo(1), remaining: 600 }));
      // E-faturada ödeme bilgisi yok: takipten önceki tarihli olsa da taban 0
      fake.eInvoices.set("805", eInvoice("805", { date: daysAgo(10) }));
      const r = await run();
      assert.match(r.summary, /1 geç girilmiş eski fatura alındı/);
      assert.deepEqual(view(await byId("302")), { ledgerBase: 200, open: 130, hint: null });
      for (const id of ["303", "304"]) assert.deepEqual(view(await byId(id)), { ledgerBase: 0, open: 1100, hint: { parasut: 600, panel: 1100, lower: true } }, id);
      const e = (await rows()).find((x) => x.eInvoiceId === "805" && x.externalId === null);
      assert.ok(e, "e-fatura panelde");
      assert.deepEqual([e.date, e.ledgerBase, e.unpaid], [daysAgo(10), 0, true]);
    } finally {
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, card.id));
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("cari (E-14): peşin takipli kartın takipten önceki faturası Geçmiş faturaları al ile gelir, avans almaz; takipten sonrakini K21 karşılar", async () => {
    const [card] = await db.insert(s.suppliers).values({ name: "Sütaş", key: "sütaş", taxNumber: SUTAS.taxNumber, paidOnDelivery: true, paymentMethod: "nakit" }).returning();
    try {
      // Kart henüz takipsizken gelen fatura (Paraşüt kişisini tanımak için)
      fake.bills.set("301", bill("301", { date: daysAgo(3), unpaid: false }));
      await run();
      // Takip iki gün önce 5.000 ₺ avansla başladı (dağıtımı yok: hesapta)
      await db.insert(s.supplierEntries).values({ supplierId: card.id, kind: "odeme", date: daysAgo(2), amount: 5000, method: "havale", createdByName: "Test" });
      const settle = await import("../src/server/cari/settle");
      const credit = async () => [...(await settle.cardsWithCredit())];
      assert.deepEqual(await credit(), [[card.id, 5000]]);
      const byExt = async (id: string) => (await rows()).find((x) => x.externalId === id)!;

      // Geçmiş faturaları al: 160 gün önceki, kapıda ödenmiş 1.100 ₺'lik fatura avanstan para almaz
      fake.bills.set("201", bill("201", { date: daysAgo(160), unpaid: false }));
      const h = await sync.syncSupplierHistory({ label: "Sütaş", billIds: ["301"], taxNumber: SUTAS.taxNumber, names: ["Sütaş"], match: () => "same" });
      assert.ok(h.ok, JSON.stringify(h));
      const old = await byExt("201");
      assert.deepEqual([old.unpaid, old.paidAt, old.allocated, old.paidByLedger], [false, daysAgo(160), 0, false]);
      assert.deepEqual(await credit(), [[card.id, 5000]], "avans aynı");
      assert.equal((await db.select().from(s.supplierAllocations)).length, 0);

      // Takipten sonraki yeni fatura: hesaptaki para sayılır (K21), defterle kapanır
      fake.bills.set("302", bill("302", { date: daysAgo(1), unpaid: false }));
      const r = await run();
      assert.match(r.summary, /1 peşin faturaya hesaptaki ödeme sayıldı/);
      const fresh = await byExt("302");
      assert.deepEqual([fresh.allocated, fresh.paidByLedger], [1100, true]);
      assert.deepEqual(await credit(), [[card.id, 3900]]);
    } finally {
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, card.id));
      await db.delete(s.suppliers).where(eq(s.suppliers.id, card.id));
    }
  });

  test("tedarikçi geçmişi: eski faturası sorulamayan fatura sonraki basışta kendi sayfasından yeniden denenir, kalınan yer takılı kalmaz", async () => {
    const id = await linkedAndPaid();
    fake.bills.delete("101");
    // Sahte Paraşüt kimliğe göre sıralar, sayfa 25: 1. sayfa 1…25, 2. sayfa 26…30 ve yeniden içeri alınan 102
    for (let n = 1; n <= 30; n++) fake.bills.set(String(n), bill(String(n), { date: daysAgo(400 - n) }));
    fake.bills.set("102", bill("102", { eInvoiceId: "801" }));
    fake.eInvoices.get("801")!.importedBillId = "102";
    const target = { label: "SÜTAŞ", billIds: ["1"], taxNumber: null, names: [], match: () => null };
    const progress = async () => {
      const [m] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.supplierHistory"));
      return (m?.value ?? {}) as Record<string, number>;
    };
    const press = async () => {
      const r = await sync.syncSupplierHistory(target);
      assert.ok(r.ok, JSON.stringify(r));
      return r;
    };

    // 1. basış: eski fatura (101) sorulamaz; 102 yazılmaz, kalınan yer 102'nin sayfasına döner, yeniden basmak istenir
    fake.failures.set("purchase_bills/101", 1);
    const first = await press();
    let rec = (await rows()).find((x) => x.id === id)!;
    assert.equal(rec.externalId, "101", "kayıt yerinde kalır, çift kayıt açılmaz");
    assert.equal(first.partial, false, "süre dolmadı");
    assert.deepEqual([first.deferred, first.held], [1, true], "yeniden basmak istenir");
    assert.match(first.summary, /1 fatura yazılamadı .* · yeniden basınca denenir$/);
    assert.deepEqual(await progress(), { c1: 2 }, "kalınan yer 102'nin sayfası");

    // 2. basış kendi sayfasından başlar; eski fatura yine sorulamazsa geçilir (kalınan yer takılı kalmaz), tur biter
    fake.failures.set("purchase_bills/101", 1);
    const second = await press();
    assert.equal(second.fetched, 6, "yalnız 2. sayfa okundu");
    rec = (await rows()).find((x) => x.id === id)!;
    assert.equal(rec.externalId, "101");
    assert.equal(second.partial, false);
    assert.deepEqual([second.deferred, second.held], [1, false]);
    assert.match(second.summary, /1 fatura yazılamadı .* · sonraki tam okumada denenir$/);
    assert.deepEqual(await progress(), {}, "tur bitti, sonraki basış baştan okur");

    // 3. basış baştan okur: eski fatura silinmiş görülür, kayıt yeni faturaya geçer (ödemesi ve notu korunur)
    const third = await press();
    assert.equal(third.fetched, 31);
    const list = await rows();
    assert.equal(list.length, 31, "30 eski fatura ve tek e-fatura kaydı");
    rec = list.find((x) => x.id === id)!;
    assert.equal(rec.externalId, "102");
    assert.equal(rec.eInvoiceId, "801");
    assert.equal(rec.unpaid, false);
    assert.equal(rec.note, "Havaleyle ödendi");
  });

  test("istemci: 429'da yeniden dener; geçerli yetki varken belirteç istenmez, yenileme reddedilirse bağlantı düşer", async () => {
    fake.bills.set("401", bill("401"));
    fake.throttle = 2;
    await run();
    assert.equal((await rows()).length, 1);
    assert.ok(fake.requests.filter((x) => x.startsWith("purchase_bills?")).length >= 3, "429'lar yeniden denendi");
    // Kayıtlı belirteç geçerli: hiç belirteç istenmez (parolayla giriş diye bir yol yok)
    assert.deepEqual(fake.grants, []);

    // Süresi dolmuş belirteç: refresh_token ile yenilenir
    await seedToken({ access: "eski", refresh: "eski-yenileme", expiresAt: Date.now() - 60_000 });
    fake.grants = [];
    await run();
    assert.deepEqual(fake.grants, ["refresh_token"]);

    // Yenileme kalıcı olarak reddedilirse (invalid_grant: izin kaldırıldı ya da 30 gün doldu) kayıtlı oturum silinir
    // ve eşitleme "yeniden bağlayın" diyerek durur; parolayla giriş denenmez
    await seedToken({ access: "eski", refresh: "eski-yenileme", expiresAt: Date.now() - 60_000 });
    fake.rejectRefresh = true;
    fake.grants = [];
    const failed = await sync.syncParasut("manual");
    assert.equal(failed.ok, false);
    assert.deepEqual(fake.grants, ["refresh_token"]);
    assert.match("error" in failed ? failed.error : "", /yeniden bağlayın/i);
    const [row] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.token"));
    assert.equal(row, undefined, "iptal edilen yetki silindi (işlem geri almadı)");
  });

  // ---------------------------------------------------------------- Oturum: bağlı değil, bağlama

  const stateRow = async (key: string) => (await db.select().from(s.integrationState).where(eq(s.integrationState.key, key)))[0];
  /** Hesap hiç bağlanmamış: kayıtlı oturum yok */
  const forgetOidc = () => db.delete(s.integrationState).where(eq(s.integrationState.key, "parasut.token"));
  /** Kayıtlı belirtecin erişim değeri (hangi oturumla gidildiğini karşılaştırmak için) */
  async function storedAccess(key: string): Promise<string | null> {
    const { open } = await import("../src/server/secret-box");
    const sealed = ((await stateRow(key))?.value as { sealed?: string } | undefined)?.sealed;
    const plain = sealed ? open(sealed) : null;
    return plain ? (JSON.parse(plain) as { access: string }).access : null;
  }

  test("hesap bağlı değilse istek atılmaz: açık “Paraşüt hesabını bağla” hatası", async () => {
    const client = await import("../src/server/parasut/client");
    await forgetOidc();
    fake.bills.set("501", bill("501"));
    assert.deepEqual(await client.parasutConnection(), { connected: false, refreshedAt: null, stale: false });
    const r = await sync.syncParasut("manual");
    assert.equal(r.ok, false);
    assert.match("error" in r ? r.error : "", /Paraşüt hesabı bağlı değil/);
    assert.match("error" in r ? r.error : "", /“Paraşüt hesabını bağla”/);
    assert.deepEqual(fake.grants, [], "belirteç istenmedi");
    assert.deepEqual(fake.requests, [], "API'ye gidilmedi");
    assert.equal((await rows()).length, 0);
  });

  test("hesabı bağlama: yetki kodu belirtece çevrilir, sonraki eşitlemeler o oturumla gider ve yenilenir", async () => {
    const client = await import("../src/server/parasut/client");
    const connect = await import("../src/server/parasut/connect");
    await forgetOidc();
    fake.bills.set("502", bill("502"));

    // Yönetici "Paraşüt hesabını bağla"ya basar; Paraşüt onay verip yetki koduyla döner
    const to = new URL(await connect.startParasutConnect("tuzla", "Patron"));
    assert.equal(to.origin + to.pathname, `${BASE}/oauth/authorize`);
    await connect.finishParasutConnect({ code: "kod-1", state: to.searchParams.get("state") });
    assert.deepEqual(fake.grants, ["authorization_code"]);
    const conn = await client.parasutConnection();
    assert.equal(conn.connected, true);
    assert.ok(conn.refreshedAt, "son yenilenme yazıldı");

    // Sonraki eşitleme kayıtlı oturumla gider: yenileme istenmez
    const access = await storedAccess("parasut.token");
    fake.grants = [];
    fake.bearers = [];
    await run();
    assert.equal((await rows()).length, 1);
    assert.deepEqual(fake.grants, []);
    assert.ok(fake.bearers.length && fake.bearers.every((b) => b === access), "API'ye kayıtlı oturumun belirteciyle gidildi");

    // Süresi dolunca refresh_token ile yenilenir
    await seedToken({ access: "eski", refresh: "eski-yenileme", expiresAt: Date.now() - 60_000 });
    fake.grants = [];
    await run();
    assert.deepEqual(fake.grants, ["refresh_token"]);

    // Aynı state ikinci kez kullanılamaz (bekleyen istek tek kullanımlık)
    await assert.rejects(connect.finishParasutConnect({ code: "kod-2", state: to.searchParams.get("state") }), /bulunamadı ya da süresi doldu/);
  });

  test("bağlanma isteği state'e ve başlatan oturuma bağlı: uydurma state harcayamaz, başka oturum tamamlayamaz", async () => {
    const connect = await import("../src/server/parasut/connect");
    await forgetOidc();
    const pendingKeys = async () =>
      (await db.select({ key: s.integrationState.key }).from(s.integrationState)).map((r) => r.key).filter((k) => k.startsWith("parasut.connect"));

    const first = new URL(await connect.startParasutConnect("tuzla", "Patron", 7));
    const second = new URL(await connect.startParasutConnect("tuzla", "Patron", 7));
    assert.equal((await pendingKeys()).length, 1, "aynı hesabın yeni isteği öncekinin yerine geçti");
    assert.ok(!(await pendingKeys()).some((k) => k.includes(second.searchParams.get("state")!)), "state'in kendisi yazılmadı");
    await assert.rejects(connect.finishParasutConnect({ code: "k", state: first.searchParams.get("state") }, undefined, { userId: 7 }), /bulunamadı/);

    // Uydurma state: kayıt bulunmaz, gerçek istek yerinde kalır
    await assert.rejects(connect.finishParasutConnect({ code: "k", state: "uydurma" }, undefined, { userId: 7 }), /bulunamadı/);
    await assert.rejects(connect.finishParasutConnect({ code: "k", state: null }, undefined, { userId: 7 }), /state yok/);
    assert.equal((await pendingKeys()).length, 1, "yanlış state başkasının isteğini harcamadı");

    // Başka bir yöneticinin oturumu tamamlayamaz; istek de harcanır (yeniden başlatılır)
    await assert.rejects(connect.finishParasutConnect({ code: "k", state: second.searchParams.get("state") }, undefined, { userId: 8 }), /başka bir oturumda/);
    assert.deepEqual(await pendingKeys(), []);
    assert.deepEqual(fake.grants, [], "kod belirtece çevrilmedi");

    const third = new URL(await connect.startParasutConnect("tuzla", "Patron", 7));
    assert.deepEqual(await connect.finishParasutConnect({ code: "kod-3", state: third.searchParams.get("state") }, undefined, { userId: 7 }), { by: "Patron", account: "tuzla", question: null });
    assert.deepEqual(fake.grants, ["authorization_code"]);

    // Eski sürümün tek kaydı ve süresi geçmiş istekler temizlenir
    await db.insert(s.integrationState).values({ key: "parasut.connect", value: { sealed: "x" } });
    await db.insert(s.integrationState).values({ key: "parasut.connect:eski", value: { sealed: "x" }, updatedAt: new Date(Date.now() - 11 * 60_000) });
    await connect.startParasutConnect("tuzla", "Patron", 7);
    assert.equal((await pendingKeys()).length, 1, "yalnız yeni istek kaldı");
  });

  test("yanlış yazılmış isteğe bağlı adres eşitlemeyi durdurmaz; hesabı bağlama açık hatayla başlamaz", async () => {
    const connect = await import("../src/server/parasut/connect");
    process.env.PARASUT_REDIRECT_URI = "http://ladmin.laffogato.net/geri";
    try {
      fake.bills.set("505", bill("505"));
      await assert.rejects(connect.startParasutConnect("tuzla", "Patron"), /PARASUT_REDIRECT_URI geçerli bir https adresi değil/);
      // Kayıtlı oturumun yenilenmesi dönüş adresine bakmaz: eşitleme sürer
      await seedToken({ access: "eski", refresh: "eski-yenileme", expiresAt: Date.now() - 60_000 });
      fake.grants = [];
      await run();
      assert.deepEqual(fake.grants, ["refresh_token"]);
      assert.equal((await rows()).length, 1);
    } finally {
      delete process.env.PARASUT_REDIRECT_URI;
    }
  });

  // ---------------------------------------------------------------- Eşitleme sürerken silinen kategori (P6a)

  test("eşitleme sürerken seçilen kategori Ayarlar'dan silinir: fatura \"Diğer\" ile açılır ve kontrol bekler, çalışma durmaz", async () => {
    const actions = await import("../src/server/actions/invoice-categories");
    const { readInvoiceCategories } = await import("../src/server/invoice-categories");
    const CATEGORY = "Süt alımları";
    const listed = async () => (await readInvoiceCategories(db)).map((c) => c.key);
    /** Kategori ve ona yazan kural var; eşitleme (listesini okumuş) `fn`'de faturayı yazmak üzereyken ikisi de silinir */
    const runWhileDeleting = async (fn: string) => {
      const cats = await readInvoiceCategories(db);
      const saved = await actions.saveInvoiceCategories(
        [...cats.map(({ key, name, active }) => ({ key, name, role: null, active })), { key: null, name: CATEGORY, role: "gider", active: true }],
        cats.map(({ key, name, active }) => ({ key, name, active })),
      );
      assert.ok(saved.ok, JSON.stringify(saved));
      await db.insert(s.parasutCategoryRules).values({ matchType: "supplier", pattern: "sütaş", category: CATEGORY, priority: 1 });
      const tx = db.transaction.bind(db);
      let deleted = false;
      Object.assign(db, {
        transaction: async (...args: Parameters<typeof db.transaction>) => {
          if (!deleted && new Error().stack?.includes(fn)) {
            deleted = true;
            await db.delete(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.category, CATEGORY));
            const r = await actions.deleteInvoiceCategory(CATEGORY);
            assert.ok(r.ok, JSON.stringify(r));
          }
          return tx(...args);
        },
      });
      try {
        await run();
      } finally {
        delete (db as { transaction?: unknown }).transaction;
      }
      assert.ok(deleted, `${fn}: kategori faturanın işleminden hemen önce silindi`);
      assert.ok(!(await listed()).includes(CATEGORY));
    };
    const check = (r: typeof s.invoices.$inferSelect) => {
      assert.deepEqual([r.category, r.needsReview], ["Diğer", true]);
      assert.match(r.note ?? "", /kategori: seçilen kategori silinmiş/);
    };
    // Gider faturası; aynı çalışmanın ikinci faturası da yazılır
    fake.bills.set("881", bill("881"));
    fake.bills.set("882", bill("882", { date: daysAgo(4), lines: [milk("882")] }));
    await runWhileDeleting("applyDraft");
    const bills = await rows();
    assert.deepEqual(bills.map((r) => r.externalId).sort(), ["881", "882"]);
    check(bills.find((r) => /silinmiş/.test(r.note ?? ""))!);
    assert.ok(bills.every((r) => r.category !== CATEGORY), "listede olmayan kategoriyle fatura kalmadı");
    // İçeri alınmamış e-fatura
    await db.delete(s.invoices);
    fake.bills.clear();
    await eFaturaImleci();
    fake.eInvoices.set("883", eInvoice("883"));
    await runWhileDeleting("applyEInvoice");
    const [e] = await rows();
    assert.equal(e.eInvoiceId, "883");
    check(e);
  });

  // ---------------------------------------------------------------- Bağlantı ayarları (panelden)

  test("bağlantı ayarları: panel ortamı ezer; istemci değişince oturum silinir; faturalı kurulumda firma değişmez", async () => {
    const client = await import("../src/server/parasut/client");
    const config = await import("../src/server/parasut/config");
    const actions = await import("../src/server/actions/parasut");
    // Yalnız ortam: eşitleme bugünkü gibi
    assert.equal((await config.readParasutConfig("tuzla")).clientId, "test-istemci");
    assert.equal((await client.parasutConnection()).connected, true);

    // Yeni client_id ve secret panelden: kayıtlı oturum ve yarım bağlanma isteği silinir, secret şifreli durur
    await db.insert(s.integrationState).values({ key: "parasut.connect", value: { sealed: "x" } });
    const saved = await actions.saveParasutSettings({ clientId: "panel-istemci", clientSecret: "panel-GIZLI-sir", companyId: COMPANY, syncFrom: "" });
    assert.ok(saved.ok && saved.data.forgotSession, JSON.stringify(saved));
    assert.equal(await stateRow("parasut.token"), undefined, "eski istemcinin oturumu silindi");
    assert.equal(await stateRow("parasut.connect"), undefined);
    const cfg = await config.readParasutConfig("tuzla");
    assert.equal(cfg.clientId, "panel-istemci");
    assert.equal(cfg.clientSecret, "panel-GIZLI-sir");
    assert.equal(cfg.companyId, COMPANY, "firma ortamdan");
    assert.equal(JSON.stringify((await stateRow("parasut.settings"))?.value).includes("panel-GIZLI-sir"), false, "secret şifreli");
    const [log] = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Paraşüt bağlantı ayarları"));
    assert.ok(log?.detail && !log.detail.includes("panel-GIZLI-sir"), "işlem geçmişinde secret yok");
    assert.deepEqual(await client.parasutConnection(), { connected: false, refreshedAt: null, stale: false });
    const view = await config.parasutSettingsView("tuzla");
    assert.equal(JSON.stringify(view).includes("panel-GIZLI-sir"), false);
    assert.equal(view.clientSecret.source, "panel");

    // Paraşüt'ten fatura geldi: firma numarası değişmez, imleç kalır
    fake.bills.set("601", bill("601"));
    await seedToken({ clientId: "panel-istemci" });
    await run();
    const cursor = await stateRow("parasut.cursor");
    assert.ok(cursor, "imleç yazıldı");
    const blocked = await actions.saveParasutSettings({ clientId: "panel-istemci", clientSecret: "", companyId: "111111", syncFrom: "" });
    assert.equal(blocked.ok, false);
    assert.match(!blocked.ok ? blocked.error : "", /firma numarası panelden değiştirilemez/);
    assert.ok(await stateRow("parasut.cursor"), "imleç duruyor");
  });

  test("bağlantı ayarları: Paraşüt faturası yokken firma değişir ve eşitleme imleci sıfırlanır, oturum kalır", async () => {
    const config = await import("../src/server/parasut/config");
    const actions = await import("../src/server/actions/parasut");
    await db.insert(s.integrationState).values({ key: "parasut.cursor", value: { lastIssueDate: daysAgo(3) } });
    const r = await actions.saveParasutSettings({ clientId: "test-istemci", clientSecret: "", companyId: "111111", syncFrom: "" });
    assert.ok(r.ok && r.data.resetCursor && !r.data.forgotSession, JSON.stringify(r));
    assert.equal(await stateRow("parasut.cursor"), undefined, "imleç sıfırlandı");
    assert.ok(await stateRow("parasut.token"), "oturum kaldı");
    assert.equal((await config.readParasutConfig("tuzla")).companyId, "111111");
  });
});
