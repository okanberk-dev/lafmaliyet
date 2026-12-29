import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { adetleSayilir, BARKOD_EN_COK, BELGE_KAPALI, KISI_ADI_EN_COK, okutmaBarkodu, SATIR_TOPLAM_EN_COK } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import type { BarkodDuzeltmesi } from "@/server/db/schema/perakende";
import { UserError } from "@/server/user-error";

import { bolumSayimiMi } from "./bolum-sayimi";
import { adlaBul, koduylaBul } from "./katalog";
import {
  bekleyenOkutmalariBagla,
  belgeEtiketi,
  belgeKapisi,
  belgeKilitle,
  depoluBelgeKapisi,
  gecmiseYaz,
  kisiKapisi,
  okutmalariEsitle,
  okutmayaAcikMi,
  subeKilitle,
  type Belge,
  type Exec,
  type StokKisisi,
  type Tx,
} from "./stok-belgesi";

/*
 * Yanlış okutulan barkodu belgede düzeltme (docs/MAGAZA-STOK.md › Barkodu düzeltme): kutunun üstündeki koli ya da kargo kodu
 * okutulmuşsa o kodun bu belgedeki bekleyen okutmaları, hangi cihazdan gelmiş olursa olsun, seçilen ürüne geçer. Katalog
 * değişmez: kod ürüne barkod olarak yazılmaz. Okutmanın yalnız ürünü ve `duzeltme_id`'si değişir; `barkod` okutulan kodda,
 * `baglandi_at` boş kalır, bu yüzden kod sonradan başka ürüne tanıtılınca düzeltilmiş okutma yerinde durur. Yalnız belge
 * okutmaya açıkken; belgenin sürümü değişmez, kasaya bir şey gitmez.
 *
 * Kör sayım: önizleme yalnız bu belgede sayılanı söyler, stok ve beklenen yok; ürün araması stoksuz, fiyatsız.
 */

const M = magazaHata.tr.belge.duzeltme;
const o = s.magazaStokOkutmalari;
/** Bilinmeyen barkod satırlarının gruplaması (stok-belgesi.ts › sayimToplamlariOf ile aynı) */
const kodu = sql`coalesce(${o.barkodNorm}, ${o.barkod})`;
/** Bir belgenin düzeltme kaydı sonsuza büyümesin */
const DUZELTME_EN_COK = 200;

export interface DuzeltmeUrunu {
  id: number;
  ad: string;
  nitelik: string;
  barkod: string | null;
  sku: string | null;
  /** Okutmalar bu ürüne geçirilemez: arşivde ya da adetle satılmıyor */
  engel: "arsiv" | "birim" | null;
}

export interface DuzeltmeAramasi {
  urunler: DuzeltmeUrunu[];
  /** Gösterilenden çok ürün var */
  fazla: boolean;
  /** Barkoduyla ya da stok koduyla bulundu: tek ürün */
  kodla: boolean;
}

export interface DuzeltmeOnizlemesi {
  kod: string;
  urun: DuzeltmeUrunu;
  /** Geçecek okutma (geri alınmamış) ve adedi */
  okutma: number;
  adet: number;
  /** Ürünün bu belgedeki adedi, önce ve sonra */
  once: number;
  sonra: number;
}

/** Belgenin geri alınabilecek düzeltmesi; `adet` bugünkü net adedi */
export interface DuzeltmeSatiri {
  id: string;
  kod: string;
  urunId: number;
  urun: string;
  nitelik: string;
  adet: number;
  kisi: string;
}

export interface DuzeltmeSonucu {
  adet: number;
  /** Ürünün belgedeki bugünkü adedi */
  toplam: number;
  /** Yinelenen istek: düzeltme yazılmış, sonra bu kişi geri almış */
  geriAlindi: string | null;
}

type UrunSatiri = Pick<typeof s.perakendeUrunler.$inferSelect, "id" | "ad" | "barkod" | "sku" | "nitelikler" | "satisBirimi"> & { arsiv: boolean };
const urunOf = (u: UrunSatiri): DuzeltmeUrunu => ({
  id: u.id,
  ad: u.ad,
  nitelik: niteliklerOzeti(u.nitelikler),
  barkod: u.barkod,
  sku: u.sku,
  engel: u.arsiv ? "arsiv" : adetleSayilir(u.satisBirimi) ? null : "birim",
});
const urunAdi = (u: DuzeltmeUrunu) => [u.ad, u.nitelik].filter(Boolean).join(" · ");

