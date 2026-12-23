"use client";

import { Download, ExternalLink, FileBadge, FilePlus2, Paperclip, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { belgeMetin } from "@/app/panel/personel/belge-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction } from "@/components/ui/action-error";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { EmptyState, Stat } from "@/components/ui/misc";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { formatBytes } from "@/lib/documents";
import { daysBetween } from "@/lib/reminders";
import { compressImage } from "@/lib/photo-compress";
import { DOC_KIND_HINT, DOC_KIND_LABEL, docInputProblem, docKindsFor, docStage, docStatusText, docTitle, expectedKinds, MAX_DOC_BYTES, missingKinds, staffDocUrl, type DocKind } from "@/lib/staff-docs";
import { addStaffDocument, deleteStaffDocument, updateStaffDocument } from "@/server/actions/staff-docs";
import type { StaffDocRow } from "@/server/staff-docs";

/*
 * Personel belgeleri ekranı (docs/PERSONEL-BELGE.md): kişi başına kart; belgenin durumu (süresi doldu, N gün kaldı,
 * geçerli, süresiz, yenilendi), dosyası (yalnız yöneticinin yolundan açılır) ve eylemleri. Ekle / düzelt penceresi tek;
 * fotoğraf telefonda küçültülüp gider, PDF olduğu gibi (en çok 4 MB). Kurallar src/lib/staff-docs.ts'te.
 */

export interface DocsPerson {
  id: number;
  name: string;
  /** Ayrıldı (son ayı geçti ya da pasif): belgeleri hatırlatılmaz, en altta */
  left: boolean;
  /** Birden çok şube varken kişinin şubesi */
  branchName: string | null;
  /**
   * Kişinin şubesinin ülkesi (branches.country; okunmamışsa Türkiye): ülkesi TR olmayan şubenin kişisinde SGK işe giriş
   * beklenmez ve yeni seçilemez (src/lib/staff-docs.ts expectedKinds, docKindsFor)
   */
  country?: string | null;
}

type Status = { label: string; tone: Tone };

function statusOf(d: StaffDocRow, today: string, dil: Dil = "tr"): Status {
  const soz = belgeMetin(dil);
  if (d.superseded) return { label: soz.yenilendi, tone: "gray" };
  const stage = docStage(d.validUntil, today);
  const text = docStatusText(d.validUntil, today, dil);
  if (stage === "expired") return { label: daysBetween(d.validUntil!, today) === 1 ? soz.suresiDunDoldu : soz.suresiDoldu(text), tone: "red" };
  if (stage === "soon") return { label: text, tone: "amber" };
  if (stage === "ok") return { label: soz.gecerli, tone: "green" };
  return { label: soz.suresiz, tone: "gray" };
}

type Editing = { mode: "add"; staffId: number | null } | { mode: "edit"; doc: StaffDocRow };

/** `emptyText`: kişi yokken metin (src/lib/sube-tipi.ts calisanYokMetni; Maaşlar kapalı şubede nereden eklendiği) */
export function DocsBoard({ people, docs, today, storage, emptyText }: { people: DocsPerson[]; docs: StaffDocRow[]; today: string; storage: boolean; emptyText: string }) {
  const dil = useDil();
  const soz = useMetin(belgeMetin);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<StaffDocRow | null>(null);
  const [pending, setPending] = useState(false);

  const byPerson = useMemo(() => {
    const m = new Map<number, StaffDocRow[]>();
    for (const d of docs) m.set(d.staffId, [...(m.get(d.staffId) ?? []), d]);
    return m;
  }, [docs]);

  const working = people.filter((p) => !p.left);
  const left = people.filter((p) => p.left && byPerson.has(p.id));
  const live = docs.filter((d) => !d.superseded && working.some((p) => p.id === d.staffId));
  const expired = live.filter((d) => docStage(d.validUntil, today) === "expired").length;
  const soon = live.filter((d) => docStage(d.validUntil, today) === "soon").length;
  const missing = working.filter((p) => missingKinds(byPerson.get(p.id) ?? [], p.country).length > 0).length;
  // Sayacın alt metni: kapsamda SGK beklenen kişi yoksa (yalnız Kenya mağazasının kişileri) SGK'yı anmaz
  const sgkBeklenir = !working.length || working.some((p) => expectedKinds(p.country).includes("sgk"));

  const remove = async () => {
    if (!removing) return;
    setPending(true);
    const r = await tryAction(() => deleteStaffDocument(removing.id));
    setPending(false);
    if (!r) return;
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success(soz.belgeSilindi);
    setRemoving(null);
  };

  if (!people.length) {
    return <EmptyState icon={<FileBadge />} title={soz.henuzCalisanYok} description={emptyText} />;
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={soz.suresiDolan} value={String(expired)} tone={expired ? "bad" : undefined} sub={expired ? soz.yenisiniEkleyin : soz.yok} />
        <Stat label={soz.n30GunIcindeBiten} value={String(soon)} sub={soon ? soz.yenilemeZamani : soz.yok} />
        <Stat label={soz.belgesiEksikKisi} value={String(missing)} sub={sgkBeklenir ? soz.hijyenSaglikRaporuYa : soz.hijyenYaDaSaglik} />
      </div>
      {!storage ? (
        <p className="rounded-card bg-note px-4 py-3 text-[13px] leading-5 text-ink-soft">
          {soz.belgeDeposuBuOrtamda}
        </p>
      ) : null}

      <div className="space-y-4">
        {working.map((p) => (
          <PersonCard key={p.id} person={p} docs={byPerson.get(p.id) ?? []} today={today} onAdd={() => setEditing({ mode: "add", staffId: p.id })} onEdit={(doc) => setEditing({ mode: "edit", doc })} onRemove={setRemoving} />
        ))}
      </div>

      {left.length ? (
        <details className="rounded-card bg-panel">
          <summary className="cursor-pointer rounded-card px-5 py-4 text-[14px] font-medium text-ink-soft">{soz.ayrilanlarinBelgeleriKisiHatirlatilmaz(left.length)}</summary>
          <div className="space-y-4 px-3 pb-3">
            {left.map((p) => (
              <PersonCard key={p.id} person={p} docs={byPerson.get(p.id) ?? []} today={today} onAdd={() => setEditing({ mode: "add", staffId: p.id })} onEdit={(doc) => setEditing({ mode: "edit", doc })} onRemove={setRemoving} />
            ))}
          </div>
        </details>
      ) : null}

      {editing ? <DocDialog editing={editing} people={people} storage={storage} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => void remove()}
        pending={pending}
        title={soz.belgeSilinsinMi}
        description={removing ? soz.kaliciOlarakSilinirGeri(removing.staffName, docTitle(removing, dil), removing.hasFile ? soz.veDosyasi : "") : null}
      />
    </div>
  );
}

function PersonCard({
  person,
  docs,
  today,
  onAdd,
  onEdit,
  onRemove,
}: {
  person: DocsPerson;
  docs: StaffDocRow[];
  today: string;
  onAdd: () => void;
  onEdit: (d: StaffDocRow) => void;
  onRemove: (d: StaffDocRow) => void;
}) {
  const dil = useDil();
  const soz = useMetin(belgeMetin);
  const { tarih } = ortakBicim(dil);
  const missing = person.left ? [] : missingKinds(docs, person.country);
  // Güncel belgeler önce, yenilenenler sonda (geçmiş)
  const sorted = [...docs].sort((a, b) => Number(a.superseded) - Number(b.superseded) || (a.validUntil ?? "9999").localeCompare(b.validUntil ?? "9999"));
  return (
    <Card>
      <CardHeader
        title={person.name}
        meta={
          <>
            {person.branchName ? <span>{person.branchName}</span> : null}
            {person.branchName ? <span aria-hidden="true">·</span> : null}
            <span>{docs.length ? soz.belge(docs.length) : soz.belgeYok}</span>
            {missing.length ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-warn-ink dark:text-brass-300">{soz.eksik(missing.map((k) => cozHata(DOC_KIND_LABEL[k], dil)).join(", "))}</span>
              </>
            ) : null}
          </>
        }
        actions={
          <Button size="sm" variant="secondary" onClick={onAdd}>
            <FilePlus2 size={15} aria-hidden="true" /> {soz.belgeEkle}
          </Button>
        }
      />
      {sorted.length ? (
        <CardContent className="pt-0">
          <ul className="divide-y divide-line rounded-card bg-surface">
            {sorted.map((d) => {
              const st = statusOf(d, today, dil);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[14px] leading-5 font-medium text-ink">
                      {docTitle(d, dil)}
                      <Badge tone={st.tone} dot>
                        {st.label}
                      </Badge>
                    </p>
                    <p className="mt-0.5 text-[13px] leading-5 text-ink-mute">
                      {[d.issuedOn ? soz.duzenlenme(tarih(d.issuedOn)) : null, d.validUntil ? soz.bitis(tarih(d.validUntil)) : soz.bitisiYok, d.note].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {d.hasFile ? (
                      <>
                        <a
                          href={staffDocUrl(d.id)}
                          target="_blank"
                          rel="noopener"
                          className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-soft hover:bg-panel hover:text-ink pointer-coarse:h-11"
                          title={d.fileName ?? undefined}
                        >
                          <ExternalLink size={14} aria-hidden="true" /> {soz.ac}
                          {d.sizeBytes ? <span className="text-ink-mute">· {formatBytes(d.sizeBytes)}</span> : null}
                        </a>
                        <a
                          href={staffDocUrl(d.id, true)}
                          aria-label={soz.indir(docTitle(d, dil))}
                          className="inline-flex size-8 items-center justify-center rounded-full text-ink-mute hover:bg-panel hover:text-ink pointer-coarse:size-11"
                        >
                          <Download size={15} aria-hidden="true" />
                        </a>
                      </>
                    ) : (
                      <span className="px-2 text-[12.5px] text-ink-mute">{soz.dosyasiz}</span>
                    )}
                    <IconButton label={soz.duzelt(docTitle(d, dil))} onClick={() => onEdit(d)}>
                      <Pencil size={15} aria-hidden="true" />
                    </IconButton>
                    <IconButton label={soz.sil(docTitle(d, dil))} tone="danger" onClick={() => onRemove(d)}>
                      <Trash2 size={15} aria-hidden="true" />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Dosyayı gönderilecek hâle getirir: fotoğraf küçültülür (açılamazsa olduğu gibi), PDF olduğu gibi */
async function prepareFile(file: File, dil: Dil = "tr"): Promise<{ blob: Blob; name: string } | { error: string }> {
  const soz = belgeMetin(dil);
  if (file.type.startsWith("image/")) {
    try {
      const blob = await compressImage(file, undefined, dil);
      return { blob, name: file.name.replace(/\.[^.]+$/, "") + ".jpg" };
    } catch {
      // Küçültülemeyen fotoğraf (HEIC gibi): sunucu türünü içerikten denetler
    }
  }
  if (file.size > MAX_DOC_BYTES) return { error: soz.dosya4MbTan };
  return { blob: file, name: file.name };
}

function DocDialog({ editing, people, storage, onClose }: { editing: Editing; people: DocsPerson[]; storage: boolean; onClose: () => void }) {
  const dil = useDil();
  const soz = useMetin(belgeMetin);
  const doc = editing.mode === "edit" ? editing.doc : null;
  const [staffId, setStaffId] = useState<string>(editing.mode === "add" && editing.staffId ? String(editing.staffId) : "");
  const [kind, setKind] = useState<DocKind>((doc?.kind as DocKind) ?? "saglik");
  const [label, setLabel] = useState(doc?.label ?? "");
  const [issuedOn, setIssuedOn] = useState(doc?.issuedOn ?? "");
  const [validUntil, setValidUntil] = useState(doc?.validUntil ?? "");
  const [note, setNote] = useState(doc?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Tür seçenekleri kişinin şubesinin ülkesinden: TR dışında SGK işe giriş yeni seçilemez, düzeltilen SGK belgesinde kalır
  const countryOf = (id: string) => people.find((p) => String(p.id) === id)?.country;
  const kinds = docKindsFor(countryOf(doc ? String(doc.staffId) : staffId), doc?.kind);
  const pickPerson = (id: string) => {
    setStaffId(id);
    if (!docKindsFor(countryOf(id)).includes(kind)) setKind("saglik");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = !doc && !staffId ? soz.kisiSecin : docInputProblem({ kind, label, issuedOn: issuedOn || null, validUntil: validUntil || null });
    if (problem) {
      setError(cozHata(problem, dil));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (doc) {
        const r = await tryAction(() => updateStaffDocument(doc.id, { kind, label, issuedOn, validUntil, note }));
        if (!r) return;
        if (!r.ok) return setError(r.error);
        toast.success(soz.belgeDuzeltildi);
        onClose();
        return;
      }
      const form = new FormData();
      form.set("kisi", staffId);
      form.set("tur", kind);
      form.set("ad", label);
      form.set("duzenlenme", issuedOn);
      form.set("bitis", validUntil);
      form.set("not", note);
      if (file) {
        const ready = await prepareFile(file, dil);
        if ("error" in ready) return setError(ready.error);
        form.set("dosya", ready.blob, ready.name);
      }
      const r = await tryAction(() => addStaffDocument(form), { maybeSaved: true });
      if (!r) return;
      if (!r.ok) return setError(r.error);
      toast.success(soz.belgeEklendi);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const formId = "personel-belge-formu";
  return (
    <Dialog
      open
      onClose={onClose}
      title={doc ? soz.belgeyiDuzelt : soz.belgeEkle}
      description={doc ? soz.dosyaDegismezYeniDosya(doc.staffName) : soz.gecerlilikBitisiniGirin30}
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
        {!doc ? (
          <Field label={soz.kisi} htmlFor="belge-kisi">
            <Select id="belge-kisi" value={staffId} onChange={(e) => pickPerson(e.target.value)} required>
              <option value="">{soz.secin}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.left ? soz.ayrildi : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={soz.belgeTuru} htmlFor="belge-tur" hint={cozHata(DOC_KIND_HINT[kind], dil)}>
          <Select id="belge-tur" value={kind} onChange={(e) => setKind(e.target.value as DocKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {cozHata(DOC_KIND_LABEL[k], dil)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={kind === "diger" ? soz.belgeninAdi : soz.ekAdIstegeBagli} htmlFor="belge-ad">
          <Input id="belge-ad" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder={kind === "diger" ? soz.orIsSozlesmesi : soz.orPortorMuayenesi} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={soz.duzenlenme2} htmlFor="belge-duzenlenme">
            <Input id="belge-duzenlenme" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
          </Field>
          <Field label={soz.gecerlilikBitisi} htmlFor="belge-bitis" hint={soz.suresizseBosBirakin}>
            <Input id="belge-bitis" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </Field>
        </div>
        {!doc ? (
          <Field label={soz.dosyaIstegeBagli} htmlFor="belge-dosya" hint={storage ? soz.pdfYaDaFotograf : soz.buOrtamdaDosyaSaklanamiyor}>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-surface px-3.5 py-2.5 text-[14px] text-ink-soft ring-1 ring-line-strong hover:text-ink has-[:disabled]:cursor-default has-[:disabled]:opacity-50">
              <Paperclip size={15} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{file ? `${file.name} · ${formatBytes(file.size)}` : soz.dosyaSecin}</span>
              <input id="belge-dosya" type="file" accept="application/pdf,image/*" className="sr-only" disabled={!storage} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </Field>
        ) : null}
        <Field label={soz.notIstegeBagli} htmlFor="belge-not">
          <Textarea id="belge-not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} />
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
