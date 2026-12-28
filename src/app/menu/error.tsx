"use client";

import { ErrorView } from "@/components/panel/error-view";

/**
 * QR menünün hata ekranı: müşteri görür. Panel veritabanına ulaşamadığında neden (aylık hak, adres) ve sahibin yolu
 * yazılmaz, yalnız menünün şu an açılamadığı; başka hatada uygulamanın hata ekranının (src/app/error.tsx) aynısı.
 */
export default function MenuError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="min-h-dvh bg-background px-4 py-6">
      <ErrorView error={error} retry={retry} musteri />
    </main>
  );
}
