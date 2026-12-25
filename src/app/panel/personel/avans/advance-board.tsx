"use client";

import { HandCoins, MinusCircle, PlusCircle, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { belgeMetin } from "@/app/panel/personel/belge-metin";
import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select } from "@/components/ui/form";
import { EmptyState, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { dilYereli } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { belirsizMi, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import {
  ADVANCE_KIND_LABEL,
  advanceProblem,
  advanceTotals,
  balanceWarning,
  deductedInMonth,
  payableThisMonth,
  withRunningBalance,
  type AdvanceKind,
} from "@/lib/staff-advances";
import { addStaffAdvance, deleteStaffAdvance } from "@/server/actions/staff-docs";
import type { AdvanceListRow } from "@/server/staff-advances";

/*
 * Personel avansları ekranı (docs/PERSONEL-BELGE.md › Avans): kişi başına verilen, düşülen, kalan ve bu ay ele geçecek;
 * hareketler kalan bakiyeyle. Kurallar src/lib/staff-advances.ts'te (sunucu aynı kuralla reddeder).
 */

export interface AdvancePerson {
  id: number;
  name: string;
  /** Bu ayın net maaşı; part-time'da null (ele geçecek hesaplanmaz) */
  net: number | null;
  extras: number;
  left: boolean;
  branchName: string | null;
}

type Adding = { staffId: number | null; kind: AdvanceKind };

/** `emptyText`: kişi yokken metin (src/lib/sube-tipi.ts calisanYokMetni; Maaşlar kapalı şubede nereden eklendiği) */
export function AdvanceBoard({ people, rows, today, emptyText }: { people: AdvancePerson[]; rows: AdvanceListRow[]; today: string; emptyText: string }) {
  const dil = useDil();
  const soz = useMetin(belgeMetin);
  const { tarih, tl } = useBicim();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [removing, setRemoving] = useState<AdvanceListRow | null>(null);
  const [pending, setPending] = useState(false);
  const month = today.slice(0, 7);

  const byPerson = useMemo(() => {
    const m = new Map<number, AdvanceListRow[]>();
    for (const r of rows) m.set(r.staffId, [...(m.get(r.staffId) ?? []), r]);
    return m;
  }, [rows]);

  const totals = advanceTotals(rows);
  const deductedNow = deductedInMonth(rows, month);
  const withBalance = people.filter((p) => advanceTotals(byPerson.get(p.id) ?? []).balance > 0.005).length;
  // Hareketi olan ya da çalışan kişiler; ayrılıp avansı kapanmış kişi listeyi kalabalık etmesin
  const shown = people.filter((p) => !p.left || advanceTotals(byPerson.get(p.id) ?? []).balance > 0.005 || (byPerson.get(p.id)?.length ?? 0) > 0);

  const remove = async () => {
    if (!removing) return;
    setPending(true);
    const r = await tryAction(() => deleteStaffAdvance(removing.id));
    setPending(false);
    if (!r) return;
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success(soz.hareketSilindi);
    setRemoving(null);
  };

  if (!people.length) {
    return <EmptyState icon={<HandCoins />} title={soz.henuzCalisanYok} description={emptyText} />;
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={soz.kalanAvans} value={tl(totals.balance, 2)} sub={withBalance ? soz.kiside(withBalance) : soz.kimsedeKalanYok} />
        <Stat label={soz.buAyMaastanDusulen} value={tl(deductedNow, 2)} />
        <Stat label={soz.toplamVerilen} value={tl(totals.given, 2)} sub={soz.dusulen(tl(totals.deducted, 2))} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAdding({ staffId: null, kind: "avans" })}>
          <PlusCircle size={16} aria-hidden="true" /> {soz.avansVer}
        </Button>
        <Button variant="secondary" onClick={() => setAdding({ staffId: null, kind: "kesinti" })}>
          <MinusCircle size={16} aria-hidden="true" /> {soz.maastanDus}
        </Button>
      </div>

      <div className="space-y-4">
        {shown.map((p) => (
          <PersonCard key={p.id} person={p} rows={byPerson.get(p.id) ?? []} month={month} onAdd={(kind) => setAdding({ staffId: p.id, kind })} onRemove={setRemoving} />
        ))}
      </div>

      {adding ? <AdvanceDialog adding={adding} people={people.filter((p) => !p.left || byPerson.has(p.id))} byPerson={byPerson} today={today} onClose={() => setAdding(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => void remove()}
        pending={pending}
        title={soz.hareketSilinsinMi}
        description={removing ? soz.silinirKalanYenidenHesaplanir(removing.staffName, cozHata(ADVANCE_KIND_LABEL[removing.kind], dil), tarih(removing.date), tl(removing.amount, 2)) : null}
      />
    </div>
  );
}

function PersonCard({
  person,
  rows,
  month,
  onAdd,
  onRemove,
}: {
  person: AdvancePerson;
  rows: AdvanceListRow[];
  month: string;
  onAdd: (kind: AdvanceKind) => void;
  onRemove: (r: AdvanceListRow) => void;
}) {
  const dil = useDil();
  const soz = useMetin(belgeMetin);
  const { tarih, tl } = useBicim();
  const t = advanceTotals(rows);
  const deducted = deductedInMonth(rows, month);
  const warning = balanceWarning(t.balance, person.net, dil);
  const history = withRunningBalance(rows).reverse();
  return (
    <Card>
      <CardHeader
        title={person.name}
        meta={
          <>
            {person.branchName ? <span>{person.branchName} ·</span> : null}
            <span>{soz.kalan(tl(t.balance, 2))}</span>
            {person.left ? <Badge tone="gray">{soz.ayrildi2}</Badge> : null}
          </>
        }
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => onAdd("avans")}>
              <PlusCircle size={15} aria-hidden="true" /> {soz.avans}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onAdd("kesinti")} disabled={t.balance <= 0.005}>
              <MinusCircle size={15} aria-hidden="true" /> {soz.maastanDus}
            </Button>
          </>
        }
      />
      <CardContent className="space-y-3 pt-0">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-card bg-surface px-4 py-3 text-[13px] sm:grid-cols-4">
          <div>
            <dt className="text-ink-mute">{soz.verilen}</dt>
            <dd className="font-medium text-ink tabular-nums">{tl(t.given, 2)}</dd>
          </div>
          <div>
            <dt className="text-ink-mute">{soz.dusulen2}</dt>
            <dd className="font-medium text-ink tabular-nums">{tl(t.deducted, 2)}</dd>
          </div>
          <div>
            <dt className="text-ink-mute">{soz.buAyDusulen}</dt>
            <dd className="font-medium text-ink tabular-nums">{tl(deducted, 2)}</dd>
          </div>
          <div>
            <dt className="text-ink-mute">{soz.buAyEleGececek}</dt>
            <dd className="font-medium text-ink tabular-nums">{person.net === null ? soz.gunlukUcretli : tl(payableThisMonth(person.net, person.extras, deducted), 2)}</dd>
          </div>
        </dl>
        {warning ? <Notice tone="warn" size="sm" title={warning.title} text={warning.text} /> : null}
        {history.length ? (
          <ul className="divide-y divide-line rounded-card bg-surface">
            {history.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="text-ink">
                    {cozHata(ADVANCE_KIND_LABEL[r.kind], dil)} · <span className="tabular-nums">{r.kind === "avans" ? "+" : "−"}{tl(r.amount, 2)}</span>
                  </p>
                  <p className="text-ink-mute">{[tarih(r.date), r.note, soz.kalan2(tl(r.balanceAfter, 2))].filter(Boolean).join(" · ")}</p>
                </div>
                <IconButton label={soz.sil2(tarih(r.date), cozHata(ADVANCE_KIND_LABEL[r.kind], dil).toLocaleLowerCase(dilYereli(dil)))} tone="danger" onClick={() => onRemove(r)}>
                  <Trash2 size={15} aria-hidden="true" />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-1 text-[13px] text-ink-mute">{soz.hareketYok}</p>
        )}
      </CardContent>
    </Card>
  );
}

function AdvanceDialog({
  adding,
  people,
  byPerson,
  today,
  onClose,
}: {
  adding: Adding;
  people: AdvancePerson[];
  byPerson: Map<number, AdvanceListRow[]>;
  today: string;
  onClose: () => void;
}) {
  const dil = useDil();
  const soz = useMetin(belgeMetin);
  const { tutarOku, tl } = useBicim();
  const [staffId, setStaffId] = useState(adding.staffId ? String(adding.staffId) : "");
  const [kind, setKind] = useState<AdvanceKind>(adding.kind);
  const [amount, setAmount] = useState("");
  useYazimDili(dil, (yazildigi) => setAmount((t) => taslakSayisi(t, yazildigi, dil)));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const balance = staffId ? advanceTotals(byPerson.get(Number(staffId)) ?? []).balance : 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const yazilan = tutarOku(amount);
    if (belirsizMi(yazilan)) return setError(belirsizSozu(amount, dil));
    const value = sayiYa(yazilan);
    const problem = !staffId ? soz.kisiSecin : advanceProblem({ kind, amount: value ?? NaN, date }, { balance, today });
    if (problem) return setError(cozHata(problem, dil));
    setError(null);
    setBusy(true);
    try {
      const r = await tryAction(() => addStaffAdvance({ staffId: Number(staffId), kind, amount: value!, date, note }), { maybeSaved: true });
      if (!r) return;
      if (!r.ok) return setError(r.error);
      toast.success(soz.kalan3(kind === "avans" ? soz.avansYazildi : soz.maastanDusuldu, tl(r.data.balance, 2)));
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const formId = "personel-avans-formu";
  return (
    <Dialog
      open
      onClose={onClose}
      title={kind === "avans" ? soz.avansVer : soz.maastanDus}
      description={kind === "avans" ? soz.kisiyeVerilenAvansMaastan : soz.maasOderkenAvanstanDustugunuz}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {soz.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label={soz.kisi} htmlFor="avans-kisi" hint={staffId ? soz.kalanAvans2(tl(balance, 2)) : undefined}>
          <Select id="avans-kisi" value={staffId} onChange={(e) => setStaffId(e.target.value)} required>
            <option value="">{soz.secin}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.left ? soz.ayrildi : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={soz.hareket} htmlFor="avans-tur">
          <Select id="avans-tur" value={kind} onChange={(e) => setKind(e.target.value as AdvanceKind)}>
            <option value="avans">{cozHata(ADVANCE_KIND_LABEL.avans, dil)}</option>
            <option value="kesinti">{cozHata(ADVANCE_KIND_LABEL.kesinti, dil)}</option>
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={soz.tutar("₺")} htmlFor="avans-tutar">
            <NumberInput id="avans-tutar" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" required />
          </Field>
          <Field label={soz.tarih} htmlFor="avans-tarih">
            <Input id="avans-tarih" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        <Field label={soz.aciklamaIstegeBagli} htmlFor="avans-not">
          <Input id="avans-not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={kind === "avans" ? soz.orKiraIcin : soz.orKasimMaasindan} />
        </Field>
        {error ? (
          <p role="alert" className="text-[13px] leading-5 text-bad">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
