"use server";

import { revalidatePath } from "next/cache";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { MAGAZA_STOK_YOLU, MAGAZA_URUNLER_YOLU, urunYolu } from "@/lib/perakende/magaza-ekranlari";
import type { UrunDuzenlemeGirdisi, UrunOlusturmaGirdisi } from "@/lib/perakende/katalog";
import { etiketHedefiOku, ruloOlcusu, type RuloBoyu } from "@/lib/perakende/etiket";
import type { EslesmeSonucu } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { magazaAzVarsayilaniYaz } from "@/server/perakende/az-kalan";
import {
  koduylaBul,
  magazaKdvYaz,
  topluOnizle,
  topluUygula,
  URUN_DEGISTI,
  urunArsivle,
  urunGuncelle,
  urunOlustur,
  type KatalogDurumu,
  type TopluOnizleme,
  type TopluSecim,
  type TopluUygulama,
} from "@/server/perakende/katalog";
import { etiketOzeti, magazaIciKodVer, type EtiketOzeti, type KodSonucu } from "@/server/perakende/etiket";
import { magazaKisisiOf as kisiOf } from "@/server/perakende/kisi";
import { urunYeriYaz, type YerGirdisi } from "@/server/perakende/raf-kaydi";
import { rafNotlariniTasi, sayimRafNotlari, sayimRafNotunuDegistir, tasinacakRafNotlari, type SayimRafNotlari, type TasinacakNot } from "@/server/perakende/raf-notlari";
import { urunAdlaBul, urunBul, urunKarti, type AdlaBulunanlar, type UrunKarti } from "@/server/perakende/urun-bul";
import { UserError } from "@/server/user-error";

/**
 * Mağazanın Ürünler ve Ürün bul ekranlarının eylemleri (KP-23): ince sarmalayıcılar. Kapı `requireCan` (Ürünler
 * `katalog.yonet`: yönetici, müdür; Ürün bul `stok.say`: yönetici, müdür, personel; veri katmanı ayrıca katalog.yonet ya da
 * stok.say'i kabul eder), kişi oturumdan (rol ve şube istemciden okunmaz), şube kişinin şubesiyle veri katmanında denetlenir
 * (src/server/perakende/katalog.ts kapi). İş kuralı veri katmanında ve saf kuralda (src/lib/perakende/urun-ekrani.ts).
 *
 * Ret cümlesi Türkçe döner (veri katmanının dili); ekran şubenin dilinde yazar (src/lib/perakende/urun-metin.ts hataMetni).
 * `UserError` dışındaki hata yukarı fırlar (Next'in hata sınırı).
 */

export type EylemHatasi = { ok: false; kod: "genel" | "degisti"; metin: string };

async function sarmala<T>(f: () => Promise<T>): Promise<{ ok: true; deger: T } | EylemHatasi> {
  try {
    return { ok: true, deger: await f() };
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return { ok: false, kod: e.message === URUN_DEGISTI ? "degisti" : "genel", metin: e.message };
  }
}

function yenile(id?: number) {
  revalidatePath(MAGAZA_URUNLER_YOLU);
  if (id) revalidatePath(urunYolu(id));
}

/** `eslesme`: ürüne bağlanan bekleyen okutmalar (yoksa anahtar yok) */
export type UrunKayitSonucu = { ok: true; id: number; rev: number; uyarilar: string[]; eslesme?: EslesmeSonucu } | EylemHatasi;

/**
 * Ürünü kaydet: `id` yoksa yeni ürün, varsa yama (formun açıldığı `rev` ile; arada değiştiyse "Ürün siz düzenlerken değişti").
 * `azEsigiOnce`: eşiği değiştiren formun gördüğü eski eşik (yalnız eşik değişince `rev` artmaz; arada değiştiyse yine aynı cümle).
 * Alış maliyeti yalnız yöneticinin formunda; başka rol gönderirse veri katmanı reddeder
 */
