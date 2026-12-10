"use client";
// Hazır ekran kuralını çiğneyen bileşen örneği (tests/para-bicimi.test.ts)
import { tl } from "@/lib/format";

export function HazirYanlisBilesen({ tutar }: { tutar: number }) {
  return (
    <span>
      {tl(tutar)} · Tutar (₺)
    </span>
  );
}
