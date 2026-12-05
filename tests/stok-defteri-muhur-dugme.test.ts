// Sürekli stok defteri: "Dönemi mühürle" düğmesi, onay penceresi, mühürlü dönemin notu ve sabah işinin stok defteri adımı;
// saf metinler ve kaynağın biçimi (src/lib/stok-defteri/muhur.ts, src/lib/job-health.ts stokDefteriStep; tasarım
// docs/planlar/surekli-stok.md §10.1, §11.6, §18 satır 6-2; ST1-6 dilim 2b). Veritabanındaki sınama:
// tests/stok-defteri-muhur-gunluk-db.test.ts.
// Çalıştırma: npx tsx --test tests/stok-defteri-muhur-dugme.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { dailyOutcome, stepTexts, stokDefteriStep, type LedgerDailyBranchLite } from "../src/lib/job-health";
import {
  lastSealedNote,
  LEDGER_AUTO_SEALER,
  ledgerWorkByDate,
  sealBlockedShort,
  sealBlockedText,
  sealButtonIssue,
  sealConfirmText,
  sealPendingLine,
  sealStateText,
  type LedgerSealState,
} from "../src/lib/stok-defteri";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const none = { entries: 0, sales: 0, missingDays: 0 };
const open: LedgerSealState = { periodId: 7, startsOn: "2026-12-01", openingMonth: "2026-11", closingMonth: null, finality: null, blocked: null, pending: none };
const due: LedgerSealState & { closingMonth: string } = { ...open, closingMonth: "2026-12" };
const blockText = sealBlockedText({ from: "Tuzla", date: "2026-12-15", more: 0 });
const blockShort = sealBlockedShort({ from: "Tuzla", date: "2026-12-15", more: 0 });

test("düğme: kapatan tam sayım yoksa (ay bitmedi ya da sayım eksik) basılamaz, nedeni sade; varsa basılır (kesinleşmemiş olsa da)", () => {
  const noCount = "Dönemi kapatacak tam bir ay sonu sayımı yok: açılıştan sonraki ayın sayımı, ay bitince ve bütün kalemler sayılınca mühürlenir.";
  assert.equal(sealButtonIssue(open), noCount);
  assert.equal(sealStateText(open), noCount);
  assert.equal(sealButtonIssue(null), "Bu şubede açık sürekli stok yok.");
  assert.equal(sealButtonIssue(due), null);
  assert.equal(sealButtonIssue({ ...due, finality: "pencere" }), null);
  assert.equal(
    sealStateText(due),
    "Aralık 2026 sayımı 11.01.2027 05:00'te kesinleşir; o sabah günlük iş dönemi kendiliğinden mühürler. Beklemeden kapatmak için Dönemi mühürle'ye basın.",
  );
  assert.equal(
    sealStateText({ ...due, finality: "kapanis" }),
    "Aralık 2026 sayımı kesinleşti; dönem sabahki günlük işte (08:00–09:00) kendiliğinden mühürlenir. Hemen kapatmak için Dönemi mühürle'ye basın.",
  );
});

test("engel: düğme basılamaz, kart engeli ve ne yapılacağını yazar, kendiliğinden mühür vaat etmez (kesinleşmiş ya da değil)", () => {
  assert.equal(
    blockText,
    "Bu dönemde Tuzla şubesinden gelen transfer var (15.12.2026) ve gönderen şubenin o günü artık güncel döneminde değil (sürekli stok durdurulup yeniden başlatıldı ya da çıkış o günün mühürlü kaydında yok): transferin maliyeti okunamıyor. Bu kendiliğinden düzelmez: dönem, o transfer iptal edilince mühürlenir (Stok sayımı › Mal girişi › Son kayıtlar, yönetici).",
  );
  assert.match(sealBlockedText({ from: "Marina", date: "2027-01-15", more: 2 }), /^Bu dönemde Marina şubesinden gelen transfer var \(15\.01\.2027 ve 2 transfer daha\)/);
  for (const finality of [null, "pencere"] as const) {
    const st: LedgerSealState & { closingMonth: string } = { ...due, finality, blocked: blockText };
    assert.equal(sealButtonIssue(st), blockText, "düğme basılamaz, ipucu engel");
    const card = sealStateText(st);
    assert.equal(card, `Dönem Aralık 2026 sayımıyla mühürlenemiyor, günlük iş de mühürlemez. ${blockText}`);
    assert.doesNotMatch(card, /kendiliğinden mühürle|sabah|basın/, "vaat yok");
    // Pencere (düğme basılamadığı için açılmaz; yine de) kendiliğinden mühür satırını yazmaz
    const lines = sealConfirmText({ branch: "Tuzla", state: st }).lines;
    assert.ok(!lines.some((l) => /kendiliğinden mühürlen/.test(l)), lines.join("\n"));
  }
});

