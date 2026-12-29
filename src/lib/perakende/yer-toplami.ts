/**
 * Mağaza'nın bölüm sayımı ve önceki sayımların toplanması için ortak saf hesap (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri).
 *
 * Kasanın toplamı ile bölümlerin son sayımları arasındaki her hareket "açık" durur: artı kayıt girmiş ama hiçbir bölümde henüz
 * bulunmamış mal, eksi kayıt çıkmış ama hangi bölümden çıktığı bilinmeyen adettir. Toplam = Σ bölümler + Σ açık. Bir bölüm yeniden
 * sayılınca farkını önce açık hareketler karşılar; ürünün durduğu her bölüm çıkıştan sonra sayıldıysa çıkış sayımların içindedir.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil
 */
import type { BolumHesabi, BolumSonucu, HesapCevabi } from "./bolum-sayimi";

/** `an`: en geç bu ana kadar oldu */
export type AcikHareket = [an: number, adet: number];

export interface YerDurumu {
  /** Kasanın son sayımdan sonraki toplamı (beklenen + uygulanan fark); null: ürün bu yerde hiç sayılmadı */
  kitap: number | null;
  /** Bölümün son sayımda bulunan adedi ve o sayımın anı; boş çıkan bölüm yazılmaz */
  bolumler: [bolumId: number, adet: number, an: number][];
  acik: AcikHareket[];
}
export interface Pencere {
  an: number;
  beklenen: number;
  /** Önceki sayımdan bu yana yere giren ve yerden çıkan belgeler (mal kabul, transfer, stok çıkışı) */
  giris: number;
  cikis: number;
}
export interface Bulunan {
  sayilan: [bolumId: number, adet: number][];
  /** Birden çok bölüm sayılırken ürün kasada hareket gördü */
  hareket?: boolean;
  /** Bulunamayanın "Bölümsüz'e al" denen adedi */
  bolumsuze?: number;
  /** "Eksik say" denen: bu ana kadar girip hiçbir bölümde bulunmayan */
  eksikSay?: number;
  /** Pencerede giren malın sayılanların içinde olduğu söylenen adedi: bulunanlardan önce o düşülür, kalanı eski malla karşılaştırılır */
  icinde?: number;
}
export interface YerGirdisi extends Pick<Pencere, "giris" | "cikis"> {
  durum: YerDurumu;
  /** Yerin sayımda olmayan bütün etkin bölümlerinin son gezilmesi en erken bu anda başladı; hepsi bu sayımdaysa T; biri hiç gezilmediyse yok */
  gezildi?: number;
  /**
   * Adedi, bölümleri görmeden sayan bir sayımdan (bölümsüz tam sayım, kategori sayımı) eski bölümler: o sayım aradaki satışla geleni
   * tek rakamda birleştirdi, bölümün adedi artık yalnız üst sınırdır. Eksiği sessizce düşülmez, sorulur
   */
  eski?: number[];
  /** Sayım sürerken ürün kasada satıldı, geldi ya da çıktı ve sayımda birden çok bölüm var: bulunamayan adet o hareket olabilir */
  hareket?: true;
  /** Önceki sayımların toplaması: bölümler o sayımlardan gelir, bu belge bir şey saymadı. `enCok`: olabilecek en çok fark */
  toplama?: { enCok: number };
}

const topla = (l: readonly number[]) => l.reduce((a, n) => a + n, 0);
export const yerToplami = (d: Pick<YerDurumu, "bolumler" | "acik">): number => topla(d.bolumler.map((x) => x[1])) + topla(d.acik.map((x) => x[1]));

/** `isaret` yönündeki kayıtlardan sırayla en çok `n` adet kapatır; kapananı döner */
function kapat(l: AcikHareket[], isaret: 1 | -1, n: number, uyar: (an: number) => boolean = () => true): number {
  let k = 0;
  for (const x of l) {
    if (k >= n) break;
    if (Math.sign(x[1]) !== isaret || !uyar(x[0])) continue;
    const m = Math.min(Math.abs(x[1]), n - k);
    x[1] -= isaret * m;
    k += m;
  }
  return k;
}

