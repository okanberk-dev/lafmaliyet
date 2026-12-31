"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { kapanisPenceresi, type KapanisPenceresi, type OnKontrolDurumu } from "@/lib/kapanis-oncesi";
import { kapanisOncesiMetin } from "@/lib/kapanis-oncesi-metin";
import { closePeriod, decideHeldRecord, reopenPeriod } from "@/server/actions/closed-period";
import { periodPrecheck } from "@/server/actions/period-precheck";

import { TASK_STYLE, taskLabel } from "../task-style";
import { donemMetin } from "./donem-metin";

export interface ClosedRow {
  month: string;
  title: string;
  at: string;
  by: string;
  /** Bugünkü sağlama (son 12 kapanış); eskisinde null */
  check: string | null;
  /** Kapanıştan sonra değiştiyse tek cümle */
  drift: string | null;
}

export interface HeldRow {
  kind: "invoice" | "expense";
  id: number;
  date: string;
  month: string;
  monthTitle: string;
  title: string;
  detail: string | null;
  amount: number;
  createdAt: string;
  source: string | null;
  /** Yabancı para birimli şubenin kaydında şubenin adı ve kendi parasıyla yazılmış tutarı; yoksa Türk lirası */
  sube?: string;
  tutar?: string;
}

/**
 * Ön kontrolün istemcideki süresi: sunucu şube başına en çok 8 sn bekler (src/server/actions/period-precheck.ts); istek
 * takılırsa pencere "Açık işler okunamadı" der, onay düğmesi açılır
 */
const PRECHECK_WAIT_MS = 15_000;

/** Seçilen ayı sunucudan kontrol eder; düşer ya da süresi dolarsa "okunamadı" */
async function readPrecheck(month: string): Promise<OnKontrolDurumu> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PRECHECK_WAIT_MS);
  });
  const r = await Promise.race([periodPrecheck(month).catch(() => null), timeout]).finally(() => clearTimeout(timer));
  return r && r.ok ? { durum: "okundu", sonuc: r.data } : { durum: "okunamadi" };
}

/**
 * "Ayı kapat" penceresinin ön kontrol bölümü (src/lib/kapanis-oncesi.ts kapanisPenceresi): okunurken tek satır, açık
 * iş varsa "Kapatmadan önce" listesi şube şube (ilgili ekranın bağlantısıyla; bağlantı pencereyi kapatır), okunamadıysa
 * not. Sabit açıklamanın altında
 */
