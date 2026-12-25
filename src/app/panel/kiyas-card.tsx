import { ArrowLeftRight } from "lucide-react";
import type { ReactNode } from "react";

import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader, Well } from "@/components/ui/card";
import { GrowthPill, InfoTip } from "@/components/ui/misc";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { changeSpeech, changeText, daysInMonth, diffText, kiyasAyAdi, kiyasEtiketi, kiyasEtiketiCumlede, type KiyasRow, type KiyasSummary } from "@/lib/kiyas";
import { kiyasMetin } from "@/lib/kiyas-metin";
import { dayLocativeTR, dayMonthTR, longDateTR, monthLocativeTR, shiftMonth } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { ANA_PARA_BICIMI } from "@/lib/para";

/** Değişim hapı: ok, işaret ve yüzde (renk tek başına anlam taşımaz); ekran okuyucuya ne ile kıyaslandığı, aynı eşikle */
function Pill({ g, against, dil }: { g: number; against: string; dil: Dil }) {
  return (
    <GrowthPill value={g} marker={false}>
      <span aria-hidden>{changeText(g, dil)}</span>
      <span className="sr-only">
        {kiyasMetin(dil).ileKiyasla(dil === "tr" ? against : kiyasEtiketiCumlede(against, dil), changeSpeech(g, dil))}
      </span>
    </GrowthPill>
  );
}

/** Dönemin tarafı cümle içinde: "bu hafta", "Kasım'da", "son 7 günde" / "geçen hafta", "Ekim'de", "önceki 7 günde" */
function sidePhrase(row: KiyasRow, side: "cur" | "prev", dil: Dil): string {
  const m = kiyasMetin(dil);
  if (row.key === "son-7") return side === "cur" ? m.son7Gunde : m.onceki7Gunde;
  const label = side === "cur" ? row.label : row.prevLabel;
  if (row.key === "bu-ay" && kiyasAyAdi(label)) {
    return m.ayda(monthLocativeTR(side === "cur" ? row.curFrom : (row.prevFrom ?? shiftMonth(row.curFrom.slice(0, 7), -1)), dil));
  }
  return kiyasEtiketiCumlede(label, dil);
}

/**
 * Kıyas dışı kalanların notları. Verisi olmayan şube "veri yok" (gün satırında hangi gün, dönemde kaç gün ve hangi
 * tarafta); kıyaslanan tarafta henüz açılmamış şube "henüz açılmamıştı" (veri yok sayılmaz). Tek şubede kıyas hiç
 * yapılamadıysa sağdaki durum yeter
 */
function exclusionNotes(row: KiyasRow, branches: number, period: boolean, dil: Dil): string[] {
  const m = kiyasMetin(dil);
  const multi = branches > 1;
  const out: string[] = [];
  if (!(row.state === "veri-yok" && !multi)) {
    for (const e of row.excluded) {
      const where = period
        ? [e.curDays ? m.donemGun(sidePhrase(row, "cur", dil), e.curDays) : null, e.prevDays ? m.donemGun(sidePhrase(row, "prev", dil), e.prevDays) : null].filter(Boolean).join(", ")
        : [e.curDays ? dayMonthTR(row.curFrom, dil) : null, e.prevDays && row.prevFrom ? dayMonthTR(row.prevFrom, dil) : null].filter(Boolean).join(m.ve);
      const text = period ? m.donemVeriYok(where) : m.gunVeriYok(where);
      out.push(multi ? `${e.name}: ${text}` : text.charAt(0).toLocaleUpperCase(dil === "tr" ? "tr-TR" : "en") + text.slice(1));
    }
  }
  if (!(row.state === "acilmamis" && !multi)) {
    for (const n of row.notOpen) {
      const when = period ? m.donemGun(sidePhrase(row, "prev", dil), n.days) : row.prevFrom ? dayLocativeTR(row.prevFrom, dil) : m.oGun;
      out.push(m.acilmamisti(n.name, when));
    }
  }
  return out;
}

/** Kıyaslananlar satırın tutarlarından ayrıldıysa (bir şube ya da gün kıyas dışı) yüzdenin dayandığı tutarlar */
function comparedLine(row: KiyasRow, dil: Dil): string | null {
  if (row.state !== "ok" || !row.cur || !row.prev || row.diff === null) return null;
  const same = row.cur.revenue === row.curAll?.revenue && row.prev.revenue === row.prevAll?.revenue;
  const { tl } = bicim(dil);
  return same ? null : kiyasMetin(dil).kiyaslanan(tl(row.cur.revenue), tl(row.prev.revenue), diffText(row.diff, ANA_PARA_BICIMI, dil));
}

