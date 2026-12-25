import { ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AsilDots } from "@/components/brand";
import { CalendarDotsIcon, ScalesIcon, TargetIcon, TrendDownIcon, TrendUpIcon, WalletIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, Well } from "@/components/ui/card";
import { ACCENT_CARD, InfoTip, KeyValue, Progress, progressTone, Signed } from "@/components/ui/misc";
import { Notice, NoticeGroup, NoticeLink, type NoticeItem, type NoticeProps } from "@/components/ui/notice";
import { StatBreakdown } from "@/components/ui/stat-breakdown";
import { aySonuKartMetin } from "@/lib/ay-sonu-kart-metin";
import type { AySonu } from "@/lib/calc/ay-sonu";
import {
  approx,
  AY_SONU_ANCHOR,
  aySonuBlocks,
  aySonuBreakdown,
  aySonuDayList,
  aySonuEstimates,
  aySonuHeader,
  aySonuNotes,
  pnlHref,
  roundTl,
  signedTl,
  type AySonuBlock,
  type AySonuNotice,
  type AySonuRow,
} from "@/lib/calc/ay-sonu-text";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { openableHref } from "@/lib/roles";
import { cn } from "@/lib/utils";

import { AySonuDetay } from "./ay-sonu-detay";

/**
 * Ay sonu tahmini kartı (docs/planlar/ay-sonu-tahmini.md §12, kullanıcı belgesi docs/AY-SONU-TAHMINI.md): süren ayın
 * "Bugüne kadar", "Böyle giderse ay sonu" ve "Zarar etmemek için" blokları, uyarıları, tahmin edilen kalemler ve gün gün
 * tahmin. Sunucu bileşeni: hiçbir rakamı yeniden hesaplamaz, `aySonuOf`'un sonucunu ay-sonu-text'in metinleriyle çizer.
 * İstemciye yalnız ekranda yazan metin gider (bilgi ipuçları, dökümün satırları).
 *
 * `role`: uyarıların ve satırların bağlantıları rolün açabildiği ekranlara süzülür (açamadığı ekrana
 * bağlantı görmez; src/lib/roles.ts › openableHref). `place`: Gelir-gider'de "Gelir-gider'de aç" bağlantısı yok (zaten
 * oradayız). Çapa `#ay-sonu-tahmini` (zil ve haftalık özet buraya bağlanır). `actions`: başlığın sağındaki düğme;
 * sayfa yalnız yöneticiye "Hedef kâr" düğmesini (§9, ./ay-sonu-hedef.tsx) verir. Hedef satırı düğme olmadan
 * da görünür. `dil` okuyan kişinin (docs/DIL.md): yalnız yazıyı ve sayının yazılışını seçer
 */
