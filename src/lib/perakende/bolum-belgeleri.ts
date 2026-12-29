/**
 * Bölüm sayımında ürün okutulduktan sonra tamamlanan mal belgesi (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge): hangisi
 * sorulur, yanıtı satırın hesabını (./bolum-sayimi.ts) nasıl değiştirir. Soru ve yanıtın biçimi ./sayim-belgeleri.ts'te, düz sayımla
 * ortaktır. Sayımdan önce sayılan belge zamanında tamamlanmış gibidir: kasanın beklediğine ve bölümlerin kaydına baştan katılır.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil. Okuyan ve yazan src/server/perakende/bolum-sayimi.ts
 */
import { bolumHesabiKur, bolumSonucu, type BolumHesabi } from "./bolum-sayimi";
import { sayimdanOnce, type BelgeYaniti, type SonrakiSatir } from "./sayim-belgeleri";
import type { YerGirdisi } from "./yer-toplami";

/** Sayılan yere giren (artı) ya da oradan çıkan (eksi) mal belgesinin bir ürünü */
export interface SayimMali {
  belge: number;
  tur: SonrakiSatir["tur"];
  /** Belgenin tamamlandığı an (ms) */
  an: number;
  adet: number;
  /** Adıyla yazılan bölümler, işaretli; Mağaza'nın belgesinde bölüm yoktur */
  bolumler: readonly (readonly [bolumId: number, miktar: number])[];
  /** Bölüm defterindeki satırları; kasanın uygulamadığı belgede `bolumler` */
  defter: readonly (readonly [bolumId: number, miktar: number])[];
  /** Kasa belgeyi henüz uygulamadı */
  bekliyor?: true;
  /** Daha önce uygulanmış bir sayımın onayında önce sayıldı: ondan sonraki sayımdan da öncedir */
  bilinen?: true;
}

interface GezilenBolum {
  id: number;
  /** Ürünün bölümdeki ilk okutması; okutulmadıysa bölümün gezilmeye başlandığı an */
  ilk: number;
}

const topla = (l: readonly number[]) => l.reduce((a, n) => a + n, 0);
/** Belgenin bölümü yazılmamış adedi (artı) */
const adsizAdet = (m: SayimMali) => Math.abs(m.adet) - topla(m.bolumler.map((x) => Math.abs(x[1])));

/** Belge, ürünün okutulduğu bir bölümün malını o okutmadan sonra değiştirmiş görünüyor */
function sayilaniEtkiler(m: SayimMali, sayilan: readonly GezilenBolum[]): boolean {
  if (sayilan.some((x) => m.an > x.ilk && m.bolumler.some(([id]) => id === x.id))) return true;
  return adsizAdet(m) > 0 && sayilan.some((x) => m.an > x.ilk);
}

/**
 * `sor`: malın sayılanların içinde olup olmadığını yalnız onaylayan bilir. `once`: ürün bulunmadığı bölümden çıkmış, gezilirken
 * orada değildi (ya da daha önceki bir sayımın onayında öyle dendi). `sonra`: kasanın yaptığı doğrudur; sayılmayan bölümden çıkan,
 * bulunmadığı bölüme gelen mal. Başka bölüme yazılan gelen mal, ürün kayıtlıdan `fazla` bulunduysa sorulur: taşınmadan önce orada
 * sayılmış olabilir. Bulunmayan ürünün bölümü yazılmamış çıkışı sayılmayan yerden de olabiliyorsa sorulur: sayılan bölümde
 * `kayitli` duran mal çıkmamış, kaybolmuş olabilir. `disarida`: çıkıştan önce yerin geri kalanında (Bölümsüz dahil) duran
 */
export function malSorusu(m: SayimMali, g: { sayilan: readonly GezilenBolum[]; okutulmayan: readonly GezilenBolum[]; fazla: boolean; kayitli: number; disarida: number }): "sor" | "once" | "sonra" {
  if (m.bilinen) return "once";
  if (sayilaniEtkiler(m, g.sayilan)) return "sor";
  if (m.adet > 0) return g.fazla && g.sayilan.some((x) => m.an > x.ilk) && adsizAdet(m) <= 0 && !m.bolumler.some(([id]) => g.sayilan.some((x) => x.id === id)) ? "sor" : "sonra";
  const bulunmadi = g.okutulmayan.filter((x) => m.an > x.ilk);
  if (m.bolumler.some(([id]) => bulunmadi.some((x) => x.id === id))) return "once";
  if (g.sayilan.length || adsizAdet(m) <= 0 || !bulunmadi.length) return "sonra";
  return g.kayitli > 0 && g.disarida >= adsizAdet(m) ? "sor" : "once";
}

