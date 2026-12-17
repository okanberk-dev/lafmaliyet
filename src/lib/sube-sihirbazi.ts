/**
 * Şube açma sihirbazının saf mantığı (KP-42; Yönetim konsolu › Şubeler ve kasalar › Yeni şube, /yonetim/yeni-sube;
 * bileşen src/components/sube-sihirbazi). Yedi adım: tip, ülke ve dil, kimlik, özellikler, sahiplik, kasa ve ilk
 * personel, gözden geçir. Taslak yalnız istemcide durur (sunucu taslağı yok); son adımda tek `createBranch` çağrılır.
 *
 * Kafe şubesi Türkiye'de, kendi şubemiz ve tipin varsayılan özellikleriyle açılınca sihirbazın girdisi kısa formun ("Hızlı
 * ekle") girdisiyle aynıdır: profil alanları yalnız varsayılan dışındaysa gönderilir (`subeGirdisi`; iki form da onu
 * kullanır). Kurallar sunucunun kurallarıdır (src/lib/branches.ts, src/lib/sube-tipi.ts, src/lib/branch-features.ts,
 * src/lib/asilpos/kasa-acilis.ts); sunucu aynısını yeniden denetler.
 *
 * Saf: veritabanına ve Next'e bağlı değil; `tests/sube-sihirbazi.test.ts` doğrudan çalıştırır.
 */

import { doluSatirlar, ILK_PERSONEL_ROLLERI, ilkPersonelHatasi, type IlkPersonel, type IlkPersonelRolu } from "./asilpos/kasa-acilis";
import { featureChangeError, featureListFor, isBranchFeature } from "./branch-features";
import { BRANCH_IDENTITY_MAX } from "./branch-settings/groups";
import { BRANCH_NAME_MAX, branchIdError, DEFAULT_POS_RATE, epostaGecerli, posRateError, type BranchPosSource, type BranchRow } from "./branches";
import { parseNumberTR } from "./calc/expr";
import { SILINENLERDE_CAKISMA } from "./sube-silme";
import { num } from "./format";
import {
  ozellikBilgisi,
  ozellikSecimiHatasi,
  subeAcilabilir,
  subeAcilamazMetni,
  ulkeOf,
  VARSAYILAN_DIL,
  VARSAYILAN_ULKE,
  yeniSubeOzellikleri,
  type IsTuru,
  type ParaBirimi,
  type Sahiplik,
  type Sektor,
  type SubeDili,
  type Ulke,
} from "./sube-tipi";

// ---------------------------------------------------------------- Adımlar

export const SIHIRBAZ_ADIMLARI = [
  { id: "tip", title: "Tip" },
  { id: "ulke", title: "Ülke ve dil" },
  { id: "kimlik", title: "Kimlik" },
  { id: "ozellik", title: "Özellikler" },
  { id: "sahiplik", title: "Sahiplik" },
  { id: "kasa", title: "Kasa ve personel" },
  { id: "ozet", title: "Gözden geçir" },
] as const;
export type AdimKimligi = (typeof SIHIRBAZ_ADIMLARI)[number]["id"];

/** Alanların kimlikleri (eksik alan `reveal` ile kendi adımında odaklanır) */
export const ALAN = {
  tip: "ss-tip",
  ulke: "ss-ulke",
  ad: "ss-ad",
  kimlik: "ss-kimlik",
  acilis: "ss-acilis",
  isletme: "ss-isletme",
  fisUst: "ss-fis-ust",
  adres: "ss-adres",
  ozellik: "ss-ozellik",
  sahipAdi: "ss-sahip-ad",
  sahipEposta: "ss-sahip-eposta",
  oran: "ss-oran",
  eposta: "ss-eposta",
  personel: "ss-personel",
} as const;
export type AlanAdi = keyof typeof ALAN;

// ---------------------------------------------------------------- Tip kartları

/** Tipin anahtarı: kafe ya da perakendenin sektörü (sihirbazın ilk adımı) */
export type TipSecimi = "kafe" | Sektor;