test("onay penceresi: hangi şube, hangi günler; mühürden sonra yazılamayan ve iptal edilemeyen, personelin sayımı, geri alınamaz; rakam yok", () => {
  const t = sealConfirmText({ branch: "Tuzla", state: due });
  assert.equal(t.title, "Tuzla: stok dönemi 31.12.2026 tarihine kadar mühürlensin mi?");
  assert.deepEqual(t.lines, [
    "Tuzla şubesinin stok dönemi (01.12.2026 – 31.12.2026) Aralık 2026 sayımıyla kapanır: dönemin hareketleri ve sayım farkı saklanır, yeni dönem 01.01.2027 tarihinden Aralık 2026 sayımıyla açılır.",
    "Mühürden sonra 01.12.2026 – 31.12.2026 günlerine panelden ve kasadan stok hareketi (mal girişi, düzeltme, transfer) yazılamaz; o günlerin kayıtları iptal edilemez.",
    "Personel Aralık 2026 sayımını artık değiştiremez.",
    "Sayım normalde 11.01.2027 05:00'te kesinleşir ve dönem o sabah kendiliğinden mühürlenir; şimdi mühürlerseniz beklemeden kesinleşir.",
    "Mühür ekrandan geri alınamaz. Stok sayımı, Gelir-gider ve kapalı aylar değişmez.",
  ]);
  // Kesinleşmiş sayım; Marina ayrı, kendi günleriyle (dönem iki ay sürdüyse ilk günü açılışın ertesi ayı)
  const m = sealConfirmText({ branch: "Marina", state: { ...due, startsOn: "2026-11-01", openingMonth: "2026-10", closingMonth: "2026-12", finality: "pencere" } });
  assert.equal(m.title, "Marina: stok dönemi 31.12.2026 tarihine kadar mühürlensin mi?");
  assert.match(m.lines[0], /^Marina şubesinin stok dönemi \(01\.11\.2026 – 31\.12\.2026\)/);
  assert.equal(m.lines[3], "Sayım kesinleşti: basmazsanız dönem sabahki günlük işte kendiliğinden mühürlenir.");
  // Rakam yalnız tarih: tutar, miktar, ₺ yok
  for (const line of [t.title, ...t.lines, ...m.lines]) {
    assert.doesNotMatch(line, /₺|TL|KG|\bgr\b/, line);
    assert.doesNotMatch(line.replace(/\d{2}\.\d{2}\.\d{4}|\d{4}|05:00/g, ""), /\d/, line);
  }
});

