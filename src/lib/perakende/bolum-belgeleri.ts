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

/** Bölümlerin gezildikleri andaki kaydı ve yere giren mal. Sayımdan önce çıktığı bilinen mal kayıtlardan düşülmüştür */
interface YerBilgisi {
  sayilan: readonly GezilenBolum[];
  okutulmayan: readonly GezilenBolum[];
  /** Ürün kayıtlıdan çok bulundu */
  fazla: boolean;
  /** Gezilen bölümlerin kaydı; `adsizCikan`: sayımdan önce, bölümü yazılmadan çıkmış */
  kayitli: ReadonlyMap<number, number>;
  adsizCikan?: number;
  /** Yerin tamamında duran, aynı andaki; bölümlerin kaydı bundan çoksa fazlası çıkmıştır */
  yerde: number;
  /** Gezilmeyen bölümlerin kaydı */
  oteki?: number;
  /** Bölüm gezilirken Bölümsüz'de kayıtlı olan: o bölümde duruyor olabilir */
  bolumsuzde?: ReadonlyMap<number, number>;
  /** Yere giren mal belgeleri */
  girisler: readonly SayimMali[];
}

/**
 * `sor`: malın sayılanların içinde olup olmadığını yalnız onaylayan bilir. `once`: ürün bulunmadığı bölümden çıkmış, gezilirken
 * orada değildi (ya da daha önceki bir sayımın onayında öyle dendi). `sonra`: kasanın yaptığı doğrudur; sayılmayan bölümden çıkan,
 * bulunmadığı bölüme gelen mal. Başka bölüme yazılan gelen mal, ürün kayıtlıdan `fazla` bulunduysa sorulur: taşınmadan önce orada
 * sayılmış olabilir. Bulunmayan ürünün çıkışı ancak başka açıklaması yoksa sorulmadan öncedir (`bulunmayanCikisi`)
 */
export function malSorusu(m: SayimMali, g: YerBilgisi): "sor" | "once" | "sonra" {
  if (m.bilinen) return "once";
  if (sayilaniEtkiler(m, g.sayilan)) return "sor";
  if (m.adet > 0) return g.fazla && g.sayilan.some((x) => m.an > x.ilk) && adsizAdet(m) <= 0 && !m.bolumler.some(([id]) => g.sayilan.some((x) => x.id === id)) ? "sor" : "sonra";
  return bulunmayanCikisi(m, g);
}

/**
 * Ürünün gezilirken bulunmadığı bölümden çıkan mal: orada kayıtlı duran mal gezilmeden önce çıkmış olabilir, kaybolmuş da. Bölüm
 * gezildikten sonra o kadar mal geldiyse, sayılmayan yerde o kadar mal duruyorsa ya da bölümde o kadar mal kayıtlı değilse çıkan
 * başka mal olabilir, bilinmez. Sonradan gelen yetiyor ve gezilmeden çıkabilecek mal (Bölümsüz'deki dahil) hiç yoksa sonra çıkmıştır
 */