export interface BelgeEtkisi {
  /** Hesaba yazılan alanlar; sayımdan önce sayılan ya da yanıtlanan belge yoksa boş */
  hesap: Pick<BolumHesabi, "yanitlar" | "once" | "icinde" | "icindeKayitli">;
  /** Bölümlerin T'deki kaydı, sayımdan önce sayılan belgelerle */
  kayitli: Map<number, number>;
  /** Sayımdan önce sayılan belgeler: sayım sürerken olmuş hareket değildirler */
  haric: Set<number>;
  /** Önceki sayımdan bu yana girip çıkana eklenir (Mağaza) */
  giris: number;
  cikis: number;
  /** Sayımdan önce çıkmış, hiçbir bölümün defterinden düşmemiş adet: sayılan bölümlerin eksiği odur (depo) */
  bolumsuzCikan: number;
  /** Sayımdan sonra ya da sayılmayan yerden, bölümü yazılmadan çıktığı söylenen adet */
  sonraCikan: number;
  /** Tek yanıt belgenin bütün bölümlerine uymuyor: ürünün bir kısmı bulunmadığı bölüme yazılmış. Fark çıkarsa ürün baştan sayılır */
  karisik: boolean;
  /** Sayımdan önce sayılan ama kasanın henüz uygulamadığı belge: uygulamazsa sayılan adet kasada tutmaz */
  bekleyen?: number;
  /** Sorulan belgeler */
  sorulan: SayimMali[];
}

type OkutulanBolum = GezilenBolum & { adet: number };

/**
 * Ürünün belgelerinin hesaba etkisi. `an`: hesabın anı (T); kasanın T'de beklediği, ondan önce uygulanmış belgeyi zaten içerir.
 * `yazili`: satırda duran yanıtlar; belgesi kalkan, adedi değişen ya da artık sorulmayan yanıt düşer. `toplam`: panelin T'de bildiği
 * yer toplamı, en çok (satışı bilmez)
 */
export function belgeEtkisi(mallar: readonly SayimMali[], g: { sayilan: readonly OkutulanBolum[]; okutulmayan: readonly GezilenBolum[]; kayitli: ReadonlyMap<number, number>; toplam: number }, yazili: readonly BelgeYaniti[], an: number): BelgeEtkisi {
  const out: BelgeEtkisi = { hesap: {}, kayitli: new Map(g.kayitli), haric: new Set(), giris: 0, cikis: 0, bolumsuzCikan: 0, sonraCikan: 0, karisik: false, sorulan: [] };
  const fazla = topla(g.sayilan.map((x) => x.adet - Math.max(0, g.kayitli.get(x.id) ?? 0))) > 0;
  const yanitlar: BelgeYaniti[] = [];
  let [once, icinde, icindeKayitli] = [0, 0, 0];
  for (const m of mallar) {
    /** Kasanın beklediği de defter de belgeyi henüz bilmiyor */
    const bilinmiyor = m.an > an || !!m.bekliyor;
    // Bilinen belge toplamdan ve defterden düşmüştür: çıkıştan önceki haline getirilir
    const dusen = (id: number) => (bilinmiyor ? 0 : topla(m.defter.map((x) => (x[0] === id ? x[1] : 0))));
    const kayitli = topla([...g.sayilan, ...g.okutulmayan].map((x) => Math.max(0, g.kayitli.get(x.id) ?? 0) - dusen(x.id)));
    const soru = malSorusu(m, { ...g, fazla, kayitli, disarida: g.toplam - (bilinmiyor ? 0 : m.adet) - kayitli });
    if (soru === "sonra" || (m.bilinen && !bilinmiyor)) continue;
    if (soru === "sor") out.sorulan.push(m);
    const y: BelgeYaniti | undefined = soru === "once" ? [m.belge, m.adet, m.adet > 0 ? 1 : 0] : yazili.find(([id, adet]) => id === m.belge && adet === m.adet);
    if (!y) continue;
    yanitlar.push([y[0], y[1], y[2]]);
    const etkiler = sayilaniEtkiler(m, g.sayilan);
    if (y[2] === 1 && etkiler && m.bolumler.some(([id]) => g.okutulmayan.some((x) => x.id === id && m.an > x.ilk))) out.karisik = true;
    if (!sayimdanOnce(y)) {
      if (bilinmiyor && m.adet < 0) out.sonraCikan += adsizAdet(m);
      continue;
    }
    out.haric.add(m.belge);
    if (m.bekliyor) out.bekleyen ??= m.belge;
    if (bilinmiyor) {
      once += m.adet;
      for (const [id, n] of m.defter) out.kayitli.set(id, Math.max(0, (out.kayitli.get(id) ?? 0) + n));
      if (!m.bilinen) {
        out.giris += Math.max(0, m.adet);
        out.cikis += Math.max(0, 0 - m.adet);
      }
    }
    if (m.bilinen) continue;
    if (m.adet < 0) out.bolumsuzCikan += Math.max(0, adsizAdet(m) - topla(m.defter.map(([id, n]) => Math.max(0, topla(m.bolumler.map((x) => (x[0] === id ? x[1] : 0))) - n))));
    // Okutulduğu bölüme yazılan mal o bölümün kaydındadır; yazılmayanı ve başka bölüme yazılanı sayılanlar taşır
    else if (etkiler) icinde += adsizAdet(m);
    else {
      icinde += m.adet;
      icindeKayitli += m.adet;
    }
  }
  if (yanitlar.length) out.hesap = { yanitlar, once, ...(icinde ? { icinde } : {}), ...(icindeKayitli ? { icindeKayitli } : {}) };
  return out;
}

