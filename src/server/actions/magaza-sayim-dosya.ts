"use server";

import { ICE_DOSYA_EN_COK } from "@/lib/perakende/ice-aktarma-dosya";
import {
  sayimDosyaAdi,
  sayimSorunu,
  type SayimDosyaGeriAlma,
  type SayimDosyaHataKodu,
  type SayimDosyaOnizlemeSonucu,
  type SayimDosyaSonucu,
  type SayimDosyasi,
} from "@/lib/perakende/sayim-dosya";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { magazaKisisiOf as kisiOf } from "@/server/perakende/kisi";
import {
  SAYIM_DOSYA_ACILIS_DEGIL,
  SAYIM_DOSYA_ATLA,
  SAYIM_DOSYA_DEGISTI,
  SAYIM_DOSYA_KAPALI,
  SAYIM_DOSYA_SECIN,
  SAYIM_DOSYA_YAZILACAK_YOK,
  SAYIM_DOSYA_YOK,
  sayimDosyalari,
  sayimDosyasiniGeriAl,
  sayimDosyasiOnizle,
  sayimDosyasiUygula,
} from "@/server/perakende/sayim-dosya";
import { BELGE_YOK, STOK_BASKA_SUBE, STOK_ONAY_YOK, STOK_SUBESIZ, STOK_TUMU, STOK_YETKI_YOK } from "@/server/perakende/stok-belgesi";
import { UserError } from "@/server/user-error";

/**
 * Dosyadan açılış sayımının eylemleri (KP-48c): ince sarmalayıcılar. Kapı `requireCan("stok.onay")` (yönetici, müdür), kişi
 * oturumdan (rol ve şube istemciden okunmaz); şube, belge, açılış sayımı ve durum veri katmanında yeniden denetlenir
 * (src/server/perakende/sayim-dosya.ts). Dosya FormData'nın "dosya" alanıyla gelir (en çok 4 MB; büyükse dosya hatası, istek
 * veri katmanına inmez).
 *
 * Ret cümlesi Türkçe döner (veri katmanının dili); `kod` ekranın tepkisini seçer ve şubenin dilindeki metni: "degisti"
 * yeniden önizletir, "atla" atlama kutusunu gösterir, "kapali" sayıma döndürür. `UserError` dışındaki hata yukarı fırlar
 * (Next'in hata sınırı).
 */

export type { SayimDosyaHataKodu };
export type SayimDosyaEylemHatasi = { ok: false; kod: SayimDosyaHataKodu; metin: string };
type Sonuc<T> = { ok: true; deger: T } | SayimDosyaEylemHatasi;

const KODLAR: ReadonlyMap<string, SayimDosyaHataKodu> = new Map([
  [SAYIM_DOSYA_DEGISTI, "degisti"],
  [SAYIM_DOSYA_ATLA, "atla"],
  [SAYIM_DOSYA_KAPALI, "kapali"],
  [SAYIM_DOSYA_ACILIS_DEGIL, "acilis_degil"],
  [SAYIM_DOSYA_YOK, "dosya_yok"],
  [SAYIM_DOSYA_SECIN, "dosya_secin"],
  [SAYIM_DOSYA_YAZILACAK_YOK, "yazilacak_yok"],
  [STOK_ONAY_YOK, "yetki_yok"],
  [STOK_YETKI_YOK, "yetki_yok"],
  [STOK_SUBESIZ, "yetki_yok"],
  [STOK_BASKA_SUBE, "yetki_yok"],
  [BELGE_YOK, "belge_yok"],
  [STOK_TUMU, "belge_yok"],
]);

async function sarmala<T>(f: () => Promise<T>): Promise<Sonuc<T>> {
  try {
    return { ok: true, deger: await f() };
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return { ok: false, kod: KODLAR.get(e.message) ?? "genel", metin: e.message };
  }
}

const hata = (kod: SayimDosyaHataKodu, metin: string): SayimDosyaEylemHatasi => ({ ok: false, kod, metin });

/** Belge kimliği şeklinde mi (pozitif, tam, integer sütuna sığan) */
const kimlikMi = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 2_147_483_647;

/** FormData'nın dosyası: yoksa ya da boşsa null */
function dosyaOf(form: unknown): File | null {
  if (!(form instanceof FormData)) return null;
  const f = form.get("dosya");
  return f instanceof File && f.size > 0 ? f : null;
}

/**
 * Dosyanın önizlemesi (yazım yok): FormData'nın "dosya" alanı. 4 MB'tan büyük dosya veri katmanına inmeden dosya hatası
 * döner; öbür dosya hataları da yanıtın içinde (`tur: "dosya_hatasi"`)
 */
export async function magazaSayimDosyasiOnizle(subeId: string, belgeId: number, form: FormData): Promise<Sonuc<SayimDosyaOnizlemeSonucu>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !kimlikMi(belgeId)) return hata("belge_yok", BELGE_YOK);
    const f = dosyaOf(form);
    if (!f) return hata("dosya_secin", SAYIM_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return { ok: true, deger: { tur: "dosya_hatasi", dosyaAdi: sayimDosyaAdi(f.name), hatalar: [sayimSorunu("dosya_cok_buyuk")] } };
    const bayt = new Uint8Array(await f.arrayBuffer());
    return sarmala(() => sayimDosyasiOnizle(kisiOf(me), subeId, belgeId, { ad: f.name, bayt }, getDb()));
  });
}

/**
 * Dosyayı sayıma yükler: aynı dosya ("dosya"), önizlemenin özeti ("ozet") ve hatalı satırların atlanması ("atla" = "1";
 * hatalı satır varken verilmezse yazılmaz). Sayım ya da dosya arada değiştiyse hiçbir şey yazılmaz ("degisti")
 */
export async function magazaSayimDosyasiYukle(subeId: string, belgeId: number, form: FormData): Promise<Sonuc<SayimDosyaSonucu>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !kimlikMi(belgeId)) return hata("belge_yok", BELGE_YOK);
    const f = dosyaOf(form);
    if (!f) return hata("dosya_secin", SAYIM_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return hata("degisti", SAYIM_DOSYA_DEGISTI);
    const ozet = form.get("ozet");
    const atla = form.get("atla") === "1";
    const bayt = new Uint8Array(await f.arrayBuffer());
    return sarmala(() => sayimDosyasiUygula(kisiOf(me), subeId, belgeId, { ad: f.name, bayt }, { ozet: typeof ozet === "string" ? ozet : null, atla }, getDb()));
  });
}

/** Bu sayıma yüklenmiş dosyalar (yazım yok) */
export async function magazaSayimDosyalari(subeId: string, belgeId: number): Promise<Sonuc<SayimDosyasi[]>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !kimlikMi(belgeId)) return hata("belge_yok", BELGE_YOK);
    return sarmala(() => sayimDosyalari(kisiOf(me), subeId, belgeId, getDb()));
  });
}

/** Dosyayı geri alır ("Undo this file"): `cihaz` listedeki dosyanın anahtarı; ikinci geri alma etkisiz */
export async function magazaSayimDosyasiniGeriAl(subeId: string, belgeId: number, cihaz: string): Promise<Sonuc<SayimDosyaGeriAlma>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !kimlikMi(belgeId)) return hata("belge_yok", BELGE_YOK);
    if (typeof cihaz !== "string") return hata("dosya_yok", SAYIM_DOSYA_YOK);
    return sarmala(() => sayimDosyasiniGeriAl(kisiOf(me), subeId, belgeId, cihaz, getDb()));
  });
}
