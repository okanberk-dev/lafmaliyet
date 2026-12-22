"use server";

import { revalidatePath } from "next/cache";

import type { GeriAlmaOnizleme, GeriAlmaSonucu, IceOnizlemeSonucu, IceUygulama } from "@/lib/perakende/ice-aktarma";
import { iceSorun } from "@/lib/perakende/ice-aktarma";
import { ICE_DOSYA_EN_COK, iceDosyaAdi } from "@/lib/perakende/ice-aktarma-dosya";
import { MAGAZA_ICE_AKTAR_YOLU, MAGAZA_URUNLER_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import {
  ICE_DEGISTI,
  ICE_DOSYA_SECIN,
  ICE_RAPOR_YOK,
  ICE_SURE_DOLDU,
  ICE_TASLAK_YOK,
  ICE_YARIS,
  iceAktarmaDosyasi,
  iceAktarmaGeriAl,
  iceAktarmaGeriAlOnizle,
  iceAktarmaOnizle,
  iceAktarmaUygula,
  iceAktarmaYenidenOnizle,
  type IceDosyaTuru,
} from "@/server/perakende/ice-aktarma";
import { magazaKisisiOf as kisiOf } from "@/server/perakende/kisi";
import { UserError } from "@/server/user-error";

/**
 * Mağazanın ürünleri toplu içe aktarma eylemleri (KP-21): ince sarmalayıcılar. Kapı `requireCan("katalog.yonet")` (yönetici,
 * müdür), kişi oturumdan (rol ve şube istemciden okunmaz), şube kişinin şubesiyle veri katmanında denetlenir
 * (src/server/perakende/ice-aktarma.ts; kapı src/server/perakende/katalog.ts kapi). Dosya FormData ile gelir (en çok 4 MB).
 *
 * Ret cümlesi Türkçe döner (veri katmanının dili); ekran şubenin dilinde yazar (src/lib/perakende/urun-metin.ts hataMetni).
 * `kod` ekranın tepkisini seçer: "degisti" yeniden önizletir, "suresi_doldu" dosya seçimine döner. `UserError` dışındaki
 * hata yukarı fırlar (Next'in hata sınırı).
 */

export type IceEylemHatasi = { ok: false; kod: "genel" | "degisti" | "suresi_doldu"; metin: string };

async function sarmala<T>(f: () => Promise<T>): Promise<{ ok: true; deger: T } | IceEylemHatasi> {
  try {
    return { ok: true, deger: await f() };
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    const kod = e.message === ICE_DEGISTI || e.message === ICE_YARIS ? "degisti" : e.message === ICE_TASLAK_YOK || e.message === ICE_SURE_DOLDU ? "suresi_doldu" : "genel";
    return { ok: false, kod, metin: e.message };
  }
}

function yenile() {
  revalidatePath(MAGAZA_URUNLER_YOLU);
  revalidatePath(MAGAZA_ICE_AKTAR_YOLU);
}

/** Aktarmanın kimliği şeklinde mi (pozitif, tam, integer sütuna sığan) */
const kimlikMi = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 2_147_483_647;
/** Planın özeti şeklinde mi (sha256, küçük harf onaltılık) */
const ozetMi = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

const hata = (kod: IceEylemHatasi["kod"], metin: string): IceEylemHatasi => ({ ok: false, kod, metin });

/**
 * Dosyanın önizlemesi: FormData'nın "dosya" alanı (en çok 4 MB; büyükse dosya hatası, istek veri katmanına inmez). Dosya
 * hatası yanıtın içinde döner (`tur: "dosya_hatasi"`), taslak yazılmaz
 */
export async function magazaIceAktarmaOnizle(subeId: string, form: FormData): Promise<{ ok: true; deger: IceOnizlemeSonucu } | IceEylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !(form instanceof FormData)) return hata("genel", ICE_DOSYA_SECIN);
    const f = form.get("dosya");
    if (!(f instanceof File) || f.size <= 0) return hata("genel", ICE_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return { ok: true, deger: { tur: "dosya_hatasi", hatalar: [iceSorun("dosya_cok_buyuk")] } };
    const bayt = new Uint8Array(await f.arrayBuffer());
    return sarmala(() => iceAktarmaOnizle(kisiOf(me), subeId, { ad: iceDosyaAdi(f.name), bayt }, getDb()));
  });
}

