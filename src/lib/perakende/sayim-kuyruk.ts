/**
 * Telefonun çevrimdışı okutma kuyruğu, saf kuralları (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Kuyruk). Depolama
 * (IndexedDB, yoksa localStorage) ve ağ src/components/magaza'da; burada yalnız karar:
 *
 * - Her okutma önce kuyruğa yazılır, sonra gönderilir. Kuyruk belge VE kişi başınadır (`kuyrukAnahtari`): aynı telefonda başka
 *   hesapla girilirse önceki kişinin okutmaları onun adına kalır, yeni kişinin adına gönderilmez (uç da `kisi` alanını oturumla
 *   karşılaştırır: `baska_kullanici`).
 * - Gönderim sırayı korur: önden en çok 200 okutma; elle düzeltme (geri al + yeni olay) tek başına gider ve kendisinden önceki
 *   okutmalar yazılmadan gitmez (adetDuzelt düzeltilen okutmayı veritabanında arar).
 * - Yanıtta yazıldı, yinelenen ve bilinmeyen olay kuyruktan silinir; reddedilen olay "gönderilemeyenler" listesine kodu ve
 *   nedeniyle taşınır, bir daha denenmez. Sonucu gelmeyen olay kuyrukta kalır.
 * - Ağ hatası, 5xx, 429 ve geçici redler (şube kapalı, stok kapalı) üstel geri çekilmeyle yeniden denenir (en çok 5 dakika
 *   arayla); 401'de kuyruk bekler (yeniden giriş); 400, 404 ve 413'te parti reddedilenlere taşınır.
 *
 * İşlemler kimliğe göre çalışır, sıraya göre değil: gönderim sürerken eklenen okutma kaybolmaz, iki sekme aynı kuyruğu
 * boşaltırsa uç aynı kimliği bir kez yazar.
 *
 * Saf: DOM'a, ağa ve Next'e bağlı değil.
 */

import { SAYIM_TOPLU_EN_COK, type SayimDuzeltmesi, type SayimOlayi, type SayimOlayYaniti } from "./sayim-ucu";

/** Kuyruğun saklama biçiminin sürümü (alan eklemek uyumlu; okunamayan kayıt boş kuyruk sayılmaz, olduğu gibi kalır) */
export const KUYRUK_SURUMU = 1;

export type KuyrukOgesi =
  | { tur: "okutma"; olay: SayimOlayi; eklendi: number }
  | {
      tur: "duzeltme";
      duzeltme: SayimDuzeltmesi;
      eklendi: number;
      /** Yalnız telefonda (gönderilmez): ekranda bekleyen etkiyi hesaplamak için düzeltilen okutmanın barkodu ve adedi */
      yerel: { barkod: string | null; eskiAdet: number };
    };

export interface ReddedilenOge {
  /** Okutmanın ya da düzeltmenin (geri alma olayının) kimliği */
  id: string;
  kod: string;
  metin?: string;
  oge: KuyrukOgesi;
  an: number;
}

export interface KuyrukKaydi {
  v: number;
  kisi: number;
  belge: number;
  bekleyen: KuyrukOgesi[];
  reddedilen: ReddedilenOge[];
}

/** Gönderim denemesinin durumu (yalnız bellekte; sayfa yenilenince sıfırdan başlar) */
export interface GonderimDurumu {
  /** Art arda başarısız deneme */
  deneme: number;
  /** Bir sonraki denemenin anı (ms) */
  sonraki: number;
  /** Son hatanın kodu: "ag" (çevrimdışı, zaman aşımı), "oturum_yok", "sunucu" ya da ucun kodu */
  hata: string | null;
}

export const GERI_CEKILME_ILK_MS = 2_000;
export const GERI_CEKILME_EN_COK_MS = 5 * 60_000;

/** Kuyruğun saklama anahtarı: kişi ve belge başına */
export function kuyrukAnahtari(kisi: number, belge: number): string {
  return `asilpos.sayim.kuyruk:${kisi}:${belge}`;
}

export function bosKuyruk(kisi: number, belge: number): KuyrukKaydi {
  return { v: KUYRUK_SURUMU, kisi, belge, bekleyen: [], reddedilen: [] };
}

/** Okunan kayıt bu kuyruğun mu (bozuk ya da başka kişinin kaydı yerine boş kuyruk) */
export function kuyrukOku(ham: unknown, kisi: number, belge: number): KuyrukKaydi {
  const k = ham as Partial<KuyrukKaydi> | null;
  if (!k || typeof k !== "object" || k.kisi !== kisi || k.belge !== belge || !Array.isArray(k.bekleyen) || !Array.isArray(k.reddedilen)) return bosKuyruk(kisi, belge);
  return { v: KUYRUK_SURUMU, kisi, belge, bekleyen: k.bekleyen, reddedilen: k.reddedilen };
}

/** Öğenin kimliği: okutmada olayınki, düzeltmede geri alma olayınınki */
export function ogeKimligi(o: KuyrukOgesi): string {
  return o.tur === "okutma" ? o.olay.id : o.duzeltme.geriAlmaId;
}

