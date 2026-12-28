"use client";

import { useState } from "react";

import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";

/**
 * Okutma yapılmayan sayfalardaki bölüm adı kutuları (docs/MAGAZA-STOK.md › Bölüm adları): el terminalinin okuttuğu kod kutudan
 * çıkar, yazılan kalır ve nedeni söylenir. `okutulan`: odaktaki kutunun `data-ad-yeri`'si, kutu değilse boş yazı; yazmaya devam
 * edilince `temizle` ile kalkar. Okutma ekranlarının kendi okuyucusu vardır (sayim-ekrani.tsx)
 */
export function useAdOkutmasi(etkin: boolean): { okutulan: string | null; temizle: () => void } {
  const [okutulan, setOkutulan] = useState<string | null>(null);
  const soyle = () => setOkutulan((typeof document === "undefined" ? null : document.activeElement)?.closest("[data-ad-yeri]")?.getAttribute("data-ad-yeri") ?? "");
  useBarkodOkuyucu({ etkin, onOkut: soyle, onHata: soyle, almaz: () => true, tekrarSustur: false });
  return { okutulan, temizle: () => setOkutulan(null) };
}
