// İşlem geçmişi › Daha eski kayıtlar (docs/AYARLAR.md § 11), veritabanısız: aralığın günleri ve 366 gün sınırı, tür
// listesinin ortak modüle taşınması (kartın türü bayt bayt aynı), sunucunun katlama ve küçük harf tablolarının istemciyle
// aynı sonucu vermesi, LIKE kaçırma, imleç, kişi seçenekleri, CSV satırları; kartın son 60 kaydının satırı sayfanın eski
// eşlemesiyle aynı (src/lib/islem-gecmisi.ts logEntryOf). Veritabanında: tests/islem-gecmisi-db.test.ts.
// Çalıştırma: npx tsx --test tests/islem-gecmisi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { logPerson, type LogAccount } from "../src/lib/activity-person";
import { activityViaView } from "../src/lib/activity-via";
import { ALL_BRANCHES } from "../src/lib/branches";
import { CSV_BOM, toCsv } from "../src/lib/csv";
import { dateTimeTR } from "../src/lib/format";
import { activityActionLabel } from "../src/lib/import-labels";
import {
  ACTIVITY_KIND_IDS,
  ACTIVITY_KINDS,
  activityKindOf,
  aramaKatla,
  aramaSozcukleri,
  dayLabeler,
  ESKI_EN_COK_GUN,
  eskiAralikGunleri,
  eskiImlecCoz,
  eskiImlecYaz,
  eskiKisiCoz,
  eskiKisiSecenekleri,
  HESAPSIZ_ETIKET,
  ISLEM_CSV_BASLIK,
  islemCsvAdi,
  islemCsvSatirlari,
  islemKisiSatiri,
  KATLA_HEDEF,
  KATLA_KAYNAK,
  likeDeseni,
  logBranchLabeler,
  logEntryOf,
  TR_BUYUK,
  TR_KUCUK,
  type ActivityRow,
  type EskiKayit,
} from "../src/lib/islem-gecmisi";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

// ---------------------------------------------------------------- Taban daldaki kod (bayt aynı kalma kanıtı)

/** Taban daldaki kartın tür listesi (src/app/panel/ayarlar/settings-client.tsx, ikonsuz) */
const ESKI_TURLER = [
  { kind: "silme", keys: ["silindi"] },
  { kind: "karaoke", keys: ["karaoke"] },
  { kind: "kullanici", keys: ["kullanıcı", "parola", "oturum", "iki adımlı"] },
  { kind: "ayar", keys: ["ayarlar", "sgk"] },
  { kind: "parasut", keys: ["paraşüt"] },
  { kind: "odeme", keys: ["hatırlatıcı", "ödeme", "bildirim"] },
  { kind: "urun", keys: ["satış fiyatı", "reçete", "ürün", "kategori"] },
  { kind: "fatura", keys: ["fatura"] },
  { kind: "hammadde", keys: ["hammadde"] },
  { kind: "satis", keys: ["satış", "pos", "ciro", "açık gün", "ay bilgisi"] },
  { kind: "sayim", keys: ["sayım", "alınan miktar", "bulgu"] },
  { kind: "gider", keys: ["gelir-gider", "sabit gider", "personel", "yatırım"] },
];
function eskiTur(action: string): string {
  const a = action.toLocaleLowerCase("tr-TR");
  return ESKI_TURLER.find((k) => k.keys.some((key) => a.includes(key)))?.kind ?? "diger";
}

