import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { gecenOkutmalar, type BolunenOkutma } from "@/lib/perakende/bolunen-okutma";
import { okutmaYeri } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { adetleSayilir, BARKOD_EN_COK, BELGE_KAPALI, KISI_ADI_EN_COK, okutmaBarkodu, SATIR_TOPLAM_EN_COK } from "@/lib/perakende/stok-belgesi";
import { DUZELTME_CIHAZ_ONEKI } from "@/lib/perakende/sayim-onay";
import { getDb, schema as s, type DB } from "@/server/db";
import type { BarkodDuzeltmesi } from "@/server/db/schema/perakende";
import { UserError } from "@/server/user-error";

import { bolumSayimiMi } from "./bolum-sayimi";
import { depolarinBolumleri } from "./depo-bolumu";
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
 * Katalogda olan ama yanlış okutulmuş ürünün okutmaları da (`kaynakUrunId`), hepsi ya da bir kısmı, aynı yolla geçer: en yeni okutma
 * önce, fazlası olan okutma ikiye bölünür (`okutmayiBol`). Belgenin toplam adedi hiçbir yolda değişmez.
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
  /** Okutulan kod; yanlış okutulan üründe ürünün barkodu, stok kodu ya da adı */
  kod: string;
  urun: DuzeltmeUrunu;
  /** Geçecek okutma (geri alınmamış) ve adedi */
  okutma: number;
  adet: number;
  /** Ürünün bu belgedeki adedi, önce ve sonra */
  once: number;
  sonra: number;
  /** Yanlış okutulan ürünün bu belgedeki adedi; bilinmeyen kodun düzeltmesinde anahtar yok */
  kaynak?: { once: number; sonra: number };
}

