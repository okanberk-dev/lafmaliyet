/**
 * Kopyalanan uyarı metninin ekrandan bilinen satırları: kişinin rolü ve seçili şube (kenar çubuğu yazar:
 * src/components/panel/sidebar.tsx), sekmenin sürümü (derlemede gömülür: next.config.ts › env). Sürüm sunucunun değil
 * sekmenindir: eski kalmış sekme böyle anlaşılır. Hiçbiri için istek gitmez; bilinmeyen satır yazılmaz (kopya.ts).
 */

import type { Role } from "../constants";
import { kopyaMetni, type KopyaAlanlari } from "./kopya";

const BOS: Pick<KopyaAlanlari, "rol" | "sube"> = { rol: null, sube: null };
let baglam = BOS;
const dinleyenler = new Set<() => void>();

function yaz(yeni: typeof BOS): void {
  baglam = yeni;
  dinleyenler.forEach((haber) => haber());
}

/** Uyarıyı gören kişinin rolü (null: bilinmiyor) ve değişince haber: hata ekranı kenar çubuğundan önce çizilebilir */
export const uyariRolu = (): Role | null => baglam.rol ?? null;
export function uyariRolunuDinle(haber: () => void): () => void {
  dinleyenler.add(haber);
  return () => void dinleyenler.delete(haber);
}

/** Panel açılınca ve şube değişince; dönen işlev panelden çıkınca siler (giriş ekranında önceki kişinin rolü kalmasın) */
export function uyariBaglami(rol: Role, sube: string | null): () => void {
  const yeni = { rol, sube };
  yaz(yeni);
  return () => {
    if (baglam === yeni) yaz(BOS);
  };
}

/** Uyarının çıktığı an ve yer: saat, ekran, kişinin rolü, seçili şube */
export type UyariDogumu = Pick<KopyaAlanlari, "an" | "ekran" | "rol" | "sube">;

/**
 * Şu an ve bu yer. Bildirim çıkarken alınır ve onunla kalır (uyari-eslikcisi.tsx): kişi başka sayfaya ya da şubeye geçtikten
 * sonra dokunsa da metin uyarının çıktığı yeri söyler
 */
export const uyariDogumu = (): UyariDogumu => ({ an: new Date(), ekran: typeof window === "undefined" ? null : (window.location?.pathname ?? null), ...baglam });

/** Bu cihazda çıkan uyarının metni; verilmeyen alan (sayfanın kendi uyarısında ekran, rol, şube) dokunulan anınkidir */
export function buUyarininMetni(a: Pick<KopyaAlanlari, "kod" | "kayit"> & UyariDogumu): string {
  const tarayicida = typeof window !== "undefined" && typeof navigator !== "undefined";
  return kopyaMetni(
    {
      ...uyariDogumu(),
      ...a,
      surum: process.env.SEKME_SURUMU,
      commit: process.env.SEKME_COMMIT,
      tarayici: tarayicida ? navigator.userAgent : null,
    },
    tarayicida ? navigator.maxTouchPoints : 0,
  );
}
