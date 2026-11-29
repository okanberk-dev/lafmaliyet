"use client";

import { Bike } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/form";
import { PasswordInput } from "@/components/ui/password-input";
import { PAKET_SERVIS_PLATFORMLARI, alanEtiketi, paketServisDegeri, type PaketServisAlan, type PaketServisPlatform, type PaketServisPlatformId } from "@/lib/asilpos/paket-servis";
import { dateTimeTR } from "@/lib/format";
import { deletePaketServisBaglantisi, savePaketServisBaglantisi } from "@/server/actions/paket-servis";
import type { PaketServisAlanGorunumu, PaketServisGorunumu } from "@/server/asilpos/paket-servis";

/** Kaydedince ne olur: kasa bağlantı sorusunu 10 dakikada bir sorar */
export const KASA_ALIR_METNI = "Kasa en geç 10 dakikada alır";

/** Alanın durum satırı: "Kayıtlı · son değişiklik 29.11.2026 14:05, Ali"; değer hiç gösterilmez */
function stateLine(f: PaketServisAlanGorunumu | undefined): string {
  if (!f || f.state === "none") return "Kayıtlı değil";
  const by = f.updatedBy ? `, ${f.updatedBy}` : "";
  if (f.state === "unreadable") return `Kayıtlı ama okunamıyor (panelin anahtarı değişti); yeniden yazın · son değişiklik ${dateTimeTR(f.updatedAt)}${by}`;
  return `Kayıtlı · son değişiklik ${dateTimeTR(f.updatedAt)}${by}`;
}

/**
 * Şube ayarları › Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları): şubenin
 * Trendyol ve Yemeksepeti bilgileri. Alanlar kasadaki adlarla (src/lib/asilpos/paket-servis.ts). Kayıtlı değer geri
 * gösterilmez; boş bırakılan alan değişmez; "Sil" platformun bütün bilgilerini onayla siler. Yalnız kasası AsilPOS olan
 * şubede çıkar (sunucu da denetler).
 */
export function PaketServisCard({ view }: { view: PaketServisGorunumu }) {
  return (
    <Card id="paket-servis" className="scroll-mt-20">
      <CardHeader
        icon={<Bike />}
        title="Paket servis bağlantıları"
        description={`${view.branchName} kasasının Trendyol ve Yemeksepeti bilgileri. Kayıtlı değerler gösterilmez; boş bıraktığınız alan değişmez. ${KASA_ALIR_METNI}.`}
      />
      <div className="divide-y divide-line px-5 pb-5">
        {PAKET_SERVIS_PLATFORMLARI.map((p) => (
          <PlatformForm key={p.id} branchId={view.branchId} platform={p} fields={view.platforms.find((x) => x.id === p.id)?.fields ?? []} />
        ))}
      </div>
    </Card>
  );
}

function PlatformForm({ branchId, platform, fields }: { branchId: string; platform: PaketServisPlatform & { id: PaketServisPlatformId }; fields: PaketServisAlanGorunumu[] }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, startSave] = useActionTransition();
  const [deleting, startDelete] = useActionTransition();
  const of = (key: string) => fields.find((f) => f.key === key);
  const savedCount = fields.filter((f) => f.state !== "none").length;
  const required = platform.fields.filter((f) => !f.optional);
  const complete = required.every((f) => of(f.key)?.state === "saved");
  const dirty = Object.values(draft).some((v) => v.trim() !== "");
  const idOf = (f: PaketServisAlan) => `ps-${platform.id}-${f.key.toLowerCase()}`;

  function save() {
    if (saving || !dirty) return;
    const next: Record<string, string> = {};
    const values: Record<string, string> = {};
    for (const f of platform.fields) {
      const raw = draft[f.key] ?? "";
      const r = paketServisDegeri(f, raw);
      if ("error" in r) next[f.key] = r.error.replace(`${f.label}: `, "");
      else if (r.value) values[f.key] = r.value;
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    startSave(async () => {
      const res = await savePaketServisBaglantisi({ branchId, platform: platform.id, values });
      if (!res.ok) return void toast.error(res.error);
      // Yazılan değer alanda kalmaz (kayıttan sonra yalnız "Kayıtlı" görünür)
      setDraft({});
      toast.success(res.data.saved.length ? `${platform.label} kaydedildi. ${KASA_ALIR_METNI}` : "Değişiklik yok");
    });
  }

  function remove() {
    startDelete(async () => {
      const res = await deletePaketServisBaglantisi({ branchId, platform: platform.id });
      setConfirmDelete(false);
      if (!res.ok) return void toast.error(res.error);
      setDraft({});
      toast.success(`${platform.label} bilgileri silindi. ${KASA_ALIR_METNI}`);
    });
  }

  return (
    <section className="space-y-3 py-4 first:pt-0 last:pb-0" aria-labelledby={`ps-${platform.id}-baslik`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`ps-${platform.id}-baslik`} className="text-sm font-semibold text-ink">
            {platform.label}
          </h3>
          <p className="text-xs text-ink-mute">{platform.desc}</p>
        </div>
        <Badge tone={complete ? "green" : savedCount ? "amber" : "gray"} dot>
          {complete ? "Tanımlı" : savedCount ? "Eksik" : "Boş"}
        </Badge>
      </div>
      {platform.note ? <p className="text-xs text-ink-mute">{platform.note}</p> : null}
      <form
        className="space-y-3"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {platform.fields.map((f) => {
            const st = of(f.key);
            const saved = st?.state === "saved";
            const hint = [f.optional ? (f.hint ?? "Boş kalabilir") : null, stateLine(st)].filter(Boolean).join(" · ");
            const common = {
              id: idOf(f),
              value: draft[f.key] ?? "",
              onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [f.key]: e.target.value })),
              autoComplete: "off",
              spellCheck: false,
              placeholder: saved ? "•••••••• (kayıtlı; değiştirmek için yazın)" : f.kind === "url" ? "https://…" : undefined,
              "aria-invalid": errors[f.key] ? true : undefined,
              "aria-describedby": errors[f.key] ? `${idOf(f)}-hata` : undefined,
              className: "pointer-coarse:h-12",
            };
            return (
              <Field key={f.key} label={alanEtiketi(f)} htmlFor={idOf(f)} hint={hint} error={errors[f.key]}>
                {f.kind === "secret" ? (
                  <PasswordInput {...common} autoComplete="new-password" toggleLabels={{ show: "Değeri göster", hide: "Değeri gizle" }} />
                ) : (
                  <Input {...common} inputMode={f.kind === "url" ? "url" : undefined} />
                )}
              </Field>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving || !dirty} className="max-sm:w-full">
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </Button>
          {savedCount ? (
            <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)} disabled={deleting} className="max-sm:w-full">
              Sil
            </Button>
          ) : null}
        </div>
      </form>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        confirmLabel={`${platform.label} bilgilerini sil`}
        title={`${platform.label} bilgileri silinsin mi?`}
        description={`Paneldeki ${platform.label} bilgileri silinir. ${KASA_ALIR_METNI}; o zamandan sonra kasa bu bilgileri panelden almaz (AsilPOS Uzaktan'da tanımlıysa oradakini kullanır). Platformun açık ya da kapalı olması değişmez.`}
        pending={deleting}
        onConfirm={remove}
      />
    </section>
  );
}