/** Kuyruğa ekler (aynı kimlik ikinci kez eklenmez) */
export function kuyrugaEkle(k: KuyrukKaydi, oge: KuyrukOgesi): KuyrukKaydi {
  const id = ogeKimligi(oge);
  if (k.bekleyen.some((x) => ogeKimligi(x) === id)) return k;
  return { ...k, bekleyen: [...k.bekleyen, oge] };
}

export type Parti = { tur: "okutma"; olaylar: SayimOlayi[] } | { tur: "duzeltme"; duzeltme: SayimDuzeltmesi };

/** Sıradaki gönderim: baştaki düzeltme tek başına, yoksa baştan ilk düzeltmeye kadar en çok 200 okutma */
export function siradakiParti(k: KuyrukKaydi, enCok = SAYIM_TOPLU_EN_COK): Parti | null {
  const ilk = k.bekleyen[0];
  if (!ilk) return null;
  if (ilk.tur === "duzeltme") return { tur: "duzeltme", duzeltme: ilk.duzeltme };
  const olaylar: SayimOlayi[] = [];
  for (const o of k.bekleyen) {
    if (o.tur !== "okutma" || olaylar.length >= enCok) break;
    olaylar.push(o.olay);
  }
  return { tur: "okutma", olaylar };
}

/** Partinin kimlikleri (düzeltmede geri alma ve yeni olay) */
export function partiKimlikleri(p: Parti): string[] {
  return p.tur === "okutma" ? p.olaylar.map((o) => o.id) : [p.duzeltme.geriAlmaId, ...(p.duzeltme.yeniOlayId ? [p.duzeltme.yeniOlayId] : [])];
}

/**
 * Başarılı yanıtı kuyruğa işler: yazıldı, yinelenen ve bilinmeyen silinir; reddedilen gönderilemeyenlere taşınır. Düzeltmenin
 * sonucu geri alma olayının sonucudur. Sonucu olmayan öğe kalır
 */
export function yanitiIsle(k: KuyrukKaydi, yanit: Pick<SayimOlayYaniti, "sonuclar">, an: number): KuyrukKaydi {
  const sonuc = new Map(yanit.sonuclar.map((x) => [x.id, x]));
  const bekleyen: KuyrukOgesi[] = [];
  const reddedilen = [...k.reddedilen];
  for (const o of k.bekleyen) {
    const r = sonuc.get(ogeKimligi(o));
    if (!r) {
      bekleyen.push(o);
      continue;
    }
    if (r.durum === "reddedildi") reddedilen.push({ id: ogeKimligi(o), kod: r.kod ?? "gecersiz", metin: r.metin, oge: o, an });
  }
  return { ...k, bekleyen, reddedilen };
}

/** Partinin öğelerini kodla gönderilemeyenlere taşır (isteğin tamamı kalıcı reddedildi) */
export function partiyiReddet(k: KuyrukKaydi, p: Parti, kod: string, metin: string | undefined, an: number): KuyrukKaydi {
  const ids = new Set(partiKimlikleri(p));
  const reddedilen = [...k.reddedilen];
  const bekleyen = k.bekleyen.filter((o) => {
    if (!ids.has(ogeKimligi(o))) return true;
    reddedilen.push({ id: ogeKimligi(o), kod, metin, oge: o, an });
    return false;
  });
  return { ...k, bekleyen, reddedilen };
}

/** Gönderilemeyenler listesinden siler (kişi okudu, "Listeden kaldır") */
export function reddedilenleriTemizle(k: KuyrukKaydi): KuyrukKaydi {
  return { ...k, reddedilen: [] };
}

export type HataKarari = "bekle" | "yeniden" | "reddet";

/**
 * Başarısız isteğin kararı: `http` null ise ağ hatası (çevrimdışı, zaman aşımı). 401 bekler (oturum açılınca sürer); ağ, 5xx,
 * 429, 403 ve 409 (şube ya da stok geçici kapalı, başka kişi) yeniden denenir; 400, 404 ve 413 kalıcıdır, parti reddedilir
 */
export function hataKarari(http: number | null): HataKarari {
  if (http === null) return "yeniden";
  if (http === 401) return "bekle";
  if (http === 400 || http === 404 || http === 413) return "reddet";
  return "yeniden";
}

/** Üstel geri çekilme: 2 sn, 4 sn, 8 sn … en çok 5 dakika; `rastgele` [0, 1) payı aynı anda dönen telefonları dağıtır */
export function geriCekilme(deneme: number, rastgele = 0.5): number {
  const taban = Math.min(GERI_CEKILME_EN_COK_MS, GERI_CEKILME_ILK_MS * 2 ** Math.max(0, deneme - 1));
  return Math.round(taban * (0.75 + rastgele * 0.5));
}

/** Kuyruğun ekrandaki etkisi: bekleyen okutmaların ve düzeltmelerin anahtar başına toplamı (anahtar: ürün ya da barkod) */
export function bekleyenEtkisi(bekleyen: readonly KuyrukOgesi[], anahtar: (barkod: string | null) => string): Map<string, number> {
  const out = new Map<string, number>();
  const ekle = (k: string, n: number) => out.set(k, (out.get(k) ?? 0) + n);
  for (const o of bekleyen) {
    if (o.tur === "okutma") ekle(anahtar(o.olay.barkod), o.olay.adet);
    else ekle(anahtar(o.yerel.barkod), o.duzeltme.yeniAdet - o.yerel.eskiAdet);
  }
  return out;
}