/** Önceki açık kayıtlar ve bu pencereninkiler: belgeler, gerisi kasanın satışı (eksi) ya da iadesi (artı) */
export function acikHareketler(d: YerDurumu, p: Pencere): AcikHareket[] {
  const hic = d.kitap === null;
  const kasa = hic ? p.beklenen - topla(d.bolumler.map((x) => x[1])) : p.beklenen - d.kitap! - p.giris + p.cikis;
  const giren = (hic ? 0 : p.giris) + Math.max(0, kasa);
  const cikan = (hic ? 0 : p.cikis) + Math.max(0, -kasa);
  return [...d.acik.map((x): AcikHareket => [...x]), [p.an, giren] as AcikHareket, [p.an, -cikan] as AcikHareket].filter((x) => x[1] !== 0);
}

/** Girip `gezildi`'ye kadar hiçbir bölümde bulunmayan, arada satılmış da olamayan mal */
const bulunmayanGelen = (acik: readonly AcikHareket[], gezildi: number) =>
  Math.max(0, topla(acik.filter((x) => x[1] > 0 && x[0] <= gezildi).map((x) => x[1])) + topla(acik.filter((x) => x[1] < 0).map((x) => x[1])));

/**
 * Bir sayım: bulunanlar bölümlere yazılır, farkı açık hareketler karşılar. Belirsizlikte toplamın en azı çıkar (her satış bir kez
 * düşülür, gelen mal sonraki sayımın içindedir); `cok` olabilecek en çoğunu verir. `sonradan`: belgesi sonra girilen, sayılanların
 * içindeki mal. Bölümün artışı o olabilir: aradaki belgeli giriş o zaman başka yerdedir, aradaki satış da bu bölümden yapılmıştır
 */
export function yerAdimi(once: YerDurumu, p: Pencere, b: Bulunan, cok = false, sonradan = 0): { bolumler: YerDurumu["bolumler"]; acik: AcikHareket[]; yerlesen: number; eksik: number } {
  const icerde = b.icinde ?? 0;
  let acik = acikHareketler(once, icerde ? { ...p, beklenen: p.beklenen - icerde, giris: p.giris - icerde } : p);
  const eski = new Map(once.bolumler.map((x) => [x[0], x]));
  const yeni = b.sayilan.filter(([id]) => !eski.has(id));
  const fark = topla(b.sayilan.map(([id, n]) => n - (eski.get(id)?.[1] ?? 0))) - icerde;
  const oncekiAn = Math.min(...b.sayilan.map(([id]) => eski.get(id)?.[2] ?? -Infinity));
  // Eski maldaki değişim: en çoğu, bulunanın olabildiğince çoğu sonradan belgelenen malsa çıkar
  const eskisi = cok ? fark - Math.min(sonradan, topla(b.sayilan.map((x) => x[1]))) : fark;
  let yerlesen = 0;
  if (eskisi > 0) yerlesen = kapat(acik, 1, cok ? Math.max(0, eskisi - topla(yeni.map((x) => x[1]))) : eskisi);
  if (eskisi < 0) {
    if (cok) acik.reverse();
    yerlesen = -kapat(acik, -1, -eskisi, (an) => an > oncekiAn);
    if (cok) acik.reverse();
  }
  // Çıkışların açıklamadığı eksik. Birkaç bölüm sayılırken satılan ürününki o satış olabilir: düşülmez, satış gelince kapanır
  const eksik = Math.max(0, -fark + yerlesen);
  const ayrilan = b.hareket && b.sayilan.length > 1 ? eksik : Math.min(eksik, b.bolumsuze ?? 0);
  if (ayrilan) acik.push([p.an, ayrilan]);
  const sayilan = new Set(b.sayilan.map((x) => x[0]));
  const bolumler = [...once.bolumler.filter(([id]) => !sayilan.has(id)), ...b.sayilan.map(([id, n]): [number, number, number] => [id, n, p.an])].filter((x) => x[1] > 0).sort((x, y) => x[0] - y[0]);
  // Toplam, o an sayılandan az olamaz
  kapat(acik, -1, topla(b.sayilan.map((x) => x[1])) - yerToplami({ bolumler, acik }));
  // Ürünün durduğu her bölüm çıkıştan sonra sayıldıysa çıkış sayımların içindedir; önce sayılmamış maldan düşer
  const enEski = cok && yeni.length ? p.an : Math.min(...bolumler.map((x) => x[2]));
  const sayimda = (x: AcikHareket) => x[1] < 0 && x[0] <= enEski;
  if (!cok) kapat(acik, 1, -topla(acik.filter(sayimda).map((x) => x[1])));
  acik = acik.filter((x) => !sayimda(x));
  if (b.eksikSay !== undefined) kapat(acik, 1, bulunmayanGelen(acik, b.eksikSay), (an) => an <= b.eksikSay!);
  return { bolumler, acik: acik.filter((x) => x[1] !== 0), yerlesen, eksik };
}

