// Kasa raporu ve Stok sayımı'nın kurduğu cümleler ve okuduğu sayılar (docs/DIL.md), veritabanısız:
// - dil verilmeyen çağrı bugünkü Türkçe metni verir (dil seçmeyen kişi; beklenenler 0.141.0'ın çıktısıdır)
// - İngilizcesi doğal sözle, tekil ve çoğuluyla; kayıtta yazılı ad ve serbest metin çevrilmez
// - kutuya yazılan sayı kişinin dilinde okunur, iki anlama gelen yazım kabul edilmez
// Çalıştırma: npx tsx --test tests/dil-kasa-sayim.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { anaParaBicimi, ANA_PARA_BICIMI } from "../src/lib/para";
import { TOAST_PREFIX, toastPrefix } from "../src/components/ui/toast-icon";
import { asilposDiffText } from "../src/lib/asilpos/diffs";
import { viewChipText } from "../src/lib/branch-view";
import { donemMetin } from "../src/app/panel/sayim/gecmis-donem/metin";
import { sayimFormMetin } from "../src/app/panel/sayim/form-metin";
import { amountOf } from "../src/app/panel/kasa/okc-form";
import { closingOverrideText, countDraftJson, coverageSplit, counterLine, formQty, invalidCount, parseCountDraft, planAdminExtras, planHatasi, restoreDraftExtras, staffCountIssue } from "../src/app/panel/sayim/logic";
import { cashDraftJson, parseCashDraft } from "../src/lib/cash-draft";
import { closedSentence, missingSentence, missingText, partialSentence } from "../src/lib/cash-month";
import { cashOutCheck, cashOutLabel } from "../src/lib/cash-outs";
import { carryDiffText, diffText, mobileMoneyError, stampTR } from "../src/lib/cash-report";
import { lateByText, olderFirstText } from "../src/lib/cash-requests";
import { closedEndedTitle, closedSpecialTitle, kapaliGunAdi, openingText, zGapOf } from "../src/lib/closed-days";
import { duplicateMessage, formulaStartMessage, readPackagePrice, unpricedNotice } from "../src/lib/count-item";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { EKRAN_PARA_SINIFI, PARA_KAPALI_BASLIK, paraKapaliHatasiMetni, paraKapaliNedeni } from "../src/lib/ekran-para";
import { ekranParaMetin } from "../src/lib/ekran-para-metin";
import { invoiceBranchError } from "../src/lib/invoice-branch";
import { countGroupName } from "../src/lib/ingredient-lists";
import { kalemOneriHata } from "../src/lib/kalem-oneri-hata-metin";
import { kasaHata } from "../src/lib/kasa-hata-metin";
import { kasaRaporuMetin } from "../src/lib/kasa-raporu-metin";
import { blindCountRefusal, countAttention, countLines, countReasonError } from "../src/lib/kor-sayim";
import { daysLeftText, parseThresholdInput, receiptListNote, stockQty, thresholdInputValue } from "../src/lib/stock-estimate";
import { openingAdditionDoneText } from "../src/lib/stok-defteri/acilis-ekle";
import { incompleteCountText } from "../src/lib/stok-defteri/baslangic";
import { defterMetin } from "../src/lib/stok-defteri/defter-metin";
import { entryDraftJson, parseEntryDraft } from "../src/lib/stok-defteri/mal-girisi-taslak";
import { adjustNoteText, adjustReasonText, entryDayIssue, entryLineIssue, transferIssue } from "../src/lib/stok-defteri/mal-girisi";
import { lastSealedNote, sealBlockedText, sealedTransferIssue, sealedWriteIssue, sealIssue, staffSealedListIssue } from "../src/lib/stok-defteri/muhur";
import { stokHata } from "../src/lib/stok-hata-metin";
import { TIPLI_EKRANLAR, tipKapaliMetni } from "../src/lib/sube-tipi";
import { HANDED_TO_BANK, handedOverLine } from "../src/lib/teslim";
import { CEVRILEN } from "./helpers/dil-cevrilen.mjs";
import { KOK } from "./helpers/dil-katalog";
import { dosyalari } from "./helpers/dil-tarama";

/** Ekranın verdiği biçim: kişinin dilinde, şubenin para biriminde */
const para = (dil?: Dil) => ortakBicim(dil).paraBicimi("TRY");
const SAYIMLAR = [
  { amount: 6400, reason: null, userName: "Ayşe", at: "2026-11-02T17:14:00Z" },
  { amount: 6450, reason: "Found 50 more", userName: "Ayşe", at: "2026-11-02T17:31:00Z" },
];
const SPAN = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
const KG = { id: 1, archived: false, qty: null, unitNow: "KG", countUnit: "KG" };
const AD = { id: 2, archived: false, qty: null, unitNow: "ADET", countUnit: "ADET" };