function receiptLine(row: KiyasRow, dil: Dil): string | null {
  if (row.state !== "ok") return null;
  const m = kiyasMetin(dil);
  const { num, tl } = bicim(dil);
  const parts = [
    row.receiptsChange !== null && row.cur?.receipts != null && row.prev?.receipts != null
      ? m.fis(num(row.prev.receipts), num(row.cur.receipts), changeText(row.receiptsChange, dil))
      : null,
    row.avgReceiptChange !== null ? m.ortFis(tl(row.prev?.avgReceipt), tl(row.cur?.avgReceipt)) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const Muted = ({ children }: { children: ReactNode }) => <span className="text-sm text-ink-mute">{children}</span>;
const Amount = ({ v, dil }: { v: number; dil: Dil }) => <span className="text-sm font-semibold tabular text-ink">{bicim(dil).tl(v)}</span>;

function Line({ label, sub, right, notes }: { label: string; sub: string | null; right: ReactNode; notes: (string | null)[] }) {
  const shown = notes.filter((n): n is string => Boolean(n));
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">{label}</p>
          {sub ? <p className="text-xs text-ink-mute">{sub}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">{right}</div>
      </div>
      {shown.length ? (
        <div className="mt-1 space-y-0.5 text-xs text-ink-mute tabular">
          {shown.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Tek günlük kıyas satırı: satır kıyaslanan günündür (alt yazıda tarihi). Sağda o günün cirosu ve hap; o gün satış yoksa
 * "o gün satış yok" (0 ₺ yazılmaz). Gösterilen günde satış yoksa sağda kıyaslanan günün cirosu, notta gösterilen günün
 * satışsız olduğu
 */
function DayLine({ row, branches, dil }: { row: KiyasRow; branches: number; dil: Dil }) {
  const m = kiyasMetin(dil);
  const prevMonth = shiftMonth(row.curFrom.slice(0, 7), -1);
  const sub = row.prevFrom ? longDateTR(row.prevFrom, dil) : m.aydaGunVar(monthLocativeTR(prevMonth, dil), daysInMonth(prevMonth));
  const prevSold = row.sides?.prev === "satis" && row.prevAll ? row.prevAll.revenue : null;
  let right: ReactNode;
  if (row.state === "ok" && prevSold !== null && row.change !== null) {
    right = (
      <>
        <Amount v={prevSold} dil={dil} />
        <Pill g={row.change} against={row.label} dil={dil} />
      </>
    );
  } else if (row.state === "satis-yok") {
    right = prevSold !== null ? <Amount v={prevSold} dil={dil} /> : <Muted>{row.sides?.prev === "satis-yok" ? m.oGunDeSatisYok : m.veriYok}</Muted>;
  } else {
    right = (
      <Muted>
        {row.state === "onceki-satis-yok" ? m.oGunSatisYok : row.state === "acilmamis" ? m.oGunAcilmamisti : row.state === "tarih-yok" ? m.tarihYok : m.veriYok}
      </Muted>
    );
  }
  const compared = comparedLine(row, dil);
  return (
    <Line
      label={kiyasEtiketi(row.label, dil)}
      sub={sub}
      right={right}
      notes={[
        row.state === "ok" && row.diff !== null && !compared ? m.fark(diffText(row.diff, ANA_PARA_BICIMI, dil)) : null,
        compared,
        row.state === "satis-yok" ? m.gundeSatisYok(dayLocativeTR(row.curFrom, dil)) : null,
        ...exclusionNotes(row, branches, false, dil),
        receiptLine(row, dil),
      ]}
    />
  );
}

/**
 * Dönem satırı: sağda dönemin ciro toplamı (bilinen bütün günler) ve hap; altında kıyaslanan dönemin toplamı, yüzde bir
 * gün ya da şube kıyas dışı kaldığı için başka tutarlara dayanıyorsa onlar, son 7 günde açık gün başına ortalama
 */
function PeriodLine({ row, branches, dil }: { row: KiyasRow; branches: number; dil: Dil }) {
  const m = kiyasMetin(dil);
  const { tl } = bicim(dil);
  const ok = row.state === "ok" && row.change !== null && row.diff !== null;
  const sub = row.curFrom === row.curTo ? dayMonthTR(row.curFrom, dil) : `${dayMonthTR(row.curFrom, dil)} – ${dayMonthTR(row.curTo, dil)}`;
  const curSold = row.sides?.cur === "satis" && row.curAll ? row.curAll.revenue : null;
  const stateText =
    row.state === "satis-yok"
      ? m.satisYok
      : row.state === "onceki-satis-yok"
        ? m.donemSatisYok(sidePhrase(row, "prev", dil))
        : row.state === "acilmamis"
          ? m.donemAcilmamisti(sidePhrase(row, "prev", dil))
          : curSold !== null
            ? m.kiyasVeriYok
            : m.veriYok;
  const right =
    curSold !== null ? (
      <>
        <Amount v={curSold} dil={dil} />
        {ok ? <Pill g={row.change!} against={row.prevLabel} dil={dil} /> : <Muted>{stateText}</Muted>}
      </>
    ) : (
      <Muted>{stateText}</Muted>
    );
  const compared = comparedLine(row, dil);
  const prevSide = row.sides?.prev;
  const prevAmount = prevSide === "satis" && row.prevAll ? tl(row.prevAll.revenue) : prevSide === "satis-yok" ? m.satisYok : m.veriYok;
  const prevRange = row.prevFrom && row.prevTo ? ` (${row.prevFrom === row.prevTo ? dayMonthTR(row.prevFrom, dil) : `${dayMonthTR(row.prevFrom, dil)} – ${dayMonthTR(row.prevTo, dil)}`})` : "";
  // Açılmamış dönemin tutarı yazılmaz (veri yok değil; notta); kıyaslanan dönemde satış yoksa sağda yazar
  const prevText = row.state === "acilmamis" || row.state === "onceki-satis-yok" ? null : `${kiyasEtiketi(row.prevLabel, dil)}: ${prevAmount}${prevRange}${ok && !compared ? ` · ${diffText(row.diff!, ANA_PARA_BICIMI, dil)}` : ""}`;
  const unpaired = row.unpairedDays ? m.eslesmeyenGun(monthLocativeTR(shiftMonth(row.curFrom.slice(0, 7), -1), dil), row.unpairedDays) : null;
  const perDay =
    row.key === "son-7" && row.curAll?.dailyAvg != null
      ? `${m.acikGunBasina(tl(row.curAll.dailyAvg), row.curAll.openDays)}${row.prevAll?.dailyAvg != null ? m.acikGunBasinaOnce(tl(row.prevAll.dailyAvg), row.prevAll.openDays) : ""}`
      : null;
  return (
    <Line
      label={kiyasEtiketi(row.label, dil)}
      sub={sub}
      right={right}
      notes={[prevText, compared, unpaired, ...exclusionNotes(row, branches, true, dil), perDay, receiptLine(row, dil)]}
    />
  );
}

/**
 * "Kıyas" kartı (Genel bakış'ın üstünde, Bugün'de yöneticinin sağ sütununda; docs/KIYAS.md). Son kapanmış iş gününün
 * cirosu, önceki gün / geçen hafta / geçen ay ile kıyası ve dönem kıyasları. `narrow`: dar sütunda (Bugün) tek sütun.
 * `dil` okuyan kişinin (docs/DIL.md): satırların Türkçe adı `kiyasEtiketi` ile yazılır, rakamlar aynıdır.
 */
export function KiyasCard({ data, branchNames, narrow = false, dil }: { data: KiyasSummary; branchNames: string[]; narrow?: boolean; dil: Dil }) {
  const m = kiyasMetin(dil);
  const { num, tl } = bicim(dil);
  const { day } = data;
  const scope = branchNames.length === 1 ? branchNames[0] : m.subeSayisi(branchNames.length);
  const names = (xs: { name: string }[]) => xs.map((x) => x.name).join(", ");
  return (
    <Card>
      <CardHeader
        icon={<ArrowLeftRight />}
        title={m.baslik}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            {scope} · {m.kapsamNotu}
            <InfoTip text={m.bilgi} />
          </span>
        }
        actions={
          <ButtonLink href={`/panel/kasa?gun=${day.date}`} variant="secondary" size="sm" className="pointer-coarse:h-11">
            {m.kasa}
          </ButtonLink>
        }
      />
      <CardContent className={cn("grid gap-4", !narrow && "lg:grid-cols-2 lg:gap-6")}>
        <div className="min-w-0 space-y-4">
          <Well className="p-4">
            <p className="text-[13px] text-ink-mute">
              {day.isToday ? m.bugun : m.dun} · {longDateTR(day.date, dil)}
            </p>
            {day.state === "satis" ? (
              <>
                <p className="mt-0.5 text-3xl font-semibold tracking-tight tabular text-ink dark:font-normal">{tl(day.revenue)}</p>
                <p className="mt-1 text-xs text-ink-mute tabular">
                  {day.receipts ? m.fisOzeti(num(day.receipts), tl(day.avgReceipt)) : m.fisYok}
                </p>
              </>
            ) : (
              <p className="mt-1 text-xl font-semibold text-ink-mute">{day.state === "satis-yok" ? m.satisYokBaslik : m.veriYokBaslik}</p>
            )}
            {day.state === "satis" && day.missing.length ? (
              <p className="mt-1 text-xs text-warn-ink">{m.gunSonuYokToplam(names(day.missing))}</p>
            ) : null}
            {day.state === "veri-yok" && day.missing.length && day.noSale.length ? (
              <p className="mt-1 text-xs text-ink-mute">{m.gunSonuYokSatisYok(names(day.missing), names(day.noSale))}</p>
            ) : null}
          </Well>
          <ul className="divide-y divide-line" aria-label={m.gunlukKiyas}>
            {data.days.map((r) => (
              <DayLine key={r.key} row={r} branches={branchNames.length} dil={dil} />
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold text-ink">{m.donem}</h3>
          <ul className="divide-y divide-line" aria-label={m.donemKiyasi}>
            {data.periods.map((r) => (
              <PeriodLine key={r.key} row={r} branches={branchNames.length} dil={dil} />
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
