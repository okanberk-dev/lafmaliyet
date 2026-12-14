"use server";

import { z } from "zod";

import { BELGE_TURLERI } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { getDb } from "@/server/db";
import {
  adetDuzelt,
  belgeAc,
  belgeGetir,
  belgeleriListele,
  belgeyiGeriCek,
  belgeyiIptalEt,
  belgeyiTamamla,
  okutmalariYaz,
  sayimiBitir,
  sayimiOnayla,
  saymayaDevam,
} from "@/server/perakende/stok-belgesi";

import { attempt } from "./util";

/**
 * Mağaza stok belgesinin sunucu eylemleri (KP-46a; docs/MAGAZA-STOK.md): ince sarmalayıcı. Kapı burada `requireCan` (sayan
 * `stok.say`, yetkili işler `stok.onay`; src/lib/roles.ts), asıl denetim veri katmanında (src/server/perakende/stok-belgesi.ts):
 * şube kapsamı, şubeyi belgeden alma, kör sayım, geçişler. Girdinin biçimi veri katmanının Zod şemalarıyla doğrulanır; burada
 * yalnız kimlik ve sayfalama. Ekranlar KP-48 ve KP-49'da; telefonun sabit sözleşmeli okutma ucu KP-48a'da.
 */

const zBelgeId = z.number({ message: "Belge seçin" }).int({ message: "Belge bulunamadı" }).min(1, { message: "Belge bulunamadı" }).max(2_147_483_647, { message: "Belge bulunamadı" });
const zSubeId = z.string({ message: "Şube seçin" }).min(1, { message: "Şube seçin" }).max(64, { message: "Şube bulunamadı" });

/** Yeni sayım, mal kabul ya da stok çıkışı (şube istemciden; kişinin şubesiyle denetlenir) */
export async function stokBelgesiAc(subeId: string, girdi: unknown) {
  const me = await requireCan("stok.say");
  return attempt(() => belgeAc(me, zSubeId.parse(subeId), girdi as Parameters<typeof belgeAc>[2], getDb()));
}

/** Okutma olaylarını toplu gönder (en çok 200; aynı kimlikli olay bir kez yazılır) */
export async function stokOkutmalariGonder(belgeId: number, gonderim: unknown) {
  const me = await requireCan("stok.say");
  return attempt(() => okutmalariYaz(me, zBelgeId.parse(belgeId), gonderim as Parameters<typeof okutmalariYaz>[2], getDb()));
}

const zDuzeltme = z
  .object({
    olayId: z.string({ message: "Düzeltilecek okutma yok" }),
    yeniAdet: z.number({ message: "Adet sayı olmalı" }).int({ message: "Adet tam sayı olmalı" }).min(0, { message: "Adet eksi olamaz" }).max(100_000, { message: "Adet çok büyük" }),
    geriAlmaId: z.string({ message: "Geri almanın kimliği yok" }),
    yeniOlayId: z.string().nullish(),
    cihaz: z.string({ message: "Cihazın kimliği yok" }),
    cihazAdi: z.string().nullish(),
    zaman: z.string({ message: "An yok" }),
    gonderim: z.string({ message: "Gönderim anı yok" }),
  })
  .strict();

/** Elle adet düzeltmesi: eski okutma geri alınır, yeni adet yeni okutma olarak yazılır */
export async function stokAdetDuzelt(belgeId: number, girdi: unknown) {
  const me = await requireCan("stok.say");
  return attempt(() => adetDuzelt(me, zBelgeId.parse(belgeId), zDuzeltme.parse(girdi), getDb()));
}

/** Sayımı bitir: kasaya gider, fark kasada hesaplanır */
export async function stokSayiminiBitir(belgeId: number) {
  const me = await requireCan("stok.say");
  return attempt(() => sayimiBitir(me, zBelgeId.parse(belgeId), getDb()));
}

/** Mal kabulü ya da stok çıkışını tamamla (çıkışı yalnız yetkili tamamlar; veri katmanı denetler) */
export async function stokBelgesiniTamamla(belgeId: number) {
  const me = await requireCan("stok.say");
  return attempt(() => belgeyiTamamla(me, zBelgeId.parse(belgeId), getDb()));
}

/** Bitirilmiş sayımı yeniden okutmaya aç */
export async function stokSaymayaDevam(belgeId: number) {
  const me = await requireCan("stok.onay");
  return attempt(() => saymayaDevam(me, zBelgeId.parse(belgeId), getDb()));
}

/** Sayımı onayla: sayılmayanlar kararı zorunlu ("degistirme" ya da "sifirla") */
export async function stokSayiminiOnayla(belgeId: number, girdi: { sayilmayanlar?: unknown }) {
  const me = await requireCan("stok.onay");
  return attempt(() => sayimiOnayla(me, zBelgeId.parse(belgeId), { sayilmayanlar: girdi?.sayilmayanlar }, getDb()));
}

/** Onaydan önce iptal (nedeni zorunlu) */
export async function stokBelgesiniIptalEt(belgeId: number, neden: string) {
  const me = await requireCan("stok.onay");
  return attempt(() => belgeyiIptalEt(me, zBelgeId.parse(belgeId), neden, getDb()));
}

/** Onaylı ama kasada uygulanmamış belgeyi geri çek (nedeni zorunlu) */
export async function stokBelgesiniGeriCek(belgeId: number, neden: string) {
  const me = await requireCan("stok.onay");
  return attempt(() => belgeyiGeriCek(me, zBelgeId.parse(belgeId), neden, getDb()));
}

const zListe = z
  .object({
    tur: z.enum(BELGE_TURLERI, { message: "Bilinmeyen belge türü" }).optional(),
    acik: z.boolean().optional(),
    sayfa: z.number().int().min(1).max(100_000).optional(),
    sayfaBoyu: z.number().int().min(1).max(200).optional(),
  })
  .strict();

/** Şubenin belgeleri (yeniden eskiye) */
export async function stokBelgeleriniListele(subeId: string, secenek: unknown = {}) {
  const me = await requireCan("stok.say");
  return attempt(() => belgeleriListele(me, zSubeId.parse(subeId), zListe.parse(secenek ?? {}), getDb()));
}

/** Tek belge (kör sayım: beklenen ve fark yalnız yetkilinin yanıtında) */
export async function stokBelgesiniGetir(belgeId: number) {
  const me = await requireCan("stok.say");
  return attempt(() => belgeGetir(me, zBelgeId.parse(belgeId), getDb()));
}