export interface TipKarti {
  id: TipSecimi;
  isTuru: IsTuru;
  sektor: Sektor | null;
  ad: string;
  /** Üst başlık (perakendenin sektörlerinde "Perakende") */
  ust?: string;
  aciklama: string;
  /** Öne çıkan özellikler (kartta) */
  oneCikanlar: readonly string[];
  /** Seçilebilir mi; değilse "Yakında" rozetiyle (src/lib/sube-tipi.ts SEKTOR_BILGISI.acik) */
  acik: boolean;
}

export const TIP_KARTLARI: readonly TipKarti[] = [
  {
    id: "kafe",
    isTuru: "kafe",
    sektor: null,
    ad: "Kafe",
    aciklama: "Masada servis, adisyon, bar ve mutfak; bugünkü şubeler gibi.",
    oneCikanlar: ["Masa ve adisyon", "Mutfak ve bar ekranı", "Yemek kartı ve platformlar", "Garson çağır"],
    acik: true,
  },
  {
    id: "ev_yasam",
    isTuru: "perakende",
    sektor: "ev_yasam",
    ust: "Perakende",
    ad: "Ev ve yaşam",
    aciklama: "Ev tekstili, mutfak ve dekorasyon ürünleri satan mağaza.",
    oneCikanlar: ["Barkodla satış", "Renk ve ebat", "Stok ve sayım", "İade"],
    acik: true,
  },
  {
    id: "market",
    isTuru: "perakende",
    sektor: "market",
    ust: "Perakende",
    ad: "Market",
    aciklama: "Gıda ve günlük ihtiyaç satan market.",
    oneCikanlar: ["Barkodla satış", "Tartılı ürün", "Son kullanma tarihi", "Stok ve sayım"],
    acik: false,
  },
  {
    id: "giyim",
    isTuru: "perakende",
    sektor: "giyim",
    ust: "Perakende",
    ad: "Giyim",
    aciklama: "Giyim ve ayakkabı satan mağaza.",
    oneCikanlar: ["Renk ve beden", "Deneme kabini", "İade ve değişim", "Stok ve sayım"],
    acik: false,
  },
];

/** Para biriminin ekrandaki adı (sihirbazın ülke adımı; salt okunur) */
export const PARA_BIRIMI_ADI: Record<ParaBirimi, string> = { TRY: "Türk lirası (TRY)", KES: "Kenya şilini (KES)" };

export function tipKarti(id: TipSecimi | null): TipKarti | null {
  return TIP_KARTLARI.find((t) => t.id === id) ?? null;
}

// ---------------------------------------------------------------- Taslak

/** İlk personelin bir satırı (rol, ad, PIN) */
export type PersonelSatiri = { rol: IlkPersonelRolu; ad: string; pin: string };
export const BOS_PERSONEL: readonly PersonelSatiri[] = ILK_PERSONEL_ROLLERI.map((r) => ({ rol: r.rol, ad: "", pin: "" }));

/** Sihirbazın taslağı (yalnız istemcide). `posRate` yüzde metni ("2", "1,5") */
export interface Taslak {
  tip: TipSecimi | null;
  ulke: Ulke;
  dil: SubeDili;
  name: string;
  id: string;
  openedOn: string;
  isletme: string;
  fisUst: string;
  adres: string;
  ozellikler: string[];
  sahiplik: Sahiplik;
  sahipAdi: string;
  sahipEposta: string;
  posRate: string;
  email: string;
  personel: PersonelSatiri[];
}

export const oranMetni = (rate: number) => num(rate * 100, 2);
/** Yüzde metninden oran ("2" → 0,02); okunamazsa NaN */
export const oranOf = (text: string) => {
  const v = parseNumberTR(text.replace(/%/g, ""));
  return v === null ? Number.NaN : Math.round(v * 100) / 10_000;
};

export const BOS_TASLAK: Taslak = {
  tip: null,
  ulke: VARSAYILAN_ULKE,
  dil: VARSAYILAN_DIL,
  name: "",
  id: "",
  openedOn: "",
  isletme: "",
  fisUst: "",
  adres: "",
  ozellikler: [],
  sahiplik: "kendi",
  sahipAdi: "",
  sahipEposta: "",
  posRate: oranMetni(DEFAULT_POS_RATE),
  email: "",
  personel: [...BOS_PERSONEL],
};

