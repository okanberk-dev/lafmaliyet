"use server";

import { z } from "zod";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { BELGE_SATIR_EN_COK, BELGE_TURLERI } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { okutmaSonrasiBildir } from "@/server/notify/magaza-belge-push";
import type { BolumOnayGirdisi } from "@/server/perakende/bolum-sayimi";
import { sayimBelgesiniYanitla } from "@/server/perakende/sayim-belgeleri";
import { sayimiGeriAl, sayimiSil } from "@/server/perakende/sayim-silme";
import { iptalOzeti } from "@/server/perakende/sayilmayan-satir";
import {
  acilisaCevir,
  acilisOlarakIsaretle,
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

import { attempt, kesinSonuc } from "./util";

/**
 * Mağaza stok belgesinin sunucu eylemleri (KP-46a; docs/MAGAZA-STOK.md): ince sarmalayıcı. Kapı burada `requireCan` (sayan
 * `stok.say`, yetkili işler `stok.onay`; src/lib/roles.ts), asıl denetim veri katmanında (src/server/perakende/stok-belgesi.ts):
 * şube kapsamı, şubeyi belgeden alma, kör sayım, geçişler. Girdinin biçimi veri katmanının Zod şemalarıyla doğrulanır; burada
 * yalnız kimlik ve sayfalama. Ekranlar KP-48 ve KP-49'da; telefonun sabit sözleşmeli okutma ucu KP-48a'da.
 */

const zBelgeId = z.number({ message: magazaHata.tr.belge.sec }).int({ message: magazaHata.tr.belge.yok }).min(1, { message: magazaHata.tr.belge.yok }).max(2_147_483_647, { message: magazaHata.tr.belge.yok });
/** Ekranın bildiği belge sürümü (KP-48b): tutmazsa "Belge değişti, yeniden yükleyin". Verilmezse denetlenmez (eski çağıran) */
const zSurum = z.number({ message: magazaHata.tr.belge.degisti }).int({ message: magazaHata.tr.belge.degisti }).min(0, { message: magazaHata.tr.belge.degisti }).max(2_147_483_647, { message: magazaHata.tr.belge.degisti }).nullish();
const zIcinde = z.boolean({ message: magazaHata.tr.belge.degisti });
/** Tamamla penceresinin gördüğü dosya olayı sayısı (yalnız mal kabulde gelir); tutmazsa "Belge değişti, yeniden yükleyin" */
const zDosyaOlayi = z.number({ message: magazaHata.tr.belge.degisti }).int({ message: magazaHata.tr.belge.degisti }).min(0, { message: magazaHata.tr.belge.degisti }).nullish();
/** Tamamla penceresinde bölümü sorulup "Bilmiyorum" denen ürünler; eski sekme göndermez, yanıtsız soru varsa cümleyle reddedilir */
const zBolumuBilinmeyen = z.array(z.number().int().min(1).max(2_147_483_647), { message: magazaHata.tr.belge.tamamla.bolumYanitsiz }).max(BELGE_SATIR_EN_COK, { message: magazaHata.tr.belge.tamamla.bolumYanitsiz }).nullish();
const zSubeId = z.string({ message: magazaHata.tr.ortak.subeSecin }).min(1, { message: magazaHata.tr.ortak.subeSecin }).max(64, { message: magazaHata.tr.ortak.subeYok });

/** Yeni sayım, mal kabul ya da stok çıkışı (şube istemciden; kişinin şubesiyle denetlenir). `islem`: isteğin numarası (`belgeAc`) */
export async function stokBelgesiAc(subeId: string, girdi: unknown, islem?: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return kesinSonuc(() => belgeAc(me, zSubeId.parse(subeId), girdi as Parameters<typeof belgeAc>[2], getDb(), islem));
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
    olayId: z.string({ message: magazaHata.tr.belge.okutma.duzeltilecekYok }),
    yeniAdet: z.number({ message: magazaHata.tr.belge.okutma.adetSayi }).int({ message: magazaHata.tr.belge.okutma.adetTam }).min(0, { message: magazaHata.tr.belge.okutma.adetEksi }).max(100_000, { message: magazaHata.tr.belge.okutma.adetBuyuk }),
    geriAlmaId: z.string({ message: magazaHata.tr.belge.okutma.geriAlmaKimligi }),
    yeniOlayId: z.string({ message: magazaHata.tr.belge.okutma.yeniKimlik }).nullish(),
    cihaz: z.string({ message: magazaHata.tr.belge.okutma.cihazYok }),
    cihazAdi: z.string({ message: magazaHata.tr.belge.alan.cihazAdi.metin }).nullish(),
    zaman: z.string({ message: magazaHata.tr.belge.okutma.anYok }),
    gonderim: z.string({ message: magazaHata.tr.belge.an.gonderim.yok }),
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
 * (KP-49) ve mal kabulde pencerenin gördüğü dosya olayı sayısını: belge o arada değiştiyse "Belge değişti, yeniden yükleyin".
 * `bolumuBilinmeyen`: "Hangi bölümden aldınız?"a "Bilmiyorum" denen ürünler
 */
export async function stokBelgesiniTamamla(belgeId: number, surum?: number | null, dosyaOlayi?: number | null, bolumuBilinmeyen?: number[] | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => belgeyiTamamla(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum), zDosyaOlayi.parse(dosyaOlayi), zBolumuBilinmeyen.parse(bolumuBilinmeyen)));
  });
}

