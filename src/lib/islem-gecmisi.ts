/**
 * İşlem geçmişi (Ayarlar › İşlem geçmişi; docs/AYARLAR.md § 11): kartın satırı, işlem türleri ve "Daha eski kayıtlar"ın
 * süzgeç kuralları. Saf modül: kart (istemci), sayfa ve sunucu eylemi aynı tür listesini ve aynı satırı kullanır; sunucu
 * tür süzgecini bu listeyle kurar (src/server/data/islem-gecmisi.ts). Testleri tests/islem-gecmisi.test.ts.
 */

import { logPerson, sameName, type LogAccount } from "./activity-person";
import { activityViaView } from "./activity-via";
import { tumuMu } from "./branches";
import { csvText } from "./csv";
import type { Dil } from "./dil";
import { anBicimi, anSaati } from "./dil/an";
import { geriOku } from "./dil/geri-oku";
import { dateTimeTR } from "./format";
import { activityActionLabel } from "./import-labels";
import { islemGecmisiHata, islemGecmisiMetin } from "./islem-gecmisi-metin";

// ---------------------------------------------------------------- Gün ve saat

/** Kartın saat dilimi: gün başlıkları, saat ve "Daha eski kayıtlar"ın tarih aralığı aynı günü görür */
export const ISLEM_SAAT_DILIMI = "Europe/Istanbul";
const TZ = ISLEM_SAAT_DILIMI;

