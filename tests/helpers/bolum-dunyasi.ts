// Bölüm sayımının gerçeğe karşı sınanması (docs/MAGAZA-STOK.md › Bölüm sayımı): bir üründe raflarda gerçekten duran mal, kasanın
// defteri ve panelin bölüm defteri ayrı ayrı yürür. Senaryo tohumla kurulur ve iki yerde oynar: burada saf kurallarla
// (tests/bolum-sayimi.test.ts), tests/bolum-sayimi-db.test.ts'te gerçek eylemler ve veritabanıyla. "Bölümler + Bölümsüz = toplam"
// yanlış toplamı bulamaz; sonuç gerçek malla karşılaştırılır.

import { bolumHesabiKur, bolumSonucu, bolumUygula, sayimAni, arananBolumler, type BolumHesabi, type BulunamayanCevabi, type BolumSonucu, type KalanCevabi, type UrunHareketi } from "../../src/lib/perakende/bolum-sayimi";
import { belgeBolumHareketleri } from "../../src/lib/perakende/depo-bolumu";

export const URUN = 1;

/** Tohumlu rastgele (mulberry32) */
export function rastgele(tohum: number) {
  let a = tohum >>> 0;
  const sayi = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { sayi, tam: (n: number) => Math.floor(sayi() * n), olur: (p: number) => sayi() < p, sec: <T>(l: readonly T[]): T => l[Math.floor(sayi() * l.length)] };
}
export type Rastgele = ReturnType<typeof rastgele>;

/** Depoya giren (artı) ya da çıkan (eksi) belge: `bolum` belgede söylenen bölüm (null: söylenmedi), `raf` malın gerçekten gittiği ya da alındığı yer */
export interface MalOlayi {
  an: number;
  adet: number;
  bolum: number | null;
}
interface PanelBelgesi extends MalOlayi {
  id: number;
  uygulandi: boolean;
}
export interface Okutma {
  bolum: number;
  adet: number;
  an: number;
}
export interface SayimGirdisi {
  bolumler: readonly number[];
  /** Bölümün gezilmeye başlandığı an (ilk okutma); boş ilan edilen bölümde yok */
  gezildi: ReadonlyMap<number, number>;
  okutmalar: readonly Okutma[];
  bitti: number;
}

/** Tek ürünlü depo: kasanın defteri, panelin bölüm defteri ve belgeler. Mal kabul ve çıkış onay anıyla, sayım t* ile yazılır */
export class SafDepo {
  kasa: { an: number; adet: number }[] = [];
  defter: { bolum: number; an: number; adet: number; belge: number }[] = [];
  belgeler: PanelBelgesi[] = [];
  /** Uygulanmış bölüm sayımları: sonraki uygulamada hareket olarak görünür */
  sayimlar: { id: number; an: number; fark: number; bolumler: [number, number][] }[] = [];
  /** Satırın sayımı: bölümleri belgededir, hesapta yalnız ürünün kaydı ya da malı olanlar */
  private static girenler = new WeakMap<BolumHesabi, readonly number[]>();
  private sira = 0;
  constructor(readonly bolumler: readonly number[]) {}

