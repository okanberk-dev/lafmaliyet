"use client";

import { useState, type ReactNode } from "react";

import { Dialog } from "@/components/ui/dialog";

/**
 * Genel bakış'taki ay sonu tahmininin açılır penceresi: kartın büyük kâr / zarar paneli (`panel`, sunucuda çizilir)
 * düğmedir; dokununca "Bugüne kadar", "Böyle giderse ay sonu" ve "Zarar etmemek için" blokları (`children`, sunucuda
 * çizilir) pencerede açılır. Rakamlar burada hesaplanmaz.
 */
export function AySonuDetay({ title, description, panel, children }: { title: string; description?: string; panel: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="group/ays block h-full w-full cursor-pointer rounded-card text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {panel}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title} description={description} size="xl">
        {children}
      </Dialog>
    </>
  );
}
