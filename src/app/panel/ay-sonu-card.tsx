import { CalendarClock, ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, Well } from "@/components/ui/card";
import { InfoTip, KeyValue, Progress, progressTone, Signed } from "@/components/ui/misc";
import { Notice, NoticeGroup, NoticeLink, type NoticeItem, type NoticeProps } from "@/components/ui/notice";
import { StatBreakdown } from "@/components/ui/stat-breakdown";
import type { AySonu } from "@/lib/calc/ay-sonu";
import {
  approx,
  AY_SONU_ANCHOR,
  AY_SONU_INFO,
  aySonuBlocks,
  aySonuBreakdown,
  aySonuDayList,
  aySonuHeader,
  aySonuNotes,
  type AySonuBlock,
  type AySonuNotice,
  type AySonuRow,
} from "@/lib/calc/ay-sonu-text";
import type { Role } from "@/lib/constants";
import { openableHref } from "@/lib/roles";
import { cn } from "@/lib/utils";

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
 * da görünür
 */
export function AySonuCard({
  data: a,
  role,
  place,
  actions,
  className,
}: {
  data: AySonu;
  role: Role;
  place: "genel-bakis" | "gelir-gider";
  actions?: ReactNode;
  className?: string;
}) {
  const openable = (href: string) => openableHref(role, href);
  const header = aySonuHeader(a);
  const blocks = aySonuBlocks(a);
  const notes = aySonuNotes(a, { openable });
  const days = a.state === "tahmin" && blocks.outlook ? aySonuDayList(a) : [];
  const breakdown = aySonuBreakdown(a);

  // Yerleşim (§12.3, §12.7): zarar uyarısı başlığın hemen altında (telefonda da ilk ekranda); "henüz erken" blok 2'nin,
  // katkı payı sıfır ya da eksiyken bad uyarı blok 3'ün yerinde; ötekiler blokların altında (en çok 2 açık)
  const pick = (codes: readonly string[]) => notes.filter((n) => codes.includes(n.code));
  const top = pick(["zarar"]);
  const outlookNotes = pick(["erken", "oran-yok"]);
  const breakEvenNotes = pick(["katki-negatif"]);
  const rest = notes.filter((n) => !["zarar", "erken", "oran-yok", "katki-negatif"].includes(n.code));
  const estimates = [
    ...a.fixedEnd.estimates.map((e) => ({ key: e.key, label: e.label, sub: e.source, amount: e.amount })),
    ...(a.fixedEnd.commissionLag > 0.005 ? [{ key: "komisyon-gecikme", label: "Gelmemiş komisyon faturaları", sub: "geçen ayın oranıyla", amount: a.fixedEnd.commissionLag }] : []),
  ];

  return (
    <Card id={AY_SONU_ANCHOR} className={cn("scroll-mt-20", className)}>
      <CardHeader
        icon={<CalendarClock />}
        title={
          <span className="inline-flex items-center gap-1.5">
            {header.title}
            <InfoTip text={AY_SONU_INFO} />
          </span>
        }
        description={header.description}
        actions={actions}
      />
      <CardContent className="space-y-3">
        {top.map((n) => (
          <NoticeView key={noticeKey(n)} notice={n} />
        ))}
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <BlockWell block={blocks.todate} hideLinks={place === "gelir-gider"} openable={openable} />
          {blocks.outlook ? (
            // Kartın "Ayrıntı"sı: Genel bakış'taki tahmin rakamıyla aynı döküm (§12.5); blok dokununca açılır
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
        {estimates.length || days.length ? (
          <div className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2">
            {estimates.length ? (
              <Fold title={`Tahmin edilen kalemler (${estimates.length})`}>
                {estimates.map((e) => (
                  <li key={e.key} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-sm text-ink">{e.label}</span>
                      <span className="block text-xs text-ink-mute">{e.sub}</span>
                    </span>
                    <span className="shrink-0 text-sm whitespace-nowrap text-ink tabular">{approx(e.amount)}</span>
                  </li>
                ))}
              </Fold>
            ) : null}
            {days.length ? (
              <Fold title="Gün gün tahmin">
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
        ) : null}
        {rest.length ? <NoticeGroup label="Ay sonu tahmininin notları" items={rest.map(noticeItem)} /> : null}
      </CardContent>
    </Card>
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

/** Rozetin tonu: "aşıldı" olumlu, öteki rozetler (mal maliyetinin yöntemi, "az veri") nötr */
const badgeTone = (badge: string) => (badge === "aşıldı" ? "green" : "gray");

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
              <Badge tone={badgeTone(r.badge)}>{r.badge}</Badge>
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
