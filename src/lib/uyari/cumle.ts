/**
 * Uyarının cümlesi (docs/UYARILAR.md): sınıflandırılan hatadan iki dilde metin. Kod metnin sonunda ayraç içindedir
 * ("… (P-900, kayıt 483920)"); eylemin sonucunu bildirime yazan ekranlar değişmeden kodu gösterir, bildirimin yanındaki
 * bileşen (src/components/ui/uyari-eslikcisi.tsx) kodu buradan okuyup Kopyala'yı ekler.
 *
 * "Kaydedilmedi" yalnız hiçbir şeyin yazılmadığı kesinse yazılır; öteki her durumda "yapılmış olabilir". Tersi olursa kişi
 * yapılmış kaydı ikinci kez girer.
 */

import { kitMetin } from "@/components/ui/kit-metin";

import type { Role } from "../constants";
import type { Dil } from "../dil";
import { hataKalibiKaydet } from "../dil/hata";
import type { KapaliSinifi } from "../veritabani-kapali";
import type { EkranHatasi, SunucuHatasi, TarayiciHatasi } from "./siniflandir";
import { uyariKoduMu, uyariMetin, type UyariKodu } from "./uyari-metin";

/** Cümlenin sonuna kod ve (varsa) kayıt numarası */
export const kodlu = (cumle: string, kod: UyariKodu, kayit: string | null, dil: Dil): string => `${cumle} (${kod}${kayit ? `, ${uyariMetin(dil).kopya.kayit(kayit)}` : ""})`;

/** Hata ekranının kod satırı: "Kod P-900 · kayıt 2801426190" */
export const kodSatiri = (kod: UyariKodu, kayit: string | null, dil: Dil): string => {
  const m = uyariMetin(dil).kopya;
  return m.kodSatiri(kayit ? `${kod} · ${m.kayit(kayit)}` : kod);
};

const SONDAKI_KOD = /^([\s\S]*\S) \((P-\d{3})(?:, (?:kayıt|record) (\d{1,12}))?\)$/;

function ayir(metin: unknown): { govde: string; kod: UyariKodu; kayit: string | null } | null {
  const m = typeof metin === "string" ? SONDAKI_KOD.exec(metin) : null;
  return m && uyariKoduMu(m[2]) ? { govde: m[1], kod: m[2], kayit: m[3] ?? null } : null;
}

/** Metnin sonundaki kod ve kayıt numarası; kodsuz metinde null */
export function uyariOku(metin: unknown): { kod: UyariKodu; kayit: string | null } | null {
  const a = ayir(metin);
  return a && { kod: a.kod, kayit: a.kayit };
}

/** Kod ayracı olmadan cümle (aynı uyarının iki olayını eşlemek için); kodsuz metin olduğu gibi */
export const kodsuzCumle = (metin: string): string => ayir(metin)?.govde ?? metin;

/** İki dilde, hiçbir şeyin yapılmadığını söyleyen ve yalnız okuyan işin cümleleri */
let kesinler: Set<string> | null = null;
function kesinGovdeler(): Set<string> {
  return (kesinler ??= new Set(
    [uyariMetin.tr.cumle, uyariMetin.en.cumle].flatMap((m) => [
      ...[m.kapaliKesin, m.kapaliOku, m.oku].flatMap((x) => Object.values(x)),
      ...[m.tasiniyor, m.ayniKayit, m.kullaniliyor, m.secilenSilinmis, m.cakisti],
      ...[m.kayit, m.gonder].flatMap((x) => [x["P-201"], x["P-204"]]),
    ]),
  ));
}

/**
 * Kodlu cümle hiçbir şeyin yapılmadığını mı söylüyor (ya da iş yalnız okumak, dosya indirmek miydi)? Tanınmayan her cümlede
 * hayır: sonucu belirsiz sayılan uyarı kendiliğinden kapanmaz (uyari-eslikcisi.tsx), yoksa kişi yapılmış kaydı yeniden girer
 */
export function sonucuKesin(metin: string): boolean {
  const a = ayir(metin);
  return a !== null && (a.kod === "P-401" || kesinGovdeler().has(a.govde));
}

/**
 * Aynı kaydın art arda denemeleri: sonucu belirsiz kalan ("yapılmış olabilir") uyarıyı sonraki denemenin kesin "Kaydedilmedi"si
 * değiştirmez. Hiç gitmeyen deneme ilk isteğin sonucunu belirlemez; değişseydi kişi yapılmış kaydı ikinci kez girerdi. Tersi
 * olmaz: kesin uyarı sonraki belirsiz sonucun yerine geçmez. Kodsuz ret (sunucunun "Sayım zaten bitmiş"i) kaydın bugünkü
 * durumudur, yazılır. Bildirimlerde kuralı uyari-eslikcisi.tsx aynı kimlikli kartlara uygular; hatasını kendi satırında
 * gösteren ekran durumunu bu üç işlevle yazar: `setHata(yeniDeneme)`, `setHata(denemeHatasi(h))`, `setHata(denemeOldu())`.
 */
