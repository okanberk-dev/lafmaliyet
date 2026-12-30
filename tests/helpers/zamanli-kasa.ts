// Kasanın stok defterinin zamanlı benzetimi: her hareket etkin anıyla durur, sayımın beklediği adet satırın anındaki (t*)
// defterdir. Belgeyi panelin kasaya verdiği biçimden (belgeCikti) okur; onaylı sayımda farkı yeniden hesaplar, bir satır
// tutmuyorsa hiçbir şey yazmaz ve "yeniden_hesap" bildirir (sözleşme › Bildirimler; kasadaki eşi server/services/stok-belgesi.ts).
// Sayılmayan ürünün beklediği de "Sıfırla"nın yazdığı da sayımın bitiş anındadır; ondan sonraki hareket stokta kalır.
// Mağaza'nın sayımında "hareket gördü" kasanın gerçek kuralıdır (server/services/stok-belge-hesap.ts `hareketGordu`).
// Kullanan: tests/bolum-sayimi-db.test.ts, tests/magaza-bolum-sayimi-db.test.ts.

import assert from "node:assert/strict";

import { eq } from "drizzle-orm";

import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";
import type { KasaModulleri } from "./sayim-kasasi";

type Yer = number | null;
interface Cikti {
  id: number;
  surum: number;
  durum: string;
  depo?: number;
  hedefDepo?: number;
  kapsam?: string;
  kapsamUrunler?: number[];
  onaylandi?: string;
  bitti?: string;
  satirlar: number[][];
  sifirla?: number[][];
}

export class ZamanliKasa {
  hareketler: { yer: Yer; urun: number; an: number; adet: number }[] = [];
  /** Kasanın tanımadığı ürünler */
  readonly bilinmeyen = new Set<number>();
  egitim = false;
  private sira = 0;

  constructor(
    private readonly db: DB,
    private readonly sube: string,
    private readonly kimlik: string,
    private readonly m: KasaModulleri & { belge: Pick<typeof import("../../src/server/perakende/stok-belgesi"), "kasaDurumuYaz"> },
  ) {}

  oyna(yer: Yer, urun: number, an: number, adet: number) {
    this.hareketler.push({ yer, urun, an, adet });
  }
  stok(yer: Yer, urun: number, t = Infinity) {
    return this.hareketler.reduce((n, x) => (x.yer === yer && x.urun === urun && x.an <= t ? n + x.adet : n), 0);
  }
  private anahtar(ne: string) {
    return `${ne}-${this.kimlik}-${++this.sira}`.padEnd(8, "0").slice(0, 80);
  }
  async cikti(id: number): Promise<{ tur: string; c: Cikti }> {
    const [b] = await this.db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
    return { tur: b.tur, c: (await this.db.transaction((tx) => this.m.cikti.belgeCikti(tx, b, 4))) as unknown as Cikti };
  }
  private depoBakiyeleri(ciftler: Iterable<string>): [number, number, number][] {
    return [...ciftler].flatMap((k): [number, number, number][] => {
      const [yer, urun] = k.split(":").map(Number);
      return yer ? [[yer, urun, this.stok(yer, urun)]] : [];
    });
  }

  /** Bitirilmiş sayımın sonucu */
  async sonuc(id: number, surum?: number) {
    const { c } = await this.cikti(id);
    assert.equal(c.durum, "kasada");
    const bilinen = c.satirlar.filter((x) => !this.bilinmeyen.has(x[0]));
    const sayilan = new Set(c.satirlar.map((x) => x[0]));
    const kapsam = c.kapsam === "bolum" ? new Set(c.kapsamUrunler) : null;
    const yerdekiler = [...new Set(this.hareketler.filter((x) => x.yer === (c.depo ?? null)).map((x) => x.urun))];
    const bitti = Date.parse(c.bitti!);
    await this.m.belge.kasaSonucuYaz(
      this.sube,
      {
        belge: id,
        surum: surum ?? c.surum,
        kasa: this.kimlik,
        anahtar: this.anahtar("sonuc"),
        egitim: this.egitim,
        satirlar: bilinen.map(([urun, , , adet, ilk, son]) => {
          const beklenen = this.stok(c.depo ?? null, urun, ilk);
          const hareket = c.depo === undefined
            ? this.hareketler.some((x) => x.yer === null && x.urun === urun && x.adet !== 0 && x.an >= ilk - 2 * 60_000 && x.an <= Math.max(ilk + 2 * 60_000, son))
            : this.hareketler.some((x) => x.urun === urun && x.an > ilk);
          return [urun, beklenen, adet - beklenen, hareket ? 1 : 0];
        }),
        sayilmayanlar: yerdekiler.flatMap((u): [number, number][] => (sayilan.has(u) || (kapsam && !kapsam.has(u)) || !this.stok(c.depo ?? null, u, bitti) ? [] : [[u, this.stok(c.depo ?? null, u, bitti)]])),
        kasadaYok: c.satirlar.filter((x) => this.bilinmeyen.has(x[0])).map((x) => x[0]),
        disarida: 0,
      },
      this.db,
    );
    return c;
  }

