import type { BolumAdedi } from "@/lib/perakende/bolum-sayimi";
import { bolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/**
 * Bir sayımda bölüm bölüm sayılan adet ve toplamı: "1. bölüm: 5 adet · 2. bölüm: 4 adet · Toplam: 9 adet" (docs/MAGAZA-STOK.md ›
 * Bölüm sayımı). Yalnız yetkilinin ekranında: sunucu adedi sayana göndermez (kör sayım). Tek bölümde toplam yinelenmez
 */
export function BolumAdetleri({ dil, bolumler, className }: { dil: SubeDili; bolumler: readonly BolumAdedi[]; className?: string }) {
  const m = bolumSayimiMetinleri(dil);
  const sayilan = bolumler.flatMap((b) => (b.adet === null ? [] : [b.adet]));
  return (
    <p className={cn("text-sm text-ink tabular-nums [overflow-wrap:anywhere]", className)} data-bolum-adetleri="">
      {bolumler.map((b) => m.bolumAdedi(b.ad, b.adet)).join(" · ")}
      {sayilan.length > 1 ? (
        <>
          {" · "}
          <span className="font-semibold">{m.adetToplami(sayilan.reduce((t, n) => t + n, 0))}</span>
        </>
      ) : null}
    </p>
  );
}