  baslangic(bolumler: ReadonlyMap<number, number>, bolumsuz: number, an = 0) {
    for (const [bolum, adet] of bolumler) if (adet) this.defter.push({ bolum, an, adet, belge: 0 });
    this.kasa.push({ an, adet: bolumsuz + [...bolumler.values()].reduce((a, b) => a + b, 0) });
  }
  toplam(t = Infinity) {
    return this.kasa.reduce((a, m) => (m.an <= t ? a + m.adet : a), 0);
  }
  kayitli(bolum: number, t = Infinity) {
    return this.defter.reduce((a, m) => (m.bolum === bolum && m.an <= t ? a + m.adet : a), 0);
  }
  bolumsuz() {
    return this.bolumler.reduce((a, b) => a - this.kayitli(b), this.toplam());
  }
  /** Belge tamamlanır; `uygula` ile kasada ve panelde işlenir */
  belge(x: MalOlayi): number {
    this.belgeler.push({ ...x, id: ++this.sira, uygulandi: false });
    return this.sira;
  }
  uygula(id: number) {
    const b = this.belgeler.find((x) => x.id === id)!;
    if (b.uygulandi) return;
    b.uygulandi = true;
    this.kasa.push({ an: b.an, adet: b.adet });
    const okutmalar = [{ urunId: URUN, adet: Math.abs(b.adet), bolumId: b.bolum }];
    const an = new Date(b.an);
    const h =
      b.adet > 0
        ? belgeBolumHareketleri({ yon: "giris", an, urunler: [URUN], okutmalar })
        : belgeBolumHareketleri({
            yon: "cikis",
            an,
            urunler: [URUN],
            okutmalar,
            stok: this.bolumler.map((bolumId) => ({ bolumId, urunId: URUN, simdi: this.kayitli(bolumId) })).filter((x) => x.simdi !== 0),
            bakiye: new Map([[URUN, this.toplam()]]),
          });
    for (const x of h) this.defter.push({ bolum: x.bolumId, an: b.an, adet: x.miktar, belge: id });
  }
  hepsiniUygula() {
    for (const b of [...this.belgeler].sort((x, y) => x.an - y.an || x.id - y.id)) this.uygula(b.id);
  }
  /** Aynı andan ayrı yürüyecek eş depo */
  kopya(): SafDepo {
    const d = new SafDepo(this.bolumler);
    d.kasa = [...this.kasa];
    d.defter = [...this.defter];
    d.belgeler = this.belgeler.map((b) => ({ ...b }));
    d.sayimlar = [...this.sayimlar];
    d.sira = this.sira;
    return d;
  }
  /** Panelin gördüğü hareketler: yalnız uygulanmış belgeler */
  hareketler(): UrunHareketi[] {
    const defter = (id: number) => this.defter.filter((d) => d.belge === id).map((d): [number, number] => [d.bolum, d.adet]);
    return [
      ...this.belgeler.filter((b) => b.uygulandi).map((b) => ({ id: b.id, an: b.an, toplam: b.adet, bolumler: b.bolum === null ? [] : [[b.bolum, b.adet] as [number, number]], defter: defter(b.id) })),
      ...this.sayimlar.map((x) => ({ id: x.id, an: x.an, toplam: x.fark, bolumler: [], defter: defter(x.id), sayilan: x.bolumler })),
    ].sort((x, y) => x.an - y.an || x.id - y.id);
  }
  /** Bitir ve kasanın yanıtı: satırın saklanan hesabı; ürün sayıma girmiyorsa null */
  say(g: SayimGirdisi, tamami = false): BolumHesabi | null {
    const sayilan = g.bolumler.flatMap((id) => {
      const l = g.okutmalar.filter((o) => o.bolum === id);
      return l.length ? [{ id, adet: l.reduce((a, o) => a + o.adet, 0), ilk: Math.min(...l.map((o) => o.an)) }] : [];
    });
    const okutulmayan = g.bolumler.filter((id) => !sayilan.some((x) => x.id === id)).map((id) => ({ id, ilk: g.gezildi.get(id) ?? g.bitti, kayitli: this.kayitli(id, g.bitti) }));
    if (!sayilan.length && !okutulmayan.some((x) => x.kayitli) && !(tamami && this.toplam(g.bitti) !== 0)) return null;
    const an = sayimAni({ bitti: g.bitti, sayilan, okutulmayan, hareketler: this.hareketler() });
    const h = bolumHesabiKur({
      an,
      sayimBasi: Math.min(g.bitti, ...g.gezildi.values(), ...g.okutmalar.map((o) => o.an)),
      bitti: g.bitti,
      sayilan,
      okutulmayan,
      kayitli: new Map(this.bolumler.map((b): [number, number] => [b, this.kayitli(b, an)])),
      hareketler: this.hareketler(),
      belgeToplami: 0,
    });
    const satir = { ...h, beklenen: this.toplam(an) };
    SafDepo.girenler.set(satir, g.bolumler);
    return satir;
  }
  /** Onaylanan sayım kasada ve bölümlerde uygulanır (kasa yeniden hesaplar: beklenen değiştiyse uygulamaz) */
  sayimiUygula(h: BolumHesabi, c: { bulunamayan?: BulunamayanCevabi; kalan?: KalanCevabi }): BolumSonucu {
    this.kasadaUygula(h, c)();
    return bolumSonucu(h, c);
  }
  /** Kasa uygular, bildirimi panele dönen işlev çağrılınca varır */
  kasadaUygula(h: BolumHesabi, c: { bulunamayan?: BulunamayanCevabi; kalan?: KalanCevabi }): () => void {
    const r = bolumSonucu(h, c);
    if (r.durum !== "tamam") throw new Error(`sonuç yok: ${r.durum}`);
    if (r.gonderilir) {
      if (this.toplam(h.an) !== h.beklenen) throw new Error("yeniden_hesap");
      this.kasa.push({ an: h.an, adet: r.fark });
    }
    return () => {
      const bolumler = arananBolumler(h, r, SafDepo.girenler.get(h)!);
      const simdi = new Map(this.bolumler.map((b): [number, number] => [b, this.kayitli(b)]));
      const id = ++this.sira;
      for (const [bolum, adet] of bolumUygula(h, { aranan: bolumler, toplam: r.toplam }, this.hareketler(), simdi)) this.defter.push({ bolum, an: h.an, adet, belge: id });
      this.sayimlar.push({ id, an: h.an, fark: r.fark, bolumler });
    };
  }
  /** Sayılan bölümlerde üründen ne kayıt ne mal çıktı: belgede satırı yoktur, bölümler yine de sayılmıştır */
  satirsizUygula(g: SayimGirdisi) {
    this.sayimlar.push({ id: ++this.sira, an: g.bitti, fark: 0, bolumler: g.bolumler.map((b) => [b, 0]) });
  }
  durum() {
    return { bolumler: this.bolumler.map((b) => this.kayitli(b)), bolumsuz: this.bolumsuz(), toplam: this.toplam() };
  }
}

