"use server";

import { z } from "zod";

import { BOLUM_AD_BOS, BOLUM_AD_UZUN, type BolumTasimaGirdisi, type OkutmaBolumuSecimi } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_YOK } from "@/lib/perakende/ic-depo";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import {
  bolumArsivle,
  bolumdekiler,
  bolumGeriAl,
  bolumKaydet,
  bolumleriEkle,
  bolumTasi,
  bolumTasimalari,
  bolumTasimasininUrunleri,
  depoBolumleriniListele,
  esanlamliUrunler,
  urununBolumleri,
  type Bolumdekiler,
  type BulunanBolum,
  type UrununBolumleri,
} from "@/server/perakende/depo-bolumu";
import { okutmaBolumuDegistir } from "@/server/perakende/stok-belgesi";
import { yeniBolumEkle } from "@/server/perakende/yer-bolumleri";

import { attempt, UserError, type ActionResult } from "./util";

/**
 * Bölümlerin sunucu eylemleri (docs/MAGAZA-STOK.md › Depo bölümleri, Mağaza'nın bölümleri): ince sarmalayıcı. Bölümleri düzenlemek
 * `stok.onay` (yönetici, müdür), sayarken yeni ad eklemek, belgede okutmaların bölümünü değiştirmek ve stoğu bölümler arasında
 * taşımak `stok.say` ister; asıl kural veri katmanında (src/server/perakende/depo-bolumu.ts, yer-bolumleri.ts, stok-belgesi.ts ›
 * okutmaBolumuDegistir): şube ve depo kapsamı, ad tekilliği, sınır, arşiv kuralı, belgenin okutmaya açık oluşu. Hata cümlesi veri
 * katmanının Türkçe cümlesidir; ekran onu şubenin dilinde yazar (src/lib/perakende/depo-bolumu-metin.ts › depoBolumuHatasi)
 */

const zSubeId = z.string({ message: magazaHata.tr.ortak.subeSecin }).min(1, { message: magazaHata.tr.ortak.subeSecin }).max(64, { message: magazaHata.tr.ortak.subeYok });
const zYer = z.number({ message: DEPO_YOK }).int({ message: DEPO_YOK }).min(1, { message: DEPO_YOK }).max(2_147_483_647, { message: DEPO_YOK }).nullable();
/** Uzunluğun sınırı kuralın cümlesiyle döner (`bolumAdiKarari`); burada yalnız gövde sınırı */
const zAd = z.string({ message: BOLUM_AD_BOS }).max(500, { message: BOLUM_AD_UZUN });
const zBelgeId = z.number({ message: magazaHata.tr.belge.sec }).int({ message: magazaHata.tr.belge.yok }).min(1, { message: magazaHata.tr.belge.yok }).max(2_147_483_647, { message: magazaHata.tr.belge.yok });

/** Deponun bölümleri (arşivdekiler dahil), her birinin ürün ve adedi, Bölümsüz */
export async function magazaDepoBolumleriListele(subeId: string, depoId: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => depoBolumleriniListele(me, zSubeId.parse(subeId), depoId, getDb()));
  });
}

/** Yeni bölüm (`id` yok) ya da adını değiştir; `yer` null: Mağaza */
export async function magazaDepoBolumuKaydet(subeId: string, yer: number | null, girdi: unknown) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => bolumKaydet(me, zSubeId.parse(subeId), yer, girdi, getDb()));
  });
}

/** Birden çok bölümü tek seferde aç; yerde zaten olan ad atlanır */
export async function magazaDepoBolumleriniEkle(subeId: string, yer: number | null, girdi: unknown) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => bolumleriEkle(me, zSubeId.parse(subeId), yer, girdi, getDb()));
  });
}

/** Bölümü arşivle (onu kullanan açık belge, depoda ayrıca içinde stok yokken) */
export async function magazaDepoBolumuArsivle(subeId: string, yer: number | null, id: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => bolumArsivle(me, zSubeId.parse(subeId), yer, id, getDb()));
  });
}

/** Arşivdeki bölümü geri getir */
export async function magazaDepoBolumuGeriAl(subeId: string, yer: number | null, id: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => bolumGeriAl(me, zSubeId.parse(subeId), yer, id, getDb()));
  });
}

