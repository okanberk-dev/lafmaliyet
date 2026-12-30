/**
 * Bölüm sayımının saf kuralları (docs/MAGAZA-STOK.md › Bölüm sayımı): deponun yalnız seçilen bölümleri sayılır, öteki bölümler
 * değişmez. Kasa bölüm bilmez: panel sayılan bölümlerden deponun yeni toplamını hesaplar, kasa onu bugünkü sayım gibi uygular.
 *
 * Bir ürün için: `T` hesabın anı, `E` kasanın o andaki beklediği, `U` = E − adlı bölümler ("Bölümsüz", eksi de olabilir). Sayılan
 * her bölümün `T` anındaki malı kayıtlısıyla karşılaştırılır; farkı önce Bölümsüz karşılar, kalanı deponun gerçek farkıdır.
 * Saklanan yalnız girdilerdir (`BolumHesabi`); onaylayanın her yanıtının sonucunu `bolumSonucu` verir.
 *
 * Mağaza'da satış ve gelen mal bölüm söylemez: satırında `yer` durur ve sonucu ./yer-toplami.ts hesaplar.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Veri katmanı src/server/perakende/bolum-sayimi.ts
 */

import type { BelgeYaniti } from "./sayim-belgeleri";
import { eksiIkiKezKapanir, eksikMal, yerSonucu, type YerGirdisi } from "./yer-toplami";

// ---------------------------------------------------------------- Belgenin bölümleri

/** Sayılıyor, bittiği işaretlendi, boş ilan edildi, sayılmadı (hesaba girmez; okutması gelirse yeniden sayılıyor olur) */
export const SAYIM_BOLUM_DURUMLARI = ["sayiliyor", "bitti", "bos", "sayilmadi"] as const;
export type SayimBolumDurumu = (typeof SAYIM_BOLUM_DURUMLARI)[number];

/** Sayılan bölüm ve orada sayılan adet (yalnız yetkilide: kör sayım); null: bölüm sayılmadı */
export interface BolumAdedi {
  ad: string;
  adet: number | null;
}

export interface SayimBolumu {
  id: number;
  durum: SayimBolumDurumu;
  /**
   * Boş denen bölüme bakıldığı an (ms, ilk söylendiğinde): sonradan gelen mal "bulunamadı" sayılmaz, sayım yeniden açılsa da kalır.
   * Yalnız `bos` durumunda: yanıt geri alınınca ya da bölümde okutma çıkınca düşer, bölüm o zaman gezilmiştir
   */
  bakildi?: number;
}

/** Baştan sayılacak ürün: `an`'dan önceki okutmaları sayılmaz; `yok`: hiçbir bölümde bulunamadığı söylendi */
export interface YenidenSayilan {
  urunId: number;
  an: number;
  yok?: true;
}

/** Belgenin `sayim_bolumleri` sütunu; boşsa belge bölüm sayımı değildir */
export interface SayimBolumleri {
  bolumler: SayimBolumu[];
  /** Bölümü yazılmamış okutmanın bölümü: yalnız tek bölümle açılan sayımda; ikinci bölüm eklenince bir daha gelmez */
  varsayilan: number | null;
  yeniden: YenidenSayilan[];
  /** Yetkilinin sayımdan çıkardığı ürünler: satırları yeniden kurulunca da `ret` */
  cikarilan?: number[];
  /** Kasanın onaydan sonra kabul etmediği rakamlar: aynıları iki kez dönerse bir daha onaylanmaz */
  reddedilen?: { imza: string; kez: number };
  /** Belge sınırına sığmadığı için satırı olmayan, okutulmamış ürün sayısı (yalnız onaylayana söylenir) */
  sigmayan?: number;
  /** Önceki sayımların toplaması (docs/MAGAZA-STOK.md › Önceki sayımları toplama): hangi sayım hangi bölüm oldu. Belgede okutma yok */
  toplanan?: { belge: number; bolum: number }[];
  /** Toplayanın yanıtları */
  cevaplar?: ToplamaCevaplari;
  /** Toplayanın önizlemedeki onayı: kasanın yanıtı gelince onun adına geçer */
  onay?: ToplamaOnayi;
  /** Toplamanın arşivden geri getirdiği bölümler ve arşivlendikleri an: toplama yazılmazsa arşive dönerler */
  geriGelen?: { id: number; arsiv: number }[];
}

