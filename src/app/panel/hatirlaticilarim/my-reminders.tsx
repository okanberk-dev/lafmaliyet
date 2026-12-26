"use client";

import { AlarmClock, BellRing, Check, ChevronDown, Clock, MoreHorizontal, Pencil, Plus, Repeat, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { hatirlaticiMetin } from "@/app/panel/hatirlaticilarim/hatirlatici-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useIsYeri } from "@/components/panel/is-yeri";
import { DeviceAlerts } from "@/components/panel/live/device-alerts";
import { refreshLive } from "@/components/panel/live/store";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Fab } from "@/components/ui/fab";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import type { Role } from "@/lib/constants";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { addDays, todayTR } from "@/lib/reminders";
import { dueGroups, dueGroup, isTime, userRepeats, userSounds, userRepeatLabel, whenLabel, type UserRepeat, type UserSound } from "@/lib/user-reminders";
import { cn } from "@/lib/utils";
import { completeUserReminder, deleteUserReminder, postponeUserReminder, restoreUserReminder, saveUserReminder } from "@/server/actions/user-reminders";
import type { UserReminderDTO } from "@/server/data/user-reminders";

/**
 * Kişisel hatırlatıcılar: üstte hızlı ekleme (başlık + isteğe bağlı saat), altta gruplar (Gecikti, Bugün, Yarın, Bu
 * hafta, Daha sonra). Tamamlandı / ertele bildirimdeki "Geri al" ile geri alınır; tamamlanan tek seferlikler iki
 * hafta altta durur. Saatli hatırlatma panel açıkken saatinde çalar (uyarı motoru, src/components/panel/live).
 */
