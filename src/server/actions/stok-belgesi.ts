"use server";

import { z } from "zod";

import { BELGE_TURLERI } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { okutmaSonrasiBildir } from "@/server/notify/magaza-belge-push";
import {
  acilisaCevir,
  adetDuzelt,
  ayniBelgeNoluMalKabuller,
  belgeAc,
  belgeGetir,
  belgeleriListele,
  belgeyiGeriCek,
  belgeyiIptalEt,
  belgeyiTamamla,
  okutmalariYaz,
  sayimCihazlari,
  sayimiBitir,
  sayimiOnayla,
  saymayaDevam,
  tamamlamaOnizlemesi,
} from "@/server/perakende/stok-belgesi";

import { attempt } from "./util";

/**
 * Mağaza stok belgesinin sunucu eylemleri (KP-46a; docs/MAGAZA-STOK.md): ince sarmalayıcı. Kapı burada `requireCan` (sayan
 * `stok.say`, yetkili işler `stok.onay`; src/lib/roles.ts), asıl denetim veri katmanında (src/server/perakende/stok-belgesi.ts):
 * şube kapsamı, şubeyi belgeden alma, kör sayım, geçişler. Girdinin biçimi veri katmanının Zod şemalarıyla doğrulanır; burada
 * yalnız kimlik ve sayfalama. Ekranlar KP-48 ve KP-49'da; telefonun sabit sözleşmeli okutma ucu KP-48a'da.
 */

const zBelgeId = z.number({ message: "Belge seçin" }).int({ message: "Belge bulunamadı" }).min(1, { message: "Belge bulunamadı" }).max(2_147_483_647, { message: "Belge bulunamadı" });
/** Ekranın bildiği belge sürümü (KP-48b): tutmazsa "Belge değişti, yeniden yükleyin". Verilmezse denetlenmez (eski çağıran) */
const zSurum = z.number({ message: "Belge değişti, yeniden yükleyin" }).int({ message: "Belge değişti, yeniden yükleyin" }).min(0, { message: "Belge değişti, yeniden yükleyin" }).max(2_147_483_647, { message: "Belge değişti, yeniden yükleyin" }).nullish();
/** Tamamla penceresinin gördüğü dosya olayı sayısı (yalnız mal kabulde gelir); tutmazsa "Belge değişti, yeniden yükleyin" */
const zDosyaOlayi = z.number({ message: "Belge değişti, yeniden yükleyin" }).int({ message: "Belge değişti, yeniden yükleyin" }).min(0, { message: "Belge değişti, yeniden yükleyin" }).nullish();
const zSubeId = z.string({ message: "Şube seçin" }).min(1, { message: "Şube seçin" }).max(64, { message: "Şube bulunamadı" });

/** Yeni sayım, mal kabul ya da stok çıkışı (şube istemciden; kişinin şubesiyle denetlenir) */
export async function stokBelgesiAc(subeId: string, girdi: unknown) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => belgeAc(me, zSubeId.parse(subeId), girdi as Parameters<typeof belgeAc>[2], getDb()));
  });
}

/**
 * Okutma olaylarını toplu gönder (en çok 200; aynı kimlikli olay bir kez yazılır). Personelin taslak stok çıkışına ilk
 * okutması yetkiliye telefon bildirimi olur (işlemden sonra, src/server/notify/magaza-belge-push.ts)
 */
export async function stokOkutmalariGonder(belgeId: number, gonderim: unknown) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(async () => {
      const id = zBelgeId.parse(belgeId);
      const r = await okutmalariYaz(me, id, gonderim as Parameters<typeof okutmalariYaz>[2], getDb());
      okutmaSonrasiBildir(me, id, r);
      return r;
    });
  });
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
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => adetDuzelt(me, zBelgeId.parse(belgeId), zDuzeltme.parse(girdi), getDb()));
  });
}