/** Taban daldaki sayfanın satır eşlemesi (src/app/panel/ayarlar/page.tsx: TZ, dayKey, dayLabeler, logBranch, entries) */
function eskiSatirlar(log: ActivityRow[], accounts: LogAccount[], branches: { id: string; name: string; active: boolean }[], scope: string, now: Date) {
  const TZ = "Europe/Istanbul";
  const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  const dayLabel = (d: Date) => {
    const k = dayKey(d);
    if (k === today) return "Bugün";
    if (k === yesterday) return "Dün";
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long", timeZone: TZ });
  };
  const branchNames = new Map(branches.map((b) => [b.id, b.name]));
  const manyBranches = branches.filter((b) => b.active).length > 1;
  const logBranch = (id: string | null): string | null => {
    if (!manyBranches) return null;
    if (scope === ALL_BRANCHES) return id ? (branchNames.get(id) ?? id) : null;
    return id ? null : "İşletme geneli";
  };
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  return log.map((l) => ({
    id: l.id,
    at: dateTimeTR(l.at),
    iso: l.at.toISOString(),
    day: dayKey(l.at),
    dayLabel: dayLabel(l.at),
    time: l.at.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: TZ }),
    userName: l.userName,
    person: logPerson(l.userName, (l.userId !== null && accountById.get(l.userId)) || null, accounts),
    viaAssistant: activityViaView(l.via) !== null,
    via: activityViaView(l.via),
    action: activityActionLabel(l.action),
    detail: l.detail,
    branch: logBranch(l.branchId),
  }));
}

const ACCOUNTS: LogAccount[] = [
  { id: 1, name: "Okan", email: "okan@ornek.com" },
  { id: 2, name: "Ayşe Kaya", email: "ayse@ornek.com" },
  { id: 3, name: "okan ", email: "personel@ornek.com" },
];

const SATIRLAR: ActivityRow[] = [
  { id: 9, at: new Date("2026-12-21T09:15:42.123Z"), userName: "Okan", userId: 1, via: null, action: "Satış fiyatı değişti", detail: "Latte · 120 → 130", branchId: "tuzla" },
  { id: 8, at: new Date("2026-12-20T21:00:00Z"), userName: "Ayşe", userId: 2, via: "asistan", action: "Fatura silindi", detail: null, branchId: "marina" },
  { id: 7, at: new Date("2026-12-20T20:59:59.999Z"), userName: null, userId: null, via: null, action: "Excel'den aktarım", detail: "İlk kurulum", branchId: null },
  { id: 6, at: new Date("2026-12-19T03:00:00Z"), userName: "Ayşe", userId: 2, via: "asistan-sesli", action: "Kasa raporu", detail: "=1+1", branchId: "tuzla" },
  { id: 5, at: new Date("2026-11-30T23:30:00Z"), userName: "Okan", userId: 3, via: "asistan:plan:3f2a9c1b:2/3", action: "Hatırlatıcı eklendi", detail: "Kira", branchId: "silinmis" },
  { id: 4, at: new Date("2026-01-01T00:00:00Z"), userName: "laffogato.net", userId: null, via: "asistan-yazili", action: "KULLANICI EKLENDİ", detail: null, branchId: null },
];

// ---------------------------------------------------------------- Bayt aynı

test("kartın satırı: ortak eşleme taban sayfanınkiyle aynı (iki şube ve tek şube; Tümü, Tuzla, Marina)", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  const iki = [
    { id: "tuzla", name: "Tuzla", active: true },
    { id: "marina", name: "Marina", active: true },
    { id: "laffogato", name: "laffogato.net", active: true },
  ];
  const tek = [
    { id: "tuzla", name: "Tuzla", active: true },
    { id: "marina", name: "Marina", active: false },
  ];
  for (const branches of [iki, tek]) {
    for (const scope of [ALL_BRANCHES, "tuzla", "marina"]) {
      const accountById = new Map(ACCOUNTS.map((a) => [a.id, a]));
      const yeni = SATIRLAR.map((l) => logEntryOf(l, { accounts: ACCOUNTS, accountById, dayLabel: dayLabeler(now), branch: logBranchLabeler(branches, scope) }));
      assert.deepEqual(yeni, eskiSatirlar(SATIRLAR, ACCOUNTS, branches, scope, now), `${branches.length} şube, ${scope}`);
    }
  }
  // Örnek: gün başlığı ve saat kafenin saatiyle (UTC 21:00 İstanbul'da ertesi gün 00:00)
  const accountById = new Map(ACCOUNTS.map((a) => [a.id, a]));
  const [, sekiz, yedi] = SATIRLAR.map((l) => logEntryOf(l, { accounts: ACCOUNTS, accountById, dayLabel: dayLabeler(now), branch: () => null }));
  assert.equal(sekiz.dayLabel, "Bugün");
  assert.equal(sekiz.time, "00:00");
  assert.equal(yedi.dayLabel, "Dün");
  assert.equal(yedi.action, "İlk veri aktarımı");
  assert.equal(yedi.person.label, "Sistem");
});