export function AySonuCard({
  data: a,
  role,
  place,
  actions,
  className,
  acik,
  dil,
}: {
  data: AySonu;
  role: Role;
  /** Adres kişiye açık mı (şubelerle sınırlı yöneticide kapsamıyla; acikAdres); verilmezse rolün açabildikleri */
  acik?: (href: string) => string | null;
  place: "genel-bakis" | "gelir-gider";
  actions?: ReactNode;
  className?: string;
  dil: Dil;
}) {
  const m = aySonuKartMetin(dil);
  const openable = acik ?? ((href: string) => openableHref(role, href));
  const header = aySonuHeader(a, dil);
  const blocks = aySonuBlocks(a, dil);
  const notes = aySonuNotes(a, { openable }, dil);
  const days = a.state === "tahmin" && blocks.outlook ? aySonuDayList(a, dil) : [];
  const breakdown = aySonuBreakdown(a, dil);

  // Yerleşim (§12.3, §12.7): zarar uyarısı başlığın hemen altında (telefonda da ilk ekranda); "henüz erken" blok 2'nin,
  // katkı payı sıfır ya da eksiyken bad uyarı blok 3'ün yerinde; ötekiler blokların altında (en çok 2 açık)
  const pick = (codes: readonly string[]) => notes.filter((n) => codes.includes(n.code));
  const top = pick(["zarar"]);
  const outlookNotes = pick(["erken", "oran-yok"]);
  const breakEvenNotes = pick(["katki-negatif"]);
  const rest = notes.filter((n) => !["zarar", "erken", "oran-yok", "katki-negatif"].includes(n.code));
  const estimates = aySonuEstimates(a, dil);

  const blockGrid = (inDialog: boolean) => (
    <div className={cn("grid grid-cols-1 gap-3", inDialog ? "lg:grid-cols-3" : "xl:grid-cols-3")}>
      <BlockWell block={blocks.todate} hideLinks={place === "gelir-gider"} openable={openable} />
      {blocks.outlook ? (
        // Blok dokununca Genel bakış'taki tahmin rakamıyla aynı döküm açılır (§12.5)
        <StatBreakdown {...breakdown} order="given" shares={false}>
          <BlockWell block={blocks.outlook} openable={openable} />
        </StatBreakdown>
      ) : outlookNotes.length ? (
        <div className="space-y-2">
          {outlookNotes.map((n) => (
            <NoticeView key={noticeKey(n)} notice={n} />
          ))}
        </div>
      ) : null}
      {blocks.breakEven ? (
        <BlockWell block={blocks.breakEven} openable={openable} />
      ) : breakEvenNotes.length ? (
        <div className="space-y-2">
          {breakEvenNotes.map((n) => (
            <NoticeView key={noticeKey(n)} notice={n} />
          ))}
        </div>
      ) : null}
    </div>
  );
  const folds =
    estimates.length || days.length ? (
      <div className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2">
        {estimates.length ? (
          <Fold title={m.tahminEdilenler(estimates.length)}>
            {estimates.map((e) => (
              <li key={e.key} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm text-ink">{e.label}</span>
                  <span className="block text-xs text-ink-mute">{e.sub}</span>
                </span>
                <span className="shrink-0 text-sm whitespace-nowrap text-ink tabular">{approx(e.amount, dil)}</span>
              </li>
            ))}
          </Fold>
        ) : null}
        {days.length ? (
          <Fold title={m.gunGun}>
            {days.map((d) => (
              <li key={d.date} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm text-ink">{d.label}</span>
                  {d.sub ? <span className="block text-xs text-ink-mute">{d.sub}</span> : null}
                </span>
                <span className={cn("shrink-0 text-sm whitespace-nowrap tabular", d.value === null ? "text-ink-mute" : "text-ink")}>{d.display}</span>
              </li>
            ))}
          </Fold>
        ) : null}
      </div>
    ) : null;

  return (
    <Card lang={dil} id={AY_SONU_ANCHOR} className={cn("scroll-mt-20", className)}>
      <CardHeader
        icon={<CalendarDotsIcon weight="duotone" />}
        title={
          <span className="inline-flex items-center gap-1.5">
            {header.title}
            <InfoTip text={m.bilgi} />
          </span>
        }
        description={header.description}
        actions={actions}
      />
      <CardContent className="space-y-3">
        {top.map((n) => (
          <NoticeView key={noticeKey(n)} notice={n} />
        ))}
        {place === "gelir-gider" ? (
          <>
            {blockGrid(false)}
            {folds}
            {rest.length ? <NoticeGroup label={m.notlar} items={rest.map(noticeItem)} /> : null}
          </>
        ) : (
          <AySonuSummary
            a={a}
            dil={dil}
            netHref={openable(pnlHref(a.month))}
            outlookNotes={outlookNotes}
            breakEvenNotes={breakEvenNotes}
            detail={
              <AySonuDetay
                title={header.title}
                description={header.description}
                panel={<ProfitPanel a={a} notes={rest.length} dil={dil} />}
              >
                <div className="space-y-3 pb-2">
                  {blockGrid(true)}
                  {folds}
                  {rest.length ? <NoticeGroup label={m.notlar} items={rest.map(noticeItem)} /> : null}
                </div>
              </AySonuDetay>
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Genel bakış'ın özeti: solda büyük "Böyle giderse ay sonu" paneli (dokununca bütün bloklar ve notlar pencerede; tahmin
 * yoksa yerinde "henüz erken" uyarısı), yanında üç küçük kutu: bugüne kadar net, başabaşa kalan, kalan günlerde günde en
 * az (hedef kâr girildiyse onun için günde en az da). Zarar uyarısı kartta, özetin üstünde kalır.
 * Rakamlar blokların aynısıdır (aySonuOf); yalnız görünüm.
 */
function AySonuSummary({
  a,
  dil,
  netHref,
  outlookNotes,
  breakEvenNotes,
  detail,
}: {
  a: AySonu;
  dil: Dil;
  netHref: string | null;
  outlookNotes: AySonuNotice[];
  breakEvenNotes: AySonuNotice[];
  detail: ReactNode;
}) {
  const m = aySonuKartMetin(dil);
  const { tl } = bicim(dil);
  const yaklasik = (v: number) => approx(v, dil);
  const be = a.breakEven;
  const recent = a.remaining.perDay;
  const doneShare = be && be.kasaMonth > 0 ? be.done / be.kasaMonth : 1;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
      <div className="md:col-span-3 xl:col-span-1">
        {a.profit && a.state === "tahmin" ? (
          detail
        ) : (
          <div className="space-y-2">
            {outlookNotes.map((n) => (
              <NoticeView key={noticeKey(n)} notice={n} />
            ))}
            {detail}
          </div>
        )}
      </div>
      <SummaryTile icon={<WalletIcon weight="duotone" />} label={m.buguneKadarNet} sub={m.kdvHaricGun(a.todate.openDays)}>
        <Signed value={a.todate.profit} className="text-xl font-semibold tracking-tight">
          {signedTl(a.todate.profit, dil)}
        </Signed>
        {netHref ? (
          <Link
            href={netHref}
            className="relative mt-1 block w-fit text-xs text-ink-soft underline decoration-current/40 underline-offset-2 hover:text-ink pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-['']"
          >
            {m.gelirGiderAc}
          </Link>
        ) : null}
      </SummaryTile>
      {be ? (
        <SummaryTile icon={<ScalesIcon weight="duotone" />} label={m.basabasaKalan} sub={m.basabasKdvDahil(yaklasik(be.kasaMonth))}>
          {be.covered ? (
            <span className="text-xl font-semibold tracking-tight text-good-ink">{m.basabasAsildi}</span>
          ) : (
            <span className="text-xl font-semibold tracking-tight text-ink tabular">{yaklasik(be.remaining)}</span>
          )}
          <span className="mt-2 block">
            <Progress value={doneShare} tone={progressTone(doneShare)} />
          </span>
          <span className="mt-1 block text-xs text-ink-mute tabular">{m.yapildi(Math.round(Math.min(1, doneShare) * 100))}</span>
        </SummaryTile>
      ) : (
        <div className="space-y-2 md:col-span-2">
          {breakEvenNotes.map((n) => (
            <NoticeView key={noticeKey(n)} notice={n} />
          ))}
        </div>
      )}
      {be ? (
        <SummaryTile
          icon={<TargetIcon weight="duotone" />}
          label={be.covered ? m.kalanGunler : a.remaining.days > 0 ? m.gundeEnAz(a.remaining.days) : m.gundeEnAzKisa}
          sub={[
            be.covered ? m.sabitKarsilandi : recent ? m.sonHaftalarGun(yaklasik(recent.mid)) : null,
            !a.target
              ? null
              : a.target.reached && a.profit
                ? m.hedefUlasiliyor(tl(a.target.amount))
                : a.target.perDay !== null
                  ? m.hedefGunde(tl(a.target.amount), yaklasik(a.target.perDay))
                  : null,
          ]
            .filter(Boolean)
            .join(" · ") || undefined}
        >
          {be.covered ? (
            <span className="text-base font-semibold text-good-ink">{m.kalanKaraYazar}</span>
          ) : be.perDay === null ? (
            <span className="text-sm text-ink-soft">{m.gunlerBitti}</span>
          ) : (
            <span className={cn("text-xl font-semibold tracking-tight tabular", recent && recent.mid < be.perDay ? "text-warn-ink" : "text-ink")}>
              {yaklasik(be.perDay)}
            </span>
          )}
        </SummaryTile>
      ) : null}
    </div>
  );
}

/** Küçük özet kutusu: çift tonlu ikon, ad, rakam ve alt satır */
function SummaryTile({ icon, label, sub, children }: { icon: ReactNode; label: string; sub?: string; children: ReactNode }) {
  return (
    <Well className="flex min-w-0 flex-col p-4">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink [&>svg]:size-[18px]">
          {icon}
        </span>
        <span className="text-[13px] leading-5 font-medium text-ink-soft">{label}</span>
      </span>
      <span className="mt-3 block">{children}</span>
      {sub ? <span className="mt-auto block pt-2 text-xs text-ink-mute">{sub}</span> : null}
    </Well>
  );
}

/**
 * Büyük kâr / zarar paneli (gece kartı, AsilPOS noktaları): tahmini ay sonu, kâr mı zarar mı, temkinli – iyimser aralığı
 * bir şeritte (sıfır çizgisi ve ortadaki tahmin noktasıyla). Tahmin yoksa "Ayrıntılar" düğmesi olarak kalır
 */
function ProfitPanel({ a, notes, dil }: { a: AySonu; notes: number; dil: Dil }) {
  const m = aySonuKartMetin(dil);
  const p = a.state === "tahmin" ? a.profit : null;
  if (!p) {
    return (
      <span className="flex min-h-11 items-center justify-center rounded-full px-3 text-[13px] font-medium text-ink-soft ring-1 ring-line ring-inset group-hover/ays:bg-sunken">
        {m.ayrintilar(notes)}
      </span>
    );
  }
  const loss = roundTl(p.mid) < 0;
  const lo = Math.min(p.low, 0);
  const hi = Math.max(p.high, 0);
  const span = hi - lo || 1;
  const at = (v: number) => `${((v - lo) / span) * 100}%`;
  const Trend = loss ? TrendDownIcon : TrendUpIcon;
  return (
    <span className={cn(ACCENT_CARD, "relative isolate flex h-full min-h-44 flex-col overflow-hidden rounded-card p-5")}>
      <AsilDots tone="paper" />
      <span className="flex items-start justify-between gap-3">
        <span className="text-[13px] font-medium text-ink-soft">{m.boyleGiderse}</span>
        <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink ring-1 ring-white/15 ring-inset transition-colors group-hover/ays:bg-white/20">
          {m.ayrintilar(notes)} ›
        </span>
      </span>
      <span className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[2rem] leading-10 font-semibold tracking-tight text-ink tabular">{approx(p.mid, dil)}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold [&>svg]:size-3.5",
            loss ? "bg-[#ff5a5f]/20 text-[#ffb3b5]" : "bg-[#3ecf8e]/20 text-[#9ff0c9]",
          )}
        >
          <Trend weight="bold" aria-hidden="true" />
          {loss ? m.zarar : m.kar}
        </span>
      </span>
      <span className="mt-auto block pt-5" aria-hidden="true">
        <span className="relative block h-2 rounded-full bg-white/12">
          <span className="absolute inset-y-0 rounded-full bg-white/30" style={{ left: at(p.low), right: `calc(100% - ${at(p.high)})` }} />
          {lo < 0 && hi > 0 ? <span className="absolute -inset-y-1 w-px bg-white/60" style={{ left: at(0) }} /> : null}
          <span
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-[#0d1012]"
            style={{ left: at(p.mid) }}
          />
        </span>
      </span>
      <span className="mt-2 flex justify-between gap-3 text-xs text-ink-mute tabular">
        <span>{m.temkinli(approx(p.low, dil))}</span>
        <span>{m.iyimser(approx(p.high, dil))}</span>
      </span>
    </span>
  );
}

/** Kartın uyarısı: ay-sonu-text'in metni, `Notice size="sm"`; eylem rolün açabildiği bağlantıyla */
function noticeProps(n: AySonuNotice): NoticeProps {
  return {
    tone: n.tone,
    size: "sm",
    title: n.title,
    text: n.text,
    ...(n.risk ? { risk: n.risk } : {}),
    ...(n.action ? { action: <NoticeLink href={n.action.href}>{n.action.label}</NoticeLink> } : {}),
  };
}

/** Aynı koddan birden çok not olabilir (veri-yok-sube her şube için): anahtar kod + başlık */
const noticeKey = (n: AySonuNotice) => `${n.code}:${n.title}`;
const noticeItem = (n: AySonuNotice): NoticeItem => ({ key: noticeKey(n), ...noticeProps(n) });

function NoticeView({ notice }: { notice: AySonuNotice }) {
  return <Notice {...noticeProps(notice)} />;
}

/** Açılır liste (kapalı başlar; özet 44 px) */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group/f min-w-0">
      {/* relative: kartın içindeki döküm düğmesinin altında kalmaz */}
      <summary className="relative flex min-h-11 cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-ink-soft underline decoration-current/40 underline-offset-2 outline-none select-none [&::-webkit-details-marker]:hidden focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent/50">
        {title}
        <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className="size-3.5 shrink-0 motion-safe:transition-transform group-open/f:rotate-180" />
      </summary>
      <Well className="px-3 py-1">
        <ul className="divide-y divide-line">{children}</ul>
      </Well>
    </details>
  );
}

