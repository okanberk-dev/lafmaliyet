"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { dateTR, money } from "@/lib/format";
import { importModposHistory, previewModposHistory, undoModposHistory } from "@/server/actions/modpos-gecmis";

type Preview = Extract<Awaited<ReturnType<typeof previewModposHistory>>, { ok: true }>["data"];

/**
 * Ayarlar › ModPOS geçmişi › dosya (docs/ASILPOS.md › ModPOS geçmişini içe aktarma): şube ve dosya seçilir, "Önizle"
 * hiçbir şey yazmadan kaç günün ekleneceğini, kaçında kasa raporu ya da föy de olduğunu (MP5: kasaya yine içe aktarılan
 * gider, rapor ve föy değişmez), kaçının alınmayacağını; ürün listesinin hangi aylarının yazılacağını, kaçının ürüne
 * bağlandığını ve bağlanmayan adları söyler; "İçe aktar" aynı dosyayı önizlemenin parmak iziyle yazar.
 */
export function ModposHistoryForm({ branches }: { branches: { id: string; name: string }[] }) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, start] = useActionTransition();

  const form = (fingerprint?: string) => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    fd.set("branchId", branchId);
    if (fingerprint) fd.set("fingerprint", fingerprint);
    return fd;
  };
  const runPreview = () =>
    start(async () => {
      setPreview(null);
      const res = await previewModposHistory(form());
      if (!res.ok) return void toast.error(res.error);
      setPreview(res.data);
    });
  const runImport = () =>
    start(
      async () => {
        if (!preview) return;
        const res = await importModposHistory(form(preview.fingerprint));
        if (!res.ok) return void toast.error(res.error);
        const what = [res.data.written ? `${res.data.written} gün` : "", res.data.months ? `${res.data.months} ayın ürün listesi` : ""]
          .filter(Boolean)
          .join(" ve ");
        toast.success(`${what} içe aktarıldı`, {
          description: "Kasa bir sonraki çekimde alır (Yönetim › Site ve Asil paneli › ModPOS dönemini çek).",
        });
        setPreview(null);
        setFile(null);
      },
      { maybeSaved: true },
    );

  const c = preview?.counts;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2 max-sm:flex-col max-sm:items-stretch">
        <Field label="Şube" htmlFor="modpos-gecmis-sube" className="max-sm:w-full">
          <Select
            id="modpos-gecmis-sube"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setPreview(null);
            }}
            disabled={pending}
            className="h-11"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Dosya (modpos-gecmis.json)" htmlFor="modpos-gecmis-dosya" className="max-sm:w-full">
          <Input
            id="modpos-gecmis-dosya"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
            }}
            disabled={pending}
            className="h-11"
          />
        </Field>
        <Button variant="outline" onClick={runPreview} disabled={pending || !file || !branchId} className="h-11">
          Önizle
        </Button>
      </div>

      {preview && c ? (
        <div className="space-y-2 rounded-2xl bg-surface px-4 py-3 text-sm ring-1 ring-line">
          <p className="font-medium text-ink">
            {preview.branchName} · {preview.total} gün
            {preview.from && preview.to ? ` (${dateTR(preview.from)} – ${dateTR(preview.to)})` : ""}
            {preview.months.length ? ` · ${preview.months.length} ayın ürün listesi` : ""}
          </p>
          {preview.total ? (
            <ul className="space-y-0.5 text-[13px] leading-5 text-ink-mute">
              <li>Eklenecek (panelde o gün yok, kasaya bu gider): {c.yeni}</li>
              {c.guncel ? <li>Önceki içe aktarmanın yerine geçecek: {c.guncel}</li> : null}
              {c.rapor ? <li>Kasa raporu da var (rapor değişmez, kasaya içe aktarılan gider): {c.rapor}</li> : null}
              {c.foy ? <li>ModPOS föyü de var (föy değişmez, kasaya içe aktarılan gider): {c.foy}</li> : null}
              {c.gecis ? <li>Geçiş günü ve sonrası, alınmaz: {c.gecis}</li> : null}
              {c.eski ? <li>Geçiş gününden 400 günden eski, alınmaz: {c.eski}</li> : null}
              <li>
                Kasaya gidecek günlerin cirosu {money(preview.ciro)} · ödenmez {money(preview.odenmez)} · indirim {money(preview.indirim)}
              </li>
              {preview.switchDay ? null : <li>Bu şubenin AsilPOS&apos;a geçiş günü yok: kasa geçiş günü girilene kadar bu günleri okumaz.</li>}
            </ul>
          ) : null}
          {preview.months.length ? (
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-ink-soft">Ürün listesi (Satışlar&apos;a, ay ay)</p>
              <ul className="space-y-0.5 text-[13px] leading-5 text-ink-mute">
                {preview.months.map((m) => (
                  <li key={m.month}>
                    {m.month}: {m.lines} satır, {money(m.revenue)} ·{" "}
                    {m.status === "yeni" ? `yazılır (${m.matched} ürüne bağlı${m.service ? `, ${m.service} hizmet` : ""}, ${m.unmatched} bağlanmadı)` : m.note}
                  </li>
                ))}
              </ul>
              {preview.unmatched.length ? (
                <details className="text-[13px] leading-5 text-ink-mute">
                  <summary className="cursor-pointer text-ink-soft">
                    Ürüne bağlanmayan adlar (en çok {preview.unmatched.length}; Satışlar&apos;da bağlanır)
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {preview.unmatched.map((u) => (
                      <li key={u.posName}>
                        {u.posName} · {money(u.revenue)}
                        {u.suggestions.length ? ` · öneri: ${u.suggestions.join(", ")}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}
          <Button onClick={runImport} disabled={pending || (!preview.writeCount && !preview.monthCount)}>
            İçe aktar{preview.writeCount ? ` · ${preview.writeCount} gün` : ""}
            {preview.monthCount ? ` · ${preview.monthCount} ay ürün listesi` : ""}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Bir içe aktarmayı geri al: onaydan sonra o içe aktarmanın günleri silinir */
export function ModposHistoryUndo({ batch, label }: { batch: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  const run = () =>
    start(async () => {
      try {
        const res = await undoModposHistory(batch);
        if (!res.ok) return void toast.error(res.error);
        toast.success(
          [res.data.deleted ? `${res.data.deleted} gün` : "", res.data.lines ? `${res.data.lines} ürün satırı` : ""].filter(Boolean).join(" ve ") + " silindi",
        );
      } finally {
        setOpen(false);
      }
    });
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} disabled={pending}>
        Geri al
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={run}
        pending={pending}
        title="İçe aktarma geri alınsın mı?"
        description={`${label}. Bu içe aktarmanın günleri ve ürün satırları silinir; kasa raporu, föy ve Satışlar'dan yüklenen listeler değişmez. Kasa bir sonraki çekimde bu günleri yeniden alır: kasa raporu ya da föyü olan gün onların rakamıyla gelir, ikisi de olmayan gün bırakılır.`}
        confirmLabel="Geri al"
      />
    </>
  );
}
