"use client";

import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { openingAddLabel } from "@/lib/stok-defteri/acilis-ekle";
import {
  acceptInvoicesToStock,
  addToStockLedgerOpening,
  pullInvoicesNow,
  resealStockLedger,
  sealStockLedger,
  startStockLedger,
  stopStockLedger,
  undoZeroFill,
  zeroRemainingCounts,
} from "@/server/actions/stok-defteri";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { eldekiMetin } from "./metin";

/**
 * Sürekli stoğu başlat (yönetici; docs/STOK-DEFTERI.md): onay penceresi başlangıç sayımını, ilk günü ve geri alınamaz
 * olduğunu söyler. Ay sunucunun seçtiği tek aydır (şubenin en son tam sayımı); sunucu yeniden denetler.
 */
export function StartLedgerButton({ branchId, month, title, description }: { branchId: string; month: string; title: string; description: ReactNode }) {
  const m = useMetin(eldekiMetin);
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  function confirm() {
    start(async () => {
      const res = await startStockLedger({ branchId, month });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success(m.eylem.surekliStokBasladi);
    });
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>{m.eylem.surekliStoguBaslat}</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={confirm} title={title} description={description} confirmLabel={m.eylem.baslat} tone="primary" pending={pending} />
    </>
  );
}

/** Sürekli stoğu durdur (yönetici): açık dönem kapanır, okunur kalır; yeniden başlatma yalnız daha yeni bir tam sayımla */
export function StopLedgerButton({ branchId, branchName }: { branchId: string; branchName: string }) {
  const m = useMetin(eldekiMetin);
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  function confirm() {
    start(async () => {
      const res = await stopStockLedger({ branchId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success(m.eylem.surekliStokDurduruldu);
    });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {m.eylem.durdur}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={m.eylem.surekliStokDurdurulsunMu(branchName)}
        description={m.eylem.donemKapanirVeOkunur}
        confirmLabel={m.eylem.durdur}
        pending={pending}
      />
    </>
  );
}

/**
 * "Kalan kalemleri 0 say" (yönetici, onaylı; ST1-5a): eksik sayımın boş kalemlerine 0 yazar. Onay penceresi kaç kalemin
 * sıfırlanacağını, neden gerektiğini (boş "sayılmadı"dır, tam sayım olmadan sürekli stok başlamaz) ve geri alınabileceğini söyler.
 */
export function ZeroRemainingButton({ branchId, month, monthName, missing, names }: { branchId: string; month: string; monthName: string; missing: number; names: string[] }) {
  const m = useMetin(eldekiMetin);
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  function confirm() {
    start(async () => {
      const res = await zeroRemainingCounts({ branchId, month });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success(m.eylem.kalem0Sayildi(res.data.count), { description: m.eylem.yanlissaEldekiStokBosa });
    });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {m.eylem.kalanKalemleri0Say}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={m.eylem.sayimindaKalanKalem0(monthName, missing)}
        description={
          <>
            {m.eylem.bosKalanKalemlere0(names.length ? ` (${names.join(", ")}${missing > names.length ? m.eylem.veDigerleri : ""})` : "")}
          </>
        }
        confirmLabel="0 say"
        pending={pending}
      />
    </>
  );
}

/** "Kalan kalemleri 0 say"ı geri al (yönetici): sıfırlananlar boşa döner; sonradan düzeltilen satıra dokunulmaz */
export function UndoZeroFillButton({ branchId, fillId }: { branchId: string; fillId: number }) {
  const m = useMetin(eldekiMetin);
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  function confirm() {
    start(async () => {
      const res = await undoZeroFill({ branchId, fillId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success(m.eylem.kalemBosaDonduruldu(res.data.removed));
    });
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {m.eylem.bosaDondur}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={m.eylem.sifirlananKalemlerBosaDonsun}
        description={m.eylem.kalanKalemleri0Say2}
        confirmLabel={m.eylem.bosaDondur}
        pending={pending}
      />
    </>
  );
}

/** Bekleyen faturayı stoğa ekle (yönetici): satır satır (`invoiceId`) ya da toplu (`null`: bekleyenlerin hepsi) */
export function AcceptInvoiceButton({ branchId, invoiceId, count }: { branchId: string; invoiceId: number | null; count?: number }) {
  const m = useMetin(eldekiMetin);
  const [pending, start] = useActionTransition();
  function accept() {
    start(async () => {
      const res = await acceptInvoicesToStock({ branchId, invoiceIds: invoiceId === null ? null : [invoiceId] });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.data.added === 1 ? m.eylem.faturaStogaEklendi : m.eylem.faturaStogaEklendi2(res.data.added));
    });
  }
  return (
    <Button variant="secondary" size="sm" onClick={accept} disabled={pending}>
      {invoiceId === null ? m.eylem.hepsiniStogaEkle(count ? ` (${count})` : "") : m.eylem.stogaEkle}
    </Button>
  );
}

/** "Faturaları şimdi çek" (yönetici): şubenin Paraşüt hesabını bekletmeden eşitler; günlük otomatik çekim sürer */
export function PullInvoicesButton({ branchId }: { branchId: string }) {
  const m = useMetin(eldekiMetin);
  const [pending, start] = useActionTransition();
  function pull() {
    start(async () => {
      const res = await pullInvoicesNow({ branchId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(m.eylem.faturalarCekildi, { description: m.eylem.cekimOzeti(res.data.summary, res.data.partial) || undefined });
    });
  }
  return (
    <Button variant="secondary" onClick={pull} disabled={pending} title={m.eylem.faturalariGunlukOtomatikCekimi}>
      {pending ? m.eylem.cekiliyor : m.eylem.faturalariSimdiCek}
    </Button>
  );
}

/**
 * Dönemi mühürle (yalnız yönetici; ST1-6 dilim 2b, docs/STOK-DEFTERI.md › Dönem mührü). `issue` doluysa (kapatan tam sayım yok,
 * ay bitmedi ya da mührü durduran engel var: okunamayan transfer) düğme basılamaz, nedeni kartta ve düğmenin ipucunda yazar
 * (`sealButtonIssue`: sunucunun mühür kararıyla aynı ön denetim). Onay penceresinin metni sunucuda saf işlevle kurulur
 * (`sealConfirmText`). Düğme ekrandaki açık dönemin kimliğini ve kapatan sayımın ayını gönderir: çift tıklama ya da arada başka
 * bir mühür ikinci bir dönemi, arada değişen sayım başka bir ayı mühürlemez (sunucu "zaten mühürlendi" ya da "Ekrandaki dönem
 * değişti" der); istek sürerken ikinci tıklama gönderilmez. Mühürlenemezse (`bekliyor`) nedeni pencerede kalır; kendiliğinden
 * yeniden denenmez
 */
export function SealLedgerButton({
  branchId,
  branchName,
  periodId,
  closingMonth,
  issue,
  title,
  lines,
}: {
  branchId: string;
  branchName: string;
  periodId: number;
  /** Ekrandaki kapatan sayımın ayı (yoksa düğme basılamaz) */
  closingMonth: string | null;
  issue: string | null;
  title: string;
  lines: string[];
}) {
  const m = useMetin(eldekiMetin);
  const { tarih: dateTR } = ortakBicim(useDil());
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, start] = useActionTransition();
  // Geçiş başlamadan gelen ikinci tıklama (aynı karede) ikinci istek göndermesin
  const sending = useRef(false);
  function confirm() {
    if (sending.current || !closingMonth) return;
    sending.current = true;
    setFailure(null);
    start(async () => {
      try {
        const res = await sealStockLedger({ branchId, periodId, closingMonth });
        if (!res.ok) {
          setFailure(res.error);
          return;
        }
        setOpen(false);
        toast.success(m.eylem.stokDonemiMuhurlendi(branchName), { description: m.eylem.tarihineKadarKapandiYeni(dateTR(res.data.endsOn)) });
      } finally {
        sending.current = false;
      }
    });
  }
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setFailure(null);
          setOpen(true);
        }}
        disabled={issue !== null || !closingMonth}
        title={issue ?? undefined}
      >
        {m.eylem.donemiMuhurle}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={title}
        description={
          <div className="space-y-2">
            {lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            {failure ? <Notice tone="warn" size="sm" title={m.eylem.donemMuhurlenmedi} text={failure} live="polite" /> : null}
          </div>
        }
        confirmLabel={m.eylem.muhurle}
        pending={pending}
      />
    </>
  );
}

/**
 * "Yeniden mühürle" (yönetici; ST1-6 dilim 6-3b, docs/STOK-DEFTERI.md §10d): şubenin son mühürlü dönemini kapatan ayın bugünkü
 * sayımıyla yeniden mühürler. Onay penceresi neyin değişeceğini söyler (`resealConfirmText`); düğme dönemi ve pencerenin
 * gösterdiği değişikliğin anahtarını gönderir, sunucu farklı bulursa yazmaz. Yazılmazsa neden pencerede kalır
 */
export function ResealLedgerButton({
  branchId,
  branchName,
  periodId,
  changeKey,
  issue,
  title,
  lines,
}: {
  branchId: string;
  branchName: string;
  periodId: number;
  changeKey: string;
  issue: string | null;
  title: string;
  lines: string[];
}) {
  const m = useMetin(eldekiMetin);
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, start] = useActionTransition();
  // Geçiş başlamadan gelen ikinci tıklama (aynı karede) ikinci istek göndermesin
  const sending = useRef(false);
  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    start(async () => {
      try {
        const res = await resealStockLedger({ branchId, periodId, key: changeKey });
        if (!res.ok) {
          setFailure(res.error);
          return;
        }
        setOpen(false);
        toast.success(m.eylem.stokDonemiYenidenMuhurlendi(branchName), { description: res.data.text });
      } finally {
        sending.current = false;
      }
    });
  }
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setFailure(null);
          setOpen(true);
        }}
        disabled={issue !== null}
        title={issue ?? undefined}
      >
        {m.eylem.yenidenMuhurle}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={title}
        description={
          <div className="space-y-2">
            {lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            {failure ? <Notice tone="warn" size="sm" title={m.eylem.donemYenidenMuhurlenmedi} text={failure} live="polite" /> : null}
          </div>
        }
        confirmLabel={m.eylem.yenidenMuhurle}
        pending={pending}
      />
    </>
  );
}

