import { LockKeyhole } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { businessDate } from "@/lib/cash-report";
import { checkDrift, closableMonths, closedMonths, heldSummary, monthTitle, sealRounding } from "@/lib/closed-period";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { paraBicimi } from "@/lib/format";
import { kayitliAciklama, kayitliKategori } from "@/lib/harcama-kayit-metin";
import { type HeldRecord, loadClosedPeriods, loadHeldBox, periodCheckOf } from "@/server/closed-period";
import { getDb } from "@/server/db";

import { donemMetin } from "./donem-metin";
import { ClosedPeriodPanel } from "./period-client";
import { SectionCard } from "./section-card";

/** Kapalı ayların ekranda sağlaması: son 12 kapanış (eskileri listede, sağlaması okunmaz) */
const CHECKED_MONTHS = 12;

/** Harcamanın satırında panelin kendi sözü (kategori adı, tahminin açıklaması; kategori yoksa sunucunun "Harcama" sözü) okuyanın dilinde */
const harcamaSozu = (h: HeldRecord, dil: Dil) =>
  h.kind === "expense" ? { title: h.title === donemMetin.tr.harcama ? donemMetin(dil).harcama : kayitliKategori(h.title, dil), detail: h.detail && kayitliAciklama(h.detail, dil) } : {};

/** Yabancı para birimli şubenin harcaması: şubenin adı ve tutarı kendi parasıyla (öbür satırlar Türk lirası, panel yazar) */
const yabanciSozu = (h: HeldRecord, dil: Dil) => (h.yabanci ? { sube: h.yabanci.sube, tutar: paraDilde(paraBicimi(h.yabanci.birim), dil).money(h.amount) } : {});

/**
 * Ayarlar › Dönem kapanışı (docs/DONEM-KAPANISI.md): beyan edilmiş ayı kapatma, kapalı aylar (kim, ne zaman, kapanıştaki
 * sağlama ve bugün değiştiyse uyarı, yeniden aç) ve kapalı döneme düşen kayıtların kutusu (bu aya al / kapalı aya işle).
 */
export async function ClosedPeriodCard({ dil = "tr" }: { dil?: Dil }) {
  const soz = donemMetin(dil);
  const { tarihSaat, tl } = bicim(dil);
  const db = getDb();
  const p = await loadClosedPeriods(db);
  const months = closedMonths(p);
  const [held, checks] = await Promise.all([
    loadHeldBox(db, p),
    Promise.all(months.slice(0, CHECKED_MONTHS).map(async (m) => [m, await periodCheckOf(db, m, p, sealRounding(p.months[m]?.check))] as const)),
  ]);
  const now = new Map(checks);
  const heldText = heldSummary({ invoices: held.filter((h) => h.kind === "invoice").length, expenses: held.filter((h) => h.kind === "expense").length }, dil);
  const closed = months.map((m) => {
    const c = p.months[m];
    const today = now.get(m);
    return {
      month: m,
      title: monthTitle(m, dil),
      at: tarihSaat(c.at),
      by: c.by,
      check: today ? soz.saglama(today.invoices, tl(today.invoiceTotal), today.expenses, tl(today.expenseTotal)) : null,
      drift: today ? checkDrift(c.check, today, dil) : null,
    };
  });
  const son = months.length ? monthTitle(months[0], dil) : null;
  const summary = heldText ? soz.ozet.bekliyor(held.length) : son === null ? soz.ozet.yok : months.length > 1 ? soz.ozet.kapaliVeOncesi(son, months.length) : soz.ozet.kapali(son);
  return (
    <SectionCard
      id="donem"
      icon={<LockKeyhole />}
      title={soz.baslik}
      summary={summary}
      summaryTone={heldText || closed.some((c) => c.drift) ? "warn" : undefined}
      description={soz.aciklama}
    >
      <CardContent>
        <ClosedPeriodPanel
          closed={closed}
          closable={closableMonths(businessDate(), p).map((m) => ({ month: m, title: monthTitle(m, dil) }))}
          heldText={heldText}
          held={held.map(({ yabanci, ...h }) => ({ ...h, ...harcamaSozu(h, dil), ...yabanciSozu({ ...h, yabanci }, dil), monthTitle: monthTitle(h.month, dil), createdAt: tarihSaat(h.createdAt) }))}
        />
      </CardContent>
    </SectionCard>
  );
}
