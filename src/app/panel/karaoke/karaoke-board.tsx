"use client";

import { CalendarClock, CalendarPlus, ExternalLink, Hourglass, Lock, Mail, MicVocal, Plus, RefreshCw, RotateCcw, Square, Timer, Trash2, Undo2, UserX, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { removedOnThisDevice, startedOnThisDevice } from "@/components/panel/live/alert-center";
import { useClock } from "@/components/panel/live/clock";
import { DeviceAlerts } from "@/components/panel/live/device-alerts";
import { usePrefs } from "@/components/panel/live/prefs";
import { liveNow, refreshLive, useLive } from "@/components/panel/live/store";
import { useWakeLock } from "@/components/panel/live/wake-lock";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { adminLevel } from "@/lib/roles";
import { blockReason, deskRemoveRefusal } from "@/lib/karaoke/desk";
import { karaokeStaleLine } from "@/lib/karaoke/freshness";
import { NO_SHOW_MINUTES, noShowRefusal, noShowUndoRefusal } from "@/lib/karaoke/no-show";
import { overlapText, roomBusyUntil, siteOverlaps } from "@/lib/karaoke/overlap";
import { reminderBadge } from "@/lib/karaoke/reminder";
import {
  cancelledBadgeText,
  countdown,
  dayLabel,
  durationLabel,
  isBlock,
  isHold,
  isLive,
  phase,
  roomBusyText,
  sessionEnd,
  sessionStart,
  timeRange,
  trClock,
  type KaraokeSessionDTO,
  type Phase,
} from "@/lib/karaoke/session";
import { KARAOKE_DELETE_FREE_MINUTES, KARAOKE_REQUEST_TEXT, karaokeDeleteMode, reopenRefusal, sessionName, type KaraokeDeleteAsk } from "@/lib/karaoke/timer-requests";
import { cn } from "@/lib/utils";
import {
  deleteKaraokeTimer,
  endKaraokeSession,
  extendKaraokeSession,
  markKaraokeNoShow,
  removeDeskKaraoke,
  reopenKaraokeSession,
  requestKaraokeTimerDelete,
  startKaraokeTimer,
  syncKaraokeNow,
  undoKaraokeNoShow,
} from "@/server/actions/karaoke";
import { withdrawStaffRequest } from "@/server/actions/staff-requests";

import { DeskDialog, type RoomHoursProp } from "./desk-dialog";
import { GuestCount } from "./guest-count";
import { karaokeMetin } from "./karaoke-metin";

const PRESETS = [30, 60, 90, 120] as const;

// Adsız sayaç "Rezervasyonsuz oturum": "… bitirildi", "… şimdi bitirilsin mi?" cümlelerinin öznesi (UI-07)
const nameOf = sessionName;

// Ayraçtan önceki boşluk bölünmez: satır bölününce "·" önceki satırın sonunda kalır, yeni satır onunla başlamaz
const bitisik = (metin: string) => metin.replace(/ ·/g, "\u00a0·");

/**
 * Rezervasyonun durumu (sitedeki): renk tek başına anlam taşımasın diye metinle. Köşkte elle alınan rezervasyon kasada
 * ödenir ("Onaylı · kasada ödenecek", yanında "Elle"); kapatılan saat "Kapalı", kaldırılınca "Kaldırıldı". Ödemesi
 * alınmamış rezervasyon yeşil değil sarıdır (22 Kasım 2026: "para ödenmediği göze çarpsın ki alsınlar"): yeşil yalnız
 * sitede ödenmiş olan.
 */
function statusBadge(s: KaraokeSessionDTO, dil: Dil = "tr"): { tone: Tone; text: string } {
  const soz = karaokeMetin(dil);
  if (s.source === "panel") return { tone: "gray", text: s.createdBy ? soz.panelden(s.createdBy) : soz.panelden2 };
  if (isBlock(s)) return s.status === "cancelled" ? { tone: "gray", text: soz.kaldirildi } : { tone: "gray", text: soz.kapali };
  if (s.status === "cancelled") return { tone: "red", text: cancelledBadgeText(s.paymentStatus, s.refund, dil) };
  if (isHold(s)) return { tone: "gray", text: soz.odemeBekleniyor };
  if (s.status === "requested") return { tone: "amber", text: soz.onayBekliyor };
  return s.paymentStatus === "paid" ? { tone: "green", text: soz.odendi } : { tone: "amber", text: soz.onayliKasadaOdenecek };
}

/** "Gelmedi"nin işaretlendiği ve geri alındığı son dakika: "20:30" (kural src/lib/karaoke/no-show.ts) */
const noShowUntil = (s: KaraokeSessionDTO) => trClock(sessionStart(s) + NO_SHOW_MINUTES * 60_000).time;

/** Sitenin geçerli ama ödemesi alınmamış rezervasyonu: ücret kasada, misafir odaya girmeden alınır */
const unpaid = (s: KaraokeSessionDTO) => s.source === "site" && isLive(s) && s.paymentStatus !== "paid";

const PHASE_BADGE = (soz: typeof karaokeMetin.tr): Record<Phase, { tone: Tone; text: string } | null> => ({
  upcoming: null,
  // Kapatılan saat: durum rozeti "Kapalı" der, ayrıca evre yok (sayaç, alarm yok)
  closed: null,
  noshow: { tone: "amber", text: soz.gelmedi },
  active: { tone: "blue", text: soz.suruyor },
  overtime: { tone: "red", text: soz.sureDoldu },
  done: { tone: "gray", text: soz.bitti },
  cancelled: null,
  held: null,
});

/**
 * Karaoke ekranı (personel ve yönetici): şu an süren oturum(lar) büyük geri sayımla, hızlı sayaç, bugünün listesi,
 * yaklaşan rezervasyonlar ve bu cihazın uyarı ayarları. Bugünün verisi canlı uçtan gelir (sayaçlar sunucu saatiyle
 * sayar); yaklaşan liste sayfayla gelir.
 */
export function KaraokeBoard({
  role,
  upcoming,
  siteAdminBase,
  configured,
  serverNow,
  roomHours,
}: {
  role: Role;
  upcoming: KaraokeSessionDTO[];
  /** Sayfanın çizildiği an (ilk çizimde sunucu ve tarayıcı aynı saati kullansın) */
  serverNow: number;
  /** Yönetici: rezervasyonu sitenin panelinde açan adres (…/admin/mobil/karaoke) */
  siteAdminBase: string | null;
  configured: boolean;
  /** Odanın saatleri (Doluluk › Oda saatleri): "Elle ekle"nin başlangıç ve süre seçenekleri */
  roomHours: RoomHoursProp;
}) {
  const dil = useDil();
  const soz = useMetin(karaokeMetin);
  const live = useLive();
  const prefs = usePrefs(role);
  useWakeLock(prefs.wakeLock);

  // Bugünün ve yarının oturumları canlı veriden (sayaçlar onunla güncel), daha ilerisi sayfanın verisinden
  const sessions = useMemo(() => {
    const fresh = live.data?.karaoke.sessions;
    if (!fresh) return upcoming;
    const windowEnd = Date.parse(`${trClock(liveNow()).date}T00:00:00Z`) - 3 * 3_600_000 + 2 * 86_400_000;
    return [...fresh, ...upcoming.filter((s) => sessionStart(s) >= windowEnd)].sort((a, b) => sessionStart(a) - sessionStart(b) || a.id - b.id);
  }, [live.data, upcoming]);
  // Süren ya da sürecek oturum varken saniyede bir (geri sayım), yoksa yarım dakikada bir; ilk çizimde sayfanın saati
  const clock = useClock(sessions.some(isLive) ? 1000 : 30_000);
  const now = clock || serverNow;
  const today = trClock(now).date;

  // Sayfa açılışındaki arka plan eşitlemesi bitince yeni bir şey varsa gelsin
  useEffect(() => {
    const id = window.setTimeout(() => void refreshLive(), 4000);
    return () => window.clearTimeout(id);
  }, []);

  // Son çekme düştüyse (ping kaçmış olabilir) ekran söyler; panel kopyayı kendisi yeniden dener (src/lib/karaoke/freshness.ts)
  const stale = configured ? karaokeStaleLine(live.data?.karaoke.error, live.data?.karaoke.okAt, now, role, dil) : null;
  const running = sessions.filter((s) => ["active", "overtime"].includes(phase(s, now)));
  // Köşkün kapattığı saat şu an sürüyor: oda boş değil, kapalı (sayaç yok)
  const closedNow = sessions.find((s) => phase(s, now) === "closed" && sessionStart(s) <= now && sessionEnd(s) > now);
  /** Elle ekle penceresi (telefonla gelen rezervasyon, saati kapatma; yönetici ve personel) */
  const [deskOpen, setDeskOpen] = useState(false);
  const todays = sessions.filter((s) => s.date === today || (sessionStart(s) < now && sessionEnd(s) > now - 3_600_000));
  const next = sessions.find((s) => phase(s, now) === "upcoming" && isLive(s));
  const later = sessions.filter((s) => s.date > today);
  // Sayaçların bekleyen silme istekleri (E-15; canlı uçtan): satırda kim istedi, isteyene "İsteği geri çek". Süren
  // sayaçlar: rezervasyon satırının ters çakışma uyarısı ("Oda şu an 22:15'e kadar dolu")
  const rowEnv: RowEnv = { role, meId: live.data?.me.id ?? null, asks: live.data?.karaoke.deleteAsks ?? [], running };

  return (
    <div className="space-y-6">
      {/* Tek kutu (docs/planlar/ux-sade.md U6 / U7): siparişler panelindeki ayrı "bağlantı yok" satırı kalktı; kurulum
          talimatı yalnız yöneticide, geliştirici ayrıntısında. Bağlantı sunucunun ayarı, sayfayla gelir: canlı bölge değil */}
      {!configured ? (
        // yönetici-kapsamı: sube görünüm düzeyi
        role === "admin" ? (
          <Notice
            tone="neutral"
            title={soz.siteBaglantisiKurulmadiRezervasyon}
            text={soz.hizliSayacCalisir}
            action={<NoticeLink href="#baglanti">{soz.baglanti}</NoticeLink>}
            tech={soz.ikiProjeyeLaffogatoNet}
          />
        ) : (
          <Notice tone="neutral" title={soz.siteBagliDegilRezervasyon} text={soz.hizliSayaciKullanin} />
        )
      ) : null}
      {stale ? <Notice tone="warn" risk="bar" live="polite" title={stale} /> : null}

      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4 lg:space-y-6">
          {running.length ? (
            running.map((s) => <RunningCard key={s.id} session={s} now={now} warnMinutes={prefs.warnMinutes} />)
          ) : (
            <Card>
              <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-surface text-ink-mute ring-1 ring-line">
                  {closedNow ? <Lock size={22} aria-hidden="true" /> : <MicVocal size={22} aria-hidden="true" />}
                </span>
                <p className="text-lg font-semibold tracking-tight text-ink">{closedNow ? soz.odaKapali : soz.odaSuAnBos}</p>
                {closedNow ? (
                  <p className="text-sm text-ink-mute">
                    <span className="font-medium text-ink tabular">{timeRange(sessionStart(closedNow), sessionEnd(closedNow))}</span> {bitisik(soz.kapatildi(blockReason(closedNow.note) ? ` · ${blockReason(closedNow.note)}` : ""))}
                  </p>
                ) : null}
                {next ? (
                  <p className="text-sm text-ink-mute">
                    {soz.siradaki} <span className="font-medium text-ink">{dayLabel(next.date, now, dil)} {timeRange(sessionStart(next), sessionEnd(next))}</span>{"\u00a0· "}
                    {nameOf(next)}
                    {next.guests ? bitisik(soz.kisi(next.guests)) : ""}
                    {"\u00a0· "}
                    <span className="tabular">{soz.sonra(durationLabel(Math.round((sessionStart(next) - now) / 60_000), dil))}</span>
                  </p>
                ) : (
                  <p className="text-sm text-ink-mute">{soz.yaklasanRezervasyonYokRezervasyonsuz}</p>
                )}
              </div>
            </Card>
          )}
          <TodayList sessions={todays} now={now} siteAdminBase={siteAdminBase} configured={configured} env={rowEnv} onAdd={() => setDeskOpen(true)} />
          {/* // yönetici-kapsamı: sube görünüm düzeyi */}
          <UpcomingList sessions={later} now={now} siteAdminBase={siteAdminBase} admin={role === "admin"} env={rowEnv} />
        </div>
        <div className="space-y-4 lg:space-y-6">
          <QuickTimer sessions={sessions} now={now} />
          <DeviceAlerts role={role} karaoke />
        </div>
      </div>
      <DeskDialog open={deskOpen} onClose={() => setDeskOpen(false)} sessions={sessions} roomHours={roomHours} nowMs={now} />
    </div>
  );
}

function useSessionActions() {
  const [pending, start] = useActionTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, success?: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error);
      if (success) toast.success(success);
      await refreshLive();
    });
  return { pending, run };
}

