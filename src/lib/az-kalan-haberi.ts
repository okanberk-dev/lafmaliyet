/**
 * Azalan ürün haberi (docs/MAGAZA-STOK.md › Az kalan haberi, docs/STOK-DEFTERI.md › Zil ve sabah e-postası): şube başına tek
 * satır; zilde, sabah e-postasında aynı sözlerle. Neyin az kaldığına burada karar VERİLMEZ: mağazada tek kural
 * src/lib/perakende/az-kalan.ts, kafede defterin kendi uyarısı (src/lib/stok-defteri/uyari.ts); buraya kimlikleri gelir.
 *
 * Aynı haber yinelenmez: haberin anahtarı yalnız az kalanlara YENİ bir ürün katılınca değişir. Zil satırının kimliği ve
 * e-postanın günlük anahtarı odur: ürünlerden biri düzelince ya da hiçbir şey değişmeyince aynı kalır (okunan satır okunmuş,
 * gönderilen e-posta gönderilmiş sayılır); düzelen ürün yeniden azalınca değişir. Bilinen az kalanlar şube başına
 * integration_state'te durur (`azKalanKey`): mağazada kasanın her gerçek özetinde, kafede günde bir (sabah işi) ilerler.
 * Kayıt ilerlemeden okununca da anahtar aynıdır: okuma (`haberAnahtari`) ile ilerletme (`haberIlerlet`) aynı sonucu verir.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Haberde miktar, eşik ve para taşınmaz (miktarı yalnız asistanın listesi söyler).
 */

import { azKalanHaberMetin } from "./az-kalan-haberi-metin";
import { BRANCH_PARAM } from "./branches";
import type { Dil } from "./dil";
import { ortakBicim } from "./dil/ortak-bicim";
import { MAGAZA_AZ_KALAN_YOLU, MAGAZA_STOK_YOLU } from "./perakende/magaza-ekranlari";
import { anMetni, saatDilimiOf } from "./perakende/urun-ekrani";
import { STOCK_LEDGER_PATH } from "./stok-defteri/turler";

// ---------------------------------------------------------------- Söylenmiş haber

/** Şubenin söylenmiş az kalanları: integration_state › `az_kalan:<şube>` */
export const azKalanKey = (branchId: string) => `az_kalan:${branchId}`;

export interface AzHaberDurumu {
  /** Bugüne kadar az kalanlara katılan ürün sayısı (yalnız artar) */
  sira: number;
  /** Son katılanların izi */
  iz: string;
  /** Son bilinen az kalanların kimlikleri (küçükten büyüğe) */
  azlar: number[];
}

const BOS: AzHaberDurumu = { sira: 0, iz: "", azlar: [] };

const sirali = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);

/** Kimlik listesinin kısa izi (FNV-1a; güvenlik için değil, aynı sayıda ama başka ürünü ayırt etmek için) */
function izOf(ids: readonly number[]): string {
  let h = 0x811c9dc5;
  for (const c of ids.join(",")) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36);
}

/** Saklanan kayıt; bozuk ya da yoksa boş */
export function haberDurumuOku(raw: unknown): AzHaberDurumu {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return BOS;
  const { sira, iz, azlar } = raw as Record<string, unknown>;
  if (typeof sira !== "number" || !Number.isInteger(sira) || sira < 0 || typeof iz !== "string" || !Array.isArray(azlar)) return BOS;
  return { sira, iz, azlar: sirali(azlar.filter((x): x is number => typeof x === "number" && Number.isInteger(x))) };
}

/** Şimdiki az kalanlarla kaydın sonraki hâli: katılan varsa sıra ve iz değişir, çıkan yalnız listeden düşer */
export function haberIlerlet(d: AzHaberDurumu, simdi: readonly number[]): AzHaberDurumu {
  const azlar = sirali(simdi);
  const bilinen = new Set(d.azlar);
  const yeni = azlar.filter((id) => !bilinen.has(id));
  return yeni.length ? { sira: d.sira + yeni.length, iz: izOf(yeni), azlar } : { ...d, azlar };
}

/** Haberin anahtarı; kayıt ilerletilmeden önce ve sonra aynıdır */
export function haberAnahtari(d: AzHaberDurumu, simdi: readonly number[]): string {
  const s = haberIlerlet(d, simdi);
  return `${s.sira}-${s.iz}`;
}

// ---------------------------------------------------------------- Haber

/** Bir şubenin haberi; az kalanı olmayan şubenin haberi yoktur */
export interface AzKalanHaberi {
  /** Mağazanın özeti mi, kafenin defteri mi */
  tur: "magaza" | "defter";
  subeId: string;
  subeAdi: string;
  /** Şubenin ülkesi (özetin anı şubenin saatiyle yazılır) */
  ulke: string | null;
  /** Az kalan ürün sayısı: satırın götürdüğü listedekiyle aynı */
  sayi: number;
  /** En çok üç ürünün adı */
  adlar: string[];
  /** Rakamın yaşı: mağazada kasanın özetinin anı (ISO), kafede deftere giren son gün sonu (YYYY-MM-DD); yoksa null */
  yas: string | null;
  anahtar: string;
}

