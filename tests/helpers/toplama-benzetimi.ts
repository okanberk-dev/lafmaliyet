// Rastgele bir yerin (Mağaza ya da depo) hayatı: raflar, satışlar, mal belgeleri, sayımlar, toplamalar, arşivlenen bölümler. Panelin
// gerçek sunucu işlevleriyle yürür; kasa dışarıdan verilir (testlerde ZamanliKasa). Rafta gerçekten duran adet bellidir, her adımdan
// sonra kasanın stoğuyla karşılaştırılır. Denetlenen dört söz: önizlemenin kesin dediği ürün gerçeği tutar, kesin olmayanda gerçek
// "en çok"u aşmaz; doğru stok sorulmadan bozulmaz; hiçbir toplama asılı kalmaz; toplama yazmadığını söyler.
// Kullanan: tests/toplama-benzetimi-db.test.ts.

import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { bolumOnayBulgulari, onayiHesapla, type BolumOnayCevaplari } from "../../src/lib/perakende/bolum-onayi";
import type { BulunamayanCevabi } from "../../src/lib/perakende/bolum-sayimi";
import { yanitla, yeniSorulanlar, type EkranSecimi, type SorulanUrun, type ToplamaGirdisi } from "../../src/lib/perakende/sayim-topla";
import { kasaninYaniti, kasayiBekleyen } from "../../src/lib/perakende/sayim-belgeleri";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";
import type { StokKisisi } from "../../src/server/perakende/stok-belgesi";
import { bakilmisOnay } from "./bakilmis-onay";

type Yer = number | null;

export interface BenzetimKasasi {
  oyna(yer: Yer, urun: number, an: number, adet: number): void;
  stok(yer: Yer, urun: number): number;
  /** Listeyi çeker, belgeleri sırasıyla işler; `tut`: bildirimleri dönen işlev gönderir */
  tur(tut?: boolean): Promise<() => Promise<void>>;
}

export interface BenzetimOrtami {
  db: DB;
  sube: string;
  kisi: StokKisisi;
  kasa: BenzetimKasasi;
  b: typeof import("../../src/server/perakende/stok-belgesi");
  bs: typeof import("../../src/server/perakende/bolum-sayimi");
  y: typeof import("../../src/server/perakende/depo-bolumu");
  st: typeof import("../../src/server/perakende/sayim-topla");
}

export interface BenzetimAyari {
  yer: Yer;
  /** Şubenin ürünleri: bu yerde olmayan kalmaz */
  urunler: readonly number[];
  alan: number;
  /** Müşteri iadesi: satışla aynı aralıkta kasa ikisini tek rakam görür */
  iade?: true;
  /** Bölüm sayımı sürerken yer değiştiren malın belgesi okutmadan ya da bitişten sonra tamamlanır; onaylayan soruya gerçeği söyler */
  gec?: true;
  /** Toplanacak sayımdan önce malı raftan alınıp belgeye okutulan stok çıkışı, sayım uygulandıktan sonra tamamlanır */
  hazir?: true;
  /** Bir belgenin kimi ürünü sayılırken raftaydı ya da eksik kalmıştı, kimi sonradan geldi: soru ürün ürün yanıtlanır (Mağaza) */
  karisik?: true;
  /** İlk toplama sayımların bir kısmıyla yapılır; sonrakiler, ekrandaki gibi, öncekinin yanıtlarıyla başlar */
  parcali?: true;
  /** Toplamadan sonraki adım sayısı */
  adim: number;
}

const DK = 60_000;
type Sayim = { id: number; alan: number; yanlis: boolean; ad: string };
/** Yer değiştirmiş ama belgesi tamamlanmamış mal */
type GecMal = { l: readonly [urun: number, adet: number][]; alan: number; icinde: boolean };

/** Benzetim boyunca `new Date()` sanal saattir */
export class SanalSaat {
  private readonly gercek = globalThis.Date;
  constructor(public an: number) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const saat = this;
    const D = this.gercek;
    globalThis.Date = class extends D {
      constructor(...a: unknown[]) {
        super(...((a.length ? a : [saat.an]) as [number]));
      }
      static override now() {
        return saat.an;
      }
    } as DateConstructor;
  }
  birak() {
    globalThis.Date = this.gercek;
  }
}

export class Benzetim {
  readonly hatalar: string[] = [];
  readonly say: Record<string, number> = {};
  /** Olanlar, sırasıyla: hatayı yeniden kurmak için */
  readonly gunluk: string[] = [];
  /** Ürün → alan → rafta duran adet */
  private readonly raf = new Map<number, number[]>();
  private sayimlar: Sayim[] = [];
  /** Sorulabilecek belge → malı sayılanların içinde olan ürünleri */
  private readonly fisler = new Map<number, ReadonlySet<number>>();
  /** Depoda bölümü söylenmemiş mal belgesi olan ürünler: depo sayımının eksiği Bölümsüz'den karşılaması bilinen sınırdır (docs/MAGAZA-STOK.md § 16 › Bölüm sayımı) */
  private readonly bolumsuzMal = new Set<number>();
  /** Kasanın henüz işlemediği mal belgeleri */
  private bekleyen: [urun: number, adet: number][] = [];
  private geciken: GecMal[] = [];
  private readonly kapali = new Set<number>();

  constructor(
    private readonly o: BenzetimOrtami,
    private readonly a: BenzetimAyari,
    private tohum: number,
    private readonly saat: SanalSaat,
  ) {}

  // ---------------------------------------------------------------- Zar, saat, defter