/** Yanlış okutulan ürün: pencere kaç adet geçeceğini, gerekirse hangi bölümden olduğunu bununla sorar */
export interface DuzeltmeKaynagi {
  urun: DuzeltmeUrunu;
  /** Ürünün belgedeki adedi ve bunun geçirilebileceği (kalanı daha önce düzeltilmiş) */
  adet: number;
  gecebilir: number;
  /** Geçirilebilecekler birden çok bölümdeyse bölümler (`id` null: bölümsüz); bölüm sayımında adet yazılmaz. Tek bölümde boş */
  bolumler: { id: number | null; ad: string | null; adet: number | null }[];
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
  /** Yanlış okutulan ürün; bilinmeyen kodun düzeltmesinde anahtar yok */
  kaynak?: string;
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
const urunAdi = (u: Pick<DuzeltmeUrunu, "ad" | "nitelik">) => [u.ad, u.nitelik].filter(Boolean).join(" · ");

const kodluAd = (u: DuzeltmeUrunu) => `${urunAdi(u)}${u.barkod ? ` (${u.barkod})` : ""}`;

const zUuid = z.uuid().transform((x) => x.toLowerCase());
const zKod = z.string().min(1).max(BARKOD_EN_COK).transform((x) => okutmaBarkodu(x) ?? x);
const zSayi = z.number().int().min(1).max(2_147_483_647);
const zKodSecimi = z.object({ kod: zKod, urunId: zSayi });
/**
 * `adet` yoksa geçirilebileceklerin hepsi; `bolumId` null: bölümsüz okutulanlar, yoksa bölüm seçilmedi. Bölüm adetsiz sorulmaz: bölüm
 * sayımında bölümün adedi yanıta girerdi
 */
const zUrunSecimi = z.object({ kaynakUrunId: zSayi, urunId: zSayi, adet: zSayi.optional(), bolumId: zSayi.nullish() });
type KodSecimi = z.infer<typeof zKodSecimi>;
type UrunSecimi = z.infer<typeof zUrunSecimi>;
const zSecim = z.union([zUrunSecimi.refine((x) => x.bolumId === undefined || x.adet !== undefined), zKodSecimi]);
const zDuzeltme = z.union([zUrunSecimi.extend({ id: zUuid, adet: zSayi, kaynakAdet: zSayi }), zKodSecimi.extend({ id: zUuid, okutma: zSayi, adet: zSayi })]);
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

const canli = sql`${o.geriAlinan} is null and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`;

async function urunOku(db: Exec, b: Belge, urunId: number): Promise<DuzeltmeUrunu | null> {
  const u = s.perakendeUrunler;
  const [r] = await db
    .select({ id: u.id, ad: u.ad, barkod: u.barkod, sku: u.sku, nitelikler: u.nitelikler, satisBirimi: u.satisBirimi, arsiv: sql<boolean>`${u.arsivlendiAt} is not null` })
    .from(u)
    .where(and(eq(u.branchId, b.branchId), eq(u.id, urunId)));
  return r ? urunOf(r) : null;
}

/** Okutmaların geçeceği ürün: bu mağazanın, satışta, adetle satılan ve sınırı aşmayacak ürünü */
function hedefDenetle(urun: DuzeltmeUrunu | null, once: number, adet: number): DuzeltmeUrunu {
  if (!urun) throw new UserError(M.urunYok);
  if (urun.engel) throw new UserError(urun.engel === "arsiv" ? M.arsivde : M.birim);
  if (once + adet > SATIR_TOPLAM_EN_COK) throw new UserError(M.cok(SATIR_TOPLAM_EN_COK));
  return urun;
}

/** Belge açıkken kodun bekleyen okutmaları bu ürüne geçebilir mi: önizleme ya da nedeniyle ret */
async function koduDenetle(db: Exec, b: Belge, { kod, urunId }: KodSecimi): Promise<DuzeltmeOnizlemesi> {
  const bastan = b.sayimBolumleri?.yeniden.find((x) => x.urunId === urunId);
  const [[bekleyen], satir, once] = await Promise.all([
    db
      .select({ adet: adetTopla, okutma: sql<number>`count(*) filter (where ${canli})::int`, eski: bastan ? sql<boolean>`coalesce(bool_or(${canli} and ${o.zaman} <= ${new Date(bastan.an).toISOString()}::timestamptz), false)` : sql<boolean>`false` })
      .from(o)
      .where(and(eq(o.belgeId, b.id), isNull(o.urunId), sql`${kodu} = ${kod}`)),
    urunOku(db, b, urunId),
    urununAdedi(db, b.id, urunId),
  ]);
  const adet = Number(bekleyen.adet);
  if (adet <= 0) {
    const duzelten = b.barkodDuzeltmeleri?.findLast((x) => x.kod === kod && x.kaynakUrunId === undefined && !x.geri);
    throw new UserError(duzelten ? M.baskasiDuzeltti(duzelten.kisi, (await urunOku(db, b, duzelten.urunId))?.ad ?? "") : M.beklemiyor);
  }
  const urun = hedefDenetle(satir, once, adet);
  // Baştan sayılan ürünün o andan önceki okutmaları kendiliğinden geri alınır (bolum-sayimi.ts): geçen adet kaybolurdu
  if (bekleyen.eski) throw new UserError(M.bastanSayiliyor);
  return { kod, urun, okutma: bekleyen.okutma, adet, once, sonra: once + adet };
}

/**
 * Yanlış okutulan ürünün geçirilebilecek okutmaları, en yenisi önce: bir kısmı geçince ürünün ilk okutma anı (beklenen stok ona
 * bağlı) eskilerde kalır. Düzeltmeyle gelmiş okutma ikinci kez geçmez: geri alınınca hangi ürüne döneceği karışırdı
 */
async function kaynagiOku(db: Exec, b: Belge, urunId: number) {
  const [urun, toplam, okutmalar] = await Promise.all([
    urunOku(db, b, urunId),
    urununAdedi(db, b.id, urunId),
    db
      .select({ id: o.id, adet: o.adet, bolumId: o.bolumId, bolum: o.bolum, zaman: o.zaman })
      .from(o)
      .where(and(eq(o.belgeId, b.id), eq(o.urunId, urunId), isNull(o.duzeltmeId), canli))
      .orderBy(sql`${o.zaman} desc, ${o.id} desc`),
  ]);
  if (!urun || toplam <= 0) {
    const duzelten = b.barkodDuzeltmeleri?.findLast((x) => x.kaynakUrunId === urunId && !x.geri);
    throw new UserError(duzelten ? M.urunuBaskasiDuzeltti(duzelten.kisi, (await urunOku(db, b, duzelten.urunId))?.ad ?? "") : M.urunBeklemiyor);
  }
  const gecebilir = okutmalar.reduce((n, x) => n + x.adet, 0);
  if (!gecebilir) throw new UserError(M.hepsiDuzeltilmis);
  const bolumde = new Map<number | null, number>();
  for (const x of okutmalar) bolumde.set(x.bolumId, (bolumde.get(x.bolumId) ?? 0) + x.adet);
  return { urun, toplam, gecebilir, okutmalar, bolumde };
}

/** Belge açıkken yanlış okutulan ürünün okutmaları (hepsi, bir kısmı, bir bölümdekiler) bu ürüne geçebilir mi */
async function urunuDenetle(db: Exec, b: Belge, g: UrunSecimi & { kaynakAdet?: number }): Promise<{ onizleme: DuzeltmeOnizlemesi; kaynak: DuzeltmeUrunu; gecen: ReturnType<typeof gecenOkutmalar> }> {
  if (g.kaynakUrunId === g.urunId) throw new UserError(M.ayniUrun);
  const k = await kaynagiOku(db, b, g.kaynakUrunId);
  if (g.kaynakAdet !== undefined && g.kaynakAdet !== k.toplam) throw new UserError(M.urunOkutmasiDegisti(k.toplam));
  const adet = g.adet ?? k.gecebilir;
  if (adet > k.gecebilir) throw new UserError(k.gecebilir < k.toplam ? M.duzeltilmisVar(k.gecebilir) : M.urundeAz(k.gecebilir));
  if (g.bolumId === undefined) {
    if (adet < k.gecebilir && k.bolumde.size > 1) throw new UserError(M.bolumSec);
  } else {
    const bolumde = k.bolumde.get(g.bolumId) ?? 0;
    // Bölüm sayımında bölümün adedi okutma ekranında kimseye yazılmaz
    if (!bolumde || adet > bolumde) throw new UserError(bolumSayimiMi(b) ? M.bolumdeYetmiyor : M.bolumdeAz(bolumde));
  }
  const [hedef, once] = await Promise.all([urunOku(db, b, g.urunId), urununAdedi(db, b.id, g.urunId)]);
  const urun = hedefDenetle(hedef, once, adet);
  const gecen = gecenOkutmalar(g.bolumId === undefined ? k.okutmalar : k.okutmalar.filter((x) => x.bolumId === g.bolumId), adet);
  const idler = new Set(gecen.bolunen ? [...gecen.tam, gecen.bolunen.id] : gecen.tam);
  // Baştan sayılan ürünün o andan önceki okutmaları kendiliğinden geri alınır (bolum-sayimi.ts): geçen adet kaybolurdu
  const bastan = b.sayimBolumleri?.yeniden.find((x) => x.urunId === g.urunId);
  if (bastan && k.okutmalar.some((x) => idler.has(x.id) && x.zaman <= new Date(bastan.an))) throw new UserError(M.urunBastanSayiliyor);
  return {
    onizleme: { kod: k.urun.barkod ?? k.urun.sku ?? k.urun.ad, urun, okutma: idler.size, adet, once, sonra: once + adet, kaynak: { once: k.toplam, sonra: k.toplam - adet } },
    kaynak: k.urun,
    gecen,
  };
}

function acikOlsun(b: Belge): void {
  if (!okutmayaAcikMi(b.durum)) throw new UserError(BELGE_KAPALI);
}

/** Yanlış okutulan ürünün belgedeki adedi, geçirilebilecekleri ve birden çoksa bölümleri */
export async function duzeltmeKaynagi(kisi: StokKisisi, belgeId: number, urunId: unknown, db: DB = getDb()): Promise<DuzeltmeKaynagi> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const id = oku(zSayi, urunId);
  acikOlsun(belge);
  const k = await kaynagiOku(db, belge, id);
  const yer = k.bolumde.size > 1 ? okutmaYeri(belge) : null;
  const sirali = yer ? await depolarinBolumleri(db, belge.branchId, [yer.yer]) : [];
  return {
    urun: k.urun,
    adet: k.toplam,
    gecebilir: k.gecebilir,
    bolumler: [...sirali, { id: null, ad: null }].flatMap((x) => {
      const adet = k.bolumde.get(x.id);
      return adet === undefined || !yer ? [] : [{ id: x.id, ad: x.ad, adet: bolumSayimiMi(belge) ? null : adet }];
    }),
  };
}

