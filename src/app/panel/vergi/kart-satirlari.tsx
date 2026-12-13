import { tl } from "@/lib/format";
import type { KartSatiri } from "@/lib/vergi/kartlar";

/**
 * Vergi kartının satırları: etiket terim (dt), tutar tanım (dd); satırın notu ikinci tanımdır (dd, alt satırda). Her satır
 * dl'nin doğrudan çocuğu olan tek div: içinde yalnız dt ve dd (HTML içerik modeli; ekran okuyucu etiketi tutarıyla birlikte
 * okur). tests/vergi-sade.test.ts yapıyı sabitler
 */
export function KartSatirlari({ satirlar }: { satirlar: readonly KartSatiri[] }) {
  return (
    <dl className="divide-y divide-line">
      {satirlar.map((s) => (
        <div key={s.etiket} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-2 text-sm">
          <dt className="text-ink-mute">{s.etiket}</dt>
          <dd className="text-right text-ink tabular">{s.tutar === null ? "–" : tl(s.tutar)}</dd>
          {s.not ? <dd className="col-span-2 mt-0.5 text-xs leading-5 text-ink-mute">{s.not}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
