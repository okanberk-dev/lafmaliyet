import { cn } from "@/lib/utils";

/**
 * Kapalı indirmenin yeri (P6; src/lib/cikti-para.ts, docs/SUBE.md › Ekran dışı çıktılar). İndirme bağlantıları `download`
 * özniteliği taşır: tarayıcı ucun 409'unu ve açıklamasını göstermez, başarısız bir indirme başlatır. Bu yüzden bağlantıyı
 * çizen ekran kapıyı (`yabanciKapsamKapali("dosya:…", …)`) kendisi sorar ve kapalıysa bağlantı yerine bu metni çizer.
 */
export function KapaliDosya({ metin, className }: { metin: string; className?: string }) {
  return (
    <p role="note" className={cn("max-w-sm text-sm text-ink-mute", className)}>
      {metin}
    </p>
  );
}