/** Bir blok: beyaz kuyu, başlık, alt başlık (KDV dahil mi hariç mi), satırlar ve varsa cümle */
function BlockWell({ block, hideLinks, openable }: { block: AySonuBlock; hideLinks?: boolean; openable: (href: string) => string | null }) {
  const rows = block.rows.filter((r) => r.key !== "dayanak");
  const basis = block.rows.find((r) => r.key === "dayanak");
  return (
    <Well className="flex min-w-0 flex-col p-4">
      <h3 className="pr-16 text-sm font-semibold text-ink">{block.title}</h3>
      {block.sub ? <p className="text-xs text-ink-mute">{block.sub}</p> : null}
      <div className="mt-1 divide-y divide-line">
        {rows.map((r) => (
          <BlockRow key={r.key} row={r} href={!hideLinks && r.href ? openable(r.href) : null} />
        ))}
      </div>
      {block.note ? <p className="mt-2 text-[13px] text-pretty text-ink-soft">{block.note}</p> : null}
      {basis ? (
        <p className="mt-2 text-xs text-pretty text-ink-mute">
          {basis.display}
          {basis.badge ? (
            <Badge tone="gray" className="ml-1.5 align-middle">
              {basis.badge}
            </Badge>
          ) : null}
        </p>
      ) : null}
    </Well>
  );
}