/**
 * Sayım açarken ya da sayarken yazılan yeni bölüm adı (`stok.say`); `yer` null: Mağaza, `belgeId`: süren sayım. Aynı ad kaç kez
 * gelirse gelsin tek bölümdür. `kesin`: sunucu adı reddetti; değilse sonuç bilinmiyor, ad okutmalarla yeniden gider
 */
export async function magazaBolumuEkle(subeId: string, yer: number | null, ad: string, belgeId?: number): Promise<ActionResult<BulunanBolum> & { kesin?: boolean }> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return kesinSonuc(() => yeniBolumEkle(me, zSubeId.parse(subeId), zYer.parse(yer), zAd.parse(ad), belgeId === undefined ? null : zBelgeId.parse(belgeId), getDb()));
  });
}

/** Belgede okutmaların bölümü: tek okutma ya da bir bölümde okutulanlar (istenirse tek ürün); hedef null ise Bölümsüz */
export async function magazaOkutmaBolumuDegistir(belgeId: number, secim: OkutmaBolumuSecimi, hedefBolumId: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => okutmaBolumuDegistir(me, zBelgeId.parse(belgeId), secim, hedefBolumId, getDb()));
  });
}

/**
 * Bir bölümün (null: Bölümsüz) taşınabilecek ürünleri ve adetleri. `urunId` (eksi Bölümsüz'ü düzeltilen ürün) verilince ürünün
 * bölümleri ve o anki eksik adedi de
 */
export async function magazaBolumdekiler(subeId: string, depoId: number, kaynakBolumId: number | null, urunId?: number): Promise<ActionResult<Bolumdekiler & { urun?: UrununBolumleri | null }>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(async () => {
      const sube = zSubeId.parse(subeId);
      const liste = await bolumdekiler(me, sube, depoId, kaynakBolumId, getDb());
      return urunId === undefined ? liste : { ...liste, urun: await urununBolumleri(me, sube, depoId, urunId, getDb()) };
    });
  });
}

/** Dili Türkçe olmayan mağazada aramaya eşanlamlısıyla uyan ürünlerin kimlikleri (stok yok) */
export async function magazaTasimadaAra(subeId: string, arama: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => esanlamliUrunler(me, zSubeId.parse(subeId), arama, getDb()));
  });
}

/** Deponun geçmiş taşımaları, en yenisi önce; `once`: önceki sayfanın `sonraki`'si */
export async function magazaBolumTasimalari(subeId: string, depoId: number, once?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => bolumTasimalari(me, zSubeId.parse(subeId), depoId, once ?? null, getDb()));
  });
}

/** Geçmiş bir taşımanın ürünleri ve adetleri; `sira` geçmişteki satırınki */
export async function magazaBolumTasimasininUrunleri(subeId: string, sira: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => bolumTasimasininUrunleri(me, zSubeId.parse(subeId), sira, getDb()));
  });
}

/**
 * Bölümler arası taşıma. `kesin`: sunucu taşımayı reddetti, hiçbir şey yazılmadı. Değilse sonuç bilinmiyor (bağlantı, sunucu
 * hatası): ekran aynı listeyi aynı `islemId` ile yeniden gönderir
 */
export async function magazaBolumTasi(subeId: string, girdi: BolumTasimaGirdisi): Promise<ActionResult<{ urun: number; adet: number; tekrar: boolean }> & { kesin?: boolean }> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return kesinSonuc(() => bolumTasi(me, zSubeId.parse(subeId), girdi, getDb()));
  });
}

/** `kesin`: kural reddetti, hiçbir şey yazılmadı; değilse (bağlantı, sunucu hatası) sonuç bilinmiyor */
async function kesinSonuc<T>(is: () => Promise<T>): Promise<ActionResult<T> & { kesin?: boolean }> {
  let kesin = false;
  const r = await attempt(async () => {
    try {
      return await is();
    } catch (e) {
      kesin = e instanceof UserError;
      throw e;
    }
  });
  return r.ok ? r : { ...r, kesin };
}
