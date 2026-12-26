/**
 * Azalan ürün haberi (docs/MAGAZA-STOK.md › Az kalan haberi, docs/STOK-DEFTERI.md › Zil ve sabah e-postası): şube başına tek
 * satır; zilde, sabah e-postasında aynı sözlerle. Neyin az kaldığına burada karar VERİLMEZ: mağazada tek kural
 * src/lib/perakende/az-kalan.ts, kafede defterin kendi uyarısı (src/lib/stok-defteri/uyari.ts); buraya kimlikleri gelir.
 *
 * Aynı haber yinelenmez: az kalanlara katılan ürün bir haber numarası alır (birlikte katılanlar aynı numarayı) ve az kaldığı
 * sürece onu taşır; düzelince numarası düşer, yeniden azalınca yenisini alır, düşen numara bir daha verilmez. Şubenin haberi
 * şimdi az kalanların numaralarıdır: zil satırının kimliği en yenisi (okununca ötekiler de okunmuş sayılır), e-posta yalnız
 * gitmemiş numara varsa gider. Araya giren ürün gelip gidince değişmeyen ürün yeniden haber olmaz.
 *
 * Numaralar şube başına integration_state'te durur (`azKalanKey`). Haberi söyleyen (zil, giden e-posta) kaydı da ilerletir
 * (src/server/az-kalan-durumu.ts); mağazada kasanın her gerçek özeti de. Kayıt ilerlemeden okununca da numara aynıdır.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Haberde miktar, eşik ve para taşınmaz (miktarı yalnız asistanın listesi söyler).
 */

import { azKalanHaberMetin } from "./az-kalan-haberi-metin";
import { BRANCH_PARAM } from "./branches";
import type { Dil } from "./dil";
import { ortakBicim } from "./dil/ortak-bicim";
import { MAGAZA_AZ_KALAN_YOLU } from "./perakende/magaza-ekranlari";
import { anMetni, saatDilimiOf } from "./perakende/urun-ekrani";
import { dayMonthTR } from "./reminders";
import { STOCK_LEDGER_PATH } from "./stok-defteri/turler";
import type { AzalmaIzi } from "./stok-defteri/uyari";

// ---------------------------------------------------------------- Söylenmiş haber

/** Şubenin söylenmiş az kalanları: integration_state › `az_kalan:<şube>` */
export const azKalanKey = (branchId: string) => `az_kalan:${branchId}`;

/** Şimdi az kalan bir ürün; kafede defterdeki iziyle */
export interface AzUrun {
  id: number;
  iz?: AzalmaIzi;
}

/** Bilinen az kalan: haber numarası ve (kafede) görüldüğü andaki izi: son hareketin günü ve o güne kadarki bütün girişler */
export interface BilinenAz {
  id: number;
  no: number;
  son?: string;
  giren?: string;
}

export interface AzHaberDurumu {
  /** Verilmiş en büyük haber numarası (yalnız artar) */
  sira: number;
  azlar: BilinenAz[];
  /** Kafede bu listeyle söylenen haber: defter her zil yüklemesinde baştan yürümesin (`haberTaze`) */
  haber?: SaklananHaber;
}

export interface SaklananHaber {
  /** Defterin okunduğu an (ISO) */
  an: string;
  adlar: string[];
  yas: string | null;
}

const tamSayi = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x);
const metin = (x: unknown): x is string => typeof x === "string";

/** Saklanan kayıt; bozuk ya da yoksa boş */
export function haberDurumuOku(raw: unknown): AzHaberDurumu {
  const { sira, azlar, haber } = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!tamSayi(sira) || sira < 0 || !Array.isArray(azlar)) return { sira: 0, azlar: [] };
  const h = haber as SaklananHaber | undefined;
  return {
    sira,
    azlar: (azlar as (BilinenAz | null)[]).flatMap((x) => (tamSayi(x?.id) && tamSayi(x.no) ? [{ id: x.id, no: x.no, ...(metin(x.son) ? { son: x.son } : {}), ...(metin(x.giren) ? { giren: x.giren } : {}) }] : [])),
    ...(h && metin(h.an) && Array.isArray(h.adlar) ? { haber: { an: h.an, adlar: h.adlar.filter(metin), yas: metin(h.yas) ? h.yas : null } } : {}),
  };
}

/**
 * Bilinen malzeme son görüldüğünden beri dolup yeniden azaldı mı. Kafenin defteri geçmişi taşır: iki söyleyiş arasında (aynı
 * gün içinde de) olan buradan okunur. Süren azalma son görülenden sonra başlamış VE başladığı güne kadar bilinmeyen bir giriş
 * olmuş olmalı: azaldıktan sonraki günün girişi düzelme değildir, online satış ayın günlerine her gün yeniden bölündüğü için
 * azalmanın başı da tek başına oynayabilir. Aynı günün hareketleri saatsizdir (giriş önce yürür): zayiyle azalıp görülen
 * malzemeye aynı gün gelen yetmeyen giriş o gün bir kez daha haber olabilir
 */
const yenidenAzaldi = (b: BilinenAz, iz: AzalmaIzi | undefined) => iz !== undefined && iz.bas !== null && iz.basaDek !== b.giren && iz.bas >= (b.son ?? "");

