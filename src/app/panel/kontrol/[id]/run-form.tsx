"use client";

import { Check, ChevronDown, CircleCheck, Clock, PenLine, Undo2 } from "lucide-react";
import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import { useMemo, useOptimistic, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { useActionTransition } from "@/components/ui/action-error";
import { useClock } from "@/components/panel/live/clock";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, NumberInput, Textarea } from "@/components/ui/form";
import { Progress } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import {
  clockInstant,
  clockText,
  groupBySection,
  inRange,
  isAnswered,
  NOTE_MAX,
  parseClock,
  parseReading,
  rangeText,
  runSummary,
  sectionSlot,
  signMode,
  slotOpensInstant,
  timeTR,
  valueText,
  whoText,
  type AnswerLite,
  type ChecklistItemSnap,
  type RunLite,
  maddeIpucu,
  olcumCevir,
  refreshNeeded,
  readingError,
} from "@/lib/checklists";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cn } from "@/lib/utils";
import { answerChecklistItem } from "@/server/actions/checklists";

import { PhotoItem } from "./photo-item";

/** Sunucuya giden işlem (fotoğraf hariç: o /api/kontrol/foto'dan) */
type Op = { op: "ok" } | { op: "issue"; note: string } | { op: "value"; value: number; note: string | null } | { op: "text"; text: string } | { op: "note"; note: string | null } | { op: "clear" };

/** Maddenin kaydetme işlevi: iyimser yanıt hemen görünür, sunucu yanıtı gelince yerini alır; başarı döner */
export type Submit = (item: ChecklistItemSnap, op: Op, optimistic?: AnswerLite | null) => Promise<boolean>;

/** Sıcaklık maddesinde aralık dışı ölçümün hazır notları (nota eklenir) */
const QUICK_NOTES = (soz: typeof kontrolMetin.tr) => [soz.kapiKapatildi, soz.termostatAyarlandi, soz.urunlerBaskaDolabaAlindi, soz.servisArandi];

/**
 * Listeyi doldurma formu. Yanıtlar sunucudan gelir (prop); yerelde yalnız katmanlar durur: işaretlerin iyimser hâli
 * (useOptimistic; eylemin refresh()'i sayfayı yeniler) ve yüklenen fotoğrafın yanıtı (sayfa yenilenene kadar).
 * Bileşen yalnız liste ve günle anahtarlanır, verinin sürümüyle değil: bir fotoğrafın ardından gelen yenileme
 * yüklenmekte olan başka bir fotoğrafı silmez. Gün kapandıktan sonra gelen ret sayfayı yeniler (yeni günün listesi).
 */
