/**
 * Ay bazlı ayarlar (docs/AYARLAR.md; P5, 27 Kasım 2026): parayı etkileyen oranlar ve tutarlar "şu aydan itibaren"
 * sürümlerle saklanır (`setting_versions`), hesap her ayı kendi ayarıyla yapar. Eski "tek ayar" modelinde bir
 * oran değişince geçmiş aylar da yeniden hesaplanıyordu; artık değişiklik yalnız seçilen aydan (ya da yalnız o aydan)
 * itibaren geçer.
 *
 * Kural (personel ve sabit gider sürümleriyle aynı, engine.ts versionAt): ayda geçerli değer `fromMonth` ≤ ay olan en son
 * sürümdür; sürümü olmayan anahtar ve ilk sürümden önceki aylar taban değeri okur (`settings` tablosu ya da varsayılan,
 * şubenin POS oranında `branches.pos_rate`). Göç (0101) bugünkü değerleri ilk aydan (`BASE_MONTH`) geçerli sürüm olarak
 * yazdı: hiçbir ayın rakamı değişmedi. Saf modül: motor, sunucu ve istemci kullanır; tests/ay-ayarlari.test.ts.
 */

import type { Dil } from "@/lib/dil";
import { cozHata, zMetin } from "@/lib/dil/hata";
import type { Settings } from "./calc/types";
import { ortakBicim } from "./dil/ortak-bicim";
import { ayDegeriMetin } from "./month-settings-metin";

/** Ay bazlı saklanan genel ayarlar (hepsi sayı) */
export const MONTH_SETTING_KEYS = [
  "kdv",
  "kdvHizmet",
  "komisyon",
  "kartOrani",
  "fire",
  "isciSgk",
  "isciIssizlik",
  "isverenSgk",
  "isverenIssizlik",
  "mealCardDaily",
  "mealCardDays",
  "alisKdvAmbalaj",
  "alisKdvGida",
  // Hesap kuralı sürümü (EX1 PR 8): ay bazlı, yalnız "şu aydan itibaren" ve yalnız yükselir (CALC_VERSION_KEY)
  "hesapSurumu",
] as const satisfies readonly (keyof Settings)[];

export type MonthSettingKey = (typeof MONTH_SETTING_KEYS)[number];

/**
 * Hesap kuralı sürümü (EX1 PR 8): rakam değiştiren bir kural yalnız bu ayarın o ayda geçerli değeri yeterince büyükse
 * işler (1 = bugünkü kurallar, taban; 2 ve 3 sonraki PR'larda). Kapanmış aylar sürüm 1'de kalır: değer yalnız açık
 * en eski aydan "şu aydan itibaren" girilir (kapalı aya dokunan giriş `closedMonthIn` ile reddedilir). Bu PR'da hiçbir
 * kural değere bakmaz; motor yalnız okur (`createModel › hesapSurumuAt`)
 */
export const CALC_VERSION_KEY = "hesapSurumu" as const;
/** En yüksek tanımlı hesap kuralı sürümü */
export const CALC_VERSION_MAX = 3;

/** Şube başına ay bazlı ayar: banka POS komisyon oranı (Şubeler › POS oranı) */
export const POS_RATE_KEY = "posRate";

/** Sürümün anahtarı: genel ayarlardan biri ya da şubenin POS oranı */
export type VersionKey = MonthSettingKey | typeof POS_RATE_KEY;

/** Göçün yazdığı başlangıç sürümünün ayı: "ilk aydan" (panelde bundan önce veri yok) */
export const BASE_MONTH = "2000-01";

export const isMonthSettingKey = (k: unknown): k is MonthSettingKey => typeof k === "string" && (MONTH_SETTING_KEYS as readonly string[]).includes(k);
export const isVersionKey = (k: unknown): k is VersionKey => k === POS_RATE_KEY || isMonthSettingKey(k);

type Kind = "pct" | "tl" | "int";