export interface ToplamaCevaplari {
  /** Benzer sayımlar ayrı bölümler */
  ayri?: [eski: number, yeni: number][];
  /** Sayımdan sonraki düzeltme fişleri: sayımda eksik kalanın yerine girilenler ve gelen mal */
  yerine?: number[];
  gelen?: number[];
  /** Yanıtı belgesininkinin tersi olan ürünler: teslimatın bir kısmı sayılmış, bir kısmı sayılmamış rafa kondu */
  istisna?: [belge: number, urunId: number][];
  /** Belgenin yanıtı verilirken sorulan ürünler (`sorulanUrun`): sonradan sorulan ya da başka sayımlarda bulunan ürün o yanıtı almaz */
  sorulan?: [belge: number, ...urunler: number[][]][];
  /** Seçilmeyen sayımlar: ürünleri toplanmayan ve yok sayılan */
  gecerli?: number[];
  yoksay?: number[];
}
export const TOPLAMA_ENGELLERI = ["iki_kez", "kisi", "degisti", "deneme", "kasada_yok"] as const;
export interface ToplamaOnayi {
  kisi: number;
  ad: string;
  an: number;
  /** Bu onayla kasaya kaç kez gitti */
  kez: number;
  /** Kendiliğinden onaylanmadı: "Onayla" bir kez daha istenir */
  engel?: (typeof TOPLAMA_ENGELLERI)[number];
  /** Yazılacak ürünü kalmayan toplama kendiliğinden iptal oldu; nedeni `engel` */
  kapandi?: true;
  /** Geri çekildikten sonra kasanın "uyguladım" dediği toplamada: o arada onaylanan, bunu bilmeyen yeni toplama */
  gec?: number;
}

/** Hesaba giren bölümler: "sayılmadı" denmeyenler */
export const hesabaGiren = (b: SayimBolumleri): number[] => b.bolumler.filter((x) => x.durum !== "sayilmadi").map((x) => x.id);

/** Bölüm sayımının okutma ve Bitir ekranlarına giden hali (`stok.say`): yalnız adlar ve durumlar; stok, adet ve kayıtlı yer yok */
export interface SayilanBolumler {
  /** Sayımın bölümleri, ada göre; `okutuldu`: geri alınmamış okutması var */
  bolumler: { id: number; ad: string; durum: SayimBolumDurumu; okutuldu: boolean }[];
  /** Deponun sayımda olmayan etkin bölümleri ("Bölüm ekle") */
  eklenebilir: { id: number; ad: string }[];
  /** Baştan sayılacak ürünler; `tamam`: yeniden okutuldu ya da hiçbirinde olmadığı söylendi */
  yeniden: { urunId: number; ad: string; tamam: boolean; yok: boolean }[];
}

// ---------------------------------------------------------------- Hesabın girdileri

/** Uygulanmış bir belgenin (ya da bölümler arası taşımanın) bir üründeki hareketi; an panel saatiyle (ms), sıra uygulama sırası */
export interface UrunHareketi {
  /** Hareketi yazan belge; taşımada yok */
  belge?: number;
  an: number;
  /** Deponun toplamındaki değişim (taşımada 0) */
  toplam: number;
  /** Okutmalarda adıyla yazılan bölümler, işaretli */
  bolumler: readonly (readonly [bolumId: number, miktar: number])[];
  /** Hareketin bölüm defterindeki satırları */
  defter: readonly (readonly [bolumId: number, miktar: number])[];
  /** Başka bir sayım: ürünü aradığı bölümler ve orada bulduğu mal (boş çıkan bölümde 0) */
  sayilan?: readonly (readonly [bolumId: number, mal: number])[];
}

export interface HesapBolumu {
  id: number;
  /** Bölümde okutulan; null: sayılan bölümde kayıtlı ya da sayım sürerken adıyla gelmiş, okutulmadı */
  sayilan: number | null;
  /** İlk okutması; okutulmadıysa bölümün gezilmeye başlandığı an */
  ilk: number;
  /** Hesabın anında kayıtlı */
  kayitli: number;
  /** Kaydından, sayılmadan önce bölümü yazılmadan çıktığı için `kayitli`dan düşülen: bölümün defteri bunu bilmez (./bolum-belgeleri.ts) */
  cikan?: number;
  /** Hesabın anında orada olan: okutulan, sonraki hareketlerle; okutulmadıysa yalnız gezildikten sonra gelen */
  mal: number;
}

