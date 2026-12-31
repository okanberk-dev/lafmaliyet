import "server-only";

import { etiketMetinleri } from "@/lib/perakende/etiket-metin";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { kacakMetin } from "@/lib/perakende/kacak-metin";
import { sayimDosyaSayfaBasligi as dosya } from "@/lib/perakende/sayim-dosya-metin";
import { fisSayfaBasligi as fis } from "@/lib/perakende/mal-kabul-metin";
import { magazaSatisMetinleri } from "@/lib/perakende/satislar-metin";
import { sayimSayfaBasligi as sayim } from "@/lib/perakende/sayim-metin";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import { stokOzetiSayfaBasligi as stok } from "@/lib/perakende/stok-ozeti-metin";
import { urunSayfaBasligi as urun } from "@/lib/perakende/urun-metin";
import { magazaDili } from "@/server/dil";

/**
 * Mağaza sayfalarının sekme başlığı: metin kataloglarının başlık yardımcıları (src/lib/perakende), ekranla aynı dilde
 * (kişinin seçimi, yoksa seçili şubenin dili; src/server/dil.ts › magazaDili)
 */
type Sube = { locale?: string | null } | null | undefined;

const dilde = async (sube: Sube) => ({ locale: await magazaDili(sube) });

export const urunSayfaBasligi = async (sube: Sube, sayfa: Parameters<typeof urun>[1]) => urun(await dilde(sube), sayfa);
export const etiketSayfaBasligi = async (sube: Sube) => etiketMetinleri(await magazaDili(sube)).sayfa.baslik;
export const sayimSayfaBasligi = async (sube: Sube, sayfa: Parameters<typeof sayim>[1]) => sayim(await dilde(sube), sayfa);
export const sayimToplaSayfaBasligi = async (sube: Sube) => sayimToplaMetinleri(await magazaDili(sube)).baslik;
export const fisSayfaBasligi = async (sube: Sube, tur: Parameters<typeof fis>[1], sayfa: Parameters<typeof fis>[2]) => fis(await dilde(sube), tur, sayfa);
export const stokOzetiSayfaBasligi = async (sube: Sube) => stok(await dilde(sube));
export const depoBolumleriSayfaBasligi = async (sube: Sube) => depoBolumuMetinleri(await magazaDili(sube)).baslik;
export const magazaBolumleriSayfaBasligi = async (sube: Sube) => magazaBolumleriMetinleri(await magazaDili(sube)).baslik;
export const bolumlerArasiSayfaBasligi = async (sube: Sube) => depoBolumuMetinleri(await magazaDili(sube)).tasima.baslik;
export const depolarSayfaBasligi = async (sube: Sube) => icDepoMetinleri(await magazaDili(sube)).baslik;
export const satislarSayfaBasligi = async (sube: Sube) => magazaSatisMetinleri(await magazaDili(sube)).baslik;
export const kacakSayfaBasligi = async (sube: Sube) => kacakMetin(await magazaDili(sube)).baslik;
export const sayimDosyaSayfaBasligi = async (sube: Sube, belge?: Parameters<typeof dosya>[1]) => dosya(await dilde(sube), belge);