/** Taslağın şube tipi (katalog ve kurallar için) */
export function taslakTipi(t: Pick<Taslak, "tip" | "ulke">): { businessType: IsTuru; sector: Sektor | null; country: Ulke } {
  const k = tipKarti(t.tip);
  return { businessType: k?.isTuru ?? "kafe", sector: k?.sektor ?? null, country: t.ulke };
}

/**
 * Tipin varsayılan özellikleri (Türkiye'de kafede bugünkü gibi yalnız yemek kartı, yabancı kafede hiçbiri: yemek kartı
 * Türkiye'ye özel; perakendede tipin "+" sütunu, M-Pesa yalnız Kenya)
 */
export function varsayilanOzellikler(tip: TipSecimi | null, ulke: Ulke): string[] {
  const k = tipKarti(tip);
  if (!k || !k.acik) return [];
  return yeniSubeOzellikleri(k.isTuru, k.sektor, ulke);
}

/**
 * Tip seçilir: özellikler tipin varsayılanına döner (başka tipin kimliği taşınmaz). Aynı tip yeniden seçilirse taslak
 * değişmez (geri gidip yeniden dokununca seçimler kaybolmaz). "Yakında" tipler seçilmez
 */
export function tipSec(t: Taslak, tip: TipSecimi): Taslak {
  const k = tipKarti(tip);
  if (!k?.acik || t.tip === tip) return t;
  return { ...t, tip, ozellikler: varsayilanOzellikler(tip, t.ulke) };
}

/**
 * Ülke seçilir: dil ülkenin varsayılanına döner; ülkeye bağlı özellik (M-Pesa, yemek kartı) kataloğa göre eklenir ya da
 * düşer, öteki seçimler kalır. Aynı ülke yeniden seçilirse taslak değişmez. Para birimi açılabilir listede olmayan ülke
 * ("Yakında"; src/lib/sube-tipi.ts SUBE_ACILABILIR_PARA_BIRIMLERI) seçilmez
 */
export function ulkeSec(t: Taslak, ulke: Ulke): Taslak {
  if (t.ulke === ulke || !subeAcilabilir(ulke)) return t;
  const once = new Set(varsayilanOzellikler(t.tip, t.ulke));
  const sonra = varsayilanOzellikler(t.tip, ulke);
  const katalog = new Set(tipKatalogIds({ ...t, ulke }));
  // Eski ülkenin varsayılanında olup yenisinde olmayanlar düşer; yeni ülkenin varsayılanında olup eskisinde olmayanlar eklenir
  const kalan = t.ozellikler.filter((id) => katalog.has(id));
  const eklenen = sonra.filter((id) => !once.has(id) && !kalan.includes(id));
  return { ...t, ulke, dil: ulkeOf(ulke).varsayilanDil, ozellikler: sirala({ ...t, ulke }, [...kalan, ...eklenen]) };
}

/** Sihirbazda gösterilen özellikler: tipin formdan açılabilen kimlikleri (kafede bugünkü dört özellik; site yok) */
export function tipKatalogIds(t: Pick<Taslak, "tip" | "ulke">): string[] {
  if (!tipKarti(t.tip)?.acik) return [];
  return featureListFor(taslakTipi(t)).map((f) => f.id);
}

function sirala(t: Pick<Taslak, "tip" | "ulke">, secim: readonly string[]): string[] {
  const set = new Set(secim);
  return tipKatalogIds(t).filter((id) => set.has(id));
}

/** Özelliği açar ya da kapatır (kataloğun sırasıyla) */
export function ozellikDegis(t: Taslak, id: string, acik: boolean): Taslak {
  const set = new Set(t.ozellikler);
  if (acik) set.add(id);
  else set.delete(id);
  return { ...t, ozellikler: sirala(t, [...set]) };
}

/** Özelliğin bugün çalışıp çalışmadığı: `sirada` olan seçilir ve saklanır, davranışı kasaya eklenince gelir */
export function ozellikSirada(id: string): boolean {
  return ozellikBilgisi(id)?.durum === "sirada";
}

