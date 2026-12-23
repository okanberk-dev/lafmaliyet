"use client";

import "./globals.css";

import { useState } from "react";

import { sayfaDili } from "@/components/dil/dil-saglayici";
import { ErrorView } from "@/components/panel/error-view";
import { kitMetin } from "@/components/ui/kit-metin";

/**
 * En dıştaki hata ekranı: kök düzenin (src/app/layout.tsx) kendisi çizilemezse. Kök düzenin yerine geçer, bu yüzden
 * kendi <html>, <body> ve stilleri var (yazı tipi sistemin; Geist kök düzende yüklenir).
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  // Düşen sayfanın dili (kök düzenin betiği yazmıştı); bu ekran onun <html>'inin yerine geçer
  const [dil] = useState(sayfaDili);
  return (
    <html lang={dil} suppressHydrationWarning className="h-full antialiased">
      <body className="min-h-full bg-background px-4 py-6 font-sans text-foreground">
        <title>{kitMetin(dil).adres.hataBasligi}</title>
        <ErrorView error={error} retry={retry} />
      </body>
    </html>
  );
}