  private r() {
    this.tohum = (this.tohum + 0x6d2b79f5) | 0;
    let x = Math.imul(this.tohum ^ (this.tohum >>> 15), 1 | this.tohum);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
  private n(k: number) {
    return Math.floor(this.r() * k);
  }
  private sec<T>(l: readonly T[]): T {
    return l[this.n(l.length)];
  }
  private olur(p: number) {
    return this.r() < p;
  }
  private gec(dk: number) {
    this.saat.an += Math.round(dk * DK * (0.5 + this.r()));
  }
  private art(ne: string, k = 1) {
    this.say[ne] = (this.say[ne] ?? 0) + k;
  }
  private yazdi(ne: string) {
    this.gunluk.push(`${new Date().toISOString().slice(5, 19)} ${ne}`);
  }
  private hata(ne: string, urun?: number) {
    this.hatalar.push(urun === undefined ? ne : `${ne} [ürün ${urun}: kasa ${this.o.kasa.stok(this.a.yer, urun)}, raf ${this.raf.get(urun)!.join("+")}]`);
    this.yazdi(`HATA ${ne} ${urun ?? ""}`);
  }
  private gercek(u: number) {
    return this.raf.get(u)!.reduce((x, y) => x + y, 0);
  }
  /** Kasanın stoğu eksi raftaki; kasanın işlemediği belgeler işlenmiş sayılır */
  private sapma(u: number) {
    return this.o.kasa.stok(this.a.yer, u) + [...this.bekleyen, ...this.geciken.flatMap((x) => x.l)].reduce((x, y) => (y[0] === u ? x + y[1] : x), 0) - this.gercek(u);
  }
  private sapmalar() {
    return new Map(this.a.urunler.map((u) => [u, this.sapma(u)]));
  }
  private async kasaTuru() {
    await this.o.kasa.tur();
    this.bekleyen = [];
  }
  private async belge(id: number) {
    const [b] = await this.o.db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
    return b;
  }
  private acikAlan() {
    return Array.from({ length: this.a.alan }, (_, i) => i).filter((i) => !this.kapali.has(i));
  }
  private ad(alan: number) {
    return `Alan ${"ABCDEFG"[alan]}`;
  }
  private async bolumOf(alan: number): Promise<number | undefined> {
    return (await this.o.y.depolarinBolumleri(this.o.db, this.o.sube, [this.a.yer], "tr")).find((x) => !x.arsiv && x.ad === this.ad(alan))?.id;
  }

  // ---------------------------------------------------------------- Günün olayları

  private sat(u: number, n = 1) {
    this.gec(0.05);
    const dolu = this.raf.get(u)!.flatMap((x, i) => (x ? [i] : []));
    if (!dolu.length) return;
    const i = this.sec(dolu);
    const k = Math.min(n, this.raf.get(u)![i]);
    this.raf.get(u)![i] -= k;
    this.o.kasa.oyna(null, u, this.saat.an, -k);
    this.yazdi(`satış ${u} ${k} (${this.ad(i)})`);
  }
  private async mal(l: readonly [urun: number, adet: number][], alan: number, o: { duzeltme?: true; /** Malı zaten raftaydı: hepsi ya da bu ürünler */ raftaydi?: true | ReadonlySet<number> } = {}): Promise<number> {
    const { b, db, sube, kisi } = this.o;
    const depo = this.a.yer === null ? {} : { depo: this.a.yer };
    const giris = l[0][1] > 0;
    const { id } = await b.belgeAc(kisi, sube, giris ? { tur: "mal_kabul", kaynakTur: o.duzeltme ? "duzeltme" : "tedarikci", ...(o.duzeltme ? {} : { kaynakNo: `F-${this.saat.an}`, tedarikciAdi: "Örnek Tekstil" }), not: "Raf", ...depo } : { tur: "cikis", neden: "hasar", ...depo }, db);
    await this.acildi(id);
    const bolum = this.a.yer === null || this.olur(0.25) ? undefined : await this.bolumOf(alan);
    this.gec(1);
    await this.okut(id, l.map(([u, n]) => ({ u, n: Math.abs(n), an: this.saat.an, bolum })));
    this.gec(1);
    await b.belgeyiTamamla(kisi, id, db, null, null, l.map(([u]) => u));
    for (const [u, n] of l) {
      if (o.raftaydi !== true && !o.raftaydi?.has(u)) this.raf.get(u)![alan] += n;
      this.bekleyen.push([u, n]);
      if (this.a.yer !== null && !bolum) this.bolumsuzMal.add(u);
    }
    if (o.raftaydi && o.raftaydi !== true) this.fisler.set(id, o.raftaydi);
    this.yazdi(`belge #${id} ${o.duzeltme ? "düzeltme" : giris ? "mal kabul" : "çıkış"}${o.raftaydi instanceof Set ? ` (raftaydı: ${[...o.raftaydi].join(" ") || "yok"})` : ""} ${this.ad(alan)}${bolum ? " (bölümlü)" : ""}${o.raftaydi === true ? " GEÇ" : ""}: ${l.map((x) => x.join(":")).join(" ")}`);
    if (this.olur(0.7)) await this.kasaTuru();
    return id;
  }
  /** Mal yer değiştirir, belgesi sonra tamamlanacak. `gezilen`: sayımın gezdiği alanlar, `sayilan`: gezeceği alanlar da */
  private kay(gezilen: ReadonlySet<number>, sayilan: readonly number[]) {
    if (!this.a.gec || !this.olur(0.45)) return;
    const alan = this.olur(0.75) ? this.sec(sayilan) : this.sec(this.acikAlan());
    const giris = this.olur(0.5);
    const dolu = this.a.urunler.filter((x) => this.raf.get(x)![alan] > 0);
    if (!giris && !dolu.length) return;
    const l = [...new Set(giris ? [this.sec(this.a.urunler), this.sec(this.a.urunler)] : [this.sec(dolu), this.sec(dolu)])].map((u): [number, number] => [u, giris ? 1 + this.n(5) : -(1 + this.n(this.raf.get(u)![alan]))]);
    this.gec(0.3);
    for (const [u, n] of l) this.raf.get(u)![alan] += n;
    this.geciken.push({ l, alan, icinde: giris ? sayilan.includes(alan) && !gezilen.has(alan) : gezilen.has(alan) });
    this.yazdi(`mal ${giris ? "geldi" : "çıktı"}, belgesi yok ${this.ad(alan)}: ${l.map((x) => x.join(":")).join(" ")}`);
  }
  /** Geciken belgeler tamamlanır; dönen: belge → malın sayılanların içinde olup olmadığı */
  private async gecikenler(p: number, gercek: Map<number, boolean>) {
    for (const x of [...this.geciken]) {
      if (!this.olur(p)) continue;
      this.gec(1);
      const id = await this.mal(x.l, x.alan, { raftaydi: true });
      this.geciken = this.geciken.filter((y) => y !== x);
      gercek.set(id, x.icinde);
      this.art("geç tamamlanan belge");
    }
  }
  /** Malı raftan alınıp okutulmuş ama tamamlanmamış stok çıkışı; dönen işlev tamamlar */
  private async hazirla(): Promise<() => Promise<void>> {
    const { b, db, sube, kisi } = this.o;
    const alan = this.sec(this.acikAlan());
    const l = this.a.urunler.filter((u) => this.raf.get(u)![alan] > 0 && this.olur(0.5)).map((u): [number, number] => [u, -(1 + this.n(this.raf.get(u)![alan]))]);
    if (!l.length) return async () => {};
    const { id } = await b.belgeAc(kisi, sube, { tur: "cikis", neden: "hasar", not: "Kırık", ...(this.a.yer === null ? {} : { depo: this.a.yer }) }, db);
    await this.acildi(id);
    this.gec(1);
    await this.okut(id, l.map(([u, n]) => ({ u, n: -n, an: this.saat.an })));
    for (const [u, n] of l) this.raf.get(u)![alan] += n;
    const mal: GecMal = { l, alan, icinde: false };
    this.geciken.push(mal);
    this.yazdi(`çıkış #${id} hazır ${this.ad(alan)}: ${l.map((x) => x.join(":")).join(" ")}`);
    return async () => {
      this.gec(1);
      await b.belgeyiTamamla(kisi, id, db, null, null, l.map(([u]) => u));
      this.geciken = this.geciken.filter((x) => x !== mal);
      for (const [u, n] of l) {
        this.bekleyen.push([u, n]);
        if (this.a.yer !== null) this.bolumsuzMal.add(u);
      }
      this.yazdi(`çıkış #${id} tamamlandı`);
      this.art("hazırlanıp sonra tamamlanan çıkış");
      await this.kasaTuru();
    };
  }
  private async olay() {
    this.gec(8);
    const z = this.r();
    const u = this.sec(this.a.urunler);
    const alan = this.sec(this.acikAlan());
    if (this.a.yer === null && z < 0.62) return this.sat(u, 1 + this.n(2));
    if (this.a.yer === null && this.a.iade && z < 0.7) {
      this.raf.get(u)![alan]++;
      this.o.kasa.oyna(null, u, this.saat.an, 1);
      return this.yazdi(`iade ${u} (${this.ad(alan)})`);
    }
    if (z < 0.85) return void (await this.mal([...new Set([u, this.sec(this.a.urunler)])].map((x): [number, number] => [x, 1 + this.n(5)]), alan));
    const l = this.a.urunler.filter((x) => this.raf.get(x)![alan] > 0);
    if (!l.length) return;
    const c = this.sec(l);
    const k = this.raf.get(c)![alan];
    await this.mal([[c, -(1 + this.n(k))]], alan);
  }
  private async olaylar(k: number) {
    for (let i = this.n(k + 1); i > 0; i--) await this.olay();
  }

  // ---------------------------------------------------------------- Sayım

  private acildi(id: number) {
    return this.o.db.update(s.magazaStokBelgeleri).set({ acildiAt: new Date() }).where(eq(s.magazaStokBelgeleri.id, id));
  }
  private async okut(belge: number, l: readonly { u: number; n: number; an: number; bolum?: number }[]) {
    if (!l.length) return;
    const olaylar = l.map((x) => ({ id: randomUUID(), zaman: new Date(x.an).toISOString(), adet: x.n, urunId: x.u, ...(x.bolum === undefined ? {} : { bolumId: x.bolum }) }));
    const r = await this.o.b.okutmalariYaz(this.o.kisi, belge, { cihaz: "telefon-benzetim", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar }, this.o.db);
    if (r.yazilan !== l.length) throw new Error(`okutma yazılmadı: ${JSON.stringify(r)}`);
  }
  /** Alanı gezer: her ürün kendi anında okutulur, arada satış olur */
  private gez(alan: number, bolum?: number, yanlis = false) {
    const l = this.a.urunler.filter((u) => this.raf.get(u)![alan] > 0).map((u) => [u, this.r()] as const).sort((x, y) => x[1] - y[1]);
    const out: { u: number; n: number; an: number; bolum?: number }[] = [];
    for (const [u] of l) {
      this.gec(0.4);
      if (this.a.yer === null && this.olur(0.05)) this.sat(this.sec(this.a.urunler));
      const n = this.raf.get(u)![alan] + (yanlis ? 1 + this.n(3) : 0);
      if (n > 0) out.push({ u, n, an: this.saat.an, bolum });
    }
    return out;
  }
  /** Tek alanın eski usul tam sayımı; `alanlar` birden çoksa mağazanın hepsi */
  private async tamSay(alanlar: readonly number[], o: { yanlis?: true; iptal?: true } = {}): Promise<number | null> {
    const { b, db, sube, kisi } = this.o;
    const { id } = await b.belgeAc(kisi, sube, { tur: "sayim", kapsam: "tam", ...(this.a.yer === null ? {} : { depo: this.a.yer }) }, db);
    await this.acildi(id);
    this.gec(1);
    const l = alanlar.flatMap((x) => this.gez(x, undefined, o.yanlis));
    if (!l.length) {
      await b.belgeyiIptalEt(kisi, id, "Boş", db);
      return null;
    }
    await this.okut(id, l);
    this.gec(1);
    await b.sayimiBitir(kisi, id, db);
    if (this.a.yer === null && this.olur(0.3)) this.sat(this.sec(this.a.urunler));
    await this.kasaTuru();
    this.yazdi(`tam sayım #${id} ${alanlar.map((x) => this.ad(x)).join("+")}${o.yanlis ? " YANLIŞ" : ""}${o.iptal ? " iptal" : ""}: ${l.map((x) => `${x.u}:${x.n}`).join(" ")}`);
    if (o.iptal) {
      await b.belgeyiIptalEt(kisi, id, "Bölüm olacak", db);
      return id;
    }
    const karar = this.olur(0.4) ? "sifirla" : "degistirme";
    for (let i = 0; (await this.belge(id)).durum !== "uygulandi"; i++) {
      if (i > 6) throw new Error(`#${id} uygulanmadı`);
      if ((await this.belge(id)).durum === "incelemede") await b.sayimiOnayla(kisi, id, await bakilmisOnay(b, kisi, id, karar, db), db);
      this.gec(1);
      if (this.a.yer === null && this.olur(0.2)) this.sat(this.sec(this.a.urunler));
      await this.kasaTuru();
    }
    this.yazdi(`  ${karar}`);
    return id;
  }
  /** Bölüm sayımı; onaylayan ne olduğunu bilir, ürün ürün doğrusunu söyler */
  private async bolumSay(alanlar: readonly number[]) {
    const { b, bs, db, sube, kisi } = this.o;
    const yer = this.a.yer === null ? {} : { depo: this.a.yer };
    const idler = new Map<number, number>();
    for (const x of alanlar) {
      const var_ = await this.bolumOf(x);
      idler.set(x, var_ ?? (await this.o.y.bolumKaydet(kisi, sube, this.a.yer, { ad: this.ad(x) }, db)).id);
      this.kapali.delete(x);
    }
    const { id } = await b.belgeAc(kisi, sube, { tur: "sayim", kapsam: "bolum", bolumler: [...idler.values()], ...yer }, db);
    await this.acildi(id);
    this.gec(1);
    const gercek = new Map<number, boolean>();
    const gezilen = new Set<number>();
    this.kay(gezilen, alanlar);
    for (const x of alanlar) {
      const l = this.gez(x, idler.get(x));
      gezilen.add(x);
      if (l.length) await this.okut(id, l);
      else await bs.sayimBolumleriniYaz(kisi, id, { durumlar: [{ id: idler.get(x)!, durum: "bos" }] }, db);
      this.yazdi(`bölüm sayımı #${id} ${this.ad(x)}: ${l.map((q) => `${q.u}:${q.n}`).join(" ")}`);
      this.kay(gezilen, alanlar);
      if (this.geciken.length) await this.gecikenler(0.3, gercek);
    }
    this.gec(1);
    await b.sayimiBitir(kisi, id, db);
    if (this.geciken.length) await this.gecikenler(0.3, gercek);
    await this.kasaTuru();
    await this.gecikenler(1, gercek);
    const once = this.sapmalar();
    const sorulan = new Set<number>();
    for (let i = 0; (await this.belge(id)).durum !== "uygulandi"; i++) {
      if (i > (this.a.gec ? 14 : 6)) throw new Error(`#${id} uygulanmadı`);
      if ((await this.belge(id)).durum === "incelemede") {
        await this.belgeleriYanitla(id, gercek);
        if ((await this.belge(id)).durum !== "incelemede") {
          await this.kasaTuru();
          continue;
        }
        const { surum } = await this.belge(id);
        const o = (await bs.bolumOnayiOku(kisi, id, sube, db))!;
        if (kasayiBekleyen(o.sonraki)) {
          await this.kasaTuru();
          continue;
        }
        const bas = onayiHesapla(o.satirlar, {}, o.tamami);
        const yeniden = bas.filter((x) => x.sonuc?.durum === "yeniden").map((x) => x.urunId);
        if (yeniden.length) {
          for (const u of yeniden) sorulan.add(u);
          this.art("bölüm sayımında baştan sayılacak", yeniden.length);
          await bs.urunleriSayimdanCikar(kisi, id, { surum, urunler: yeniden, cikar: true }, db);
          continue;
        }
        const urunler: [number, BulunamayanCevabi][] = [];
        for (const x of bas) {
          if (x.sonuc?.durum !== "yanit") continue;
          sorulan.add(x.urunId);
          const dogru = (["bolumsuz", "sifirla", "birak"] as const).find((c) => onayiHesapla(o.satirlar.filter((q) => q.urunId === x.urunId), { bulunamayan: c, kalan: "eksik" }, o.tamami)[0].sonuc?.fark === 0 - once.get(x.urunId)!);
          urunler.push([x.urunId, dogru ?? "bolumsuz"]);
        }
        const c: BolumOnayCevaplari = { bulunamayan: null, urunler, kalan: null };
        const kalanlar = onayiHesapla(o.satirlar, c, o.tamami).filter((x) => x.sonuc?.eksikSorulur);
        for (const x of kalanlar) sorulan.add(x.urunId);
        if (kalanlar.length) c.kalan = kalanlar.filter((x) => once.get(x.urunId)! > 0).length * 2 > kalanlar.length ? "eksik" : "birak";
        const son = onayiHesapla(o.satirlar, c, o.tamami);
        // "Başka bölümde de kayıtlı, toplamı artıyor": onaylayan ürün listesini işaretler
        for (const x of son) if (x.sonuc?.baskaYerde.length) sorulan.add(x.urunId);
        const { isaretler } = bolumOnayBulgulari(son, { onceki: new Map(o.onceki), telefonlar: o.telefonlar, yolda: o.yolda, bilinmeyenler: [] });
        try {
          await b.sayimiOnayla(kisi, id, { sayilmayanlar: "degistirme", surum, bakilan: isaretler, bolum: c as Parameters<typeof b.sayimiOnayla>[2]["bolum"] }, db);
        } catch (e) {
          // Satırlar yeni belgeyle yenilendi, sayım kasaya döndü ya da bulunmayan malın belgesi kasada: ekran yeniden okunur
          if (!this.a.gec || !(e instanceof Error) || !/yenilendi|kasaya gitti|kasayı bekliyor|yeniden yükleyin/.test(e.message)) throw e;
          this.art("onayı bekleten");
        }
      }
      if (this.a.yer === null && this.olur(0.2)) this.sat(this.sec(this.a.urunler));
      await this.kasaTuru();
    }
    for (const [u, x] of once) {
      this.art("bölüm sayımı karşılaştırması");
      if (x !== 0 || this.sapma(u) === 0) continue;
      if (sorulan.has(u)) this.art("sorulup bozulan");
      else if (this.bolumsuzMal.has(u)) this.art("depoda bölümsüz maldan sonra bozulan");
      else {
        this.art("bölüm sayımında sorulmadan bozulan");
        this.hata(`bölüm sayımı #${id} doğru stoğu bozdu (${this.sapma(u)})`, u);
      }
    }
  }
  /** Onaylayan malın ne zaman yer değiştirdiğini bilir; bilinmeyen belge okutmadan sonra tamamlandığı gün işlemiştir */
  private async belgeleriYanitla(id: number, gercek: ReadonlyMap<number, boolean>) {
    const { bs, db, sube, kisi } = this.o;
    const { sayimBelgesiniYanitla } = await import("../../src/server/perakende/sayim-belgeleri");
    for (;;) {
      const x = (await bs.bolumOnayiOku(kisi, id, sube, db))?.sonraki.find((q) => q.icinde === null);
      if (!x) return;
      this.art("sorulan belge");
      const icinde = gercek.get(x.id) ?? kasaninYaniti(x.giris);
      this.yazdi(`  belge #${x.id} içinde mi: ${icinde ? "evet" : "hayır"}`);
      try {
        await sayimBelgesiniYanitla(kisi, id, { belge: x.id, icinde, surum: (await this.belge(id)).surum }, db);
      } catch (e) {
        if (!(e instanceof Error) || !/kasaya gitti/.test(e.message)) throw e;
        return;
      }
    }
  }
  /** Bölüm kapanır: malı önce başka alana taşınır */
  private async arsivle() {
    const dolu = [];
    for (const x of this.acikAlan()) if (await this.bolumOf(x)) dolu.push(x);
    if (dolu.length < 2) return;
    const alan = this.sec(dolu);
    const hedef = this.sec(dolu.filter((x) => x !== alan));
    const { y, db, sube, kisi } = this.o;
    const { yer } = this.a;
    const id = (await this.bolumOf(alan))!;
    if (yer !== null) {
      // Depoda dolu bölüm arşivlenmez: kayıtlı mal önce taşınır
      await this.kasaTuru();
      const kayitli = [...(await y.bolumBakiyeleri(db, sube, { depoIds: [yer] })).get(yer) ?? []].flatMap(([urunId, m]) => (m.get(id) ? [{ urunId, adet: m.get(id)! }] : []));
      this.gec(0.2);
      if (kayitli.length) await y.bolumTasi(kisi, sube, { islemId: randomUUID(), depoId: yer, kaynakBolumId: id, hedefBolumId: await this.bolumOf(hedef), satirlar: kayitli }, db);
    }
    for (const u of this.a.urunler) {
      const l = this.raf.get(u)!;
      l[hedef] += l[alan];
      l[alan] = 0;
    }
    this.kapali.add(alan);
    this.gec(1);
    await y.bolumArsivle(kisi, sube, yer, id, db);
    this.yazdi(`arşiv ${this.ad(alan)} → ${this.ad(hedef)}`);
    this.art("arşivlenen bölüm");
    this.gec(1);
    if (this.olur(0.6)) await this.bolumSay([hedef]);
  }

  // ---------------------------------------------------------------- Toplama

  private girdi(ayni: [number, number, "ayni" | "ayri"][], secilmeyen: [number, "gecerli" | "yoksay"][], fisler: ToplamaGirdisi["fisler"]) {
    return { secilen: this.secilir().map((x) => ({ belge: x.id, ad: x.ad })), ayni, fisler, secilmeyen };
  }
  /** Toplamaya seçilenler; null: hepsi */
  private yalniz: ReadonlySet<number> | null = null;
  private secilir = () => this.sayimlar.filter((x) => !x.yanlis && (this.yalniz?.has(x.id) ?? true));
  /**
   * Belgenin doğru yanıtı, ekrandaki gibi: önceki toplamadan hazır gelen durur, yanıt yalnız istenirse verilir. Ürünleri ayrılıyorsa
   * belgeninki rastgele biri, ona uymayan ürünler işaretlenir
   */
  private fisYaniti(x: { belge: number; urunler: readonly SorulanUrun[] }, tasinan: ToplamaGirdisi["fisler"]): ToplamaGirdisi["fisler"][number] {
    const urunler = x.urunler.map((u) => u.urunId);
    const icinde = (u: number) => !!this.fisler.get(x.belge)?.has(u);
    const uymayan = (f: ToplamaGirdisi["fisler"][number]) => urunler.filter((u) => ((f[1] === "yerine") !== !!f[2]?.includes(u)) !== icinde(u));
    const eski = tasinan.find((f) => f[0] === x.belge);
    if (eski && !yeniSorulanlar(eski, x.urunler).length) {
      this.art("hazır gelen yanıt");
      for (const u of uymayan(eski)) this.hata(`#${x.belge} yanıtı kendiliğinden döndü: ${JSON.stringify(eski)}`, u);
      return eski;
    }
    if (eski) this.art("yeniden sorulan belge");
    const [var_, yok] = [urunler.some(icinde), !urunler.every(icinde)];
    if (var_ && yok) this.art("ürün ürün yanıt");
    const yanit = var_ && (!yok || this.olur(0.5)) ? "yerine" : "gelen";
    const bos: EkranSecimi = { secilen: [], bolumler: {}, ayni: [], fisler: eski ? [eski] : [], secilmeyen: [] };
    const s = yanitla(bos, { soru: "fis", belge: x.belge, yanit, urunler: x.urunler });
    return uymayan(s.fisler[0]).reduce((s, urun) => yanitla(s, { soru: "fisUrunu", belge: x.belge, urun }), s).fisler[0];
  }
  /** Sayımların bir kısmı toplanır: kalanı unutulmuş ya da henüz sayılmamış gibidir */
  private async parcaliTopla() {
    const l = this.sayimlar.filter((x) => !x.yanlis);
    // Açılan bölümler sonraki toplamanın adlarıyla çakışmasın
    for (const x of l) x.ad = this.ad(x.alan);
    this.yalniz = new Set(l.filter(() => this.olur(0.6)).map((x) => x.id));
    if (this.yalniz.size && this.yalniz.size < l.length) {
      await this.kasaTuru();
      const { o, g } = await this.onizle();
      if (o.yazilacak) {
        const { id } = await this.o.st.toplamayiYaz(this.o.kisi, this.o.sube, this.a.yer, g, o.oz, this.o.db);
        this.yazdi(`parçalı toplama #${id}: ${[...this.yalniz].join(" ")} ${JSON.stringify(g.fisler)}`);
        this.art("parçalı toplama");
        if (this.olur(0.3)) await this.o.b.belgeyiIptalEt(this.o.kisi, id, "Eksik seçildi", this.o.db);
        for (let i = 0; i < 8 && !["uygulandi", "iptal"].includes((await this.belge(id)).durum); i++) {
          await this.o.kasa.tur();
          this.gec(1);
        }
      }
    }
    this.yalniz = null;
  }
  /** Bütün soruların doğru yanıtıyla önizleme */
  private async onizle() {
    const alanOf = new Map(this.sayimlar.map((x) => [x.id, x.alan]));
    const tasinan = (await this.o.st.toplamaEkrani(this.o.kisi, this.o.sube, this.a.yer, { ad: (n) => `${n}. bölüm`, dil: "tr" }, this.o.db)).baslangic.fisler;
    let g = this.girdi([], [], []);
    for (let i = 0; i < 6; i++) {
      const o = await this.o.st.toplamaOnizle(this.o.kisi, this.o.sube, this.a.yer, g, this.o.db);
      if (o.hatalar.length) throw new Error(`ad: ${JSON.stringify(o.hatalar)}`);
      if (o.bekleyen) {
        await this.kasaTuru();
        continue;
      }
      // Aynı alanın başka adla yazılmış sayımı sorulmadıysa kişi adını düzeltir
      let duzeldi = false;
      for (const x of this.secilir()) {
        const son = this.secilir().findLast((q) => q.alan === x.alan)!;
        if (x.ad === son.ad || o.sorular.ayni.some((q) => q.eski === x.id && alanOf.get(q.yeni) === x.alan)) continue;
        x.ad = son.ad;
        duzeldi = true;
      }
      if (duzeldi) {
        g = this.girdi([], [], []);
        continue;
      }
      if (!o.yanitsiz) return { o, g };
      g = this.girdi(
        o.sorular.ayni.map((x) => [x.eski, x.yeni, alanOf.get(x.eski) === alanOf.get(x.yeni) ? "ayni" : "ayri"]),
        o.sorular.secilmeyen.map((x) => [x.belge, this.sayimlar.some((q) => q.id === x.belge && q.yanlis) ? "yoksay" : "gecerli"]),
        o.sorular.fisler.map((x) => this.fisYaniti(x, tasinan)),
      );
    }
    throw new Error("sorular bitmedi");
  }
  private async topla(nasil: "duz" | "iptal" | "geri" = "duz"): Promise<void> {
    const { b, st, db, sube, kisi, kasa } = this.o;
    if (!this.sayimlar.some((x) => !x.yanlis)) return;
    if (this.olur(0.5)) await this.kasaTuru();
    await kasa.tur();
    this.bekleyen = [];
    const { o, g } = await this.onizle();
    const once = this.sapmalar();
    const satir = new Map(o.satirlar.map((x) => [x.urunId, x]));
    for (const x of o.satirlar) {
      const eksik = -once.get(x.urunId)!;
      this.art(x.grup === null ? "kesin" : "kesin değil");
      if (x.grup === null && x.fark !== eksik) this.hata(`önizleme kesin dedi, tutmuyor (yazacağı ${x.fark}, gereken ${eksik})`, x.urunId);
      // Sayım sürerken mal girip çıktıysa ekran üst sınır yazmaz; en az yine tutar
      const ustunde = eksik > x.enCokFark && !x.nedenler.includes("sayimda_mal");
      if (x.grup !== null && (eksik < x.fark || ustunde)) {
        this.art("aralığın dışında");
        if (ustunde || x.grup !== "ayni_yer") this.hata(`gerçek aralığın dışında (${x.fark}…${x.enCokFark}, gereken ${eksik}, ${x.nedenler.join(",")})`, x.urunId);
      }
    }
    if (!o.yazilacak) {
      this.art("yazılacak bir şey yok");
      this.yazdi("toplama: yazılacak bir şey yok");
      return;
    }
    this.gec(0.2);
    // Önizlemeden sonra satış olsa da rakam değişmez
    if (this.a.yer === null && this.olur(0.3)) this.sat(this.sec(this.a.urunler));
    const { id } = await st.toplamayiYaz(kisi, sube, this.a.yer, g, o.oz, db);
    this.art("toplama");
    this.yazdi(`toplama #${id} ${nasil}: ${g.secilen.map((x) => `#${x.belge}→${x.ad}`).join(", ")} | ${JSON.stringify([g.ayni, g.fisler, g.secilmeyen])} | ${o.satirlar.map((x) => `${x.urunId}:${x.fark}${x.grup ? `(${x.grup})` : ""}`).join(" ")} | dışarıda ${o.toplanmayan.map((x) => `${x.urunId}:${x.neden}`).join(" ")}`);
    if (nasil === "iptal") {
      await b.belgeyiIptalEt(kisi, id, "Ad yanlış", db);
      this.gec(1);
      const e = await st.toplamaEkrani(kisi, sube, this.a.yer, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
      const adlar = new Map(g.secilen.map((x) => [x.belge, x.ad]));
      for (const x of e.sayimlar) if (x.isaretli !== adlar.has(x.id)) this.hata(`iptalden sonra seçim geri gelmedi: #${x.id}`);
      return this.topla();
    }
    for (let i = this.n(3); i > 0; i--) await this.olay();
    let gonder: (() => Promise<void>) | null = null;
    for (let i = 0; (await this.belge(id)).durum !== "uygulandi"; i++) {
      const x = await this.belge(id);
      if (x.durum === "iptal" && x.sayimBolumleri?.onay?.kapandi) {
        this.art("kendiliğinden kapanan toplama");
        this.yazdi(`toplama #${id} kapandı: ${x.sayimBolumleri.onay.engel}`);
        break;
      }
      if (x.durum === "incelemede") {
        // Kasa iki kez geri çevirdi: kişi bakar
        if (x.sayimBolumleri?.onay?.engel !== "iki_kez") this.hata(`toplama #${id} asılı kaldı: ${x.sayimBolumleri?.onay?.engel}`);
        this.art("elle onaylanan toplama");
        await b.sayimiOnayla(kisi, id, { sayilmayanlar: "degistirme", surum: x.surum, bakilan: [] }, db);
      }
      if (i > 8) {
        this.hata(`toplama #${id} uygulanmadı`);
        break;
      }
      if (nasil === "geri" && x.durum === "onaylandi") {
        // Kasa uyguladı, haberi yolda; kişi geri çeker ve yeniden toplar
        gonder = await kasa.tur(true);
        this.bekleyen = [];
        await b.belgeyiGeriCek(kisi, id, "Ad yanlış", db);
        this.gec(1);
        this.yazdi(`toplama #${id} geri çekildi, kasa uygulamıştı`);
        const { o: o2, g: g2 } = await this.onizle();
        const yeni = o2.yazilacak ? (await st.toplamayiYaz(kisi, sube, this.a.yer, g2, o2.oz, db)).id : null;
        if (yeni) for (let j = 0; j < 4 && !["uygulandi", "iptal"].includes((await this.belge(yeni)).durum); j++) await kasa.tur();
        await gonder();
        this.bekleyen = [];
        this.art("geç uygulanan toplama");
        if (yeni && (await this.belge(yeni)).durum === "uygulandi" && !(await st.gecUygulananToplamalar(db, sube)).some((q) => q.id === id)) this.hata(`geç uygulanan toplama #${id} söylenmedi`);
        return this.topla();
      }
      await kasa.tur();
      this.bekleyen = [];
      if (this.a.yer === null && this.olur(0.4)) this.sat(this.sec(this.a.urunler));
    }
    await this.kasaTuru();
    const yazilan = new Map((await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id))).map((x) => [x.urunId, x]));
    const uygulandi = (await this.belge(id)).durum === "uygulandi";
    for (const [u, x] of once) {
      const [r, w] = [satir.get(u), yazilan.get(u)];
      const son = this.sapma(u);
      const dusuk = w?.karar === "ret" || w?.uygulanmadi || !uygulandi;
      if (w && dusuk) this.art("yazılmayan ürün");
      const beklenen = x + (w && !dusuk ? r!.fark : 0);
      if (son !== beklenen) this.hata(`toplama #${id} önizlenenden başkasını yazdı (sapma ${x} → ${son}, beklenen ${beklenen})`, u);
      if (x === 0 && son !== 0) {
        if (r?.grup) this.art("listede söylenip bozulan");
        else this.hata(`toplama #${id} doğru stoğu bozdu`, u);
      }
    }
  }

  // ---------------------------------------------------------------- Bir yerin hayatı

  /**
   * Teslimatın bir kısmı rafa konup sayılır (sayım sonra iptal edilir), kalanı sayımdan sonra açık bir rafa gider; belge en son
   * tamamlanır. Dönen: sayım
   */
  private async karisikTeslimat(alan: number): Promise<number | null> {
    const l = this.a.urunler.filter(() => this.olur(0.5)).map((u): [number, number] => [u, 1 + this.n(5)]);
    const icinde = new Set(l.map(([u]) => u).filter(() => this.olur(0.5)));
    for (const [u, n] of l) if (icinde.has(u)) this.raf.get(u)![alan] += n;
    const id = await this.tamSay([alan], { iptal: true });
    if (l.length) await this.mal(l, this.sec(this.acikAlan()), { raftaydi: icinde });
    return id;
  }

  async yasa() {
    const { alan, urunler } = this.a;
    for (const u of urunler) {
      const l = Array.from({ length: alan }, () => (this.olur(0.45) ? 1 + this.n(6) : 0));
      this.raf.set(u, l);
      const z = this.r();
      const bas = z < 0.4 ? this.gercek(u) : z < 0.6 ? 0 : z < 0.75 ? -(1 + this.n(4)) : this.n(12);
      if (bas) this.o.kasa.oyna(this.a.yer, u, this.saat.an, bas);
    }
    this.yazdi(`raflar: ${urunler.map((u) => `${u}=${this.raf.get(u)!.join("+")}(kasa ${this.o.kasa.stok(this.a.yer, u)})`).join(" ")}`);
    this.gec(5);
    // Önceki sayımlar: her alan en az bir kez, kimi iki kez; arada satış, mal, yanlış ya da iptal edilen sayım
    const sira = Array.from({ length: alan }, (_, i) => i).map((x) => [x, this.r()] as const).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    while (this.olur(0.45)) sira.splice(this.n(sira.length + 1), 0, this.n(alan));
    for (const x of sira) {
      await this.olaylar(3);
      if (this.olur(0.12)) {
        const y = await this.tamSay([x], { yanlis: true });
        if (y) this.sayimlar.push({ id: y, alan: x, yanlis: true, ad: "" });
      }
      const tamamla = this.a.hazir && this.olur(0.5) ? await this.hazirla() : null;
      const id = this.a.karisik && this.olur(0.4) ? await this.karisikTeslimat(x) : await this.tamSay([x], this.olur(0.12) ? { iptal: true } : {});
      await tamamla?.();
      if (id) this.sayimlar.push({ id, alan: x, yanlis: false, ad: this.olur(0.5) ? this.ad(x) : `${this.ad(x)} ${"xyzwqvk"[this.sayimlar.length % 7]}` });
      if (this.olur(0.12)) {
        // Sayımın ezdiği stoğun yerine düzeltme fişi; kimi zaman gerçekten gelen mal
        const u = this.sec(urunler);
        const [adet, yeri, eksikti] = [1 + this.n(4), this.sec(this.acikAlan()), this.olur(0.5)];
        await this.mal([[u, adet]], yeri, { duzeltme: true, raftaydi: new Set(eksikti ? [u] : []) });
      }
      if (this.a.karisik && this.olur(0.3)) {
        const l = urunler.filter(() => this.olur(0.4)).map((u): [number, number] => [u, 1 + this.n(4)]);
        if (l.length) await this.mal(l, this.sec(this.acikAlan()), { duzeltme: true, raftaydi: new Set(l.map(([u]) => u).filter(() => this.olur(0.5))) });
      }
    }
    await this.olaylar(3);
    if (this.a.parcali) await this.parcaliTopla();
    await this.topla(this.olur(0.15) ? "iptal" : this.olur(0.15) ? "geri" : "duz");
    // Aynı alanın adı artık tek: sonraki toplamalar onunla
    for (const x of this.sayimlar) if (!x.yanlis) x.ad = this.ad(x.alan);
    const adlar = await this.o.y.depolarinBolumleri(this.o.db, this.o.sube, [this.a.yer], "tr");
    for (const x of adlar) {
      const dogru = x.ad.slice(0, 6);
      if (!x.arsiv && x.ad !== dogru) await this.o.y.bolumKaydet(this.o.kisi, this.o.sube, this.a.yer, { id: x.id, ad: dogru }, this.o.db);
    }
    for (let i = 0; i < this.a.adim; i++) {
      await this.olaylar(3);
      const z = this.r();
      if (z < 0.45) {
        const l = this.acikAlan();
        const ilk = this.sec(l);
        const iki = l.filter((x) => x !== ilk);
        await this.bolumSay(this.olur(0.3) && iki.length ? [ilk, this.sec(iki)] : [ilk]);
      } else if (z < 0.6) await this.arsivle();
      else if (z < 0.72) {
        await this.tamSay(this.acikAlan());
        this.art("bölümsüz tam sayım");
      } else await this.topla(this.olur(0.2) ? "iptal" : this.olur(0.15) ? "geri" : "duz");
    }
    await this.kasaTuru();
  }
}