/** Kimlik (işletme adı ve fiş başlığı) zorunlu mu: ülkesi TR olmayan ya da perakende şube */
export function kimlikGerekli(t: Pick<Taslak, "tip" | "ulke">): boolean {
  const tip = taslakTipi(t);
  return tip.country !== VARSAYILAN_ULKE || tip.businessType !== "kafe";
}

/** İlk personelin ekrandaki adı: perakendede "Barista" yerine "Kasiyer" (saklanan rol aynı: kasiyer) */
export function personelEtiketi(tip: TipSecimi | null, rol: IlkPersonelRolu): string {
  const r = ILK_PERSONEL_ROLLERI.find((x) => x.rol === rol)!;
  return rol === "kasiyer" && taslakTipi({ tip, ulke: VARSAYILAN_ULKE }).businessType !== "kafe" ? "Kasiyer" : r.etiket;
}

// ---------------------------------------------------------------- Doğrulama

export type Hatalar = Partial<Record<AlanAdi, string>>;

const MAKS = { isletme: BRANCH_IDENTITY_MAX.isletme, fisUst: BRANCH_IDENTITY_MAX.fisUst, adres: BRANCH_IDENTITY_MAX.adres } as const;

/** İlk personelin dolu satırları (boş satır gönderilmez) */
export function doluPersonel(t: Pick<Taslak, "personel">): IlkPersonel[] {
  return doluSatirlar(t.personel);
}

/**
 * Bir adımın hataları (alan → metin); boş nesne: adım geçer. `rows` var olan şubeler (kimlik ve ad tekil mi, tek
 * şubelik karaoke başka şubede açık mı); sunucu aynısını yeniden denetler
 */
export function adimHatalari(adim: AdimKimligi, t: Taslak, rows: readonly BranchRow[]): Hatalar {
  const h: Hatalar = {};
  switch (adim) {
    case "tip": {
      const k = tipKarti(t.tip);
      if (!k) h.tip = "Şubenin tipini seçin";
      else if (!k.acik) h.tip = `${k.ad} henüz açılmadı`;
      break;
    }
    case "ulke":
      // Kapalı ülke seçilemez (ulkeSec); taslak başka yoldan o ülkeyle gelse de adım geçmez, sunucu da reddeder
      if (!subeAcilabilir(t.ulke)) h.ulke = subeAcilamazMetni(t.ulke);
      break;
    case "kimlik": {
      const ad = t.name.trim();
      if (!ad) h.ad = "Şube adı gerekli";
      else if (ad.length > BRANCH_NAME_MAX) h.ad = `Şube adı en çok ${BRANCH_NAME_MAX} karakter`;
      else {
        // Silinenler'deki şube de adı ve kimliği tutar (createBranch'in metniyle aynı)
        const ayniAd = rows.find((b) => b.name.localeCompare(ad, "tr", { sensitivity: "base" }) === 0);
        if (ayniAd) h.ad = ayniAd.deletedAt ? SILINENLERDE_CAKISMA("ad") : "Bu adda bir şube zaten var";
      }
      const idHata = branchIdError(t.id);
      const ayniKimlik = idHata ? undefined : rows.find((b) => b.id === t.id.trim());
      if (idHata) h.kimlik = idHata;
      else if (ayniKimlik) h.kimlik = ayniKimlik.deletedAt ? SILINENLERDE_CAKISMA("kimlik") : "Bu kimlikte bir şube zaten var";
      const gerekli = kimlikGerekli(t);
      if (gerekli && !t.isletme.trim()) h.isletme = "Bu şubede işletme adı gerekli";
      else if (t.isletme.trim().length > MAKS.isletme) h.isletme = `İşletme adı en çok ${MAKS.isletme} karakter`;
      if (gerekli && !t.fisUst.trim()) h.fisUst = "Bu şubede fiş başlığı gerekli";
      else if (t.fisUst.trim().length > MAKS.fisUst) h.fisUst = `Fiş başlığı en çok ${MAKS.fisUst} karakter`;
      if (t.adres.trim().length > MAKS.adres) h.adres = `Adres en çok ${MAKS.adres} karakter`;
      break;
    }
    case "ozellik": {
      const tip = taslakTipi(t);
      const hata = ozellikSecimiHatasi(tip, t.ozellikler);
      if (hata) {
        h.ozellik = hata;
        break;
      }
      const yeni = { id: t.id.trim() || "yeni", name: t.name.trim() || "Yeni şube", kind: "fiziksel" as const, active: true, ...tip };
      for (const f of t.ozellikler) {
        const e = isBranchFeature(f) ? featureChangeError(yeni, f, true, rows) : "Özellik tanınmadı";
        if (e) {
          h.ozellik = e;
          break;
        }
      }
      break;
    }
    case "sahiplik":
      if (t.sahiplik === "franchise") {
        if (!t.sahipAdi.trim()) h.sahipAdi = "Franchise sahibinin adını yazın";
        else if (t.sahipAdi.trim().length > 120) h.sahipAdi = "Sahibin adı en çok 120 karakter";
        if (t.sahipEposta.trim() && !epostaGecerli(t.sahipEposta)) h.sahipEposta = "E-posta adresi geçersiz";
      }
      break;
    case "kasa": {
      const oran = posRateError(oranOf(t.posRate));
      if (oran) h.oran = oran;
      if (t.email.trim() && !epostaGecerli(t.email)) h.eposta = "E-posta adresi geçersiz";
      const dolu = doluPersonel(t);
      const p = dolu.length ? ilkPersonelHatasi(dolu) : null;
      if (p) h.personel = personelHatasiMetni(t.tip, p);
      break;
    }
    case "ozet":
      break;
  }
  return h;
}