/** Ekrandaki ad, biçim ve geçerli aralık (Ayarlar formunun ve eylemin sınırlarıyla aynı) */
export const VERSION_KEY_INFO: Record<VersionKey, { label: string; kind: Kind; max: number; min?: number }> = {
  kdv: { label: zMetin(ayDegeriMetin, (m) => m.satisKdv), kind: "pct", max: 1 },
  kdvHizmet: { label: zMetin(ayDegeriMetin, (m) => m.hizmetSatisiKdv), kind: "pct", max: 1 },
  komisyon: { label: zMetin(ayDegeriMetin, (m) => m.posKomisyonuKasaKarti), kind: "pct", max: 1 },
  kartOrani: { label: zMetin(ayDegeriMetin, (m) => m.kartliSatisOrani), kind: "pct", max: 1 },
  fire: { label: zMetin(ayDegeriMetin, (m) => m.firePayi), kind: "pct", max: 1 },
  isciSgk: { label: zMetin(ayDegeriMetin, (m) => m.isciSgk), kind: "pct", max: 1 },
  isciIssizlik: { label: zMetin(ayDegeriMetin, (m) => m.isciIssizlik), kind: "pct", max: 1 },
  isverenSgk: { label: zMetin(ayDegeriMetin, (m) => m.isverenSgk), kind: "pct", max: 1 },
  isverenIssizlik: { label: zMetin(ayDegeriMetin, (m) => m.isverenIssizlik), kind: "pct", max: 1 },
  mealCardDaily: { label: zMetin(ayDegeriMetin, (m) => m.yemekKartiGunluk), kind: "tl", max: 100_000 },
  mealCardDays: { label: zMetin(ayDegeriMetin, (m) => m.yemekKartiAydaGun), kind: "int", max: 31, min: 1 },
  alisKdvAmbalaj: { label: zMetin(ayDegeriMetin, (m) => m.ambalajinAlisKdvSi), kind: "pct", max: 1 },
  alisKdvGida: { label: zMetin(ayDegeriMetin, (m) => m.gidaninAlisKdvSi), kind: "pct", max: 1 },
  hesapSurumu: { label: zMetin(ayDegeriMetin, (m) => m.hesapKuraliSurumu), kind: "int", max: CALC_VERSION_MAX, min: 1 },
  posRate: { label: zMetin(ayDegeriMetin, (m) => m.posOrani), kind: "pct", max: 0.1 },
};

/** Saklanan sürüm: genel ayarda `branchId` boş metin */
export interface SettingVersion {
  id?: number;
  key: string;
  branchId: string;
  /** YYYY-MM: bu aydan itibaren (sonraki sürüme kadar) */
  fromMonth: string;
  value: number;
  note?: string | null;
  createdBy?: string | null;
  /** ISO */
  createdAt?: string | null;
}

/** Değişikliğin biçimi: "şu aydan itibaren" (sonraki kayıtlı değişikliğe kadar) ya da "yalnız bu ay" */
export type ChangeMode = "from" | "only";
export const CHANGE_MODE_LABELS: Record<ChangeMode, string> = { from: zMetin(ayDegeriMetin, (m) => m.suAydanItibaren), only: zMetin(ayDegeriMetin, (m) => m.yalnizBuAy) };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (v: unknown): v is string => typeof v === "string" && MONTH.test(v);

/** "2026-12" → "2027-01" (delta ay kaydırır) */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Değer anahtarın aralığında mı (bozuk sürüm yok sayılır, hesap NaN olmasın) */
export function versionValueValid(key: VersionKey, v: unknown): v is number {
  const info = VERSION_KEY_INFO[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < (info.min ?? 0) || v > info.max) return false;
  return info.kind !== "int" || Number.isInteger(v);
}

/** Bir anahtarın (ve şubenin) sürümleri, ayına göre sıralı; geçersiz değer ve ay atlanır */
export function versionsOf(versions: readonly SettingVersion[] | undefined, key: VersionKey, branchId = ""): SettingVersion[] {
  return (versions ?? [])
    .filter((v) => v.key === key && (v.branchId ?? "") === branchId && isMonth(v.fromMonth) && versionValueValid(key, v.value))
    .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
}

/** Sıralı sürümlerde ayın değeri: fromMonth ≤ ay olan en son sürüm; yoksa taban */
export function valueAt(sorted: readonly SettingVersion[], base: number, month: string): number {
  let out = base;
  for (const v of sorted) {
    if (v.fromMonth > month) break;
    out = v.value;
  }
  return out;
}