/** Satırların ortak bağlamı: kimin baktığı, sayaçların bekleyen silme istekleri (canlı uçtan) ve şu an süren oturumlar */
interface RowEnv {
  role: Role;
  meId: number | null;
  asks: KaraokeDeleteAsk[];
  /** Şu an süren oturumlar (ters çakışma yalnız panelden açılan sayaca bakar: src/lib/karaoke/overlap.ts › roomBusyUntil) */
  running: KaraokeSessionDTO[];
}

function RunningCard({ session: s, now, warnMinutes }: { session: KaraokeSessionDTO; now: number; warnMinutes: number }) {
  const soz = useMetin(karaokeMetin);
  const { pending, run } = useSessionActions();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  /** Uzatma sitedeki bir rezervasyonla ya da kapatılan saatle çakışıyor: personele sorulur, onaylanınca yine de uzatılır */
  const [clash, setClash] = useState<{ minutes: number; title: string; message: string } | null>(null);
  const [extending, startExtend] = useActionTransition();
  const extend = (minutes: number, force = false) =>
    startExtend(async () => {
      const res = await extendKaraokeSession(s.id, minutes, { force });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.conflict) return void setClash({ minutes, title: res.data.conflict.title, message: res.data.conflict.message });
      await refreshLive();
    });
  const start = sessionStart(s);
  const end = sessionEnd(s);
  const p = phase(s, now);
  const left = end - now;
  const progress = Math.min(1, Math.max(0, (now - start) / (end - start)));
  const soon = p === "active" && warnMinutes > 0 && left <= warnMinutes * 60_000;
  // Rezervasyonun ilk 30 dakikasında, süresi uzatılmadıysa (kural sunucuyla aynı)
  const canNoShow = noShowRefusal(s, now) === null;
  return (
    <Card className={cn("overflow-hidden", p === "overtime" && "ring-2 ring-bad")}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-mute">
            <Badge tone={p === "overtime" ? "red" : soon ? "amber" : "blue"} dot>
              {p === "overtime" ? soz.sureDoldu : soon ? soz.azKaldi : soz.suruyor}
            </Badge>
            <span>
              <span className="tabular">{timeRange(start, end)}</span>
              {s.extraMinutes ? `\u00a0${soz.dkUzatildi(s.extraMinutes)}` : null}
            </span>
            {s.desk === "booking" ? <Badge tone="gray">{soz.elle}</Badge> : null}
          </p>
          <h2 className="mt-1.5 text-xl font-semibold tracking-tight break-words text-ink">
            {nameOf(s)}
            {s.guests ? (
              <span className="ml-2 inline-flex items-center gap-1 text-base font-normal text-ink-mute">
                <Users size={16} aria-hidden="true" /> {soz.kisi2(s.guests)}
              </span>
            ) : null}
          </h2>
          {s.note ? <p className="mt-1 text-sm break-words text-ink-mute">{soz.not(s.note)}</p> : null}
          {/* Sitede ödenmemiş oturum sürüyor: ücret önden, kasada alınır. Panel kasadaki tahsilatı bilmez; söz bu yüzden koşullu */}
          {unpaid(s) ? <Notice tone="warn" size="sm" risk="para" className="mt-2" title={soz.odemesiKasadaUcretAlinmadiysa} /> : null}
        </div>
        <div className="text-right">
          <p className="text-[13px] text-ink-mute">{p === "overtime" ? soz.bitistenBuYana : soz.kalanSure}</p>
          <p className={cn("text-5xl leading-none font-semibold tracking-tight tabular sm:text-6xl", p === "overtime" ? "text-bad" : soon ? "text-warn" : "text-ink")} aria-live="off">
            {p === "overtime" ? `+${countdown(now - end)}` : countdown(left)}
          </p>
        </div>
      </div>
      <div className="px-5 pt-4">
        <div className="h-2.5 overflow-hidden rounded-full bg-surface ring-1 ring-line" role="progressbar" aria-label={soz.gecenSure} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <div className={cn("h-full rounded-full transition-[width] duration-1000 ease-linear", p === "overtime" ? "bg-bad" : soon ? "bg-warn" : "bg-ink")} style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2 px-5 pt-4 pb-5">
        <Button variant="secondary" disabled={pending || extending} onClick={() => extend(15)}>
          <Plus size={15} /> {soz.n15Dk}
        </Button>
        <Button variant="secondary" disabled={pending || extending} onClick={() => extend(30)}>
          <Plus size={15} /> {soz.n30Dk}
        </Button>
        {canNoShow ? (
          <Button variant="ghost" disabled={pending || extending} onClick={() => setConfirmNoShow(true)} className="ml-auto">
            <UserX size={15} aria-hidden="true" /> {soz.gelmedi}
          </Button>
        ) : null}
        {p === "overtime" ? (
          <Button disabled={pending} onClick={() => run(() => endKaraokeSession(s.id), soz.alarmSusturuldu)} className={canNoShow ? undefined : "ml-auto"}>
            {soz.haberVerdim}
          </Button>
        ) : (
          <Button variant="ghost" disabled={pending} onClick={() => setConfirmEnd(true)} className={canNoShow ? undefined : "ml-auto"}>
            <Square size={14} /> {soz.erkenBitir}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        onConfirm={() => {
          setConfirmEnd(false);
          run(() => endKaraokeSession(s.id), soz.bitirildi(nameOf(s)));
        }}
        title={soz.simdiBitirilsinMi(nameOf(s))}
        description={soz.sayacDururAlarmCalmaz}
        confirmLabel={soz.bitir}
        tone="primary"
      />
      <ConfirmDialog
        open={confirmNoShow}
        onClose={() => setConfirmNoShow(false)}
        onConfirm={() => {
          setConfirmNoShow(false);
          run(() => markKaraokeNoShow(s.id), soz.gelmediIsaretlendi);
        }}
        title={soz.gelmediIsaretlensinMi(nameOf(s))}
        description={soz.gelmediAciklamasi(noShowUntil(s))}
        confirmLabel={soz.gelmediIsaretle}
        tone="primary"
      />
      <ConfirmDialog
        open={clash !== null}
        onClose={() => setClash(null)}
        onConfirm={() => {
          const c = clash;
          setClash(null);
          if (c) extend(c.minutes, true);
        }}
        title={clash?.title ?? soz.sitedeRezervasyonVar}
        description={clash?.message}
        confirmLabel={soz.yineDeUzat}
        tone="primary"
      />
    </Card>
  );
}

function QuickTimer({ sessions, now }: { sessions: KaraokeSessionDTO[]; now: number }) {
  const dil = useDil();
  const soz = useMetin(karaokeMetin);
  const [minutes, setMinutes] = useState<number>(60);
  const [custom, setCustom] = useState("");
  const [label, setLabel] = useState("");
  const [guests, setGuests] = useState("");
  const [pending, start] = useActionTransition();
  /** Sunucunun sorduğu çakışma (sitede o saatte rezervasyon ya da kapatılan saat var): onaylanınca yine de başlatılır */
  const [ask, setAsk] = useState<{ title: string; message: string } | null>(null);
  const chosen = custom ? Number(custom.replace(",", ".")) : minutes;
  const valid = Number.isFinite(chosen) && chosen >= 5 && chosen <= 720;
  const endsAt = now + (valid ? chosen : 0) * 60_000;
  // Sunucunun kuralıyla aynı (src/lib/karaoke/overlap.ts): yazarken uyarı, başlatırken sunucu ayrıca sorar
  const clash = valid ? overlapText(siteOverlaps({ start: now, end: endsAt }, sessions), now, dil) : null;

  function submit(force = false) {
    if (!valid) return void toast.error(soz.sure5DakikaIle); // uyari-kodsuz: form
    start(async () => {
      const res = await startKaraokeTimer({ minutes: Math.round(chosen), label: label.trim() || null, guests: guests ? Number(guests) : null, force });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.conflict) return void setAsk({ title: res.data.conflict.title, message: res.data.conflict.message });
      startedOnThisDevice(res.data.id);
      toast.success(soz.sayacBasladi(durationLabel(Math.round(chosen), dil)), { description: soz.bitisSureDoluncaAlarm(trClock(endsAt).time) });
      setLabel("");
      setGuests("");
      setCustom("");
      await refreshLive();
    });
  }

  return (
    <Card>
      <CardHeader icon={<Timer />} title={soz.hizliSayac} description={soz.rezervasyonsuzGelenGrupIcin} />
      <div className="space-y-3 px-5 pb-5">
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={soz.sure}>
          {PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={!custom && minutes === m}
              onClick={() => {
                setMinutes(m);
                setCustom("");
              }}
              className={cn(
                "flex h-12 cursor-pointer flex-col items-center justify-center rounded-full text-sm font-semibold ring-1 transition-colors ring-inset",
                !custom && minutes === m ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink ring-line-strong hover:ring-ink/30",
              )}
            >
              {m < 60 ? soz.dk(m) : m % 60 ? soz.n5Sa(Math.floor(m / 60)) : soz.sa(m / 60)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={soz.ozelSureDk} htmlFor="ks-ozel">
            <Input id="ks-ozel" inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d]/g, ""))} placeholder={soz.or45} />
          </Field>
          <Field label={soz.kisi3} htmlFor="ks-kisi">
            <Input id="ks-kisi" inputMode="numeric" value={guests} onChange={(e) => setGuests(e.target.value.replace(/[^\d]/g, "").slice(0, 3))} placeholder={soz.istegeBagli} />
          </Field>
        </div>
        <Field label={soz.adYaDaNot} htmlFor="ks-ad">
          <Input id="ks-ad" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={soz.orMehmetDogumGunu} />
        </Field>
        {clash ? (
          <Notice tone="warn" size="sm" title={soz.sayacinBitisi(clash, trClock(endsAt).time)} />
        ) : null}
        <Button onClick={() => submit()} disabled={pending || !valid} className="w-full" size="lg">
          <Hourglass size={16} /> {pending ? soz.baslatiliyor : valid ? soz.baslat(durationLabel(Math.round(chosen), dil)) : soz.sureSecin}
        </Button>
      </div>
      <ConfirmDialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          submit(true);
        }}
        title={ask?.title ?? soz.sitedeRezervasyonVar}
        description={ask?.message}
        confirmLabel={soz.yineDeBaslat}
        tone="primary"
      />
    </Card>
  );
}