/** Hesaba girmeyen satır: iki panel ürünü kasada tek ürün olabilir, birim adetle sayılmıyor */
export type HesapDisi = "kasada_ortak" | "adetsiz";

/** Belge satırının `bolum_hesabi` sütunu */
export interface BolumHesabi {
  /** T: hesabın anı */
  an: number;
  /** Kasanın T'deki beklediği; sonucu gelmeden null */
  beklenen: number | null;
  /** Bütün adlı bölümlerin T'deki toplamı */
  adli: number;
  /** Ürün sayılan bölümlerde aranmaya başlandıktan sonra, T'ye kadar bölümü yazılmadan mal girdi ya da çıktı */
  adsiz: boolean;
  /** Aynısı sayımın başından bitişine kadar, bir de sonradan, sayılandan çoğu bölümü yazılmadan çıktıysa: Bölümsüz'de kalan mal henüz rafa konmamış ya da bu arada çıkmış olabilir */
  adsizBastan: boolean;
  /** Panelin bildiği uygulanmış belgelerin T'ye kadarki toplamı: değiştiyse kasanın beklediği eskimiştir */
  belgeToplami: number;
  bolumler: HesapBolumu[];
  /** Sayıma girmeyen bölümlerde T'de kayıtlı stok */
  oteki: [bolumId: number, kayitli: number][];
  disarida?: HesapDisi;
  /** Yalnız Mağaza'da: ürünün önceki sayımlardan kalan durumu ve o günden bu yana belgeleri; sonuç bunlarla hesaplanır */
  yer?: YerGirdisi;
  /** Kasanın sonradan düzelttiği beklenen (stok-devir.ts): kasaya giden toplam bununla kurulur, hesap onaylandığı gibi kalır */
  duzeltilen?: number;
  /** Onaylayanın yanıtı; onaydan önce yok */
  cevap?: HesapCevabi;
  /**
   * Ürün okutulduktan sonra tamamlanan belgelerin yanıtları ve sorulmadan sayımdan önce sayılanlar (./bolum-belgeleri.ts). Düz
   * sayımın satırındaki adıyla (`belgeler`) yazılmaz: iki hesabı o ad ayırır (./sayim-belgeleri.ts `belgeHesabiMi`)
   */
  yanitlar?: BelgeYaniti[];
  /** Sayımdan önce sayılan ama T'den sonra tamamlanan belgelerin toplamı (işaretli): kasa bunları sayımın üstüne işler */
  once?: number;
  /** Sayılanların içinde olduğu söylenen, okutulduğu bölümün kaydında olmayan gelen mal */
  icinde?: number;
  /** Bunun, okutulmadığı bir bölüme yazılmış olanı */
  icindeKayitli?: number;
  /**
   * Hesaptan sonra, sorulmayan bir mal girişi tamamlandı. Kasa eksideyse o malın çıkışı girişinden önce işlenmiştir: sayım eksiyi
   * kapatırsa mal iki kez girerdi, ürün baştan sayılır
   */
  gecGelen?: true;
}

/** Sayılan ama ürünün okutulmadığı bölüm; `ilk`: gezilmeye başlandığı an, `kayitli`: bitişteki kaydı */
export interface OkutulmayanBolum {
  id: number;
  ilk: number;
  kayitli: number;
}

/**
 * T: okutulan bölümlerin ilk okutmalarının en sonu; kayıtlı olup okutulmayan bölüm varsa (ya da hiç okutulmadıysa) bitiş. Sayım
 * sürerken okutulmayan bir bölümden mal çıktıysa hesap uzar, çünkü çıkan mal ilk okutma anında orada olabilir ve hiçbir okutmada
 * yoktur: bölüm gezilmeden önce adıyla ya da bölümü yazılmadan çıktıysa gezildiği ana; gezilirken (ürüne daha gelinmemiş olabilir)
 * bölümün adıyla ya da kaydından çıktıysa bitişe. Erken bir an çıkan malı bir kez "bulunamadı", bir kez de çıkış diye düşürürdü
 */
