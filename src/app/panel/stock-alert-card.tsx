import { PackageMinus } from "lucide-react";

import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TONE_TILE } from "@/components/ui/notice";
import { num } from "@/lib/format";
import { STOCK_ESTIMATE_PATH } from "@/lib/stock-estimate";
import { STOCK_LEDGER_PATH } from "@/lib/stok-defteri";
import type { StockAlertData } from "@/server/data/stock-estimate";

/**
 * Genel bakış (yönetici) ve Bugün'ün (iki rol) küçük kartı: tahmini stoğu kritik eşiğe inen malzemeler, en çok dördü
 * (docs/STOK-TAHMINI.md § 4). Seçili şubenin; "Tümü"de tahmini olan bütün şubelerin (satırda şube adıyla). Kritik kalem
 * varken çizilir (loadStockAlert); online kanal seçiliyken hiç yüklenmez. Rakamlar tahminidir; tutar yok.
 */
export function StockAlertCard({ data, className }: { data: StockAlertData; className?: string }) {
  // Sürekli stoğu açık şubede uyarı defterden (ST1-5b): Eldeki stok'a gider, "tahmini" demez
  const href = data.ledger ? STOCK_LEDGER_PATH : STOCK_ESTIMATE_PATH;
  return (
    <Card className={className}>
      <CardHeader
        icon={<PackageMinus />}
        title="Kritik stok"
        description={data.ledger ? `${data.label} · sürekli stoktan; asgari seviyeye inen ve biten.` : `${data.label} · tahmini; gerçek stok ay sonu sayımıdır.`}
        actions={
          <ButtonLink href={href} variant="secondary" size="sm">
            {data.ledger ? "Eldeki stok" : "Tahmini stok"}
          </ButtonLink>
        }
      />
      <CardContent className="px-3 sm:px-5">
        <ActivityList>
          {data.items.map((i) => (
            <ActivityItem key={`${i.branch ?? ""}:${i.ingredientId}`} icon={<PackageMinus />} well={TONE_TILE.warn} title={i.branch ? `${i.branch} · ${i.name}` : i.name} description={i.text} href={href} />
          ))}
        </ActivityList>
        {data.more ? <p className="px-1 pt-2 text-[13px] text-ink-mute">ve {num(data.more)} malzeme daha</p> : null}
      </CardContent>
    </Card>
  );
}