/** Sayımı bitir: kasaya gider, fark kasada hesaplanır */
export async function stokSayiminiBitir(belgeId: number, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => sayimiBitir(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum)));
  });
}

/**
 * Mal kabulü ya da stok çıkışını tamamla (çıkışı yalnız yetkili tamamlar; veri katmanı denetler). Ekran gördüğü sürümü verir
 * (KP-49) ve mal kabulde pencerenin gördüğü dosya olayı sayısını: belge o arada değiştiyse "Belge değişti, yeniden yükleyin"
 */
export async function stokBelgesiniTamamla(belgeId: number, surum?: number | null, dosyaOlayi?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => belgeyiTamamla(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum), zDosyaOlayi.parse(dosyaOlayi)));
  });
}

/** Bitirilmiş sayımı yeniden okutmaya aç */
export async function stokSaymayaDevam(belgeId: number, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => saymayaDevam(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum)));
  });
}

/** Sayımı onayla: sayılmayanlar kararı zorunlu ("degistirme" ya da "sifirla") */
export async function stokSayiminiOnayla(belgeId: number, girdi: { sayilmayanlar?: unknown; surum?: number | null }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => sayimiOnayla(me, zBelgeId.parse(belgeId), { sayilmayanlar: girdi?.sayilmayanlar, surum: zSurum.parse(girdi?.surum) }, getDb()));
  });
}

/** Onaylanmamış tam sayımı mağazanın açılış sayımına çevir (uygulanmış sayım yokken; veri katmanı denetler) */
export async function stokSayiminiAcilisaCevir(belgeId: number, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => acilisaCevir(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum)));
  });
}

/** Onaydan önce iptal (nedeni zorunlu) */
export async function stokBelgesiniIptalEt(belgeId: number, neden: string, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => belgeyiIptalEt(me, zBelgeId.parse(belgeId), neden, getDb(), zSurum.parse(surum)));
  });
}

/** Onaylı ama kasada uygulanmamış belgeyi geri çek (nedeni zorunlu) */
export async function stokBelgesiniGeriCek(belgeId: number, neden: string, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => belgeyiGeriCek(me, zBelgeId.parse(belgeId), neden, getDb(), zSurum.parse(surum)));
  });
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
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => belgeleriListele(me, zSubeId.parse(subeId), zListe.parse(secenek ?? {}), getDb()));
  });
}

/** Tek belge (kör sayım: beklenen ve fark yalnız yetkilinin yanıtında) */
export async function stokBelgesiniGetir(belgeId: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => belgeGetir(me, zBelgeId.parse(belgeId), getDb()));
  });
}

/**
 * Bitir'in onay penceresi (KP-48b): sayıma okutma gönderen cihazlar, kişi ve cihaz adı, son gönderim, telefonun bildirdiği
 * bekleyen. Sayan da görür: beklenen ve fark yok (kör sayım)
 */
export async function stokSayimCihazlari(belgeId: number, subeId: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => sayimCihazlari(me, zBelgeId.parse(belgeId), zSubeId.parse(subeId), getDb()));
  });
}

/**
 * Tamamla'nın onay penceresi (KP-49): mal kabule ya da çıkışa okutma gönderen cihazlar, kasanın stok desteği, belgeye girecek
 * ürün ve adet, Tamamla'yı durduranlar. Stok ve kasa bakiyesi yok
 */
export async function stokTamamlamaOnizlemesi(belgeId: number, subeId: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => tamamlamaOnizlemesi(me, zBelgeId.parse(belgeId), zSubeId.parse(subeId), getDb()));
  });
}

/** Aynı belge numarasıyla açılmış öbür mal kabuller (uyarı; engellemez). `haric`: açık belgenin kendisi */
export async function stokAyniBelgeNo(subeId: string, no: string, haric?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => ayniBelgeNoluMalKabuller(me, zSubeId.parse(subeId), z.string().max(200).parse(no), getDb(), haric == null ? undefined : zBelgeId.parse(haric)));
  });
}
