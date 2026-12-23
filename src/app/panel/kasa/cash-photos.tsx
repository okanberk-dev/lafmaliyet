"use client";

import { ImageMinus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PhotoThumb, ReadError } from "@/components/panel/photo-picker";
import { PhotoViewer } from "@/components/panel/photo-viewer";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { photoDiffText, type CashPhotoKind, type CashReading, type PhotoDiff, type ReadCheck } from "@/lib/photo-read/kasa";
import { photoCaption } from "@/lib/photo-rules";
import { requestPhotoRemoval } from "@/server/actions/cash-out-requests";
import { deleteStoredPhoto } from "@/server/actions/photos";
import type { CashPhotoDTO } from "@/server/data/cash-photos";

import { newClientKey } from "./cash-requests";
import { CheckNotices } from "./check-notices";
import { useKasaParasi } from "./kasa-parasi";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaFormMetin } from "./form-metin";

/** Formdaki (henüz gönderilmemiş) fotoğraf ve okuması */
export interface FormPhoto {
  id: number;
  kind: CashPhotoKind;
  createdAt: string;
  byName: string;
  reading: CashReading | null;
  /** Okunamadı ya da yanlış belge (kırmızı) */
  error: string | null;
  /** `error` yönergedir (Banka POS bölümünde yazarkasanın Z'si): turuncu, düğmesiz */
  advice?: boolean;
  /** Yanlış bölüme okutulan fiş: öteki bölüme okut */
  switchTo: CashPhotoKind | null;
  canRetry: boolean;
  /** Okumadan sonraki yeşil satır */
  summary: string | null;
}

/** Okumanın denetimleri: önce uyarılar (turuncu), sonra bilgiler (nötr); en çok dördü */
export function ReadChecks({ checks, className }: { checks: ReadCheck[]; className?: string }) {
  return <CheckNotices checks={checks} max={4} className={className} />;
}

// "kasa-pos": ModPOS bölümünün yazarkasa düğmesi (form onu Banka POS Z bölümüne okutur; kasa.ts wrongDocument)
const SWITCH_LABEL = (m: typeof kasaFormMetin.tr): Record<CashPhotoKind, string> => ({ "kasa-pos": m.cashPhotos.yazarkasaZBolumuneOkut, "kasa-okc": m.cashPhotos.yazarkasaZBolumuneOkut, "kasa-z": m.cashPhotos.eskiKasaBolumuneOkut });

/**
 * Bir kartın (ModPOS Z raporu ya da Banka POS Z raporu) fotoğrafları: rapora bağlı olanlar salt okunur, formdakiler
 * kaldırılabilir. Her fotoğrafın altında okumanın sonucu: yeşil özet, kırmızı hata (yeniden dene / öteki bölüme okut)
 * ya da turuncu yönerge (rakam fişten yazılır; düğme yok).
 */