/** Onaydan önce: kaç adet geçer, ürünün belgedeki adedi kaçtan kaça çıkar; geçemezse nedeni */
export async function barkodDuzeltmesiniOnizle(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<DuzeltmeOnizlemesi> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const g = oku(zSecim, girdi);
  acikOlsun(belge);
  return "kaynakUrunId" in g ? (await urunuDenetle(db, belge, g)).onizleme : koduDenetle(db, belge, g);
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
 * 10 adetlik okutmanın 4'ü geçecek: okutma geri alınır, yerine aynı bölüm, not, an, kişi ve cihazla 6 (eski üründe) ve 4 (doğru
 * üründe) yazılır. Kopyayı veritabanı yapar: anlar mikrosaniyesine kadar aynı kalır, ilk okutma anı oynamaz. Geri alan satır
 * düzeltenindir, cihazı ayrılmış önek taşır (hiçbir telefon gönderemez)
 */
async function okutmayiBol(tx: Tx, b: Belge, kisi: StokKisisi, x: { id: string; gecen: number; kalan: number }, urunId: number, duzeltmeId: string, an: Date): Promise<BolunenOkutma> {
  const yeni: BolunenOkutma = { asil: x.id, kalan: randomUUID(), gecen: randomUUID() };
  const zaman = an.toISOString();
  await tx.execute(sql`
    insert into magaza_stok_okutmalari (id, belge_id, urun_id, barkod, barkod_norm, adet, geri_alinan, bolum, bolum_id, kisi_id, kisi_adi, cihaz, zaman, istemci_zamani, varis_at, baglandi_at)
    select ${randomUUID()}::uuid, o.belge_id, o.urun_id, o.barkod, o.barkod_norm, -o.adet, o.id, o.bolum, o.bolum_id, ${kisi.id}::int, ${kisi.name.slice(0, KISI_ADI_EN_COK)}, ${`${DUZELTME_CIHAZ_ONEKI}${b.id}`},
      ${zaman}::timestamptz, ${zaman}::timestamptz, ${zaman}::timestamptz, o.baglandi_at
    from magaza_stok_okutmalari o where o.id = ${x.id}::uuid`);
  await tx.execute(sql`
    insert into magaza_stok_okutmalari (id, belge_id, urun_id, barkod, barkod_norm, adet, bolum, bolum_id, "not", kisi_id, kisi_adi, cihaz, cihaz_adi, zaman, istemci_zamani, varis_at, gec, baglandi_at, duzeltme_id)
    select v.id, o.belge_id, coalesce(v.urun_id, o.urun_id), o.barkod, o.barkod_norm, v.adet, o.bolum, o.bolum_id, o."not", o.kisi_id, o.kisi_adi, o.cihaz, o.cihaz_adi, o.zaman, o.istemci_zamani, o.varis_at, o.gec, o.baglandi_at, v.duzeltme_id
    from magaza_stok_okutmalari o
    cross join (values (${yeni.kalan}::uuid, ${x.kalan}::int, null::int, null::uuid), (${yeni.gecen}::uuid, ${x.gecen}::int, ${urunId}::int, ${duzeltmeId}::uuid)) v(id, adet, urun_id, duzeltme_id)
    where o.id = ${x.id}::uuid`);
  return yeni;
}