/** Perakendede ilk personel hatasındaki "Barista" adı "Kasiyer" okunur (saklanan rol aynı) */
function personelHatasiMetni(tip: TipSecimi | null, hata: string): string {
  return personelEtiketi(tip, "kasiyer") === "Barista" ? hata : hata.replace(/^Barista\b/, "Kasiyer");
}

/** Bütün adımların ilk hatası: hangi adımda, hangi alanda (bitirmede eksik alanın adımına gidilir) */
export function ilkHata(t: Taslak, rows: readonly BranchRow[]): { adim: AdimKimligi; alan: AlanAdi; metin: string } | null {
  for (const a of SIHIRBAZ_ADIMLARI) {
    const h = adimHatalari(a.id, t, rows);
    const alan = (Object.keys(h) as AlanAdi[])[0];
    if (alan) return { adim: a.id, alan, metin: h[alan]! };
  }
  return null;
}

/**
 * Sunucunun reddi hangi alanın (ülke, aynı ad, aynı kimlik, kimlik bilgisi, sahip, e-posta, özellik); bilinmiyorsa null (yalnız
 * bildirim). Sahibin e-postasının reddi ("Sahibin e-posta adresi geçersiz") sahibin e-postasına, sahibin adı ve
 * "Franchise sahibinin adını yazın" sahibin adına, şubenin e-postası (biçim, kullanılan adres) kasa adımındaki e-postaya
 */
export function sunucuHatasiAlani(error: string): AlanAdi | null {
  if (/henüz açılamıyor|henüz .+ yapılamıyor/.test(error)) return "ulke";
  if (/^Bu kimlikte|Şube kimliği/.test(error)) return "kimlik";
  if (/^Bu adda/.test(error)) return "ad";
  if (/işletme adı ve fiş başlığı/.test(error)) return "isletme";
  if (/^Sahibin e-posta/.test(error)) return "sahipEposta";
  if (/Franchise sahibinin|Sahibin|Sahip bilgisi/.test(error)) return "sahipAdi";
  if (/e-posta|adres bir hesap/i.test(error)) return "eposta";
  if (/özellik|Karaoke/i.test(error)) return "ozellik";
  return null;
}

/** Özetin sayacı: zorunlu alanlar (tip, ad, kimlik; kimlik gereken şubede işletme adı ve fiş başlığı; franchise'ta sahibin adı) */
export function zorunluSayac(t: Taslak): { dolu: number; toplam: number } {
  const liste = [
    !!tipKarti(t.tip)?.acik,
    !!t.name.trim(),
    !branchIdError(t.id),
    ...(kimlikGerekli(t) ? [!!t.isletme.trim(), !!t.fisUst.trim()] : []),
    ...(t.sahiplik === "franchise" ? [!!t.sahipAdi.trim()] : []),
  ];
  return { dolu: liste.filter(Boolean).length, toplam: liste.length };
}