const zUuid = z.uuid().transform((x) => x.toLowerCase());
const zKod = z.string().min(1).max(BARKOD_EN_COK).transform((x) => okutmaBarkodu(x) ?? x);
const zSayi = z.number().int().min(1).max(2_147_483_647);
const zSecim = z.object({ kod: zKod, urunId: zSayi });
const zDuzeltme = zSecim.extend({ id: zUuid, okutma: zSayi, adet: zSayi });
const zGeriAl = z.object({ duzeltmeId: zUuid, id: zUuid });
function oku<T>(sema: z.ZodType<T>, girdi: unknown): T {
  const p = sema.safeParse(girdi);
  if (!p.success) throw new UserError(M.gecersiz);
  return p.data;
}

/** Doğru ürünü arama: önce kod (barkod, stok kodu), yoksa ad. Arşivdeki de bulunur ki neden seçilemediği görünsün */
export async function duzeltmeUrunleri(kisi: StokKisisi, belgeId: number, arama: unknown, db: DB = getDb()): Promise<DuzeltmeAramasi> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  const metin = typeof arama === "string" ? arama.slice(0, 200) : "";
  const kodlu = await koduylaBul(kisi, belge.branchId, metin, db);
  const { urunler, fazla } = kodlu ? { urunler: [kodlu], fazla: false } : await adlaBul(kisi, belge.branchId, metin, db, ["stok.say"], true);
  return { urunler: urunler.map((u) => urunOf({ ...u, arsiv: u.arsivlendi !== null })), fazla, kodla: kodlu !== null };
}

const adetTopla = sql<string>`coalesce(sum(${o.adet}), 0)`;
async function urununAdedi(db: Exec, belgeId: number, urunId: number): Promise<number> {
  const [r] = await db.select({ n: adetTopla }).from(o).where(and(eq(o.belgeId, belgeId), eq(o.urunId, urunId)));
  return Math.max(0, Number(r.n));
}

/** Belge açıkken kodun bekleyen okutmaları bu ürüne geçebilir mi: önizleme ya da nedeniyle ret */
async function denetle(db: Exec, b: Belge, { kod, urunId }: z.infer<typeof zSecim>): Promise<DuzeltmeOnizlemesi> {
  if (!okutmayaAcikMi(b.durum)) throw new UserError(BELGE_KAPALI);
  const u = s.perakendeUrunler;
  const bastan = b.sayimBolumleri?.yeniden.find((x) => x.urunId === urunId);
  const canli = sql`${o.geriAlinan} is null and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`;
  const [[bekleyen], [satir], once] = await Promise.all([
    db
      .select({ adet: adetTopla, okutma: sql<number>`count(*) filter (where ${canli})::int`, eski: bastan ? sql<boolean>`coalesce(bool_or(${canli} and ${o.zaman} <= ${new Date(bastan.an).toISOString()}::timestamptz), false)` : sql<boolean>`false` })
      .from(o)
      .where(and(eq(o.belgeId, b.id), isNull(o.urunId), sql`${kodu} = ${kod}`)),
    db
      .select({ id: u.id, ad: u.ad, barkod: u.barkod, sku: u.sku, nitelikler: u.nitelikler, satisBirimi: u.satisBirimi, arsiv: sql<boolean>`${u.arsivlendiAt} is not null` })
      .from(u)
      .where(and(eq(u.branchId, b.branchId), eq(u.id, urunId))),
    urununAdedi(db, b.id, urunId),
  ]);
  const adet = Number(bekleyen.adet);
  if (adet <= 0) {
    const duzelten = b.barkodDuzeltmeleri?.findLast((x) => x.kod === kod && !x.geri);
    if (!duzelten) throw new UserError(M.beklemiyor);
    const [r] = await db.select({ ad: u.ad }).from(u).where(eq(u.id, duzelten.urunId));
    throw new UserError(M.baskasiDuzeltti(duzelten.kisi, r?.ad ?? ""));
  }
  if (!satir) throw new UserError(M.urunYok);
  const urun = urunOf(satir);
  if (urun.engel) throw new UserError(urun.engel === "arsiv" ? M.arsivde : M.birim);
  if (once + adet > SATIR_TOPLAM_EN_COK) throw new UserError(M.cok(SATIR_TOPLAM_EN_COK));
  // Baştan sayılan ürünün o andan önceki okutmaları kendiliğinden geri alınır (bolum-sayimi.ts): geçen adet kaybolurdu
  if (bekleyen.eski) throw new UserError(M.bastanSayiliyor);
  return { kod, urun, okutma: bekleyen.okutma, adet, once, sonra: once + adet };
}

