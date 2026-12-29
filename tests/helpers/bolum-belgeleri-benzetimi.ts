/**
 * Bölüm sayımında geç tamamlanan belgenin rastgele benzetimi (src/lib/perakende/bolum-belgeleri.ts): malın gerçek hareketi, belgesi ve
 * sayım ayrı ayrı yürür, onaylayan her soruyu doğru yanıtlar; kasada kalacak adet raftakiyle karşılaştırılır. Tek ürün, saf.
 *
 * Kuralı yazan testten (tests/bolum-sayimi-belgeleri.test.ts) bağımsız kuruldu: Bölümsüz'de kayıtlı duran, sayım sürerken geç işlenen,
 * kısmen adıyla yazılan ve kasada satılan mal da buradadır.
 */
import { belgeliHesap, type SayimMali } from "../../src/lib/perakende/bolum-belgeleri";
import { bolumSonucu, sayimAni } from "../../src/lib/perakende/bolum-sayimi";
import { belgeBolumHareketleri } from "../../src/lib/perakende/depo-bolumu";
import type { BelgeYaniti } from "../../src/lib/perakende/sayim-belgeleri";

const topla = (l: readonly number[]) => l.reduce((a, n) => a + n, 0);
export const BITTI = 60;

interface Hareket {
  /** Malın yer değiştirdiği an */
  t: number;
  /** Belgenin tamamlandığı an */
  belgeAn: number;
  bolum: number;
  adet: number;
  /** Belgede bölümü yazılan adet, işaretli */
  adli: number;
}
export interface BelgeDunyasi {
  magaza: boolean;
  /** Bölümlerin kaydı; `ek`: bölümde duran, kaydı Bölümsüz'de olan */
  kayit: Map<number, number>;
  ek: Map<number, number>;
  /** Sayılan bölümler ve gezildikleri an */
  sayim: Map<number, number>;
  kayip: Map<number, number>;
  satis: [t: number, bolum: number][];
  mal: Hareket[];
}
/** `mal`: [hareket, belge, bölüm, adet, bölümü yazıldı mı] */
export function dunya(g: { magaza?: boolean; kayit: Record<number, number>; ek?: Record<number, number>; kayip?: Record<number, number>; sayim: [bolum: number, an: number][]; satis?: [t: number, bolum: number][]; mal: [t: number, belgeAn: number, bolum: number, adet: number, adli?: boolean][] }): BelgeDunyasi {
  const oku = (x: Record<number, number> = {}) => new Map(Object.keys(g.kayit).map((id) => [Number(id), x[Number(id)] ?? 0]));
  return { magaza: !!g.magaza, kayit: oku(g.kayit), ek: oku(g.ek), sayim: new Map(g.sayim), kayip: oku(g.kayip), satis: g.satis ?? [], mal: g.mal.map(([t, belgeAn, bolum, adet, adli]) => ({ t, belgeAn, bolum, adet, adli: adli ? adet : 0 })) };
}

/** Raflarda olan; null: böyle bir dünya olamaz (olmayan mal çıkmış) */
function raflar(d: BelgeDunyasi): { okunan: Map<number, number>; gercek: number } | null {
  const raf = new Map([...d.kayit].map(([id, n]) => [id, n + d.ek.get(id)! - d.kayip.get(id)!]));
  const okunan = new Map<number, number>();
  const degis = (id: number, n: number) => () => raf.set(id, raf.get(id)! + n);
  const olaylar = [
    ...d.satis.map(([t, id]) => ({ t, sira: 0, yap: degis(id, -1) })),
    ...d.mal.map((x) => ({ t: x.t, sira: 1, yap: degis(x.bolum, x.adet) })),
    ...[...d.sayim].map(([id, t]) => ({ t, sira: 2, yap: () => okunan.set(id, raf.get(id)!) })),
  ].sort((a, b) => a.t - b.t || a.sira - b.sira);
  for (const x of olaylar) {
    x.yap();
    if ([...raf.values()].some((n) => n < 0)) return null;
  }
  return { okunan, gercek: topla([...raf.values()]) };
}