/** Şimdiki az kalanlarla kaydın sonraki hâli: katılan ve yeniden azalan yeni numarayı alır, çıkan düşer */
export function haberIlerlet(d: AzHaberDurumu, simdi: readonly AzUrun[]): AzHaberDurumu {
  const bilinen = new Map(d.azlar.map((x) => [x.id, x]));
  const no = d.sira + 1;
  const azlar = [...new Map(simdi.map((x) => [x.id, x])).values()].map(({ id, iz }): BilinenAz => {
    const b = bilinen.get(id);
    return { id, no: b && !yenidenAzaldi(b, iz) ? b.no : no, ...(iz ? { son: iz.son, giren: iz.giren } : {}) };
  });
  return { sira: azlar.some((x) => x.no === no) ? no : d.sira, azlar };
}

/** Haberin numaraları, en yenisi önce; az kalan yoksa boş */
export const haberNumaralari = (d: Pick<AzHaberDurumu, "azlar">): number[] => [...new Set(d.azlar.map((x) => x.no))].sort((a, b) => b - a);

/** Kafenin saklanan haberi en çok bu kadar kullanılır; stoğu yazan eylemler hemen düşürür (`azHaberiEskit`) */
export const HABER_TAZE_MS = 10 * 60_000;

/** `now`dan az sonra yazılmış haber de tazedir: defteri aynı anda okumaya başlayanlardan biri önce yazmıştır */
export function haberTaze(d: AzHaberDurumu, now: Date): boolean {
  return d.haber !== undefined && Math.abs(now.getTime() - Date.parse(d.haber.an)) < HABER_TAZE_MS;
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
  /** Şimdi az kalanların haber numaraları, en yenisi önce */
  nolar: number[];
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

/** Rakamın yaşının kısası, zil satırının köşesinde: özetin anı ("14 Ara 21:05"), kafede son gün sonunun günü ("14 Aralık") */
function haberYasiKisa(h: Pick<AzKalanHaberi, "tur" | "yas" | "ulke">, dil: Dil): string {
  if (h.tur === "magaza") return h.yas ? anMetni(h.yas, dil === "en" ? "en-GB" : "tr-TR", saatDilimiOf(h.ulke)) : "";
  return h.yas ? dayMonthTR(h.yas, dil) : azKalanHaberMetin(dil).gunSonuYok;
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

/** Satırla birlikte okunmuş sayılan eski numara sayısı (okunanlar tarayıcıda durur, listesi sınırlı) */
const EN_COK_ESKI = 30;

/** Zilin satırı: Uyarılar başlığında, şube başına bir tane; kimliği haberin en yeni numarası, eski numaralar onunla okunur */
export function haberZilSatiri(h: AzKalanHaberi, dil: Dil) {
  const [id, ...eski] = h.nolar.slice(0, EN_COK_ESKI + 1).map((no) => `az-kalan-${h.subeId}-${no}`);
  return {
    id,
    kind: "warning" as const,
    title: `${haberBasligi(h, dil)} · ${h.subeAdi}`,
    body: haberGovdesi(h, dil),
    // Gövde zilde iki satırda kesilir: uzun üç adda yaş yalnız burada okunur
    timeLabel: haberYasiKisa(h, dil),
    unread: true,
    href: haberAdresi(h),
    group: "uyari" as const,
    ...(eski.length ? { covers: eski } : {}),
  };
}

/** Şubenin e-posta günlüğündeki anahtarlarının öneki; sondaki ":" kimliği aynı başlayan şubeyi ayırır */
export const haberGunlukOneki = (h: Pick<AzKalanHaberi, "subeId">) => `azkalan:${h.subeId}:`;

/** Sabah e-postasının günlük anahtarları (notification_log), numara başına bir: her numara şubesi için bir kez gider */
export const haberGunlukAnahtarlari = (h: Pick<AzKalanHaberi, "subeId" | "nolar">) => h.nolar.map((no) => `${haberGunlukOneki(h)}${no}`);

/**
 * Sabah e-postasının kutusu, şube başına bir satır; haber yoksa null (src/server/notify/digest-template.ts DigestBox). Bağlantı
 * hep bir şubenin kendi ekranınadır: iki ekran da tek şubeyle açılır, "Tümü"de liste yok. Birden çok şubede her satırın kendi
 * bağlantısı var; kutunun bağlantısı ve e-postanın düğmesi ilk şubenin, adıyla
 */
export function haberKutusu(haberler: readonly AzKalanHaberi[], dil: Dil) {
  if (!haberler.length) return null;
  const m = azKalanHaberMetin(dil);
  const [ilk] = haberler;
  const tek = haberler.length === 1;
  const ac = (h: AzKalanHaberi) => (h.tur === "magaza" ? m.stokOzetiAc : m.eldekiAc);
  const konu = tek ? `${ilk.subeAdi}: ${haberBasligi(ilk, dil)}` : m.subelerde(ortakBicim(dil).num(haberler.length));
  return {
    title: m.kutu,
    lines: haberler.map((h) => ({ strong: `${h.subeAdi} · ${haberBasligi(h, dil)}`, text: haberGovdesi(h, dil), ...(tek ? {} : { href: haberAdresi(h), link: ac(h) }) })),
    href: haberAdresi(ilk),
    link: tek ? ac(ilk) : `${ilk.subeAdi}: ${ac(ilk)}`,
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