type HataSatiri = string | { readonly kod?: string; readonly metin?: string; /** Satır birkaç işe ortaksa hangisinin */ readonly is?: string };
const satirMetni = (s: HataSatiri) => (typeof s === "string" ? s : s.metin);
const satirIsi = (s: HataSatiri) => (typeof s === "string" ? undefined : s.is);
const belirsizSatir = (s: HataSatiri): boolean => {
  const metin = satirMetni(s);
  return uyariOku(metin) !== null && !sonucuKesin(metin!);
};

/** Deneme başlıyor: sonucu belirsiz satır yerinde durur, öteki silinir */
export const yeniDeneme = <T extends HataSatiri>(onceki: T | null): T | null => (onceki !== null && belirsizSatir(onceki) ? onceki : null);
/** Deneme düştü: aynı işin belirsiz satırı kesin sonuca karşı durur. `kesin`: kodu olmayan cümleyi ekran istek göndermeden yazdı */
export const denemeHatasi =
  <T extends HataSatiri>(yeni: T, kesin = sonucuKesin(satirMetni(yeni) ?? "")) =>
  <O extends HataSatiri>(onceki: O | null): O | T =>
    kesin && onceki !== null && satirIsi(onceki) === satirIsi(yeni) && belirsizSatir(onceki) ? onceki : yeni;
/** Deneme oldu: işin kendi satırı kalkar, başka işin belirsiz satırı durur */
export const denemeOldu =
  (is?: string) =>
  <T extends HataSatiri>(onceki: T | null): T | null =>
    onceki !== null && satirIsi(onceki) === is ? null : yeniDeneme(onceki);

// ---------------------------------------------------------------- Eylem (src/server/actions/util.ts › attempt)

/** Kayıt numarası yazılan kodlar hata kaydına girenlerdir; kapalı ya da taşınan veritabanında ve kısıt redlerinde yazılmaz */
const NUMARASIZ: ReadonlySet<UyariKodu> = new Set(["P-112", "P-301", "P-302", "P-303"]);
export const kaydaGirer = (h: Pick<SunucuHatasi, "kod" | "kapali">): boolean => !h.kapali && !NUMARASIZ.has(h.kod);

/** `yazildi`: eylem düşmeden önce başka bir şey yazmıştı (src/server/db/yazim-izi.ts) */
export function islemCumlesi(h: SunucuHatasi & { kayit: string | null; yazildi: boolean }, dil: Dil): string {
  return kodlu(islemGovdesi(h, dil), h.kod, kaydaGirer(h) ? h.kayit : null, dil);
}

function islemGovdesi(h: SunucuHatasi & { yazildi: boolean }, dil: Dil): string {
  const m = uyariMetin(dil).cumle;
  const kesin = h.kesinYazilmadi && !h.yazildi;
  if (h.kapali) return kesin && h.kapali in m.kapaliKesin ? m.kapaliKesin[h.kapali as keyof typeof m.kapaliKesin] : m.kapaliBelki[h.kapali];
  switch (h.kod) {
    case "P-109":
      return m.yerYok;
    case "P-110":
      return m.uzunSurdu;
    case "P-111":
      return m.eskiVeritabani;
    case "P-112":
      return h.yazildi ? m.tasiniyorBelki : m.tasiniyor;
    case "P-301":
      return kesin ? m.ayniKayit : m.ayniKayitBelki;
    case "P-302":
      return kesin ? m.kullaniliyor : m.kullaniliyorBelki;
    case "P-303":
      return kesin ? m.secilenSilinmis : m.secilenSilinmisBelki;
    case "P-304":
      return kesin ? m.cakisti : m.cakistiBelki;
    default:
      return m.taninmayan;
  }
}

// ---------------------------------------------------------------- Yanıt yerine hata atan istek (tarayıcı)

/** İşin türü: kaydeden, gönderen (e-posta, bildirim), yalnız okuyan ya da kayıt olmayan (yenile, giriş) */
export type IstekTuru = "kayit" | "gonder" | "oku";

export function istekCumlesi(h: TarayiciHatasi, tur: IstekTuru, dil: Dil): string {
  return kodlu(istekGovdesi(h, tur, dil), h.kod, h.kapali ? null : h.kayit, dil);
}

