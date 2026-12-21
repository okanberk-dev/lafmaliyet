/**
 * İşlem geçmişi (Ayarlar › İşlem geçmişi; docs/AYARLAR.md § 11): kartın satırı, işlem türleri ve "Daha eski kayıtlar"ın
 * süzgeç kuralları. Saf modül: kart (istemci), sayfa ve sunucu eylemi aynı tür listesini ve aynı satırı kullanır; sunucu
 * tür süzgecini bu listeyle kurar (src/server/data/islem-gecmisi.ts). Testleri tests/islem-gecmisi.test.ts.
 */

import { logPerson, sameName, type LogAccount } from "./activity-person";
import { activityViaView } from "./activity-via";
import { ALL_BRANCHES } from "./branches";
import { csvText } from "./csv";
import { dateTimeTR } from "./format";
import { activityActionLabel } from "./import-labels";

// ---------------------------------------------------------------- Gün ve saat

/** Kartın saat dilimi: gün başlıkları, saat ve "Daha eski kayıtlar"ın tarih aralığı aynı günü görür */
export const ISLEM_SAAT_DILIMI = "Europe/Istanbul";
const TZ = ISLEM_SAAT_DILIMI;

/** Kafenin saatine göre gün anahtarı (YYYY-MM-DD) */
export const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/** İşlem geçmişi gün başlıkları: "Bugün", "Dün", "17 Ekim 2026 Cumartesi" */
export function dayLabeler(now: Date) {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  return (d: Date) => {
    const k = dayKey(d);
    if (k === today) return "Bugün";
    if (k === yesterday) return "Dün";
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long", timeZone: TZ });
  };
}

// ---------------------------------------------------------------- Kartın satırı

export type LogEntry = {
  id: number;
  /** "19.10.2026 21:56" (ipucu) */
  at: string;
  iso: string;
  /** Gün anahtarı (YYYY-MM-DD) ve başlığı ("Bugün", "Dün", "17 Ekim 2026 Cumartesi") */
  day: string;
  dayLabel: string;
  time: string;
  userName: string | null;
  /** Kayıttaki ad; ad tek başına yanıltabiliyorsa hesabın e-postası (src/lib/activity-person.ts) */
  person: { name: string; email: string | null; label: string };
  /** Panel asistanının onay kartından yapıldı (docs/ASISTAN-ISLEMLER.md › İşlem geçmişi) */
  viaAssistant?: boolean;
  /**
   * Aracının görünüşü (src/lib/activity-via.ts): parantez içindeki metin ("asistan aracılığıyla", "sesli", "yazılı") ve
   * kişi adına asistan mı ("Asistan (adına: <kişi>)"). Çok adımlı planın adımında `step` ("plan #3f2a9c1b · adım 2/3"). Yoksa
   * eski görünüş
   */
  via?: { text: string; onBehalf: boolean; step?: string } | null;
  action: string;
  detail: string | null;
  /** Kaydın şubesi (şube ayrımı): "Tümü"de şubenin adı, şube seçiliyken şubesiz kayıtta "İşletme geneli"; yoksa null */
  branch?: string | null;
};

/** `activity_log` satırının kartın okuduğu alanları */
export interface ActivityRow {
  id: number;
  at: Date;
  userName: string | null;
  userId: number | null;
  via: string | null;
  action: string;
  detail: string | null;
  branchId: string | null;
}

/** Satırın bağlamı: hesaplar (e-posta gerekiyor mu), gün başlığı ve kaydın şubesinin yazısı */
export interface LogEntryContext {
  accounts: readonly LogAccount[];
  accountById: ReadonlyMap<number, LogAccount>;
  dayLabel: (d: Date) => string;
  branch: (id: string | null) => string | null;
}

/**
 * Kaydın şubesinin satırdaki yazısı: birden çok şube açıkken "Tümü"de şubenin adı, şube seçiliyken yalnız işletme geneli
 * (şubesiz) kayıtta "İşletme geneli"; tek şube açıkken hiç
 */
