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
  SAYIM_DOSYA_DEGISTI,
  SAYIM_DOSYA_SECIN,
  SAYIM_DOSYA_YOK,
  sayimDosyalari,
  sayimDosyasiniGeriAl,
  sayimDosyasiOnizle,
  sayimDosyasiUygula,
} from "@/server/perakende/sayim-dosya";
import { BELGE_YOK } from "@/server/perakende/stok-belgesi";

/**
 * Dosyadan açılış sayımının eylemleri (KP-48c): ince sarmalayıcılar. Kapı `requireCan("stok.onay")` (yönetici, müdür), kişi
 * oturumdan (rol ve şube istemciden okunmaz); şube, belge, açılış sayımı ve durum veri katmanında yeniden denetlenir
 * (src/server/perakende/sayim-dosya.ts). Dosya FormData'nın "dosya" alanıyla gelir (en çok 4 MB; büyükse dosya hatası, istek
 * veri katmanına inmez).
 *
 * Ret cümlesi Türkçe döner (veri katmanının dili); `kod` ekranın tepkisini seçer ve şubenin dilindeki metni: "degisti"
 * yeniden önizletir, "atla" atlama kutusunu gösterir, "kapali" sayıma döndürür (src/server/perakende/dosya-eylemi.ts).
 */

/**
 * Dosyanın önizlemesi (yazım yok): FormData'nın "dosya" alanı. 4 MB'tan büyük dosya veri katmanına inmeden dosya hatası
 * döner; öbür dosya hataları da yanıtın içinde (`tur: "dosya_hatasi"`)
 */
export async function magazaSayimDosyasiOnizle(subeId: string, belgeId: number, form: FormData): Promise<DosyaSonucu<SayimDosyaOnizlemeSonucu>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    const f = formDosyasi(form);
    if (!f) return dosyaHatasi("dosya_secin", SAYIM_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return { ok: true, deger: { tur: "dosya_hatasi", dosyaAdi: sayimDosyaAdi(f.name), hatalar: [sayimSorunu("dosya_cok_buyuk")] } };
    const bayt = new Uint8Array(await f.arrayBuffer());
    return dosyaSonucu(() => sayimDosyasiOnizle(kisiOf(me), subeId, belgeId, { ad: f.name, bayt }, getDb()));
  });
}

/**
 * Dosyayı sayıma yükler: aynı dosya ("dosya"), önizlemenin özeti ("ozet") ve hatalı satırların atlanması ("atla" = "1";
 * hatalı satır varken verilmezse yazılmaz). Sayım ya da dosya arada değiştiyse hiçbir şey yazılmaz ("degisti")
 */
export async function magazaSayimDosyasiYukle(subeId: string, belgeId: number, form: FormData): Promise<DosyaSonucu<SayimDosyaSonucu>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    const f = formDosyasi(form);
    if (!f) return dosyaHatasi("dosya_secin", SAYIM_DOSYA_SECIN);
    if (f.size > ICE_DOSYA_EN_COK) return dosyaHatasi("degisti", SAYIM_DOSYA_DEGISTI);
    const ozet = form.get("ozet");
    const atla = form.get("atla") === "1";
    const bayt = new Uint8Array(await f.arrayBuffer());
    return dosyaSonucu(() => sayimDosyasiUygula(kisiOf(me), subeId, belgeId, { ad: f.name, bayt }, { ozet: typeof ozet === "string" ? ozet : null, atla }, getDb()));
  });
}

/** Bu sayıma yüklenmiş dosyalar (yazım yok) */
export async function magazaSayimDosyalari(subeId: string, belgeId: number): Promise<DosyaSonucu<SayimDosyasi[]>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    return dosyaSonucu(() => sayimDosyalari(kisiOf(me), subeId, belgeId, getDb()));
  });
}

/** Dosyayı geri alır ("Undo this file"): `cihaz` listedeki dosyanın anahtarı; ikinci geri alma etkisiz */
export async function magazaSayimDosyasiniGeriAl(subeId: string, belgeId: number, cihaz: string): Promise<DosyaSonucu<SayimDosyaGeriAlma>> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string" || !belgeKimligiMi(belgeId)) return dosyaHatasi("belge_yok", BELGE_YOK);
    if (typeof cihaz !== "string") return dosyaHatasi("dosya_yok", SAYIM_DOSYA_YOK);
    return dosyaSonucu(() => sayimDosyasiniGeriAl(kisiOf(me), subeId, belgeId, cihaz, getDb()));
  });
}