/**
 * Silme (E-15): yönetici panel sayacını doğrudan siler; personel açılışından sonraki ilk 10 dakikada doğrudan, sonra
 * nedenini yazıp silinmesini ister (Onaylar › Karaoke). Kural sunucuyla aynı (src/lib/karaoke/timer-requests.ts); saat
 * sunucunun. Bekleyen istek satırda görünür; isteyen geri çekebilir.
 */
function SessionRow({ s, now, siteAdminBase, showDay = false, env }: { s: KaraokeSessionDTO; now: number; siteAdminBase: string | null; showDay?: boolean; env: RowEnv }) {
  const dil = useDil();
  const soz = useMetin(karaokeMetin);
  // Uzun rozet ("Onaylı · kasada ödenecek", hesap adıyla silme isteği): dar ekranda satırı taşırmaz, etiketin içinde alta iner;
  // durum noktası ezilmez
  const sarar = "whitespace-normal [&>span]:shrink-0";
  const { pending: rowPending, run } = useSessionActions();
  const [deletePending, startAction] = useActionTransition();
  const pending = rowPending || deletePending;
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Elle satırı kaldırma onayı (saatler sitede yeniden açılır) */
  const [confirmRemove, setConfirmRemove] = useState(false);
  /** "Gelmedi" geri alınırken odada başka oturum sürüyor (sunucu sorar, onaylanınca yine de geri alınır) */
  const [undoClash, setUndoClash] = useState<{ title: string; message: string } | null>(null);
  /** Silme isteğinin penceresi: açılınca istemci anahtarı üretilir (çift dokunuş ikinci istek açmaz) */
  const [askKey, setAskKey] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  // yönetici-kapsamı: sube görünüm düzeyi
  const admin = env.role === "admin";
  const deleteMode = karaokeDeleteMode(s, admin ? "admin" : "staff", now);
  const asks = env.asks.filter((a) => a.sessionId === s.id);
  const mine = asks.find((a) => a.byId !== null && a.byId === env.meId);
  const openAsk = () => {
    setReason("");
    setAskKey(crypto.randomUUID());
  };
  function remove() {
    startAction(async () => {
      const res = await deleteKaraokeTimer(s.id);
      if (!res.ok) return void toast.error(res.error);
      // Pencere açıkken 10 dakika doldu: sayaç silinmedi, neden sorulur
      if (!res.data.deleted) return void (toast.info(cozHata(KARAOKE_REQUEST_TEXT.askOnly, dil)), openAsk());
      toast.success(soz.sayacSilindi);
      await refreshLive();
    });
  }
  function ask() {
    const key = askKey;
    if (!key) return;
    if (reason.trim().length < 3) return void (toast.error(cozHata(KARAOKE_REQUEST_TEXT.messageShort, dil)), document.getElementById(`ks-sil-neden-${s.id}`)?.focus()); // uyari-kodsuz: form
    startAction(async () => {
      const res = await requestKaraokeTimerDelete({ id: s.id, message: reason.trim(), clientKey: key });
      if (!res.ok) return void toast.error(res.error);
      toast.success(soz.silmeIstegiYoneticiyeGonderildi, { description: soz.onaylananaKadarSayacListede });
      setAskKey(null);
      setReason("");
      await refreshLive();
    });
  }
  /** Elle satırı kaldırır: yönetici her zaman, personel yazıldıktan sonraki ilk 10 dakikada (kural sunucuyla aynı) */
  function removeDesk() {
    startAction(async () => {
      // "İptal edildi" zili bu cihazda ikinci kez çalmasın (kaldıran sonucu görür); kaldırılmazsa işaret geri alınır
      if (s.externalId) removedOnThisDevice(s.externalId);
      const res = await removeDeskKaraoke(s.id);
      if (!res.ok) {
        if (s.externalId) removedOnThisDevice(s.externalId, false);
        return void toast.error(res.error);
      }
      const r = res.data;
      toast.success(r.kind === "block" ? soz.saatlerAcildi(r.when) : soz.rezervasyonKaldirildi(r.when), {
        description: r.already ? soz.sitedeZatenKaldirilmisti : soz.saatlerSitedeUygulamadaVe,
      });
      await refreshLive();
    });
  }
  function undoNoShow(force = false) {
    startAction(async () => {
      const res = await undoKaraokeNoShow(s.id, { force });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.conflict) return setUndoClash(res.data.conflict);
      toast.success(soz.gelmediGeriAlindi);
      await refreshLive();
    });
  }
  function withdraw(requestId: number) {
    startAction(async () => {
      const res = await withdrawStaffRequest(requestId);
      if (!res.ok) return void toast.error(res.error);
      toast.success(soz.istekGeriCekildi);
      await refreshLive();
    });
  }
  const p = phase(s, now);
  const status = statusBadge(s, dil);
  const phaseBadge = PHASE_BADGE(soz)[p];
  const start = sessionStart(s);
  const end = sessionEnd(s);
  const block = isBlock(s);
  const blockWhy = block ? blockReason(s.note) : null;
  // Elle satır: kaldırma düğmesi kuralın izin verdiği kişiye (personelde ilk 10 dakika; sonrası yönetici)
  // yönetici-kapsamı: sube görünüm düzeyi
  const canRemove = Boolean(s.desk) && s.status !== "cancelled" && deskRemoveRefusal(s, adminLevel(env.role), now) === null;
  // "Gelmedi"yi geri almak: personel ilk 30 dakikada, yönetici rezervasyonun bitişine kadar (kural sunucuyla aynı)
  // yönetici-kapsamı: sube görünüm düzeyi
  const canUndoNoShow = p === "noshow" && noShowUndoRefusal(s, adminLevel(env.role), now) === null;
  // Ters çakışma: sitedeki rezervasyon şu an süren rezervasyonsuz sayaçla kesişiyor (oda o saate kadar dolu; ad yok)
  const busyUntil = roomBusyUntil(s, env.running, now);
  // Rozetlerin yanındaki söz
  const ekler = [
    p === "upcoming" && isLive(s) && start - now < 6 * 3_600_000 ? soz.sonra2(durationLabel(Math.round((start - now) / 60_000), dil)) : null,
    // Tutar yalnız yöneticiye (sunucu personele göndermez; savunma: depoda başka oturumun verisi kalsa da çizilmez)
    admin && s.totalMinor ? `${ortakBicim(dil).num(s.totalMinor / 100, 2)}\u00a0₺` : null,
    p === "done" ? s.endedBy : null,
    // Gelmedi: kim ve ne zaman
    ...(p === "noshow" && s.noShowAt ? [trClock(Date.parse(s.noShowAt)).time, s.noShowBy] : []),
  ].filter(Boolean);
  return (
    <li className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 px-5 py-3", (p === "cancelled" || p === "held") && "opacity-60")}>
      <div className="w-[7.5rem] shrink-0 pt-0.5 text-sm font-semibold text-ink tabular">
        {showDay ? <span className="block text-xs font-normal text-ink-mute">{dayLabel(s.date, now, dil)}</span> : null}
        {timeRange(start, end)}
      </div>
      {/* Ad en az 7rem: geniş düğme sığmazsa (telefonda "Silinmesini iste", "İsteği geri çek") alt satıra iner, ad harf harf kırılmaz */}
      <div className="min-w-0 grow basis-28">
        {block ? (
          // Kapatılan saat rezervasyon değil: "Kapalı · 14:00–17:00" ve nedeni (yalnız panellerde)
          <p className={cn("font-medium break-words text-ink", p === "cancelled" && "line-through")}>
            {soz.kapali2} <span className="tabular">{timeRange(start, end)}</span>
            {blockWhy ? <span className="ml-1.5 text-[13px] font-normal text-ink-mute">· {blockWhy}</span> : null}
          </p>
        ) : (
          <p className={cn("font-medium break-words text-ink", p === "cancelled" && "line-through")}>
            {nameOf(s)}
            {s.guests ? <GuestCount guests={s.guests} className="text-[13px] font-normal" /> : null}
          </p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-1.5">
          <Badge tone={status.tone} dot className={sarar}>
            {bitisik(status.text)}
          </Badge>
          {/* Köşkte elle alınan rezervasyon: telefonla ya da kasada (ödemesi köşkte) */}
          {s.desk === "booking" ? <Badge tone="gray">{soz.elle}</Badge> : null}
          {phaseBadge ? <Badge tone={phaseBadge.tone}>{phaseBadge.text}</Badge> : null}
          {/* Misafire bir gün kala gidecek / gitmiş hatırlatma e-postası (elle eklenirken e-posta yazıldıysa) */}
          {s.reminder && p !== "cancelled" ? (
            <Badge tone="gray" className={sarar}>
              <Mail size={12} className="shrink-0" aria-hidden="true" /> {bitisik(reminderBadge(s.reminder, now, dil))}
            </Badge>
          ) : null}
          {/* Satır bölününce ayraç önceki satırın sonunda kalır, yeni satır "·" ile başlamaz */}
          {ekler.length ? <span className="text-xs text-ink-mute tabular">{ekler.join("\u00a0· ")}</span> : null}
          {asks.map((a) =>
            admin ? (
              <Link key={a.requestId} href={`/panel/onaylar#istek-${a.requestId}`} className="rounded-full pointer-coarse:py-2" title={soz.onaylarDaKararVerin}>
                <Badge tone="amber" className={sarar}>{soz.silinmesiniIstedi(a.by)}</Badge>
              </Link>
            ) : (
              <Badge key={a.requestId} tone="amber" className={sarar}>
                {a === mine ? cozHata(KARAOKE_REQUEST_TEXT.pending, dil) : soz.silinmesiniIstedi(a.by)}
              </Badge>
            ),
          )}
        </p>
        {s.note && !block ? <p className="mt-1 text-[13px] break-words text-ink-mute">{soz.not(s.note)}</p> : null}
        {busyUntil !== null ? <Notice tone="warn" size="sm" risk="bar" className="mt-2" title={roomBusyText(busyUntil, dil)} /> : null}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {canRemove ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirmRemove(true)} className="min-h-11 sm:min-h-8" aria-label={block ? soz.kapatilanSaatleriKaldir(timeRange(start, end)) : soz.rezervasyonunuKaldir(nameOf(s))}>
            <X size={14} aria-hidden="true" /> {soz.kaldir}
          </Button>
        ) : null}
        {p === "done" && s.endedAt && !reopenRefusal(s, now) ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => reopenKaraokeSession(s.id), soz.sayacYenidenAcildi)}>
            <RotateCcw size={14} /> {soz.geriAc}
          </Button>
        ) : null}
        {canUndoNoShow ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => undoNoShow()} className="min-h-11 sm:min-h-8" aria-label={soz.gelmediyiGeriAl(nameOf(s))}>
            <Undo2 size={14} aria-hidden="true" /> {soz.geriAl}
          </Button>
        ) : null}
        {siteAdminBase && s.externalId ? (
          <a
            href={`${siteAdminBase}/${encodeURIComponent(s.externalId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex size-8 items-center justify-center rounded-full bg-surface text-ink-mute ring-1 ring-line ring-inset hover:text-ink pointer-coarse:size-11"
            aria-label={soz.rezervasyonunuSiteninPanelindeAc(nameOf(s))}
            title={soz.siteninPanelindeAcOnay}
          >
            <ExternalLink size={14} />
          </a>
        ) : null}
        {mine ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => withdraw(mine.requestId)} className="min-h-11 sm:min-h-8">
            <Undo2 size={14} /> {cozHata(KARAOKE_REQUEST_TEXT.withdraw, dil)}
          </Button>
        ) : deleteMode === "direct" ? (
          <IconButton label={soz.sayaciniSil(nameOf(s))} tone="danger" disabled={pending} onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} />
          </IconButton>
        ) : deleteMode === "request" && !asks.length ? (
          <Button variant="secondary" size="sm" disabled={pending} onClick={openAsk} className="min-h-11 sm:min-h-8">
            {cozHata(KARAOKE_REQUEST_TEXT.deleteAsk, dil)}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={undoClash !== null}
        onClose={() => setUndoClash(null)}
        onConfirm={() => {
          setUndoClash(null);
          undoNoShow(true);
        }}
        title={undoClash?.title ?? soz.gelmedi}
        description={undoClash?.message}
        confirmLabel={soz.yineDeGeriAl}
        tone="primary"
      />
      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => {
          setConfirmRemove(false);
          removeDesk();
        }}
        title={block ? soz.yenidenAcilsinMi(dayLabel(s.date, now, dil), timeRange(start, end)) : soz.rezervasyonuKaldirilsinMi(nameOf(s))}
        description={
          block
            ? soz.saatlerSitedeUygulamadaVeKasada
            : soz.saatlerSitedeUygulamadaVeKasadaYeniden
        }
        confirmLabel={block ? soz.saatleriAc : soz.kaldir}
      />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          remove();
        }}
        title={soz.sayaciSilinsinMi(nameOf(s))}
        description={
          admin
            ? soz.yanlisAcilanSayacIcin
            : soz.yanlisAcilanSayacIcinAcilisindan(KARAOKE_DELETE_FREE_MINUTES)
        }
      />
      <Dialog
        open={askKey !== null}
        onClose={() => setAskKey(null)}
        title={soz.sayacininSilinmesiniIsteyin(nameOf(s))}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAskKey(null)} disabled={pending} className="max-sm:bg-panel">
              {soz.vazgec}
            </Button>
            <Button variant="danger" onClick={ask} disabled={pending}>
              {pending ? soz.gonderiliyor : cozHata(KARAOKE_REQUEST_TEXT.deleteAsk, dil)}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">
            {soz.sayacinAcilisindanDakikaGecti(KARAOKE_DELETE_FREE_MINUTES)}
          </p>
          <Field label={cozHata(KARAOKE_REQUEST_TEXT.reasonLabel, dil)} htmlFor={`ks-sil-neden-${s.id}`} hint={soz.zorunlu}>
            <Textarea id={`ks-sil-neden-${s.id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder={soz.orYanlisliklaIkiKez} />
          </Field>
        </div>
      </Dialog>
    </li>
  );
}

function TodayList({
  sessions,
  now,
  siteAdminBase,
  configured,
  env,
  onAdd,
}: {
  sessions: KaraokeSessionDTO[];
  now: number;
  siteAdminBase: string | null;
  configured: boolean;
  env: RowEnv;
  /** "Elle ekle" penceresini açar */
  onAdd: () => void;
}) {
  const soz = useMetin(karaokeMetin);
  const [pending, start] = useActionTransition();
  function sync() {
    start(async () => {
      const res = await syncKaraokeNow();
      if (!res.ok) return void toast.error(res.error);
      const r = res.data;
      toast.success(soz.laffogatoNetIleEsitlendi, { description: r.status === "ok" ? soz.yeniGuncellenenKaldirilan(r.created, r.updated, r.removed, r.skipped ? soz.okunamayanSatirAtlandiSilinmedi(r.skipped) : "") : soz.degisiklikYok });
      await refreshLive();
    });
  }
  return (
    <Card>
      <CardHeader
        icon={<CalendarClock />}
        title={soz.bugun}
        description={sessions.length ? soz.oturum(sessions.filter(isLive).length) : undefined}
        actions={
          configured ? (
            <>
              {/* Telefonla gelen rezervasyon ya da saati kapatma: sitenin takvimine yazılır (yönetici ve personel) */}
              <Button variant="primary" size="sm" onClick={onAdd}>
                <CalendarPlus size={14} aria-hidden="true" /> {soz.elleEkle}
              </Button>
              <Button variant="secondary" size="sm" onClick={sync} disabled={pending}>
                <RefreshCw size={14} className={cn(pending && "animate-spin")} /> {pending ? soz.esitleniyor : soz.esitle}
              </Button>
            </>
          ) : undefined
        }
      />
      {sessions.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {sessions.map((s) => (
            <SessionRow key={s.id} s={s} now={now} siteAdminBase={siteAdminBase} env={env} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<MicVocal />}
          title={soz.bugunKaraokeYok}
          description={configured ? soz.sitedeRezervasyonYapilincaBurada : soz.sitedeRezervasyonYapilincaBuradaGorunur}
        />
      )}
    </Card>
  );
}

function UpcomingList({ sessions, now, siteAdminBase, admin, env }: { sessions: KaraokeSessionDTO[]; now: number; siteAdminBase: string | null; admin: boolean; env: RowEnv }) {
  const soz = useMetin(karaokeMetin);
  if (!sessions.length) return null;
  // Kapatılan saat rezervasyon sayılmaz (satırı yine listede: "Kapalı · 14:00–17:00")
  const live = sessions.filter(isLive);
  return (
    <Card>
      <CardHeader
        icon={<CalendarClock />}
        title={soz.yaklasanRezervasyonlar}
        description={soz.rezervasyon(admin ? soz.onumuzdeki45Gun : soz.onumuzdeki7Gun, live.length)}
      />
      <ul className="divide-y divide-line border-t border-line">
        {sessions.map((s) => (
          <SessionRow key={s.id} s={s} now={now} siteAdminBase={siteAdminBase} showDay env={env} />
        ))}
      </ul>
    </Card>
  );
}