test("onay penceresi: bekleyen giriş, satış ve gün sonu gelmeyen gün sayılarıyla, ikinci satırda; yoksa satır yok", () => {
  assert.equal(sealPendingLine(none), null);
  assert.equal(
    sealPendingLine({ entries: 3, sales: 2, missingDays: 1 }),
    "Dönemde 3 bekleyen giriş, 2 bekleyen satış ve gün sonu gelmeyen 1 gün var: mühürlenince bunlar dönemin sayım farkına girer; sonradan gelse ya da düzeltilse de bu döneme yazılmaz.",
  );
  assert.equal(
    sealPendingLine({ entries: 0, sales: 4, missingDays: 0 }),
    "Dönemde 4 bekleyen satış var: mühürlenince bunlar dönemin sayım farkına girer; sonradan gelse ya da düzeltilse de bu döneme yazılmaz.",
  );
  assert.match(sealPendingLine({ entries: 1, sales: 0, missingDays: 2 })!, /^Dönemde 1 bekleyen giriş ve gün sonu gelmeyen 2 gün var:/);
  const withPending = sealConfirmText({ branch: "Marina", state: { ...due, pending: { entries: 3, sales: 2, missingDays: 1 } } }).lines;
  assert.equal(withPending.length, 6);
  assert.match(withPending[1], /^Dönemde 3 bekleyen giriş, 2 bekleyen satış ve gün sonu gelmeyen 1 gün var/);
  assert.equal(sealConfirmText({ branch: "Marina", state: due }).lines.length, 5, "bekleyen yoksa satır görünmez");
});

test("günlük işin ön bakışı: kesinleşmiş açılış ya da kesinleşmiş bir ay yoksa şubeye inilmez", () => {
  const base = { openingMonth: "2026-11", openingFrozen: false, closedMonths: [] as string[] };
  assert.deepEqual(ledgerWorkByDate({ ...base, today: "2026-12-10" }), { freeze: false, seal: false }, "Kasım sayımı 11 Aralık'ta kesinleşir");
  assert.deepEqual(ledgerWorkByDate({ ...base, today: "2026-12-11" }), { freeze: true, seal: false });
  assert.deepEqual(ledgerWorkByDate({ ...base, openingFrozen: true, today: "2027-01-05" }), { freeze: false, seal: false }, "Aralık bitti, 11 Ocak'ta kesinleşir");
  assert.deepEqual(ledgerWorkByDate({ ...base, openingFrozen: true, today: "2027-01-11" }), { freeze: false, seal: true });
  assert.deepEqual(ledgerWorkByDate({ ...base, openingFrozen: true, today: "2027-01-05", closedMonths: ["2026-12"] }), { freeze: false, seal: true }, "Aralık Dönem kapanışı ile kapandı");
  assert.deepEqual(ledgerWorkByDate({ ...base, today: "2026-12-05", closedMonths: ["2026-11"] }), { freeze: true, seal: false }, "Kasım kapandı: açılış kesin");
  assert.deepEqual(ledgerWorkByDate({ ...base, openingFrozen: true, today: "2027-04-12" }), { freeze: false, seal: true }, "birikmiş aylar");
});

test("mühürlü dönemin notu: son mühürlü dönem, ne zaman, elle mi kendiliğinden mi", () => {
  const base = { openingCountMonth: "2026-11", closingCountMonth: "2026-12", startsOn: "2026-12-01" };
  assert.equal(lastSealedNote([]), null);
  assert.equal(lastSealedNote([{ ...base, status: "acik", closingCountMonth: null, sealedAt: null, sealedBy: null }]), null);
  const periods = [
    { ...base, status: "muhurlu", sealedAt: new Date("2027-01-11T05:31:00Z"), sealedBy: LEDGER_AUTO_SEALER },
    { openingCountMonth: "2026-12", closingCountMonth: "2027-01", startsOn: "2027-01-01", status: "muhurlu", sealedAt: "2027-02-03T09:15:00Z", sealedBy: "Okan" },
    { openingCountMonth: "2027-01", closingCountMonth: null, startsOn: "2027-02-01", status: "acik", sealedAt: null, sealedBy: null },
  ];
  assert.equal(lastSealedNote(periods), "Aralık 2026 sayımından Ocak 2027 sayımına (01.01.2027 – 31.01.2027) · 03.02.2027 12:15 · elle (Okan)");
  assert.equal(lastSealedNote(periods.slice(0, 1)), "Kasım 2026 sayımından Aralık 2026 sayımına (01.12.2026 – 31.12.2026) · 11.01.2027 08:31 · kendiliğinden (günlük iş)");
});

const b = (branch: string, x: Partial<LedgerDailyBranchLite> = {}): LedgerDailyBranchLite => ({
  branch,
  frozen: null,
  sealed: null,
  next: null,
  waiting: null,
  blocked: null,
  blockedShort: null,
  late: false,
  busy: null,
  error: null,
  ...x,
});