export function logBranchLabeler(branches: readonly { id: string; name: string; active: boolean }[], scope: string): (id: string | null) => string | null {
  const branchNames = new Map(branches.map((b) => [b.id, b.name]));
  const manyBranches = branches.filter((b) => b.active).length > 1;
  return (id: string | null): string | null => {
    if (!manyBranches) return null;
    if (scope === ALL_BRANCHES) return id ? (branchNames.get(id) ?? id) : null;
    return id ? null : "İşletme geneli";
  };
}

/** Kartın satırı (sayfanın son 60 kaydı ve "Daha eski kayıtlar" aynı satırı çizer) */
export function logEntryOf(l: ActivityRow, ctx: LogEntryContext): LogEntry {
  const { accounts, accountById, dayLabel } = ctx;
  return {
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
    branch: ctx.branch(l.branchId),
  };
}

// ---------------------------------------------------------------- İşlem türleri

export interface ActivityKind {
  kind: string;
  label: string;
  keys: readonly string[];
}

/**
 * İşlem adına göre tür (ikon, renk, süzgeç); ilk eşleşen kazanır, bu yüzden "silindi" en başta. Karaoke kullanıcıdan
 * önce: "Karaoke oturumu bitirildi" hesabın oturumu değildir (denetim E-65). Anahtarlar Türkçe küçük harfle yazılır; işlem
 * adı Türkçe küçük harfe çevrilip içinde aranır (sunucu aynı listeyle aynı sırada arar)
 */
export const ACTIVITY_KINDS = [
  { kind: "silme", label: "Silinenler", keys: ["silindi"] },
  { kind: "karaoke", label: "Karaoke", keys: ["karaoke"] },
  { kind: "kullanici", label: "Kullanıcı ve parola", keys: ["kullanıcı", "parola", "oturum", "iki adımlı"] },
  { kind: "ayar", label: "Ayarlar", keys: ["ayarlar", "sgk"] },
  { kind: "parasut", label: "Paraşüt", keys: ["paraşüt"] },
  { kind: "odeme", label: "Ödeme ve hatırlatıcı", keys: ["hatırlatıcı", "ödeme", "bildirim"] },
  { kind: "urun", label: "Ürün ve reçete", keys: ["satış fiyatı", "reçete", "ürün", "kategori"] },
  { kind: "fatura", label: "Fatura", keys: ["fatura"] },
  { kind: "hammadde", label: "Hammadde", keys: ["hammadde"] },
  { kind: "satis", label: "Satış", keys: ["satış", "pos", "ciro", "açık gün", "ay bilgisi"] },
  { kind: "sayim", label: "Stok sayımı", keys: ["sayım", "alınan miktar", "bulgu"] },
  { kind: "gider", label: "Gider ve personel", keys: ["gelir-gider", "sabit gider", "personel", "yatırım"] },
] as const satisfies readonly ActivityKind[];
export const OTHER_ACTIVITY_KIND = { kind: "diger", label: "Diğer", keys: [] } as const satisfies ActivityKind;

export type ActivityKindId = (typeof ACTIVITY_KINDS)[number]["kind"] | typeof OTHER_ACTIVITY_KIND.kind;
export const ACTIVITY_KIND_IDS: readonly ActivityKindId[] = [...ACTIVITY_KINDS.map((k) => k.kind), OTHER_ACTIVITY_KIND.kind];

/** İşlemin türü (kartta gösterilen ada göre: ilk aktarım "İlk veri aktarımı") */
export function activityKindOf(action: string): (typeof ACTIVITY_KINDS)[number] | typeof OTHER_ACTIVITY_KIND {
  const a = action.toLocaleLowerCase("tr-TR");
  return ACTIVITY_KINDS.find((k) => k.keys.some((key) => a.includes(key))) ?? OTHER_ACTIVITY_KIND;
}

// ---------------------------------------------------------------- Daha eski kayıtlar: süzgeç

/** Sunucudan bir seferde gelen kayıt ("Daha fazla" sonrakini getirir) */
export const ESKI_SAYFA = 50;
/** Özel aralık en çok bu kadar gün (iki uç dahil) */
export const ESKI_EN_COK_GUN = 366;
/** Aramanın en çok uzunluğu ve sözcük sayısı */
export const ESKI_ARAMA_EN_COK = 100;
const ESKI_SOZCUK_EN_COK = 8;