/** Haberde adı yazılan ürün sayısı */
export const HABER_ADI = 3;

const kisa = (ad: string) => (ad.length > 40 ? `${ad.slice(0, 39).trimEnd()}…` : ad);

/** "3 ürün az kaldı" */
export function haberBasligi(h: Pick<AzKalanHaberi, "tur" | "sayi">, dil: Dil): string {
  return azKalanHaberMetin(dil)[h.tur](ortakBicim(dil).num(h.sayi));
}

/** "Kasanın 24 Ara 21:10 özetine göre" */
export function haberYasi(h: Pick<AzKalanHaberi, "tur" | "yas" | "ulke">, dil: Dil): string {
  const m = azKalanHaberMetin(dil);
  if (h.tur === "magaza") return m.magazaYasi(h.yas ? anMetni(h.yas, dil === "en" ? "en-GB" : "tr-TR", saatDilimiOf(h.ulke)) : "–");
  return h.yas ? m.defterYasi(ortakBicim(dil).tarih(h.yas)) : m.defterYasiYok;
}

/** Adlar ve rakamın yaşı: "Örnek havlu, Örnek perde ve 2 ürün daha. Kasanın … özetine göre." */
export function haberGovdesi(h: AzKalanHaberi, dil: Dil): string {
  const m = azKalanHaberMetin(dil);
  const adlar = h.adlar.slice(0, HABER_ADI).map(kisa).join(", ");
  const kalan = h.sayi - Math.min(h.adlar.length, HABER_ADI);
  const liste = kalan > 0 && adlar ? m[h.tur === "magaza" ? "magazaDaha" : "defterDaha"](adlar, ortakBicim(dil).num(kalan)) : adlar;
  return `${liste ? `${liste}. ` : ""}${haberYasi(h, dil)}.`;
}

/** Haberin ekranı, şubesi seçili: mağazada Stok özeti'nin az kalan süzgeci, kafede Eldeki stok */
export function haberAdresi(h: Pick<AzKalanHaberi, "tur" | "subeId">): string {
  const sube = `${BRANCH_PARAM}=${encodeURIComponent(h.subeId)}`;
  return h.tur === "magaza" ? `${MAGAZA_AZ_KALAN_YOLU}&${sube}` : `${STOCK_LEDGER_PATH}?${sube}`;
}

/** Zilin satırı: Uyarılar başlığında, şube başına bir tane; kimliği haberin anahtarından */
export function haberZilSatiri(h: AzKalanHaberi, dil: Dil) {
  return {
    id: `az-kalan-${h.subeId}-${h.anahtar}`,
    kind: "warning" as const,
    title: `${haberBasligi(h, dil)} · ${h.subeAdi}`,
    body: haberGovdesi(h, dil),
    timeLabel: "",
    unread: true,
    href: haberAdresi(h),
    group: "uyari" as const,
  };
}

/** Sabah e-postasının günlük anahtarı (notification_log): bu haber bu şube için bir kez gider */
export const haberGunlukAnahtari = (h: Pick<AzKalanHaberi, "subeId" | "anahtar">) => `azkalan:${h.subeId}:${h.anahtar}`;

/** Sabah e-postasının kutusu, şube başına bir satır; haber yoksa null (src/server/notify/digest-template.ts DigestBox) */
export function haberKutusu(haberler: readonly AzKalanHaberi[], dil: Dil) {
  if (!haberler.length) return null;
  const m = azKalanHaberMetin(dil);
  const [ilk] = haberler;
  const tek = haberler.length === 1;
  const ayniTur = haberler.every((h) => h.tur === ilk.tur);
  const konu = tek ? `${ilk.subeAdi}: ${haberBasligi(ilk, dil)}` : m.subelerde(ortakBicim(dil).num(haberler.length));
  return {
    title: m.kutu,
    lines: haberler.map((h) => ({ strong: `${h.subeAdi} · ${haberBasligi(h, dil)}`, text: haberGovdesi(h, dil) })),
    href: tek ? haberAdresi(ilk) : !ayniTur ? "/panel/bugun" : ilk.tur === "magaza" ? MAGAZA_STOK_YOLU : STOCK_LEDGER_PATH,
    link: !ayniTur ? m.bugunAc : ilk.tur === "magaza" ? m.stokOzetiAc : m.eldekiAc,
    subjectPart: konu,
    headline: konu,
  };
}

// ---------------------------------------------------------------- Asistanın listesi

/** Asistanın stok yanıtı: kasanın son gerçek özetinde az kalan ürünler, en azdan çoğa; özet yoksa `an` null */
export interface MagazaAzListesi {
  an: string | null;
  urunler: { ad: string; kalan: number; esik: number }[];
}