/**
 * Ayın ayarları: ay bazlı anahtarlar o ayda geçerli sürümden, ötekiler tabandan. Sürüm yoksa tabanın kendisi döner
 * (aynı nesne): sürümsüz veri kümesi (testler, ilk aktarım) bugünkü gibi hesaplanır
 */
export function settingsAt<T extends Settings>(base: T, versions: readonly SettingVersion[] | undefined, month: string): T {
  if (!versions?.length) return base;
  let out: T | null = null;
  for (const key of MONTH_SETTING_KEYS) {
    const list = versionsOf(versions, key);
    if (!list.length) continue;
    const v = valueAt(list, base[key], month);
    if (v !== base[key]) {
      out ??= { ...base };
      (out as Settings)[key] = v;
    }
  }
  return out ?? base;
}

/**
 * Ay ay ayar çözücü (motor, vergi ve nakit planı): ay başına bir kez hesaplanır. `base` sürümsüz ayarlar (settings tablosu
 * ve varsayılanlar), `versions` bütün sürümler (şubelerin POS oranı dahil)
 */
export function monthSettingsResolver<T extends Settings>(base: T, versions: readonly SettingVersion[] | undefined): (month: string) => T {
  if (!versions?.length) return () => base;
  const cache = new Map<string, T>();
  return (month: string) => {
    let s = cache.get(month);
    if (!s) {
      s = settingsAt(base, versions, month);
      cache.set(month, s);
    }
    return s;
  };
}

/** Şubenin ayda geçerli POS oranı: şubenin sürümlerinden, yoksa `branches.pos_rate` */
export function branchPosRateAt(versions: readonly SettingVersion[] | undefined, branchId: string, baseRate: number, month: string): number {
  return valueAt(versionsOf(versions, POS_RATE_KEY, branchId), baseRate, month);
}

// ---------------------------------------------------------------- Değişikliğin planı

export interface ChangePlan {
  /** Yazılacak (ay → değer) sürümler; aynı ayda sürüm varsa üzerine */
  upserts: { fromMonth: string; value: number }[];
  /** Silinecek sürümlerin ayları (önceki değerle aynı olan gereksiz sürüm) */
  deletes: string[];
  /** Değeri değişen aylar: `from`'dan `through`'ya (null = sonu yok, sonraki değişiklik de yok) */
  affected: { from: string; through: string | null };
  /** Değişiklikten önceki değer (seçilen ayda) */
  before: number;
}

/**
 * Bir değişikliğin planı (saf; eylem işlemin içinde uygular). Seçilen ayda değer zaten aynıysa null.
 * - "from": seçilen aydan sonraki kayıtlı değişikliğe kadar (o ay ve sonrası kendi değerinde kalır).
 * - "only": yalnız seçilen ay; ertesi ayda sürüm yoksa ertesi aya eski değer yazılır.
 * Ardından önceki sürümle aynı değeri taşıyan gereksiz sürümler silinir (ilk sürüm hiç silinmez).
 */
export function planChange(sorted: readonly SettingVersion[], base: number, value: number, month: string, mode: ChangeMode): ChangePlan | null {
  const before = valueAt(sorted, base, month);
  if (Math.abs(before - value) < 1e-12) return null;
  const next = sorted.find((v) => v.fromMonth > month)?.fromMonth ?? null;
  const upserts: ChangePlan["upserts"] = [{ fromMonth: month, value }];
  let through: string | null = next ? addMonths(next, -1) : null;
  if (mode === "only") {
    const after = addMonths(month, 1);
    through = month;
    const atAfter = sorted.some((v) => v.fromMonth === after);
    const afterValue = valueAt(sorted, base, after);
    if (!atAfter && Math.abs(afterValue - value) >= 1e-12) upserts.push({ fromMonth: after, value: afterValue });
  }
  // Uygulandıktan sonraki liste: gereksiz sürümleri bul
  const merged = new Map(sorted.map((v) => [v.fromMonth, v.value]));
  for (const u of upserts) merged.set(u.fromMonth, u.value);
  return { upserts, deletes: redundantMonths(merged), affected: { from: month, through }, before };
}

