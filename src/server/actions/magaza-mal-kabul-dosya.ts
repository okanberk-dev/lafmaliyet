"use server";

import { ICE_DOSYA_EN_COK } from "@/lib/perakende/ice-aktarma-dosya";
import {
  sayimDosyaAdi,
  sayimSorunu,
  type SayimDosyaGeriAlma,
  type SayimDosyaOnizlemeSonucu,
  type SayimDosyaSonucu,
  type SayimDosyasi,
} from "@/lib/perakende/sayim-dosya";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { belgeKimligiMi, dosyaHatasi, dosyaSonucu, formDosyasi, type DosyaSonucu } from "@/server/perakende/dosya-eylemi";
import { magazaKisisiOf as kisiOf } from "@/server/perakende/kisi";
import {
  MAL_KABUL_DOSYA_DEGISTI,
  MAL_KABUL_DOSYA_YOK,
  SAYIM_DOSYA_SECIN,
  malKabulDosyalari,
  malKabulDosyasiniGeriAl,
  malKabulDosyasiOnizle,
  malKabulDosyasiUygula,
} from "@/server/perakende/sayim-dosya";
import { BELGE_YOK } from "@/server/perakende/stok-belgesi";

/**
 * Mal kabule dosyadan eklemenin eylemleri: açılış sayımının dosya eylemlerinin kalıbı (src/server/actions/magaza-sayim-dosya.ts).
 * Kapı `requireCan("stok.say")`: okutan herkes ekler; şube, belge ve durum veri katmanında yeniden denetlenir. Dosya FormData'nın
 * "dosya" alanıyla gelir (en çok 4 MB; büyükse dosya hatası, istek veri katmanına inmez).
 */

/**
 * Dosyanın önizlemesi (yazım yok): FormData'nın "dosya" alanı. 4 MB'tan büyük dosya veri katmanına inmeden dosya hatası
 * döner; öbür dosya hataları da yanıtın içinde (`tur: "dosya_hatasi"`)
 */
export async function magazaMalKabulDosyasiOnizle(subeId: string, belgeId: number, form: FormData): Promise<DosyaSonucu<SayimDosyaOnizlemeSonucu>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    const f = formDosyasi(form);
    if (!f) return dosyaHatasi("dosya_secin", SAYIM_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return { ok: true, deger: { tur: "dosya_hatasi", dosyaAdi: sayimDosyaAdi(f.name), hatalar: [sayimSorunu("dosya_cok_buyuk")] } };
    const bayt = new Uint8Array(await f.arrayBuffer());
    return dosyaSonucu(() => malKabulDosyasiOnizle(kisiOf(me), subeId, belgeId, { ad: f.name, bayt }, getDb()));
  });
}

/**
 * Dosyayı mal kabule ekler: aynı dosya ("dosya"), önizlemenin özeti ("ozet") ve hatalı satırların atlanması ("atla" = "1";
 * hatalı satır varken verilmezse yazılmaz). Mal kabul, katalog ya da dosya arada değiştiyse hiçbir şey yazılmaz ("degisti")
 */
export async function magazaMalKabulDosyasiYukle(subeId: string, belgeId: number, form: FormData): Promise<DosyaSonucu<SayimDosyaSonucu>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    const f = formDosyasi(form);
    if (!f) return dosyaHatasi("dosya_secin", SAYIM_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return dosyaHatasi("degisti", MAL_KABUL_DOSYA_DEGISTI);
    const ozet = form.get("ozet");
    const atla = form.get("atla") === "1";
    const bayt = new Uint8Array(await f.arrayBuffer());
    return dosyaSonucu(() => malKabulDosyasiUygula(kisiOf(me), subeId, belgeId, { ad: f.name, bayt }, { ozet: typeof ozet === "string" ? ozet : null, atla }, getDb()));
  });
}

/** Bu mal kabule eklenmiş dosyalar (yazım yok) */
export async function magazaMalKabulDosyalari(subeId: string, belgeId: number): Promise<DosyaSonucu<SayimDosyasi[]>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    return dosyaSonucu(() => malKabulDosyalari(kisiOf(me), subeId, belgeId, getDb()));
  });
}

/** Dosyayı geri alır ("Undo this file"): `cihaz` listedeki dosyanın anahtarı; ikinci geri alma etkisiz */
export async function magazaMalKabulDosyasiniGeriAl(subeId: string, belgeId: number, cihaz: string): Promise<DosyaSonucu<SayimDosyaGeriAlma>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    if (typeof cihaz !== "string") return dosyaHatasi("dosya_yok", MAL_KABUL_DOSYA_YOK);
    return dosyaSonucu(() => malKabulDosyasiniGeriAl(kisiOf(me), subeId, belgeId, cihaz, getDb()));
  });
}
