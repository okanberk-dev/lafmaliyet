// Ayarlar'ın iş, hata, yedek ve geçmiş bölümlerinin eylemleri, "Daha eski kayıtlar" ve mağaza yöneticisinin Yardım'ındaki
// işletme geneli sorular gerçek Postgres'te (docs/DIL.md): ileti ve etiket okuyanın dilinde, işlem geçmişine yazılan satır
// Türkçe. Türkçesi ekranlar çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-ayarlar-isler).
//
// DIL_AYARLAR_ISLER_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ayarlar-isler-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as s from "../src/server/db/schema";

import { okunanSozler } from "./helpers/kafe-sozu";
import { sade } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const URL_ = process.env.DIL_AYARLAR_ISLER_TEST_DATABASE_URL;
const PAROLA = "Uydurma-Parola-42";

describe("Ayarlar'ın iş, hata, yedek ve geçmiş eylemleri okuyanın dilinde", { skip: !URL_ && "DIL_AYARLAR_ISLER_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  let kisi = 0;

  before(async () => {
    istemciKancalari("/panel/yardim");
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    o = await kur(URL_!, `lm_dil_ayarlar_isler_${process.pid}`, "verili");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    const { hashPassword } = await import("../src/server/auth/password");
    [{ id: kisi }] = await o.db.insert(s.users).values({ email: "alex@ornek.com", name: "Alex Full", role: "admin", passwordHash: await hashPassword(PAROLA) }).returning({ id: s.users.id });
    for (const [id, name] of [["tuzla", "North"], ["marina", "South"]]) await o.db.update(s.branches).set({ name }).where(eq(s.branches.id, id));
  });
  after(async () => {
    await o?.kapat();
  });

  /** Dil seçmemiş (null) ya da seçmiş yönetici, seçicide `sube` */
  const gir = async (dil: Dil | null, sube: string = ALL_BRANCHES) => {
    await o.db.update(s.users).set({ locale: dil, failedLogins: 0, lockedUntil: null, lockStreak: 0 }).where(eq(s.users.id, kisi));
    await girisYap(o, kisi, sube);
  };
  const kayitlar = async () => (await o.db.select({ kim: s.activityLog.userName, islem: s.activityLog.action, ayrinti: s.activityLog.detail }).from(s.activityLog).orderBy(s.activityLog.id)).map((r) => ({ ...r }));
  const hatasi = async (is: () => Promise<{ ok: boolean; error?: string }>) => {
    const r = await tutucuyla(is);
    assert.equal(r.ok, false);
    return r.error ?? "";
  };

  /** Yöneticinin bu bölümlerden yaptığı işler; her koşu aynı kayıtlarla başlar */
  async function senaryo(dil: Dil | null) {
    const { prepareBackupDownload, prepareStoredBackupDownload } = await import("../src/server/actions/backup");
    const { resolveAllErrorEntries, resolveErrorEntry } = await import("../src/server/actions/error-log");
    const { eskiIslemKayitlari } = await import("../src/server/actions/islem-gecmisi");
    await o.db.execute(sql`TRUNCATE activity_log, error_log RESTART IDENTITY CASCADE`);
    await o.db.insert(s.activityLog).values([
      { userName: "Alex Full", userId: kisi, action: "Satış fiyatı değişti", detail: "Latte · 120 → 130", branchId: "tuzla", at: new Date("2026-11-25T05:00:00Z") },
      { userName: "Alex Full", userId: kisi, action: "Hammadde silindi", detail: "Süt", via: "asistan", at: new Date("2026-11-24T05:00:00Z") },
      { userName: "Sistem", userId: null, action: "Yedek alındı", detail: "41 tablo", at: new Date("2026-11-16T05:00:00Z") },
    ]);
    await gir(dil);
    const g = { tur: null, kisi: null, ara: null, imlec: null, bas: null, bit: null };
    const ret = {
      "parola yanlış": await hatasi(() => prepareBackupDownload({ password: "yanlis", documents: false })),
      "parola çok uzun": await hatasi(() => prepareBackupDownload({ password: "x".repeat(201), documents: false })),
      "yedek yok": await hatasi(() => prepareStoredBackupDownload({ password: PAROLA, name: "baska.json.gz" })),
      "aralık": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "dun" as never })),
      "tür": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ay", tur: "yok" as never })),
      "kişi": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ay", kisi: "yok" as never })),
      "arama": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ay", ara: "x".repeat(400) })),
      "sayfa": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ay", imlec: "yok" })),
      "iki gün": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ozel" })),
      "sıra": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ozel", bas: "2026-11-20", bit: "2026-11-10" })),
      "uzun": await hatasi(() => eskiIslemKayitlari({ ...g, aralik: "ozel", bas: "2024-01-01", bit: "2026-11-10" })),
    };
    await gir(dil);
    const indirme = await tutucuyla(() => prepareBackupDownload({ password: PAROLA, documents: false }));
    assert.equal(indirme.ok, true, JSON.stringify(indirme));
    const eski = await tutucuyla(() => eskiIslemKayitlari({ ...g, aralik: "ay" }));
    assert.ok(eski.ok, JSON.stringify(eski));
    // Yalnız senaryonun üç satırı: parola denemesinin kaydı koşuya göre değişir
    const satirlar = eski.data.kayitlar.filter((k) => ["Satış fiyatı değişti", "Hammadde silindi", "Yedek alındı"].includes(k.action));
    const [ilk] = await o.db.insert(s.errorLog).values(["a", "b", "c"].map((x) => ({ fingerprint: x.repeat(64), source: "server", message: `Error ${x}`, count: 1, firstSeen: new Date(), lastSeen: new Date() })) as never).returning({ id: s.errorLog.id });
    assert.equal((await tutucuyla(() => resolveErrorEntry(ilk.id))).ok, true);
    assert.equal((await tutucuyla(() => resolveAllErrorEntries())).ok, true);
    return { ret, satirlar, kisiler: eski.data.kisiler, kayit: await kayitlar() };
  }

  test("Türkçesi çevrilmeden önceki gibi", async () => {
    altin("dil-ayarlar-isler/eylemler", await senaryo(null));
  });

  test("İngilizce okuyanda ret, gün, kişi ve şube İngilizce; işlem, ayrıntı ve işlem geçmişine yazılan satır Türkçe", async () => {
    const tr = await senaryo(null);
    const en = await senaryo("en");
    assert.deepEqual(en.ret, {
      "parola yanlış": "Wrong password",
      "parola çok uzun": "Wrong password",
      "yedek yok": "Backup not found",
      "aralık": "Invalid period",
      "tür": "Invalid type of entry",
      "kişi": "Invalid person",
      "arama": "The search is too long",
      "sayfa": "Invalid page",
      "iki gün": "Choose the start and end days",
      "sıra": "The start day can’t be after the end day",
      "uzun": "The period can be 366 days at most",
    });
    assert.deepEqual(
      en.satirlar.map((k) => [k.dayLabel, k.time, k.person.name, k.via?.text ?? null, k.subeAdi, k.action, k.detail]),
      [
        ["Today", "08:00", "Alex Full", null, "North", "Satış fiyatı değişti", "Latte · 120 → 130"],
        ["Yesterday", "08:00", "Alex Full", "via the assistant", "Whole business", "Hammadde silindi", "Süt"],
        ["Monday 16 November 2026", "08:00", "System", null, "Whole business", "Yedek alındı", "41 tablo"],
      ],
    );
    assert.equal(en.kisiler?.at(-1)?.label, "Entries without an account (System, old)");
    assert.ok(tr.kayit.some((k) => k.islem === "Hata kaydı"), JSON.stringify(tr.kayit));
    assert.deepEqual(en.kayit, tr.kayit, "kayda yazılan satır kişinin diline bağlı değil");
  });

  test("daha eski kayıtlarda arama: İngilizce ekranda görünen \"assistant\" ve \"System\" kayıttaki karşılığını bulur", async () => {
    await senaryo("en");
    const { eskiIslemKayitlari } = await import("../src/server/actions/islem-gecmisi");
    const ara = async (dil: Dil, soz: string, sube?: string) => {
      await gir(dil, sube);
      const r = await tutucuyla(() => eskiIslemKayitlari({ aralik: "ay", tur: null, kisi: null, ara: soz, imlec: null, bas: null, bit: null }));
      assert.ok(r.ok, JSON.stringify(r));
      return r.data.kayitlar.map((k) => k.action).filter((x) => ["Satış fiyatı değişti", "Hammadde silindi", "Yedek alındı"].includes(x));
    };
    assert.deepEqual(await ara("en", "assistant"), ["Hammadde silindi"]);
    assert.deepEqual(await ara("en", "Assist sut"), ["Hammadde silindi"], "yarım sözcük ve kayıttaki sözle birlikte");
    assert.deepEqual(await ara("en", "System"), ["Yedek alındı"]);
    assert.deepEqual(await ara("en", "asistan"), ["Hammadde silindi"], "kayıttaki söz de bulur");
    assert.deepEqual(await ara("en", "sistem"), ["Yedek alındı"]);
    assert.deepEqual(await ara("en", "ys"), [], "iki harflik parça karşılık getirmez");
    assert.deepEqual(await ara("en", "yst"), ["Yedek alındı"]);
    // Şube seçiliyken iki kayıt da (işletme geneli) kapsam dışı: arama kapsamı genişletmez
    assert.deepEqual(await ara("en", "assistant", "tuzla"), []);
    assert.deepEqual(await ara("en", "System", "tuzla"), []);
    assert.deepEqual(await ara("tr", "assistant"), [], "Türkçe ekranda arama değişmez");
    assert.deepEqual(await ara("tr", "sistem"), ["Yedek alındı"]);
  });

  describe("mağaza yöneticisinin Yardım'ı", () => {
    /** Türk lirasıyla çalışan İngilizce mağaza: Ayarlar açık (yabancı para birimli mağazada kapalı) */
    const LIRALI = "east";
    before(async () => {
      await o.db.insert(s.branches).values({ id: LIRALI, name: "East", kind: "fiziksel", posSource: "asilpos", sortOrder: 5, currency: "TRY", country: "TR", businessType: "perakende", locale: "en", active: true });
    });

    type Soru = { id: string; title: string; text: string; description: ReactNode };
    /** Soru listesine giden gruplar: kapalı cevap ekranda çizilmez, listeye verilen öğeden okunur */
    const gruplar = (n: unknown): { title: string; items: Soru[] }[] => {
      if (Array.isArray(n)) return n.flatMap(gruplar);
      if (!isValidElement<Record<string, unknown>>(n)) return [];
      const g = n.props.groups as { title: string; items: Soru[] }[] | undefined;
      return g ?? Object.values(n.props).flatMap(gruplar);
    };
    /** Kimliğiyle işletme geneli soru: cevabı ve bağlantıları çizilmiş, arama metniyle */
    const yardim = async (dil: Dil | null, sube = LIRALI) => {
      await gir(dil, sube);
      const { default: Sayfa } = await import("../src/app/panel/yardim/page");
      const hepsi = gruplar(await tutucuyla(() => coz(Sayfa()))).flatMap((g) => g.items);
      const soru = (id: string) => {
        const f = hepsi.find((x) => x.id === id);
        assert.ok(f, `${id} yok`);
        return { soru: f.title, arama: f.text, html: sade(renderToStaticMarkup(f.description as ReactElement)) };
      };
      return Object.assign(soru, { kimlikler: hepsi.map((f) => f.id) });
    };
    const KIMLIKLER = ["claude", "sube-ekleme", "hata-kaydi", "yedek"];
    const adresler = (html: string) => [...html.matchAll(/ href="([^"]*)"/g)].map((m) => m[1]);

    const adressiz = (soz: string) => soz.replace(/https?:\/\/\S+|\b(ladmin|yonetim)\.laffogato\.net\S*/g, "");

    test("Türkçesi çevrilmeden önceki gibi, bağlantı ve arama metniyle", async () => {
      const soru = await yardim("tr");
      altin("dil-ayarlar-isler/yardim", Object.fromEntries(KIMLIKLER.map((id) => [id, soru(id)])));
    });

    test("İngilizcesi: Türkçe söz yok, dil işareti yok; bağlantılar, adresler ve sayılar Türkçesininki", async () => {
      const [tr, en] = [await yardim("tr"), await yardim("en")];
      const sayilar = (soz: string) => (soz.match(/\d+/g) ?? []).sort();
      for (const id of KIMLIKLER) {
        const [a, b] = [tr(id), en(id)];
        for (const soz of [b.soru, b.arama, okunanSozler(b.html)]) assert.deepEqual(turkceKalanlar(adressiz(soz), TURKCE_ASCII), [], soz);
        assert.doesNotMatch(b.html, / lang="/, id);
        assert.deepEqual(adresler(b.html), adresler(a.html), id);
        assert.deepEqual(sayilar(b.arama), sayilar(a.arama), id);
      }
      // Ayarlar'ın kapalı olduğu mağazada yalnız ekranı açık olan ikisi
      const kenya = await yardim("en", KENYA.id);
      assert.deepEqual(KIMLIKLER.filter((id) => kenya.kimlikler.includes(id)), ["claude", "sube-ekleme"]);
      assert.equal(kenya("claude").soru, "Asking Claude about the panel");
      // Aranan sözcükler düğmelerin adlarını da bulur
      assert.match(en("yedek").arama, /Settings[\s\S]*Backup[\s\S]*Download backup[\s\S]*Export \(\.xlsx\)/);
      assert.match(en("hata-kaydi").arama, /Error log[\s\S]*Error code[\s\S]*Mark as resolved/);
      assert.match(en("sube-ekleme").arama, /Branches and tills[\s\S]*Branch page[\s\S]*Admins[\s\S]*This is done in the Management console/);
      assert.match(en("claude").arama, /My account[\s\S]*Connected apps/);
    });

    test("dil seçmemiş yöneticide panel Türkçe: cevap mağazanın dilinde, düğme ve ekran adı Türkçesiyle, ayraçta İngilizcesi", async () => {
      const soru = await yardim(null);
      assert.match(soru("hata-kaydi").html, /<strong [^>]*lang="tr"[^>]*>Hata kaydı<\/strong> \(Error log\)/);
      assert.match(soru("hata-kaydi").html, /<strong [^>]*lang="tr"[^>]*>Bir şeyler ters gitti<\/strong> \(Something went wrong\)/);
      assert.match(soru("yedek").html, /<strong [^>]*lang="tr"[^>]*>Yedeği indir<\/strong> \(Download backup\)/);
      assert.match(soru("sube-ekleme").html, /<strong [^>]*lang="tr"[^>]*>Şubeler ve kasalar<\/strong> \(Branches and tills\)/);
      for (const id of KIMLIKLER) {
        const soz = adressiz(okunanSozler(soru(id).html.replace(/<(strong|span)([^>]*) lang="tr"([^>]*)>[^<]*<\/\1>/g, "")));
        assert.deepEqual(turkceKalanlar(soz, TURKCE_ASCII), [], soz);
      }
    });
  });
});