function bulunmayanCikisi(m: SayimMali, g: YerBilgisi): "sor" | "once" | "sonra" {
  const bulunmadi = g.okutulmayan.filter((x) => m.an > x.ilk);
  const adsiz = adsizAdet(m);
  /** Bölüm gezildikten sonra gelen, belgesi çıkışınkinden geç de olsa; `id` verilirse oraya konmuş olabilen. Sorulan geliş kesin değildir */
  const gelen = (ilk: number, id?: number) => {
    const l = g.girisler.flatMap((x) => {
      const n = id === undefined ? x.adet : adsizAdet(x) + topla(x.bolumler.map((y) => (y[0] === id ? y[1] : 0)));
      return x.bilinen || x.an <= ilk || !n ? [] : [{ n, soruldu: malSorusu(x, g) === "sor" }];
    });
    return { adet: topla(l.map((x) => x.n)), kesin: !l.some((x) => x.soruldu) };
  };
  const adli = m.bolumler.flatMap(([id, n]) => {
    const x = bulunmadi.find((y) => y.id === id);
    if (!x) return [];
    const [kayit, sonradan] = [g.kayitli.get(id) ?? 0, gelen(x.ilk, id)];
    return [sonradan.adet + n >= 0 ? (kayit || g.bolumsuzde?.get(id) || !sonradan.kesin ? "sor" : "sonra") : kayit + n >= 0 ? "once" : "sor"] as const;
  });
  const kayitli = Math.max(0, Math.min(g.yerde, topla([...g.kayitli.values()]) - (g.adsizCikan ?? 0)));
  /** Yerin geri kalanında (Bölümsüz dahil) durabilen: önceki çıkışların hangi bölümden olduğu yazılmamış olabilir */
  const disarida = Math.max(0, g.yerde - kayitli, Math.min(g.yerde, g.oteki ?? 0));
  if (adli.length) {
    // Bölümü yazılmayan kısım başka yerden, sayılan bölümde kalan da kayıp olabilir
    const kalan = kayitli + topla(m.bolumler.map((x) => x[1]));
    return adli.some((x) => x !== adli[0]) || (adsiz > 0 && kalan > 0 && disarida >= adsiz) ? "sor" : adli[0];
  }
  if (g.sayilan.length || adsiz <= 0 || !bulunmadi.length) return "sonra";
  const { adet: sonradan, kesin } = gelen(Math.min(...bulunmadi.map((x) => x.ilk)));
  if (kayitli) return disarida + sonradan >= adsiz ? "sor" : "once";
  if (!sonradan || disarida + sonradan < adsiz || (disarida >= adsiz && sonradan < adsiz)) return "once";
  return disarida || !kesin ? "sor" : "sonra";
}

