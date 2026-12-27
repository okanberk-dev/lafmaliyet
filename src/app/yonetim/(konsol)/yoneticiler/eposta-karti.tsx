import { Mail } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { Dil } from "@/lib/dil";
import { epostaAcmaAdimlari, epostaDurumu } from "@/lib/eposta-durumu";
import { epostaDurumuMetin } from "@/lib/konsol-hesap-metin";

import { yoneticilerMetin } from "./yoneticiler-metin";

/**
 * Yönetim konsolu › Yöneticiler › E-posta gönderimi (metin src/lib/konsol-hesap-metin.ts; Türkçe adımlar docs/DEPLOY.md › E-posta
 * gönderimini açmak). Yalnız var / yok: anahtarın ve gönderenin değeri hiçbir yere yazılmaz. Kapalıyken nelerin
 * çalışmadığı ve açma adımları; açıkken adımlar katlanır (anahtarı yenilemek için yine okunabilir). Genel durum'un
 * "E-posta gönderimi kapalı" maddesi buraya (#eposta) gelir. Sunucuda çizilir: dili sayfa verir.
 */
export function EpostaKarti({ anahtar, gonderen, dil }: { anahtar: boolean; gonderen: boolean; dil: Dil }) {
  const m = yoneticilerMetin(dil).eposta;
  const d = epostaDurumu({ anahtar, gonderen }, dil);
  const adimlar = (
    <ol className="space-y-2 text-sm leading-6 text-ink-soft">
      {epostaAcmaAdimlari(dil).map((a, i) => (
        <li key={a} className="flex gap-2">
          <span className="tabular font-semibold text-ink">{i + 1}.</span>
          <span>{a}</span>
        </li>
      ))}
    </ol>
  );
  return (
    <Card id="eposta" className="scroll-mt-24">
      <CardHeader
        icon={<Mail />}
        title={m.baslik}
        description={d.ozet}
        meta={
          <Badge dot tone={d.acik ? "green" : "amber"}>
            {d.etiket}
          </Badge>
        }
      />
      <CardContent className="space-y-4">
        {d.acik ? null : (
          <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-ink-soft">
            {epostaDurumuMetin(dil).kapaliyken.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        <p className="text-[13px] leading-5 text-ink-mute">{d.gonderen}</p>
        {d.acik ? (
          <details className="rounded-card bg-sunken px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">{m.yenileme}</summary>
            <div className="mt-3">{adimlar}</div>
          </details>
        ) : (
          <div className="rounded-card bg-sunken px-4 py-3">
            <p className="mb-2 text-sm font-semibold text-ink">{m.nasil}</p>
            {adimlar}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
