"use server";

import { z } from "zod";

import { SAYIM_BOLUM_DURUMLARI } from "@/lib/perakende/bolum-sayimi";
import { BOLUM_SAYISI_EN_COK } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { BELGE_SATIR_EN_COK } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { sayimBolumleriniYaz, urunleriBastanSay, urunleriSayimdanCikar, yenidenYokYaz } from "@/server/perakende/bolum-sayimi";

import { attempt, kesinSonuc } from "./util";

/**
 * Bölüm sayımının ekran eylemleri (docs/MAGAZA-STOK.md › Bölüm sayımı): ince sarmalayıcı. Bölüm ekleme, "bitti", "boş",
 * "sayılmadı" ve "hiçbirinde yok" sayanındır (`stok.say`); baştan saydırma ve sayımdan çıkarma onaylayanındır (`stok.onay`).
 * Asıl denetim veri katmanında (src/server/perakende/bolum-sayimi.ts). Açma, bitirme ve onay öbür sayımların eylemleriyle
 */

const kimlik = (metin: string) => z.number({ message: metin }).int({ message: metin }).min(1, { message: metin }).max(2_147_483_647, { message: metin });
const zBelgeId = kimlik(magazaHata.tr.belge.yok);
const zSurum = z.number({ message: magazaHata.tr.belge.degisti }).int({ message: magazaHata.tr.belge.degisti }).min(0, { message: magazaHata.tr.belge.degisti }).max(2_147_483_647, { message: magazaHata.tr.belge.degisti });
const zUrun = kimlik(magazaHata.tr.belge.bilgiGecersiz);
const zUrunler = z.array(zUrun, { message: magazaHata.tr.belge.bolumSayimi.urunSecin }).min(1, { message: magazaHata.tr.belge.bolumSayimi.urunSecin }).max(BELGE_SATIR_EN_COK, { message: magazaHata.tr.belge.bilgiGecersiz });
const zBolumler = z
  .object({
    ekle: z.array(kimlik(magazaHata.tr.belge.bolumSayimi.sec)).max(BOLUM_SAYISI_EN_COK).optional(),
    durumlar: z.array(z.object({ id: kimlik(magazaHata.tr.belge.bolumSayimi.sec), durum: z.enum(SAYIM_BOLUM_DURUMLARI) }).strict()).max(BOLUM_SAYISI_EN_COK).optional(),
  })
  .strict();

/** Sayıma bölüm ekle ya da bölümün durumunu yaz (bitti, boş, sayılmadı, yeniden sayılıyor) */
export async function bolumSayimiBolumleri(belgeId: number, girdi: z.input<typeof zBolumler>) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return kesinSonuc(async () => {
      await sayimBolumleriniYaz(me, zBelgeId.parse(belgeId), zBolumler.parse(girdi), getDb());
    });
  });
}

/** Baştan sayılacak ürün bu sayımın hiçbir bölümünde yok (ya da yanıtı geri al) */
export async function bolumSayimiHicbirindeYok(belgeId: number, urunId: number, yok: boolean) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(async () => {
      await yenidenYokYaz(me, zBelgeId.parse(belgeId), zUrun.parse(urunId), yok === true, getDb());
    });
  });
}

/** Ürünlerin bu sayımdaki okutmalarını geri al, sayımı yeniden aç */
export async function bolumSayimiBastanSay(belgeId: number, girdi: { surum: number; urunler: number[] }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => urunleriBastanSay(me, zBelgeId.parse(belgeId), { surum: zSurum.parse(girdi?.surum), urunler: zUrunler.parse(girdi?.urunler) }, getDb()));
  });
}

/** Ürünleri sayımın dışında bırak ya da geri al: bölümleri ve toplamı değişmez */
export async function bolumSayimindanCikar(belgeId: number, girdi: { surum: number; urunler: number[]; cikar: boolean }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => urunleriSayimdanCikar(me, zBelgeId.parse(belgeId), { surum: zSurum.parse(girdi?.surum), urunler: zUrunler.parse(girdi?.urunler), cikar: girdi?.cikar === true }, getDb()));
  });
}