/** [ad, çağrı, Türkçesi, İngilizcesi] */
const CUMLELER: [string, (dil?: Dil) => unknown, unknown, unknown][] = [
  // kasa raporu
  [
    "kasanın farkı",
    (d) => [0, -120, 30].map((n) => diffText(n, para(d), d)),
    ["Kasa tutuyor", "120\u00a0₺ eksik", "30\u00a0₺ fazla"],
    ["Cash matches", "120\u00a0₺ short", "30\u00a0₺ over"],
  ],
  [
    "açılışın farkı",
    (d) => [-120, 30].map((n) => carryDiffText({ diff: n }, para(d), d)),
    ["120\u00a0₺ az", "30\u00a0₺ fazla"],
    ["120\u00a0₺ under", "30\u00a0₺ over"],
  ],
  [
    "eksik günler",
    (d) => missingText(["2026-11-05", "2026-11-12", "2026-11-20"], 5, ["2026-11-12"], d),
    "5, 12 (onay bekliyor), 20 Kasım",
    "5, 12 (waiting for approval), 20 November",
  ],
  [
    "iki aydan eksik günler",
    (d) => missingText(["2026-10-30", "2026-11-02", "2026-11-03"], 2, [], d),
    "30 Ekim, 2 Kasım ve 1 gün daha",
    "30 October, 2 November and 1 more day",
  ],
  [
    "kapalı günler",
    (d) => [closedSentence(["2026-11-03"], d), closedSentence(["2026-11-03", "2026-11-04"], d)],
    ["1 gün kapalı işaretli: 3 Kasım.", "2 gün kapalı işaretli: 3, 4 Kasım."],
    ["1 day marked closed: 3 November.", "2 days marked closed: 3, 4 November."],
  ],
  [
    "rapor yok",
    (d) => missingSentence({ missing: ["2026-11-05", "2026-11-12"], pending: [], closed: ["2026-11-03"], asilpos: ["2026-11-12"], modpos: [] }, d),
    "2 gün rapor yok: 5, 12 Kasım. 1 günün cirosu AsilPOS'un gün sonundan sayıldı; ötekiler açıksanız ciro ve açık gün eksik kalır. 1 gün kapalı işaretli: 3 Kasım.",
    "No report for 2 days: 5, 12 November. Sales for 1 day come from AsilPOS’s end of day; if you were open on the others, sales and open days will be too low. 1 day marked closed: 3 November.",
  ],
  [
    "ay ortasında başlayan ay",
    (d) => partialSentence({ partialFrom: "2026-10-20", modpos: [] }, d),
    "Kasa raporları 20\u00a0Ekim'de başladı; bu ayın ciro, açık gün, indirim ve ödenmezi elle girilir. Kartlı oran kasadan.",
    "Cash reports started on 20\u00a0October; this month’s sales, open days, discounts and no charge are entered by hand. The card share comes from the till.",
  ],
  [
    "kasadan çıkanların toplamı",
    (d) => cashOutCheck(100, [80, 70.5], para(d), d),
    "Kasadan çıkanların toplamı 150,50\u00a0₺; burada 100\u00a0₺ yazılı. Fişler kasadan ödendiyse tutarı düzeltin.",
    "Cash-outs add up to 150.50\u00a0₺; 100\u00a0₺ is entered here. If the receipts were paid from the till, correct the amount.",
  ],
  [
    "açılış sürekliliği",
    (d) => [openingText({ date: "2026-10-23", carry: 1000 }, { date: "2026-10-25", opening: 1000 }, para(d), d)?.text, openingText({ date: "2026-10-23", carry: 1000 }, { date: "2026-10-25", opening: 400 }, para(d), d)?.text],
    ["25\u00a0Ekim açılışı 23\u00a0Ekim devriyle tutuyor", "25\u00a0Ekim açılışı 23\u00a0Ekim devriyle tutmuyor: 600\u00a0₺ az"],
    ["25\u00a0October opening against the 23\u00a0October carry-over: matches", "25\u00a0October opening against the 23\u00a0October carry-over: doesn’t match, 600\u00a0₺ under"],
  ],
  [
    "Z no sürekliliği",
    (d) => [0, 1].map((baska) => zGapOf("2026-12-20", { date: "2026-12-19", zNo: "100" }, { date: "2026-12-21", zNo: "102" }, baska, d)?.text),
    ["Z no 100 (19\u00a0Aralık) ile 102 (21\u00a0Aralık) arasında 1 Z eksik", "Z no 100 (19\u00a0Aralık) ile 102 (21\u00a0Aralık) arasında 1 Z eksik; arada raporsuz başka gün de var"],
    ["1 Z report is missing between Z no. 100 (19\u00a0December) and 102 (21\u00a0December)", "1 Z report is missing between Z no. 100 (19\u00a0December) and 102 (21\u00a0December); there are other days without a report in between"],
  ],
  [
    "kapalı günün adı",
    (d) => [kapaliGunAdi(closedSpecialTitle(null), "kafe", d), kapaliGunAdi(closedSpecialTitle(" "), "perakende", d), kapaliGunAdi(closedSpecialTitle("Raf 2"), "perakende", d)],
    ["Kafe kapalı", "Mağaza kapalı", "Raf 2"],
    ["Café closed", "Store closed", "Raf 2"],
  ],
  [
    "AsilPOS'tan farklı yazılan alan",
    // Fark sunucuda Türkçe adıyla kurulmuş olabilir: adı okuyanın dilinde alanından gelir
    (d) => asilposDiffText({ field: "countedCash", label: "Sayılan nakit", saved: 9350, asilpos: 9000 }, para(d), d),
    "Sayılan nakit 9.350\u00a0₺ (AsilPOS'ta 9.000\u00a0₺)",
    "Counted cash 9,350\u00a0₺ (9,000\u00a0₺ in AsilPOS)",
  ],
  [
    "sayımın ilerlemesi",
    (d) => sayimFormMetin(d).form.yuzde(ortakBicim(d).num(25)),
    "%25",
    "25%",
  ],
  [
    "Geçmiş dönem'in düzeltme sütunu",
    (d) => donemMetin(d).sayfa.duzeltme,
    "Düzeltme",
    "Adjustment",
  ],
  [
    "faturanın şubesi olamaz",
    (d) => ["yok", "nairobi"].map((id) => invoiceBranchError(id, [{ id: "nairobi", active: true, currency: "KES" }], d)),
    ["Şube bulunamadı; sayfayı yenileyin", "Faturalar bu şubenin para biriminde henüz kullanılamıyor"],
    ["Branch not found; refresh the page", "This screen can’t be used in this branch’s currency yet"],
  ],
  [
    "kaç gün sonra girildi",
    (d) => [lateByText("2026-10-14", new Date("2026-10-15T12:00:00Z"), d), lateByText("2026-10-14", new Date("2026-10-21T12:00:00Z"), d)],
    ["1 gün sonra", "7 gün sonra"],
    ["1 day later", "7 days later"],
  ],
  [
    "önce eski istek",
    (d) => olderFirstText("2026-10-14", d),
    "Önce 14\u00a0Ekim'i karara bağlayın",
    "Decide on 14\u00a0October first",
  ],
  [
    "teslim satırı",
    (d) => [handedOverLine(1500, HANDED_TO_BANK, para(d), d), handedOverLine(1500, "Ahmet", para(d), d)],
    ["1.500\u00a0₺ · Kime: Banka", "1.500\u00a0₺ · Kime: Ahmet"],
    ["1,500\u00a0₺ · To: Bank", "1,500\u00a0₺ · To: Ahmet"],
  ],
  [
    "kör sayım kilidi",
    (d) => [blindCountRefusal({ lock: null, counted: 100, prevCounted: null }, para(d), d), blindCountRefusal({ lock: 6400, counted: 6450, prevCounted: null }, para(d), d)],
    ["Önce çekmecedeki nakdi sayıp kilitleyin; kasa farkı sonra görünür.", "Sayılan nakit kilitli sayımdan (6.400\u00a0₺) farklı; değiştirmek için “Sayımı değiştir”e basıp nedenini yazın."],
    ["First count the cash in the drawer and lock it; the cash difference shows after that.", "The counted cash differs from the locked count (6,400\u00a0₺); to change it, press “Change the count” and give the reason."],
  ],
  [
    "değişikliğin nedeni",
    (d) => countReasonError("", d),
    "Sayımı neden değiştirdiğinizi yazın (en az 5 karakter); yönetici görür.",
    "Give the reason for changing the count (at least 5 characters); an admin sees it.",
  ],
  [
    "kapanan istek",
    (d) => closedEndedTitle("dismissed", null, d),
    "Kapalı gün bildirimi geri alındı. Raporu girin.",
    "Your closed-day report was withdrawn. Enter the cash report.",
  ],
  [
    "kasadan çıkan satırın adı",
    (d) => [cashOutLabel({ kind: "teslim", amount: 50, store: "Ahmet", description: null }, d), cashOutLabel({ kind: "harcama", amount: 50, store: null, description: null }, d), cashOutLabel({ kind: "harcama", amount: 50, store: "Market", description: "Milk" }, d)],
    ["Teslim · Ahmet", "Harcama", "Market · Milk"],
    ["Handover · Ahmet", "Expense", "Market · Milk"],
  ],
  [
    "kör sayım satırları",
    (d) => countLines(SAYIMLAR, para(d), d),
    ["Kör sayım 6.400\u00a0₺ · Ayşe · 20:14", "Sayım değişti: 6.450\u00a0₺ · Ayşe · 20:31 · Found 50 more"],
    ["Blind count 6,400\u00a0₺ · Ayşe · 20:14", "Count changed: 6,450\u00a0₺ · Ayşe · 20:31 · Found 50 more"],
  ],
  [
    "kör sayımın uyarısı",
    (d) => [countAttention(SAYIMLAR, 6450, para(d), d), countAttention(SAYIMLAR.slice(0, 1), 6350, para(d), d)],
    ["Sayım kilitlendikten sonra değişti: 6.400\u00a0₺ → 6.450\u00a0₺", "Raporda sayılan 6.350\u00a0₺, kilitli sayım 6.400\u00a0₺"],
    ["The count changed after it was locked: 6,400\u00a0₺ → 6,450\u00a0₺", "Counted in the report 6,350\u00a0₺, locked count 6,400\u00a0₺"],
  ],
  [
    "mobil para tutmaz",
    (d) => mobileMoneyError({ other: 100, mobileMoney: 150 }, d),
    "Mobil para, Diğer'den büyük olamaz: M-Pesa ile alınan tutar Diğer'in içindedir, Diğer'e de yazın",
    "Mobile money can’t be more than Other: M-Pesa takings are part of Other, so enter them in Other too",
  ],
  [
    "kaydın anı",
    (d) => stampTR("2026-11-02T17:14:00Z", d),
    "2\u00a0Kasım 20:14",
    "2\u00a0November 20:14",
  ],
  [
    "paket fiyatı",
    (d) => ["1.250,50", "1,250.50", "abc", ""].map((s) => readPackagePrice(s, d)),
    [{"value": 1250.5, "error": null}, {"value": 1250.5, "error": null}, {"value": null, "error": "Paket fiyatını sayıyla yazın"}, {"value": null, "error": null}],
    [{"value": null, "error": "This number can be read two ways; use a dot for decimals (e.g. 1.5)"}, {"value": 1250.5, "error": null}, {"value": null, "error": "Enter the pack price as a number"}, {"value": null, "error": null}],
  ],
  // sayım
  [
    "personelin ayı",
    (d) => [staffCountIssue("staff", "2026-10", new Date("2026-11-20T09:00:00Z"), d), staffCountIssue("staff", "2026-07", new Date("2026-11-20T09:00:00Z"), d)],
    ["Geçen ayın sayımı ayın 10'undan sonra yalnız yönetici tarafından düzeltilebilir; yöneticiye haber verin.", "Personel yalnız bu ayın sayımını (ayın ilk 10 gününde geçen ayınkini de) değiştirebilir; başka bir ay için yöneticiye yazın."],
    ["After the 10th, last month’s count can only be corrected by an admin; tell your admin.", "Staff can only change this month’s count (and last month’s in the first 10 days of the month); for another month, ask your admin."],
  ],
  [
    "aynı ad iki kez",
    (d) => planHatasi(planAdminExtras([], [{ name: "Milk", unit: "LT", qty: 1, unitPrice: 0 }, { name: "milk", unit: "LT", qty: 2, unitPrice: 0 }] as never, d)),
    "\"milk\" iki kez yazılmış; miktarları tek satırda toplayın.",
    "\"milk\" is written twice; add the quantities up in one row.",
  ],
  [
    "kapsam yüzdesi",
    (d) => coverageSplit(0.86, d),
    {"covered": "%86'sı", "rest": "%14'ü"},
    {"covered": "86%", "rest": "14%"},
  ],
  [
    "son kaydı yazanlar",
    (d) => counterLine([{ by: "Ayşe", last: new Date("2026-11-30T17:05:00Z") }], d),
    "Sayan: Ayşe · son kayıt 30.11.2026 20:05",
    "Counted by: Ayşe · last saved 30.11.2026 20:05",
  ],
  [
    "elle yazılan stok",
    (d) => closingOverrideText("2026-11", 1000, 1250.5, null, d),
    {"title": "Gelir-giderde Kasım 2026 stoğu elle 1.000\u00a0₺: kâr-zarar bu sayımı kullanmaz", "text": "Bu sayım 1.251\u00a0₺; kâr-zarar elle girilen tutarı kullanır.", "sentence": "Gelir-giderde bu ayın stoğu elle 1.000\u00a0₺ girildi; kâr-zarar o tutarı kullanır."},
    {"title": "In Income & expenses, November 2026 stock is set by hand to 1,000\u00a0₺: profit and loss doesn’t use this count", "text": "This count is 1,251\u00a0₺; profit and loss uses the amount set by hand.", "sentence": "In Income & expenses, this month’s stock was set by hand to 1,000\u00a0₺; profit and loss uses that amount."},
  ],
  [
    "formül gibi başlayan ad",
    (d) => formulaStartMessage(d === "en" ? "Name" : "Ad", d),
    "Ad =, +, - ya da @ ile başlayamaz",
    "Name can’t start with =, +, - or @",
  ],
  [
    "listede olan ad",
    (d) => duplicateMessage({ kind: "listed", name: "Milk", group: "SÜT", from: null } as never, "staff", d),
    "“Milk” pasif; yönetici Hammaddeler'den yeniden açabilir.",
    "“Milk” is inactive; an admin can turn it on again in Ingredients.",
  ],
  [
    "fiyatsız hammadde",
    (d) => [unpricedNotice(1, ["Milk"], 3, d), unpricedNotice(5, ["Milk", "Ice", "Cup", "Lid", "Tea"], 3, d)],
    [{"title": "Fiyatı girilmemiş 1 hammadde", "body": "Milk · Hammaddeler'den paket fiyatını girin."}, {"title": "Fiyatı girilmemiş 5 hammadde", "body": "Milk, Ice, Cup ve 2 hammadde daha · Hammaddeler'den paket fiyatını girin."}],
    [{"title": "1 ingredient without a price", "body": "Milk · Enter the pack price under Ingredients."}, {"title": "5 ingredients without a price", "body": "Milk, Ice, Cup and 2 more ingredients · Enter the pack price under Ingredients."}],
  ],
  [
    "grupsuz kalem",
    (d) => countGroupName([], null, d),
    "DİĞER",
    "OTHER",
  ],
  [
    "kritik eşik",
    (d) => [thresholdInputValue(1500, 1000, d), parseThresholdInput("-1", 1000, d)],
    ["1,5", {"error": "Eşik eksi olamaz"}],
    ["1.5", {"error": "The threshold can’t be negative"}],
  ],
  [
    "kalan gün",
    (d) => [null, 0.4, 1, 12].map((n) => daysLeftText(n, d)),
    ["–", "1 günden az", "≈ 1 gün", "≈ 12 gün"],
    ["–", "less than 1 day", "≈ 1 day", "≈ 12 days"],
  ],
  [
    "miktar",
    (d) => stockQty(1500, { unit: "LT", factor: 1000 }, d),
    "1,5 LT",
    "1.5 LT",
  ],
  [
    "fatura listesi",
    (d) => receiptListNote(20, 25, 3, d),
    "20 fatura gösteriliyor (şubesi seçilmeyenler önce), 5 fatura daha var; hepsinin şubesi seçildi.",
    "20 invoices shown (those without a branch first), 5 more invoices; all of them have a branch.",
  ],
  // sürekli stok
  [
    "eksik sayım",
    (d) => incompleteCountText({ month: "2026-11", counted: 65, total: 109 }, d),
    "Kasım 2026 sayımı 65 / 109 kalem; kalanlar boş",
    "November 2026 count 65 / 109 items; the rest are blank",
  ],
  [
    "mühürlenemez",
    (d) => [sealIssue({ open: false, closing: null, finality: null }, d), sealIssue({ open: true, closing: null, finality: null }, d), sealIssue({ open: true, closing: "2026-12", finality: null, finalDay: "11.01.2027" }, d)],
    ["Bu şubede açık sürekli stok yok.", "Dönemi kapatacak tam bir ay sonu sayımı yok: açılıştan sonraki ayın sayımı, ay bitince ve bütün kalemler sayılınca mühürlenir.", "Sayım henüz kesinleşmedi (11.01.2027 05:00'te kesinleşir); yönetici isterse Dönemi mühürle diyebilir."],
    ["Continuous stock is not on in this branch.", "There’s no full month-end count to close the period: the count of the month after the opening is locked once the month ends and every item is counted.", "The count isn’t final yet (it becomes final on 11.01.2027 at 05:00); an admin can still choose Lock the period."],
  ],
  [
    "mührün engeli",
    (d) => [sealBlockedText({ from: "Marina", date: "2026-12-10", more: 0 }, d), sealBlockedText({ from: "Marina", date: "2026-12-10", more: 2 }, d)],
    ["Bu dönemde Marina şubesinden gelen transfer var (10.12.2026) ve gönderen şubenin o günü artık güncel döneminde değil (sürekli stok durdurulup yeniden başlatıldı ya da çıkış o günün mühürlü kaydında yok): transferin maliyeti okunamıyor. Bu kendiliğinden düzelmez: dönem, o transfer iptal edilince mühürlenir (Stok sayımı › Mal girişi › Son kayıtlar, yönetici).", "Bu dönemde Marina şubesinden gelen transfer var (10.12.2026 ve 2 transfer daha) ve gönderen şubenin o günü artık güncel döneminde değil (sürekli stok durdurulup yeniden başlatıldı ya da çıkış o günün mühürlü kaydında yok): transferin maliyeti okunamıyor. Bu kendiliğinden düzelmez: dönem, o transfer iptal edilince mühürlenir (Stok sayımı › Mal girişi › Son kayıtlar, yönetici)."],
    ["This period has a transfer from Marina (10.12.2026), and that day is no longer in the sending branch’s current period (continuous stock was stopped and started again, or the item isn’t in that day’s locked record): the transfer’s cost can’t be read. This won’t fix itself: the period can be locked once that transfer is cancelled (Stock count › Goods in › Recent entries, admin).", "This period has a transfer from Marina (10.12.2026 and 2 more transfers), and that day is no longer in the sending branch’s current period (continuous stock was stopped and started again, or the item isn’t in that day’s locked record): the transfer’s cost can’t be read. This won’t fix itself: the period can be locked once that transfer is cancelled (Stock count › Goods in › Recent entries, admin)."],
  ],
  [
    "mühürlü döneme yazım",
    (d) => (["yazim", "iptal"] as const).map((action) => sealedWriteIssue({ date: "2026-12-15", branch: "Tuzla", span: SPAN, action }, d)),
    ["15.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): o döneme kayıt yazılmaz. O dönemin sayımı o günkü hareketi zaten içerir (gelen mal sayıldı, çıkan mal sayımda yoktu); yeniden girmeyin. Hareket sayımdan sonra olduysa bugünün tarihiyle girin.", "Bu kayıt (15.12.2026) Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): iptal edilmez. O dönemin sayım farkı bunu zaten içeriyor; yeni döneme düzeltme girmeyin."],
    ["15.12.2026 is in Tuzla’s locked stock period (01.12.2026 – 31.12.2026): nothing can be entered in that period. That period’s count already includes the movement (goods received were counted, goods sent out weren’t); don’t enter it again. If it happened after the count, enter it with today’s date.", "This entry (15.12.2026) is in Tuzla’s locked stock period (01.12.2026 – 31.12.2026): it can’t be cancelled. That period’s count difference already includes it; don’t enter an adjustment in the new period."],
  ],
  [
    "mühürlü döneme transfer",
    (d) => [sealedTransferIssue({ date: "2026-12-15", from: { branch: "Tuzla", span: SPAN }, to: { branch: "Marina", span: null } }, d), sealedTransferIssue({ date: "2026-12-15", from: { branch: "Tuzla", span: SPAN }, to: { branch: "Marina", span: SPAN } }, d)],
    ["15.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): bu transfer yazılmaz. Tuzla şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin. Malı Marina şubesine aynı günün tarihiyle mal girişi olarak girin.", "15.12.2026 günü iki şubenin de stok dönemi mühürlenmiş: Tuzla (01.12.2026 – 31.12.2026) ve Marina (01.12.2026 – 31.12.2026). Bu transfer yazılmaz; iki şubenin sayımı da bu hareketi zaten içerir, hiçbir şubeye kayıt girmeyin."],
    ["15.12.2026 is in Tuzla’s locked stock period (01.12.2026 – 31.12.2026): this transfer can’t be entered. Tuzla’s count already includes the movement; don’t enter anything there. Enter the goods at Marina as goods in with the same date.", "On 15.12.2026 the stock period is locked at both branches: Tuzla (01.12.2026 – 31.12.2026) and Marina (01.12.2026 – 31.12.2026). This transfer can’t be entered; both branches’ counts already include the movement, so don’t enter it at either branch."],
  ],
  [
    "mühürlü ayın listesi",
    (d) => staffSealedListIssue("2026-12", ["Tuzla", "Marina"], d),
    "Aralık 2026 sayımı Tuzla ve Marina'da mühürlendi; liste şubelerde ortak olduğu için bu aya kalem eklenmez. Malı Listede olmayanlar'a yazın; kalem içinde bulunduğumuz aydan eklenebilir.",
    "The December 2026 count is locked at Tuzla and Marina; the list is shared by the branches, so no item can be added for this month. Enter the goods under Not on the list; the item can be added from the current month.",
  ],
  [
    "son mühür",
    (d) => lastSealedNote([{ status: "muhurlu", openingCountMonth: "2026-11", closingCountMonth: "2026-12", startsOn: "2026-12-01", sealedAt: new Date("2027-01-12T08:00:00Z"), sealedBy: "otomatik" }], d),
    "Kasım 2026 sayımından Aralık 2026 sayımına (01.12.2026 – 31.12.2026) · 12.01.2027 11:00 · kendiliğinden (günlük iş)",
    "From the November 2026 count to the December 2026 count (01.12.2026 – 31.12.2026) · 12.01.2027 11:00 · by itself (daily job)",
  ],
  [
    "açılışa ekle",
    (d) => openingAdditionDoneText({ count: 2, previousValue: 1000, value: 1250.5 }, d),
    "2 kalem açılışa eklendi; açılış 1.000,00\u00a0₺ → 1.250,50\u00a0₺.",
    "2 items added to the opening; opening 1,000.00\u00a0₺ → 1,250.50\u00a0₺.",
  ],
  [
    "düzeltmenin nedeni",
    (d) => [adjustReasonText("Sayım düzeltmesi", d), adjustNoteText("Sayım düzeltmesi · Raf 2", d), adjustReasonText("Elle yazılmış neden", d)],
    ["Sayım düzeltmesi", "Sayım düzeltmesi · Raf 2", "Elle yazılmış neden"],
    ["Count correction", "Count correction · Raf 2", "Elle yazılmış neden"],
  ],
  [
    "mal girişinin günü",
    (d) => [entryDayIssue("2026-12-24", "2026-12-23", "giris", d), entryDayIssue("2026-12-24", "2026-12-23", "transfer", d), entryDayIssue("2026-01-01", "2026-12-23", "giris", d)],
    ["İleri tarihe giriş yazılmaz", "İleri tarihe transfer yazılmaz", "En çok 62 gün geriye yazılır"],
    ["An entry can’t have a future date", "A transfer can’t have a future date", "You can enter at most 62 days back"],
  ],
  [
    "satırın miktarı",
    (d) => [entryLineIssue("giris", { qty: 0 }, d), entryLineIssue("duzeltme", { qty: 0 }, d), transferIssue("tuzla", "tuzla", d)],
    ["Mal girişinde miktar sıfırdan büyük olmalı", null, "Çıkan ve giren şube aynı olamaz"],
    ["The quantity must be more than zero for goods in", null, "The sending and receiving branch can’t be the same"],
  ],
  // sayı girişi
  [
    "kasanın tutarı",
    (d) => ["1.234,50", "1,234.50", "1.5", "1,5", "1500", "x"].map((s) => amountOf(s, d)),
    [1234.5, 1234.5, 1.5, 1.5, 1500, null],
    [null, 1234.5, 1.5, null, 1500, null],
  ],
  [
    "sayım miktarı KG",
    (d) => ["1.500", "1,500", "1.5", "1,5", "0"].map((s) => formQty(KG, s, d)),
    [1.5, 1.5, 1.5, 1.5, 0],
    [1.5, 1500, 1.5, null, 0],
  ],
  [
    "sayım miktarı AD",
    (d) => ["1.500", "1,500", "12"].map((s) => formQty(AD, s, d)),
    [1500, 1.5, 12],
    [null, 1500, 12],
  ],
  [
    "okunamayan sayım",
    (d) => ["1.5", "1,5", "abc", "-1", ""].map((s) => invalidCount(KG, s, d)),
    [false, false, true, true, false],
    [false, true, true, true, false],
  ],
];