// ---------------------------------------------------------------- Bölüm sayımının satırı

/** Bölümde kayıtlı olup bulunmayan adet: okutulmayan bölümünki, bir de adedi eski olan bölümde eksik okutulan */
export const eksikMal = (x: BolumHesabi["bolumler"][number], yer?: Pick<YerGirdisi, "eski">) => (x.sayilan === null || yer?.eski?.includes(x.id) ? Math.max(0, x.kayitli - x.mal) : 0);

function hesapla(h: BolumHesabi & { yer: YerGirdisi }, cevap: HesapCevabi) {
  const { durum, giris, cikis, gezildi, hareket, toplama } = h.yer;
  const p: Pencere = { an: h.an, beklenen: h.beklenen! + (h.once ?? 0), giris, cikis };
  if (toplama) return { soru: 0, giren: h.bolumler, kalan: 0, bulunan: null, r: { bolumler: durum.bolumler, acik: acikHareketler(durum, p), yerlesen: 0, eksik: 0 } };
  const bulunanlar = (l: BolumHesabi["bolumler"], ek: Partial<Bulunan> = {}): Bulunan => ({ sayilan: l.map((x) => [x.id, x.mal]), hareket, ...(h.icinde ? { icinde: h.icinde } : {}), ...ek });
  const adim = (l: BolumHesabi["bolumler"], ek: Partial<Bulunan> = {}) => yerAdimi(durum, p, bulunanlar(l, ek));
  const hepsi = adim(h.bolumler);
  const soru = hareket && h.bolumler.length > 1 ? 0 : Math.min(hepsi.eksik, topla(h.bolumler.map((x) => eksikMal(x, h.yer))));
  const birak = soru > 0 && cevap.bulunamayan === "birak";
  const giren = birak ? h.bolumler.filter((x) => !eksikMal(x)) : h.bolumler;
  // Okutulan bölümün adedi bırakılamaz, okutulandır: "birak"ta da eksiği yalnız toplamdan düşülmez
  const bolumsuze = birak ? topla(giren.map((x) => eksikMal(x, h.yer))) : cevap.bulunamayan === "bolumsuz" ? soru : 0;
  const ek: Partial<Bulunan> = bolumsuze ? { bolumsuze } : {};
  // Bölümü olmayan satır yalnız bütün bölümler sayılırken vardır: ürün hiçbirinde yoktur, bu da sayılmıştır
  const sayildi = giren.length > 0 || !h.bolumler.length;
  const r = sayildi ? adim(giren, ek) : { bolumler: durum.bolumler, acik: acikHareketler(durum, p), yerlesen: 0, eksik: 0 };
  // Sayarken satılan ya da gelen ürünün bulunmayanı o hareket olabilir: sıradaki sayıma kalır
  const kalan = gezildi === undefined || hareket || h.adsizBastan || !sayildi ? 0 : bulunmayanGelen(r.acik, gezildi);
  const son: Partial<Bulunan> = kalan && cevap.kalan === "eksik" ? { ...ek, eksikSay: gezildi } : ek;
  return { soru, giren, kalan, bulunan: sayildi ? bulunanlar(giren, son) : null, r: son === ek ? r : adim(giren, son) };
}

/** Uygulanan satırın bölümlerde bulduğu, onaylayanın yanıtlarıyla; toplama bir şey saymadığı için null */
export const satirinBulunani = (h: BolumHesabi & { yer: YerGirdisi }): Bulunan | null => hesapla(h, h.cevap ?? {}).bulunan;

