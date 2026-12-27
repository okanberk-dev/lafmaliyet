// Yönetim konsolunun şube işlemleri iki dilde (docs/DIL.md), gerçek Postgres'te: "Bilgisayara kur", ilk personel, kasayı
// serbest bırakma, düzenleme, kapatma ve silme. Aynı iş Türkçe ve İngilizce kullanan asıl yöneticiyle iki eş şubede yapılır.
// - Ret kişinin dilinde; ekranın cümlenin başına bakarak tanıdığı iki onay (kurulu kasa, AsilPOS'tan çıkış) iki dilde
//   aynı önekle gelir.
// - İşlem geçmişi ve şubeye yazılanlar dile bağlı değil; gitmeyen e-postanın nedeni ekranda kişinin dilinde, geçmişte Türkçe.
// - Kayıtların indirilmesinde ret kişinin dilinde, dosya iki dilde aynı.
//
// DIL_KONSOL_SUBE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { desc, eq, gt } from "drizzle-orm";

import { YENI_KURULUM_ONEKI, yeniKurulumOnayi } from "../src/lib/asilpos/kasa-durumu";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { POS_OFF_CONFIRM_PREFIX, posOffConfirmText } from "../src/lib/pos/tills";
import { KAPALI_AY_ENGELI } from "../src/lib/sube-silme";
import * as s from "../src/server/db/schema";

import { dilOrtami, type DilOrtami } from "./helpers/dil-db";

const SERVER_URL = process.env.DIL_KONSOL_SUBE_TEST_DATABASE_URL;
const ASIL = "asil@ornek.com";
const PAROLA = "Konsol-Dil-Denemesi-4821";
const DILLER = ["tr", "en"] as const;
/** İki eş şube: her dilin işi kendi şubesinde (adlarında dile bağlı söz yok) */
const SUBE: Record<Dil, { id: string; name: string }> = { tr: { id: "limanbir", name: "Limanbir" }, en: { id: "limaniki", name: "Limaniki" } };

