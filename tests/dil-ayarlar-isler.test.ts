// Ayarlar › Günlük işler, Hata kaydı, Yedek, Veritabanı ve İşlem geçmişi iki dilde (docs/DIL.md): kartlar her durumuyla,
// düğmeler, parola pencereleri, bildirimler, "Daha eski kayıtlar" ve sayfanın bu bölümler için çağırdığı saf işlevler.
// Türkçesi çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-ayarlar-isler), İngilizcesinde Türkçe söz kalmaz; kayıttaki
// metin (işlem, ayrıntı, hatanın kendisi, işin tanınmayan iletisi) iki dilde de yazıldığı gibi.
//
// Çalıştırma: npx tsx --test tests/dil-ayarlar-isler.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, mock, test } from "node:test";

import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { IS_ILETILERI, islerMetinleri, islerOlaylari, islerParcalari, islerTaklitleri, ISLEMLER, pencereHatalari, sunucuKartlari } from "./helpers/ayarlar-isler-cizimleri";
import { okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { olaylariKur, parcalariCiz, SIMDI, type OlaySonucu } from "./helpers/sube-cizimleri";
import { balonlariAc, istemciKancalari } from "./helpers/sunucu-cizimi";

istemciKancalari("/panel/ayarlar");
balonlariAc();
islerTaklitleri();
// Okunamayan kart ve ağacı çözen yardımcının (coz) anahtar uyarısı konsola yazar: testin çıktısı değil
mock.method(console, "error", () => {});
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;
type Olaylar = Record<string, OlaySonucu & { hata: string | null }>;

describe("Ayarlar › Günlük işler, Hata kaydı, Yedek, Veritabanı, İşlem geçmişi", () => {
  const cizim = {} as Record<Dil, Record<string, string>>;
  const olay = {} as Record<Dil, Olaylar>;
  const metin = {} as Record<Dil, Record<string, unknown>>;
  before(async () => {
    const p = await islerParcalari();
    const kartlar = await sunucuKartlari();
    for (const dil of DILLER) {
      cizim[dil] = Object.fromEntries(Object.entries(parcalariCiz(p)).map(([ad, f]) => [ad, f(dil)]));
      for (const [ad, f] of Object.entries(kartlar)) cizim[dil][ad] = await f(dil);
      olay[dil] = {};
      for (const [ad, f] of Object.entries(olaylariKur(p, await islerOlaylari(dil)))) {
        delete pencereHatalari[ad];
        olay[dil][ad] = { ...(await f(dil)), hata: pencereHatalari[ad] ?? null };
      }
      metin[dil] = await islerMetinleri(dil);
    }
  });

  // ---------------------------------------------------------------- Türkçesi aynı

  test("Türkçe çizim çevrilmeden önceki gibi", () => altin("dil-ayarlar-isler/cizimler", Object.fromEntries(Object.entries(cizim.tr).map(([ad, html]) => [ad, turkceIz(html)]))));

  test("dokununca Türkçe bildirim, pencere, dosya ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-ayarlar-isler/dokunuslar", Object.fromEntries(Object.entries(olay.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }]))));

  test("Türkçe saf metinler çevrilmeden önceki gibi", () => altin("dil-ayarlar-isler/metinler", metin.tr));

  // ---------------------------------------------------------------- İngilizcesi eksiksiz

  /** `lang="tr"` ile işaretli parçalar (kayıttaki metin) atılmış HTML */
  function isaretsiz(html: string): string {
    let out = "";
    let i = 0;
    for (;;) {
      const m = /<(\w+)(?: [^>]*)? lang="tr"[^>]*>/.exec(html.slice(i));
      if (!m) return out + html.slice(i);
      const bas = i + m.index;
      out += html.slice(i, bas);
      // Aynı etiketin eşi: iç içe geçen aynı adlar sayılır
      const re = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, "g");
      re.lastIndex = bas;
      let derinlik = 0;
      for (let e = re.exec(html); e; e = re.exec(html)) {
        derinlik += e[1] ? -1 : 1;
        if (!derinlik) break;
      }
      i = re.lastIndex;
    }
  }
  /** İndirilen yedeğin adı da veridir */
  const kalanlar = (metin: string) => {
    const soz = metin.replace(/\S+\.json\.gz/g, "");
    return turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  };
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" ");
  const soz = (html: string) => okunanSozler(html).replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+([:;,.)])/g, "$1").replace(/\( /g, "(");
  /** Kayıttaki metin ve panelin adresleri (/panel/faturalar: hatanın yeri) olmadan */
  const isaretsizSoz = (html: string) => soz(isaretsiz(html)).replace(/\/panel\/[\w/-]+/g, "");
  const degerler = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(degerler) : []);

  test("İngilizcesinde Türkçe söz kalmaz: her kart, düğme, pencere ve bildirim; kayıttaki metin lang=\"tr\" ile işaretli", () => {
    const kalan: string[] = [];
    for (const [ad, html] of Object.entries(cizim.en)) kalan.push(...kalanlar(isaretsizSoz(html)).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olay.en)) for (const m of [isaretsizSoz(r.html), isaretsizSoz(r.pencere ?? ""), bildirim(r)]) kalan.push(...kalanlar(m).map((k) => `dokunuş, ${ad}: ${k}`));
    assert.deepEqual([...new Set(kalan)], []);
    // Sayı da okuyanın dilinde: "%70" ve "0,5 GB" İngilizce ekranda kalmaz
    const sayi = [...Object.entries(cizim.en), ...Object.entries(olay.en).map(([a, r]) => [a, r.html + (r.pencere ?? "")])].flatMap(([ad, html]) => (isaretsizSoz(html).match(/%\d+|\d,\d{1,2}(?!\d)/g) ?? []).map((x) => `${ad}: ${x}`));
    assert.deepEqual(sayi, []);
  });

  test("sayfanın çağırdığı saf işlevlerin İngilizcesinde Türkçe söz kalmaz", () => {
    const { kayıt, ...oteki } = metin.en;
    // Kayıttaki ad, işlem ve ayrıntı veridir
    const sozler = degerler([oteki, (kayıt as object[]).map((k) => ({ ...k, userName: "", action: "", detail: "" }))]).filter((d) => !/^hesap(siz|:\d+)$/.test(d));
    assert.ok(sozler.length > 60, `${sozler.length} metin`);
    assert.deepEqual(sozler.flatMap(kalanlar), []);
  });

  test("Türkçede hiçbir şey lang ile işaretlenmez, not yazılmaz", () => {
    for (const [ad, html] of [...Object.entries(cizim.tr), ...Object.entries(olay.tr).map(([a, r]) => [a, r.html])]) assert.doesNotMatch(html, / lang="/, ad);
  });

  // ---------------------------------------------------------------- Dile bağlı olmayan yanlar

  test("gönderilen değer, renk, simge, bağlantı ve çapa iki dilde aynı", () => {
    for (const [ad, r] of Object.entries(olay.en)) {
      const gonderilen = (x: OlaySonucu) => x.gonderilen.filter((g) => g.ad !== "downloadCsv");
      assert.deepEqual(gonderilen(r), gonderilen(olay.tr[ad]), ad);
      assert.deepEqual(r.bildirimler.map((b) => b.tur), olay.tr[ad].bildirimler.map((b) => b.tur), ad);
    }
    const degismez = (html: string) => [...html.matchAll(/lucide-[a-z0-9-]+| (?:href|id|class|value|dateTime|datetime)="[^"]*"/g)].map((m) => m[0]);
    for (const [ad, html] of Object.entries(cizim.en)) {
      // İşlem listesinin başındaki ve Günlük işler kartındaki not yalnız İngilizcede
      const not = /<p class="[^"]*">(?:Activity entries are|A job’s own message is) kept in Turkish<\/p>/;
      assert.deepEqual(degismez(html.replace(not, "")), degismez(cizim.tr[ad]), ad);
    }
  });

  // ---------------------------------------------------------------- Anahtar metinler

  const varMi = (metinde: string, ...sozler: string[]) => sozler.forEach((s) => assert.ok(metinde.includes(s), `"${s}" yok: ${metinde.slice(0, 1500)}`));
  const kart = (ad: string) => soz(cizim.en[ad]);

  test("Günlük işler: rozetler, son çalışma ve özet", () => {
    varMi(kart("işler, ikisi de çalıştı"), "Daily jobs", "Paraşüt sync", "Morning job", "Ran", "Every morning 07:00–08:00 · last run today 07:30 (1 min 35 sec)", "Every morning 08:00–09:00 · last run today 07:30 (12 sec)", "Both ran this morning", "Staff emails", "no entries in the last 8 days");
    varMi(kart("işler, dünkü çalışma"), "last run yesterday 09:30 (1 min 0 sec)", "The last runs were fine");
    varMi(kart("işler, çalışmadı"), "Didn’t run", "last run 22 Nov 09:30", "The morning job didn’t run");
    varMi(kart("işler, atlandı"), "Skipped");
    varMi(kart("işler, sürüyor"), "Running", "last run today 09:29 (running)", "A job is running now");
    varMi(kart("işler, yarıda kesildi"), "Stopped halfway", "The morning job failed");
    varMi(kart("işler, kısmen"), "Partly", "A step in the morning job failed");
    varMi(kart("işler, hata"), "Error", "The email couldn’t be sent");
    varMi(kart("işler, ilk gün"), "Waiting", "hasn’t run yet", "Waiting for the first run");
    varMi(kart("işler, Paraşüt çalışmadı"), "The Paraşüt job didn’t run");
    varMi(kart("işler, okunamadı"), "The status of the jobs couldn’t be read; refresh the page");
    varMi(kart("işler, anahtar yok"), "Daily jobs aren’t running: the scheduler key is missing", "CRON_SECRET is missing");
    varMi(kart("işler, yerelde"), "Daily jobs run only on the live site");
    varMi(kart("işler, kontrol, ok"), "Sent", "Checklists and karaoke · 10:00, 14:00, 18:00, 22:00 · last run today 07:30");
    varMi(kart("işler, kontrol, skipped"), "Nothing to send");
    varMi(kart("işler, bilinmeyen adım kodu"), "Weekly summary: x9");
    varMi(kart("işler, ikisi de çalıştı"), "Paraşüt integration", "Sync now", "Payments", "Send today’s now");
  });

  test("işin bilinen iletisi zildeki gibi İngilizce; tanınmayan ileti yazıldığı gibi, Türkçe olarak işaretli ve kartta notuyla", async () => {
    const NOT = "A job’s own message is kept in Turkish";
    const iletiler = { hata: IS_ILETILERI.hata, kısmen: IS_ILETILERI.hata, "notlu tamam": IS_ILETILERI.not, "kontrol, error": IS_ILETILERI.kontrol };
    for (const [ad, ileti] of Object.entries(iletiler)) {
      assert.ok(kart(`işler, ${ad}`).includes(ileti), ad);
      assert.ok(!isaretsizSoz(cizim.en[`işler, ${ad}`]).includes(ileti), `${ad}: lang="tr" yok`);
      assert.equal(kart(`işler, ${ad}`).split(NOT).length, 2, `${ad}: not bir kez`);
    }
    // Bilinen ileti: zil ve e-postadakiyle aynı söz, Türkçesi ekranda kalmaz, not gerekmez
    const { calismaIletisi } = await import("../src/lib/calisma-iletisi");
    const atlandi = kart("işler, atlandı");
    varMi(atlandi, "Another sync was already running");
    assert.equal(calismaIletisi(IS_ILETILERI.atlandi, "en"), "Another sync was already running");
    assert.ok(!atlandi.includes(IS_ILETILERI.atlandi) && !atlandi.includes(NOT), atlandi);
    // Gösterilmeyen ileti notu da getirmez (yalnız gösterilecek yok), Türkçede not hiç yazılmaz
    assert.ok(!kart("işler, kontrol, skipped").includes(NOT));
    for (const [ad, html] of Object.entries(cizim.tr)) assert.ok(!html.includes(NOT), ad);
  });

  test("Hata kaydı: kaynaklar, görülüş, karar ve sayılar; hatanın kendi metni olduğu gibi", () => {
    const k = kart("hatalar, her kaynaktan");
    varMi(k, "Error log", "Server", "Action", "Browser", "CSP", "× 1,250", "last seen today 09:20", "last seen yesterday 09:30", "last seen 16 Nov 09:30", "first seen 22 Nov 09:30", "code ab12, cd34", "Details", "Name:", "Where:", "Cannot read properties of undefined", "page /panel/faturalar");
    // Düğmenin söylediği söz, eylemin dönen iletisiyle aynı
    varMi(k, "an error where a button said “Couldn’t finish” or “This took too long”");
    varMi(k, "Page error · Chrome · Android", "Error screen · Chrome · Android", "Blocked · source /panel/kasa", "Report-Only", "Resolve", "Mark all as resolved (260)", "in the last 24 hours");
    varMi(k, "Showing the 8 open lines seen most recently (260 in total).", "12 resolved lines are hidden; a line opens again if the same error comes back.");
    varMi(kart("hatalar, boş"), "No open errors", "Security policy: collecting evidence (2/7 days)");
    varMi(kart("hatalar, boş, temiz yedi gün"), "The security policy can be turned on: no violations in the last 7 days");
    varMi(kart("hatalar, yalnız uyarı"), "2 open warnings (CSP)", "Don’t turn on the security policy yet: 9 violations in the last 7 days (2 different)");
    varMi(kart("hatalar, yalnız eski hata"), "1 open error");
    varMi(kart("hatalar, zorunlu: ihlal"), "The security policy is on: 5 blocks in the last 7 days (1 different)");
    varMi(kart("hatalar, zorunlu: temiz"), "The security policy is on; no open blocks");
    varMi(kart("hatalar, sınır doldu"), "Daily limit reached (25 Nov): 50 different server errors that day; the rest were only counted");
    varMi(kart("hatalar, okunamadı"), "The error log couldn’t be read; refresh the page");
  });

  test("Hata kaydı araması: kodun anlamı ve satırları (çözülmüş olan da), satırın Kopyala'sı; bulunamayanda ne olduğu", () => {
    varMi(kart("hatalar, her kaynaktan"), "The code or record number shown on the alert", "Search");
    assert.ok(!kart("hatalar, boş").includes("The code or record number"), "kayıt boşken arama kutusu yok");
    const kod = kart("hatalar, arama: kod");
    varMi(kod, "P-900 · Something the panel doesn’t recognise failed", "2 lines found, including resolved ones", "code P-900 · record 483920, 114207", "P-900 · record 2801426190", "Resolved", "Copy", "Clear search");
    assert.ok(!kod.includes("P-101 ·") && !kod.includes("lines are hidden") && !kod.includes("Security policy"), kod);
    varMi(kart("hatalar, arama: numara"), "1 line found", "P-101 · record 2871234567", "page /panel/faturalar");
    varMi(kart("hatalar, arama: satırdan düşmüş numara"), "That number isn’t on a line", "P-900 · record 483920, 114207");
    varMi(kart("hatalar, arama: satır yok"), "P-110 · This took too long and was stopped", "No line in the error log matches this search", "Lines are kept for 30 days");
    varMi(kart("hatalar, arama: yalnız numara, satır yok"), "No line in the error log matches this search");
    varMi(kart("hatalar, arama: kasanın kodu"), "K-301 is a till code, not a panel code", "On the till, look in Admin › Error log.");
    varMi(kart("hatalar, arama: tanınmayan kod"), "P-999 isn’t known in this version");
    varMi(kart("hatalar, arama: anlaşılmayan"), "Couldn’t find a code or a record number in that", "(P-900, record 483920)");
    varMi(kart("hatalar, arama: okunamadı"), "The error log couldn’t be read; refresh the page");
    for (const dil of DILLER) {
      const html = cizim[dil]["hatalar, arama: anlaşılmayan"];
      assert.ok(!html.includes("<b>closed") && html.includes("&lt;b&gt;"), "adresten gelen metin yalnız kutuda, düz yazı");
      assert.match(cizim[dil]["hatalar, arama: kod"], /<form role="search"[^>]* action="\/panel\/ayarlar#hatalar"/);
    }
  });

  test("Veritabanı: doluluk, eşikler ve uyarı", () => {
    varMi(kart("veritabanı, yetmiş"), "Database", "70% full · 361 MB / 512 MB", "Usage: 361 MB / 512 MB", "Warnings at 70% and 90%; the morning job last measured it on 25 November at 08:12.", "The database is 70% full", "Give the database more space or ask the developer");
    varMi(kart("veritabanı, doksan"), "91% full · 471 MB / 512 MB", "The database is 90% full", "the morning job measures it every day");
    varMi(kart("veritabanı, az dolu"), "0% full · 3.4 MB / 512 MB");
    varMi(kart("veritabanı, büyük kota"), "97% full · 1,500 MB / 1.5 GB");
    varMi(kart("veritabanı, okunamadı"), "The size of the database couldn’t be read; refresh the page");
  });

  test("Yedek: düğmeler, parola penceresi, boyutlar ve bildirim", () => {
    varMi(kart("yedek indir, belgesiz"), "Download backup");
    const o = olay.en;
    varMi(soz(o["yedek, belgeyle"].pencere!), "Enter your password: the backup holds all the data in the panel.", "Add the uploaded invoice documents too", "3 files · 1.5 MB; the file gets bigger, avoid mobile data", "Download");
    varMi(soz(o["yedek, tek belgeyle"].pencere!), "1 file · 300 KB");
    varMi(soz(o["yedek, belge sığmaz"].pencere!), "A backup with documents would be about 14.8 MB; at most 4 MB can be downloaded from the panel; ask the developer for the backup with documents");
    assert.deepEqual(o["yedek indi"].bildirimler, [{ tur: "success", metin: "The backup is downloading", aciklama: "laffogato-yedek-2026-11-25-0930.json.gz" }]);
    assert.equal(o["yedek, ret"].hata, "Refused");
    varMi(kart("otomatik yedekler"), "Wednesday 25 November 2026 08:12 (latest)", "1.2 MB", "Sunday 4 October 2026 08:12");
    assert.match(cizim.en["otomatik yedekler"], /aria-label="Download the backup of Tuesday 24 November 2026 08:12"/);
    varMi(soz(o["otomatik yedek indi"].pencere!), "Download automatic backup", "Enter your password: the backup of Tuesday 24 November 2026 08:12 holds all the data in the panel.");
  });

  test("Yedek kartının sözleri: son yedek ve otomatik yedeğin durumu", () => {
    const m = metin.en as Record<string, never>;
    assert.deepEqual(m["yedek, yok"], ["No backup downloaded yet", null]);
    assert.deepEqual(m["yedek, yeni"], ["Last backup 12 Nov · 1.2\u00a0MB", "12 November 2026 09:15 · Person One · 1.2\u00a0MB · without documents"]);
    assert.deepEqual(m["yedek, belgeli, büyük"], ["Last backup 12 Nov · 13.5\u00a0MB", "12 November 2026 09:15 · Person One · 13.5\u00a0MB · with 1,204 documents"]);
    assert.deepEqual(m["yedek, eski"], ["Last backup 44 days ago", "12 October 2026 09:15 · 1.2\u00a0MB · without documents"]);
    assert.match((m["yedek, küçük"] as string[])[1], /with 1 document$/);
    const oto = (ad: string) => m[`otomatik yedek, ${ad}`] as { tone: string; badge: string; text: string };
    assert.deepEqual(oto("çalışıyor"), { tone: "ok", badge: "Working", text: "Last automatic backup 25 November · 1.2\u00a0MB. It is made every morning; the last 14 backups and one backup for each of the last 8 weeks are kept." });
    assert.deepEqual(oto("gecikti"), { tone: "warn", badge: "Late", text: "The last automatic backup was 6 days ago (19 November). See Settings › Daily jobs." });
    assert.deepEqual(oto("alınamadı"), { tone: "bad", badge: "Failed", text: "The last try (25 November) failed: ECONNRESET. The morning job tries again tomorrow." });
    assert.equal(oto("alınamadı, süre").text, "The last try (25 November) failed: there wasn’t enough time. The morning job tries again tomorrow.");
    for (const ad of ["depo yok", "alınamadı", "hiç yok", "gecikti", "çalışıyor"]) assert.equal(oto(ad).tone, (metin.tr[`otomatik yedek, ${ad}`] as { tone: string }).tone, ad);
  });

  test("İşlem geçmişi: gün, kişi ve aracı okuyanın dilinde; işlem ve ayrıntı kayıttaki gibi, listenin başında notuyla", () => {
    const k = kart("işlem günleri, tumu");
    varMi(k, "Activity entries are kept in Turkish", "Today", "Yesterday", "Monday 16 November 2026", "Person One (via the assistant)", "Assistant (for Person Two) (person2@ornek.com) (voice)", "Assistant (for Person One) (typed)", "plan #3f2a9c1b · step 2/3", "System", "North");
    varMi(kart("işlem günleri, sube"), "Whole business");
    for (const l of ISLEMLER) {
      assert.ok(k.includes(l.action), l.action);
      if (l.detail) assert.ok(k.includes(l.detail), l.detail);
    }
    const sade = isaretsizSoz(cizim.en["işlem günleri, tumu"]);
    for (const l of ISLEMLER) assert.ok(!sade.includes(l.action), `${l.action}: lang="tr" yok`);
    assert.deepEqual((metin.en.kayıt as { action: string; detail: string | null }[]).map((x) => [x.action, x.detail]), ISLEMLER.map((l) => [l.action, l.detail]));
  });

  test("Daha eski kayıtlar: süzgeçler, sayılar, boş ve hata hâli, indirilen dosya", () => {
    const o = olay.en;
    const dolu = soz(o["daha eski, dolu"].html);
    varMi(dolu, "This week", "This month", "Last month", "Choose dates", "All entries", "Deleted items", "Users and passwords", "Stock count", "Everyone", "Entries without an account (System, old)", "Person Two (person3@ornek.com)", "Search older entries", "01.11.2026 – 25.11.2026 · 6 entries", "Download this list as CSV");
    varMi(soz(o["daha eski, süzgeçle açılır"].html), "1 entry");
    varMi(soz(o["daha eski, daha var"].html), "(there are more)", "Load more");
    varMi(soz(o["daha eski, boş"].html), "No matching entries in this period", "Choose a longer period or change the filters. Entries are kept in Turkish, so search with Turkish words.");
    varMi(soz(o["daha eski, ret"].html), "The entries couldn’t be loaded", "Check the filters and try again.", "Try again");
    varMi(kart("daha eski, açılış"), "Loading");
    const [, satirlar] = o["daha eski, CSV"].gonderilen.at(-1)!.arg as [string, string[][]];
    assert.equal(o["daha eski, CSV"].gonderilen.at(-1)!.arg[0], "activity-log-2026-11-01-2026-11-25.csv");
    assert.deepEqual(satirlar[0], ["Date", "Person", "Branch", "Activity", "Details"]);
    assert.deepEqual(satirlar[2], ["25.11.2026 09:10", "Person One (via the assistant)", "Whole business", "Hammadde silindi", "Süt"]);
    assert.equal(satirlar[3][1], "Assistant (for Person Two (person2@ornek.com)) (voice)");
    // Tarih, işlem ve ayrıntı Türkçe dosyayla aynı
    const trSatirlar = olay.tr["daha eski, CSV"].gonderilen.at(-1)!.arg[1] as string[][];
    assert.deepEqual(satirlar.slice(1).map((r) => [r[0], r[3], r[4]]), trSatirlar.slice(1).map((r) => [r[0], r[3], r[4]]));
  });

  test("Daha eski kayıtlar: adresteki aralıkla açılınca özel aralık seçili gelir ve sunucuya o iki gün gider", async () => {
    const { OlderActivity } = await import("../src/app/panel/ayarlar/older-activity");
    const parca = { bilesen: OlderActivity as never, props: () => ({ initial: { ara: "Tükendi Tiramisu", tur: "", bas: "2026-10-29", bit: "2026-11-25" } }) };
    const { html, gonderilen } = await olaylariKur({ parca }, { olay: ["parca", async (d) => d.s.bekle(), { ok: true, data: { aralik: { bas: "2026-10-29", bit: "2026-11-25" }, kayitlar: [], sonraki: null, kisiler: [] } }] }).olay("tr");
    const [istek] = gonderilen[0].arg as [Record<string, unknown>];
    assert.deepEqual([gonderilen[0].ad, istek.aralik, istek.bas, istek.bit, istek.ara, istek.imlec], ["eskiIslemKayitlari", "ozel", "2026-10-29", "2026-11-25", "Tükendi Tiramisu", null]);
    assert.match(html, /<option value="ozel" selected="">/);
    for (const gun of ["2026-10-29", "2026-11-25"]) assert.ok(html.includes(`value="${gun}"`), gun);
  });

  test("Hata kaydının bildirimleri: tekil, çoğul, boş", () => {
    const b = (ad: string) => olay.en[ad].bildirimler.map((x) => x.metin);
    assert.deepEqual(b("hepsi çözüldü"), ["1,250 lines marked as resolved"]);
    assert.deepEqual(b("biri çözüldü"), ["1 line marked as resolved"]);
    assert.deepEqual(b("açık satır yok"), ["No open lines"]);
  });

  test("hatanın yeri: sistemin yazdığı parça okuyanın dilinde, gerisi yazıldığı gibi; kaynaktaki sözler katalogdakilerle aynı", async () => {
    const { rowDetail, rowMessage } = await import("../src/lib/error-log");
    const { hataKaydiMetin } = await import("../src/lib/error-log-metin");
    assert.equal(rowDetail("Sabah işi · stok defteri (mühür) · North", "en"), "Morning job · stock ledger (lock) · North");
    assert.equal(rowDetail("Sabah işi · stok mührü yazılamadı · north", "en"), "Morning job · the stock lock couldn’t be saved · north");
    assert.equal(rowDetail("Engellendi · kaynak /panel/kasa", "en"), "Blocked · source /panel/kasa");
    assert.equal(rowDetail("Safari 18 · iPhone", "en"), "Safari 18 · iPhone");
    for (const d of ["Sabah işi · stok defteri (açılış) · North", "Engellendi · kaynak /panel/kasa"]) assert.equal(rowDetail(d, "tr"), d);
    const satir = { source: "server" as const, message: "(iletisiz hata)", firstSeen: new Date(SIMDI), overflow: false };
    assert.equal(rowMessage(satir, "en"), "(error without a message)");
    assert.equal(rowMessage({ ...satir, message: "Sınır doldu" }, "en"), "Sınır doldu", "hatanın kendi iletisi veridir");
    const { yer } = hataKaydiMetin.tr;
    const oku = (d: string) => readFileSync(join(process.cwd(), "src/server", d), "utf8");
    assert.ok(oku("stok-defteri-gunluk.ts").includes('`Sabah işi · stok defteri (${stage === "muhur" ? "mühür" : "açılış"}) · '));
    assert.ok(oku("stok-defteri-muhur.ts").includes(`\`${yer.sabah} · ${yer.muhurYazilamadi} · `));
    assert.deepEqual([yer.defterMuhur, yer.defterAcilis], ["mühür", "açılış"].map((x) => `stok defteri (${x})`));
  });
});
