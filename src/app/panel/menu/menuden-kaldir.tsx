"use client";

import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { locativeTR } from "@/lib/format";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { hepsiEtiketi, type MenuKalemi, yalnizKaldirEngeli } from "@/lib/menu/menu-sayfasi";
import type { MenuKaynagi } from "@/lib/menu/pos-menu";
import { HOME_BRANCH_ID } from "@/lib/prices/branch";
import { pinnedOnAddText } from "@/lib/prices/pin";
import { archiveConfirmText, branchOffConfirmText, restoreConfirmText } from "@/lib/site-menu/item-writes";
import { setProductBranch, setProductCustomerMenu } from "@/server/actions/sale-item-branches";
import { setProductMenuRemoved } from "@/server/actions/urun-menusu";

interface Sube {
  id: string;
  ad: string;
}

/** Tek şubede sat / satma: siteli üründe önce sitede, yalnız panelde olan üründe panelin kaydı (ürün kartının düğmesiyle aynı eylem) */
const subedeSat = (kalem: MenuKalemi, sube: Sube, satilsin: boolean) =>
  kalem.bagli
    ? setProductCustomerMenu({ productId: kalem.productId, branchId: sube.id, listed: satilsin })
    : setProductBranch({ productId: kalem.productId, branchId: sube.id, onMenu: satilsin });

const KASAYA = (kalem: MenuKalemi, kaynak: MenuKaynagi, kalkar: boolean) =>
  kalem.bagli
    ? `Müşteri menüsünde hemen, kasada gün açıkken birkaç dakika içinde ${kalkar ? "kalkar" : "yeniden görünür"}.`
    : kaynak === "site"
      ? "Bu şubenin kasası menüyü siteden aldığı için kasada bir şey değişmez."
      : `Kasa gün açıkken birkaç dakika içinde ${kalkar ? "kaldırır" : "alır"}.`;

/** "Menüden kaldır": kalem başka şubede de satılıyorsa yalnız bu şube mi, hepsi mi sorulur */
export function KaldirPenceresi({ kalem, sube, kaynak, onClose }: { kalem: MenuKalemi; sube: Sube; kaynak: MenuKaynagi; onClose: () => void }) {
  const [kapsam, setKapsam] = useState<"yalniz" | "hepsi">("yalniz");
  const [busy, setBusy] = useState(false);
  const cok = kalem.digerleri.length > 0;
  const yalniz = cok && kapsam === "yalniz";
  const engel = yalniz ? yalnizKaldirEngeli(kalem, sube) : null;

  async function kaldir() {
    setBusy(true);
    const res = await tryAction<{ ok: true; data: { changed: boolean } } | { ok: false; error: string }>(() => (yalniz ? subedeSat(kalem, sube, false) : setProductMenuRemoved({ productId: kalem.productId, removed: true })));
    setBusy(false);
    if (!res) return;
    onClose();
    if (!res.ok) return void toast.error(res.error);
    if (!res.data.changed) return void toast.info(`${kalem.ad} zaten menüde değil`);
    toast.success(yalniz ? `${kalem.ad} ${locativeTR(sube.ad)} menüden kalktı` : `${kalem.ad} menüden kalktı`, { description: KASAYA(kalem, kaynak, true) });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Menüden kaldırılsın mı?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} data-autofocus className="max-sm:bg-panel">
            Vazgeç
          </Button>
          <Button variant="danger" onClick={() => void kaldir()} disabled={busy || engel !== null}>
            {busy ? "Bekleyin…" : "Menüden kaldır"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {cok ? (
          <div className="space-y-1.5">
            <p className="text-[13px] font-medium text-ink-soft">Nerede kalksın?</p>
            <Segmented
              stretch
              label="Nerede kalksın?"
              value={kapsam}
              onChange={setKapsam}
              options={[
                { value: "yalniz", label: `Yalnız ${sube.ad}` },
                { value: "hepsi", label: hepsiEtiketi(kalem.digerleri.length + 1) },
              ]}
            />
          </div>
        ) : null}
        {engel ? (
          <Notice tone="neutral" size="sm" title={`Yalnız ${sube.ad} menüsünden kaldırılamıyor`} text={engel} action={<NoticeLink href="/panel/urunler/fiyatlar">Fiyatlar</NoticeLink>} />
        ) : (
          <p className="text-sm leading-relaxed text-ink-soft">
            {yalniz
              ? branchOffConfirmText(kalem.ad, sube.ad, { bound: kalem.bagli, home: sube.id === HOME_BRANCH_ID, geri: "“Menüde olmayanlar” bölümünden" })
              : archiveConfirmText(kalem.ad, { bound: kalem.bagli, branches: [sube.ad, ...kalem.digerleri.map((d) => d.ad)].join(" ve ") })}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** "Geri koy": her şubeden kaldırılmış kalem eski hâliyle döner, yalnız bu şubede kapalı kalem bu şubede açılır */
export function GeriKoyPenceresi({ kalem, sube, kaynak, onClose }: { kalem: MenuKalemi; sube: Sube; kaynak: MenuKaynagi; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const her = kalem.kapali === "her-sube";

  async function geriKoy() {
    setBusy(true);
    const res = await tryAction<{ ok: true; data: { changed: boolean; pinned?: Parameters<typeof pinnedOnAddText>[1] | null; pinError?: string | null } } | { ok: false; error: string }>(() =>
      her ? setProductMenuRemoved({ productId: kalem.productId, removed: false }) : subedeSat(kalem, sube, true),
    );
    // Kaldırılmadan önce bu şubede ayrıca kapatılmış ürün geri konunca burada kapalı kalırdı: basılan şubede de açılır
    const burada = her && res?.ok ? await tryAction<{ ok: true; data: { changed: boolean } } | { ok: false; error: string }>(() => subedeSat(kalem, sube, true)) : null;
    setBusy(false);
    if (!res) return;
    onClose();
    if (!res.ok) return void toast.error(res.error);
    if (burada && !burada.ok) return void toast.message(`${kalem.ad} menüye geri kondu, ${locativeTR(sube.ad)} kapalı kaldı`, { description: burada.error, duration: 15_000 });
    if (!res.data.changed && !(burada?.ok && burada.data.changed)) return void toast.info(`${kalem.ad} zaten menüde`);
    const baslik = her ? `${kalem.ad} menüye geri kondu` : `${kalem.ad} ${locativeTR(sube.ad)} menüye geri kondu`;
    // Ürün geri kondu ama bugünkü fiyatı şubeye sabitlenemedi: sunucu ne olduğunu ve yolunu söyler (İşlem geçmişi'ne de yazar)
    if (res.data.pinError) return void toast.message(baslik, { description: res.data.pinError, duration: 15_000 });
    toast.success(baslik, { description: `${KASAYA(kalem, kaynak, false)}${res.data.pinned ? ` ${pinnedOnAddText(sube.ad, res.data.pinned)}` : ""}` });
  }

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={() => void geriKoy()}
      pending={busy}
      tone="primary"
      title="Menüye geri konsun mu?"
      confirmLabel="Geri koy"
      description={
        her
          ? kalem.bagli
            ? restoreConfirmText(kalem.ad)
            : `${kalem.ad} daha önce satıldığı şubelerin kasasında eski fiyatıyla yeniden satılır.`
          : kalem.bagli
            ? `${kalem.ad} ${locativeTR(sube.ad)} yeniden satılır: kasada, uygulamada ve masa QR'ında. Öbür şubeler değişmez.`
            : `${kalem.ad} ${sube.ad} kasasında yeniden satılır. Öbür şubeler değişmez.`
      }
    />
  );
}
