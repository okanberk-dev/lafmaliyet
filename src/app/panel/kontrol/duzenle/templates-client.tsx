"use client";

import { ListChecks, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { listTitle, weekdaysText } from "@/lib/checklists";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { createChecklistTemplate, setChecklistTemplateActive } from "@/server/actions/checklists";

import { fieldOf } from "./hata-alani";
import { draftOf, EMPTY_TEMPLATE, TemplateFields, type BranchOption, type TemplateDraft } from "./template-fields";

export interface TemplateRow {
  id: number;
  name: string;
  /** Şubenin adı; boş: bütün şubeler */
  branchName: string | null;
  opensAt: string;
  dueAt: string;
  weekdays: number[];
  staffAllowed: boolean;
  active: boolean;
  items: number;
  photos: number;
  numbers: number;
  /** Ortak liste, şubelerle sınırlı yöneticide: okunur, değiştirilmez */
  salt?: boolean;
}

/**
 * Listeleri düzenle: her liste bir satır (günler ve saat, madde / fotoğraf / ölçüm sayısı, Etkin anahtarı, Düzenle) ve
 * "Yeni liste" penceresi. Oluşturulunca pencere kapanır, sonra listenin sayfası açılır (önce pencere, sonra gezinme).
 */
export function TemplatesClient({
  templates,
  branches,
  defaultBranchId = "",
  ortakYok = false,
  magazaVar = false,
}: {
  templates: TemplateRow[];
  branches: readonly BranchOption[];
  /** Yeni listenin şubesi: panelde seçili fiziksel şube; "Tümü"de "" (bütün şubeler; şube kapsamı C P2-12) */
  defaultBranchId?: string;
  /** Şubelerle sınırlı yönetici: yeni liste yalnız kendi şubelerinden birinin olur */
  ortakYok?: boolean;
  /** Mağaza ya da yurt dışı şubesi var (şube alanının ipucu) */
  magazaVar?: boolean;
}) {
  const dil = useDil();
  const m = useMetin(kontrolMetin);
  const { num } = ortakBicim(dil);
  const empty: TemplateDraft = { ...EMPTY_TEMPLATE, branchId: defaultBranchId };
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [rows, setRowActive] = useOptimistic(templates, (state, p: { id: number; active: boolean }) => state.map((t) => (t.id === p.id ? { ...t, active: p.active } : t)));
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TemplateDraft>(empty);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggle = (t: TemplateRow, active: boolean) =>
    start(async () => {
      setRowActive({ id: t.id, active });
      const res = await setChecklistTemplateActive(t.id, active);
      if (!res.ok) toast.error(res.error);
      else toast.success(active ? m.etkin(listTitle(t.name, dil)) : m.pasifeAlindi(listTitle(t.name, dil)));
    });

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    // Yanıt yolda kaybolursa liste açılmış olabilir: ikinci "Ekle" aynı listeyi iki kez açar
    const res = await tryAction(() => createChecklistTemplate(draftOf(draft)), { maybeSaved: true });
    setSaving(false);
    if (!res) return;
    if (!res.ok) return setError(res.error);
    // Önce pencere kapanır, sonra listenin sayfasına gidilir
    setOpen(false);
    setDraft(empty);
    toast.success(m.eklendi(listTitle(draft.name.trim(), dil)), { description: m.simdiMaddeleriniEkleyin });
    router.push(`/panel/kontrol/duzenle/${res.data.id}`);
  };

  const field = error ? fieldOf(error) : null;
  return (
    <>
      <Card>
        <CardHeader
          icon={<ListChecks />}
          title={m.listeler}
          meta={<span>{m.liste(num(rows.length))}</span>}
          actions={
            <Button
              onClick={() => {
                setDraft(empty);
                setError(null);
                setOpen(true);
              }}
            >
              <Plus size={16} aria-hidden="true" /> {m.yeniListe}
            </Button>
          }
        />
        {rows.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {rows.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                {/* Telefonda metin tam genişlikte, anahtar ve Düzenle alt satırda (yan yana metin 130 px'e sıkışırdı) */}
                <div className="min-w-0 flex-1 space-y-0.5 max-sm:basis-full">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                    {t.name}
                    {t.branchName ? <Badge tone="blue">{t.branchName}</Badge> : null}
                    {t.salt ? <Badge tone="gray">{m.butunSubeler}</Badge> : null}
                    {!t.active ? <Badge tone="gray">{m.pasif}</Badge> : null}
                    {!t.staffAllowed ? <Badge tone="violet">{m.yalnizYonetici}</Badge> : null}
                  </p>
                  <p className="text-[13px] text-ink-mute">
                    {weekdaysText(t.weekdays, dil)} · {t.opensAt} – {t.dueAt}
                  </p>
                  <p className="text-[13px] text-ink-mute">
                    {m.maddeFotografOlcum(num(t.items), num(t.photos), num(t.numbers))}
                  </p>
                </div>
                <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between">
                  {t.salt ? null : <Switch checked={t.active} onChange={(v) => toggle(t, v)} label={m.etkin(t.name)} showText onText={m.etkin2} offText={m.pasif} disabled={pending} />}
                  <ButtonLink href={`/panel/kontrol/duzenle/${t.id}`} variant="secondary" size="sm">
                    {t.salt ? m.goruntule : m.duzenle}
                  </ButtonLink>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<ListChecks />} title={m.henuzListeYok} description={m.yeniListeIleAcilis} />
        )}
      </Card>
      <Dialog
        open={open}
        onClose={() => !saving && setOpen(false)}
        title={m.yeniKontrolListesi}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving} className="max-sm:bg-panel">
              {m.vazgec}
            </Button>
            <Button type="submit" form="yeni-liste" disabled={saving}>
              {saving ? m.bekleyin : m.olustur}
            </Button>
          </>
        }
      >
        <form id="yeni-liste" onSubmit={create} className="space-y-3 pb-1">
          <TemplateFields
            value={draft}
            onChange={(d) => {
              setDraft(d);
              setError(null);
            }}
            errors={field ? { [field]: error! } : undefined}
            branches={branches}
            ortakYok={ortakYok}
            magazaVar={magazaVar}
          />
          {error && !field ? (
            <Notice tone="bad" size="sm" live="assertive" title={error} />
          ) : null}
        </form>
      </Dialog>
    </>
  );
}