export function RunForm({
  templateId,
  branch = null,
  day,
  title,
  items,
  answers,
  completedAt,
  renderedAt,
  photos,
  me,
}: {
  templateId: number;
  /** Bütün şubelerin listesinde kaydın şubesi (her yanıtla gider; şube ayrımı). Şubeli listede null */
  branch?: string | null;
  day: string;
  title: string;
  items: ChecklistItemSnap[];
  answers: AnswerLite[];
  completedAt: string | null;
  /** Sayfanın sunucuda çizildiği an: bundan yeni fotoğraf yanıtı sayfadakinden yenidir */
  renderedAt: string;
  photos: boolean;
  me: string;
}) {
  const dil = useDil();
  const soz = useMetin(kontrolMetin);
  const router = useRouter();
  const [, start] = useActionTransition();
  // Yüklenen fotoğrafların yanıtı: sayfa yenilenip (renderedAt ilerleyince) sunucunun yanıtı gelene kadar
  const [uploaded, setUploaded] = useState<Record<number, AnswerLite>>({});
  const base = useMemo(() => {
    const m = new Map<number, AnswerLite | null>(answers.map((a) => [a.itemId, a]));
    for (const [id, a] of Object.entries(uploaded)) if (Date.parse(a.at) > Date.parse(renderedAt)) m.set(Number(id), a);
    return m;
  }, [answers, uploaded, renderedAt]);
  const [shown, setShown] = useOptimistic(base, (state: Map<number, AnswerLite | null>, p: { itemId: number; answer: AnswerLite | null }) => {
    const next = new Map(state);
    next.set(p.itemId, p.answer);
    return next;
  });
  const list = useMemo(() => [...shown.values()].filter((a): a is AnswerLite => a !== null), [shown]);
  const summary = runSummary(items, list, completedAt, dil);
  // Saatlik bölümler (Tuvalet çizelgesi) saati gelince açılır: saat yarım dakikada bir ilerler, ilk çizimde sayfanın anı
  const clock = useClock(30_000);
  const nowMs = Math.max(clock, Date.parse(renderedAt));
  const units = sectionUnits(groupBySection(items), day, nowMs);

  const refused = (error: string) => {
    toast.error(error);
    // Gün 05:00'te döndü (ya da liste değişti): sayfa yeni günün listesini açar
    if (refreshNeeded(error)) router.refresh();
  };

  // Eylem atılırsa (ağ kesildi, panel güncellendi) hata geçişten taşıp sayfayı hata ekranına düşürmesin: iyimser
  // işaret geçiş bitince kendiliğinden geri döner, açık not alanları ve bekleyen fotoğraf yerinde kalır. Bildirimler
  // tek kimlikle: art arda dokunuşlar üst üste yığılmaz.
  const unreachable = (e: unknown) => {
    if (unstable_isUnrecognizedActionError(e)) {
      toast.error(soz.panelGuncellendiSayfayiYenileyip, { id: "kontrol-kayit", duration: 30_000, action: { label: soz.yenile, onClick: () => window.location.reload() } });
    } else {
      toast.error(soz.kaydedilemediBaglantiKurulamadiInternetinizi, { id: "kontrol-kayit" });
    }
  };

  const submit: Submit = (item, op, optimistic) =>
    new Promise((resolve) => {
      start(async () => {
        if (optimistic !== undefined) setShown({ itemId: item.id, answer: optimistic });
        let res: Awaited<ReturnType<typeof answerChecklistItem>>;
        try {
          res = await answerChecklistItem({ templateId, date: day, itemId: item.id, branch, ...op });
        } catch (e) {
          unreachable(e);
          resolve(false);
          return;
        }
        if (!res.ok) {
          refused(res.error);
          resolve(false);
          return;
        }
        if (res.data.completedNow) toast.success(soz.tamamTesekkurler(title));
        resolve(true);
      });
    });

  const onUploaded = (itemId: number, answer: AnswerLite, completedNow: boolean) => {
    setUploaded((u) => ({ ...u, [itemId]: answer }));
    if (completedNow) toast.success(soz.tamamTesekkurler(title));
    router.refresh();
  };

  /** İyimser yanıt: kişinin adı ve şimdiki an, önceki sürümler korunur */
  const draft = (item: ChecklistItemSnap, fields: Partial<AnswerLite>): AnswerLite => {
    const prev = shown.get(item.id) ?? null;
    return {
      id: prev?.id ?? -item.id,
      itemId: item.id,
      status: "ok",
      value: null,
      textValue: null,
      note: null,
      photoId: null,
      photoAt: null,
      by: me,
      at: new Date().toISOString(),
      history: prev?.history ?? [],
      ...fields,
    };
  };

  return (
    <div className="max-w-3xl space-y-5 pb-6">
      <ProgressBar summary={summary} />
      {summary.complete ? (
        <Notice
          tone="good"
          live="polite"
          title={soz.listeTamam(summary.completedAt ? ` · ${timeTR(summary.completedAt)}` : "", whoText(summary.contributors, dil))}
          action={
            <ButtonLink href="/panel/bugun" variant="secondary" size="xs">
              {soz.bugunEDon}
            </ButtonLink>
          }
        />
      ) : null}
      {units.map((u) => {
        if (u.kind === "locked") return <LockedSlots key={`kilit-${u.groups[0].section}`} groups={u.groups} day={day} />;
        const g = u.group;
        const hourly = sectionSlot(g.section) !== null;
        const rows = g.items.map((item) => {
          const answer = shown.get(item.id) ?? null;
          return (
            <ItemRow key={item.id} item={item} answer={answer}>
              {item.type === "check" ? (
                <CheckItem item={item} answer={answer} submit={submit} draft={draft} sign={hourly} />
              ) : item.type === "number" ? (
                <NumberItem item={item} answer={answer} submit={submit} draft={draft} />
              ) : item.type === "text" ? (
                <TextItem item={item} answer={answer} submit={submit} draft={draft} />
              ) : (
                <PhotoItem item={item} answer={answer} templateId={templateId} branch={branch} day={day} photos={photos} submit={submit} onUploaded={onUploaded} onRefused={refused} />
              )}
            </ItemRow>
          );
        });
        if (hourly) return <HourlySection key={g.section ?? "-"} section={g.section ?? ""} items={g.items} shown={shown} day={day} nowMs={nowMs}>{rows}</HourlySection>;
        return (
          <section key={g.section ?? "-"} aria-label={g.section ?? soz.maddeler} className="space-y-2.5">
            {g.section ? <h2 className="px-1 text-[12px] font-semibold tracking-wide text-ink-mute uppercase">{g.section}</h2> : null}
            {rows}
          </section>
        );
      })}
      <ButtonLink href="/panel/bugun" variant="ghost" className="max-sm:h-12 max-sm:w-full">
        {soz.bugunEDon}
      </ButtonLink>
    </div>
  );
}