// ---------------------------------------------------------------- Örnekler

export const A = 1;
export const B = 2;

export interface OrnekBelge {
  bolumler?: number[];
  /** [bölüm, adet, saat] */
  okutma: [number, number, number?][];
  /** Okutması olmayan bölümün gezildiği saat */
  gezildi?: [number, number][];
  bitti?: number;
  cevap?: BulunamayanCevabi;
  kalan?: KalanCevabi;
}

/** Tarifin örnek tablosu (docs/planlar/kalan/bolum-sayimi.md §4.4): [no, önce, belgeler, D'ler, gönderilen toplamlar, sonra, işaret] */
export const ORNEKLER: [string, [number, number, number], OrnekBelge[], number[], number[], [number, number, number], boolean[]?][] = [
  ["1", [0, 0, 10], [{ okutma: [[A, 10]] }], [0], [10], [10, 0, 0]],
  ["2", [0, 0, 10], [{ okutma: [[A, 6]] }], [0], [10], [6, 0, 4]],
  ["3", [6, 0, 4], [{ okutma: [[B, 4]] }], [0], [10], [6, 4, 0]],
  ["4", [6, 0, 4], [{ okutma: [[B, 5]] }], [1], [11], [6, 5, 0], [true]],
  ["5", [6, 0, 4], [{ okutma: [[B, 3]] }], [0], [10], [6, 3, 1]],
  ["5b", [6, 0, 4], [{ okutma: [[A, 6], [B, 3]], kalan: "eksik" }], [-1], [9], [6, 3, 0]],
  ["6", [0, 0, 10], [{ okutma: [[A, 6], [B, 4]] }], [0], [10], [6, 4, 0]],
  ["7", [5, 4, 0], [{ okutma: [[A, 3]] }], [-2], [7], [3, 4, 0]],
  ["8a", [6, 4, 0], [{ okutma: [[A, 4]], gezildi: [[B, 11]], cevap: "birak" }], [-2], [8], [4, 4, 0]],
  ["8b", [6, 4, 0], [{ okutma: [[A, 4]], gezildi: [[B, 11]], cevap: "sifirla" }], [-6], [4], [4, 0, 0]],
  ["8c", [6, 4, 0], [{ okutma: [[A, 4]], gezildi: [[B, 11]], cevap: "bolumsuz" }], [-2], [8], [4, 0, 4]],
  ["9b", [5, 4, 0], [{ okutma: [], gezildi: [[A, 10]], cevap: "sifirla" }], [-5], [4], [0, 4, 0]],
  ["9c", [5, 4, 0], [{ okutma: [], gezildi: [[A, 10]], cevap: "bolumsuz" }], [0], [9], [0, 4, 5]],
  ["10a-b", [0, 0, 4], [{ okutma: [[A, 7]] }, { okutma: [[B, 4]] }], [3, 4], [7, 11], [7, 4, 0], [false, true]],
  ["11", [5, 4, -2], [{ okutma: [[A, 3]] }], [0], [7], [3, 4, 0]],
  ["12a", [8, 0, -3], [{ okutma: [[A, 5]] }], [0], [5], [5, 0, 0]],
  ["12b", [8, 0, -3], [{ okutma: [[A, 8]] }], [3], [8], [8, 0, 0]],
  ["13a", [2, 5, -3], [{ okutma: [[A, 2], [B, 5]] }], [3], [7], [2, 5, 0]],
  ["13b", [2, 5, -3], [{ okutma: [[A, 2]] }, { okutma: [[B, 5]] }], [0, 1], [4, 5], [2, 5, -2], [false, true]],
  ["18a", [10, 0, 0], [{ okutma: [[A, 6], [B, 4]] }], [0], [10], [6, 4, 0]],
  ["18b", [10, 0, 0], [{ okutma: [[B, 4]] }], [4], [14], [10, 4, 0], [true]],
  ["18c", [0, 10, 0], [{ okutma: [[A, 4]], gezildi: [[B, 11]], cevap: "birak" }], [4], [14], [4, 10, 0], [true]],
  ["18d", [0, 10, 0], [{ okutma: [[A, 4]], gezildi: [[B, 11]], cevap: "bolumsuz" }], [0], [10], [4, 0, 6]],
  ["18e", [0, 10, 0], [{ okutma: [[A, 4], [B, 6]] }], [0], [10], [4, 6, 0]],
  ["20", [10, 0, 0], [{ okutma: [], gezildi: [[A, 10]], cevap: "bolumsuz" }, { okutma: [[B, 10]] }], [0, 0], [10, 10], [0, 10, 0]],
  ["20 (8)", [10, 0, 0], [{ okutma: [], gezildi: [[A, 10]], cevap: "bolumsuz" }, { okutma: [[B, 8]] }], [0, 0], [10, 10], [0, 8, 2]],
];