// ---------------------------------------------------------------- createBranch girdisi

/** createBranch'in girdisi (src/server/actions/branches.ts createInput); iki form da bunu gönderir */
export interface SubeGirdisi {
  id: string;
  name: string;
  kind: "fiziksel" | "online";
  posSource: BranchPosSource;
  openedOn: string | null;
  posRate?: number;
  email?: string;
  personel?: IlkPersonel[];
  ulke?: Ulke;
  isTuru?: IsTuru;
  sektor?: string | null;
  dil?: SubeDili;
  ozellikler?: string[];
  sahiplik?: Sahiplik;
  sahipAdi?: string;
  sahipEposta?: string;
  kimlik?: { isletme?: string | null; fisUst?: string | null; adres?: string | null };
}

/** Şubenin temel alanları (kısa form ve sihirbaz ortak) */
export interface TemelAlanlar {
  id: string;
  name: string;
  kind: "fiziksel" | "online";
  posSource: BranchPosSource;
  openedOn: string;
  posRate: string;
  email: string;
  personel: readonly PersonelSatiri[];
}

/**
 * Kısa formun ("Hızlı ekle") girdisi: bugünkü alanlar, boşlar gönderilmez. Sihirbazın girdisi bunun üstüne yalnız
 * varsayılan dışı profil alanlarını ekler
 */
export function subeGirdisi(a: TemelAlanlar): SubeGirdisi {
  const fiziksel = a.kind === "fiziksel";
  const email = fiziksel ? a.email.trim() : "";
  const personel = fiziksel ? doluSatirlar(a.personel) : [];
  return {
    id: a.id.trim(),
    name: a.name.trim(),
    kind: a.kind,
    posSource: a.posSource,
    openedOn: a.openedOn || null,
    ...(fiziksel ? { posRate: oranOf(a.posRate) } : {}),
    ...(email ? { email } : {}),
    ...(personel.length ? { personel } : {}),
  };
}

/**
 * Sihirbazın createBranch girdisi: fiziksel şube, kasa programı AsilPOS (bugünkü formun tek seçeneği). Ülke, iş türü,
 * sektör, dil, özellikler ve sahiplik yalnız varsayılandan farklıysa; kimlik yalnız bir alanı doluysa gider. Türkiye'de,
 * kendi şubemiz olan, varsayılan özellikli ve kimliksiz kafe şubesinde girdi kısa formunkiyle aynıdır
 */
export function sihirbazGirdisi(t: Taslak): SubeGirdisi {
  const temel = subeGirdisi({ ...t, kind: "fiziksel", posSource: "asilpos" });
  const tip = taslakTipi(t);
  const varsayilanOz = varsayilanOzellikler(t.tip, t.ulke);
  const ozellikler = sirala(t, t.ozellikler);
  const ayniOz = ozellikler.length === varsayilanOz.length && ozellikler.every((id, i) => id === varsayilanOz[i]);
  const kimlik = { isletme: t.isletme.trim(), fisUst: t.fisUst.trim(), adres: t.adres.trim() };
  const franchise = t.sahiplik === "franchise";
  return {
    ...temel,
    ...(tip.country !== VARSAYILAN_ULKE ? { ulke: tip.country } : {}),
    ...(tip.businessType !== "kafe" ? { isTuru: tip.businessType, sektor: tip.sector } : {}),
    ...(t.dil !== ulkeOf(tip.country).varsayilanDil ? { dil: t.dil } : {}),
    ...(ayniOz ? {} : { ozellikler }),
    ...(franchise ? { sahiplik: "franchise" as const, sahipAdi: t.sahipAdi.trim(), ...(t.sahipEposta.trim() ? { sahipEposta: t.sahipEposta.trim() } : {}) } : {}),
    ...(kimlik.isletme || kimlik.fisUst || kimlik.adres
      ? { kimlik: { isletme: kimlik.isletme || null, fisUst: kimlik.fisUst || null, adres: kimlik.adres || null } }
      : {}),
  };
}