export interface BelgeEtkisi {
  /** Hesaba yazılan alanlar; sayımdan önce sayılan, yanıtlanan ya da sorulmadan sonra gelen belge yoksa boş */
  hesap: Pick<BolumHesabi, "yanitlar" | "once" | "icinde" | "icindeKayitli" | "gecGelen">;
  /** Bölümlerin T'deki kaydı, sayımdan önce sayılan belgelerle */
  kayitli: Map<number, number>;
  /** Sayımdan önce sayılan belgeler: sayım sürerken olmuş hareket değildirler */
  haric: Set<number>;
  /** Önceki sayımdan bu yana girip çıkana eklenir (Mağaza) */
  giris: number;
  cikis: number;
  /** Sayımdan önce çıkmış, gezilen hiçbir bölümün defterinden düşmemiş adet: sayılan bölümlerin eksiği odur (depo) */
  bolumsuzCikan: number;
  /** Sayıldıktan sonra çıktığı söylenen adet: sayılan bölümden adıyla ya da bölümü yazılmadan */
  sonraCikan: number;
  /** Sonra çıkanın bir kısmı Bölümsüz'de duran maldı: kalan eksik sayılırsa iki kez düşerdi */
  kalandanCikti: boolean;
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
 * yer toplamı, en çok (satışı bilmez). `hepsi`: hesabın bildiği, sorulmayan belgelerle; yoksa `mallar`
 */
export function belgeEtkisi(mallar: readonly SayimMali[], g: { sayilan: readonly OkutulanBolum[]; okutulmayan: readonly GezilenBolum[]; kayitli: ReadonlyMap<number, number>; toplam: number; hepsi?: readonly SayimMali[] }, yazili: readonly BelgeYaniti[], an: number): BelgeEtkisi {
  const out: BelgeEtkisi = { hesap: {}, kayitli: new Map(g.kayitli), haric: new Set(), giris: 0, cikis: 0, bolumsuzCikan: 0, sonraCikan: 0, kalandanCikti: false, karisik: false, sorulan: [] };
  const fazla = topla(g.sayilan.map((x) => x.adet - Math.max(0, g.kayitli.get(x.id) ?? 0))) > 0;
  const yanitlar: BelgeYaniti[] = [];
  const gezilen = new Set([...g.sayilan, ...g.okutulmayan].map((x) => x.id));
  const girisler = (g.hepsi ?? mallar).filter((x) => x.adet > 0);
  const ilk = Math.min(...[...g.sayilan, ...g.okutulmayan].map((x) => x.ilk));
  const bolumde = (l: SayimMali["bolumler"], id: number) => topla(l.map((x) => (x[0] === id ? x[1] : 0)));
  /** Hesabın bildiği, `an`dan sonraki belgelerin toplamı: çıkarılınca o andaki hal kalır */
  const sonraki = (bas: number, n: (m: SayimMali) => number) => topla((g.hepsi ?? mallar).map((x) => (x.bekliyor || x.an > an || x.an <= bas ? 0 : n(x))));
  const oteki = topla([...g.kayitli].map(([id, n]) => (gezilen.has(id) ? 0 : Math.max(0, n))));
  /** Bölümün, `bas` anındaki kaydı */
  const kaydi = (id: number, bas: number) => Math.max(0, Math.max(0, g.kayitli.get(id) ?? 0) - sonraki(bas, (y) => bolumde(y.defter, id)) - (cikan.get(id) ?? 0));
  const yerde = (bas: number) => g.toplam - sonraki(bas, (y) => y.adet) - topla([...cikan.values()]);
  const kayitliBolumler = [...new Set([...g.kayitli.keys(), ...gezilen])];
  /** `bas` anında Bölümsüz'de kayıtlı olan */
  const bolumsuzKaydi = (bas: number) => Math.max(0, yerde(bas) - topla(kayitliBolumler.map((id) => kaydi(id, bas))));
  /** Sayımdan önce çıktığı bilinen adet, bölümüyle: sıradaki belge aynı malı bir daha açıklamaz */
  const cikan = new Map<number | null, number>();
  let [once, icinde, icindeKayitli, sonraGelen] = [0, 0, 0, 0];
  for (const m of mallar) {
    /** Kasanın beklediği de defter de belgeyi henüz bilmiyor */
    const bilinmiyor = m.an > an || !!m.bekliyor;
    const kayitli = new Map([...g.sayilan, ...g.okutulmayan].map((x) => [x.id, kaydi(x.id, x.ilk)]));
    const bolumsuzde = new Map(g.okutulmayan.map((x) => [x.id, bolumsuzKaydi(x.ilk)]));
    const bolumsuzBasta = bolumsuzKaydi(ilk);
    const soru = malSorusu(m, { ...g, fazla, kayitli, adsizCikan: cikan.get(null) ?? 0, yerde: yerde(ilk), oteki, bolumsuzde, girisler });
    /** Gelen mal gezildikten sonra işlendi ve sayılanların içinde değil */
    const sonraGeldi = () => {
      if (m.adet <= 0 || m.bilinen || (!bilinmiyor && m.an <= ilk)) return;
      out.hesap = { gecGelen: true };
      sonraGelen += m.adet;
    };
    if (soru === "sonra") sonraGeldi();
    if (soru === "sonra" || (m.bilinen && !bilinmiyor)) continue;
    if (soru === "sor") out.sorulan.push(m);
    // Sorulmadan yazılan yanıt onaylayanın değildir: belge sonradan sorulur olduysa yanıtı yoktur
    const y: BelgeYaniti | undefined = soru === "once" ? [m.belge, m.adet, m.adet > 0 ? 1 : 0, 1] : yazili.find(([id, adet, , kendi]) => id === m.belge && adet === m.adet && !kendi);
    if (!y) continue;
    yanitlar.push(y);
    const etkiler = sayilaniEtkiler(m, g.sayilan);
    if (y[2] === 1 && etkiler && m.bolumler.some(([id]) => g.okutulmayan.some((x) => x.id === id && m.an > x.ilk))) out.karisik = true;
    if (!sayimdanOnce(y)) {
      sonraGeldi();
      if (m.adet < 0) out.sonraCikan += adsizAdet(m) - topla(m.bolumler.map(([id, n]) => (g.sayilan.some((x) => x.id === id && m.an > x.ilk) ? n : 0)));
      continue;
    }
    out.haric.add(m.belge);
    if (m.adet < 0) for (const [id, n] of [...m.bolumler, [null, 0 - adsizAdet(m)] as const]) cikan.set(id, (cikan.get(id) ?? 0) - n);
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
    if (m.adet < 0) {
      const sayilmayandan = (l: SayimMali["bolumler"]) => topla(l.map(([id, n]) => (gezilen.has(id) ? 0 : -n)));
      const bolumsuzden = topla(m.defter.map((x) => x[1])) - m.adet;
      const adsizi = Math.max(0, Math.min(adsizAdet(m), bolumsuzden));
      // Defter çıkışı (kaydı yetmeyen bölümden adıyla çıkanı da) sayılmayan bölümden düştüyse de mal sayılan bölümdendi. Bölümsüz'den
      // düşen adlı mal orada kayıtlıysa kendisidir: öbür bölümün eksiğini açıklamaz
      out.bolumsuzCikan += Math.max(0, sayilmayandan(m.defter) - sayilmayandan(m.bolumler) + adsizi + Math.max(0, bolumsuzden - adsizi - bolumsuzBasta));
    }
    // Okutulduğu bölüme yazılan mal o bölümün kaydındadır; yazılmayanı ve başka bölüme yazılanı sayılanlar taşır
    else if (etkiler) icinde += adsizAdet(m);
    else {
      icinde += m.adet;
      icindeKayitli += m.adet;
    }
  }
  // Çıkan, sayılandan ve sonradan gelenden çoksa gerisi Bölümsüz'de duran maldı
  out.kalandanCikti = out.sonraCikan > topla(g.sayilan.map((x) => x.adet)) + sonraGelen;
  if (yanitlar.length) out.hesap = { ...out.hesap, yanitlar, once, ...(icinde ? { icinde } : {}), ...(icindeKayitli ? { icindeKayitli } : {}) };
  return out;
}

/**
 * Bölümü yazılmadan, sayımdan önce çıkan mal sayılan bölümlerin eksiğidir: Bölümsüz'den de düşülürse iki kez düşerdi. Gerisi önce
 * sayılanların içinde denen gelen maldır (gelmiş, sayılmadan yine çıkmış), sonra Bölümsüz'dendir
 */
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
  const { icinde = 0, icindeKayitli = 0 } = h;
  return { ...h, adli: h.adli - (cikan - kalan), bolumler, ...(icinde ? { icinde: Math.max(icindeKayitli, icinde - kalan) } : {}) };
}