/** Bitirilmiş sayımı yeniden okutmaya aç */
export async function stokSaymayaDevam(belgeId: number, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => saymayaDevam(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum)));
  });
}

/**
 * Sayımı onayla: sayılmayanlar kararı zorunlu ("degistirme" ya da "sifirla"); `bakilan`: onaylamadan önce işaretlenen noktalar;
 * `bolum`: bölüm sayımının yanıtları (bulunamayan mal, Bölümsüz'de kalan)
 */
export async function stokSayiminiOnayla(belgeId: number, girdi: { sayilmayanlar?: unknown; surum?: number | null; bakilan?: unknown; bolum?: BolumOnayGirdisi }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => sayimiOnayla(me, zBelgeId.parse(belgeId), { sayilmayanlar: girdi?.sayilmayanlar, surum: zSurum.parse(girdi?.surum), bakilan: girdi?.bakilan, ...(girdi?.bolum === undefined ? {} : { bolum: girdi.bolum }) }, getDb()));
  });
}

/** Sayımdan sonra tamamlanan belgenin sorusu: mal sayılan adetlerin içinde mi. Beklenen ve fark yanıtla yeniden hesaplanır */
export async function stokSayimBelgesiniYanitla(belgeId: number, girdi: { belge: number; icinde: boolean; surum?: number | null }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => sayimBelgesiniYanitla(me, zBelgeId.parse(belgeId), { belge: zBelgeId.parse(girdi?.belge), icinde: zIcinde.parse(girdi?.icinde), surum: zSurum.parse(girdi?.surum) }, getDb()));
  });
}

/** Onaylanmamış tam sayımı mağazanın açılış sayımına çevir (uygulanmış sayım yokken; veri katmanı denetler) */
export async function stokSayiminiAcilisaCevir(belgeId: number, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => acilisaCevir(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum)));
  });
}

/** Uygulanmış ilk tam sayımı mağazanın açılış sayımı olarak işaretle (yalnız yönetici; açılış sayımı yokken) */
export async function stokSayiminiAcilisIsaretle(belgeId: number, surum?: number | null) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => acilisOlarakIsaretle(me, zBelgeId.parse(belgeId), getDb(), zSurum.parse(surum)));
  });
}

/** Sayımın iptal penceresi: okutulan ürün, adet ve bilinmeyen barkod sayısı */
export async function stokIptalOzeti(belgeId: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => iptalOzeti(me, zBelgeId.parse(belgeId), getDb()));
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

/** Biten sayımı sil: yalnız asıl yönetici (veri katmanı denetler), 30 gün içinde geri alınır, stok değişmez. `uygulandi`: onay penceresinin yazdığı */
export async function stokSayiminiSil(belgeId: number, uygulandi: boolean) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => sayimiSil(me, zBelgeId.parse(belgeId), getDb(), z.boolean().parse(uygulandi)));
  });
}

/** Silinen sayımı listeye döndür: yalnız asıl yönetici, silindikten sonra 30 gün içinde */
export async function stokSayiminiGeriAl(belgeId: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => sayimiGeriAl(me, zBelgeId.parse(belgeId), getDb()));
  });
}

const zListe = z
  .object({
    tur: z.enum(BELGE_TURLERI, { message: magazaHata.tr.belge.turYok }).optional(),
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
 * bekleyen. Sayan da görür: beklenen ve fark yok (kör sayım). `onayda` (stoğu azalacak ürünler, yoldaki belgeler) yalnız onaylayana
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
export async function stokAyniBelgeNo(subeId: string, no: string, haric?: number | null, islem?: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => ayniBelgeNoluMalKabuller(me, zSubeId.parse(subeId), z.string({ message: magazaHata.tr.belge.alan.belgeNo.metin }).max(200, { message: magazaHata.tr.belge.alan.belgeNo.uzun(200) }).parse(no), getDb(), haric == null ? undefined : zBelgeId.parse(haric), islem));
  });
}
