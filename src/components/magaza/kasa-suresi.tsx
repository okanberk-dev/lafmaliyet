import { kasaBeklemesi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";

/**
 * Kasaya giden ya da kasanın hesapladığı belgenin durum kartında: ne kadar süreceği, iki dakikayı geçtiyse kasanın belgeyi
 * henüz almadığı, yarım saati geçtiyse kasanın kapalı ya da
 * çevrimdışı olabileceği. Kasa neden beklediğini bildirdiyse ya da belgeyi tanımıyorsa kart onu yazar, bu not çizilmez
 */
export function KasaSuresi({ an, dil, simdi }: { an: string | null | undefined; dil: SubeDili; simdi?: number }) {
  const b = kasaBeklemesi(an, simdi);
  if (!b) return null;
  const m = onayMetinleri(dil).kasaSuresi;
  return (
    <p className="text-sm text-ink-mute" data-kasa-suresi={b}>
      {b === "olagan" ? m.olagan : m.uzadi}
      {b === "gecikti" ? (
        <>
          <br />
          <span className="text-ink">{m.gecikti}</span>
        </>
      ) : null}
    </p>
  );
}
