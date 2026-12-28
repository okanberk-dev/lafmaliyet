/**
 * Kopyalanan uyarı metninin ekrandan bilinen satırları: kişinin rolü ve seçili şube (kenar çubuğu yazar:
 * src/components/panel/sidebar.tsx), sekmenin sürümü (derlemede gömülür: next.config.ts › env). Sürüm sunucunun değil
 * sekmenindir: eski kalmış sekme böyle anlaşılır. Hiçbiri için istek gitmez; bilinmeyen satır yazılmaz (kopya.ts).
 */

import type { Role } from "../constants";
import { kopyaMetni, type KopyaAlanlari } from "./kopya";

const BOS: Pick<KopyaAlanlari, "rol" | "sube"> = { rol: null, sube: null };
let baglam = BOS;

/** Panel açılınca ve şube değişince; dönen işlev panelden çıkınca siler (giriş ekranında önceki kişinin rolü kalmasın) */
export function uyariBaglami(rol: Role, sube: string | null): () => void {
  const yeni = (baglam = { rol, sube });
  return () => {
    if (baglam === yeni) baglam = BOS;
  };
}

/** Bu cihazda, bu ekranda çıkan uyarının metni. `an`: uyarının çıktığı an (düğmeye dokunulan değil) */
export function buUyarininMetni(a: Pick<KopyaAlanlari, "kod" | "kayit" | "an">): string {
  const tarayicida = typeof window !== "undefined" && typeof navigator !== "undefined";
  return kopyaMetni(
    {
      ...a,
      ekran: tarayicida ? window.location?.pathname : null,
      surum: process.env.SEKME_SURUMU,
      commit: process.env.SEKME_COMMIT,
      tarayici: tarayicida ? navigator.userAgent : null,
      ...baglam,
    },
    tarayicida ? navigator.maxTouchPoints : 0,
  );
}
