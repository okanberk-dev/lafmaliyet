"use client";

import "./globals.css";

import { useState } from "react";

import { sayfaDili } from "@/components/dil/dil-saglayici";
import { ErrorView } from "@/components/panel/error-view";
import { kitMetin } from "@/components/ui/kit-metin";
import { musteriYolu } from "@/lib/error-retry";
import { markaMetin } from "@/lib/marka-metin";

/**
 * En dıştaki hata ekranı: kök düzenin (src/app/layout.tsx) kendisi çizilemezse. Kök düzenin yerine geçer, bu yüzden
 * kendi <html>, <body> ve stilleri var (yazı tipi sistemin; Geist kök düzende yüklenir).
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  // Düşen sayfanın dili (kök düzenin betiği yazmıştı); bu ekran onun <html>'inin yerine geçer
  const [dil] = useState(sayfaDili);
  // Mağazaya ya da yurt dışı şubesine bağlı hesapta panelin kendi adı (sidebar.tsx yazmıştı)
  const [markali] = useState(() => typeof document !== "undefined" && document.documentElement?.dataset.marka === "asil");
  // QR menüde ekranı müşteri görür; Next'in adres kancası bu ekranda yok
  const [musteri] = useState(() => typeof window !== "undefined" && musteriYolu(window.location.pathname));
  return (
    <html lang={dil} suppressHydrationWarning className="h-full antialiased">
      <body className="min-h-full bg-background px-4 py-6 font-sans text-foreground">
        <title>{markali ? markaMetin(dil).hataBasligi : kitMetin(dil).adres.hataBasligi}</title>
        <ErrorView error={error} retry={retry} musteri={musteri} />
      </body>
    </html>
  );
}
