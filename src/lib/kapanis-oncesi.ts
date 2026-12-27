/**
 * Ayarlar › Dönem kapanışı › "Ayı kapat" penceresinin ön kontrolü (docs/DONEM-KAPANISI.md § 4a): seçilen ayın açık
 * işlerinden hangileri kapanışı ilgilendirir, hangi sırayla ve hangi şubenin adıyla gösterilir; pencerenin metni ve
 * düğmesi. Saf: veritabanına ve Next'e bağlı değil; işlerin kendisi Genel bakış'ın "Bu ayın işleri" kuralından gelir
 * (src/app/panel/dashboard-tasks.tsx monthTasks; burada değişmez), okuma src/server/actions/period-precheck.ts'te.
 * Testler: tests/kapanis-oncesi.test.ts (saf), tests/kapanis-oncesi-db.test.ts (Postgres).
 */

import { ALL_BRANCHES, BRANCH_PARAM } from "./branches";
import type { Dil } from "./dil";
import { ortakBicim } from "./dil/ortak-bicim";
import { kapanisOncesiMetin } from "./kapanis-oncesi-metin";

/**
 * "Ayı kapat" penceresinin sabit açıklaması (Türkçesi; ekran okuyanın dilindekini katalogdan alır): kapanınca ne kilitlenir, kapalı aya sonradan düşen
 * kayıt ne olur, stok sayımı neden kesinleşir
 */
export const KAPANIS_ACIKLAMASI = kapanisOncesiMetin.tr.aciklama;

/**
 * Kapanışı ilgilendiren işler ve penceredeki sırası. Sayım en üstte: ay kapanınca kesinleşir ve ay yeniden açılsa da
 * geri alınmaz. Sonra ayın rakamını değiştiren kayıtlar (satış, açık gün ve ciro, faturalar, aylık harcamalar, su).
 * Ödemeler bugüne bağlıdır, ayın rakamını değiştirmez: pencereye girmez
 */
export const KAPANIS_ISLERI = ["sayim", "satis", "gun", "fatura", "harcama", "su"] as const;
export type KapanisIsi = (typeof KAPANIS_ISLERI)[number];

/**
 * İşletme geneli iş: su faturası Gelir-gider'in elle yazılan SU GİDERİ hücresidir, şubesizdir. Her şubenin görünümünde
 * aynı değerdir ve satırı yalnız "Tümü"de vardır: pencerede bir kez, "İşletme geneli" adıyla ve "Tümü" seçili bağlantıyla
 */
const ISLETME_GENELI: ReadonlySet<string> = new Set<KapanisIsi>(["su"]);
export const ISLETME_GENELI_AD = kapanisOncesiMetin.tr.isletmeGeneli;

/** Genel bakış'ın ayın işinin pencereye giren alanları (MonthTask ile aynı biçim; tip burada yeniden yazılır) */
export interface AyIsi {
  key: string;
  title: string;
  status: string;
  detail: string;
  href: string;
  action: string;
}

/** Penceredeki bir açık iş */
export interface KapanisSatiri {
  /** Şubenin kimliği; işletme geneli işte null */
  subeId: string | null;
  /** Şubenin adı ya da "İşletme geneli" */
  subeAdi: string;
  key: KapanisIsi;
  baslik: string;
  /** Genel bakış'taki tek satırlık açıklama, aynen */
  aciklama: string;
  /** İlgili ekranın adresi: ay işin adresinde, şube `?sube=` ile seçili */
  href: string;
  /** Bağlantının kısa adı ("Sayım gir", "Kontrol et") */
  eylem: string;
  /** Sorun (rakamı bozan) mu, yapılacak mı */
  sorun: boolean;
}

/**
 * Seçilen ayın hiçbir şubenin görünümüne girmeyen faturaları (şube modeli yalnız şubenin kendi faturalarını okur,
 * src/server/invoice-scope.ts): `subesiz` şubesi seçilmemiş faturalar; `kontrol` bunlardan ve (İşletme geneli kayıtlar
 * "Yalnız not" kipindeyse) işletme geneli faturalardan kontrol bekleyenler. Genel bakış'ın "Tümü"sü bunları da sayar
 */
export interface IsletmeFaturalari {
  kontrol: number;
  subesiz: number;
}

/** İşletme geneli faturaların okunamadığını söyleyen ad (`okunamayan`) */
export const ISLETME_FATURALARI_AD = kapanisOncesiMetin.tr.isletmeFaturalari;