test("sabah işinin stok defteri adımı: yalnız bir şey olan gün; engel ve hata adımı hata yapar, mühür, geçici bekleyiş ve süre not", () => {
  assert.equal(stokDefteriStep({ branches: [] }), undefined, "iş yok: adım yok");
  assert.equal(stokDefteriStep({ branches: [b("Marina"), b("Tuzla")] }), undefined, "kesinleşmemiş: adım yok");
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina"), b("Tuzla", { frozen: "2026-11" })] }), { code: "frozen", note: "Tuzla: açılış sayımı (Kasım 2026) kesinleşti" });
  // Tek mühür kuralı: birikmiş dönem notta
  assert.deepEqual(stokDefteriStep({ branches: [b("Tuzla", { sealed: "2027-02", next: "2027-03" })] }), {
    code: "sealed",
    note: "Tuzla: dönem Şubat 2027 sayımıyla mühürlendi, sıradaki dönem (Mart 2027 sayımı) sonraki koşuda",
  });
  // Geçici bekleyiş: not, iş tamam
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { waiting: "Dönem okunurken değişti; yeniden deneyin." })] }), {
    code: "waiting",
    note: "Marina: mühür bekliyor: Dönem okunurken değişti; yeniden deneyin.",
  });
  // Engel: hata KISA satır (ne olduğu ve ne yapılacağı), uzun açıklama notta; öbür şubenin mührü ayrı notta, hataya karışmaz
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { blocked: blockText, blockedShort: blockShort }), b("Tuzla", { sealed: "2026-12" })] }), {
    code: "error",
    error: "Marina: dönem mühürlenemiyor; Tuzla şubesinden gelen 15.12.2026 transferinin maliyeti okunamıyor. Transfer iptal edilince mühürlenir (Mal girişi › Son kayıtlar).",
    note: `Marina: engel: ${blockText} · Tuzla: dönem Aralık 2026 sayımıyla mühürlendi`,
  });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { error: "bağlantı koptu" })] }), { code: "error", error: "Marina: hata: bağlantı koptu" });
  // Süre: başlatılamayan iş not (hata değil); süre dolduğunda süren iş not; mühürden sonra süre bitse de mühür başarı
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { late: true })] }), { code: "late", note: "Marina: süre yetmedi, sonraki koşuda" });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { sealed: "2026-12" }), b("Tuzla", { late: true })] }), {
    code: "sealed",
    note: "Marina: dönem Aralık 2026 sayımıyla mühürlendi · Tuzla: süre yetmedi, sonraki koşuda",
  });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { busy: "muhur" })] }), {
    code: "waiting",
    note: "Marina: süre doldu, mühür işlemi sürüyordu; sonucu ertesi sabah görünür (yazıldıysa ikinci kez yazılmaz)",
  });
  assert.deepEqual(stokDefteriStep({ error: "bağlantı yok" }), { code: "error", error: "bağlantı yok" });
});

