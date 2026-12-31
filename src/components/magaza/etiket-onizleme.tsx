import { etiketKagidi, etiketYerlesimi, mm, type Etiket, type EtiketBoyu } from "@/lib/perakende/etiket";
import { yaziEni } from "@/lib/perakende/etiket-yazi";

/*
 * Etiketin görünüşü: PDF'in kullandığı yerleşimden (src/lib/perakende/etiket.ts etiketYerlesimi) ekrana çizilir, kâğıt gibi
 * her temada beyaz. Yazının genişliği PDF'in yazı tipininki (yaziEni): ekranda yazı tipi başka olsa da satır taşmaz
 */
export function EtiketOnizleme({ etiket, boy, ad }: { etiket: Etiket; boy: EtiketBoyu; ad: string }) {
  const k = etiketKagidi(boy);
  const [en, yukseklik] = [mm(k.en), mm(k.boy)];
  return (
    <figure className="flex min-w-0 flex-col gap-1.5" data-etiket-onizleme={boy}>
      <figcaption className="text-xs text-ink-mute">{ad}</figcaption>
      <svg viewBox={`0 0 ${en} ${yukseklik}`} className="h-auto max-h-56 w-full rounded-md bg-white ring-1 ring-line" style={{ maxWidth: `${Math.min(18, k.en * 0.32)}rem` }} role="img" aria-label={[etiket.ad, etiket.nitelik, etiket.fiyat].filter(Boolean).join(" · ")}>
        {etiketYerlesimi(etiket, boy, yaziEni).map((c, i) =>
          c.tur === "yazi" ? (
            <text
              key={i}
              x={c.x}
              y={c.y}
              fontSize={c.boy}
              fontWeight={c.kalin ? 700 : 400}
              textLength={yaziEni(c.metin, c.kalin, c.boy)}
              lengthAdjust="spacingAndGlyphs"
              className={c.ters ? "fill-white" : "fill-black"}
            >
              {c.metin}
            </text>
          ) : (
            <rect key={i} x={c.x} y={c.y} width={c.en} height={c.boy} className="fill-black" />
          ),
        )}
      </svg>
    </figure>
  );
}