/** Önceki sürümle aynı değeri taşıyan sürümlerin ayları (ilk sürüm hariç) */
export function redundantMonths(values: ReadonlyMap<string, number>): string[] {
  const out: string[] = [];
  let prev: number | null = null;
  for (const m of [...values.keys()].sort()) {
    const v = values.get(m)!;
    if (prev !== null && Math.abs(prev - v) < 1e-12) out.push(m);
    else prev = v;
  }
  return out;
}

/** "Şu aydan itibaren" dışındaki kip bu anahtarda kapalı mı (hesap kuralı sürümü geriye dönmez, tek aya yazılamaz) */
export const fromOnlyKey = (key: VersionKey): boolean => key === CALC_VERSION_KEY;

/** Sürümleri ay sırasında, taban dahil, hiçbir yerde düşmüyor mu (hesap kuralı sürümü geriye dönmez) */
export function nonDecreasing(sorted: readonly { fromMonth: string; value: number }[], base: number): boolean {
  let prev = base;
  for (const v of [...sorted].sort((a, b) => a.fromMonth.localeCompare(b.fromMonth))) {
    if (v.value < prev) return false;
    prev = v.value;
  }
  return true;
}

/**
 * Hesap kuralı sürümünün değişikliği kabul edilebilir mi (saf; sunucu `applySettingChange` ve ekran aynısını kullanır).
 * Başka anahtarda null. Sürüm için: (1) yalnız "şu aydan itibaren", (2) önceki aydaki değerden küçük olamaz (sürüm geriye
 * dönmez), (3) sonraki kayıtlı sürümden büyük olamaz (araya girince sonraki ay geriye dönerdi; önce o değişiklik
 * kaldırılır). Kapalı aya dokunma ayrıca `closedMonthIn` ile denetlenir
 */
export function versionChangeProblem(key: VersionKey, sorted: readonly SettingVersion[], base: number, value: number, month: string, mode: ChangeMode, dil: Dil = "tr"): string | null {
  const soz = ayDegeriMetin(dil);
  if (!fromOnlyKey(key)) return null;
  const label = cozHata(VERSION_KEY_INFO[key].label, dil);
  if (mode !== "from") return soz.yalnizSuAydanItibaren(label);
  const prevMonth = addMonths(month, -1);
  const prev = valueAt(sorted, base, prevMonth);
  if (value < prev) return soz.geriyeDonmezAyindaSurum(label, fromMonthText(prevMonth, dil), prev);
  const next = sorted.find((v) => v.fromMonth > month);
  if (next && value > next.value) {
    return soz.ayindanItibarenSurumKayitli(label, fromMonthText(next.fromMonth, dil), next.value);
  }
  return null;
}

/** Sürümü kaldırmanın etkisi: değeri değişen aylar (sürümün ayından sonraki sürüme kadar) ve geri dönülen değer */
export function removalEffect(sorted: readonly SettingVersion[], base: number, month: string): { from: string; through: string | null; back: number } {
  const next = sorted.find((v) => v.fromMonth > month)?.fromMonth ?? null;
  return { from: month, through: next ? addMonths(next, -1) : null, back: valueAt(sorted.filter((v) => v.fromMonth < month), base, month) };
}

/**
 * Kapalı dönem kilidi (docs/DONEM-KAPANISI.md): değişikliğin değiştirdiği aylardan kapalı olan ilki; yoksa null. Ayar
 * kapalı ayın rakamını sessizce değiştirmesin diye eylem bunu reddeder
 */
export function closedMonthIn(affected: { from: string; through: string | null }, closed: Iterable<string>): string | null {
  let first: string | null = null;
  for (const m of closed) {
    if (m >= affected.from && (affected.through === null || m <= affected.through) && (first === null || m < first)) first = m;
  }
  return first;
}

// ---------------------------------------------------------------- Metinler

const pctText = (v: number, dil: Dil) => {
  const n = ortakBicim(dil).num(Math.round(v * 1_000_000) / 10_000, 4);
  return dil === "en" ? `${n}%` : `%${n}`;
};