/**
 * Satırın hesabı, ürünün belgeleri ve yanıtlarıyla (`beklenen` null döner). Mağaza'da (`yer`) belge bölüm söylemez, hesaptaki
 * hareket de belgelerden bilinir; depoda uygulanmış hareketler `hareketler`'dedir
 */
export function belgeliHesap(g: Parameters<typeof bolumHesabiKur>[0] & { yer?: YerGirdisi }, mallar: readonly SayimMali[], yazili: readonly BelgeYaniti[] = []): { hesap: BolumHesabi; etki: BelgeEtkisi } {
  const { yer, ...girdi } = g;
  // Mağaza'nın hesabı ilk okutmada kurulur: ondan önceki belge kasanın beklediğindedir
  const toplam = !yer ? g.belgeToplami : yer.durum.kitap === null ? Infinity : yer.durum.kitap + yer.giris - yer.cikis;
  const etki = belgeEtkisi(yer ? mallar.filter((m) => m.an > g.an) : mallar, { ...girdi, toplam, hepsi: mallar }, yazili, g.an);
  const kur = bolumHesabiKur({ ...girdi, kayitli: etki.kayitli, hareketler: girdi.hareketler.filter((x) => x.belge === undefined || !etki.haric.has(x.belge)) });
  if (!yer) return { hesap: { ...eksigiAcikla({ ...kur, ...etki.hesap }, etki.bolumsuzCikan), ...(etki.karisik ? { adsiz: true } : {}), ...(etki.kalandanCikti ? { adsizBastan: true } : {}) }, etki };
  const son = Math.max(g.an, ...(kur.bolumler.some((x) => x.sayilan === null) ? [g.bitti] : g.sayilan.map((x) => x.ilk)));
  const oldu = (bas: number, bitis: number) => mallar.some((m) => !m.bekliyor && !m.bilinen && !etki.haric.has(m.belge) && m.an > bas && m.an <= bitis);
  return {
    hesap: { ...kur, adsiz: oldu(g.an, son), adsizBastan: etki.kalandanCikti || oldu(g.sayimBasi, Math.max(g.bitti, g.an)), ...etki.hesap, yer: { ...yer, giris: yer.giris + etki.giris, cikis: yer.cikis + etki.cikis } },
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
