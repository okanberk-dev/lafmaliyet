import { LafMark } from "@/components/brand";

import { Bulunamadi } from "./bulunamadi";

/** Bulunamayan adres: panel kullanıcısı da (eski bağlantı) QR'dan gelen misafir de (yanlış adres) yolunu bulsun */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-6 py-12 text-center">
      <LafMark tone="green" className="h-14 w-auto" />
      <p className="mt-2 font-mono text-[13px] font-medium text-ink-mute">404</p>
      <Bulunamadi />
    </main>
  );
}