export const ESKI_ARALIKLAR = [
  { id: "hafta", label: "Bu hafta" },
  { id: "ay", label: "Bu ay" },
  { id: "gecen-ay", label: "Geçen ay" },
  { id: "ozel", label: "Özel aralık" },
] as const;
export type EskiAralik = (typeof ESKI_ARALIKLAR)[number]["id"];
export const ESKI_ARALIK_IDS = ESKI_ARALIKLAR.map((a) => a.id) as [EskiAralik, ...EskiAralik[]];

/** Takvimde var olan gün mü ("YYYY-MM-DD"; 2026-02-30 değil) */
function takvimGunu(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

const gunMs = (s: string) => Date.parse(`${s}T00:00:00Z`);
const gunEkle = (s: string, n: number) => new Date(gunMs(s) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Aralığın günleri (iki uç dahil, kartın saat diliminde): bu hafta pazartesiden bugüne, bu ay ayın 1'inden bugüne, geçen
 * ay baştan sona; özel aralık verilen iki gün (en çok 366 gün). Hatada kullanıcıya gösterilecek metin
 */
export function eskiAralikGunleri(aralik: EskiAralik, bugun: string, bas?: string | null, bit?: string | null): { bas: string; bit: string } | { hata: string } {
  const ayBasi = `${bugun.slice(0, 8)}01`;
  switch (aralik) {
    case "hafta":
      return { bas: gunEkle(bugun, -((new Date(gunMs(bugun)).getUTCDay() + 6) % 7)), bit: bugun };
    case "ay":
      return { bas: ayBasi, bit: bugun };
    case "gecen-ay": {
      const son = gunEkle(ayBasi, -1);
      return { bas: `${son.slice(0, 8)}01`, bit: son };
    }
    case "ozel": {
      if (!bas || !bit) return { hata: "Başlangıç ve bitiş gününü seçin" };
      if (!takvimGunu(bas) || !takvimGunu(bit)) return { hata: "Geçersiz tarih" };
      if (bas > bit) return { hata: "Başlangıç günü bitişten sonra olamaz" };
      if ((gunMs(bit) - gunMs(bas)) / 86_400_000 + 1 > ESKI_EN_COK_GUN) return { hata: `Aralık en çok ${ESKI_EN_COK_GUN} gün olabilir` };
      return { bas, bit };
    }
  }
}

/**
 * Arama için katlama: Türkçe büyük/küçük harf ve aksan duyarsız ("Süt" ~ "sut"; kartın aramasıyla aynı,
 * src/components/ui/filters.tsx fold)
 */
export function aramaKatla(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Veritabanındaki katlamanın harf tablosu: `lower(translate(metin, KATLA_KAYNAK, KATLA_HEDEF))` Türkçe harflerde
 * aramaKatla ile aynı sonucu verir (veritabanının yerel ayarından bağımsız; I ve İ önce çevrilir). Tablonun dışındaki
 * aksanlı harf (é) yalnız küçültülür
 */
export const KATLA_KAYNAK = "ÇĞİIÖŞÜÂÎÛçğıöşüâîû";
export const KATLA_HEDEF = "cgiiosuaiucgiosuaiu";

/**
 * Tür süzgecinin küçük harfi: `lower(translate(metin, TR_BUYUK, TR_KUCUK))` Türkçe harflerde toLocaleLowerCase("tr-TR")
 * ile aynı (I → ı, İ → i)
 */
export const TR_BUYUK = "ÇĞİIÖŞÜÂÎÛ";
export const TR_KUCUK = "çğiıöşüâîû";

/** Aramanın sözcükleri (katlanmış, tekrarsız, en çok 8): her biri kayıtta geçmeli */
export function aramaSozcukleri(q: string | null | undefined): string[] {
  const words = aramaKatla((q ?? "").slice(0, ESKI_ARAMA_EN_COK)).trim().split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, ESKI_SOZCUK_EN_COK);
}

/** LIKE deseni: metin içinde geçer; % _ ve \ kaçırılır (sorgu `escape '\'` ile) */
export function likeDeseni(s: string): string {
  return `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Kişi süzgeci: bir hesabın bütün kayıtları (eski adıyla yazılanlar dahil) ya da hesabı olmayan kayıtlar (sistem, eski) */
export type EskiKisi = "hesapsiz" | `hesap:${number}`;
export const HESAPSIZ_ETIKET = "Hesabı olmayan kayıtlar (Sistem, eski)";

export function eskiKisiCoz(v: string | null | undefined): { hesap: number } | "hesapsiz" | null {
  if (!v) return null;
  if (v === "hesapsiz") return "hesapsiz";
  const m = /^hesap:([1-9]\d{0,9})$/.exec(v);
  return m ? { hesap: Number(m[1]) } : null;
}

/** Kişi seçicisinin seçenekleri: bütün hesaplar bugünkü adıyla (aynı ad iki hesaptaysa e-postasıyla), sonda hesapsızlar */
export function eskiKisiSecenekleri(accounts: readonly LogAccount[]): { value: EskiKisi; label: string }[] {
  const out = accounts.map((a) => {
    const name = a.name.trim() || a.email;
    const twin = accounts.some((b) => b.id !== a.id && sameName(b.name, a.name));
    return { value: `hesap:${a.id}` as EskiKisi, label: twin ? `${name} (${a.email})` : name };
  });
  out.sort((x, y) => x.label.localeCompare(y.label, "tr"));
  return [...out, { value: "hesapsiz", label: HESAPSIZ_ETIKET }];
}

/**
 * Sayfalama imleci: son kaydın anı (mikrosaniyeyle, UTC) ve kimliği. Sıra (an, kimlik) azalan; sonraki sayfa imleçten
 * küçük olanlar. An milisaniyeye yuvarlanmaz: aynı milisaniyedeki iki kayıt atlanmaz, iki kez de gelmez
 */
const IMLEC = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)~([1-9]\d{0,9})$/;

export function eskiImlecYaz(at: string, id: number): string {
  return `${at}~${id}`;
}

export function eskiImlecCoz(v: string | null | undefined): { at: string; id: number } | null {
  const m = v ? IMLEC.exec(v) : null;
  return m ? { at: m[1], id: Number(m[2]) } : null;
}

// ---------------------------------------------------------------- Daha eski kayıtlar: satır ve CSV

/** "Daha eski kayıtlar"ın satırı: kartın satırı ve kaydın şubesinin adı (CSV; şubesiz kayıt "İşletme geneli") */
export type EskiKayit = LogEntry & { subeAdi: string };

/** Düz metin kişi (CSV): "Ayşe (asistan aracılığıyla)", "Asistan (adına: Ayşe) (sesli)"; ad yanıltabiliyorsa e-postasıyla */
export function islemKisiSatiri(e: Pick<LogEntry, "person" | "viaAssistant" | "via">): string {
  const who = e.person.label;
  if (!e.viaAssistant) return who;
  const text = e.via?.text ?? "asistan aracılığıyla";
  if (e.via?.onBehalf) return `Asistan (adına: ${who}) (${text})`;
  return `${who} (${text})${e.via?.step ? ` · ${e.via.step}` : ""}`;
}

export const ISLEM_CSV_BASLIK = ["Tarih", "Kişi", "Şube", "İşlem", "Ayrıntı"] as const;

/** Görünen listenin CSV satırları (başlıkla): yalnız o an yüklenmiş kayıtlar */
export function islemCsvSatirlari(kayitlar: readonly EskiKayit[]): string[][] {
  return [[...ISLEM_CSV_BASLIK], ...kayitlar.map((k) => [k.at, islemKisiSatiri(k), k.subeAdi, k.action, k.detail ?? ""].map(csvText))];
}

/** CSV'nin adı: "islem-gecmisi-2026-11-01-2026-11-30.csv" */
export const islemCsvAdi = (bas: string, bit: string) => `islem-gecmisi-${bas}-${bit}.csv`;
