"use client";

import { useEffect } from "react";

/**
 * Derin bağlantıda ürün bulunamadığında ("Bu ürün panelde bulunamadı" notu) adresteki `kalem` ve `site` sorgularını
 * düşürür: ay seçici ve filtreler mevcut sorguyu koruyup yeniden gezindiği için sorgu kalırsa not sonraki gezinmelerde
 * de çıkardı. `history.replaceState` sunucuya gitmez (sayfa ve not o görünümde kalır); şube sorgusu korunur
 */
export function BaglantiTemizle() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("kalem") && !url.searchParams.has("site")) return;
    url.searchParams.delete("kalem");
    url.searchParams.delete("site");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  return null;
}