/** Yapışkan ilerleme: "3 / 11 madde · 1 fotoğraf kaldı"; tamamken "Liste tamam" */
function ProgressBar({ summary: s }: { summary: RunLite }) {
  const dil = useDil();
  const soz = useMetin(kontrolMetin);
  const { num } = ortakBicim(dil);
  return (
    <div className="sticky top-(--mobile-top-h) z-20 -mx-4 border-b border-line bg-background/90 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
      <p role="status" aria-live="polite" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-ink tabular">
        {s.complete ? (
          <>
            <CircleCheck size={16} className="text-good" aria-hidden="true" /> {soz.listeTamam2}
          </>
        ) : (
          <>
            {soz.madde3(num(s.done), num(s.required))}
            {s.photosLeft ? <span className="font-normal text-ink-mute"> {soz.fotografKaldi2(num(s.photosLeft))}</span> : null}
          </>
        )}
      </p>
      <Progress value={s.required ? s.done / s.required : s.complete ? 1 : 0} tone={s.complete ? "green" : "ink"} />
    </div>
  );
}

type Group = { section: string | null; items: ChecklistItemSnap[] };
type Unit = { kind: "open"; group: Group } | { kind: "locked"; groups: Group[] };

/** Bölümler sırasıyla; saati gelmemiş art arda saatlik bölümler tek kutuda toplanır (sayfa uzamasın) */
function sectionUnits(groups: Group[], day: string, nowMs: number): Unit[] {
  const units: Unit[] = [];
  for (const g of groups) {
    const at = slotOpensInstant(day, g.section);
    if (at && nowMs < at.getTime()) {
      const last = units.at(-1);
      if (last?.kind === "locked") last.groups.push(g);
      else units.push({ kind: "locked", groups: [g] });
    } else units.push({ kind: "open", group: g });
  }
  return units;
}

/** Saati gelmemiş saatlik bölümler: sıradaki saat ve açılacağı an, sonrakiler tek satırda */
function LockedSlots({ groups, day }: { groups: Group[]; day: string }) {
  const soz = useMetin(kontrolMetin);
  const [next, ...rest] = groups;
  const at = slotOpensInstant(day, next.section);
  return (
    <section aria-label={soz.saatiGelmemisBolumler} className="rounded-card border border-dashed border-line-strong p-4 text-sm text-ink-mute">
      <p className="flex items-center gap-2 font-medium text-ink">
        <Clock size={16} aria-hidden="true" /> {soz.siradaki(next.section ?? "")}
        {at ? <span className="font-normal text-ink-mute tabular">{soz.acilis(timeTR(at.toISOString()))}</span> : null}
      </p>
      {rest.length ? <p className="mt-1.5 leading-6 tabular">{soz.sonra2(rest.map((g) => sectionSlot(g.section)).join(", "))}</p> : null}
      <p className="mt-1.5 text-[13px] leading-5">{soz.herSaatinImzasiVe}</p>
    </section>
  );
}

/**
 * Saatlik bölüm (açık): üstte saat ve durum (İmzalandı · Ayşe 10:04 / Eksik). Zorunlu maddeleri bitmiş bölüm, ya bütün
 * maddeleri yanıtlandıysa ya da sıradaki saat geldiyse kapanır (dokununca açılır); isteğe bağlı fotoğraf beklenirken açık kalır.
 */