export interface BenzetimSonucu {
  gercek: number;
  /** Onaydan sonra kasada kalacak; null: ürün baştan sayılır */
  kalan: number | null;
  /** Bölümsüz'de görünen fazlalık */
  bolumsuz: number;
  sorulan: number[];
  /** Hesabın anı */
  an: number;
}
export function belgeleriDene(d: BelgeDunyasi): BenzetimSonucu | null {
  const raf = raflar(d);
  if (!raf) return null;
  const { okunan, gercek } = raf;
  const bolumsuz = topla([...d.ek.values()]);
  const kasaBasi = topla([...d.kayit.values()]) + bolumsuz;
  let kasa = kasaBasi;
  const defter = new Map(d.kayit);
  const kayitlar = [{ an: -1, kasa, defter: new Map(defter) }];
  const mallar: SayimMali[] = [];
  const isle = (x: Hareket, belge: number) => {
    kasa += x.adet;
    const adsiz = Math.abs(x.adet - x.adli);
    const ortak = { an: new Date(x.belgeAn), urunler: [1], okutmalar: [...(x.adli ? [{ urunId: 1, bolumId: x.bolum, adet: Math.abs(x.adli) }] : []), ...(adsiz ? [{ urunId: 1, bolumId: null, adet: adsiz }] : [])] };
    const yazilan = d.magaza ? [] : x.adet > 0 ? belgeBolumHareketleri({ yon: "giris", ...ortak }) : belgeBolumHareketleri({ yon: "cikis", ...ortak, stok: [...defter].map(([bolumId, simdi]) => ({ bolumId, urunId: 1, simdi })), bakiye: new Map([[1, kasa]]) });
    for (const y of yazilan) defter.set(y.bolumId, defter.get(y.bolumId)! + y.miktar);
    mallar.push({ belge, tur: x.adet > 0 ? "mal_kabul" : "transfer", an: x.belgeAn, adet: x.adet, bolumler: x.adli && !d.magaza ? [[x.bolum, x.adli]] : [], defter: yazilan.map((y) => [y.bolumId, y.miktar] as const) });
  };
  for (const x of [...d.satis.map(([an]) => ({ an, yap: () => void kasa-- })), ...d.mal.map((x, i) => ({ an: x.belgeAn, yap: () => isle(x, 100 + i) }))].sort((a, b) => a.an - b.an)) {
    x.yap();
    kayitlar.push({ an: x.an, kasa, defter: new Map(defter) });
  }
  const oAnki = (t: number) => kayitlar.filter((x) => x.an <= t).at(-1)!;
  const bolumler = [...d.sayim].sort((a, b) => a[0] - b[0]);
  const sayilan = bolumler.flatMap(([id, ilk]) => (okunan.get(id) ? [{ id, ilk, adet: okunan.get(id)! }] : []));
  const okutulmayan = bolumler.flatMap(([id, ilk]) => (okunan.get(id) ? [] : [{ id, ilk, kayitli: Math.max(0, d.magaza ? d.kayit.get(id)! : oAnki(BITTI).defter.get(id)!) }]));
  const sayimBasi = Math.min(...d.sayim.values());
  const belgeler = mallar.filter((m) => m.an > sayimBasi);
  const hareketler = d.magaza ? [] : belgeler.map((m) => ({ belge: m.belge, an: m.an, toplam: m.adet, bolumler: m.bolumler, defter: m.defter }));
  const an = d.magaza ? Math.min(BITTI, ...sayilan.map((x) => x.ilk)) : sayimAni({ bitti: BITTI, sayilan, okutulmayan, hareketler });
  const son = Math.max(an, ...(okutulmayan.length ? [BITTI] : sayilan.map((x) => x.ilk)));
  const surerken = (t: number) => t > an && t <= son;
  const tamami = d.sayim.size === d.kayit.size;
  const once = mallar.filter((m) => m.an <= an);
  const yer = d.magaza
    ? {
        durum: { kitap: kasaBasi, bolumler: [...d.kayit].filter((x) => x[1]).map(([id, n]): [number, number, number] => [id, n, -100]), acik: bolumsuz ? [[-90, bolumsuz] as [number, number]] : [] },
        giris: topla(once.map((m) => Math.max(0, m.adet))),
        cikis: topla(once.map((m) => Math.max(0, 0 - m.adet))),
        gezildi: tamami ? an : Math.min(an, -50),
        ...(d.sayim.size > 1 && (d.satis.some(([t]) => surerken(t)) || belgeler.some((m) => surerken(m.an))) ? { hareket: true as const } : {}),
      }
    : undefined;
  const { kasa: beklenen, defter: kayit } = oAnki(an);
  const kayitli = new Map([...(d.magaza ? d.kayit : kayit)].filter((x) => x[1] !== 0));
  const kur = (y: readonly BelgeYaniti[]) => belgeliHesap({ an, sayimBasi, bitti: BITTI, sayilan, okutulmayan, kayitli, hareketler, belgeToplami: d.magaza ? 0 : beklenen, yer }, belgeler, y);
  // Sorular tek tek, doğru yanıtlanır: mal sayılan bir bölümdeydi ve o bölüm gezilmeden önce yer değiştirdi mi
  const sorulan: number[] = [];
  let r = kur([]);
  for (;;) {
    const m = r.etki.sorulan.find((x) => !r.hesap.yanitlar?.some((y) => y[0] === x.belge));
    if (!m) break;
    if (sorulan.includes(m.belge)) throw new Error(`bitmeyen soru: ${m.belge}`);
    const { t, bolum } = d.mal[m.belge - 100];
    sorulan.push(m.belge);
    r = kur([...(r.hesap.yanitlar ?? []), [m.belge, m.adet, m.adet > 0 === t < (d.sayim.get(bolum) ?? 0) ? 1 : 0]]);
  }
  const hesap = { ...r.hesap, beklenen };
  const sonuc = (kalan: "eksik" | null) => bolumSonucu(hesap, { bulunamayan: "sifirla", kalan });
  const ilk = sonuc(null);
  const s = ilk.eksikSorulur && tamami ? sonuc("eksik") : ilk;
  const ustune = topla(belgeler.map((m) => (m.an > an ? m.adet : 0))) - d.satis.filter(([t]) => t > an).length;
  return { gercek, kalan: s.durum === "tamam" ? beklenen + s.fark + ustune : null, bolumsuz: s.bolumsuzSonra, sorulan, an };
}