/** Rozetin tonu: başabaşın aşıldığı olumlu, öteki rozetler (mal maliyetinin yöntemi, az veri) nötr */
const badgeTone = (row: AySonuRow["key"]) => (row === "basabas" ? "green" : "gray");

function BlockRow({ row: r, href }: { row: AySonuRow; href: string | null }) {
  const big = r.key === "kar" || r.key === "gunde";
  // Aralık iki parça: dar ekranda alt alta, her parça tek satır
  const value =
    r.key === "aralik" ? (
      <span className="flex flex-col items-end gap-0.5 text-[13px]">
        {r.display.split(" · ").map((part) => (
          <span key={part} className="whitespace-nowrap">
            {part}
          </span>
        ))}
      </span>
    ) : r.signed ? (
      <Signed value={r.value} className="whitespace-nowrap">
        {r.display}
      </Signed>
    ) : (
      <span className="whitespace-nowrap">{r.display}</span>
    );
  const row = (
    <KeyValue
      strong={r.strong}
      label={
        <span className="block">
          <span className="inline-flex items-center gap-1.5">
            {r.label}
            {r.tip ? <InfoTip text={r.tip} /> : null}
          </span>
          {r.sub ? <span className="block text-xs font-normal text-ink-mute">{r.sub}</span> : null}
          {r.badge ? (
            <span className="mt-1 block">
              <Badge tone={badgeTone(r.key)}>{r.badge}</Badge>
            </span>
          ) : null}
          {href && r.hrefLabel ? (
            <span className="mt-0.5 block text-xs font-normal">
              {/* Dokunmatikte satır yüksekliğini büyütmeden görünmez kenarla 44 px dokunma alanı */}
              <Link
                href={href}
                className="relative text-ink-soft underline decoration-current/40 underline-offset-2 hover:text-ink pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-['']"
              >
                {r.hrefLabel}
              </Link>
            </span>
          ) : null}
        </span>
      }
      value={<span className={cn(big && "text-base sm:text-lg")}>{value}</span>}
    />
  );
  if (r.progress === undefined) return row;
  return (
    <div>
      {row}
      <div className="pb-2">
        <Progress value={r.progress} tone={progressTone(r.progress)} />
      </div>
    </div>
  );
}