test("türler: liste ortak modülde, sıra ve anahtarlar taban kartınkiyle aynı; tür bayt bayt aynı", () => {
  assert.deepEqual(
    ACTIVITY_KINDS.map((k) => ({ kind: k.kind, keys: [...k.keys] })),
    ESKI_TURLER,
  );
  assert.deepEqual(ACTIVITY_KIND_IDS, [...ESKI_TURLER.map((k) => k.kind), "diger"]);
  const adlar = [
    "Ürün silindi",
    "Karaoke oturumu bitirildi",
    "Kullanıcı eklendi",
    "KULLANICI EKLENDİ",
    "İki adımlı doğrulama açıldı",
    "Ayarlar",
    "SGK işveren oranı",
    "Paraşüt eşitlendi",
    "PARAŞÜT",
    "Hatırlatıcı ödendi",
    "Satış fiyatı değişti",
    "Reçete güncellendi",
    "Fatura eklendi",
    "Hammadde eklendi",
    "POS satırı",
    "Açık gün",
    "Sayım kaydedildi",
    "Gelir-gider",
    "Personel eklendi",
    "İlk veri aktarımı",
    "Excel'den aktarım",
    "Kasa raporu",
    "",
  ];
  for (const a of adlar) assert.equal(activityKindOf(a).kind, eskiTur(a), a);
  // Kart: ikon ve renk ekranın modülünde, tür adı ve anahtarlar ortak modülde
  const ekran = read("src/app/panel/ayarlar/activity-days.tsx");
  assert.match(ekran, /export const LOG_KINDS: LogKind\[\] = ACTIVITY_KINDS\.map/);
  assert.doesNotMatch(read("src/app/panel/ayarlar/settings-client.tsx"), /keys: \[/, "kartta ikinci liste yok");
});

// ---------------------------------------------------------------- Aralık

test("aralık: bu hafta pazartesiden, bu ay 1'inden bugüne; geçen ay baştan sona (yıl başı ve artık yıl)", () => {
  // 2026-12-21 pazartesi
  assert.deepEqual(eskiAralikGunleri("hafta", "2026-12-21"), { bas: "2026-12-21", bit: "2026-12-21" });
  assert.deepEqual(eskiAralikGunleri("hafta", "2026-12-27"), { bas: "2026-12-21", bit: "2026-12-27" }, "pazar");
  assert.deepEqual(eskiAralikGunleri("hafta", "2027-01-02"), { bas: "2026-12-28", bit: "2027-01-02" }, "yıl dönümü");
  assert.deepEqual(eskiAralikGunleri("ay", "2026-12-21"), { bas: "2026-12-01", bit: "2026-12-21" });
  assert.deepEqual(eskiAralikGunleri("ay", "2026-12-01"), { bas: "2026-12-01", bit: "2026-12-01" });
  assert.deepEqual(eskiAralikGunleri("gecen-ay", "2026-12-21"), { bas: "2026-11-01", bit: "2026-11-30" });
  assert.deepEqual(eskiAralikGunleri("gecen-ay", "2027-01-15"), { bas: "2026-12-01", bit: "2026-12-31" });
  assert.deepEqual(eskiAralikGunleri("gecen-ay", "2028-03-01"), { bas: "2028-02-01", bit: "2028-02-29" }, "artık yıl");
  // Öteki aralıklarda özel günler okunmaz
  assert.deepEqual(eskiAralikGunleri("ay", "2026-12-21", "2020-01-01", "2020-01-02"), { bas: "2026-12-01", bit: "2026-12-21" });
});

test("özel aralık: iki gün gerekli, takvimde olmalı, başlangıç bitişten sonra olamaz, en çok 366 gün", () => {
  const B = "2026-12-21";
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2026-03-10", "2026-03-10"), { bas: "2026-03-10", bit: "2026-03-10" }, "tek gün");
  assert.deepEqual(eskiAralikGunleri("ozel", B, null, "2026-03-10"), { hata: "Başlangıç ve bitiş gününü seçin" });
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2026-03-10", ""), { hata: "Başlangıç ve bitiş gününü seçin" });
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2026-02-30", "2026-03-10"), { hata: "Geçersiz tarih" });
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2026-3-1", "2026-03-10"), { hata: "Geçersiz tarih" });
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2026-03-11", "2026-03-10"), { hata: "Başlangıç günü bitişten sonra olamaz" });
  assert.equal(ESKI_EN_COK_GUN, 366);
  // 2028 artık yıl: 1 Ocak – 31 Aralık 366 gün (sınırda), bir gün fazlası değil
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2028-01-01", "2028-12-31"), { bas: "2028-01-01", bit: "2028-12-31" });
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2027-12-31", "2028-12-31"), { hata: "Aralık en çok 366 gün olabilir" });
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2025-12-20", "2026-12-21"), { hata: "Aralık en çok 366 gün olabilir" }, "367 gün");
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2025-12-21", "2026-12-21"), { bas: "2025-12-21", bit: "2026-12-21" }, "366 gün");
  assert.deepEqual(eskiAralikGunleri("ozel", B, "2025-12-22", "2026-12-21"), { bas: "2025-12-22", bit: "2026-12-21" }, "365 gün");
});

// ---------------------------------------------------------------- Arama, tür ve kaçırma

test("katlama: veritabanının harf tablosu Türkçe harflerde kartın aramasıyla aynı; küçük harf tablosu tr-TR ile aynı", () => {
  assert.equal([...KATLA_KAYNAK].length, [...KATLA_HEDEF].length);
  [...KATLA_KAYNAK].forEach((c, i) => assert.equal(aramaKatla(c), [...KATLA_HEDEF][i], c));
  // Tablonun hedefi katlamada değişmez (iki kez katlamak aynı)
  for (const c of KATLA_HEDEF) assert.equal(aramaKatla(c), c);
  // translate + lower'ın JavaScript'teki karşılığı: tablodaki harfler çevrilir, kalan ASCII küçülür
  const sqlKatla = (x: string) => [...x].map((c) => (KATLA_KAYNAK.includes(c) ? [...KATLA_HEDEF][[...KATLA_KAYNAK].indexOf(c)] : c.toLowerCase())).join("");
  for (const x of ["Süt fiyatı DEĞİŞTİ", "ISPARTA ılık İçecek", "Çay ŞEKERİ Öğle", "Kâse Îmaj Ûmit"]) assert.equal(sqlKatla(x), aramaKatla(x), x);
  assert.equal([...TR_BUYUK].length, [...TR_KUCUK].length);
  [...TR_BUYUK].forEach((c, i) => assert.equal(c.toLocaleLowerCase("tr-TR"), [...TR_KUCUK][i], c));
  // Kartın araması (src/components/ui/filters.tsx fold) ile aynı katlama
  const filters = read("src/components/ui/filters.tsx");
  assert.match(filters, /\.toLocaleLowerCase\("tr-TR"\)\s*\.replace\(\/ı\/g, "i"\)\s*\.normalize\("NFD"\)/);
});

test("arama sözcükleri: katlanmış, tekrarsız, en çok 8; boş arama süzmez", () => {
  assert.deepEqual(aramaSozcukleri("  Süt   FİYATI süt "), ["sut", "fiyati"]);
  assert.deepEqual(aramaSozcukleri(""), []);
  assert.deepEqual(aramaSozcukleri(null), []);
  assert.deepEqual(aramaSozcukleri("a b c d e f g h i j"), ["a", "b", "c", "d", "e", "f", "g", "h"]);
  assert.equal(aramaSozcukleri("x".repeat(500)).join("").length, 100, "en çok 100 harf");
});

test("LIKE deseni: % _ ve \\ kaçırılır (metin araması ve tür anahtarı joker sayılmaz)", () => {
  assert.equal(likeDeseni("latte"), "%latte%");
  assert.equal(likeDeseni("%50"), "%\\%50%");
  assert.equal(likeDeseni("a_b"), "%a\\_b%");
  assert.equal(likeDeseni("c:\\yol"), "%c:\\\\yol%");
  for (const k of ACTIVITY_KINDS.flatMap((x) => x.keys)) assert.equal(likeDeseni(k), `%${k}%`, `${k}: joker yok`);
});

test("kişi ve imleç: yalnız tanınan değerler; imleç mikrosaniyeyle gidip gelir", () => {
  assert.deepEqual(eskiKisiCoz("hesap:12"), { hesap: 12 });
  assert.equal(eskiKisiCoz("hesapsiz"), "hesapsiz");
  for (const v of ["", null, undefined]) assert.equal(eskiKisiCoz(v), null);
  for (const v of ["hesap:", "hesap:0", "hesap:-1", "hesap:1.5", "hesap:x", "Okan", "hesap:12345678901"]) assert.equal(eskiKisiCoz(v), null, String(v));
  const t = eskiImlecYaz("2026-12-20T21:00:00.123456Z", 42);
  assert.equal(t, "2026-12-20T21:00:00.123456Z~42");
  assert.deepEqual(eskiImlecCoz(t), { at: "2026-12-20T21:00:00.123456Z", id: 42 });
  for (const v of ["", null, "2026-12-20T21:00:00.123Z~42", "2026-12-20T21:00:00.123456Z~0", "2026-12-20 21:00:00.123456Z~1", "x~1", "2026-12-20T21:00:00.123456Z~1;drop"]) assert.equal(eskiImlecCoz(v), null, String(v));
});

test("kişi seçenekleri: bugünkü adla sıralı; aynı ad iki hesapta e-postasıyla; hesapsızlar sonda", () => {
  assert.deepEqual(eskiKisiSecenekleri(ACCOUNTS), [
    { value: "hesap:2", label: "Ayşe Kaya" },
    { value: "hesap:1", label: "Okan (okan@ornek.com)" },
    { value: "hesap:3", label: "okan (personel@ornek.com)" },
    { value: "hesapsiz", label: HESAPSIZ_ETIKET },
  ]);
  assert.deepEqual(eskiKisiSecenekleri([]), [{ value: "hesapsiz", label: HESAPSIZ_ETIKET }]);
});

// ---------------------------------------------------------------- CSV

test("CSV: tarih, kişi (aracı ve e-postasıyla), şube, işlem, ayrıntı; formül çalışmaz; biçim csv.ts'inki", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  const accountById = new Map(ACCOUNTS.map((a) => [a.id, a]));
  const branchNames = new Map([
    ["tuzla", "Tuzla"],
    ["marina", "Marina"],
  ]);
  const kayitlar: EskiKayit[] = SATIRLAR.map((l) => ({
    ...logEntryOf(l, { accounts: ACCOUNTS, accountById, dayLabel: dayLabeler(now), branch: () => null }),
    subeAdi: l.branchId ? (branchNames.get(l.branchId) ?? l.branchId) : "İşletme geneli",
  }));
  const rows = islemCsvSatirlari(kayitlar);
  assert.deepEqual(rows[0], [...ISLEM_CSV_BASLIK]);
  assert.deepEqual(rows[0], ["Tarih", "Kişi", "Şube", "İşlem", "Ayrıntı"]);
  assert.deepEqual(rows.slice(1), [
    ["21.12.2026 12:15", "Okan (okan@ornek.com)", "Tuzla", "Satış fiyatı değişti", "Latte · 120 → 130"],
    ["21.12.2026 00:00", "Ayşe (ayse@ornek.com) (asistan aracılığıyla)", "Marina", "Fatura silindi", ""],
    ["20.12.2026 23:59", "Sistem", "İşletme geneli", "İlk veri aktarımı", "İlk kurulum"],
    ["19.12.2026 06:00", "Asistan (adına: Ayşe (ayse@ornek.com)) (sesli)", "Tuzla", "Kasa raporu", "'=1+1"],
    ["01.12.2026 02:30", "Okan (personel@ornek.com) (asistan aracılığıyla) · plan #3f2a9c1b · adım 2/3", "silinmis", "Hatırlatıcı eklendi", "Kira"],
    ["01.01.2026 03:00", "Asistan (adına: laffogato.net) (yazılı)", "İşletme geneli", "KULLANICI EKLENDİ", ""],
  ]);
  for (const [via, tr, en] of [
    ["asistan:sormadan", "Ayşe (asistan aracılığıyla, sorulmadan)", "Ayşe (via the assistant, without asking)"],
    ["asistan:bir-onay", "Ayşe (asistan aracılığıyla, bir onayla)", "Ayşe (via the assistant, confirmed once)"],
    ["asistan:iki-onay", "Ayşe (asistan aracılığıyla, iki onayla)", "Ayşe (via the assistant, confirmed twice)"],
    ["asistan:plan:3f2a9c1b:1/2:bir-onay", "Ayşe (asistan aracılığıyla, bir onayla) · plan #3f2a9c1b · adım 1/2", "Ayşe (via the assistant, confirmed once) · plan #3f2a9c1b · step 1/2"],
  ] as const) {
    const satir = (dil: "tr" | "en") =>
      islemKisiSatiri(logEntryOf({ ...SATIRLAR[1], userName: "Ayşe", userId: null, via }, { accounts: [], accountById: new Map(), dayLabel: dayLabeler(now), branch: () => null, dil }), dil);
    assert.deepEqual([satir("tr"), satir("en")], [tr, en]);
  }
  assert.equal(islemKisiSatiri({ person: { name: "Ali", email: null, label: "Ali" }, viaAssistant: false, via: null }), "Ali");
  const csv = toCsv(rows);
  assert.ok(csv.startsWith(`${CSV_BOM}"Tarih";"Kişi";"Şube";"İşlem";"Ayrıntı"\r\n`), "BOM, noktalı virgül, tırnak, CRLF");
  assert.equal(islemCsvAdi("2026-11-01", "2026-11-30"), "islem-gecmisi-2026-11-01-2026-11-30.csv");
});