/** Onaydan önce: kaç adet geçer, ürünün belgedeki adedi kaçtan kaça çıkar; geçemezse nedeni */
export async function barkodDuzeltmesiniOnizle(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<DuzeltmeOnizlemesi> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return denetle(db, belge, oku(zSecim, girdi));
}

/** Kilit sırası okutmanınkiyle aynı: şube → belge → depo */
async function kilitli<T>(db: DB, kisi: StokKisisi, belgeId: number, is: (tx: Tx, b: Belge, depoKapisi: () => Promise<unknown>) => Promise<T>): Promise<T> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    const sube = await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    return is(tx, b, () => depoluBelgeKapisi(tx, sube, b));
  });
}

const kayitlariYaz = (tx: Tx, b: Belge, barkodDuzeltmeleri: BarkodDuzeltmesi[]) => tx.update(s.magazaStokBelgeleri).set({ barkodDuzeltmeleri }).where(eq(s.magazaStokBelgeleri.id, b.id));

/**
 * Kodun belgedeki bekleyen okutmalarını ürüne geçirir. `okutma` ve `adet` önizlemenin sayılarıdır: arada okutma geldiyse ya da geri
 * alındıysa yazılmaz. `id` istemcinindir; aynı istek yeniden gelirse (belge arada kapanmış olsa da) ilkinin sonucu döner
 */