/** Kayıpsız depo: malın hepsi yerindedir, yalnız belgeler geç kalır */
export function rastgeleDepo(r: () => number): BelgeDunyasi {
  const zar = (n: number) => Math.floor(r() * n);
  const bolumler = Array.from({ length: 1 + zar(4) }, (_, k) => k + 1);
  const sayim = [...bolumler].sort(() => r() - 0.5).slice(0, 1 + zar(bolumler.length));
  const anlar = new Set<number>();
  const mal = Array.from({ length: 1 + zar(4) }, (): Hareket => {
    const t = [3, 8, 12, 15, 22, 25, 32, 38, 45, 65, 70, 75][zar(12)] + zar(4) / 8;
    let belgeAn = zar(2) ? t + 0.05 : Math.max(t + 0.05, [18, 28, 42, 50, 62, 80, 85, 90][zar(8)] + zar(8) / 10);
    while (anlar.has(belgeAn)) belgeAn += 0.01;
    anlar.add(belgeAn);
    const adet = (zar(2) ? 1 : -1) * (1 + zar(6));
    return { t, belgeAn, bolum: 1 + zar(bolumler.length), adet, adli: zar(2) ? adet : 0 };
  });
  return { magaza: false, kayit: new Map(bolumler.map((id) => [id, zar(3) ? 1 + zar(7) : 0])), ek: new Map(bolumler.map((id) => [id, zar(3) ? 0 : 1 + zar(4)])), sayim: new Map(sayim.map((id, i) => [id, 10.01 + 10 * i + zar(7)])), kayip: new Map(bolumler.map((id) => [id, 0])), satis: [], mal };
}