export function sayimAni(g: { bitti: number; sayilan: readonly { ilk: number }[]; okutulmayan: readonly OkutulmayanBolum[]; hareketler: readonly UrunHareketi[] }): number {
  // Bitişten sonra gelen okutma bitişten de sonra olabilir
  const son = Math.max(g.bitti, ...g.sayilan.map((x) => x.ilk));
  const bolumde = (l: UrunHareketi["bolumler"], id: number) => l.some(([b]) => b === id);
  const gezilirken = (x: OkutulmayanBolum) => g.hareketler.some((h) => h.an > x.ilk && h.an <= son && (bolumde(h.bolumler, x.id) || bolumde(h.defter, x.id)));
  if (!g.sayilan.length || g.okutulmayan.some((x) => x.kayitli > 0 || gezilirken(x))) return son;
  const ilk = Math.min(...g.sayilan.map((x) => x.ilk));
  const cikabilen = g.okutulmayan.filter((x) => g.hareketler.some((h) => h.an > ilk && h.an <= x.ilk && (bolumde(h.bolumler, x.id) || (h.toplam < 0 && adsizMi(h)))));
  return Math.max(...[...g.sayilan, ...cikabilen].map((x) => x.ilk));
}

const adsizMi = (h: UrunHareketi): boolean => h.bolumler.reduce((a, [, n]) => a + n, 0) !== h.toplam;

/** Bölümü yazılmamış çıkışın bu bölümden düştüğü adet: ürün tek bölümde kayıtlıysa eksik oradan düşer (belgeBolumHareketleri) */
function yorulan(h: UrunHareketi, id: number): number {
  if (h.toplam >= 0 || !adsizMi(h)) return 0;
  const n = (l: readonly (readonly [number, number])[]) => l.reduce((a, x) => (x[0] === id ? a - x[1] : a), 0);
  return Math.max(0, n(h.defter) - n(h.bolumler));
}

/** Bölümdeki mal, `(bas, son]` arasındaki hareketlerle; belge bölümde olandan çoğunu alamaz */
function yurut(id: number, mal: number, hareketler: readonly UrunHareketi[], bas: number, son: number): number {
  let q = mal;
  for (const h of hareketler) {
    if (h.an <= bas || h.an > son) continue;
    for (const [b, n] of h.bolumler) if (b === id) q = Math.max(0, q + n);
    q = Math.max(0, q - yorulan(h, id));
  }
  return q;
}

/**
 * Satırın girdileri. `hareketler` uygulama sırasıyla; `kayitli` deponun bütün bölümlerinin T'deki stoğu. Kasanın beklediği sonuçla
 * gelir (`beklenen` null döner)
 */
export function bolumHesabiKur(g: {
  an: number;
  /** Sayımın (her üründe) ilk okutması ve bitişi */
  sayimBasi: number;
  bitti: number;
  sayilan: readonly { id: number; adet: number; ilk: number }[];
  okutulmayan: readonly OkutulmayanBolum[];
  kayitli: ReadonlyMap<number, number>;
  hareketler: readonly UrunHareketi[];
  belgeToplami: number;
}): BolumHesabi {
  const L = (id: number) => Math.max(0, g.kayitli.get(id) ?? 0);
  const adsizVar = (bas: number, son: number) => g.hareketler.some((h) => h.an > bas && h.an <= son && adsizMi(h));
  const bolumler = [
    ...g.sayilan.map((x): HesapBolumu => ({ id: x.id, sayilan: x.adet, ilk: x.ilk, kayitli: L(x.id), mal: yurut(x.id, x.adet, g.hareketler, x.ilk, g.an) })),
    // Okutulmayan bölümde yalnız gezildikten sonra adıyla gelen vardır
    ...g.okutulmayan.map((x): HesapBolumu => ({ id: x.id, sayilan: null, ilk: x.ilk, kayitli: L(x.id), mal: yurut(x.id, 0, g.hareketler, x.ilk, g.an) })).filter((x) => x.kayitli > 0 || x.mal > 0),
  ].sort((a, b) => a.id - b.id);
  const icinde = new Set(bolumler.map((x) => x.id));
  // Kaydı olmayan bölüm de gezildi: ondan sonra bölümü yazılmadan gelen mal oraya konmuş olabilir
  const ilk = Math.min(...[...g.sayilan, ...g.okutulmayan].map((x) => x.ilk));
  return {
    an: g.an,
    beklenen: null,
    adli: [...g.kayitli.values()].reduce((a, n) => a + n, 0),
    adsiz: adsizVar(ilk, g.an),
    adsizBastan: adsizVar(Math.min(ilk, g.sayimBasi), Math.max(g.an, g.bitti)),
    belgeToplami: g.belgeToplami,
    bolumler,
    oteki: [...g.kayitli].filter(([id, n]) => n > 0 && !icinde.has(id)).sort((a, b) => a[0] - b[0]),
  };
}