export function CardPhotos({
  saved,
  photos,
  busy,
  onRemove,
  onRetry,
  onSwitch,
}: {
  saved: CashPhotoDTO[];
  photos: FormPhoto[];
  busy: boolean;
  onRemove: (id: number) => void;
  onRetry: (p: FormPhoto) => void;
  onSwitch: (p: FormPhoto) => void;
}) {
  const dil = useDil();
  const m = useMetin(kasaFormMetin);
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  if (!saved.length && !photos.length) return null;
  return (
    <div className="space-y-2.5">
      {saved.map((p) => {
        const caption = photoCaption(p.kind, p.createdAt, p.byName, undefined, p.from, dil);
        return (
          <PhotoThumb key={p.id} id={p.id} caption={caption} onOpen={() => setViewer({ id: p.id, caption })}>
            <p className="text-ink-mute">{m.cashPhotos.raporlaGonderildi}</p>
          </PhotoThumb>
        );
      })}
      {photos.map((p) => {
        const caption = photoCaption(p.kind, p.createdAt, p.byName, undefined, undefined, dil);
        return (
          <PhotoThumb key={p.id} id={p.id} caption={caption} onOpen={() => setViewer({ id: p.id, caption })} onRemove={() => onRemove(p.id)}>
            {p.summary ? <p className="text-good-ink">{p.summary}</p> : null}
            {p.error && p.advice ? (
              <Notice tone="warn" size="line" live="polite" title={p.error} />
            ) : p.error ? (
              <div className="space-y-1.5">
                <ReadError message={p.error} onRetry={p.canRetry ? () => onRetry(p) : undefined} busy={busy} />
                {p.switchTo ? (
                  <Button size="xs" variant="secondary" onClick={() => onSwitch(p)} disabled={busy}>
                    {SWITCH_LABEL(m)[p.switchTo]}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {!p.summary && !p.error ? <p className="text-ink-mute">{m.cashPhotos.fotografEklendiGonderinceRaporla}</p> : null}
          </PhotoThumb>
        );
      })}
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}

/**
 * Gönderilmiş raporun fotoğrafları (görebilene): "Z raporu · 23:52 · Ayşe". Yönetici bir fotoğrafı silebilir; rapor
 * kalır (`canDelete`: yalnız yönetici, sayfa `isAdmin` ile verir; sunucu eylemi `requireAdmin`; müdür fotoğrafları görür,
 * silemez). Personel yanlış Z / POS fotoğrafının kaldırılmasını isteyebilir (`removal`; yöneticinin onayıyla, fotoğraf 30
 * gün saklanır): raporun tek Z fotoğrafında ve fotoğraftan farklı yazılan alanda düğme yok, bekleyende "Kaldırma
 * istendi". Kayıtlı değerler net okunmuş bir değerden farklıysa uyarı kutusu.
 */
export function SavedPhotos({
  photos,
  diffs,
  canDelete,
  removal,
  dayEndLabel,
  birim,
}: {
  photos: CashPhotoDTO[];
  diffs: PhotoDiff[];
  /** "Fotoğrafı sil" düğmesi: yalnız yönetici (`isAdmin`, sunucunun `requireAdmin`iyle aynı kural) */
  canDelete: boolean;
  removal?: Record<number, "ok" | "pending" | "blocked">;
  /** AsilPOS gününde yazarkasa bölümünün fotoğrafının adı ("Pavo gün sonu fişi"; "Banka POS Z" yerine) */
  dayEndLabel?: string;
  /** Tutarların para birimi (Onaylar'ın kartı isteğin şubesininkini verir; Kasa raporu sayfasında sayfanınki) */
  birim?: string | null;
}) {
  const dil = useDil();
  const m = useMetin(kasaFormMetin);
  const para = useKasaParasi(birim);
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  const [confirm, setConfirm] = useState<CashPhotoDTO | null>(null);
  const [ask, setAsk] = useState<CashPhotoDTO | null>(null);
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newClientKey);
  const [pending, start] = useActionTransition();
  if (!photos.length && !diffs.length) return null;
  function remove() {
    const p = confirm;
    if (!p) return;
    start(async () => {
      const res = await deleteStoredPhoto(p.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.cashPhotos.fotografSilindi);
      setConfirm(null);
    });
  }
  function requestRemoval() {
    const p = ask;
    if (!p) return;
    start(async () => {
      const res = await requestPhotoRemoval({ photoId: p.id, message: reason.trim() || null, clientKey: key });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(m.cashPhotos.kaldirmaIstegiGonderildi, { description: m.cashPhotos.yoneticiOnaylarsaFotografRapordan });
      setAsk(null);
      setReason("");
      setKey(newClientKey());
    });
  }
  return (
    <div className="space-y-2">
      {photos.length ? (
        <section aria-label={m.cashPhotos.fotograflar} className="rounded-card bg-surface px-3 py-2.5 ring-1 ring-line">
          <h3 className="mb-2 text-[13px] font-semibold text-ink-soft">{m.cashPhotos.fotograflar}</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {photos.map((p) => {
              const caption = photoCaption(p.kind, p.createdAt, p.byName, p.kind === "kasa-okc" || p.kind === "kasa-pos" ? dayEndLabel : undefined, p.from, dil);
              const state = removal?.[p.id];
              return (
                <div key={p.id} className="flex min-w-0 items-center gap-2">
                  <PhotoThumb id={p.id} caption={caption} onOpen={() => setViewer({ id: p.id, caption })} className="flex-1">
                    {state === "pending" ? <Badge tone="amber">{m.cashPhotos.kaldirmaIstendi}</Badge> : null}
                  </PhotoThumb>
                  {canDelete ? (
                    <IconButton label={m.cashPhotos.fotografiSil} tone="danger" onClick={() => setConfirm(p)} disabled={pending}>
                      <Trash2 size={15} />
                    </IconButton>
                  ) : state === "ok" ? (
                    <IconButton label={m.cashPhotos.kaldirilmasiniIste} onClick={() => setAsk(p)} disabled={pending}>
                      <ImageMinus size={15} />
                    </IconButton>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
      {diffs.length ? (
        <Notice tone="warn" size="sm" title={m.cashPhotos.fotograftanFarkliYazilan(diffs.map((d) => photoDiffText(d, para, undefined, dil)).join("; "))} />
      ) : null}
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
      <ConfirmDialog
        open={confirm !== null && canDelete}
        onClose={() => setConfirm(null)}
        onConfirm={remove}
        pending={pending}
        title={m.cashPhotos.fotografSilinsinMi}
        description={m.cashPhotos.raporKalirYalnizFotograf}
        confirmLabel={m.cashPhotos.sil}
      />
      <Dialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        title={m.cashPhotos.fotografKaldirilsinMi}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(null)} disabled={pending} className="max-sm:bg-panel">
              {m.cashPhotos.vazgec}
            </Button>
            <Button variant="danger" onClick={requestRemoval} disabled={pending}>
              {pending ? m.cashPhotos.gonderiliyor : m.cashPhotos.kaldirilmasiniIste}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">{m.cashPhotos.yoneticiOnaylarsaRapordanCikar}</p>
          <Field label={m.cashPhotos.nedenIstegeBagli} htmlFor="foto-kaldir-neden">
            <Textarea id="foto-kaldir-neden" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={200} placeholder={m.cashPhotos.orBaskaGununFisi} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