/** Değerin ekrandaki yazılışı: "%19,75", "330 ₺", "26 gün" */
export function versionValueText(key: VersionKey, v: number, dil: Dil = "tr"): string {
  const soz = ayDegeriMetin(dil);
  const kind = VERSION_KEY_INFO[key].kind;
  if (key === CALC_VERSION_KEY) return soz.surum(ortakBicim(dil).num(v, 3));
  if (kind === "pct") return pctText(v, dil);
  if (kind === "int") return soz.gun(ortakBicim(dil).num(v, 3));
  return `${ortakBicim(dil).num(v, 2)} ₺`;
}

/** "2026-10" → "Ekim 2026"; başlangıç sürümü "ilk ay" */
export function fromMonthText(month: string, dil: Dil = "tr"): string {
  const soz = ayDegeriMetin(dil);
  if (month <= BASE_MONTH) return soz.ilkAy;
  return ortakBicim(dil).monthLabel(month);
}

/** Sayının ayrılma hâli eki, okunuşunun son sesine göre: 2026'dan, 2027'den, 2025'ten, 2040'tan */
export function numberAblative(n: number): string {
  const last = n % 10;
  if (last !== 0) return ["", "den", "den", "ten", "ten", "ten", "dan", "den", "den", "dan"][last];
  const tens = Math.floor(n / 10) % 10;
  if (tens !== 0) return ["", "dan", "den", "dan", "tan", "den", "tan", "ten", "den", "dan"][tens];
  // yüz, bin: "yüzden", "binden"
  return "den";
}

/** "Ekim 2026'dan itibaren", "Ocak 2027'den itibaren", "ilk aydan itibaren" */
export function fromMonthAblative(month: string, dil: Dil = "tr"): string {
  const soz = ayDegeriMetin(dil);
  if (month <= BASE_MONTH) return soz.ilkAydan;
  const y = Number(month.slice(0, 4));
  return dil === "en" ? fromMonthText(month, dil) : `${fromMonthText(month, dil)}'${numberAblative(y)}`;
}

/** Etkilenen ayların yazılışı: "Ekim 2026", "Ekim 2026 – Kasım 2026", "Ekim 2026'dan itibaren" */
export function affectedText(a: { from: string; through: string | null }, dil: Dil = "tr"): string {
  const soz = ayDegeriMetin(dil);
  if (a.through === null) return soz.itibaren(fromMonthAblative(a.from, dil));
  if (a.through === a.from) return fromMonthText(a.from, dil);
  return `${fromMonthText(a.from, dil)} – ${fromMonthText(a.through, dil)}`;
}

/** Değişen ayarın başındaki şube: "North POS oranı", İngilizcesi "North · Card terminal rate" */
export const subeliAyarAdi = (key: VersionKey, branchName: string | null | undefined, dil: Dil = "tr"): string => {
  const ad = cozHata(VERSION_KEY_INFO[key].label, dil);
  return branchName ? `${branchName}${dil === "en" ? " · " : " "}${ad}` : ad;
};

/** İşlem geçmişinin satırı: "İşveren SGK %15,75 → %19,75 (Ocak 2027'den itibaren)" */
export function changeLogText(key: VersionKey, before: number, after: number, affected: { from: string; through: string | null }, branchName?: string | null, dil: Dil = "tr"): string {
  return `${subeliAyarAdi(key, branchName, dil)} ${versionValueText(key, before, dil)} → ${versionValueText(key, after, dil)} (${affectedText(affected, dil)})`;
}

/**
 * İki sürüm listesinin değerce farklı olduğu aylar ("Geri al"ın sunucu denetimi): `from` ilk farklı ay, `through` son
 * farklı ay (sonuna dek farklıysa null). Hiç fark yoksa null. `differs` bir ayın iki listede farklı olup olmadığını söyler
 * (kapalı ay denetimi istemcinin bildirdiği aralığa değil bu farka bakar)
 */
export function versionDiff(
  before: readonly SettingVersion[],
  after: readonly SettingVersion[],
  base: number,
): { from: string; through: string | null; differs: (month: string) => boolean } | null {
  const differs = (m: string) => valueAt(before, base, m) !== valueAt(after, base, m);
  const marks = [...new Set([BASE_MONTH, ...before.map((v) => v.fromMonth), ...after.map((v) => v.fromMonth)])].sort();
  let from: string | null = null;
  let through: string | null = null;
  for (let i = 0; i < marks.length; i++) {
    if (!differs(marks[i])) continue;
    from ??= marks[i];
    through = i + 1 < marks.length ? addMonths(marks[i + 1], -1) : null;
  }
  return from === null ? null : { from, through, differs };
}

