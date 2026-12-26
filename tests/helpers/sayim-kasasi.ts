// Kasanın stok defterinin benzetimi: sayımın sonucunu hesaplar, belgeyi panelin kasaya verdiği biçimden (belgeCikti) uygular.
// Kullanan: tests/sayim-onay-uyarilari-db.test.ts. Satışın ve belgenin geçerli olduğu an
// tutulmaz: beklenen, sonucun hesaplandığı andaki defterdir.

import { eq } from "drizzle-orm";

import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

type Yer = number | null;

export interface KasaModulleri {
  belge: Pick<typeof import("../../src/server/perakende/stok-belgesi"), "kasaSonucuYaz" | "kasaUygulandiYaz">;
  kasa: Pick<typeof import("../../src/server/perakende/stok-kasa"), "kasaOzetiYaz">;
  cikti: Pick<typeof import("../../src/server/perakende/stok-kasa-cikti"), "belgeCikti">;
}

export class SayimKasasi {
  /** Yer ("" Mağaza, yoksa deponun kimliği) → ürün → miktar */
  private defter = new Map<string, Map<number, number>>();
  /** Kasanın çektiği ürünler: ötekiler sonuçta "kasada yok" */
  readonly bilinen = new Set<number>();
  /** Kasada adetle satılmayan (metre, kilo) ürünler: sonucun hiçbir listesinde yok, yalnız `disarida` sayılır */
  readonly kesirli = new Set<number>();
  egitim = false;
  private sira = 0;

  constructor(
    private readonly db: DB,
    private readonly sube: string,
    private readonly kimlik: string,
    private readonly m: KasaModulleri,
    /** Kasanın bildirim anı (saati donmuş testte ilerletir) */
    private readonly an: () => Date = () => new Date(),
  ) {}

  private yer(yer: Yer): Map<number, number> {
    const k = yer === null ? "" : String(yer);
    const m = this.defter.get(k) ?? new Map<number, number>();
    this.defter.set(k, m);
    return m;
  }
  private anahtar(ne: string): string {
    return `${ne}-${this.kimlik}-${++this.sira}`.padEnd(8, "0").slice(0, 80);
  }
  stok(urun: number, yer: Yer = null): number {
    return this.yer(yer).get(urun) ?? 0;
  }
  oyna(urun: number, adet: number, yer: Yer = null): void {
    this.yer(yer).set(urun, this.stok(urun, yer) + adet);
  }
  private async belge(id: number) {
    const [b] = await this.db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
    return b;
  }

  /** Bitirilmiş sayımın sonucu: beklenen, fark, sayılmayanlar, kasada olmayanlar */
  async sonuc(id: number): Promise<void> {
    const b = await this.belge(id);
    const sr = s.magazaStokBelgeSatirlari;
    const hepsi = await this.db.select({ urun: sr.urunId, sayilan: sr.sayilan }).from(sr).where(eq(sr.belgeId, id));
    const satirlar = hepsi.filter((x) => !this.kesirli.has(x.urun));
    const sayilan = new Set(satirlar.map((x) => x.urun));
    const kapsamda = b.kapsam === "bolum" ? new Set(b.kapsamUrunler ?? []) : null;
    await this.m.belge.kasaSonucuYaz(
      this.sube,
      {
        belge: id,
        surum: b.surum,
        kasa: this.kimlik,
        anahtar: this.anahtar("sonuc"),
        egitim: this.egitim,
        satirlar: satirlar.filter((x) => this.bilinen.has(x.urun)).map((x) => [x.urun, this.stok(x.urun, b.depoId), x.sayilan - this.stok(x.urun, b.depoId), 0]),
        sayilmayanlar: [...this.yer(b.depoId)].filter(([u, n]) => n !== 0 && !sayilan.has(u) && (!kapsamda || kapsamda.has(u))),
        kasadaYok: satirlar.filter((x) => !this.bilinen.has(x.urun)).map((x) => x.urun),
        disarida: hepsi.length - satirlar.length,
      },
      this.db,
    );
    this.an();
  }

  /** Onaylı belge deftere: yalnız panelin kasaya verdiği satırlardan */
  async uygula(id: number): Promise<void> {
    const b = await this.belge(id);
    const c = (await this.db.transaction((tx) => this.m.cikti.belgeCikti(tx, b, 4))) as { satirlar: number[][]; sifirla?: number[][]; depo?: number; hedefDepo?: number };
    const yer = c.depo ?? null;
    const dokunulan = new Set<number>();
    const oyna = (urun: number, adet: number, y: Yer) => {
      dokunulan.add(urun);
      this.oyna(urun, adet, y);
    };
    for (const x of c.satirlar) {
      const [urun, , , adet] = x;
      if (b.tur === "sayim") oyna(urun, x[5], yer);
      else if (b.tur === "mal_kabul") oyna(urun, adet, yer);
      else oyna(urun, -adet, yer);
      if (b.tur === "transfer") oyna(urun, adet, c.hedefDepo ?? null);
    }
    for (const [urun, , , beklenen] of c.sifirla ?? []) oyna(urun, -beklenen, yer);
    await this.m.belge.kasaUygulandiYaz(
      this.sube,
      {
        belge: id,
        surum: b.surum,
        kasa: this.kimlik,
        egitim: this.egitim,
        an: this.an(),
        uygulanan: [...dokunulan].map((u) => [u, this.toplam(u)]),
        uygulanmayan: [],
        bakiyeler: [...dokunulan].map((u) => [u, this.toplam(u)]),
        depoBakiyeleri: this.depolar().flatMap((d) => [...dokunulan].map((u): [number, number, number] => [d, u, this.stok(u, d)])),
        anahtar: this.anahtar("uygulandi"),
      },
      this.db,
    );
  }

  private depolar(): number[] {
    return [...this.defter.keys()].filter(Boolean).map(Number);
  }
  private toplam(urun: number): number {
    return [...this.defter.values()].reduce((n, m) => n + (m.get(urun) ?? 0), 0);
  }

  /** Gün sonunun stok özeti: kasadaki bütün ürünler, sıfır dahil */
  async ozet(): Promise<void> {
    await this.m.kasa.kasaOzetiYaz(
      this.sube,
      {
        kasa: this.kimlik,
        anahtar: this.anahtar("ozet"),
        egitim: this.egitim,
        an: this.an(),
        neden: "gun_sonu",
        gun: null,
        bakiyeler: [...this.bilinen].map((u) => [u, this.toplam(u)]),
        depoBakiyeleri: this.depolar().flatMap((d) => [...this.yer(d)].map(([u, n]): [number, number, number] => [d, u, n])),
        disarida: 0,
      } as unknown as Parameters<KasaModulleri["kasa"]["kasaOzetiYaz"]>[1],
      this.db,
    );
  }
}