// ---------------------------------------------------------------- Sonuç

/**
 * Sayılan bölümde kayıtlı olup bulunmayan malın yanıtı: Bölümsüz'e al (toplam değişmez), olduğu gibi bırak (bölüm hesaba girmez),
 * yalnız bu bölümlerde sıfırla
 */
export const BULUNAMAYAN_CEVAPLARI = ["bolumsuz", "birak", "sifirla"] as const;
export type BulunamayanCevabi = (typeof BULUNAMAYAN_CEVAPLARI)[number];
/** Bütün bölümler sayıldıysa Bölümsüz'de kalan: eksik say ya da Bölümsüz'de bırak */
export const KALAN_CEVAPLARI = ["eksik", "birak"] as const;
export type KalanCevabi = (typeof KALAN_CEVAPLARI)[number];

export interface HesapCevabi {
  bulunamayan?: BulunamayanCevabi | null;
  kalan?: KalanCevabi | null;
}

export interface BolumSonucu {
  /**
   * `tamam`; `yanit`: bulunamayan malın yanıtı bekleniyor; `yeniden`: sayım sürerken bölümü yazılmamış mal hareketi oldu ya da
   * toplam (ya da kasaya giden adet) eksi çıkıyor, ürün baştan sayılmalı; `kasa`: kasanın beklediği yok (sonuç gelmedi, ürün kasada yok); `disarida`:
   * ürün bölüm sayımının hesabına girmez
   */
  durum: "tamam" | "yanit" | "yeniden" | "kasa" | "disarida";
  /** Deponun toplamındaki gerçek değişim (D) ve yeni toplamı (E + D); E, sayımdan önce sayılan belgelerle */
  fark: number;
  toplam: number;
  /** Bölümsüz'den yerleşen (artı) ya da Bölümsüz'ün eksisini kapatan (eksi) adet */
  yerlesen: number;
  /** Hesaba giren bölümlerin T'deki yeni malı; olduğu gibi bırakılanlar yok */
  sonra: [bolumId: number, mal: number][];
  bolumsuzOnce: number;
  bolumsuzSonra: number;
  /** Kayıtlı olup sayılan bölümlerde bulunmayan adet */
  bulunamayan: number;
  /** Kalanın "eksik sayılması" sorulabilir */
  eksikSorulur: boolean;
  /** Deponun toplamı artarken ürünün hesaba girmeyen bölümlerde de kayıtlı olduğu yerler; `sayimda`: sayılan ama bırakılan bölüm */
  baskaYerde: { id: number; kayitli: number; sayimda: boolean }[];
  /** Satır kasaya gider; gitmezse hiçbir şey değişmez */
  gonderilir: boolean;
}

const bosSonuc = (durum: BolumSonucu["durum"], bulunamayan = 0): BolumSonucu => ({
  durum,
  fark: 0,
  toplam: 0,
  yerlesen: 0,
  sonra: [],
  bolumsuzOnce: 0,
  bolumsuzSonra: 0,
  bulunamayan,
  eksikSorulur: false,
  baskaYerde: [],
  gonderilir: false,
});

/** Kayıtlı olup bulunmayan malın bölümleri, adetleriyle (onay ekranının listesi) */
export const bulunamayanBolumler = (h: Pick<BolumHesabi, "bolumler" | "yer">): (HesapBolumu & { eksik: number })[] => h.bolumler.map((x) => ({ ...x, eksik: eksikMal(x, h.yer) })).filter((x) => x.eksik > 0);
export const bulunamayanAdet = (h: Pick<BolumHesabi, "bolumler" | "yer">): number => bulunamayanBolumler(h).reduce((a, x) => a + x.eksik, 0);