/** Sayım kasanın eksisini (depoda Bölümsüz'ünkini de) kapatıyor, oysa sayılanların içinde olmayan mal gezildikten sonra işlendi: eksi onunki olabilir */
export const eksiIkiKezKapanir = (h: Pick<BolumHesabi, "gecGelen" | "beklenen" | "once" | "adli" | "yer">, fark = 1): boolean =>
  !!h.gecGelen && fark > 0 && h.beklenen !== null && h.beklenen + (h.once ?? 0) < (h.yer ? 0 : Math.max(0, h.adli));

/** `bolumSonucu`'nun `yer`'li satırı */
export function yerSonucu(h: BolumHesabi & { yer: YerGirdisi }, cevap: HesapCevabi, bos: (durum: BolumSonucu["durum"], bulunamayan?: number) => BolumSonucu): BolumSonucu {
  const { soru, giren, kalan, r } = hesapla(h, cevap);
  if (soru && !cevap.bulunamayan) return bos("yanit", soru);
  if (h.adsiz && h.bolumler.some((x) => x.mal !== x.kayitli)) return bos("yeniden", soru);
  const E = h.beklenen! + (h.once ?? 0);
  const toplam = yerToplami(r);
  const fark = toplam - E;
  const gonderilir = fark !== 0 || giren.some((x) => x.sayilan !== null || x.mal !== x.kayitli);
  // Kasaya giden adet: sayımdan önce sayılan belgeyi kasa sayımın üstüne işler
  if ((gonderilir && Math.min(toplam, h.beklenen! + fark) < 0) || eksiIkiKezKapanir(h, fark)) return bos("yeniden", soru);
  const birakilan = h.bolumler.filter((x) => !giren.includes(x));
  return {
    durum: "tamam",
    fark,
    toplam,
    yerlesen: r.yerlesen,
    sonra: giren.map((x) => [x.id, x.mal]),
    bolumsuzOnce: E - h.adli,
    bolumsuzSonra: topla(r.acik.map((x) => x[1])),
    bulunamayan: soru,
    eksikSorulur: kalan > 0,
    baskaYerde: fark > 0 && !h.yer.toplama ? [...h.oteki.map(([id, kayitli]) => ({ id, kayitli, sayimda: false })), ...birakilan.map((x) => ({ id: x.id, kayitli: x.kayitli, sayimda: true }))].sort((a, b) => a.id - b.id) : [],
    gonderilir,
  };
}

/** Uygulanan satırdan sonraki durum: sıradaki sayımın girdisi. `kitap`: satırın (kasanın sonradan düzelttiği) beklenen + farkı */
export function yerSonrasi(h: BolumHesabi & { yer: YerGirdisi }, kitap: number): YerDurumu {
  const { r } = hesapla(h, h.cevap ?? {});
  return { kitap, bolumler: r.bolumler, acik: r.acik };
}

// ---------------------------------------------------------------- Önceki sayımların toplanması

export interface SayimOlayi extends Pencere {
  /** Kasanın uyguladığı düzeltme; uygulanmadıysa 0 */
  fark: number;
  /** Önceki sayımdan bu yana, sayımın yerine elle girildiği söylenen düzeltme (giriş sayılmaz) */
  duzeltme: number;
  /** Bu sayımdan sonra girilip sayılanların içinde olduğu söylenen mal */
  sonradan?: number;
  /**
   * Bölümlerde bulunan. Seçilen sayım ürünü bulmadıysa bölümü 0'dır: yer gezildi, ürün orada yoktu; arada satılan son parçaların
   * oradan olabileceği yalnız böyle bilinir. Null: yalnız kasanın rakamı (yok sayılan sayım, önceki toplama; aynı ada yapılan
   * ikinci sayımda bulunmayan ürün: eski adedi kalır, `supheli`)
   */
  bulunan: Bulunan | null;
  /** Bulunan adedin doğruluğu belgelerden bilinemez: ürün sayılırken kasada hareket gördü, sayım sürerken yerine mal girdi ya da çıktı, yerin yeni sayımında bulunmadı */
  supheli?: true;
  /** Kişinin bölüme çevirdiği sayım: ilkinden önce sayılmamış mal toplama girmez */
  secili?: boolean;
  /** Okutmaları zaten bölümlü tam sayım: yerin tamamını saydı, durum buradan yeniden başlar */
  yerlesim?: [bolumId: number, adet: number][];
}