  /** Onaylı belgeyi uygular; `bildir` false: deftere yazdı, haberi henüz gitmedi (dönen işlev gönderir). Uygulamadıysa "yeniden_hesap" */
  async uygula(id: number, o: { bildir?: boolean; uygulanmayan?: [number, string][] } = {}): Promise<"uygulandi" | "yeniden_hesap" | (() => Promise<unknown>)> {
    const { tur, c } = await this.cikti(id);
    assert.equal(c.durum, "onaylandi");
    const yer = c.depo ?? null;
    const bitti = c.bitti ? Date.parse(c.bitti) : NaN;
    if (tur === "sayim" && (c.satirlar.some(([urun, , , adet, an, fark]) => adet - this.stok(yer, urun, an) !== fark) || c.sifirla?.some(([urun, , , beklenen]) => this.stok(yer, urun, bitti) !== beklenen))) {
      await this.m.belge.kasaDurumuYaz(this.sube, { belge: id, surum: c.surum, kasa: this.kimlik, neden: "yeniden_hesap", sayi: 1, anahtar: this.anahtar("durum") }, this.db);
      return "yeniden_hesap";
    }
    const haric = new Set((o.uygulanmayan ?? []).map(([u]) => u));
    const ciftler = new Set<string>();
    const oyna = (y: Yer, urun: number, an: number, adet: number) => {
      this.oyna(y, urun, an, adet);
      ciftler.add(`${y ?? 0}:${urun}`);
    };
    const onay = Date.parse(c.onaylandi!);
    const satirlar = c.satirlar.filter((x) => !haric.has(x[0]));
    for (const [urun, , , adet, an, fark] of satirlar) {
      if (tur === "sayim") oyna(yer, urun, an, fark);
      else oyna(yer, urun, onay, tur === "mal_kabul" ? adet : -adet);
      if (tur === "transfer") oyna(c.hedefDepo ?? null, urun, onay, adet);
    }
    const sifirla = (c.sifirla ?? []).filter((x) => !haric.has(x[0]));
    for (const [urun, , , beklenen] of sifirla) oyna(yer, urun, bitti, -beklenen);
    const bildirim = {
      belge: id,
      surum: c.surum,
      kasa: this.kimlik,
      egitim: this.egitim,
      an: new Date(),
      uygulanan: [...satirlar.map((x): [number, number] => [x[0], x[3]]), ...sifirla.map((x): [number, number] => [x[0], -x[3]])],
      uygulanmayan: o.uygulanmayan ?? [],
      anahtar: this.anahtar("uygulandi"),
    };
    const gonder = () => this.m.belge.kasaUygulandiYaz(this.sube, { ...bildirim, depoBakiyeleri: this.depoBakiyeleri(ciftler) }, this.db);
    if (o.bildir === false) return gonder;
    await gonder();
    return "uygulandi";
  }

  /** Gün sonunun özeti: depoların bütün ürünleri */
  async ozet() {
    const ciftler = new Set(this.hareketler.map((x) => `${x.yer ?? 0}:${x.urun}`));
    const depoBakiyeleri = this.depoBakiyeleri(ciftler);
    const bakiyeler = [...new Set(this.hareketler.map((x) => x.urun))].map((u): [number, number] => [u, this.hareketler.reduce((n, x) => (x.urun === u ? n + x.adet : n), 0)]);
    const an = new Date();
    await this.db
      .insert(s.magazaStokOzetleri)
      .values({ branchId: this.sube, egitim: false, an, neden: "belge", bakiyeler, depoBakiyeleri, kasaKimligi: this.kimlik, anahtar: this.anahtar("ozet") })
      .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler, depoBakiyeleri, an } });
  }
}