/**
 * Ekranın "kapalı ay" dediği aylar (docs/AYARLAR.md §5): hesabı oturmuş aylar (Maaşlar ve Gelir-gider'in kapalı aylar
 * listesi: bu aydan önce açık günü ya da elle girişi olan ay; `closedDataMonths`) ile Ayarlar › Dönem kapanışı'nda
 * elle kapatılan aylar. İki liste ayrı kavramdır; uyarı ve metinler ikisinin birleşimini okur. Eskiden yeniye, yinelenmeden
 */
export function unionClosedMonths(...lists: readonly (readonly string[] | undefined)[]): string[] {
  return [...new Set(lists.flatMap((l) => l ?? []))].sort();
}

/**
 * İşveren SGK'nın yasal orandan farklı olduğu en eski AÇIK ay (sahibin kararı, 30 Kasım 2026: teşvik yok, yasal oran
 * açık en eski aydan girilir; docs/AYARLAR.md §3). Yalnız bu aya bakmak yetmez: bu ay %19,75 iken açık geçen ay %15,75
 * kalabilir. `values` seçilebilir ayların değeri. `closed` ekranın kapalı ayları (`unionClosedMonths`: hesabı oturmuş
 * aylar ∪ dönem kapanışı). Yalnız SON kapalı aydan sonraki açık kuyruğa bakılır: kapalı ayların oranı eski kalır
 * (sahibin kararı) ve onlara "şu aydan itibaren" girilen değişiklik kapalı ayların rakamını değiştirirdi. Hepsi yasal
 * oransa null
 */
export function sgkOffLegal(
  values: Readonly<Record<string, number | undefined>>,
  months: readonly string[],
  closed: readonly string[],
  legal: number,
): { month: string; value: number } | null {
  const lastClosed = [...closed].sort().at(-1) ?? "";
  for (const m of [...months].sort()) {
    const v = values[m];
    if (v !== undefined && m > lastClosed && Math.abs(v - legal) > 1e-9) return { month: m, value: v };
  }
  return null;
}

/**
 * sgkOffLegal'ın bakacağı aylar: hesap kuralı sürümü 3 ayları çıkarılır (o aylarda personel maliyeti yasal bordrodan,
 * SGK oranları bordro kuralından; Maaşlar › SGK oranları'nda alanlar salt okunur, oran girilemez). Maaşlar ve Ayarlar aynı
 * kuralı okur. `legalMonths`: ay → sürüm 3'te mi (model.yasalBordroAt)
 */
export function sgkRateMonths(months: readonly string[], legalMonths: Readonly<Record<string, boolean>>): string[] {
  return months.filter((m) => legalMonths[m] !== true);
}

/** sgkOffLegal'ın yönlendirmesi: "Açık Kasım 2026'da işveren SGK %15,75, yasal orandan 4 puan farklı: …" */
export function sgkOffLegalText(off: { month: string; value: number }, legal: number, dil: Dil = "tr"): string {
  const soz = ayDegeriMetin(dil);
  const points = ortakBicim(dil).num(Math.abs(off.value - legal) * 100, 2);
  return soz.acikAyindaIsverenSgk(fromMonthText(off.month, dil), pctText(off.value, dil), points, fromMonthText(off.month, dil), pctText(legal, dil));
}

/**
 * Değişikliğin seçilebileceği aylar (eskiden yeniye): verinin ilk ayından bu aydan 12 ay sonrasına. Veri yoksa bu ay
 */
export function changeMonthOptions(firstDataMonth: string | null, currentMonth: string): string[] {
  const start = firstDataMonth && firstDataMonth < currentMonth ? firstDataMonth : currentMonth;
  const end = addMonths(currentMonth, 12);
  const out: string[] = [];
  for (let m = start; m <= end; m = addMonths(m, 1)) out.push(m);
  return out;
}