/** Taslağın yeniden önizlemesi ("Yeniden önizle"): dosya yeniden seçilmez, saklı hücreler güncel katalogla planlanır */
export async function magazaIceAktarmaYenidenOnizle(subeId: string, aktarmaId: number): Promise<{ ok: true; deger: IceOnizlemeSonucu } | IceEylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !kimlikMi(aktarmaId)) return hata("suresi_doldu", ICE_TASLAK_YOK);
    return sarmala(() => iceAktarmaYenidenOnizle(kisiOf(me), subeId, aktarmaId, getDb()));
  });
}

/** Taslağı uygular (önizlemenin plan özetiyle; katalog arada değiştiyse hiçbir şey yazılmaz) */
export async function magazaIceAktarmaUygula(subeId: string, aktarmaId: number, planOzeti: string): Promise<{ ok: true; deger: IceUygulama } | IceEylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !kimlikMi(aktarmaId)) return hata("suresi_doldu", ICE_TASLAK_YOK);
    if (!ozetMi(planOzeti)) return hata("degisti", ICE_DEGISTI);
    const r = await sarmala(() => iceAktarmaUygula(kisiOf(me), subeId, aktarmaId, planOzeti, getDb()));
    if (r.ok) yenile();
    return r;
  });
}

/** Geri almanın önizlemesi (yazım yok): kaç ürün döner, kaçı arşivlenir, kaçı neden atlanır */
export async function magazaIceAktarmaGeriAlOnizle(subeId: string, aktarmaId: number): Promise<{ ok: true; deger: GeriAlmaOnizleme } | IceEylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !kimlikMi(aktarmaId)) return hata("suresi_doldu", ICE_TASLAK_YOK);
    return sarmala(() => iceAktarmaGeriAlOnizle(kisiOf(me), subeId, aktarmaId, getDb()));
  });
}

/** Son içe aktarmayı geri alır (önizlemenin özetiyle; arada değiştiyse hiçbir şey yazılmaz) */
export async function magazaIceAktarmaGeriAl(subeId: string, aktarmaId: number, planOzeti: string): Promise<{ ok: true; deger: GeriAlmaSonucu } | IceEylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !kimlikMi(aktarmaId)) return hata("suresi_doldu", ICE_TASLAK_YOK);
    if (!ozetMi(planOzeti)) return hata("degisti", ICE_DEGISTI);
    const r = await sarmala(() => iceAktarmaGeriAl(kisiOf(me), subeId, aktarmaId, planOzeti, getDb()));
    if (r.ok) yenile();
    return r;
  });
}

const DOSYA_TURLERI: ReadonlySet<unknown> = new Set<IceDosyaTuru>(["katalog", "hatalar", "rapor"]);

/**
 * İndirilen dosya: bugünkü katalog (şablon), aktarmanın hatalı satırları ya da tam raporu; .xlsx baytları base64 (yanıt
 * sınırının altında: 10.000 ürünün kataloğu ve raporu docs/PERAKENDE-KATALOG.md §10'da ölçülü). Yazım yok
 */
export async function magazaIceAktarmaDosyasi(subeId: string, tur: IceDosyaTuru, aktarmaId: number | null): Promise<{ ok: true; deger: { ad: string; base64: string } } | IceEylemHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("katalog.yonet", "sube");
    if (typeof subeId !== "string" || !DOSYA_TURLERI.has(tur)) return hata("genel", ICE_RAPOR_YOK);
    if (tur !== "katalog" && !kimlikMi(aktarmaId)) return hata("suresi_doldu", ICE_TASLAK_YOK);
    return sarmala(async () => {
      const d = await iceAktarmaDosyasi(kisiOf(me), subeId, tur, tur === "katalog" ? null : aktarmaId, getDb());
      return { ad: d.ad, base64: Buffer.from(d.bayt).toString("base64") };
    });
  });
}
