"use client";

import { ErrorView } from "@/components/panel/error-view";

/**
 * QR menünün hata ekranı: müşteri görür. Hangi hata olursa olsun yalnız menünün şu an açılamadığı yazar: neden (aylık hak,
 * adres), sahibin yolu, uyarının kodu ve Kopyala yok (docs/UYARILAR.md).
 */
export default function MenuError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="min-h-dvh bg-background px-4 py-6">
      <ErrorView error={error} retry={retry} musteri />
    </main>
  );
}