// ---------------------------------------------------------------- Kaynak

test("kaynak: kartın ilk açılışı aynı sorgu (son 60), sayfa ortak satırı kullanır; eylem yalnız yönetici, yalnız okur", () => {
  const page = read("src/app/panel/ayarlar/page.tsx");
  assert.match(page, /db\.select\(\)\.from\(s\.activityLog\)\.where\(islemKosulu\(scope, me\)\)\.orderBy\(desc\(s\.activityLog\.at\), desc\(s\.activityLog\.id\)\)\.limit\(SON_KAYIT\),/);
  assert.match(page, /const SON_KAYIT = 60;/);
  assert.match(page, /<ActivityLog entries=\{log\.map\(\(l\) => logEntryOf\(l, \{ accounts, accountById, dayLabel, branch: logBranch, dil \}\)\)\} \/>/);
  assert.doesNotMatch(page, /eskiIslemKayitlari/, "sayfa eski kayıtları okumaz (istenince yüklenir)");
  const action = read("src/server/actions/islem-gecmisi.ts");
  assert.match(action, /^"use server";/);
  assert.match(action, /await requireAdmin\("sube"\);\s*await ekranAcikOlmali\("\/panel\/ayarlar"\);/);
  assert.doesNotMatch(action, /logActivity|refresh\(|\.insert\(|\.update\(|\.delete\(/, "yalnız okur");
  const data = read("src/server/data/islem-gecmisi.ts");
  assert.match(data, /\.from\(s\.activityLog\)\s*\.leftJoin\(u, eq\(u\.id, a\.userId\)\)\s*\.where\(and\(islemKosulu\(scope, me\), \.\.\.kosullar\)\)/);
  // Koşulun kendisi (kart ve eski kayıtlar ortak): şubelerle sınırlı yönetici dışında yalnız branchWhere
  assert.match(data, /const sube = branchWhere\(s\.activityLog\.branchId, scope\);\s*if \(!kapsamliMi\(me\)[^\n]*\) return sube;/);
  assert.match(data, /\.limit\(ESKI_SAYFA \+ 1\)/);
  assert.doesNotMatch(data, /branchWhereWithShared|paraBranchWhere/);
  // Ekran: CSV csv.ts'in indiricisiyle; eylem useActionTransition içinde
  const ekran = read("src/app/panel/ayarlar/older-activity.tsx");
  assert.match(ekran, /downloadCsv\(islemCsvAdi\(/);
  assert.match(ekran, /const \[pending, run\] = useActionTransition\(\);/);
});