describe("Konsolun şube işlemleri iki dilde", { skip: !SERVER_URL && "DIL_KONSOL_SUBE_TEST_DATABASE_URL yok" }, () => {
  let o: DilOrtami;
  let asil = 0;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let eylem: typeof import("../src/server/actions/branches");

  before(async () => {
    o = await dilOrtami(SERVER_URL!, `lm_dil_konsol_sube_${process.pid}`, ASIL);
    const passwordHash = await (await import("../src/server/auth/password")).hashPassword(PAROLA);
    [{ id: asil }] = await o.db.insert(s.users).values({ name: "Asil", email: ASIL, role: "admin", passwordHash, lastLoginAt: new Date() }).returning({ id: s.users.id });
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    eylem = await import("../src/server/actions/branches");
    for (const [i, dil] of DILLER.entries()) await o.db.insert(s.branches).values({ ...SUBE[dil], kind: "fiziksel", posSource: "asilpos", sortOrder: 10 + i, active: true });
  });
  after(async () => o?.kapat());

  /** Asıl yönetici konsolda, dili `dil` (Türkçe: seçmemiş) */
  async function konsolda<T>(dil: Dil, fn: () => Promise<T>): Promise<T> {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, asil));
    const [kisi] = await o.db.select().from(s.users).where(eq(s.users.id, asil));
    o.yeniTarayici();
    await dal.startSession(kisi);
    await dal.startYonetimSession(kisi);
    o.yeniIstek();
    return tutucu.kisiDeposu.run({}, fn);
  }
  const sonNo = async () => (await o.db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0]?.id ?? 0;
  const eslik = (x: unknown, dil: Dil) => JSON.parse(JSON.stringify(x).replaceAll(SUBE[dil].name, "SUBE").replaceAll(SUBE[dil].id, "sube")) as unknown;

  /** Aynı iş iki dilde; `sube` o dilin şubesi */
  async function ikisinde<T>(is: (sube: { id: string; name: string }) => Promise<T>): Promise<Record<Dil, T>> {
    return { tr: await konsolda("tr", () => is(SUBE.tr)), en: await konsolda("en", () => is(SUBE.en)) };
  }
  /** Ret iki dilde; İngilizcesinde Türkçe söz yok */
  async function ret(ad: string, is: (sube: { id: string; name: string }) => Promise<{ ok: boolean; error?: string }>, tr: string, en: string) {
    const r = await ikisinde(is);
    assert.deepEqual(eslik(r.tr, "tr"), { ok: false, error: tr }, ad);
    assert.deepEqual(eslik(r.en, "en"), { ok: false, error: en }, ad);
    assert.deepEqual(turkceKalanlar(en.replace(/Tuzla|SUBE/g, ""), TURKCE_ASCII), [], ad);
  }
  /** Başarılı iş iki dilde: yanıt ve işlem geçmişi (şubenin adı dışında) aynı, geçmiş Türkçe */
  async function basari<T extends { ok: boolean }>(ad: string, is: (sube: { id: string; name: string }) => Promise<T>, gecmis: [string, string][]): Promise<Record<Dil, T>> {
    const out = {} as Record<Dil, T>;
    for (const dil of DILLER) {
      const once = await sonNo();
      out[dil] = await konsolda(dil, () => is(SUBE[dil]));
      assert.equal(out[dil].ok, true, `${ad}, ${dil}: ${JSON.stringify(out[dil])}`);
      const satirlar = await o.db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).where(gt(s.activityLog.id, once)).orderBy(s.activityLog.id);
      assert.deepEqual(eslik(satirlar.map((x) => [x.action, x.detail]), dil), gecmis, `${ad}, ${dil}`);
    }
    return out;
  }

  test("bilgisayara kur: retler, e-postası gitmeyen kurulum, kurulu kasanın onayı", async () => {
    await ret("online kanal", () => eylem.sendBranchInstall({ id: "online" }), "AsilPOS kurulumu yalnız açık fiziksel şubede", "AsilPOS can be set up only in an open physical branch");
    await ret("adres yok", (b) => eylem.sendBranchInstall({ id: b.id }), "Şubenin e-postasını yazın", "Enter the branch’s email");
    await ret("yöneticinin adresi", (b) => eylem.sendBranchInstall({ id: b.id, email: ASIL }), "Bu e-posta başka bir hesapta kayıtlı; şube için ayrı bir adres yazın", "This email belongs to another account; use a separate address for the branch");

    // E-posta gönderimi kurulu değil: neden ekranda kişinin dilinde, işlem geçmişinde Türkçe
    const NEDEN = "E-posta gönderimi kurulu değil (RESEND_API_KEY)";
    const kur = await basari("kurulum", (b) => eylem.sendBranchInstall({ id: b.id, email: `${b.id}@ornek.com` }), [["AsilPOS kurulumu gönderildi", `SUBE · sube@ornek.com (e-posta gitmedi: ${NEDEN})`]]);
    const { mailError: tr, ...yanitTr } = kur.tr.ok ? kur.tr.data : assert.fail();
    const { mailError: en, ...yanitEn } = kur.en.ok ? kur.en.data : assert.fail();
    assert.deepEqual([tr, en], [NEDEN, "Email sending isn’t set up (RESEND_API_KEY)"]);
    const sabit = (x: object, dil: Dil) => Object.keys(eslik(x, dil) as object).sort();
    assert.deepEqual(sabit(yanitEn, "en"), sabit(yanitTr, "tr"));
    assert.deepEqual([yanitEn.account, yanitEn.girisHesabi, yanitEn.uzaktan], [yanitTr.account, yanitTr.girisHesabi, yanitTr.uzaktan]);

    // Kasa kurulmuş: aynı önek, ardından kişinin dilinde soru
    await o.db.update(s.asilposInstalls).set({ usedAt: new Date() });
    const sor = await ikisinde((b) => eylem.sendBranchInstall({ id: b.id }));
    for (const dil of DILLER) {
      const r = sor[dil];
      assert.ok(!r.ok && r.error.startsWith(YENI_KURULUM_ONEKI), JSON.stringify(r));
      assert.equal(r.error.slice(YENI_KURULUM_ONEKI.length).trim(), yeniKurulumOnayi({ durum: "kurulu", sonGun: null, bekleyen: null }, dil));
      if (dil === "en") assert.deepEqual(turkceKalanlar(r.error.slice(YENI_KURULUM_ONEKI.length), TURKCE_ASCII), []);
    }
  });

  test("ilk personel ve kasayı serbest bırakma: retler kişinin dilinde, geçmiş Türkçe", async () => {
    const kisi = (pin: string) => [{ rol: "patron" as const, ad: "Alex", pin }];
    await ret("örnek PIN", (b) => eylem.saveBranchStaff({ id: b.id, personel: kisi("1897") }), "Patron: Bu PIN kasanın deneme dönemindeki örnek PIN'i, herkes biliyor: başka bir PIN seçin", "Owner: this is the till’s sample PIN from the trial period and everyone knows it. Choose another PIN");
    await ret("online kanalın personeli", () => eylem.saveBranchStaff({ id: "online", personel: [] }), "İlk personel yalnız açık fiziksel şubede ayarlanır", "First staff can be set up only in an open physical branch");
    await basari("personel", (b) => eylem.saveBranchStaff({ id: b.id, personel: [...kisi("4821"), { rol: "kasiyer", ad: "Sam", pin: "7395" }] }), [["İlk personel ayarlandı", "SUBE · Patron, Barista"]]);

    await ret("kanalın kasası", () => eylem.releaseBranchTill({ id: "online", ad: "x" }), "Kasa yalnız fiziksel şubede olur", "Only a physical branch has a till");
    await ret("kurulu değil", () => eylem.releaseBranchTill({ id: "nairobi", ad: "Nairobi" }), "Bu şubede kurulu kasa yok; serbest bırakılacak bir şey yok", "This branch has no till set up; there is nothing to release");
    await ret("adı eksik", (b) => eylem.releaseBranchTill({ id: b.id, ad: b.name.slice(1) }), "Onay için şubenin adını tam yazın", "Type the branch’s full name to confirm");
    await basari("serbest bırak", (b) => eylem.releaseBranchTill({ id: b.id, ad: ` ${b.name.toLocaleUpperCase("tr-TR")} ` }, { password: PAROLA }), [["Kasa serbest bırakıldı", "SUBE · kasa anahtarı yenilendi"]]);
  });

  test("düzenleme: profil ve kapatma kuralları, AsilPOS'tan çıkışın onayı iki dilde aynı önekle", async () => {
    await ret("sabit kayıt kapatılmaz", () => eylem.updateBranch({ id: "tuzla", active: false }), "Tuzla kapatılamaz: panelin ciroyu bölmesi buna bağlı", "Tuzla can’t be closed: the panel splits sales by it");
    await ret("kanalın profili", () => eylem.updateBranch({ id: "online", sahiplik: "franchise", sahipAdi: "Robin" }), "Ülke, iş türü, dil ve sahiplik yalnız fiziksel şubede", "Only a physical branch has a country, business type, language and ownership");
    await ret("siteye bağlı şube", () => eylem.updateBranch({ id: "tuzla", isTuru: "perakende", sektor: "ev_yasam" }), "Siteye bağlı şubenin ülkesi ve iş türü değişmez", "The country and business type of a branch linked to the website can’t be changed");
    await ret("sahipsiz franchise", (b) => eylem.updateBranch({ id: b.id, sahiplik: "franchise" }), "Franchise sahibinin adını yazın", "Enter the franchise owner’s name");
    await ret("kanala dönen şubede kasa", (b) => eylem.updateBranch({ id: b.id, kind: "online", posSource: "asilpos" }), "Online kanalın kasası olmaz; kasa kaynağını “Kasa yok” seçin", "The online channel has no till; choose “No till”");

    // Şube AsilPOS'u kullanıyor (gün sonu geldi): çıkış onayı
    const z = { zNo: 1, receipts: 1, zTotal: 100, cash: 100, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    for (const dil of DILLER) await o.db.insert(s.posDayReports).values({ date: "2026-11-27", branchId: SUBE[dil].id, z, payments: [], ikram: [], source: "asilpos", receivedAt: new Date() });
    const cik = await ikisinde((b) => eylem.updateBranch({ id: b.id, kind: "online", posSource: "yok" }));
    assert.deepEqual(cik.tr, { ok: false, error: posOffConfirmText(SUBE.tr.name) });
    assert.ok(!cik.en.ok && cik.en.error.startsWith(`${POS_OFF_CONFIRM_PREFIX} ${SUBE.en.name} has AsilPOS days or a switch-over day.`), JSON.stringify(cik.en));
    assert.deepEqual(turkceKalanlar(cik.en.error.slice(POS_OFF_CONFIRM_PREFIX.length).replaceAll(SUBE.en.name, ""), TURKCE_ASCII), []);

    await basari("kapat", (b) => eylem.updateBranch({ id: b.id, active: false }), [["Şube güncellendi", "SUBE · kapatıldı"]]);
    await basari("yeniden aç", (b) => eylem.updateBranch({ id: b.id, active: true }), [["Şube güncellendi", "SUBE · açıldı"]]);
  });

  test("silme: sabit kayıt, açık şube, yanlış ad ve taşımanın engelleri; Silinenler'e taşıma iki dilde aynı", async () => {
    await ret("sabit", () => eylem.deleteBranch({ id: "tuzla" }), "Tuzla silinemez", "Tuzla can’t be deleted");
    await ret("sabit taşınmaz", () => eylem.moveBranchToTrash({ id: "tuzla", confirmName: "Tuzla" }), "Tuzla silinemez", "Tuzla can’t be deleted");
    const tasi = (ad?: string) => (b: { id: string; name: string }) => eylem.moveBranchToTrash({ id: b.id, confirmName: ad ?? ` ${b.name.toLocaleUpperCase("tr-TR")}` });
    await ret("açık şube", tasi(), "Önce şubeyi kapatın", "Close the branch first");
    for (const dil of DILLER) await o.db.update(s.branches).set({ active: false }).where(eq(s.branches.id, SUBE[dil].id));
    await ret("ad tutmuyor", tasi("Other"), "Yazdığınız ad şubenin adıyla aynı değil", "The name you typed isn’t the same as the branch’s name");

    // Kapanmış ayda kaydı olan şube taşınmaz (neden ayın adıyla, kişinin dilinde)
    await o.db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { "2026-11": { at: new Date().toISOString(), by: "Test" } } } });
    await ret("kapanmış ay", tasi(), KAPALI_AY_ENGELI(["2026-11"], "tasima", "tr"), KAPALI_AY_ENGELI(["2026-11"], "tasima", "en"));
    await o.db.delete(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY));

    // Hemen silme: gün sonu olan şube taşınır, yanıt iki dilde aynı
    const sil = await ikisinde((b) => eylem.deleteBranch({ id: b.id }));
    assert.deepEqual(eslik(sil.en, "en"), eslik(sil.tr, "tr"));
    assert.ok(sil.en.ok && !sil.en.data.silindi, JSON.stringify(sil.en));

    await basari("taşı", tasi(), [["Şube Silinenler'e taşındı", "SUBE (sube)"]]);
    await ret("iki kez taşınmaz", tasi(), "SUBE zaten Silinenler'de", "SUBE is already in Deleted branches");
    await ret("Silinenler'deki hemen silinmez", (b) => eylem.deleteBranch({ id: b.id }), "SUBE zaten Silinenler'de", "SUBE is already in Deleted branches");
  });

  test("kayıtları indir: ret kişinin dilinde, dosya iki dilde aynı", async () => {
    const { GET } = await import("../src/app/yonetim/sube-kayitlari/route");
    const iste = (id: string, site?: string) => {
      const url = new URL(`http://konsol.test/yonetim/sube-kayitlari?id=${id}`);
      return GET({ nextUrl: url, headers: new Headers(site ? { "sec-fetch-site": site } : {}) } as never);
    };
    const oku = async (r: Response) => [r.status, await r.text()] as const;
    for (const [dil, yok, konsol] of [
      ["tr", "Şube bulunamadı", "Dosya yalnız Yönetim konsolunun kendi sayfasından indirilir"],
      ["en", "Branch not found", "The file can only be downloaded from the Management console’s own page"],
    ] as const) {
      assert.deepEqual(await konsolda(dil, async () => oku(await iste("yok-boyle"))), [404, yok]);
      assert.deepEqual(await konsolda(dil, async () => oku(await iste("9 x"))), [404, yok]);
      assert.deepEqual(await konsolda(dil, async () => oku(await iste(SUBE[dil].id, "cross-site"))), [403, konsol]);
    }
    const AN = /\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d(:?\d\d)?)?/g;
    const [tr, en] = [await konsolda("tr", async () => oku(await iste("nairobi"))), await konsolda("en", async () => oku(await iste("nairobi")))];
    assert.equal(tr[0], 200);
    assert.equal(en[1].replace(AN, "AN"), tr[1].replace(AN, "AN"));
    // Oturumsuz istek: giriş sayfasının dili (çerez yoksa Türkçe). Rota tutucusunu kendi kurar
    const YALNIZ_ASIL = { tr: "Bu dosyayı yalnız asıl yönetici Yönetim konsolundan indirebilir", en: "Only the primary admin can download this file, from the Management console" };
    o.yeniTarayici();
    assert.deepEqual(await oku(await iste("nairobi")), [403, YALNIZ_ASIL.tr]);
    // Panel oturumuyla gelen, şubelerle sınırlı yönetici: hata sayfası değil, kendi dilinde ret
    const [sinirli] = await o.db.insert(s.users).values({ name: "Robin", email: "robin@ornek.com", role: "admin", branchScoped: true, locale: "en", passwordHash: "x", lastLoginAt: new Date() }).returning();
    await o.db.insert(s.userBranchScopes).values({ userId: sinirli.id, branchId: "nairobi" });
    await dal.startSession(sinirli);
    o.yeniIstek();
    assert.deepEqual(await oku(await iste("nairobi")), [403, YALNIZ_ASIL.en]);
    const [son] = await o.db.select({ action: s.activityLog.action }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1);
    assert.equal(son.action, "Şube kayıtları indirildi");
  });
});