for (const [ad, cagri, tr, en] of CUMLELER) {
  test(`${ad}: dil verilmeden Türkçe, İngilizce kişide İngilizce`, () => {
    assert.deepEqual(cagri(), tr);
    assert.deepEqual(cagri("tr"), tr);
    assert.deepEqual(cagri("en"), en);
  });
}

test("İngilizcesinde Türkçe sözcük kalmadı", () => {
  // Kayıtta yazıldığı gibi duran adlar ve serbest metin
  const kayit = new Set(["Ahmet", "Ayşe", "Elle", "yazılmış", "neden", "Raf", "Tuzla", "Marina", "SÜT"]);
  const duz = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).map(duz).join(" ") : "");
  for (const [ad, cagri] of CUMLELER) assert.deepEqual(turkceKalanlar(duz(cagri("en")), TURKCE_ASCII).filter((x) => !kayit.has(x)), [], ad);
});

test("eylemlerin iletisi: Türkçesi kayıtlı, İngilizcesi istekte bulunur", () => {
  for (const k of [stokHata, kasaHata, kasaRaporuMetin, defterMetin, kalemOneriHata]) {
    const duz = (o: object): string[] => Object.values(o).flatMap((v) => (typeof v === "string" ? [v] : v && typeof v === "object" ? duz(v) : []));
    const [tr, en] = [duz(k("tr")), duz(k("en"))];
    assert.equal(tr.length, en.length);
    // Boş metnin ve iki dilde aynı yazılanın kaydı aranmaz
    const eksik = tr.filter((t, i) => t.trim() && t !== en[i] && cozHata(t, "en") === t);
    assert.deepEqual(eksik, []);
    for (const t of tr) assert.equal(cozHata(t, "tr"), t);
  }
});

