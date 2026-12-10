"use client";
// Hazır ekranın istemci bileşeni örneği (tests/para-bicimi.test.ts): kancadan
import { useParaBicimi } from "@/components/panel/para-kapsami";

export function HazirDogruBilesen({ tutar }: { tutar: number }) {
  const { tl, tlUnit } = useParaBicimi();
  return (
    <span>
      {tl(tutar)} · {tlUnit(tutar / 1000)}
    </span>
  );
}