function HourlySection({
  section,
  items,
  shown,
  day,
  nowMs,
  children,
}: {
  section: string;
  items: ChecklistItemSnap[];
  shown: Map<number, AnswerLite | null>;
  day: string;
  nowMs: number;
  children: ReactNode;
}) {
  const soz = useMetin(kontrolMetin);
  const slot = sectionSlot(section) ?? "05:00";
  const answers = items.map((i) => shown.get(i.id) ?? null);
  const requiredDone = items.every((i, n) => !i.required || isAnswered(i, answers[n]));
  const allDone = items.every((i, n) => isAnswered(i, answers[n]));
  const passed = nowMs >= clockInstant(day, slot).getTime() + 60 * 60_000;
  const closed = requiredDone && (allDone || passed);
  const issue = answers.some((a) => a?.status === "issue");
  const first = answers.filter((a): a is AnswerLite => a !== null).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  const status = requiredDone ? (
    <span className={cn("text-xs font-medium", issue ? "text-warn" : "text-good-ink")}>
      {issue ? soz.sorunVar : soz.imzalandi}
      {first ? ` · ${first.by} ${timeTR(first.at)}` : ""}
    </span>
  ) : passed ? (
    <Badge tone="red" dot>
      {soz.eksik2}
    </Badge>
  ) : (
    <span className="text-xs text-ink-mute tabular">
      {slot} – {clockText((parseClock(slot) ?? 0) + 60)}
    </span>
  );
  return (
    <details open={!closed} className="group space-y-2.5" aria-label={section}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-1 [&::-webkit-details-marker]:hidden">
        <PenLine size={14} className="text-ink-mute" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold tracking-wide text-ink tabular">{section}</h2>
        {status}
        <ChevronDown size={16} className="ml-auto text-ink-mute transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-2.5">{children}</div>
    </details>
  );
}

/** Bir maddenin satırı: ad, "isteğe bağlı", ipucu, yanıt veren ve saati */
function ItemRow({ item, answer, children }: { item: ChecklistItemSnap; answer: AnswerLite | null; children: ReactNode }) {
  const dil = useDil();
  const soz = useMetin(kontrolMetin);
  return (
    <div className="rounded-card bg-surface p-4 ring-1 ring-line">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-[15px] leading-6 font-medium text-pretty text-ink">
          {item.label}
          {!item.required ? <span className="ml-2 text-xs font-normal text-ink-mute">{soz.istegeBagli}</span> : null}
        </p>
        {answer ? <Meta answer={answer} /> : null}
      </div>
      {item.hint ? <p className="-mt-2 mb-3 text-[13px] leading-5 text-ink-mute">{maddeIpucu(item.hint, dil)}</p> : null}
      {children}
    </div>
  );
}

function Meta({ answer }: { answer: AnswerLite }) {
  return (
    <span className="shrink-0 text-xs text-ink-mute tabular">
      {answer.by} · {timeTR(answer.at)}
    </span>
  );
}

/** Metin düğmesi (Geri al, Düzelt, Değiştir): satır içi, dokunmatikte 44 px */
function TextButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} disabled={disabled} className="text-ink underline decoration-line-strong underline-offset-2">
      {children}
    </Button>
  );
}

type ItemProps = {
  item: ChecklistItemSnap;
  answer: AnswerLite | null;
  submit: Submit;
  draft: (item: ChecklistItemSnap, fields: Partial<AnswerLite>) => AnswerLite;
};

/** Sorunlu hâli olan yanıt geri alınmaz (ilk sorun kaydı kalsın): "Geri al" yerine "Düzelt" */
const hadIssue = (a: AnswerLite) => a.status === "issue" || a.history.some((v) => v.status === "issue");

// ---------------------------------------------------------------- Tamam / Sorun var