export async function magazaUrunuKaydet(subeId: string, girdi: { id?: number | null; rev?: number | null; azEsigiOnce?: number | null; alanlar: unknown }): Promise<UrunKayitSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !girdi || typeof girdi !== "object" || !girdi.alanlar || typeof girdi.alanlar !== "object") return { ok: false, kod: "genel", metin: magazaHata.tr.katalog.bilgiGecersiz };
    const kisi = kisiOf(me);
    const db = getDb();
    const r = await sarmala(() =>
      girdi.id != null
        ? urunGuncelle(kisi, subeId, Number(girdi.id), girdi.alanlar as UrunDuzenlemeGirdisi, db, {
            beklenenRev: typeof girdi.rev === "number" ? girdi.rev : null,
            ...(typeof girdi.azEsigiOnce === "number" || girdi.azEsigiOnce === null ? { beklenenAzEsigi: girdi.azEsigiOnce } : {}),
          })
        : urunOlustur(kisi, subeId, girdi.alanlar as UrunOlusturmaGirdisi, db),
    );
    if (!r.ok) return r;
    yenile(r.deger.urun.id);
    return { ok: true, id: r.deger.urun.id, rev: r.deger.urun.rev, uyarilar: r.deger.uyarilar, ...(r.deger.eslesme ? { eslesme: r.deger.eslesme } : {}) };
  });
}

export type ArsivSonucu = { ok: true; rev: number; arsivde: boolean; eslesme?: EslesmeSonucu } | EylemHatasi;

/** Arşivle ya da arşivden al (onay penceresinden; ürünün açıldığı `rev` ile) */
export async function magazaUrunuArsivle(subeId: string, id: number, arsiv: boolean, rev: number | null): Promise<ArsivSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || typeof arsiv !== "boolean") return { ok: false, kod: "genel", metin: magazaHata.tr.katalog.bilgiGecersiz };
    const r = await sarmala(() => urunArsivle(kisiOf(me), subeId, Number(id), arsiv, getDb(), { beklenenRev: typeof rev === "number" ? rev : null }));
    if (!r.ok) return r;
    yenile(r.deger.id);
    return { ok: true, rev: r.deger.rev, arsivde: !!r.deger.arsivlendi, ...(r.deger.eslesme ? { eslesme: r.deger.eslesme } : {}) };
  });
}

/**
 * Ürünler'in arama kutusuna okutulan ya da yazılan kod: barkod tam tutarsa ürünün kimliği; yoksa null (liste aranır). Stok kodu
 * burada doğrudan açmaz: listede başıyla aranır ("MC-01" MC-010 ve MC-011'i de getirir). Ürün bul'da stok kodu da açar
 */
export async function magazaUrununuAc(subeId: string, kod: string): Promise<{ ok: true; id: number | null } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const r = await sarmala(() => koduylaBul(kisiOf(me), String(subeId), String(kod ?? ""), getDb(), ["katalog.yonet"], { yalnizBarkod: true }));
    return r.ok ? { ok: true, id: r.deger?.id ?? null } : r;
  });
}

/** Toplu işlemin seçimi (istemciden): seçilen kimlikler ya da süzgecin tamamı; şekil veri katmanında yeniden denetlenir */
function secimOku(secim: unknown): TopluSecim | null {
  if (!secim || typeof secim !== "object") return null;
  const x = secim as { ids?: unknown; suzgec?: unknown };
  if (Array.isArray(x.ids)) return { ids: x.ids.filter((v): v is number => typeof v === "number") };
  if (x.suzgec && typeof x.suzgec === "object") {
    const f = x.suzgec as { arama?: unknown; kategori?: unknown; durum?: unknown };
    return {
      suzgec: {
        arama: typeof f.arama === "string" ? f.arama : undefined,
        kategori: typeof f.kategori === "string" ? f.kategori : undefined,
        durum: typeof f.durum === "string" ? (f.durum as KatalogDurumu) : undefined,
      },
    };
  }
  return null;
}

/** Toplu işlemin önizlemesi (yazım yok) */
export async function magazaTopluOnizle(subeId: string, secim: unknown, islem: unknown): Promise<{ ok: true; onizleme: TopluOnizleme } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const s = secimOku(secim);
    if (!s) return { ok: false, kod: "genel", metin: magazaHata.tr.katalog.toplu.sec };
    const r = await sarmala(() => topluOnizle(kisiOf(me), String(subeId), s, islem, getDb()));
    return r.ok ? { ok: true, onizleme: r.deger } : r;
  });
}