/** Onaylayanın yanıtıyla satırın sonucu; `kalan` yalnız bütün bölümler sayıldıysa verilir */
export function bolumSonucu(h: BolumHesabi, cevap: HesapCevabi = {}): BolumSonucu {
  const bulunamayan = bulunamayanAdet(h);
  if (h.disarida) return bosSonuc("disarida", bulunamayan);
  if (h.beklenen === null) return bosSonuc("kasa", bulunamayan);
  if (h.yer) return yerSonucu({ ...h, yer: h.yer }, cevap, bosSonuc);
  if (bulunamayan > 0 && !cevap.bulunamayan) return bosSonuc("yanit", bulunamayan);

  // Sayımdan önce sayılan belge zamanında tamamlanmış gibidir; kasa onu bilmez, sayımın üstüne kendisi işler
  const E = h.beklenen + (h.once ?? 0);
  const icinde = h.icinde ?? 0;
  const bolumsuzOnce = E - (icinde - (h.icindeKayitli ?? 0)) - h.adli;
  const birakilan = h.bolumler.filter((x) => eksikMal(x) > 0 && cevap.bulunamayan === "birak");
  const giren = h.bolumler.filter((x) => !birakilan.includes(x));
  const bolumsuze = giren.filter((x) => eksikMal(x) > 0 && cevap.bulunamayan === "bolumsuz");
  const U = bolumsuzOnce + bolumsuze.reduce((a, x) => a + eksikMal(x), 0);
  const farklar = giren.map((x) => (bolumsuze.includes(x) ? 0 : x.mal - x.kayitli));
  const d = farklar.reduce((a, n) => a + n, 0) - icinde;
  const mal = giren.reduce((a, x) => a + x.mal, 0);

  let m = 0;
  let fark = 0;
  if (h.adsiz) {
    // Bir bölümün fazlası öbürünün eksiğini götürse de hareketin hangisinden olduğu bilinmez
    if (icinde || farklar.some((n) => n !== 0)) return bosSonuc("yeniden", bulunamayan);
  } else {
    // Farkı önce Bölümsüz karşılar; depoda sayılandan azı olamaz
    if (d > 0 && U > 0) m = Math.min(d, U);
    if (d < 0 && U < 0) m = Math.max(d, U);
    fark = Math.max(d - m, mal - E);
  }
  const adli = mal + birakilan.reduce((a, x) => a + x.kayitli, 0) + h.oteki.reduce((a, [, n]) => a + n, 0);
  let bolumsuzSonra = E + fark - adli;
  const eksikSorulur = bolumsuzSonra > 0 && !h.adsizBastan;
  if (eksikSorulur && cevap.kalan === "eksik") {
    fark -= bolumsuzSonra;
    bolumsuzSonra = 0;
  }
  const sonra = giren.map((x): [number, number] => [x.id, x.mal]);
  const gonderilir = fark !== 0 || giren.some((x) => x.sayilan !== null || x.mal !== x.kayitli || x.cikan);
  // Gelenden azı sayıldıysa kasaya giden adet eksi olurdu: belge artık uygulandı, baştan sayılınca kasa onu bilir
  if ((gonderilir && Math.min(h.beklenen, E) + fark < 0) || eksiIkiKezKapanir(h, fark)) return bosSonuc("yeniden", bulunamayan);
  return {
    durum: "tamam",
    fark,
    toplam: E + fark,
    yerlesen: m,
    sonra,
    bolumsuzOnce,
    bolumsuzSonra,
    bulunamayan,
    eksikSorulur,
    baskaYerde: fark > 0 ? [...h.oteki.map(([id, kayitli]) => ({ id, kayitli, sayimda: false })), ...birakilan.map((x) => ({ id: x.id, kayitli: x.kayitli, sayimda: true }))].sort((a, b) => a.id - b.id) : [],
    gonderilir,
  };
}

export interface BolumToplamlari {
  /** Bölümsüz'den sayılan bölümlere yerleşen */
  yerlesen: { urun: number; adet: number };
  fazla: { urun: number; adet: number };
  eksik: { urun: number; adet: number };
  /** Bölümsüz'de kalan; `eksi`: Bölümsüz'ü eksi kalan ürün sayısı */
  kalan: { urun: number; adet: number; eksi: number };
}