/** `sign`: saatlik bölümde düğme "İmzala" der, yanıt "İmzalandı" (yanıtı veren ve saati imzadır) */
function CheckItem({ item, answer, submit, draft, sign = false }: ItemProps & { sign?: boolean }) {
  const soz = useMetin(kontrolMetin);
  const okText = sign ? soz.imzala : soz.tamam;
  const doneText = sign ? soz.imzalandi : soz.tamam;
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ok = () => {
    setEditing(false);
    void submit(item, { op: "ok" }, draft(item, { status: "ok" }));
  };
  const openEditor = () => {
    setNote(answer?.status === "issue" ? (answer.note ?? "") : "");
    setError(null);
    setEditing(true);
  };
  const saveIssue = async (e: FormEvent) => {
    e.preventDefault();
    const text = note.trim();
    if (!text) return setError(soz.sorunuKisacaYazin);
    setSaving(true);
    const done = await submit(item, { op: "issue", note: text }, draft(item, { status: "issue", note: text }));
    setSaving(false);
    if (done) setEditing(false);
  };

  if (editing) {
    return (
      <form onSubmit={saveIssue} className="space-y-3">
        <Field label={soz.neSorunVar} error={error} htmlFor={`sorun-${item.id}`}>
          <Textarea
            id={`sorun-${item.id}`}
            value={note}
            maxLength={NOTE_MAX}
            placeholder={soz.orBuzMakinesiSu}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setNote(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving} className="max-sm:h-12 max-sm:flex-1">
            {soz.kaydet}
          </Button>
          {answer ? (
            <Button variant="secondary" onClick={ok} disabled={saving} className="max-sm:h-12 max-sm:flex-1">
              <Check size={16} aria-hidden="true" /> {okText}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setEditing(false)} disabled={saving} className="max-sm:h-12">
            {soz.vazgec}
          </Button>
        </div>
      </form>
    );
  }
  if (!answer) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={ok} className="flex-1 text-ink max-sm:h-12">
          {sign ? <PenLine size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />} {okText}
        </Button>
        <TextButton onClick={openEditor}>{soz.sorunVar}</TextButton>
      </div>
    );
  }
  if (answer.status === "issue") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Notice tone="warn" size="sm" className="min-w-0 flex-1" title={soz.sorun2(answer.note ?? "")} action={<TextButton onClick={openEditor}>{soz.duzelt}</TextButton>} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-good text-sm font-medium text-on-solid max-sm:h-12">
        <Check size={17} aria-hidden="true" /> {doneText}
        {sign && answer.by ? <span className="font-normal">· {answer.by}</span> : null}
      </p>
      {hadIssue(answer) ? (
        <TextButton onClick={openEditor}>{soz.sorunVar}</TextButton>
      ) : (
        <TextButton onClick={() => void submit(item, { op: "clear" }, null)}>
          <Undo2 size={14} aria-hidden="true" /> {soz.geriAl}
        </TextButton>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Sayı / sıcaklık

function NumberItem({ item, answer, submit, draft }: ItemProps) {
  const dil = useDil();
  const soz = useMetin(kontrolMetin);
  const { sayiGirdisi } = ortakBicim(dil);
  const mode = signMode(item);
  const signed = mode !== "none";
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState("");
  useYazimDili(dil, (yazildigi) => setRaw((t) => olcumCevir(t, yazildigi, dil)));
  const [negative, setNegative] = useState(mode === "negative");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const range = rangeText(item, dil);
  const typed = parseReading(raw, false, dil);
  // İşaret düğmesi "−" iken yazılan sayı eksi saklanır (iOS'un ondalık klavyesinde eksi yok)
  const value = typed === null ? null : signed && negative ? -Math.abs(typed) : typed;
  const out = value !== null && !inRange(item, value);
  const showInput = !answer || editing;
  const prevVersion = answer ? [...answer.history].reverse().find((v) => v.value !== null && v.value !== answer.value) : undefined;

  const startEdit = () => {
    if (answer?.value !== null && answer?.value !== undefined) {
      // İşaret düğmesi varsa işaretsiz (işareti düğme taşır)
      setRaw(sayiGirdisi(signed ? Math.abs(answer.value) : answer.value, 6));
      if (signed) setNegative(answer.value < 0);
    }
    setNote(answer?.note ?? "");
    setError(null);
    setEditing(true);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (value === null) return setError(readingError(raw, soz.sayiyiYazin, dil));
    // Not yalnız aralık dışı değerde istenir ve gösterilir; aralıktaki yeni ölçüm eski notu taşımaz (o, önceki hâlde kalır)
    const n = out ? note.trim() || null : null;
    if (out && !n) return setError(soz.neYaptiginiziYazin);
    setSaving(true);
    const ok = await submit(item, { op: "value", value, note: n }, draft(item, { status: out ? "issue" : "ok", value, note: n }));
    setSaving(false);
    if (ok) {
      setEditing(false);
      setRaw("");
      setNote("");
    }
  };

  if (!showInput && answer && answer.value !== null) {
    const bad = answer.status === "issue";
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-3 py-1 text-sm font-semibold tabular", bad ? "bg-bad-soft text-bad" : "bg-lime/25 text-good-ink")}>
            {valueText(item, answer.value, dil)}
            {bad ? soz.aralikDisi2 : ""}
          </span>
          {range ? <span className="text-[13px] text-ink-mute">{soz.izinVerilen(range)}</span> : null}
          <span className="ml-auto">
            <TextButton onClick={startEdit}>{soz.degistir}</TextButton>
          </span>
        </div>
        {answer.note ? <p className="text-[13px] leading-5 text-pretty break-words text-ink-soft">{soz.not2(answer.note)}</p> : null}
        {prevVersion && prevVersion.value !== null ? (
          <p className="text-xs text-ink-mute">
            {soz.oncekiOlcum(valueText(item, prevVersion.value, dil), timeTR(prevVersion.at))}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-stretch gap-2">
          {signed ? (
            <Button
              variant="secondary"
              size="icon"
              aria-label={negative ? soz.eksiArtiyaCevir : soz.artiEksiyeCevir}
              aria-pressed={negative}
              title={soz.isaret}
              onClick={() => setNegative((v) => !v)}
              className="shrink-0 text-lg font-semibold text-ink max-sm:size-12"
            >
              {negative ? "−" : "+"}
            </Button>
          ) : null}
          <div className="relative min-w-0 flex-1">
            <NumberInput
              aria-label={item.label}
              aria-describedby={range ? `aralik-${item.id}` : undefined}
              value={raw}
              placeholder="0"
              aria-invalid={error && !out ? true : undefined}
              data-warn={out ? true : undefined}
              onChange={(e) => {
                setRaw(e.target.value);
                setError(null);
              }}
              className={cn("max-sm:h-12", item.unit ? "pr-12" : "")}
            />
            {/* dil-sabit: maddenin birimi yöneticinin yazdığı gibi */}
            {item.unit ? <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-mute">{item.unit}</span> : null}
          </div>
          <Button type="submit" disabled={saving} className="shrink-0 max-sm:h-12">
            {soz.kaydet}
          </Button>
        </div>
        {error && !out ? (
          <p className="text-xs text-bad">{error}</p>
        ) : range ? (
          <p id={`aralik-${item.id}`} className="text-xs text-ink-mute">
            {soz.izinVerilen(range)}
          </p>
        ) : null}
      </div>
      {out && value !== null ? (
        <div className="space-y-2.5 rounded-card bg-warn-soft p-3 text-[13px] text-warn">
          <label htmlFor={`not-${item.id}`} className="block font-medium">
            {soz.izinVerilenAraliginDisinda(valueText(item, value, dil), range)}
          </label>
          <Textarea
            id={`not-${item.id}`}
            value={note}
            maxLength={NOTE_MAX}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setNote(e.target.value);
              setError(null);
            }}
            className="min-h-16"
          />
          {item.unit === "°C" ? (
            <div className="flex flex-wrap gap-1.5">
              {QUICK_NOTES(soz).map((q) => (
                <Button
                  key={q}
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    setNote((n) => (n.trim() ? `${n.trim().replace(/[.;,]$/, "")}; ${q.toLocaleLowerCase("tr-TR")}` : q));
                    setError(null);
                  }}
                >
                  {q}
                </Button>
              ))}
            </div>
          ) : null}
          {error ? <p className="text-xs text-bad">{error}</p> : null}
          <p className="text-xs text-warn/90">{soz.yarimSaatSonraYeniden}</p>
        </div>
      ) : null}
      {editing ? (
        <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
          {soz.vazgec}
        </Button>
      ) : null}
    </form>
  );
}

// ---------------------------------------------------------------- Kısa not

function TextItem({ item, answer, submit, draft }: ItemProps) {
  const soz = useMetin(kontrolMetin);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const showInput = !answer || editing;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t && !answer) return;
    setSaving(true);
    const ok = await submit(item, t ? { op: "text", text: t } : { op: "clear" }, t ? draft(item, { textValue: t }) : null);
    setSaving(false);
    if (ok) {
      setEditing(false);
      setText("");
    }
  };

  if (!showInput && answer) {
    return (
      <div className="flex flex-wrap items-start gap-2">
        <p className="min-w-0 flex-1 text-sm leading-6 text-pretty break-words whitespace-pre-line text-ink">{answer.textValue}</p>
        <TextButton
          onClick={() => {
            setText(answer.textValue ?? "");
            setEditing(true);
          }}
        >
          {soz.degistir}
        </TextButton>
      </div>
    );
  }
  return (
    <form onSubmit={save} className="flex flex-wrap items-center gap-2">
      {/* İpucu satırın üstünde yazıyor: yer tutucu onu yinelemez */}
      <Input aria-label={item.label} value={text} maxLength={NOTE_MAX} placeholder={soz.kisaNot} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 max-sm:h-12" />
      <Button type="submit" disabled={saving || (!text.trim() && !answer)} className="max-sm:h-12">
        {soz.kaydet}
      </Button>
      {editing ? (
        <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
          {soz.vazgec}
        </Button>
      ) : null}
    </form>
  );
}