/** Bölümü yazılmadan, sayımdan önce çıkan mal sayılan bölümlerin eksiğidir: Bölümsüz'den de düşülürse iki kez düşerdi. Gerisi Bölümsüz'dendir */
function eksigiAcikla(h: BolumHesabi, cikan: number): BolumHesabi {
  let kalan = cikan;
  if (!kalan) return h;
  const eksik = new Map<number, number>();
  for (const x of [...h.bolumler].sort((a, b) => Number(a.sayilan !== null) - Number(b.sayilan !== null))) {
    const n = Math.min(kalan, Math.max(0, x.kayitli - x.mal));
    eksik.set(x.id, n);
    kalan -= n;
  }
  const bolumler = h.bolumler.map((x) => ({ ...x, kayitli: x.kayitli - eksik.get(x.id)!, ...(eksik.get(x.id) ? { cikan: eksik.get(x.id)! } : {}) }));
  return { ...h, adli: h.adli - (cikan - kalan), bolumler };
}

/**
 * Satırın hesabı, ürünün belgeleri ve yanıtlarıyla (`beklenen` null döner). Mağaza'da (`yer`) belge bölüm söylemez, hesaptaki
 * hareket de belgelerden bilinir; depoda uygulanmış hareketler `hareketler`'dedir
 */
export function belgeliHesap(g: Parameters<typeof bolumHesabiKur>[0] & { yer?: YerGirdisi }, mallar: readonly SayimMali[], yazili: readonly BelgeYaniti[] = []): { hesap: BolumHesabi; etki: BelgeEtkisi } {
  const { yer, ...girdi } = g;
  // Mağaza'nın hesabı ilk okutmada kurulur: ondan önceki belge kasanın beklediğindedir
  const toplam = !yer ? g.belgeToplami : yer.durum.kitap === null ? Infinity : yer.durum.kitap + yer.giris - yer.cikis;
  const etki = belgeEtkisi(yer ? mallar.filter((m) => m.an > g.an) : mallar, { ...girdi, toplam }, yazili, g.an);
  const kur = bolumHesabiKur({ ...girdi, kayitli: etki.kayitli, hareketler: girdi.hareketler.filter((x) => x.belge === undefined || !etki.haric.has(x.belge)) });
  // Sayılandan çoğu çıktıysa Bölümsüz'de duran da çıkmıştır: kalan eksik sayılırsa iki kez düşerdi
  const kalandanCikti = etki.sonraCikan > topla(g.sayilan.map((x) => x.adet));
  if (!yer) return { hesap: { ...eksigiAcikla(kur, etki.bolumsuzCikan), ...(etki.karisik ? { adsiz: true } : {}), ...(kalandanCikti ? { adsizBastan: true } : {}), ...etki.hesap }, etki };
  const son = Math.max(g.an, ...(kur.bolumler.some((x) => x.sayilan === null) ? [g.bitti] : g.sayilan.map((x) => x.ilk)));
  const oldu = (bas: number, bitis: number) => mallar.some((m) => !m.bekliyor && !m.bilinen && !etki.haric.has(m.belge) && m.an > bas && m.an <= bitis);
  return {
    hesap: { ...kur, adsiz: oldu(g.an, son), adsizBastan: kalandanCikti || oldu(g.sayimBasi, Math.max(g.bitti, g.an)), ...etki.hesap, yer: { ...yer, giris: yer.giris + etki.giris, cikis: yer.cikis + etki.cikis } },
    etki,
  };
}

/**
 * Onaydan sonra yerde kalacak adet: kasa sayımı kendi anına yazar, sonraki belgeler üstüne işler. Bulunmayan mal düşülür (onaylayan
 * onu ayrıca yanıtlar). Null: ürün baştan sayılmalı
 */
export function yerdeKalan(h: BolumHesabi, mallar: readonly SayimMali[], tamami: boolean): number | null {
  const r = bolumSonucu(h, { bulunamayan: "sifirla", kalan: tamami ? "eksik" : null });
  return r.durum === "tamam" ? h.beklenen! + r.fark + topla(mallar.flatMap((m) => (m.an > h.an || m.bekliyor ? [m.adet] : []))) : null;
}