test("iş satırı: önce hatalar, notlar ayrı (Bilgi); yalnız not varsa ileti notlar ve iş tamam; ekrandaki sözcükler", () => {
  const ok = { code: "ok" };
  const base = { sync: { code: "today" }, digest: { code: "sent" }, reminders: ok, karaoke: ok, menu: ok, sales: ok };
  assert.equal(dailyOutcome(base).message, null);
  const withNote = dailyOutcome({ ...base, stokDefteri: { code: "sealed", note: "Tuzla: dönem Aralık 2026 sayımıyla mühürlendi" } });
  assert.deepEqual([withNote.status, withNote.steps.stokDefteri, withNote.message], ["ok", "sealed", "Stok defteri: Tuzla: dönem Aralık 2026 sayımıyla mühürlendi"]);
  const mixed = dailyOutcome({ ...base, menu: { code: "error", error: "HTTP 500" }, stokDefteri: { code: "waiting", note: "Marina: mühür bekliyor: x" } });
  assert.deepEqual([mixed.status, mixed.message], ["partial", "Menü eşitlemesi: HTTP 500 — Bilgi: Stok defteri: Marina: mühür bekliyor: x"]);
  // Aynı adımda hata ve not: hata önce, not Bilgi'de
  const own = dailyOutcome({ ...base, stokDefteri: { code: "error", error: "Marina: hata: x", note: "Tuzla: dönem Aralık 2026 sayımıyla mühürlendi" } });
  assert.deepEqual([own.status, own.message], ["partial", "Stok defteri: Marina: hata: x — Bilgi: Stok defteri: Tuzla: dönem Aralık 2026 sayımıyla mühürlendi"]);
  // Engelin satırı zilin (200) ve sabah e-postasının (300) kestiği yerden önce biter: "iptal edilince" ve yol kesilmez. En uzun
  // durum: uzun adlı şube, ek transfer sayısı, öbür şubenin notu
  const step = stokDefteriStep({
    branches: [b("Marina", { blocked: blockText, blockedShort: sealBlockedShort({ from: "Tuzla", date: "2026-12-15", more: 12 }) }), b("Tuzla", { sealed: "2026-12" })],
  })!;
  const blockedMsg = dailyOutcome({ ...base, stokDefteri: step }).message!;
  const end = blockedMsg.indexOf("(Mal girişi › Son kayıtlar).") + "(Mal girişi › Son kayıtlar).".length;
  assert.ok(blockedMsg.indexOf("Transfer iptal edilince mühürlenir") > 0 && end < 200, `zil 200'de keser; satırın sonu ${end}. karakterde`);
  assert.ok(blockedMsg.startsWith("Stok defteri: Marina: dönem mühürlenemiyor;"), "hata önce");
  assert.deepEqual(stepTexts({ stokDefteri: "sealed" }), ["Stok defteri: dönem mühürlendi"]);
  assert.deepEqual(stepTexts({ stokDefteri: "waiting" }), ["Stok defteri: mühür bekliyor, yeniden denenecek"]);
  assert.deepEqual(stepTexts({ stokDefteri: "frozen" }), ["Stok defteri: açılış sayımı kesinleşti"]);
  assert.deepEqual(stepTexts({ stokDefteri: "late" }), ["Stok defteri: süre yetmedi, sonraki koşuda"]);
  assert.deepEqual(stepTexts({ stokDefteri: "error" }), ["Stok defteri hata"]);
});

test("kaynak: sabah işi adımı Paraşüt'ten sonra ve extras()'ın dışında bir kez başlatır; personel dalı mühürden söz etmez (K9)", () => {
  // Rota ve sayfa sunucu bileşeni burada çalıştırılamaz: yalnız sıra ve personel dalı kaynaktan; adımın davranışı
  // tests/stok-defteri-muhur-gunluk-db.test.ts'te
  const route = read("src/app/api/cron/gunluk/route.ts");
  const syncAt = route.indexOf("syncParasutAccounts(");
  const ledgerAt = route.indexOf("runLedgerDailyStep({");
  assert.ok(syncAt > 0 && ledgerAt > syncAt, "Paraşüt eşitlemesinden sonra");
  assert.ok(ledgerAt < route.indexOf("const extras = async"), "extras()'ın dışında: bir kez başlar");
  const page = read("src/app/panel/sayim/eldeki/page.tsx");
  const staffStart = page.indexOf('if (stockLedgerAudience(user.realRole) !== "admin") {');
  const staffEnd = page.indexOf("// Defter şube başına (K8)");
  assert.ok(staffStart > 0 && staffEnd > staffStart);
  assert.doesNotMatch(page.slice(staffStart, staffEnd), /Seal|seal|mühür/i, "personel dalı");
  // Düğme ekrandaki dönemi ve ayı gönderir (eylemin reddi DB testinde)
  assert.match(read("src/app/panel/sayim/eldeki/ledger-actions.tsx"), /sealStockLedger\(\{ branchId, periodId, closingMonth \}\)/);
});
