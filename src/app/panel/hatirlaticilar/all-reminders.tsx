"use client";

import { ChevronDown, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { useContext, useState } from "react";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Button, IconButton } from "@/components/ui/button";
import { CardFooter } from "@/components/ui/card";
import { clearQuery, FilterBar, FilterChip, matches, SearchField, useQueryState, useQueryText } from "@/components/ui/filters";
import { Select } from "@/components/ui/form";
import { DotList, EmptyState, InfoTip } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { SortButton, Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { kayitliNot, odemelerOrtakMetin } from "@/lib/odemeler-ortak-metin";
import { daysBetween, daysLeftLabel, REMINDER_KINDS, reminderCategory, repeatLabel, type ReminderKind, type ReminderRepeat } from "@/lib/reminders";
import { cn } from "@/lib/utils";

import { FAB_AVOID } from "./fab-clear";
import { odemelerMetin } from "./odemeler-metin";
import { CategoryWell, DateTile } from "./payment-ui";
import { PaymentBranchesContext, type Reminder } from "./reminder-sheet";

type StatusFilter = "tumu" | "etkin" | "kapali";
const STATUSES = ["tumu", "etkin", "kapali"] as const;
type SortCol = "tarih" | "ad" | "tutar";
type SortKey = SortCol | `-${SortCol}`;
const SORTS = ["tarih", "-tarih", "ad", "-ad", "tutar", "-tutar"] as const;
/** Telefonda tablo başlığı yok: sıralama seçimle */
const SORT_LABEL = (m: typeof odemelerMetin.tr): Record<SortKey, string> => ({
  tarih: m.tarihYakinOnce,
  "-tarih": m.tarihUzakOnce,
  ad: "Ad (A–Z)",
  "-ad": "Ad (Z–A)",
  "-tutar": m.tutarYuksekOnce,
  tutar: m.tutarDusukOnce,
});

/** Tekrarın bir aya düşen payı (aylık ortalama yük); bir kezlikler sayılmaz */
const PER_MONTH: Record<ReminderRepeat, number> = { none: 0, weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };

/** Adresten gelen değer beklenenlerden biri değilse varsayılan kullanılır */
export function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * "Tüm hatırlatıcılar": arama, durum ve tür süzgeci, sıralama, aç/kapa; telefonda kart listesi, md'den tablo.
 * Katlanır bölüm: ekranın asıl sorusu yaklaşan ödemeler, bu liste yönetim için.
 */
export function AllReminders({
  reminders,
  today,
  pending,
  onAdd,
  onEdit,
  onRemove,
  onToggle,
}: {
  reminders: Reminder[];
  today: string;
  pending: boolean;
  onAdd: () => void;
  onEdit: (r: Reminder) => void;
  onRemove: (r: Reminder) => void;
  onToggle: (r: Reminder, active: boolean) => void;
}) {
  const dil = useDil();
  const m = useMetin(odemelerMetin);
  const ortak = useMetin(odemelerOrtakMetin);
  const { money, num, tarih } = useBicim();
  const [q, setQ] = useQueryText("ara");
  const [statusRaw, setStatus] = useQueryState<StatusFilter>("durum", "tumu");
  const status = oneOf(statusRaw, STATUSES, "tumu");
  const [kindRaw, setKind] = useQueryState<string>("tur", "");
  const kind = REMINDER_KINDS.find((k) => k.value === kindRaw)?.value ?? null;
  const [sortRaw, setSort] = useQueryState<SortKey>("sirala", "tarih");
  const sort = oneOf(sortRaw, SORTS, "tarih");
  const sortCol = sort.replace("-", "") as SortCol;
  const sortDir = sort.startsWith("-") ? "desc" : "asc";
  const sortBy = (col: SortCol) => setSort(sortCol === col ? (sortDir === "asc" ? `-${col}` : col) : col === "tutar" ? "-tutar" : col);
  const dirOf = (col: SortCol) => (sortCol === col ? sortDir : null);

  const searched = reminders.filter((r) => matches(`${r.title} ${kayitliNot(r.note ?? "", dil)} ${ortak.tur[r.kind]} ${ortak.tekrar[r.repeat]}`, q));
  const byStatus = searched.filter((r) => status === "tumu" || (status === "etkin" ? r.active : !r.active));
  const filtered = byStatus.filter((r) => !kind || r.kind === kind);
  const rows = [...filtered].sort((a, b) => {
    const d = sortCol === "ad" ? a.title.localeCompare(b.title, "tr") : sortCol === "tutar" ? (a.amount ?? -1) - (b.amount ?? -1) : a.dueDate.localeCompare(b.dueDate);
    return (sortDir === "desc" ? -d : d) || a.title.localeCompare(b.title, "tr");
  });
  const filterActive = Boolean(q.trim()) || status !== "tumu" || kind !== null;
  const clear = () => {
    setQ("");
    clearQuery(["ara", "durum", "tur"]);
  };

  const activeCount = reminders.filter((r) => r.active).length;
  const total = rows.reduce((a, r) => a + (r.amount ?? 0), 0);
  const monthly = rows.reduce((a, r) => a + (r.active ? (r.amount ?? 0) * PER_MONTH[r.repeat] : 0), 0);
  const kindCounts = new Map<ReminderKind, number>();
  for (const r of byStatus) kindCounts.set(r.kind, (kindCounts.get(r.kind) ?? 0) + 1);
  // Adreste süzgeç varsa (paylaşılan bağlantı) açık gelir; sonra kullanıcı açıp kapatır
  const [open, setOpen] = useState(filterActive);

  return (
    <section className="rounded-card bg-panel" aria-label={m.tumHatirlaticilar}>
      <details className="group/a" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary {...FAB_AVOID} className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-card px-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:px-5 [&::-webkit-details-marker]:hidden">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken text-ink" aria-hidden="true">
            <Repeat size={18} strokeWidth={1.75} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base leading-6 font-semibold tracking-tight text-ink">{m.tumHatirlaticilar}</span>
            <span className="block text-[13px] text-ink-mute tabular">
              {reminders.length ? (
                <>
                  {m.ozetEtkin(activeCount, reminders.length > activeCount ? m.kapali(reminders.length - activeCount) : "", money(reminders.reduce((a, r) => a + (r.active ? (r.amount ?? 0) * PER_MONTH[r.repeat] : 0), 0)))}
                </>
              ) : (
                m.henuzHatirlaticiYok
              )}
            </span>
          </span>
          <ChevronDown size={18} className="shrink-0 text-ink-quiet transition-transform group-open/a:rotate-180" aria-hidden="true" />
        </summary>

        {reminders.length === 0 ? (
          <div className="px-5 pb-5">
            <EmptyState
              title={m.henuzHatirlaticiYok}
              description={m.kiraKdvSgkYa}
              action={
                <Button variant="secondary" onClick={onAdd} className="max-sm:h-12">
                  <Plus size={16} /> {m.odemeEkle}
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="space-y-2 px-3 pb-3 sm:px-5">
              <FilterBar active={filterActive} onClear={clear} shown={rows.length} total={reminders.length} unit={m.hatirlatici2(reminders.length)}>
                <SearchField value={q} onChange={setQ} placeholder={m.hatirlaticiAra} className="w-full sm:w-64" shortcut={false} />
                <Segmented<StatusFilter>
                  label={m.durum}
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: "tumu", label: m.tumu, count: searched.length },
                    { value: "etkin", label: m.etkin, count: searched.filter((r) => r.active).length },
                    { value: "kapali", label: m.kapali2, count: searched.filter((r) => !r.active).length },
                  ]}
                />
              </FilterBar>
              {kindCounts.size > 1 || kind ? (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={m.tur}>
                  {REMINDER_KINDS.filter((k) => kindCounts.has(k.value) || k.value === kind).map((k) => (
                    <FilterChip key={k.value} active={kind === k.value} onToggle={() => setKind(kind === k.value ? "" : k.value)} count={kindCounts.get(k.value) ?? 0}>
                      {ortak.tur[k.value]}
                    </FilterChip>
                  ))}
                </div>
              ) : null}
              {/* Telefon ve tablet: tablo başlığı yerine sıralama seçimi */}
              <label className="flex items-center gap-2 text-[13px] text-ink-mute md:hidden">
                <span className="shrink-0">{m.sirala}</span>
                <Select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="h-11 w-auto min-w-0 flex-1 sm:flex-none" aria-label={m.siralama}>
                  {(["tarih", "-tarih", "ad", "-ad", "-tutar", "tutar"] as const).map((k) => (
                    <option key={k} value={k}>
                      {SORT_LABEL(m)[k]}
                    </option>
                  ))}
                </Select>
              </label>
            </div>

            {rows.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState
                  title={m.buSuzgeceUyanHatirlatici}
                  description={q.trim() ? m.icinSonucBulunamadiAramayi(q.trim()) : m.seciliDurumYaDa}
                  action={
                    <Button variant="secondary" onClick={clear} className="max-sm:h-12">
                      {m.suzgeciTemizle}
                    </Button>
                  }
                />
              </div>
            ) : (
              <>
                {/* Telefon ve tablet: kart listesi */}
                <ul className="mx-2 mb-2 space-y-1.5 md:hidden">
                  {rows.map((r) => {
                    const left = daysBetween(today, r.dueDate);
                    return (
                      <li key={r.id} className="rounded-card bg-surface p-3 ring-1 ring-line">
                        <div className={cn("flex items-start gap-3", !r.active && "opacity-60")}>
                          <DateTile date={r.dueDate} daysLeft={r.active ? left : 999} size="sm" muted={!r.active} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-3">
                              <p className="min-w-0 text-[15px] leading-5 font-semibold break-words text-ink">
                                {r.title}
                                <BranchTag id={r.branchId} />
                              </p>
                              <span className="shrink-0 text-[15px] leading-5 font-semibold text-ink tabular">{r.amount !== null ? money(r.amount) : "–"}</span>
                            </div>
                            {/* Satır sarılınca "·" satır sonunda asılı kalmasın (DotList) */}
                            <div className="mt-1 flex items-center gap-1.5 text-[13px] leading-5 text-ink-mute">
                              <CategoryWell category={reminderCategory(r.kind, r.title)} size="xs" />
                              <DotList className="min-w-0">
                                <span>{ortak.tur[r.kind]}</span>
                                <span>{repeatLabel(r.repeat, r.dueDate, r.anchorDate, dil) ?? ortak.tekrar[r.repeat]}</span>
                              </DotList>
                            </div>
                            <DotList className="mt-0.5 text-[13px] leading-5 text-ink-mute">
                              {r.active ? <span className={cn(left < 0 && "text-bad")}>{daysLeftLabel(left, dil)}</span> : null}
                              <span>{m.gunOnceHaber(r.remindDaysBefore)}</span>
                            </DotList>
                            {r.note ? <p className="mt-0.5 line-clamp-2 text-xs break-words text-ink-mute">{kayitliNot(r.note, dil)}</p> : null}
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-ink/[0.06] pt-2">
                          <Switch
                            checked={r.active}
                            showText
                            label={m.etkin2(r.title)}
                            onText={m.etkin}
                            offText={m.kapali2}
                            disabled={pending}
                            onChange={(v) => onToggle(r, v)}
                            className="h-11"
                          />
                          <div className="flex gap-1.5">
                            <IconButton label={m.duzenle2(r.title)} onClick={() => onEdit(r)} className="size-11">
                              <Pencil size={16} />
                            </IconButton>
                            <IconButton label={m.sil2(r.title)} tone="danger" onClick={() => onRemove(r)} className="size-11">
                              <Trash2 size={16} />
                            </IconButton>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* Masaüstü: tablo */}
                <TableWrap className="hidden md:block">
                  <Table className="min-w-[640px]">
                    <THead>
                      <tr>
                        <TH sticky>
                          <SortButton dir={dirOf("ad")} onClick={() => sortBy("ad")}>
                            {m.hatirlatici}
                          </SortButton>
                        </TH>
                        <TH numeric>
                          <SortButton numeric dir={dirOf("tutar")} onClick={() => sortBy("tutar")}>
                            {m.tutar}
                          </SortButton>
                        </TH>
                        <TH>
                          <SortButton dir={dirOf("tarih")} onClick={() => sortBy("tarih")}>
                            {m.siradakiTarih}
                          </SortButton>
                        </TH>
                        <TH>{m.tekrar}</TH>
                        <TH numeric>
                          <span className="inline-flex items-center gap-1.5">
                            {m.haber}
                            <InfoTip text={m.sonOdemeGunundenKac} />
                          </span>
                        </TH>
                        <TH>{m.durum}</TH>
                        <TH className="text-right">
                          <span className="sr-only">{m.eylemler}</span>
                        </TH>
                      </tr>
                    </THead>
                    <tbody>
                      {rows.map((r) => {
                        const left = daysBetween(today, r.dueDate);
                        return (
                          <TR key={r.id}>
                            <TD sticky>
                              <div className={cn("flex max-w-[18rem] items-center gap-3", !r.active && "opacity-60")}>
                                <CategoryWell category={reminderCategory(r.kind, r.title)} size="sm" className="size-[30px] rounded-[8px]" />
                                <div className="min-w-0">
                                  <p className="truncate font-medium" title={r.title}>
                                    {r.title}
                                    <BranchTag id={r.branchId} />
                                  </p>
                                  <p className="truncate text-xs text-ink-mute" title={r.note ? kayitliNot(r.note, dil) : undefined}>
                                    {ortak.tur[r.kind]}
                                    {r.note ? ` · ${kayitliNot(r.note, dil)}` : ""}
                                  </p>
                                </div>
                              </div>
                            </TD>
                            <TD numeric className={cn(!r.active && "opacity-60")}>
                              {r.amount !== null ? money(r.amount) : <span className="text-ink-quiet">–</span>}
                            </TD>
                            <TD className={cn("whitespace-nowrap", !r.active && "opacity-60")}>
                              <span className="tabular">{tarih(r.dueDate)}</span>
                              {r.active ? <span className={cn("block text-xs", left < 0 ? "text-bad" : "text-ink-mute")}>{daysLeftLabel(left, dil)}</span> : null}
                            </TD>
                            <TD className={cn("whitespace-nowrap text-ink-mute", !r.active && "opacity-60")}>{repeatLabel(r.repeat, r.dueDate, r.anchorDate, dil) ?? ortak.tekrar[r.repeat]}</TD>
                            <TD numeric className={cn("text-ink-mute", !r.active && "opacity-60")}>
                              {m.gunOnce(r.remindDaysBefore)}
                            </TD>
                            <TD>
                              <Switch checked={r.active} showText label={m.etkin2(r.title)} onText={m.etkin} offText={m.kapali2} disabled={pending} onChange={(v) => onToggle(r, v)} />
                            </TD>
                            <TD>
                              <div className="flex justify-end gap-1.5">
                                <IconButton label={m.duzenle2(r.title)} onClick={() => onEdit(r)}>
                                  <Pencil size={15} />
                                </IconButton>
                                <IconButton label={m.sil2(r.title)} tone="danger" onClick={() => onRemove(r)}>
                                  <Trash2 size={15} />
                                </IconButton>
                              </div>
                            </TD>
                          </TR>
                        );
                      })}
                    </tbody>
                  </Table>
                </TableWrap>

                <CardFooter>
                  <span className="tabular">
                    {m.hatirlaticiTutariGirilenlerinToplami(num(rows.length))} <span className="font-semibold text-ink">{money(total)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular">
                    {m.aylikOrtalamaYuk} <span className="font-semibold text-ink">{money(monthly)}</span>
                    <InfoTip text={m.etkinVeTekrarEden} />
                  </span>
                </CardFooter>
              </>
            )}
          </>
        )}
      </details>
    </section>
  );
}

/** Ödemenin şubesi (işletme genelinde ya da tek şube varken yok): başlığın yanında soluk "· Marina" */
function BranchTag({ id }: { id: string | null }) {
  const { options } = useContext(PaymentBranchesContext);
  const name = id && options.length > 1 ? (options.find((b) => b.id === id)?.name ?? null) : null;
  return name ? <span className="font-normal text-ink-mute"> · {name}</span> : null;
}