export function MyReminders({ role, open, done, people }: { role: Role; open: UserReminderDTO[]; done: UserReminderDTO[]; people: { id: number; name: string }[] }) {
  const m = useMetin(hatirlaticiMetin);
  // Örnekler mağazada kafeye özgü sözle yazılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const dil = useDil();
  const [now, setNow] = useState(() => new Date());
  const [editing, setEditing] = useState<UserReminderDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<UserReminderDTO | null>(null);
  const [pending, start] = useActionTransition();
  const [quick, setQuick] = useState("");
  const [quickTime, setQuickTime] = useState("");
  const [quickDay, setQuickDay] = useState<"today" | "tomorrow">("today");

  // Saati geçen hatırlatma "Gecikti"ye geçsin
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Sayfa verisini eylemin refresh()'i yeniler; uyarı motorunun verisi (saatli hatırlatmalar) burada tazelenir
  const after = () => refreshLive();

  function complete(r: UserReminderDTO) {
    start(async () => {
      const res = await completeUserReminder(r.id);
      if (!res.ok) return void toast.error(res.error);
      const prev = res.data.prev;
      toast.success(res.data.next ? m.siradaki(r.title, res.data.nextLabel) : m.tamamlandi(r.title), {
        action: {
          label: m.geriAl,
          onClick: () =>
            void tryAction(() => restoreUserReminder(r.id, prev)).then((x) => {
              if (x && !x.ok) toast.error(x.error);
              void after();
            }),
        },
      });
      await after();
    });
  }

  function postpone(r: UserReminderDTO, by: "hour" | "day") {
    start(async () => {
      const res = await postponeUserReminder(r.id, by);
      if (!res.ok) return void toast.error(res.error);
      const prev = res.data.prev;
      toast.success(m.ertelendi(r.title), {
        description: whenLabel({ dueDate: res.data.dueDate, dueTime: res.data.dueTime }, new Date(), dil),
        action: {
          label: m.geriAl,
          onClick: () =>
            void tryAction(() => restoreUserReminder(r.id, prev)).then((x) => {
              if (x && !x.ok) toast.error(x.error);
              void after();
            }),
        },
      });
      await after();
    });
  }

  function reopen(r: UserReminderDTO) {
    start(async () => {
      const res = await restoreUserReminder(r.id, { dueDate: r.dueDate < todayTR() ? todayTR() : r.dueDate, dueTime: r.dueTime, active: true, doneAt: null });
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.yenidenAcildi(r.title));
      await after();
    });
  }

  function quickAdd(e: FormEvent) {
    e.preventDefault();
    const title = quick.trim();
    if (!title) return;
    start(async () => {
      const today = todayTR();
      const res = await saveUserReminder({ id: null, title, note: null, dueDate: quickDay === "today" ? today : addDays(today, 1), dueTime: quickTime || null, repeat: "none" });
      if (!res.ok) return void toast.error(res.error);
      setQuick("");
      setQuickTime("");
      toast.success(m.eklendi, { description: `${title} · ${quickDay === "today" ? m.bugun : m.yarin}${quickTime ? ` ${quickTime}` : ""}` });
      await after();
      // Yanıt yolda kaybolursa hatırlatıcı eklenmiş olabilir (ikinci dokunuş ikincisini ekler)
    }, { maybeSaved: true });
  }

  const groups = dueGroups(dil).map((g) => ({ ...g, items: open.filter((r) => dueGroup(r, now) === g.key) })).filter((g) => g.items.length);

  return (
    <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        <Card>
          <CardHeader
            icon={<AlarmClock />}
            title={m.baslik}
            description={open.length ? m.acik(open.length) : m.yok}
            actions={
              <Button variant="secondary" onClick={() => setEditing("new")} className="max-lg:hidden">
                <Plus size={16} /> {m.yeniHatirlatici}
              </Button>
            }
          />
          <form onSubmit={quickAdd} className="flex flex-wrap items-end gap-2 px-5 pb-4">
            <Field label={m.hizliEkle} htmlFor="hz-baslik" className="min-w-[12rem] flex-1">
              <Input id="hz-baslik" value={quick} onChange={(e) => setQuick(e.target.value)} maxLength={120} placeholder={kafe ? m.hizliOrnek : m.hizliOrnekMagaza} autoComplete="off" />
            </Field>
            <Segmented<"today" | "tomorrow">
              label={m.gun}
              value={quickDay}
              onChange={setQuickDay}
              options={[
                { value: "today", label: m.bugun },
                { value: "tomorrow", label: m.yarin },
              ]}
            />
            <Field label={m.saat} htmlFor="hz-saat" className="w-28">
              <Input id="hz-saat" type="time" value={quickTime} onChange={(e) => setQuickTime(e.target.value)} />
            </Field>
            <Button type="submit" disabled={pending || !quick.trim()}>
              <Plus size={15} /> {m.ekle}
            </Button>
          </form>
          {groups.length ? (
            <div className="border-t border-line">
              {groups.map((g) => (
                <section key={g.key} aria-label={g.label}>
                  <h3 className={cn("px-5 pt-4 pb-1 text-[13px] font-semibold", g.key === "overdue" ? "text-bad" : "text-ink-soft")}>
                    {g.label} <span className="font-normal text-ink-mute tabular">{g.items.length}</span>
                  </h3>
                  <ul className="divide-y divide-line">
                    {g.items.map((r) => (
                      <ReminderRow
                        key={r.id}
                        r={r}
                        now={now}
                        overdue={g.key === "overdue"}
                        pending={pending}
                        onComplete={() => complete(r)}
                        onPostpone={(by) => postpone(r, by)}
                        onEdit={() => setEditing(r)}
                        onDelete={() => setDeleting(r)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<AlarmClock />}
              title={m.acikYok}
              description={m.acikYokNot}
              action={
                <Button variant="secondary" onClick={() => setEditing("new")}>
                  <Plus size={15} /> {m.yeniHatirlatici}
                </Button>
              }
            />
          )}
          {done.length ? (
            <details className="group border-t border-line">
              <summary className="flex cursor-pointer items-center gap-1.5 px-5 py-3 text-[13px] font-medium text-ink-mute hover:text-ink">
                <ChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden="true" />
                {m.tamamlananlar} <span className="tabular">{done.length}</span>
              </summary>
              <ul className="divide-y divide-line pb-2">
                {done.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <Check size={16} className="shrink-0 text-good-ink" aria-hidden="true" />
                    <span className="min-w-0 flex-1 break-words text-ink-mute line-through">{r.title}</span>
                    <span className="text-xs text-ink-mute tabular">{r.doneAt ? ortakBicim(dil).tarihSaat(r.doneAt) : ""}</span>
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => reopen(r)}>
                      <RotateCcw size={14} /> {m.geriAl}
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </Card>
      </div>
      <div className="space-y-4">
        <DeviceAlerts role={role} />
      </div>
      <Fab onClick={() => setEditing("new")} aria-label={m.yeniHatirlatici}>
        <Plus size={20} aria-hidden="true" /> {m.yeni}
      </Fab>
      {editing ? (
        <ReminderDialog
          initial={editing === "new" ? null : editing}
          people={people}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await after();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          const r = deleting;
          setDeleting(null);
          if (!r) return;
          start(async () => {
            const res = await deleteUserReminder(r.id);
            if (!res.ok) return void toast.error(res.error);
            toast.success(m.silindi(r.title));
            await after();
          });
        }}
        title={deleting ? m.silSoru(deleting.title) : ""}
        description={m.silNot}
      />
    </div>
  );
}

function ReminderRow({
  r,
  now,
  overdue,
  pending,
  onComplete,
  onPostpone,
  onEdit,
  onDelete,
}: {
  r: UserReminderDTO;
  now: Date;
  overdue: boolean;
  pending: boolean;
  onComplete: () => void;
  onPostpone: (by: "hour" | "day") => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const m = useMetin(hatirlaticiMetin);
  const dil = useDil();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const repeat = userRepeatLabel(r, dil);
  // Menü dışına dokununca ya da Esc ile kapanır
  useEffect(() => {
    if (!menu) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);
  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <button
        type="button"
        onClick={onComplete}
        disabled={pending}
        aria-label={m.tamamlandi(r.title)}
        title={m.bitti}
        className="mt-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full ring-2 ring-line-strong ring-inset transition-colors hover:bg-lime/30 hover:ring-good disabled:opacity-50 pointer-coarse:size-8"
      >
        <Check size={14} className="text-good-ink opacity-0 transition-opacity hover:opacity-100" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="font-medium break-words text-ink">{r.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <span className={cn("inline-flex items-center gap-1 tabular", overdue ? "font-medium text-bad" : "text-ink-mute")}>
            <Clock size={13} aria-hidden="true" /> {whenLabel(r, now, dil)}
          </span>
          {repeat ? (
            <Badge tone="gray">
              <Repeat size={11} aria-hidden="true" /> {repeat}
            </Badge>
          ) : null}
          {/* Sürekli çalan uyarı listede de görünsün: hangi hatırlatıcının sesi kesilmeyecek belli olsun */}
          {r.sound === "surekli" ? (
            <Badge tone="amber">
              <BellRing size={11} aria-hidden="true" /> {m.surekliSes}
            </Badge>
          ) : null}
          {r.sound === "yok" ? <Badge tone="gray">{m.sessiz}</Badge> : null}
          {/* Yönetici kurduysa kim kurdu (kendi kurduğunda yazmaz) */}
          {r.createdByName ? <Badge tone="blue">{r.createdByName} {m.kurdu}</Badge> : null}
        </p>
        {r.note ? <p className="mt-1 text-[13px] break-words whitespace-pre-line text-ink-mute">{r.note}</p> : null}
      </div>
      <div ref={menuRef} className="relative flex shrink-0 items-center gap-1.5">
        <IconButton label={m.islemler(r.title)} aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
          <MoreHorizontal size={15} />
        </IconButton>
        {menu ? (
          <div
            role="menu"
            className="absolute top-[calc(100%+0.25rem)] right-0 z-20 w-48 overflow-hidden rounded-card bg-surface p-1 shadow-[0_12px_40px_rgba(0,0,0,0.14)] ring-1 ring-line"
          >
            {[
              ...(isTime(r.dueTime) ? [{ label: m.saatErtele, icon: Clock, run: () => onPostpone("hour") }] : []),
              { label: m.yarinaErtele, icon: AlarmClock, run: () => onPostpone("day") },
              { label: m.duzenle, icon: Pencil, run: onEdit },
              { label: m.sil, icon: Trash2, run: onDelete, danger: true },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  item.run();
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-panel pointer-coarse:min-h-11",
                  "danger" in item && item.danger ? "text-bad" : "text-ink",
                )}
              >
                <item.icon size={15} aria-hidden="true" /> {item.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ReminderDialog({
  initial,
  people,
  onClose,
  onSaved,
}: {
  initial: UserReminderDTO | null;
  /** Yöneticide atanabilecek kişiler (kendisi hariç); personelde boş */
  people: { id: number; name: string }[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const m = useMetin(hatirlaticiMetin);
  // Örnekler mağazada kafeye özgü sözle yazılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const dil = useDil();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [date, setDate] = useState(initial?.dueDate ?? todayTR());
  const [withTime, setWithTime] = useState(Boolean(initial?.dueTime));
  const [time, setTime] = useState(initial?.dueTime ?? "09:00");
  const [repeat, setRepeat] = useState<UserRepeat>(initial?.repeat ?? "none");
  const [sound, setSound] = useState<UserSound>(initial?.sound ?? "tek");
  // Kime: yalnız EKLEMEDE, yöneticide ve müdürde (kişi listesi boş değilse); 0 = kendim (sahibi sonradan devredilmez)
  const [forUserId, setForUserId] = useState(0);
  const [note, setNote] = useState(initial?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError(m.form.neYazin);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError(m.form.tarihSecin);
    setBusy(true);
    const res = await tryAction(
      () =>
        saveUserReminder({
          id: initial?.id ?? null,
          title,
          note: note || null,
          dueDate: date,
          dueTime: withTime ? time : null,
          repeat,
          sound,
          forUserId: !initial && forUserId ? forUserId : null,
        }),
      { maybeSaved: !initial },
    );
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere ve yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return setError(res.error);
    const kisi = people.find((p) => p.id === forUserId);
    toast.success(initial ? m.form.guncellendi : kisi ? m.form.kuruldu(kisi.name) : m.eklendi);
    await onSaved();
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title={initial ? m.form.duzenle : m.yeniHatirlatici}
      description={initial || !people.length ? m.form.yalnizSiz : m.form.kime}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="max-sm:h-11">
            {m.vazgec}
          </Button>
          <Button type="submit" form="hatirlatici-form" disabled={busy} className="max-sm:h-11 max-sm:flex-1">
            {busy ? m.form.kaydediliyor : m.form.kaydet}
          </Button>
        </>
      }
    >
      <form id="hatirlatici-form" onSubmit={submit} noValidate className="space-y-4 pb-2">
        <Field label={m.form.ne} htmlFor="ht-baslik" error={error ?? undefined}>
          <Input
            id="ht-baslik"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
            maxLength={120}
            placeholder={kafe ? m.form.neOrnek : m.form.neOrnekMagaza}
            aria-invalid={error ? true : undefined}
          />
        </Field>
        {/* Kime en üstte (yalnız eklemede; yöneticide ve müdürde): kimin ekranında açılıp çalacağı ilk bakışta seçilir */}
        {!initial && people.length ? (
          <Field
            label={m.form.kimeAlan}
            htmlFor="ht-kime"
            hint={
              forUserId && !withTime
                ? m.form.saatVerin
                : m.form.baskasi
            }
          >
            <Select id="ht-kime" value={String(forUserId)} onChange={(e) => setForUserId(Number(e.target.value))}>
              <option value="0">{m.form.kendime}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={m.form.tarih} htmlFor="ht-tarih">
            <Input id="ht-tarih" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field
            label={m.saat}
            htmlFor="ht-saat"
            hint={withTime ? m.form.saatinde : m.form.saatsizNot}
          >
            <div className="flex items-center gap-2">
              <Input id="ht-saat" type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={!withTime} className="flex-1" />
              <Button variant={withTime ? "ghost" : "secondary"} size="sm" onClick={() => setWithTime((v) => !v)}>
                {withTime ? m.form.saatsiz : m.form.saatEkle}
              </Button>
            </div>
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink-soft">{m.form.tekrar}</legend>
          <Segmented<UserRepeat> label={m.form.tekrar} value={repeat} onChange={setRepeat} options={userRepeats(dil).map((r) => ({ value: r.value, label: r.label }))} />
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink-soft">{m.form.bilgisayardaSes}</legend>
          <Segmented<UserSound> label={m.form.ses} value={sound} onChange={setSound} options={userSounds(dil).map((x) => ({ value: x.value, label: x.label }))} />
          <p className="mt-1.5 text-xs text-ink-mute">
            {userSounds(dil).find((x) => x.value === sound)?.hint}
            {withTime ? "" : m.form.sesYok}
          </p>
        </fieldset>
        <Field label={m.form.not} htmlFor="ht-not">
          <Textarea id="ht-not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
        </Field>
      </form>
    </Dialog>
  );
}
