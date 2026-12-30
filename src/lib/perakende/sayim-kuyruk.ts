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
  | {
      tur: "okutma";
      olay: SayimOlayi;
      eklendi: number;
      /** Yalnız telefonda (gönderilmez): barkodu elle düzeltilmiş okutmanın geri alması bu ürünün toplamını azaltır */
      urunId?: number;
    }
  | {
      tur: "duzeltme";
      duzeltme: SayimDuzeltmesi;
      eklendi: number;
      /** Yalnız telefonda (gönderilmez): ekranda bekleyen etkiyi hesaplamak için düzeltilen okutmanın barkodu ve adedi */
      yerel: { barkod: string | null; eskiAdet: number; urunId?: number };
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
  /**
   * Belgenin şubesi ve şubenin dili (sonradan eklenen alanlar; eski kayıtta yok): sayım ekranı dışında gösterilirken (Sayımlar,
   * başka sayımın ekranı, çıkış uyarısı) ve arka planda gönderilirken kullanılır
   */
  sube?: string;
  dil?: "tr" | "en";
  /** Belgenin türü (KP-49; eski kayıtta yok, yoksa sayım): başka ekranda adı ve bağlantısı türüne göre */
  tur?: KuyrukBelgeTuru;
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

/** Kuyruk kayıtlarının anahtar öneki (telefondaki bütün kuyruklar bununla taranır) */
export const KUYRUK_ONEKI = "asilpos.sayim.kuyruk:";

/** Kuyruğun saklama anahtarı: kişi ve belge başına */
export function kuyrukAnahtari(kisi: number, belge: number): string {
  return `${KUYRUK_ONEKI}${kisi}:${belge}`;
}

/** Anahtardan kişi ve belge (kuyruk anahtarı değilse null) */
export function kuyrukAnahtariOku(anahtar: string): { kisi: number; belge: number } | null {
  const m = /^asilpos\.sayim\.kuyruk:(\d{1,12}):(\d{1,12})$/.exec(anahtar);
  return m ? { kisi: Number(m[1]), belge: Number(m[2]) } : null;
}

export function bosKuyruk(kisi: number, belge: number): KuyrukKaydi {
  return { v: KUYRUK_SURUMU, kisi, belge, bekleyen: [], reddedilen: [] };
}

/** Okunan kayıt bu kuyruğun mu (bozuk ya da başka kişinin kaydı yerine boş kuyruk) */
export function kuyrukOku(ham: unknown, kisi: number, belge: number): KuyrukKaydi {
  const k = ham as Partial<KuyrukKaydi> | null;
  if (!k || typeof k !== "object" || k.kisi !== kisi || k.belge !== belge || !Array.isArray(k.bekleyen) || !Array.isArray(k.reddedilen)) return bosKuyruk(kisi, belge);
  return {
    v: KUYRUK_SURUMU,
    kisi,
    belge,
    ...(typeof k.sube === "string" && k.sube ? { sube: k.sube } : {}),
    ...(k.dil === "en" || k.dil === "tr" ? { dil: k.dil } : {}),
    ...(k.tur === "mal_kabul" || k.tur === "cikis" || k.tur === "transfer" || k.tur === "sayim" ? { tur: k.tur } : {}),
    bekleyen: k.bekleyen,
    reddedilen: k.reddedilen,
  };
}

/**
 * Kuyruğa belgenin şubesini, dilini ve (verilirse) türünü yazar (her değişiklikte; eski kayıt da böylece tamamlanır). Sayımın
 * kaydına tür yazılmaz: eski sürümün yazdığı kayıtla aynı kalır
 */
export function kuyrukEtiketle(k: KuyrukKaydi, sube: string, dil: "tr" | "en", tur?: KuyrukBelgeTuru): KuyrukKaydi {
  const t = tur && tur !== "sayim" ? tur : undefined;
  if (k.sube === sube && k.dil === dil && k.tur === t) return k;
  const { tur: _eski, ...kalan } = k;
  void _eski;
  return { ...kalan, sube, dil, ...(t ? { tur: t } : {}) };
}

/** Kuyruğun belgesinin türü (depo transferi de mal kabul gibi okutulur) */
export type KuyrukBelgeTuru = "sayim" | "mal_kabul" | "cikis" | "transfer";

// ---------------------------------------------------------------- Telefondaki bütün kuyruklar

/** Telefonda duran bir kuyruğun özeti (Sayımlar, sayım ekranı ve çıkış uyarısı) */
export interface TelefondakiKuyruk {
  anahtar: string;
  kisi: number;
  belge: number;
  sube: string | null;
  dil: "tr" | "en" | null;
  /** Belgenin türü (eski kayıtta yok: sayım) */
  tur: KuyrukBelgeTuru;
  bekleyen: number;
  reddedilen: number;
}

/**
 * Telefonun deposundaki kayıtlardan dolu kuyruklar (bekleyen ya da yazılamayan okutması olan). Anahtarı kuyruk anahtarı
 * olmayan, bozuk ya da anahtarıyla içeriği tutmayan kayıt atlanır (silinmez)
 */
export function telefondakiKuyruklar(kayitlar: readonly { anahtar: string; deger: unknown }[]): TelefondakiKuyruk[] {
  const out: TelefondakiKuyruk[] = [];
  for (const { anahtar, deger } of kayitlar) {
    const a = kuyrukAnahtariOku(anahtar);
    if (!a) continue;
    const k = kuyrukOku(deger, a.kisi, a.belge);
    if (!k.bekleyen.length && !k.reddedilen.length) continue;
    out.push({ anahtar, kisi: a.kisi, belge: a.belge, sube: k.sube ?? null, dil: k.dil ?? null, tur: k.tur ?? "sayim", bekleyen: k.bekleyen.length, reddedilen: k.reddedilen.length });
  }
  return out.sort((x, y) => x.belge - y.belge);
}

/**
 * Ekranda gösterilecekler: kişinin kendi öbür sayımlarındaki kuyruklar (o sayımın ekranı açılınca ya da arka planda gönderilir;
 * kapanmış sayımınki "yazılamadı" olarak listelenir) ve başka hesapların bekleyen okutmalarının toplamı (o kişinin adına
 * gönderilmez: o hesapla girilince gider; burada yalnız sayısı). `haric`: açık olan sayımın kendi kuyruğu (ekranda zaten var)
 */
export function kuyrukGostergesi(kuyruklar: readonly TelefondakiKuyruk[], kisi: number, haric?: number | null): { kendi: TelefondakiKuyruk[]; baskaHesap: number } {
  return {
    kendi: kuyruklar.filter((k) => k.kisi === kisi && k.belge !== haric),
    baskaHesap: kuyruklar.filter((k) => k.kisi !== kisi).reduce((n, k) => n + k.bekleyen, 0),
  };
}

/** Kişinin telefonda bekleyen okutmaları (bütün sayımları; çıkış uyarısı) */
export function kisininBekleyeni(kuyruklar: readonly TelefondakiKuyruk[], kisi: number): { n: number; dil: "tr" | "en" | null } {
  const kendi = kuyruklar.filter((k) => k.kisi === kisi && k.bekleyen > 0);
  return { n: kendi.reduce((t, k) => t + k.bekleyen, 0), dil: kendi.find((k) => k.dil)?.dil ?? null };
}

/**
 * Bu sekmenin bildiği bekleyenlerden biri depoda artık yok mu: aynı kuyruğu başka sekme boşalttı (ya da reddedilenlere taşıdı).
 * Öyleyse bu sekmenin toplamları eskidir: ekran sunucudan yeniden okunur
 */
export function baskaSekmeIsledi(bildigi: Pick<KuyrukKaydi, "bekleyen">, depodaki: Pick<KuyrukKaydi, "bekleyen">): boolean {
  const kalan = new Set(depodaki.bekleyen.map(ogeKimligi));
  return bildigi.bekleyen.some((o) => !kalan.has(ogeKimligi(o)));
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

/**
 * Sıradaki gönderim: baştaki düzeltme tek başına, yoksa baştan ilk düzeltmeye kadar en çok 200 okutma. Kamera listesinde değişen
 * adedin aynı anlı geri alması ve eklemesi sınıra denk gelirse birlikte sonraki gönderime kalır: sunucu onları birlikte değerlendirir
 */
export function siradakiParti(k: KuyrukKaydi, enCok = SAYIM_TOPLU_EN_COK): Parti | null {
  const ilk = k.bekleyen[0];
  if (!ilk) return null;
  if (ilk.tur === "duzeltme") return { tur: "duzeltme", duzeltme: ilk.duzeltme };
  const olaylar: SayimOlayi[] = [];
  for (const o of k.bekleyen) {
    if (o.tur !== "okutma") break;
    if (olaylar.length >= enCok) {
      const bas = olaylar.findIndex((x) => x.zaman === o.olay.zaman);
      if (bas > 0) olaylar.length = bas;
      break;
    }
    olaylar.push(o.olay);
  }
  return { tur: "okutma", olaylar };
}

/**
 * Bu partiden sonra kuyrukta kalacak öğe (KP-48b): gönderimin isteğe bağlı `kuyrukta` alanı. Bitir, başka telefonda
 * gönderilmemiş okutma kaldığını kişi ve cihaz adıyla söyler
 */
export function partidenSonraKalan(k: KuyrukKaydi, p: Parti): number {
  return Math.max(0, k.bekleyen.length - (p.tur === "okutma" ? p.olaylar.length : 1));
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

/** Yazılmayan bir okutmanın ekrandaki satırı */
export interface ReddedilenSatir {
  id: string;
  barkod: string | null;
  kod: string;
}

/**
 * Yazılmayan okutmaların satırları (kapanmış belgenin ekranı; KP-49): kimlik, barkod (düzeltmede düzeltilen okutmanınki) ve
 * nedenin kodu; sıra kuyruktaki gibi
 */
export function reddedilenSatirlari(k: Pick<KuyrukKaydi, "reddedilen">): ReddedilenSatir[] {
  return k.reddedilen.map((r) => ({ id: r.id, barkod: r.oge.tur === "okutma" ? r.oge.olay.barkod : r.oge.yerel.barkod, kod: r.kod }));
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

/**
 * Kuyruğun ekrandaki etkisi: bekleyen okutmaların ve düzeltmelerin anahtar başına toplamı (anahtar: ürün ya da barkod). `urunId`:
 * barkodu elle düzeltilmiş okutmanın ürünü; kodu başka ürünün ya da bilinmeyen olsa da onun toplamıdır
 */
export function bekleyenEtkisi(bekleyen: readonly KuyrukOgesi[], anahtar: (barkod: string | null, urunId?: number) => string): Map<string, number> {
  const out = new Map<string, number>();
  const ekle = (k: string, n: number) => out.set(k, (out.get(k) ?? 0) + n);
  for (const o of bekleyen) {
    if (o.tur === "okutma") ekle(anahtar(o.olay.barkod, o.urunId), o.olay.adet);
    else ekle(anahtar(o.yerel.barkod, o.yerel.urunId), o.duzeltme.yeniAdet - o.yerel.eskiAdet);
  }
  return out;
}

/**
 * Sayımın ilerlemesi (farklı ürün ve adet): sunucunun özeti bütün cihazlarınkini sayar, telefonda bekleyenler onun üstüne
 * eklenir. Bekleyenin etkisi ürünün telefonun bildiği sunucu toplamına göre işlenir: toplamı 0 olan ürüne giden okutma ürün
 * sayısını bir artırır, ürünü 0'a indiren geri alma bir azaltır. Özet henüz yoksa (sunucu okunamadı, çevrimdışı açılış)
 * telefonun bildiği toplamlar sayılır. Anahtarlar `bekleyenEtkisi`ninkiler: `u<ürün>` ürün, `b<barkod>` bilinmeyen barkod.
 */
export function sayimIlerlemesi(
  ozet: { urun: number; adet: number } | null,
  toplamlar: ReadonlyMap<string, number>,
  etki: ReadonlyMap<string, number>,
): { urun: number; adet: number } {
  if (!ozet) {
    const t = new Map(toplamlar);
    for (const [k, n] of etki) t.set(k, (t.get(k) ?? 0) + n);
    let urun = 0;
    let adet = 0;
    for (const [k, n] of t) {
      if (n <= 0) continue;
      adet += n;
      if (k.startsWith("u")) urun++;
    }
    return { urun, adet };
  }
  let { urun, adet } = ozet;
  for (const [k, n] of etki) {
    if (!n) continue;
    const once = Math.max(0, toplamlar.get(k) ?? 0);
    const sonra = Math.max(0, once + n);
    adet += sonra - once;
    if (k.startsWith("u")) {
      if (once === 0 && sonra > 0) urun++;
      else if (once > 0 && sonra === 0) urun--;
    }
  }
  return { urun: Math.max(0, urun), adet: Math.max(0, adet) };
}

/**
 * Telefonun bildiği toplamlar sunucunun özetinden eksik mi: başka cihaz bu telefonun hiç görmediği bir ürünü ya da bilinmeyen
 * barkodu saymış (ya da sıfırlamış) demektir; sayılanlar listesi için ekran sunucudan yeniden okunur.
 */
export function toplamlarEskiMi(ozet: { urun: number; bilinmeyen: number }, toplamlar: ReadonlyMap<string, number>): boolean {
  let urun = 0;
  let bilinmeyen = 0;
  for (const [k, n] of toplamlar) {
    if (n <= 0) continue;
    if (k.startsWith("u")) urun++;
    else bilinmeyen++;
  }
  return urun !== ozet.urun || bilinmeyen !== ozet.bilinmeyen;
}

/** Başka cihazın saydığı ürün sayılanlar listesine gelsin diye ekranın yeniden okunması en sık bu arayla (ilerleme her yanıtta sunucunun özetinden) */
export const LISTE_YENILEME_MS = 30_000;
const BEKLEYENLI_DONUS_MS = 2_000;

/**
 * Sayım ekranına dönünce yeniden okuma kaç ms sonra (0: hemen). Ürününü bekleyen okutma varken kişi büyük olasılıkla ürünü
 * tanıtıp döndü: beklemez (sekmeler arası hızlı gidip gelme yine 2 saniyede bir okur)
 */
export function donusYenilemesi(gecen: number, bekleyenBarkodVar: boolean): number {
  return Math.max(0, (bekleyenBarkodVar ? BEKLEYENLI_DONUS_MS : LISTE_YENILEME_MS) - Math.max(0, gecen));
}

/**
 * Aynı anda tek gönderim (`gonder`: kuyruk boşaldıysa true). Sürerken çağıran yenisini başlatmaz ama süreni bekler: Bitir'in
 * penceresi son okutma varmadan cihazları okumaz. Süren gönderim kuyruğu boşalttıysa ardından bir kez daha bakılır (kuyruğu son
 * okuduğundan sonra eklenen okutma da gitsin), bekleyenler o tek bakışı paylaşır; ağ yüzünden kaldıysa hemen yeniden denenmez
 */
export function tekGonderim(): (gonder: () => Promise<boolean>) => Promise<boolean> {
  let suren: Promise<boolean> | null = null;
  let ardindan: Promise<boolean> | null = null;
  const basla = (gonder: () => Promise<boolean>) =>
    (suren = gonder().finally(() => {
      suren = null;
    }));
  return (gonder) => {
    if (!suren) return basla(gonder);
    return (ardindan ??= suren.then(
      (bosaldi) => {
        ardindan = null;
        return bosaldi ? (suren ?? basla(gonder)) : false;
      },
      () => {
        ardindan = null;
        return false;
      },
    ));
  };
}