test("taslak: başka dilde yazılmış sayı formun dilinde gelir, metin alanları değişmez", () => {
  const kasa = { values: { zTotal: "1.250", cash: "1.250,50", zNo: "0012", note: "1.250 bozuk" }, counter: null, photos: [], revision: 0, branch: "tuzla", date: "2026-12-23", by: "Ayşe", at: "" };
  const kasaBek = { branch: "tuzla", date: "2026-12-23", revision: 0, keys: ["zTotal", "cash", "zNo", "note"] };
  assert.doesNotMatch(cashDraftJson(kasa), /"y"/, "Türkçe taslağın saklanan metni değişmedi");
  assert.deepEqual(parseCashDraft(cashDraftJson(kasa), kasaBek)?.values, kasa.values);
  assert.deepEqual(parseCashDraft(cashDraftJson(kasa), kasaBek, "en")?.values, { ...kasa.values, zTotal: "1250", cash: "1250.5" });
  const enKasa = { ...kasa, values: { zTotal: "1,250.50" } };
  assert.deepEqual(parseCashDraft(cashDraftJson(enKasa, "en"), kasaBek, "en")?.values, enKasa.values);
  assert.deepEqual(parseCashDraft(cashDraftJson(enKasa, "en"), kasaBek)?.values, { zTotal: "1250,5" });

  const sayim = { values: { "1": "1.500", "2": "1.500" }, prefilled: [], extras: [{ name: "Milk", unit: "LT", qty: "2,5", unitPrice: "1.250" }], by: null, branch: "tuzla" };
  const birim = (id: string) => (id === "1" ? "KG" : "ADET");
  assert.deepEqual(parseCountDraft(countDraftJson(sayim), "tuzla", "tr", birim).values, sayim.values);
  const en = parseCountDraft(countDraftJson(sayim), "tuzla", "en", birim);
  assert.deepEqual(en.values, { "1": "1.5", "2": "1500" });
  assert.deepEqual(en.extras, [{ name: "Milk", unit: "LT", qty: "2.5", unitPrice: "1250" }]);

  const giris = { userId: 1, branch: "tuzla", day: "2026-12-23", date: "2026-12-23", lines: [{ ingredientId: "5", qty: "1.250", unit: "gr" }], supplier: "", note: "", invoiceId: null, clientKey: null, at: "" };
  assert.equal(parseEntryDraft(entryDraftJson(giris), giris, "en")?.lines[0].qty, "1250");
  assert.equal(parseEntryDraft(entryDraftJson({ ...giris, lines: [{ ...giris.lines[0], qty: "2.5" }] }, "en"), giris)?.lines[0].qty, "2,5");
});