/**
 * Şubelerin görünümüne girmeyen faturaların işi, "İşletme geneli" başlığında bir kez ve "Tümü" seçili bağlantıyla:
 * kontrol bekleyen varsa Faturalar'ın kontrol süzgecine, yoksa şubesi seçilmemişlerin süzgecine. Yoksa null
 */
export function isletmeFaturaSatiri(month: string, f: IsletmeFaturalari, dil: Dil = "tr"): KapanisSatiri | null {
  if (!f.kontrol && !f.subesiz) return null;
  const m = kapanisOncesiMetin(dil);
  const { num } = ortakBicim(dil);
  const parts = [f.kontrol ? m.kontrolBekliyor(num(f.kontrol)) : "", f.subesiz ? m.subesiz(num(f.subesiz)) : ""].filter(Boolean);
  return {
    subeId: null,
    subeAdi: m.isletmeGeneli,
    key: "fatura",
    baslik: m.faturalar,
    aciklama: parts.join(" "),
    href: subeliAdres(`/panel/faturalar?ay=${month}&durum=${f.kontrol ? "kontrol" : "subesiz"}`, ALL_BRANCHES),
    eylem: f.kontrol ? m.kontrolEt : m.subesiniSec,
    sorun: false,
  };
}

/** Sunucunun döndürdüğü ön kontrol */
export interface AyKapanisOnKontrolu {
  month: string;
  satirlar: KapanisSatiri[];
  /** Açık işleri okunamayan şubelerin adları (süre doldu ya da okuma düştü), ekrandaki sırayla */
  okunamayan: string[];
}

const ORDER = new Map<string, number>(KAPANIS_ISLERI.map((k, i) => [k, i]));

function kapanisIsiMi(key: string): key is KapanisIsi {
  return ORDER.has(key);
}

/**
 * Adrese şube seçimi: seçici `?sube=`'yi çereze benimsetir (src/components/panel/branch-picker.tsx). Ay ve süzgeç işin
 * adresinde kalır, bölüm (#) sonda
 */
export function subeliAdres(href: string, subeId: string): string {
  const at = href.indexOf("#");
  const path = at < 0 ? href : href.slice(0, at);
  const hash = at < 0 ? "" : href.slice(at);
  return `${path}${path.includes("?") ? "&" : "?"}${BRANCH_PARAM}=${encodeURIComponent(subeId)}${hash}`;
}

/**
 * Şubelerin ayın işlerinden kapanışı ilgilendirenleri: yalnız sayım, satış, açık gün ve ciro, faturalar, aylık
 * harcamalar ve su; yalnız "yapılacak" (todo) ve "sorun var" (warn) olanlar. Şube şube, verilen sırayla (ekranın
 * şube sırası); şubenin içinde sayım en üstte (KAPANIS_ISLERI). İşletme geneli işler (şubelerin görünümüne girmeyen
 * faturalar, su) bir kez, en sonda. `isler` null: o şube okunamadı (`okunamayan`).
 *
 * `isletme`: şubelerin görünümüne girmeyen faturalar (null: okunamadı, `okunamayan`'a "İşletme geneli faturalar";
 * verilmezse bakılmaz). Ayda şubesi seçilmemiş fatura varken şubenin "fatura yok" satırı (`faturaYok`: şubenin
 * görünümünde ayın faturası, kontrol bekleyeni ve kasa alımı yok) yazılmaz: fatura vardır, açık iş şubesini seçmektir
 */
