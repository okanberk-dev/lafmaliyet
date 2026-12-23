"use client";

import { ArrowDown, ArrowUp, Camera, CircleCheck, ListChecks, Pencil, Plus, RotateCcw, Thermometer, Trash2, Type } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { ToggleRow } from "@/components/ui/toggle-row";
import { groupBySection, ITEM_TYPES, itemTypeLabel, listTitle, maddeIpucu, olcumCevir, parseReading, PHOTO_PRIVACY_HINT, rangeText, readingError, type ChecklistItemType } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cn } from "@/lib/utils";
import {
  deleteChecklistTemplate,
  moveChecklistItem,
  saveChecklistItem,
  setChecklistItemActive,
  updateChecklistTemplate,
} from "@/server/actions/checklists";
import type { TemplateDTO } from "@/server/data/checklists";

import { draftOf, fieldOf, TemplateFields, type BranchOption, type TemplateDraft } from "../template-fields";

type ItemDTO = TemplateDTO["items"][number];

const TYPE_ICON: Record<ChecklistItemType, ReactNode> = {
  check: <CircleCheck size={16} aria-hidden="true" />,
  photo: <Camera size={16} aria-hidden="true" />,
  number: <Thermometer size={16} aria-hidden="true" />,
  text: <Type size={16} aria-hidden="true" />,
};

const PLACEHOLDER = (m: typeof kontrolMetin.tr): Record<ChecklistItemType, string> => ({
  check: m.orTezgahDezenfekteEdildi,
  photo: m.orBarTezgahiHazir,
  number: m.orBarBuzdolabiSicakligi,
  text: m.orEksikMalzeme,
});

/** Satırın alt yazısı: "0–4 °C · zorunlu", "fotoğraf · zorunlu", "kısa not · isteğe bağlı" */
function itemSub(i: ItemDTO, dil: Dil = "tr"): string {
  const m = kontrolMetin(dil);
  const kind = i.type === "number" ? rangeText(i, dil) || m.sayi : i.type === "photo" ? m.fotograf : i.type === "text" ? m.kisaNot2 : null;
  return [kind, i.required ? m.zorunluKucuk : m.istegeBagli].filter(Boolean).join(" · ");
}

/**
 * Bir listenin düzenleyicisi: Liste kartı (ad, açıklama, saat, günler, personel, etkin; kaydı yoksa sil) ve Maddeler
 * kartı (bölüm bölüm; yukarı / aşağı, düzenle, kaldır; kaldırılanlar kapalı bir bölümde, geri eklenebilir). Değişiklik o
 * gün başlamış listeye değil sonrakilere uygulanır.
 */