export async function barkoduDuzelt(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<DuzeltmeSonucu> {
  const g = oku(zDuzeltme, girdi);
  return kilitli(db, kisi, belgeId, async (tx, b, depoKapisi) => {
    const kayitlar = b.barkodDuzeltmeleri ?? [];
    const onceki = kayitlar.find((x) => x.id === g.id);
    if (onceki) {
      if (onceki.kod !== g.kod || onceki.urunId !== g.urunId) throw new UserError(M.gecersiz);
      return { adet: onceki.adet, toplam: await urununAdedi(tx, b.id, g.urunId), geriAlindi: onceki.geri?.kisi ?? null };
    }
    const p = await denetle(tx, b, g);
    if (p.okutma !== g.okutma || p.adet !== g.adet) throw new UserError(M.okutmaDegisti(p.adet));
    if (kayitlar.length >= DUZELTME_EN_COK) throw new UserError(M.cokDuzeltme(DUZELTME_EN_COK));
    await depoKapisi();
    const an = new Date();
    // Geri alınmış okutma ve geri alması da birlikte geçer: ikisi ayrı ürünlerde kalırsa toplamlar şaşar
    await tx
      .update(o)
      .set({ urunId: g.urunId, baglandiAt: null, duzeltmeId: g.id })
      .where(and(eq(o.belgeId, b.id), isNull(o.urunId), sql`${kodu} = ${g.kod}`));
    await kayitlariYaz(tx, b, [...kayitlar, { id: g.id, kod: g.kod, urunId: g.urunId, okutma: p.okutma, adet: p.adet, kisiId: kisi.id, kisi: kisi.name.slice(0, KISI_ADI_EN_COK), an: an.toISOString() }]);
    await gecmiseYaz(tx, kisi, b.branchId, "Okutulan barkod düzeltildi", `${belgeEtiketi(b)}: ${g.kod} → ${urunAdi(p.urun)}${p.urun.barkod ? ` (${p.urun.barkod})` : ""}, ${p.adet} adet (${p.okutma} okutma)`);
    if (bolumSayimiMi(b)) await okutmalariEsitle(tx, b, kisi, an);
    return { adet: p.adet, toplam: p.sonra, geriAlindi: null };
  });
}

/**
 * Düzeltmeyi geri alır: okutmaları (sonradan yapılmış geri almaları ve yeni adetleri dahil) yeniden bilinmeyen barkod olur. Kod o
 * arada bir ürüne tanıtıldıysa okutmalar bekleyen her okutma gibi ona bağlanır (`eslesen`)
 */
export async function barkodDuzeltmesiniGeriAl(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<{ kod: string; adet: number; eslesen: number }> {
  const g = oku(zGeriAl, girdi);
  return kilitli(db, kisi, belgeId, async (tx, b, depoKapisi) => {
    const kayitlar = b.barkodDuzeltmeleri ?? [];
    const d = kayitlar.find((x) => x.id === g.duzeltmeId);
    if (!d) throw new UserError(M.duzeltmeYok);
    if (d.geri) {
      if (d.geri.id !== g.id) throw new UserError(M.zatenGeriAlindi(d.geri.kisi));
      return { kod: d.kod, adet: d.geri.adet, eslesen: d.geri.eslesen };
    }
    if (!okutmayaAcikMi(b.durum)) throw new UserError(BELGE_KAPALI);
    await depoKapisi();
    const an = new Date();
    const satirlar = await tx
      .update(o)
      .set({ urunId: null, duzeltmeId: null })
      .where(and(eq(o.belgeId, b.id), eq(o.duzeltmeId, d.id)))
      .returning({ adet: o.adet });
    const adet = satirlar.reduce((n, x) => n + x.adet, 0);
    const [u] = await tx.select({ ad: s.perakendeUrunler.ad, nitelikler: s.perakendeUrunler.nitelikler }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, d.urunId));
    const ad = u ? [u.ad, niteliklerOzeti(u.nitelikler)].filter(Boolean).join(" · ") : String(d.urunId);
    await gecmiseYaz(tx, kisi, b.branchId, "Barkod düzeltmesi geri alındı", `${belgeEtiketi(b)}: ${d.kod} yeniden bilinmeyen barkod, ${adet} adet (${ad} ürününden çıktı)`);
    const { okutma: eslesen } = await bekleyenOkutmalariBagla(tx, kisi, b.branchId, [b], (kod) => kod === d.kod);
    await kayitlariYaz(tx, b, kayitlar.map((x) => (x.id === d.id ? { ...x, geri: { id: g.id, kisi: kisi.name.slice(0, KISI_ADI_EN_COK), an: an.toISOString(), adet, eslesen } } : x)));
    if (bolumSayimiMi(b)) await okutmalariEsitle(tx, b, kisi, an);
    return { kod: d.kod, adet, eslesen };
  });
}

/** Belgenin düzeltmeleri, kapanmış belgede de: ilk okutulan kod görünür kalır */
export async function duzeltmeleriOku(kisi: StokKisisi, belgeId: number, db: DB = getDb()): Promise<DuzeltmeSatiri[]> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  return belgeninDuzeltmeleri(db, belge);
}

/** Belgenin geri alınabilecek düzeltmeleri, yapılış sırasıyla: geri alınan ve okutmalarının hepsi geri alınmış olan yok */
export async function belgeninDuzeltmeleri(db: Exec, b: Pick<Belge, "id" | "barkodDuzeltmeleri">): Promise<DuzeltmeSatiri[]> {
  const l = (b.barkodDuzeltmeleri ?? []).filter((x) => !x.geri);
  if (!l.length) return [];
  const u = s.perakendeUrunler;
  const [adetler, urunler] = await Promise.all([
    db
      .select({ id: o.duzeltmeId, n: adetTopla })
      .from(o)
      .where(and(eq(o.belgeId, b.id), inArray(o.duzeltmeId, l.map((x) => x.id))))
      .groupBy(o.duzeltmeId),
    db.select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler }).from(u).where(inArray(u.id, [...new Set(l.map((x) => x.urunId))])),
  ]);
  const adetOf = new Map(adetler.map((x) => [x.id, Number(x.n)]));
  const urunOf_ = new Map(urunler.map((x) => [x.id, x]));
  return l.flatMap((x) => {
    const adet = adetOf.get(x.id) ?? 0;
    const urun = urunOf_.get(x.urunId);
    return adet > 0 && urun ? [{ id: x.id, kod: x.kod, urunId: x.urunId, urun: urun.ad, nitelik: niteliklerOzeti(urun.nitelikler), adet, kisi: x.kisi }] : [];
  });
}