/** Toplu işlemi uygular: önizlemenin hedefi (TopluHedefUrunu); arada değişen ürün atlanır ve bildirilir */
export async function magazaTopluUygula(subeId: string, islem: unknown, hedef: unknown): Promise<{ ok: true; sonuc: TopluUygulama } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const r = await sarmala(() => topluUygula(kisiOf(me), String(subeId), islem, hedef, getDb()));
    if (!r.ok) return r;
    if (r.deger.uygulanan > 0) yenile();
    return { ok: true, sonuc: r.deger };
  });
}

export type KdvKayitSonucu = { ok: true; degisti: boolean; varsayilan: string | null } | EylemHatasi;

/**
 * Mağazanın varsayılan KDV'si (sahibin kararı, 14 Aralık 2026; Ürünler ekranı ve Şube ayarları'ndaki mağaza kartı): yönetici
 * ve o mağazanın müdürü. `kod` ülkenin tablosundan; null seçimi kaldırır. Yazım, işlem geçmişi ve kasanın menü işareti veri
 * katmanında tek işlemde (magazaKdvYaz)
 */
export async function magazaKdvKaydet(subeId: string, kod: string | null): Promise<KdvKayitSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const r = await sarmala(() => magazaKdvYaz(kisiOf(me), String(subeId), kod, getDb()));
    if (!r.ok) return r;
    if (r.deger.degisti) {
      yenile();
      revalidatePath(`/panel/subeler/${encodeURIComponent(String(subeId))}`);
    }
    return { ok: true, degisti: r.deger.degisti, varsayilan: r.deger.varsayilan };
  });
}

export type AzVarsayilanSonucu = { ok: true; degisti: boolean; esik: number } | EylemHatasi;

/**
 * Mağazanın varsayılan az kalan eşiği (Stok özeti › Az kalan; docs/MAGAZA-STOK.md › Az kalan eşiği): ürünleri yazanın kapısı.
 * Kasaya menü kalemiyle gider (işareti veri katmanı oynatır); ürün ekranları ve Stok özeti yenilenir
 */
export async function magazaAzVarsayilaniKaydet(subeId: string, esik: number): Promise<AzVarsayilanSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const r = await sarmala(() => magazaAzVarsayilaniYaz(kisiOf(me), String(subeId), esik, getDb()));
    if (!r.ok) return r;
    if (r.deger.degisti) {
      yenile();
      revalidatePath(MAGAZA_STOK_YOLU);
    }
    return { ok: true, degisti: r.deger.degisti, esik: r.deger.esik };
  });
}

export type UrunBulSonucu = { ok: true; kart: UrunKarti | null } | EylemHatasi;

/**
 * Ürün bul: okutulan ya da yazılan kodla ürün kartı (fiyat, çeşitler, son bilinen stok; alış maliyeti hiçbir rolde yok, kör
 * sayımda yetkisiz kişinin yanıtında adet yok). Kapı `stok.say` (personel, müdür, yönetici: katalog.yonet'in rollerini de kapsar)
 */
export async function magazaUrunBul(subeId: string, kod: string): Promise<UrunBulSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    const r = await sarmala(() => urunBul(kisiOf(me), String(subeId), String(kod ?? ""), getDb()));
    return r.ok ? { ok: true, kart: r.deger } : r;
  });
}

/** Ürün bul'da çeşide ya da son okutulana dokunmak: kimlikle kart */
export async function magazaUrunKarti(subeId: string, id: number): Promise<UrunBulSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    const r = await sarmala(() => urunKarti(kisiOf(me), String(subeId), Number(id), getDb()));
    return r.ok ? { ok: true, kart: r.deger } : r;
  });
}

/**
 * Ürün bul'da ürünün bir yerdeki raflarını düzeltmek ya da yazmak (liste yerin tamamıdır, boşsa yer gösterilmez). Stok ve sayım
 * değişmez. Yanıt yenilenmiş karttır. Kapı `stok.say`: sayımda raf notunu yazabilen düzeltebilir
 */
export async function magazaUrunYeriKaydet(subeId: string, girdi: YerGirdisi): Promise<{ ok: true; degisti: boolean; kart: UrunKarti } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    const r = await sarmala(async () => {
      const { degisti } = await urunYeriYaz(kisiOf(me), String(subeId), girdi, getDb());
      const kart = await urunKarti(kisiOf(me), String(subeId), girdi.urunId, getDb());
      if (!kart) throw new UserError(magazaHata.tr.katalog.urunYok);
      return { degisti, kart };
    });
    return r.ok ? { ok: true, ...r.deger } : r;
  });
}

