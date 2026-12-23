"use client";

import type { ReactNode } from "react";

import { useKitMetni } from "@/components/ui/kit-dili";

import { Button } from "./button";
import { Dialog } from "./dialog";

/**
 * Geri alınamaz eylemler için onay penceresi (sil, temizle). Telefonda Dialog gibi alttan açılır; iki düğme
 * satırı eşit paylaşır, onay sağda (başparmağın altında).
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel: confirmLabelVer,
  pending,
  confirmDisabled,
  tone = "danger",
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  pending?: boolean;
  /** Onay düğmesi geçici olarak beklesin (ör. pencerenin ön kontrolü okunurken); Vazgeç her zaman açık */
  confirmDisabled?: boolean;
  tone?: "danger" | "primary";
}) {
  const m = useKitMetni();
  const confirmLabel = confirmLabelVer ?? m.sil;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending} data-autofocus className="max-sm:bg-panel">
            {m.vazgec}
          </Button>
          <Button variant={tone} onClick={onConfirm} disabled={pending || confirmDisabled}>
            {pending ? m.bekleyin : confirmLabel}
          </Button>
        </>
      }
    >
      {/* div: açıklama bir uyarı kutusu (Notice) da taşıyabilir */}
      {description ? <div className="text-sm text-ink-mute">{description}</div> : null}
    </Dialog>
  );
}