/** Kafenin saatine göre gün anahtarı (YYYY-MM-DD) */
export const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/** İşlem geçmişi gün başlıkları: "Bugün", "Dün", "17 Ekim 2026 Cumartesi" / "Saturday 17 October 2026" */
export function dayLabeler(now: Date, dil: Dil = "tr") {
  const m = islemGecmisiMetin(dil);
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  return (d: Date) => {
    const k = dayKey(d);
    if (k === today) return m.bugun;
    if (k === yesterday) return m.dun;
    return anBicimi(dil).uzunGun(d);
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
   * Aracının görünüşü, okuyanın dilinde (src/lib/activity-via.ts): parantez içindeki metin ("asistan aracılığıyla", "sesli", "yazılı") ve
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
  /** Okuyanın dili; işlem ve ayrıntı kayıttaki gibi kalır */
  dil?: Dil;
}

/**
 * Kaydın şubesinin satırdaki yazısı: birden çok şube açıkken "Tümü"de şubenin adı, şube seçiliyken yalnız işletme geneli
 * (şubesiz) kayıtta "İşletme geneli"; tek şube açıkken hiç
 */
export function logBranchLabeler(branches: readonly { id: string; name: string; active: boolean }[], scope: string, dil: Dil = "tr"): (id: string | null) => string | null {
  const branchNames = new Map(branches.map((b) => [b.id, b.name]));
  const manyBranches = branches.filter((b) => b.active).length > 1;
  return (id: string | null): string | null => {
    if (!manyBranches) return null;
    if (tumuMu(scope)) return id ? (branchNames.get(id) ?? id) : null;
    return id ? null : islemGecmisiMetin(dil).isletmeGeneli;
  };
}

/** Aracının görünüşü (src/lib/activity-via.ts) okuyanın dilinde */
function viaOf(via: string | null, dil: Dil): LogEntry["via"] {
  const v = activityViaView(via);
  if (!v || dil === "tr") return v;
  const tr = islemGecmisiMetin.tr;
  const m = islemGecmisiMetin(dil);
  const k = (Object.keys(tr.araci) as (keyof typeof tr.araci)[]).find((x) => tr.araci[x] === v.text);
  const plan = v.step ? geriOku(tr.planAdimi, v.step) : null;
  const izin = v.step && !plan ? geriOku(tr.kaliciIzin, v.step) : null;
  return { ...v, text: k ? m.araci[k] : v.text, ...(plan ? { step: m.planAdimi(...plan) } : izin ? { step: m.kaliciIzin(...izin) } : {}) };
}

/** Kaydın kişisi; hesabı olmayan sistem kaydının adı okuyanın dilinde (kişilerin adı yazıldığı gibi) */
function personOf(l: ActivityRow, account: LogAccount | null, accounts: readonly LogAccount[], dil: Dil): LogEntry["person"] {
  const p = logPerson(l.userName, account, accounts);
  if (l.userId !== null || p.name !== islemGecmisiMetin.tr.sistem) return p;
  const name = islemGecmisiMetin(dil).sistem;
  return { ...p, name, label: name };
}

/** Kartın satırı (sayfanın son 60 kaydı ve "Daha eski kayıtlar" aynı satırı çizer) */
export function logEntryOf(l: ActivityRow, ctx: LogEntryContext): LogEntry {
  const { accounts, accountById, dayLabel, dil = "tr" } = ctx;
  return {
    id: l.id,
    at: dateTimeTR(l.at),
    iso: l.at.toISOString(),
    day: dayKey(l.at),
    dayLabel: dayLabel(l.at),
    time: anSaati(l.at),
    userName: l.userName,
    person: personOf(l, (l.userId !== null && accountById.get(l.userId)) || null, accounts, dil),
    viaAssistant: activityViaView(l.via) !== null,
    via: viaOf(l.via, dil),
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

const TUR = islemGecmisiMetin.tr.tur;

/**
 * İşlem adına göre tür (ikon, renk, süzgeç); ilk eşleşen kazanır, bu yüzden "silindi" en başta. Karaoke kullanıcıdan
 * önce: "Karaoke oturumu bitirildi" hesabın oturumu değildir (denetim E-65). Anahtarlar Türkçe küçük harfle yazılır; işlem
 * adı Türkçe küçük harfe çevrilip içinde aranır (sunucu aynı listeyle aynı sırada arar).
 * dil-sabit-blok: kayıttaki işlem adında aranır; türün ekrandaki adı `islemTuruAdi`
 */
export const ACTIVITY_KINDS = [
  { kind: "silme", label: TUR.silme, keys: ["silindi"] },
  { kind: "karaoke", label: TUR.karaoke, keys: ["karaoke"] },
  { kind: "kullanici", label: TUR.kullanici, keys: ["kullanıcı", "parola", "oturum", "iki adımlı"] },
  { kind: "ayar", label: TUR.ayar, keys: ["ayarlar", "sgk"] },
  { kind: "parasut", label: TUR.parasut, keys: ["paraşüt"] },
  { kind: "odeme", label: TUR.odeme, keys: ["hatırlatıcı", "ödeme", "bildirim"] },
  { kind: "urun", label: TUR.urun, keys: ["satış fiyatı", "reçete", "ürün", "kategori"] },
  { kind: "fatura", label: TUR.fatura, keys: ["fatura"] },
  { kind: "hammadde", label: TUR.hammadde, keys: ["hammadde"] },
  { kind: "satis", label: TUR.satis, keys: ["satış", "pos", "ciro", "açık gün", "ay bilgisi"] },
  { kind: "sayim", label: TUR.sayim, keys: ["sayım", "alınan miktar", "bulgu"] },
  { kind: "gider", label: TUR.gider, keys: ["gelir-gider", "sabit gider", "personel", "yatırım"] },
] as const satisfies readonly ActivityKind[];
export const OTHER_ACTIVITY_KIND = { kind: "diger", label: TUR.diger, keys: [] } as const satisfies ActivityKind;

export type ActivityKindId = (typeof ACTIVITY_KINDS)[number]["kind"] | typeof OTHER_ACTIVITY_KIND.kind;
export const ACTIVITY_KIND_IDS: readonly ActivityKindId[] = [...ACTIVITY_KINDS.map((k) => k.kind), OTHER_ACTIVITY_KIND.kind];

/** Türün adı okuyanın dilinde (süzgeç); `label` Türkçesidir */
export const islemTuruAdi = (kind: ActivityKindId, dil: Dil): string => islemGecmisiMetin(dil).tur[kind];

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
  { id: "hafta", label: islemGecmisiMetin.tr.aralik.hafta },
  { id: "ay", label: islemGecmisiMetin.tr.aralik.ay },
  { id: "gecen-ay", label: islemGecmisiMetin.tr.aralik["gecen-ay"] },
  { id: "ozel", label: islemGecmisiMetin.tr.aralik.ozel },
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
export function eskiAralikGunleri(aralik: EskiAralik, bugun: string, bas?: string | null, bit?: string | null, dil: Dil = "tr"): { bas: string; bit: string } | { hata: string } {
  const m = islemGecmisiHata(dil);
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
      if (!bas || !bit) return { hata: m.ikiGun };
      if (!takvimGunu(bas) || !takvimGunu(bit)) return { hata: m.tarih };
      if (bas > bit) return { hata: m.sira };
      if ((gunMs(bit) - gunMs(bas)) / 86_400_000 + 1 > ESKI_EN_COK_GUN) return { hata: m.uzun(ESKI_EN_COK_GUN) };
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
 * aksanlı harf (é) yalnız küçültülür. dil-sabit-blok: harf tablosu
 */
export const KATLA_KAYNAK = "ÇĞİIÖŞÜÂÎÛçğıöşüâîû";
export const KATLA_HEDEF = "cgiiosuaiucgiosuaiu";

/** Veritabanındaki katlamanın karşılığı (tablodaki harf çevrilir, kalanı küçülür) */
const vtKatla = (metin: string): string => [...metin].map((c) => (KATLA_KAYNAK.includes(c) ? KATLA_HEDEF[KATLA_KAYNAK.indexOf(c)] : c.toLowerCase())).join("");

/**
 * Kayıttaki bir adı "Daha eski kayıtlar"da aratan bağlantının metni: tablonun dışında aksanlı harfi olan sözcük ("Crème")
 * veritabanında bulunmazdı, aramaya girmez (kaydı öbür sözcükler bulur)
 */
export const aranabilir = (metin: string): string =>
  metin
    .split(/\s+/)
    .filter((w) => vtKatla(w) === aramaKatla(w))
    .join(" ");

/**
 * Tür süzgecinin küçük harfi: `lower(translate(metin, TR_BUYUK, TR_KUCUK))` Türkçe harflerde toLocaleLowerCase("tr-TR")
 * ile aynı (I → ı, İ → i). dil-sabit-blok: harf tablosu
 */
export const TR_BUYUK = "ÇĞİIÖŞÜÂÎÛ";
// dil-sabit: harf tablosu
export const TR_KUCUK = "çğiıöşüâîû";

/** Aramanın sözcükleri (katlanmış, tekrarsız, en çok 8): her biri kayıtta geçmeli */
export function aramaSozcukleri(q: string | null | undefined): string[] {
  const words = aramaKatla((q ?? "").slice(0, ESKI_ARAMA_EN_COK)).trim().split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, ESKI_SOZCUK_EN_COK);
}

/**
 * İngilizce ekranda satırda görünen ama kayıtta Türkçe duran iki sözün karşılığı ("(via the assistant)", "System"): aranan sözcük
 * görünenin parçasıysa kayıttaki de aranır. İki harflik parça karşılık getirmez. dil-sabit: sütunlardaki değerler
 */
const KAYITTAKI_SOZ = [["assistant", "asistan"], ["system", "sistem"]] as const;
export const kayittakiSozler = (sozcuk: string): string[] =>
  sozcuk.length < 3 ? [] : KAYITTAKI_SOZ.filter(([gorunen]) => gorunen.includes(sozcuk)).map(([, kayitta]) => kayitta);

/** LIKE deseni: metin içinde geçer; % _ ve \ kaçırılır (sorgu `escape '\'` ile) */
export function likeDeseni(s: string): string {
  return `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Kişi süzgeci: bir hesabın bütün kayıtları (eski adıyla yazılanlar dahil) ya da hesabı olmayan kayıtlar (sistem, eski) */
export type EskiKisi = "hesapsiz" | `hesap:${number}`;
export const HESAPSIZ_ETIKET = islemGecmisiMetin.tr.hesapsiz;

export function eskiKisiCoz(v: string | null | undefined): { hesap: number } | "hesapsiz" | null {
  if (!v) return null;
  if (v === "hesapsiz") return "hesapsiz";
  const m = /^hesap:([1-9]\d{0,9})$/.exec(v);
  return m ? { hesap: Number(m[1]) } : null;
}

/** Kişi seçicisinin seçenekleri: bütün hesaplar bugünkü adıyla (aynı ad iki hesaptaysa e-postasıyla), sonda hesapsızlar */
export function eskiKisiSecenekleri(accounts: readonly LogAccount[], dil: Dil = "tr"): { value: EskiKisi; label: string }[] {
  const out = accounts.map((a) => {
    const name = a.name.trim() || a.email;
    const twin = accounts.some((b) => b.id !== a.id && sameName(b.name, a.name));
    return { value: `hesap:${a.id}` as EskiKisi, label: twin ? `${name} (${a.email})` : name };
  });
  out.sort((x, y) => x.label.localeCompare(y.label, "tr"));
  return [...out, { value: "hesapsiz", label: islemGecmisiMetin(dil).hesapsiz }];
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
export function islemKisiSatiri(e: Pick<LogEntry, "person" | "viaAssistant" | "via">, dil: Dil = "tr"): string {
  const m = islemGecmisiMetin(dil);
  const who = e.person.label;
  if (!e.viaAssistant) return who;
  const text = e.via?.text ?? m.araci.asistan;
  if (e.via?.onBehalf) return `${m.adina.bas}${who}${m.adina.son} (${text})`;
  return `${who} (${text})${e.via?.step ? ` · ${e.via.step}` : ""}`;
}

export const ISLEM_CSV_BASLIK = islemGecmisiMetin.tr.csv.baslik;

/** Görünen listenin CSV satırları (başlıkla): yalnız o an yüklenmiş kayıtlar. Dosyanın yazısı indirenin dilinde, kayıtlar olduğu gibi */
export function islemCsvSatirlari(kayitlar: readonly EskiKayit[], dil: Dil = "tr"): string[][] {
  return [[...islemGecmisiMetin(dil).csv.baslik], ...kayitlar.map((k) => [k.at, islemKisiSatiri(k, dil), k.subeAdi, k.action, k.detail ?? ""].map(csvText))];
}

/** CSV'nin adı: "islem-gecmisi-2026-11-01-2026-11-30.csv" */
export const islemCsvAdi = (bas: string, bit: string, dil: Dil = "tr") => islemGecmisiMetin(dil).csv.ad(bas, bit);