test("yüzde işareti ekranda elle yazılmaz; Tahmini stok'un fatura seçimi reddini okuyanın dilinde söyler", () => {
  for (const f of dosyalari(CEVRILEN.filter((x) => /panel\/(kasa|sayim)/.test(x)))) assert.doesNotMatch(readFileSync(join(KOK, f), "utf8"), /[>\s]%\{(?!\})/, f);
  const eylem = readFileSync(join(KOK, "src/server/actions/invoices.ts"), "utf8");
  const govde = eylem.slice(eylem.indexOf("export async function setInvoiceBranch"), eylem.indexOf("return {", eylem.indexOf("export async function setInvoiceBranch")));
  assert.deepEqual([...govde.matchAll(/new UserError\(([^\n]*)/g)].map((m) => m[1]).filter((x) => !/^(dilli|ikiDilde)\(/.test(x)), []);
});

test("taslağın ek kalemleri: İngilizce binlik yazımı kayıtlıyla aynı sayılır", () => {
  const satir = (qty: string) => ({ name: "Cups", unit: "ADET", qty, unitPrice: "" });
  const draft = { values: {}, prefilled: [], extras: [satir("1,250")], extrasBase: [satir("1,250")], by: null };
  assert.equal(restoreDraftExtras(draft, [satir("1250")], false, "en"), null);
});

test("Stok sayımının şube görünümü çipi: Türkçesi aynı, İngilizcesi şubenin adıyla", () => {
  const cip = (mode: "sube" | "firma", dil?: "tr" | "en") => { const t = viewChipText("stok_degeri", mode, "Marina", dil); return [t.title, t.switchLabel]; };
  assert.deepEqual([cip("sube"), cip("firma")], [["Marina görünümü", "Firma geneline geç"], ["Firma geneli · Marina seçili", "Yalnız Marina'yı göster"]]);
  assert.deepEqual([cip("sube", "en"), cip("firma", "en")], [["Marina view", "Show the whole company"], ["Whole company · Marina chosen", "Show only Marina"]]);
});

test("ana para birimi: Türkçesi bugünkü biçim, İngilizcesi İngilizce yazım; kasa ve sayım dosyaları Türkçe nesneyi almaz", () => {
  for (const n of [0, 1000, -750.5, 1234567.89]) assert.deepEqual([anaParaBicimi("tr").money(n), anaParaBicimi("tr").tl(n)], [ANA_PARA_BICIMI.money(n), ANA_PARA_BICIMI.tl(n)]);
  assert.match(anaParaBicimi("en").money(1000), /1,000/);
  const ceviri = dosyalari(CEVRILEN.filter((x) => /panel\/(kasa|sayim)|lib\/(cash|stok|modpos|asilpos)/.test(x)));
  assert.ok(ceviri.length > 30);
  assert.deepEqual(ceviri.filter((f) => /\bANA_PARA_BICIMI\b/.test(readFileSync(join(KOK, f), "utf8"))), []);
});

test("bildirim kartının ekran okuyucu öneki: Türkçesi aynı, İngilizcesi İngilizce", () => {
  const turler = ["success", "error", "warning", "info", "loading"] as const;
  assert.deepEqual(turler.map((t) => toastPrefix(t, "tr")), turler.map((t) => TOAST_PREFIX[t]));
  assert.deepEqual(turler.map((t) => toastPrefix(t, "en")), ["Done", "Important", "Warning", "Info", null]);
});

test("şubede kapalı ekran: kartın ve eylem reddinin Türkçesi aynı, İngilizcesi kayıtlı", async () => {
  assert.equal(PARA_KAPALI_BASLIK, "Bu ekran bu şubenin para biriminde henüz gösterilmiyor");
  assert.deepEqual([paraKapaliNedeni("/panel/sayim"), paraKapaliNedeni("/panel/faturalar")], [
    "Türk lirasıyla çalışan şubelerde açık.",
    "İşletme geneli kayıtlar Türk lirasıyla tutulur; Türk lirasıyla çalışan şubelerde açık.",
  ]);
  assert.equal(paraKapaliHatasiMetni("/panel/sayim"), "Stok sayımı bu şubenin para biriminde henüz kullanılamıyor");
  assert.deepEqual(turkceKalanlar([ekranParaMetin.en.baslik, paraKapaliNedeni("/panel/sayim", "en"), paraKapaliNedeni("/panel/faturalar", "en")].join(" "), TURKCE_ASCII), []);
  // Kasa ve Sayım'ın retleri sunucudaki kapı yüklenince kaydedilir (src/server/ekran-tipi.ts)
  const sunucu = createRequire(import.meta.url).resolve("server-only");
  require.cache[sunucu] = { id: sunucu, filename: sunucu, loaded: true, exports: {} } as unknown as NodeJS.Module;
  await import("../src/server/ekran-tipi");
  const bizim = (href: string) => /^\/panel\/(kasa|sayim)(\/|$)/.test(href);
  const para = Object.keys(EKRAN_PARA_SINIFI).filter(bizim);
  const tip = TIPLI_EKRANLAR.filter((e) => bizim(e.href));
  assert.ok(para.length >= 8 && tip.length >= 1);
  for (const href of para) {
    const en = cozHata(paraKapaliHatasiMetni(href), "en");
    assert.match(en, / can’t be used in this branch’s currency yet$/, href);
    assert.deepEqual(turkceKalanlar(en, TURKCE_ASCII), [], href);
  }
  for (const e of tip) assert.equal(cozHata(tipKapaliMetni(e, "tr").baslik, "en"), tipKapaliMetni(e, "en").baslik, e.href);
});