function istekGovdesi(h: TarayiciHatasi, tur: IstekTuru, dil: Dil): string {
  const m = uyariMetin(dil).cumle;
  if (h.kapali) return { kayit: m.kapaliBelki, gonder: m.kapaliGonder, oku: m.kapaliOku }[tur][h.kapali];
  if (h.kod === "P-112") return m.tasiniyor;
  const metinler: Partial<Record<UyariKodu, string>> = m[tur];
  return metinler[h.kod] ?? (tur === "kayit" ? m.taninmayan : m[tur]["P-900"]);
}

// ---------------------------------------------------------------- Hata ekranı ve indirilen dosyalar

/** Hata ekranının başlığı ve metni. Tanınmayan hatanın son cümlesi role göredir: yönetici geliştiriciye gönderir, ötekiler (rol bilinmiyorsa da) yöneticisine gösterir */
export function ekranMetni(h: EkranHatasi, dil: Dil, rol: Role | null = null): { baslik: string; metin: string } {
  const { kapali, baslik, metin, yineOlursa } = kitMetin(dil).hata;
  const m = uyariMetin(dil).ekran;
  if (h.kapali) return { baslik: kapali.baslik, metin: `${kapali.neden[h.kapali]} ${kapali.veri}` };
  if (h.kod === "P-112") return { baslik, metin: `${uyariMetin(dil).cumle.tasiniyor}.` };
  if (h.kod === "P-204") return h.kesin ? m.eskiSekme : m.eskiOlabilir;
  if (h.kod === "P-201") return m.internetYok;
  if (h.kod === "P-202") return m.yanitYok;
  if (h.kod === "P-203") return m.sureDoldu;
  return { baslik, metin: `${metin} ${rol === "admin" ? yineOlursa.yonetici : yineOlursa.kisi}` };
}

export type DosyaTuru = "disa" | "rapor" | "paket" | "aylik";
type DosyaNedeni = KapaliSinifi | "yer" | "sure" | "surum" | "taninmayan";
const DOSYA_NEDENI: Partial<Record<UyariKodu, DosyaNedeni>> = { "P-109": "yer", "P-110": "sure", "P-111": "surum" };

/** İndirme ucunun 500 yanıtı (src/server/errors/dosya.ts): dosyanın adı, nedeni, kayıt numarası */
export function dosyaCumlesi(tur: DosyaTuru, h: Pick<SunucuHatasi, "kod" | "kapali">, kayit: string, dil: Dil): string {
  const m = uyariMetin(dil).dosya;
  return kodlu(m.cumle(m.ad[tur], m.neden[h.kapali ?? DOSYA_NEDENI[h.kod] ?? "taninmayan"]), "P-401", kayit, dil);
}

// ---------------------------------------------------------------- Dilden dile

/** Kodlu cümlelerin gövdeleri iki dilde: cümle bir dilde gelir, ekranın dilinde gösterilir (src/lib/dil/hata.ts) */
let govdeler: { en: Map<string, string>; tr: Map<string, string> } | null = null;
function govdeSozlugu() {
  if (govdeler) return govdeler;
  const g = { en: new Map<string, string>(), tr: new Map<string, string>() };
  const gez = (tr: object, en: object) => {
    for (const [a, v] of Object.entries(tr)) {
      const e = (en as Record<string, unknown>)[a];
      if (typeof v === "string" && typeof e === "string") {
        g.en.set(v, e);
        g.tr.set(e, v);
      } else if (v && e && typeof v === "object") gez(v, e as object);
    }
  };
  gez(uyariMetin.tr.cumle, uyariMetin.en.cumle);
  return (govdeler = g);
}

/** Kodlu cümlenin öteki dildeki hâli; tanınmıyorsa null */
function cevir(metin: string, dil: Dil): string | null {
  const a = ayir(metin);
  const govde = a && govdeSozlugu()[dil].get(a.govde);
  return a && govde ? kodlu(govde, a.kod, a.kayit, dil) : null;
}

/** Kodlu cümle ekranın dilinde; zaten o dildeyse ya da tanınmıyorsa olduğu gibi */
export const uyariCevir = (metin: string, dil: Dil): string => cevir(metin, dil) ?? metin;

const ingilizceMi = (metin: string): boolean => cevir(metin, "tr") !== null;
// Tarayıcıda kurulan cümle sayfanın dilindedir: İngilizce sayfada mağaza ekranına zaten İngilizce gelir, olduğu gibi kalır
hataKalibiKaydet({ en: (metin) => cevir(metin, "en") ?? (ingilizceMi(metin) ? metin : null), ingilizceMi });
