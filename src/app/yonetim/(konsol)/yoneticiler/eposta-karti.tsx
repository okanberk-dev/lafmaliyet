import { Mail } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EPOSTA_ACMA_ADIMLARI, EPOSTA_KAPALIYKEN, epostaDurumu } from "@/lib/eposta-durumu";

/**
 * Yönetim konsolu › Yöneticiler › E-posta gönderimi (metin src/lib/eposta-durumu.ts; adımlar docs/DEPLOY.md › E-posta
 * gönderimini açmak). Yalnız var / yok: anahtarın ve gönderenin değeri hiçbir yere yazılmaz. Kapalıyken nelerin
 * çalışmadığı ve açma adımları; açıkken adımlar katlanır (anahtarı yenilemek için yine okunabilir). Genel durum'un
 * "E-posta gönderimi kapalı" maddesi buraya (#eposta) gelir.
 */
export function EpostaKarti({ anahtar, gonderen }: { anahtar: boolean; gonderen: boolean }) {
  const d = epostaDurumu({ anahtar, gonderen });
  const adimlar = (
    <ol className="space-y-2 text-sm leading-6 text-ink-soft">
      {EPOSTA_ACMA_ADIMLARI.map((a, i) => (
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
        title="E-posta gönderimi"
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
            {EPOSTA_KAPALIYKEN.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        <p className="text-[13px] leading-5 text-ink-mute">{d.gonderen}</p>
        {d.acik ? (
          <details className="rounded-card bg-sunken px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">Anahtarı yenilemek ya da yeniden kurmak için adımlar</summary>
            <div className="mt-3">{adimlar}</div>
          </details>
        ) : (
          <div className="rounded-card bg-sunken px-4 py-3">
            <p className="mb-2 text-sm font-semibold text-ink">Nasıl açılır</p>
            {adimlar}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