export function TemplateEditor({ template: t, branches, ortakYok, magazaVar }: { template: TemplateDTO; branches: readonly BranchOption[]; ortakYok?: boolean; magazaVar?: boolean }) {
  const dil = useDil();
  const m = useMetin(kontrolMetin);
  const { num } = ortakBicim(dil);
  const router = useRouter();
  const [draft, setDraft] = useState<TemplateDraft>({
    name: t.name,
    description: t.description ?? "",
    branchId: t.branchId ?? "",
    opensAt: t.opensAt,
    dueAt: t.dueAt,
    weekdays: t.weekdays,
    staffAllowed: t.staffAllowed,
    active: t.active,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState<ItemDTO | "new" | null>(null);
  const [removing, setRemoving] = useState<ItemDTO | null>(null);
  const [pending, start] = useActionTransition();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await tryAction(() => updateChecklistTemplate(t.id, draftOf(draft)));
    setSaving(false);
    // Atılan eylem (E-51): bildirim çıktı, yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return setError(res.error);
    toast.success(m.kaydedildi(listTitle(draft.name.trim(), dil)));
  };

  const remove = () =>
    start(async () => {
      const res = await deleteChecklistTemplate(t.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setDeleting(false);
      toast.success(m.silindi(listTitle(t.name, dil)));
      router.push("/panel/kontrol/duzenle");
    });

  const move = (item: ItemDTO, dir: "up" | "down") =>
    start(async () => {
      const res = await moveChecklistItem(item.id, dir);
      if (!res.ok) toast.error(res.error);
    });

  const setActive = (item: ItemDTO, active: boolean) =>
    start(async () => {
      const res = await setChecklistItemActive(item.id, active);
      if (!res.ok) return void toast.error(res.error);
      setRemoving(null);
      toast.success(active ? m.geriEklendi(item.label) : m.kaldirildi(item.label));
    });

  const field = error ? fieldOf(error) : null;
  const groups = groupBySection(t.items);
  const sections = [...new Set([...t.items, ...t.archived].map((i) => i.section?.trim()).filter((s): s is string => Boolean(s)))];

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
      <Card className="min-w-0 xl:order-2">
        <CardHeader icon={<ListChecks />} title={m.liste2} />
        <CardContent>
          <form onSubmit={save} className="space-y-4">
            <TemplateFields
              value={draft}
              onChange={(d) => {
                setDraft(d);
                setError(null);
              }}
              errors={field ? { [field]: error! } : undefined}
              full
              branches={branches}
              ortakYok={ortakYok}
              magazaVar={magazaVar}
            />
            {error && !field ? (
              <Notice tone="bad" size="sm" live="assertive" title={error} />
            ) : null}
            <Button type="submit" disabled={saving} className="max-sm:h-12 max-sm:w-full">
              {saving ? m.bekleyin : m.kaydet}
            </Button>
          </form>
          <div className="mt-5 border-t border-line pt-4">
            {t.hasRuns ? (
              <p className="text-[13px] text-ink-mute">{m.kayitlariOlduguIcinSilinemez}</p>
            ) : (
              <Button variant="ghost" onClick={() => setDeleting(true)} className="text-bad hover:bg-bad-soft hover:text-bad">
                <Trash2 size={15} aria-hidden="true" /> {m.listeyiSil}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader
          title={m.maddeler}
          meta={<span>{m.madde4(num(t.items.length))}</span>}
          actions={
            <Button onClick={() => setEditing("new")}>
              <Plus size={16} aria-hidden="true" /> {m.maddeEkle}
            </Button>
          }
        />
        <div className="space-y-4 px-5 pb-5">
          {groups.length ? (
            groups.map((g) => (
              <section key={g.section ?? "-"} aria-label={g.section ?? m.bolumsuzMaddeler}>
                {g.section ? <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-ink-mute uppercase">{g.section}</h3> : null}
                <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
                  {g.items.map((i, k) => (
                    // Telefonda ad kendi satırında (dört düğmenin yanında bir iki kelimeye sıkışmasın), düğmeler altında
                    <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
                      <span className="shrink-0 text-ink-mute">{TYPE_ICON[i.type]}</span>
                      <div className="min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:basis-0">
                        <p className="text-sm font-medium text-pretty text-ink">{i.label}</p>
                        <p className="text-xs text-ink-mute">{itemSub(i, dil)}</p>
                      </div>
                      <div className="ml-7 flex shrink-0 items-center gap-1.5 sm:ml-0">
                        <IconButton label={m.yukariTasi} onClick={() => move(i, "up")} disabled={pending || k === 0}>
                          <ArrowUp size={15} />
                        </IconButton>
                        <IconButton label={m.asagiTasi} onClick={() => move(i, "down")} disabled={pending || k === g.items.length - 1}>
                          <ArrowDown size={15} />
                        </IconButton>
                        <IconButton label={m.duzenle} onClick={() => setEditing(i)}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton label={m.kaldir} tone="danger" onClick={() => setRemoving(i)} disabled={pending}>
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <EmptyState title={m.buListedeMaddeYok} description={m.maddeEkleIleTamam} />
          )}
          {t.archived.length ? (
            <details className="group rounded-card bg-surface ring-1 ring-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center px-3.5 text-[13px] font-semibold text-ink-soft [&::-webkit-details-marker]:hidden">
                {m.kaldirilanMaddeler(num(t.archived.length))}
              </summary>
              <ul className="divide-y divide-line border-t border-line">
                {t.archived.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
                    <span className="shrink-0 text-ink-quiet">{TYPE_ICON[i.type]}</span>
                    <p className="min-w-0 flex-1 text-sm text-ink-mute">{i.label}</p>
                    <Button variant="secondary" size="sm" onClick={() => setActive(i, true)} disabled={pending}>
                      <RotateCcw size={14} aria-hidden="true" /> {m.geriEkle}
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </Card>

      {editing ? <ItemDialog key={editing === "new" ? "new" : editing.id} templateId={t.id} item={editing === "new" ? null : editing} sections={sections} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && setActive(removing, false)}
        title={m.maddeKaldirilsinMi}
        description={m.gecmisKayitlardaGorunmeyeDevam}
        confirmLabel={m.kaldir}
        pending={pending}
      />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={remove}
        title={m.silinsinMi(t.name)}
        description={m.maddeleriyleBirlikteSilinir}
        pending={pending}
      />
    </div>
  );
}

/** Sınır alanının metni: "-18", "4" (boş: sınırsız) */
const boundText = (v: number | null, dil: Dil) => (v === null ? "" : olcumCevir(String(v).replace(".", ","), "tr", dil));

/** Madde penceresinin hatası: alanınınsa alanın altında (alan odaklanır), değilse formun başında */
type ItemError = { text: string; field: "label" | "min" | "max" | "range" | null };

const FIELD_ID: Record<NonNullable<ItemError["field"]>, string> = { label: "madde-ad", min: "madde-en-az", max: "madde-en-cok", range: "madde-en-az" }; // dil-sabit: form alanının kimliği

/**
 * Sunucunun hata metninden alan (fieldOf gibi). Sınırın aralık hatası hangi sınır olduğunu söylemez: -100 – 1000
 * dışındaki "En az" ise o, değilse "En çok".
 */
function itemFieldOf(text: string, lo: number | null): ItemError["field"] {
  if (/^Madde adı/.test(text)) return "label";
  if (/en çoktan büyük/.test(text)) return "range";
  if (/^Sınır|^Sayı yazın/.test(text)) return lo !== null && (lo < -100 || lo > 1000) ? "min" : "max";
  return null;
}

/** Madde ekle / düzenle: tür, ad, bölüm, açıklama; sayıda birim ve aralık; zorunlu */
function ItemDialog({ templateId, item, sections, onClose }: { templateId: number; item: ItemDTO | null; sections: string[]; onClose: () => void }) {
  const dil = useDil();
  const m = useMetin(kontrolMetin);
  const [type, setType] = useState<ChecklistItemType>(item?.type ?? "check");
  const [label, setLabel] = useState(item?.label ?? "");
  const [section, setSection] = useState(item?.section ?? "");
  const [hint, setHint] = useState(item?.hint ?? "");
  const [unit, setUnit] = useState(item?.unit ?? "°C");
  const [min, setMin] = useState(boundText(item?.min ?? null, dil));
  const [max, setMax] = useState(boundText(item?.max ?? null, dil));
  useYazimDili(dil, (yazildigi) => {
    for (const yaz of [setMin, setMax]) yaz((t) => olcumCevir(t, yazildigi, dil));
  });
  const [required, setRequired] = useState(item?.required ?? true);
  const [error, setError] = useState<ItemError | null>(null);
  const [saving, setSaving] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);

  // Telefonda form pencerenin içinde kayar ve alttaki hata Kaydet'in arkasında kalırdı: ret gelince alan odaklanır
  // (pencere ona kayar), genel hata formun başında görünür kılınır
  useEffect(() => {
    if (!error) return;
    if (error.field) document.getElementById(FIELD_ID[error.field])?.focus();
    else alertRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const pickType = (next: ChecklistItemType) => {
    // Fotoğraflı maddenin ipucu: fotoğrafta insan olmasın. Panelin cümlesi Türkçe saklanır, kutuda kişinin dilinde
    if (next === "photo" && !hint.trim()) setHint(PHOTO_PRIVACY_HINT);
    if (next !== "photo" && hint === PHOTO_PRIVACY_HINT) setHint("");
    setType(next);
    setError(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const lo = min.trim() ? parseReading(min, false, dil) : null;
    const hi = max.trim() ? parseReading(max, false, dil) : null;
    if (type === "number" && ((min.trim() && lo === null) || (max.trim() && hi === null))) {
      return setError({ text: readingError(min.trim() && lo === null ? min : max, m.siniriSayiOlarakYazin, dil), field: min.trim() && lo === null ? "min" : "max" });
    }
    setSaving(true);
    const res = await tryAction(() =>
      saveChecklistItem(
        templateId,
        { label, type, section: section || null, hint: hint || null, required, unit: type === "number" ? unit || null : null, min: type === "number" ? lo : null, max: type === "number" ? hi : null },
        item?.id ?? null,
      ),
      // Yeni maddede yanıt yolda kaybolursa madde yazılmış olabilir: ikinci "Kaydet" aynı maddeyi iki kez ekler
      { maybeSaved: !item },
    );
    setSaving(false);
    if (!res) return;
    if (!res.ok) return setError({ text: res.error, field: itemFieldOf(res.error, lo) });
    toast.success(item ? m.maddeKaydedildi : m.maddeEklendi);
    onClose();
  };

  const bad = (...fields: ItemError["field"][]) => (error !== null && fields.includes(error.field) ? true : undefined);
  const rangeError = error?.field === "min" || error?.field === "max" || error?.field === "range" ? error.text : null;

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      title={item ? m.maddeyiDuzenle : m.maddeEkle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving} className="max-sm:bg-panel">
            {m.vazgec}
          </Button>
          <Button type="submit" form="madde" disabled={saving}>
            {saving ? m.bekleyin : m.kaydet}
          </Button>
        </>
      }
    >
      <form id="madde" onSubmit={save} className="space-y-4 pb-1">
        {error && !error.field ? (
          <Notice ref={alertRef} tone="bad" size="sm" live="assertive" className="scroll-my-3" title={error.text} />
        ) : null}
        <Field label={m.tur}>
          <div role="radiogroup" aria-label={m.tur} className="grid grid-cols-2 gap-2">
            {ITEM_TYPES.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={type === k}
                onClick={() => pickType(k)}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3 text-left text-[13px] font-medium ring-1 ring-inset transition-colors",
                  "focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
                  type === k ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink-soft ring-line-strong hover:text-ink",
                )}
              >
                {TYPE_ICON[k]} {itemTypeLabel(k, dil)}
              </button>
            ))}
          </div>
        </Field>
        <Field label={m.madde5} htmlFor="madde-ad" error={error?.field === "label" ? error.text : undefined}>
          <Input
            id="madde-ad"
            value={label}
            maxLength={120}
            placeholder={PLACEHOLDER(m)[type]}
            aria-invalid={bad("label")}
            onChange={(e) => {
              setLabel(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <Field label={m.bolum} htmlFor="madde-bolum">
          <Input id="madde-bolum" list="madde-bolumler" value={section} maxLength={40} placeholder={m.orBarSalonKaraoke} onChange={(e) => setSection(e.target.value)} />
          <datalist id="madde-bolumler">
            {sections.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label={m.aciklama} hint={m.personeleKucukBirIpucu} htmlFor="madde-ipucu">
          <Input id="madde-ipucu" value={maddeIpucu(hint, dil)} maxLength={200} onChange={(e) => setHint(maddeIpucu(e.target.value, "tr"))} />
        </Field>
        {type === "number" ? (
          <div className="space-y-1.5">
            <div className="grid grid-cols-3 gap-3">
              <Field label={m.birim} htmlFor="madde-birim">
                <Input id="madde-birim" value={unit} maxLength={10} onChange={(e) => setUnit(e.target.value)} />
              </Field>
              <Field label={m.enAz} htmlFor="madde-en-az">
                {/* Eksi yazılabilsin: iOS'un ondalık klavyesinde eksi yok */}
                <Input
                  id="madde-en-az"
                  inputMode="text"
                  autoComplete="off"
                  value={min}
                  placeholder={m.or0}
                  aria-invalid={bad("min", "range")}
                  aria-describedby="madde-aralik"
                  onChange={(e) => {
                    setMin(e.target.value);
                    setError(null);
                  }}
                  className="text-right tabular"
                />
              </Field>
              <Field label={m.enCok} htmlFor="madde-en-cok">
                <Input
                  id="madde-en-cok"
                  inputMode="text"
                  autoComplete="off"
                  value={max}
                  placeholder={m.or4}
                  aria-invalid={bad("max", "range")}
                  aria-describedby="madde-aralik"
                  onChange={(e) => {
                    setMax(e.target.value);
                    setError(null);
                  }}
                  className="text-right tabular"
                />
              </Field>
            </div>
            {rangeError ? (
              <p id="madde-aralik" className="text-xs text-bad">
                {rangeError}
              </p>
            ) : (
              <p id="madde-aralik" className="text-xs text-ink-mute">
                {m.aralikDisindakiDegerdeNot}
              </p>
            )}
          </div>
        ) : null}
        <ToggleRow title={m.zorunlu} description={m.kapaliysaListeBuMadde} checked={required} onChange={setRequired} label={m.zorunlu} onText={m.evet} offText={m.hayir} />
      </form>
    </Dialog>
  );
}