/** Mağaza'nın arşivlenen bölümü (`an` sırasıyla): o andaki adedi artık hiçbir bölümde değildir, toplam değişmez. `adet`: defterdeki */
export type ArsivOlayi = readonly [bolumId: number, an: number, adet?: number];

function arsivle(d: YerDurumu, [bolum, an]: ArsivOlayi): YerDurumu {
  const n = d.bolumler.find((x) => x[0] === bolum)?.[1];
  return n ? { ...d, bolumler: d.bolumler.filter((x) => x[0] !== bolum), acik: [...d.acik, [an, n]] } : d;
}

function yurut(olaylar: readonly SayimOlayi[], cok: boolean, arsivler: readonly ArsivOlayi[]): YerDurumu | null {
  let d: YerDurumu | null = null;
  let secildi = false;
  let arsiv = 0;
  for (const o of olaylar) {
    for (; arsivler[arsiv]?.[1] < o.an; arsiv++) if (d) d = arsivle(d, arsivler[arsiv]);
    if (o.yerlesim) {
      const bolumler = o.yerlesim.filter((x) => x[1] > 0).map(([id, n]): [number, number, number] => [id, n, o.an]);
      const kitap = o.beklenen + o.fark;
      const adsiz = kitap - topla(bolumler.map((x) => x[1]));
      d = { kitap, bolumler, acik: adsiz ? [[o.an, adsiz]] : [] };
      continue;
    }
    if (!d && !o.bulunan) continue;
    const p: Pencere = { an: o.an, beklenen: o.beklenen - o.duzeltme, giris: o.giris, cikis: o.cikis };
    let once: YerDurumu = d ?? { kitap: null, bolumler: [], acik: [] };
    if (o.secili && !secildi) {
      once = { kitap: p.beklenen, bolumler: once.bolumler, acik: d ? acikHareketler(once, p).filter((x) => x[1] < 0) : [] };
      p.giris = p.cikis = 0;
      secildi = true;
    }
    const r = o.bulunan ? yerAdimi(once, p, o.bulunan, cok, o.sonradan) : { bolumler: once.bolumler, acik: acikHareketler(once, p) };
    d = { kitap: o.beklenen + o.fark, bolumler: r.bolumler, acik: r.acik };
  }
  return d && arsivler.slice(arsiv).reduce(arsivle, d);
}

/**
 * Seçilen sayımların toplamı ile kasanın defteri arasındaki fark: yazılan (`fark`, belirsizlikte en az) ve olabilecek en çok
 * (`enCok`). İkisi de bugünkü stoktan ve son sayımdan sonraki satıştan bağımsızdır; yeni toplam = kasanın o anki stoğu + fark.
 * Ürün seçilen hiçbir sayımda bulunmadıysa null: stoğu değişmez. `emin` değilse ürün onay ekranında listelenir.
 * `sonDuzeltme`: son sayımdan sonraki, sayımın yerine elle girilen düzeltme
 */
export function toplamaHesabi(olaylar: readonly SayimOlayi[], sonDuzeltme = 0, arsivler: readonly ArsivOlayi[] = []): { durum: YerDurumu; fark: number; enCok: number; emin: boolean } | null {
  if (!olaylar.some((o) => o.yerlesim || o.bulunan?.sayilan.some((x) => x[1] > 0))) return null;
  const az = yurut(olaylar, false, arsivler);
  const cok = yurut(olaylar, true, arsivler);
  if (!az || !cok) return null;
  const durum = { ...az, kitap: az.kitap! + sonDuzeltme };
  const fark = yerToplami(az) - durum.kitap;
  const enCok = yerToplami(cok) - durum.kitap;
  return { durum, fark, enCok, emin: fark === enCok && !olaylar.some((o) => o.supheli) };
}