/** Uygulanmış transferin taşınabilecek raf notları (yetkili): ürün ve raf adları, miktar yok */
export async function magazaRafNotlari(belgeId: number): Promise<{ ok: true; urunler: TasinacakNot[] } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    const r = await sarmala(() => tasinacakRafNotlari(kisiOf(me), belgeId, getDb()));
    return r.ok ? { ok: true, urunler: r.deger } : r;
  });
}

/** Seçilen ürünlerin raf notlarını transferin hedefine taşır. Stok, belge ve sayım değişmez; yeniden istenirse yazılmaz */
export async function magazaRafNotlariniTasi(belgeId: number, urunIds: number[]): Promise<{ ok: true; urun: number } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    const r = await sarmala(() => rafNotlariniTasi(kisiOf(me), belgeId, urunIds, getDb()));
    return r.ok ? { ok: true, urun: r.deger.urun } : r;
  });
}

/** Uygulanmış sayımda yazılmış raflar ve yeri hâlâ o sayımdan bilinen ürünler (yetkili); miktar yok */
export async function magazaSayimRafNotlari(belgeId: number): Promise<({ ok: true } & SayimRafNotlari) | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    const r = await sarmala(() => sayimRafNotlari(kisiOf(me), belgeId, getDb()));
    return r.ok ? { ok: true, ...r.deger } : r;
  });
}

/** Sayımda yanlış yazılmış rafı seçilen ürünlerin yerinde değiştirir. Sayımın okutmaları, satırları ve stok değişmez */
export async function magazaSayimRafNotunuDegistir(belgeId: number, girdi: { eski: string; yeni: string; urunIds: number[] }): Promise<{ ok: true; urun: number } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    const r = await sarmala(() => sayimRafNotunuDegistir(kisiOf(me), belgeId, girdi, getDb()));
    return r.ok ? { ok: true, urun: r.deger.urun } : r;
  });
}

/**
 * Ürün bul'un ad araması (etiketi kopmuş ürün, "mavisi var mı" sorusu): ilk 20 ürün, fiyat ve son bilinen stokla. Alış
 * maliyeti hiçbir rolde yok; kör sayımda yetkisiz kişinin yanıtında adet yok. Kapı Ürün bul'unki
 */
export async function magazaUrunAdlaBul(subeId: string, arama: string): Promise<{ ok: true; sonuc: AdlaBulunanlar } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    const r = await sarmala(() => urunAdlaBul(kisiOf(me), String(subeId), String(arama ?? ""), getDb()));
    return r.ok ? { ok: true, sonuc: r.deger } : r;
  });
}

/** Etiket penceresinin özeti (KP-52; yazım yok); `kendi` mağazanın yazdığı rulo boyu. PDF'in kendisi src/app/api/magaza/etiket/route.ts */
export async function magazaEtiketOzeti(subeId: string, hedef: unknown, kendi?: unknown): Promise<{ ok: true; ozet: EtiketOzeti } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const h = etiketHedefiOku(hedef);
    if (!h) return { ok: false, kod: "genel", metin: magazaHata.tr.etiket.gecersiz };
    const r = await sarmala(() => etiketOzeti(kisiOf(me), String(subeId), h, getDb(), ruloOlcusu(kendi) ? (kendi as RuloBoyu) : null));
    return r.ok ? { ok: true, ozet: r.deger } : r;
  });
}

/** Barkodsuz ürünlere mağaza içi kod (en çok 25; pencere çok ürünü parça parça gönderir). Var olan barkoda dokunmaz */
export async function magazaIciKodlariVer(subeId: string, ids: unknown): Promise<{ ok: true; sonuc: KodSonucu } | EylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    const r = await sarmala(() => magazaIciKodVer(kisiOf(me), String(subeId), Array.isArray(ids) ? ids : [], getDb()));
    if (!r.ok) return r;
    if (r.deger.verilen > 0) yenile();
    return { ok: true, sonuc: r.deger };
  });
}