function PrecheckView({ v, onLeave }: { v: KapanisPenceresi; onLeave: () => void }) {
  const dil = useDil();
  return (
    <div className="mt-3 space-y-3">
      {v.durumSatiri ? (
        <p role="status" className="flex items-center gap-2 text-ink-soft">
          <LoaderCircle size={14} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {v.durumSatiri}
        </p>
      ) : null}
      {v.baslik ? (
        <div className="space-y-2">
          <Notice tone="warn" size="sm" live="polite" title={v.baslik} text={v.metin} />
          {v.gruplar.map((g) => (
            <section key={g.ad} aria-label={g.ad}>
              <h3 className="font-semibold text-ink">{g.ad}</h3>
              <ul className="divide-y divide-line-strong/70">
                {g.satirlar.map((s) => {
                  const durum = s.sorun ? "warn" : "todo";
                  return (
                    <li key={`${s.subeId ?? "genel"}-${s.key}`} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5">
                      <div className="min-w-0 flex-1 py-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium text-ink">{s.baslik}</span>
                          <Badge tone={TASK_STYLE[durum].tone}>{taskLabel(durum, dil)}</Badge>
                        </p>
                        <p className="mt-0.5 text-pretty">{s.aciklama}</p>
                      </div>
                      <Link href={s.href} onClick={onLeave} className="inline-flex min-h-11 items-center font-medium whitespace-nowrap text-ink underline underline-offset-2">
                        {s.eylem}
                        <span className="sr-only"> ({g.ad})</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
      {v.okunamadi ? <Notice tone="neutral" size="sm" live="polite" title={v.okunamadi} text={v.okunamadiMetni} /> : null}
    </div>
  );
}

/**
 * Dönem kapanışının istemci kısmı: kapalı döneme düşen kayıtların kararı, ay kapatma (onaylı; pencere açılınca seçilen
 * ayın açık işleri okunur, kapanışı engellemez) ve yeniden açma (gerekçeyle). Her eylemden sonra sayfa sunucudan
 * yenilenir (refresh).
 */
export function ClosedPeriodPanel({ closed, closable, heldText, held }: { closed: ClosedRow[]; closable: { month: string; title: string }[]; heldText: string | null; held: HeldRow[] }) {
  const m = useMetin(donemMetin);
  const { aciklama: KAPANIS_ACIKLAMASI, ayiKapat } = useMetin(kapanisOncesiMetin);
  const dil = useDil();
  const { tarih, money } = useBicim();
  const [pending, start] = useActionTransition();
  const [month, setMonth] = useState(closable[0]?.month ?? "");
  const [confirmClose, setConfirmClose] = useState(false);
  const [check, setCheck] = useState<OnKontrolDurumu>({ durum: "okunuyor" });
  // Pencere kapanıp yeniden açılınca (ya da başka ay seçilince) eski okumanın sonucu yazılmaz
  const checkId = useRef(0);
  const [reopen, setReopen] = useState<ClosedRow | null>(null);
  const [reason, setReason] = useState("");
  const [accept, setAccept] = useState<HeldRow | null>(null);
  const picked = closable.find((c) => c.month === month) ?? null;
  const view = kapanisPenceresi(check, dil);
  const extra = view.durumSatiri !== null || view.baslik !== null || view.okunamadi !== null;

  /** "Ayı kapat": pencere açılır, seçilen ayın açık işleri okunur */
  function askClose() {
    if (!picked) return;
    const id = ++checkId.current;
    setCheck({ durum: "okunuyor" });
    setConfirmClose(true);
    void readPrecheck(picked.month).then((d) => {
      if (checkId.current === id) setCheck(d);
    });
  }

  function cancelClose() {
    checkId.current++;
    setConfirmClose(false);
  }

  function doClose() {
    if (!picked) return;
    start(async () => {
      const r = await closePeriod(picked.month);
      checkId.current++;
      setConfirmClose(false);
      if (!r.ok) return void toast.error(r.error);
      toast.success(m.kapatildi(picked.title), { description: m.kapanistaKayitli(r.data.invoices, r.data.expenses) });
    });
  }

  function doReopen() {
    if (!reopen) return;
    const row = reopen;
    start(async () => {
      const r = await reopenPeriod(row.month, reason);
      if (!r.ok) return void toast.error(r.error);
      setReopen(null);
      setReason("");
      toast.success(m.acildi(row.title), { description: m.bekleyenlerGirdi });
    });
  }

  function decide(row: HeldRow, decision: "move" | "accept") {
    start(async () => {
      const r = await decideHeldRecord({ kind: row.kind, id: row.id, decision });
      setAccept(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(decision === "move" ? m.tarihindeSayilacak(tarih(r.data.periodDate)) : m.rakaminaIslendi(row.monthTitle));
    });
  }

  return (
    <div className="space-y-4">
      {heldText ? (
        <div className="space-y-2">
          <Notice tone="warn" title={m.dusenler} text={m.dusenlerMetni(heldText)} />
          <ul className="divide-y divide-line-strong/70 rounded-card bg-surface px-4 ring-1 ring-line">
            {held.map((h) => (
              <li key={`${h.kind}-${h.id}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
                    <Badge tone={h.kind === "invoice" ? "coffee" : "gray"}>{h.kind === "invoice" ? m.fatura : m.harcama}</Badge>
                    <span className="font-medium">{h.title}</span>
                    {h.detail ? <span className="text-ink-mute">{h.detail}</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-mute tabular">
                    {h.sube ? `${h.sube} · ` : null}
                    {m.ayKapali(tarih(h.date), h.monthTitle)} · {h.tutar ?? money(h.amount)} · {h.source === "parasut" ? m.parasutten(h.createdAt) : m.eklendi(h.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => decide(h, "move")} disabled={pending}>
                    {m.buAyaAl}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setAccept(h)} disabled={pending}>
                    {m.kapaliAyaIsle}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <Field label={m.kapatilacakAy} htmlFor="donem-ay" className="w-48">
          <Select id="donem-ay" value={month} onChange={(e) => setMonth(e.target.value)} disabled={!closable.length}>
            {closable.length ? (
              closable.map((c) => (
                <option key={c.month} value={c.month}>
                  {c.title}
                </option>
              ))
            ) : (
              <option value="">{m.kapatilacakAyYok}</option>
            )}
          </Select>
        </Field>
        <Button onClick={askClose} disabled={pending || !picked}>
          {ayiKapat}
        </Button>
      </div>

      {closed.length ? (
        <ul className="divide-y divide-line-strong/70 rounded-card bg-surface px-4 ring-1 ring-line">
          {closed.map((c) => (
            <li key={c.month} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="flex flex-wrap items-center gap-2 text-ink">
                  <span className="font-medium">{c.title}</span>
                  <Badge tone="gray" dot>
                    {m.kapali}
                  </Badge>
                  <span className="text-xs text-ink-mute">
                    {c.by} · {c.at}
                  </span>
                </p>
                <Button size="sm" variant="ghost" onClick={() => setReopen(c)} disabled={pending}>
                  {m.yenidenAc}
                </Button>
              </div>
              {c.check ? <p className="text-xs text-ink-mute tabular">{m.bugun(c.check)}</p> : null}
              {c.drift ? <Notice tone="warn" size="sm" title={c.drift} text={m.farkNedeni} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card bg-surface px-4 py-3 text-sm text-ink-mute">{m.bos}</p>
      )}

      <ConfirmDialog
        open={confirmClose}
        onClose={cancelClose}
        onConfirm={doClose}
        pending={pending}
        confirmDisabled={view.bekle}
        tone="primary"
        confirmLabel={view.onay}
        title={picked ? m.kapatilsinMi(picked.title) : m.ayKapatilsinMi}
        description={
          extra ? (
            <>
              {KAPANIS_ACIKLAMASI}
              <PrecheckView v={view} onLeave={cancelClose} />
            </>
          ) : (
            KAPANIS_ACIKLAMASI
          )
        }
      />
      <ConfirmDialog
        open={accept !== null}
        onClose={() => setAccept(null)}
        onConfirm={() => accept && decide(accept, "accept")}
        pending={pending}
        tone="primary"
        confirmLabel={m.kapaliAyaIsle}
        title={accept ? m.rakamiDegissinMi(accept.monthTitle) : m.kapaliAyaIslensinMi}
        description={accept ? m.islemeMetni(accept.title, accept.tutar ?? money(accept.amount), accept.monthTitle) : undefined}
      />
      <Dialog
        open={reopen !== null}
        onClose={() => setReopen(null)}
        title={reopen ? m.acilsinMi(reopen.title) : m.donemAcilsinMi}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReopen(null)} disabled={pending}>
              {m.vazgec}
            </Button>
            <Button variant="danger" onClick={doReopen} disabled={pending || reason.trim().length < 3}>
              {pending ? m.bekleyin : m.yenidenAc}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-mute">
          <p>{m.acmaMetni}</p>
          <Field label={m.gerekce} htmlFor="donem-gerekce">
            <Textarea id="donem-gerekce" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={m.gerekceOrnegi} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
