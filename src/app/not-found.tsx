import { LafMark } from "@/components/brand";

import { Bulunamadi } from "./bulunamadi";

/** Bulunamayan adres: panel kullanıcısı da (eski bağlantı) QR'dan gelen misafir de (yanlış adres) yolunu bulsun.
 * Sayfa önceden çizilidir ve hesabı sormaz: mağazaya bağlı hesapta panelin işareti, herkeste kafeninki, `<html data-marka>`
 * ile seçilir (src/lib/marka-cerez.ts). Gizli duran işaretin görseli indirilmez */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-6 py-12 text-center">
      <LafMark tone="green" className="h-14 w-auto in-data-[marka=asil]:hidden" />
      <span aria-hidden="true" className="hidden size-14 rounded-[12px] bg-[url(/icons/icon-192.png)] bg-cover in-data-[marka=asil]:block" />
      <p className="mt-2 font-mono text-[13px] font-medium text-ink-mute">404</p>
      <Bulunamadi />
    </main>
  );
}
