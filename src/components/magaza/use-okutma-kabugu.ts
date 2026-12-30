"use client";

import { useEffect, useRef } from "react";

import type { KabukKaydi } from "@/lib/perakende/okutma-kabugu";

/** Sayfa açılışının işi bitsin: kabuğun dosyaları okutmayla yarışmasın */
const HAZIRLIK_MS = 3_000;

/** Tembel: okutma ekranının ilk yüküne girmez */
const depo = () => import("./okutma-kabugu-deposu");
const depoVar = () => typeof caches !== "undefined" && "serviceWorker" in navigator;

/**
 * Okutma sayfasını bağlantı yokken açılmaya hazırlar (docs/MAGAZA-STOK.md › Bağlantı yokken açılış): belgenin açılış bilgisi
 * değiştikçe yazılır, belge okutmaya kapanınca silinir; tam sayfa açılınca ve bağlantı gelince kabuk ve dosyaları yenilenir,
 * yarıda kaldıysa sayfaya dönülünce yeniden denenir.
 * `kabuk`: açık olan zaten kabuğun kendisi
 */
export function useOkutmaKabugu(kayit: KabukKaydi, { acik, kabuk }: { acik: boolean; kabuk: boolean }): void {
  const metin = JSON.stringify(kayit);
  const { id } = kayit.belge;
  // Yazımlar sırayla: eskisi yenisinin üstüne düşmesin
  const sira = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!depoVar()) return;
    sira.current = sira.current.then(depo).then((d) => (acik ? d.kabukKaydiYaz(JSON.parse(metin) as KabukKaydi) : d.kabukKaydiSil(id))).catch(() => undefined);
  }, [metin, acik, id]);

  useEffect(() => {
    // Geliştirmede dosya adları içeriğe göre değildir: saklanan eskisi yenisinin yerine geçerdi
    if (kabuk || !acik || !depoVar() || process.env.NODE_ENV !== "production") return;
    let hazir = false;
    const hazirla = () => void depo().then((d) => d.kabuguKur(kayit.okuyucu)).then((x) => (hazir = x)).catch(() => undefined);
    const donus = () => {
      if (!hazir && document.visibilityState === "visible") hazirla();
    };
    const t = setTimeout(hazirla, HAZIRLIK_MS);
    window.addEventListener("online", hazirla);
    document.addEventListener("visibilitychange", donus);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", hazirla);
      document.removeEventListener("visibilitychange", donus);
    };
  }, [kabuk, acik, kayit.okuyucu]);
}
