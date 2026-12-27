import { ScanText } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { formatBytes } from "@/lib/documents";
import { modelName } from "@/lib/photo-read/models";
import { KEEP_DAYS } from "@/lib/photo-rules";
import { lineUsageText } from "@/lib/invoice-line-ai";
import { aiConfigured, aiUsageSummary, invoiceLineAiStatus, loadAiSettings } from "@/server/ai/claude";
import { photoStorage, photoStorageStats } from "@/server/storage/photos";

import { fotoKartMetin } from "./foto-metin";
import { InsightSummaryToggle, InvoiceLineAiToggle, PhotoReadingForm } from "./photo-settings";
import { SectionCard } from "./section-card";
import { photoReadingSummary, usdText } from "./summaries";

/** Hobby Blob deposu 1 GB; bundan sonra uyarılır */
const STORAGE_WARN_BYTES = 800 * 1024 * 1024;

/** Deponun boyutu okuyanın ondalık işaretiyle: "1,5 MB", İngilizcede "1.5 MB" */
const boyut = (bayt: number, dil: Dil) => (dil === "en" ? formatBytes(bayt).replace(",", ".") : formatBytes(bayt));

/**
 * Ayarlar › Fotoğraftan okuma: Z raporu, POS fişi ve kasadan çıkan fişler Claude ile okunur (docs/FOTOGRAF.md); aynı
 * anahtar ve sınır faturadan okumayı da (fiyat onayı, ürün bağlama; docs/FATURA-OKUMA.md) açar ve kapatır. Aç / kapat,
 * günde en çok okuma, bu ayın ve bugünün okumaları, fotoğraf deposu. Anahtar yoksa (yerel, önizleme) okuma kapalıdır;
 * fotoğraf yine eklenir.
 */
export async function PhotoReadingCard({ dil = "tr" }: { dil?: Dil }) {
  const m = fotoKartMetin(dil);
  const { num } = ortakBicim(dil);
  // Türkçede adet bugüne kadarki gibi ayraçsız
  const adet = (n: number) => (dil === "en" ? num(n) : String(n));
  const storage = photoStorage();
  const [settings, usage, lineUsage, stats] = await Promise.all([
    loadAiSettings(),
    aiUsageSummary(),
    invoiceLineAiStatus(),
    photoStorageStats().catch((e) => {
      console.error("Fotoğraf deposu sayılamadı", e);
      return null;
    }),
  ]);
  const configured = aiConfigured();
  const where = storage.driver === "blob" ? m.yer.blob : storage.driver === "fs" ? m.yer.klasor : null;
  const months = (d: number) => Math.round(d / 30);
  const storageLine =
    stats && where
      ? m.depo({ adet: adet(stats.count), boyut: boyut(stats.bytes, dil), kasaAy: months(KEEP_DAYS["kasa-z"]), fisAy: months(KEEP_DAYS.fis), yer: where })
      : !where
        ? m.depoYok
        : null;
  return (
    <SectionCard
      id="foto"
      icon={<ScanText />}
      title={m.baslik}
      summary={photoReadingSummary({ configured, enabled: settings.enabled, ...usage }, dil)}
      description={m.aciklama}
    >
      <CardContent className="space-y-3">
        {configured ? (
          <>
            <PhotoReadingForm enabled={settings.enabled} dailyCap={settings.dailyCap} />
            <div className="space-y-1 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
              <p className="text-ink">
                <span className="text-ink-mute">{m.buAy}</span> {m.okuma(adet(usage.monthCalls), usdText(usage.monthUsd, dil))}
              </p>
              <p className="text-ink">
                <span className="text-ink-mute">{m.bugun}</span> {usage.today} / {settings.dailyCap}
              </p>
              <p className="text-ink">
                <span className="text-ink-mute">{m.kalemEtiketi}</span> {lineUsageText(lineUsage, dil)} · {usdText(lineUsage.monthUsd, dil)}
              </p>
            </div>
            <InvoiceLineAiToggle enabled={settings.invoiceLineAi} disabled={!settings.enabled} />
            <InsightSummaryToggle enabled={settings.insightSummary} disabled={!settings.enabled} />
          </>
        ) : (
          <Notice
            tone="neutral"
            size="sm"
            title={m.kapali}
            tech={m.kapaliTeknik}
          />
        )}
        <p className="text-[13px] leading-5 text-pretty text-ink-mute">{m.modeller(modelName(settings.photoModels.cheap), modelName(settings.photoModels.strong))}</p>
        {storageLine ? <p className="text-[13px] leading-5 text-pretty text-ink-mute">{storageLine}</p> : null}
        {stats && stats.bytes >= STORAGE_WARN_BYTES ? <Notice tone="warn" size="sm" risk="veri" title={m.depoDoluyor} /> : null}
        {configured ? (
          <p className="text-[13px] leading-5 text-pretty text-ink-mute">{m.gizlilik}</p>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