/**
 * "Açılışa ekle" (yönetici; docs/STOK-DEFTERI.md §10d): açık dönemin dondurulmuş açılışına, açılış ayının sayımına sonradan
 * eklenip sayılan kalemleri yalnız ekleyerek geçirir. Onay penceresi kalemleri, miktarları, kaç TL eklendiğini, eski satırların
 * değişmediğini, sayılmayanların alınmadığını ve geri alınamadığını söyler (`openingAdditionConfirmText`); düğme dönemi ve
 * pencerenin gösterdiği eklemenin anahtarını gönderir, sunucu farklı bulursa yazmaz. Yazılmazsa neden pencerede kalır
 */
export function AddOpeningButton({ branchId, branchName, periodId, addKey, title, lines }: { branchId: string; branchName: string; periodId: number; addKey: string; title: string; lines: string[] }) {
  const dil = useDil();
  const m = useMetin(eldekiMetin);
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, start] = useActionTransition();
  // Geçiş başlamadan gelen ikinci tıklama (aynı karede) ikinci istek göndermesin
  const sending = useRef(false);
  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    start(async () => {
      try {
        const res = await addToStockLedgerOpening({ branchId, periodId, key: addKey });
        if (!res.ok) {
          setFailure(res.error);
          return;
        }
        setOpen(false);
        toast.success(m.eylem.kalemlerAcilisaEklendi(branchName), { description: res.data.text });
      } finally {
        sending.current = false;
      }
    });
  }
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          setFailure(null);
          setOpen(true);
        }}
      >
        {openingAddLabel(dil)}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={title}
        description={
          <div className="space-y-2">
            {lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            {failure ? <Notice tone="warn" size="sm" title={m.eylem.acilisaEklenmedi} text={failure} live="polite" /> : null}
          </div>
        }
        confirmLabel={openingAddLabel(dil)}
        pending={pending}
      />
    </>
  );
}