/** Onay ekranının dört toplamı; rakamı olmayan satır girmez */
export function bolumToplamlari(satirlar: readonly BolumSonucu[]): BolumToplamlari {
  const t: BolumToplamlari = { yerlesen: { urun: 0, adet: 0 }, fazla: { urun: 0, adet: 0 }, eksik: { urun: 0, adet: 0 }, kalan: { urun: 0, adet: 0, eksi: 0 } };
  const ekle = (x: { urun: number; adet: number }, n: number) => {
    x.urun++;
    x.adet += n;
  };
  for (const r of satirlar) {
    if (r.durum !== "tamam") continue;
    if (r.yerlesen > 0) ekle(t.yerlesen, r.yerlesen);
    if (r.fark > 0) ekle(t.fazla, r.fark);
    if (r.fark < 0) ekle(t.eksik, -r.fark);
    if (r.bolumsuzSonra !== 0) ekle(t.kalan, r.bolumsuzSonra);
    if (r.bolumsuzSonra < 0) t.kalan.eksi++;
  }
  return t;
}

// ---------------------------------------------------------------- Uygulama

/**
 * Ürünün bu sayımda arandığı bölümler ve T'deki malı (`giren`: belgenin hesaba giren bölümleri). Kaydı ve malı olmayan bölüm
 * hesapta yoktur ama gezilmiştir: orada ürün bulunmadı. Olduğu gibi bırakılan bölüm sayılmış değildir
 */
export function arananBolumler(h: Pick<BolumHesabi, "bolumler">, r: Pick<BolumSonucu, "sonra">, giren: readonly number[]): [bolumId: number, mal: number][] {
  const hesapta = new Set(h.bolumler.map((x) => x.id));
  return [...r.sonra, ...giren.filter((id) => !hesapta.has(id)).map((id): [number, number] => [id, 0])];
}

/**
 * Kasanın uyguladığı bölüm sayımının bölüm defterine satırları: sayım T'de uygulanmış, sonraki belgeler ondan sonra gelmiş gibi.
 * Kasanın bildirimleri hangi sırada gelirse gelsin sayılan bölümler aynı stoğa varır. Hesaba girmeyen bölümlere dokunulmaz.
 * Bölümü yazılmamış çıkış bugünkü kuralla (belgeBolumHareketleri, `cikis`): bölümler toplamı aşıyorsa ve ürün tek bölümdeyse oradan.
 * Ondan sonra sayılmış bölüm (geri çekilen sayımı kasa yine de uyguladıysa bildirimi geç gelir) sonraki sayımın bulduğu gibi kalır,
 * boş bulunduysa da
 *
 * `aranan`: `arananBolumler`; `hareketler` uygulama sırasıyla; `simdi` bölümlerin şimdiki kaydı
 */
export function bolumUygula(h: BolumHesabi, r: { aranan: readonly (readonly [bolumId: number, mal: number])[]; toplam: number }, hareketler: readonly UrunHareketi[], simdi: ReadonlyMap<number, number>): [bolumId: number, miktar: number][] {
  const sayilan = new Set(r.aranan.map(([id]) => id));
  /** Sayım ilk işlenmiş olsaydı bölümlerin stoğu; hesaba girmeyenlerin gerçek kaydı bundan ayrı olabilir (yazılmaz) */
  const stok = new Map<number, number>([...h.oteki, ...h.bolumler.filter((x) => !sayilan.has(x.id)).map((x): [number, number] => [x.id, x.kayitli]), ...r.aranan]);
  let toplam = r.toplam;
  for (const x of hareketler) {
    if (x.an <= h.an) continue;
    toplam += x.toplam;
    if (x.sayilan) {
      const bulunan = new Map(x.sayilan);
      for (const [id, n] of bulunan) {
        sayilan.delete(id);
        stok.set(id, n);
      }
      for (const [id, n] of x.defter) if (!sayilan.has(id) && !bulunan.has(id)) stok.set(id, (stok.get(id) ?? 0) + n);
      continue;
    }
    let acik = Math.max(0, -x.toplam);
    for (const [id, n] of x.bolumler) {
      const q = stok.get(id) ?? 0;
      const yeni = Math.max(0, q + n);
      stok.set(id, yeni);
      if (n < 0) acik -= q - yeni;
    }
    const dolu = [...stok].filter(([, q]) => q > 0);
    const fazla = dolu.reduce((a, [, q]) => a + q, 0) - toplam;
    if (x.toplam < 0 && acik > 0 && fazla > 0 && dolu.length === 1) stok.set(dolu[0][0], dolu[0][1] - Math.min(acik, fazla, dolu[0][1]));
  }
  return [...sayilan].flatMap((id): [number, number][] => {
    const n = stok.get(id)! - (simdi.get(id) ?? 0);
    return n ? [[id, n]] : [];
  });
}
