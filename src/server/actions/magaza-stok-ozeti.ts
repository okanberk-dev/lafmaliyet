"use server";

import { bolumSorgusuOku } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { yerSorgusuOku } from "@/lib/perakende/ic-depo";
import { STOK_ARAMA_EN_COK, stokSuzgeciOf } from "@/lib/perakende/stok-ozeti";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { magazaKisisiOf } from "@/server/perakende/kisi";
import { STOK_DOSYA_COK_BUYUK, STOK_DOSYA_OZET_YOK, stokOzetiDosyasi } from "@/server/perakende/stok-ozeti";
import { UserError } from "@/server/user-error";

/**
 * Mağazanın Stok özeti listesini indirme eylemi (docs/MAGAZA-STOK.md › Stok özeti ekranı › Listeyi indir): ince sarmalayıcı.
 * Kapı `requireCan("stok.onay", "sube")` (yönetici, müdür; personel açmaz), kişi oturumdan (rol ve şube istemciden okunmaz); şube,
 * katalog kapısı ve şubenin stok özelliği veri katmanında (src/server/perakende/stok-ozeti.ts stokOzetiDosyasi). Süzgeç,
 * arama, deneme sekmesi, yer ve bölüm (İç depolar; `?yer=` ve `?bolum=` ile aynı yazım) ekranın adresinden gelir; bilinmeyen süzgeç ve yer "tümü",
 * arama 200 karakterde kesilir. Dosya base64 döner (içe aktarmanın indirmesi gibi). Yalnız okur: yazmaz, sayfayı tazelemez.
 *
 * Ret `kod` ile döner: ekran "cok_buyuk" ve "ozet_yok"u kendi metniyle, ötekini Türkçede veri katmanının cümlesiyle yazar.
 * `UserError` dışındaki hata yukarı fırlar (Next'in hata sınırı).
 */

export type StokDosyasiHatasi = { ok: false; kod: "cok_buyuk" | "ozet_yok" | "genel"; metin: string };

export async function magazaStokOzetiDosyasi(
  subeId: string,
  secenek: { suzgec?: unknown; arama?: unknown; deneme?: unknown; yer?: unknown; bolum?: unknown },
): Promise<{ ok: true; deger: { ad: string; base64: string } } | StokDosyasiHatasi> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    if (typeof subeId !== "string") return { ok: false, kod: "genel", metin: magazaHata.tr.ortak.subeYok };
    const s = secenek && typeof secenek === "object" ? secenek : {};
    try {
      const d = await stokOzetiDosyasi(
        magazaKisisiOf(me),
        subeId,
        { suzgec: stokSuzgeciOf(s.suzgec), arama: typeof s.arama === "string" ? s.arama.slice(0, STOK_ARAMA_EN_COK) : "", deneme: s.deneme === true, yer: yerSorgusuOku(s.yer), bolum: bolumSorgusuOku(s.bolum) },
        getDb(),
      );
      return { ok: true, deger: { ad: d.ad, base64: Buffer.from(d.bayt).toString("base64") } };
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      const kod = e.message === STOK_DOSYA_COK_BUYUK ? "cok_buyuk" : e.message === STOK_DOSYA_OZET_YOK ? "ozet_yok" : "genel";
      return { ok: false, kod, metin: e.message };
    }
  });
}