/**
 * Kodun belgedeki bekleyen okutmalarını ya da yanlış okutulan ürünün okutmalarını (hepsi ya da `adet` kadarı) ürüne geçirir. `okutma`,
 * `adet` ve `kaynakAdet` önizlemenin sayılarıdır: arada okutma geldiyse ya da geri alındıysa yazılmaz. `id` istemcinindir; aynı istek
 * yeniden gelirse (belge arada kapanmış olsa da) ilkinin sonucu döner
 */
export async function barkoduDuzelt(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<DuzeltmeSonucu> {
  const g = oku(zDuzeltme, girdi);
  return kilitli(db, kisi, belgeId, async (tx, b, depoKapisi) => {
    const kayitlar = b.barkodDuzeltmeleri ?? [];
    const onceki = kayitlar.find((x) => x.id === g.id);
    if (onceki) {
      const ayni = onceki.urunId === g.urunId && ("kaynakUrunId" in g ? onceki.kaynakUrunId === g.kaynakUrunId && onceki.adet === g.adet : onceki.kaynakUrunId === undefined && onceki.kod === g.kod);
      if (!ayni) throw new UserError(M.gecersiz);
      return { adet: onceki.adet, toplam: await urununAdedi(tx, b.id, g.urunId), geriAlindi: onceki.geri?.kisi ?? null };
    }
    acikOlsun(b);
    const an = new Date();
    const kaydet = async (p: DuzeltmeOnizlemesi, ek: Pick<BarkodDuzeltmesi, "kaynakUrunId" | "bolunen">, eylem: string, detay: string): Promise<DuzeltmeSonucu> => {
      await kayitlariYaz(tx, b, [...kayitlar, { id: g.id, kod: p.kod, urunId: g.urunId, okutma: p.okutma, adet: p.adet, kisiId: kisi.id, kisi: kisi.name.slice(0, KISI_ADI_EN_COK), an: an.toISOString(), ...ek }]);
      await gecmiseYaz(tx, kisi, b.branchId, eylem, `${belgeEtiketi(b)}: ${detay}`);
      if (bolumSayimiMi(b)) await okutmalariEsitle(tx, b, kisi, an);
      return { adet: p.adet, toplam: p.sonra, geriAlindi: null };
    };
    const yerVar = () => {
      if (kayitlar.length >= DUZELTME_EN_COK) throw new UserError(M.cokDuzeltme(DUZELTME_EN_COK));
      return depoKapisi();
    };
    if ("kaynakUrunId" in g) {
      const { onizleme: p, kaynak, gecen } = await urunuDenetle(tx, b, g);
      await yerVar();
      if (gecen.tam.length) {
        await tx
          .update(o)
          .set({ urunId: g.urunId, duzeltmeId: g.id })
          .where(and(eq(o.belgeId, b.id), sql`${o.id} = any(${`{${gecen.tam.join(",")}}`}::uuid[])`));
      }
      const bolunen = gecen.bolunen ? await okutmayiBol(tx, b, kisi, gecen.bolunen, g.urunId, g.id, an) : undefined;
      return kaydet(
        p,
        { kaynakUrunId: g.kaynakUrunId, ...(bolunen ? { bolunen } : {}) },
        "Yanlış okutulan ürün düzeltildi",
        `${kodluAd(kaynak)} → ${kodluAd(p.urun)}, ${p.adet} adet (${p.kaynak!.once} yerine ${p.kaynak!.sonra}, ${p.once} yerine ${p.sonra})`,
      );
    }
    const p = await koduDenetle(tx, b, g);
    if (p.okutma !== g.okutma || p.adet !== g.adet) throw new UserError(M.okutmaDegisti(p.adet));
    await yerVar();
    // Geri alınmış okutma ve geri alması da birlikte geçer: ikisi ayrı ürünlerde kalırsa toplamlar şaşar
    await tx
      .update(o)
      .set({ urunId: g.urunId, baglandiAt: null, duzeltmeId: g.id })
      .where(and(eq(o.belgeId, b.id), isNull(o.urunId), sql`${kodu} = ${g.kod}`));
    return kaydet(p, {}, "Okutulan barkod düzeltildi", `${g.kod} → ${kodluAd(p.urun)}, ${p.adet} adet (${p.okutma} okutma)`);
  });
}

/**
 * Düzeltmeyi geri alır: okutmaları (sonradan yapılmış geri almaları ve yeni adetleri dahil) yeniden bilinmeyen barkod olur ya da
 * yanlış okutulan ürüne döner; sonradan gelen okutmalar yerinde kalır, bölünmüş okutma birleştirilmez. Kod o arada bir ürüne
 * tanıtıldıysa okutmalar bekleyen her okutma gibi ona bağlanır (`eslesen`)
 */
export async function barkodDuzeltmesiniGeriAl(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<{ kod: string; adet: number; eslesen: number; kaynak?: string }> {
  const g = oku(zGeriAl, girdi);
  return kilitli(db, kisi, belgeId, async (tx, b, depoKapisi) => {
    const kayitlar = b.barkodDuzeltmeleri ?? [];
    const d = kayitlar.find((x) => x.id === g.duzeltmeId);
    if (!d) throw new UserError(M.duzeltmeYok);
    const kaynakUrun = d.kaynakUrunId === undefined ? null : await urunOku(tx, b, d.kaynakUrunId);
    const kaynak = d.kaynakUrunId === undefined ? {} : { kaynak: kaynakUrun ? urunAdi(kaynakUrun) : d.kod };
    if (d.geri) {
      if (d.geri.id !== g.id) throw new UserError(M.zatenGeriAlindi(d.geri.kisi));
      return { kod: d.kod, adet: d.geri.adet, eslesen: d.geri.eslesen, ...kaynak };
    }
    acikOlsun(b);
    await depoKapisi();
    const an = new Date();
    if (d.kaynakUrunId !== undefined) await kaynagaDonebilir(tx, b, d.id, d.kaynakUrunId, kaynak.kaynak!);
    const satirlar = await tx
      .update(o)
      .set({ urunId: d.kaynakUrunId ?? null, duzeltmeId: null })
      .where(and(eq(o.belgeId, b.id), eq(o.duzeltmeId, d.id)))
      .returning({ adet: o.adet });
    const adet = satirlar.reduce((n, x) => n + x.adet, 0);
    const hedef = await urunOku(tx, b, d.urunId);
    const ad = hedef ? urunAdi(hedef) : String(d.urunId);
    if (kaynak.kaynak !== undefined) await gecmiseYaz(tx, kisi, b.branchId, "Yanlış ürün düzeltmesi geri alındı", `${belgeEtiketi(b)}: ${adet} adet yeniden ${kaynak.kaynak} (${ad} ürününden çıktı)`);
    else await gecmiseYaz(tx, kisi, b.branchId, "Barkod düzeltmesi geri alındı", `${belgeEtiketi(b)}: ${d.kod} yeniden bilinmeyen barkod, ${adet} adet (${ad} ürününden çıktı)`);
    const { okutma: eslesen } = d.kaynakUrunId === undefined ? await bekleyenOkutmalariBagla(tx, kisi, b.branchId, [b], (kod) => kod === d.kod) : { okutma: 0 };
    await kayitlariYaz(tx, b, kayitlar.map((x) => (x.id === d.id ? { ...x, geri: { id: g.id, kisi: kisi.name.slice(0, KISI_ADI_EN_COK), an: an.toISOString(), adet, eslesen } } : x)));
    if (bolumSayimiMi(b)) await okutmalariEsitle(tx, b, kisi, an);
    return { kod: d.kod, adet, eslesen, ...kaynak };
  });
}

/** Düzeltmenin okutmaları yanlış okutulan ürüne dönebilir mi: toplamı sınırı aşmaz, ürün o arada baştan saydırılmamıştır */
async function kaynagaDonebilir(tx: Tx, b: Belge, duzeltmeId: string, urunId: number, ad: string): Promise<void> {
  const [donen, toplam] = await Promise.all([
    tx.select({ adet: o.adet, zaman: o.zaman }).from(o).where(and(eq(o.belgeId, b.id), eq(o.duzeltmeId, duzeltmeId), canli)),
    urununAdedi(tx, b.id, urunId),
  ]);
  if (toplam + donen.reduce((n, x) => n + x.adet, 0) > SATIR_TOPLAM_EN_COK) throw new UserError(M.cok(SATIR_TOPLAM_EN_COK));
  const bastan = b.sayimBolumleri?.yeniden.find((x) => x.urunId === urunId);
  if (bastan && donen.some((x) => x.zaman <= new Date(bastan.an))) throw new UserError(M.kaynakBastanSayiliyor(ad));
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
    db.select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler }).from(u).where(inArray(u.id, [...new Set(l.flatMap((x) => [x.urunId, x.kaynakUrunId ?? x.urunId]))])),
  ]);
  const adetOf = new Map(adetler.map((x) => [x.id, Number(x.n)]));
  const urunOf_ = new Map(urunler.map((x) => [x.id, x]));
  return l.flatMap((x) => {
    const adet = adetOf.get(x.id) ?? 0;
    const urun = urunOf_.get(x.urunId);
    const kaynak = x.kaynakUrunId === undefined ? undefined : urunOf_.get(x.kaynakUrunId);
    return adet > 0 && urun
      ? [{ id: x.id, kod: x.kod, urunId: x.urunId, urun: urun.ad, nitelik: niteliklerOzeti(urun.nitelikler), adet, kisi: x.kisi, ...(kaynak ? { kaynak: urunAdi({ ad: kaynak.ad, nitelik: niteliklerOzeti(kaynak.nitelikler) }) } : {}) }]
      : [];
  });
}