export function kapanisOnKontrolu(
  month: string,
  subeler: readonly { sube: { id: string; name: string }; isler: readonly AyIsi[] | null; faturaYok?: boolean }[],
  isletme?: IsletmeFaturalari | null,
  dil: Dil = "tr",
): AyKapanisOnKontrolu {
  const m = kapanisOncesiMetin(dil);
  const satirlar: KapanisSatiri[] = [];
  const genel = new Map<string, KapanisSatiri>();
  const okunamayan: string[] = [];
  const faturalar = isletme ? isletmeFaturaSatiri(month, isletme, dil) : null;
  if (faturalar) genel.set(faturalar.key, faturalar);
  for (const { sube, isler, faturaYok } of subeler) {
    if (!isler) {
      okunamayan.push(sube.name);
      continue;
    }
    const acik = isler
      .filter((t): t is AyIsi & { key: KapanisIsi } => kapanisIsiMi(t.key) && (t.status === "todo" || t.status === "warn"))
      // Ayda şubesi seçilmemiş fatura var: şubeye "fatura yok" denmez, işletme geneli satırı şubesini seçtirir
      .filter((t) => !(t.key === "fatura" && faturaYok && isletme?.subesiz))
      .sort((a, b) => ORDER.get(a.key)! - ORDER.get(b.key)!);
    for (const t of acik) {
      const ortak = ISLETME_GENELI.has(t.key);
      if (ortak && genel.has(t.key)) continue;
      const satir: KapanisSatiri = {
        subeId: ortak ? null : sube.id,
        subeAdi: ortak ? m.isletmeGeneli : sube.name,
        key: t.key,
        baslik: t.title,
        aciklama: t.detail,
        href: subeliAdres(t.href, ortak ? ALL_BRANCHES : sube.id),
        eylem: t.action,
        sorun: t.status === "warn",
      };
      if (ortak) genel.set(t.key, satir);
      else satirlar.push(satir);
    }
  }
  if (isletme === null) okunamayan.push(m.isletmeFaturalari);
  return { month, satirlar: [...satirlar, ...[...genel.values()].sort((a, b) => ORDER.get(a.key)! - ORDER.get(b.key)!)], okunamayan };
}

/** Pencerenin okuma durumu (istemci) */
export type OnKontrolDurumu = { durum: "okunuyor" } | { durum: "okundu"; sonuc: AyKapanisOnKontrolu } | { durum: "okunamadi" };

export interface KapanisPenceresi {
  /** Onay düğmesinin adı: açık iş varsa "Yine de kapat" (kapanış engellenmez) */
  onay: string;
  /** Okuma sürerken onay düğmesi bekler (en çok istemcinin süresi kadar; sonra "okunamadı") */
  bekle: boolean;
  /** Okunurken tek satır */
  durumSatiri: string | null;
  /** Açık iş varsa listenin başlığı ve altındaki cümle */
  baslik: string | null;
  metin: string | null;
  /** Okunamadıysa not ve altındaki cümle (kapatma yine yapılabilir) */
  okunamadi: string | null;
  okunamadiMetni: string | null;
  /** Şube şube açık işler (şubenin adı; işletme geneli en sonda) */
  gruplar: { ad: string; satirlar: KapanisSatiri[] }[];
}

export const KONTROL_EDILIYOR = kapanisOncesiMetin.tr.kontrolEdiliyor;
export const KAPATMADAN_ONCE = kapanisOncesiMetin.tr.kapatmadanOnce;
export const OKUNAMADI = kapanisOncesiMetin.tr.okunamadi;

/**
 * Pencerenin metni ve düğmesi. Açık iş yoksa pencere bugünkü gibidir (sabit açıklama ve "Ayı kapat"); varsa "Kapatmadan
 * önce" listesi ve "Yine de kapat"; okunamadıysa (düştü ya da süresi doldu) "Açık işler okunamadı" notu, düğme "Ayı
 * kapat". Bir şube okunamadıysa öbürlerinin listesi yine gösterilir, not okunamayan şubeyi adıyla söyler
 */
export function kapanisPenceresi(d: OnKontrolDurumu, dil: Dil = "tr"): KapanisPenceresi {
  const m = kapanisOncesiMetin(dil);
  const bos: KapanisPenceresi = { onay: m.ayiKapat, bekle: false, durumSatiri: null, baslik: null, metin: null, okunamadi: null, okunamadiMetni: null, gruplar: [] };
  if (d.durum === "okunuyor") return { ...bos, bekle: true, durumSatiri: m.kontrolEdiliyor };
  if (d.durum === "okunamadi") return { ...bos, okunamadi: m.okunamadi, okunamadiMetni: m.okunamadiMetni };
  const { satirlar, okunamayan } = d.sonuc;
  const gruplar: KapanisPenceresi["gruplar"] = [];
  for (const s of satirlar) {
    const son = gruplar[gruplar.length - 1];
    if (son && son.ad === s.subeAdi) son.satirlar.push(s);
    else gruplar.push({ ad: s.subeAdi, satirlar: [s] });
  }
  return {
    ...bos,
    onay: satirlar.length ? m.yineDeKapat : m.ayiKapat,
    baslik: satirlar.length ? `${m.kapatmadanOnce}: ${m.acikIs(satirlar.length)}` : null,
    metin: satirlar.length ? m.acikIsMetni : null,
    okunamadi: okunamayan.length ? `${m.okunamadi}: ${okunamayan.join(", ")}` : null,
    okunamadiMetni: okunamayan.length ? m.okunamadiMetni : null,
    gruplar,
  };
}
