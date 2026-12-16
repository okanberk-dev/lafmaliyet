"use client";

import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { dateTR } from "@/lib/format";
import { OPENING_ADD_LABEL } from "@/lib/stok-defteri/acilis-ekle";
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

/**
 * Sürekli stoğu başlat (yönetici; docs/STOK-DEFTERI.md): onay penceresi başlangıç sayımını, ilk günü ve geri alınamaz
 * olduğunu söyler. Ay sunucunun seçtiği tek aydır (şubenin en son tam sayımı); sunucu yeniden denetler.
 */
export function StartLedgerButton({ branchId, month, title, description }: { branchId: string; month: string; title: string; description: ReactNode }) {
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
      toast.success("Sürekli stok başladı");
    });
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>Sürekli stoğu başlat</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={confirm} title={title} description={description} confirmLabel="Başlat" tone="primary" pending={pending} />
    </>
  );
}

/** Sürekli stoğu durdur (yönetici): açık dönem kapanır, okunur kalır; yeniden başlatma yalnız daha yeni bir tam sayımla */
export function StopLedgerButton({ branchId, branchName }: { branchId: string; branchName: string }) {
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
      toast.success("Sürekli stok durduruldu");
    });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Durdur
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={`${branchName}: sürekli stok durdurulsun mu?`}
        description="Dönem kapanır ve okunur kalır; hiçbir kayıt silinmez, Stok sayımı ve Gelir-gider değişmez. Yeniden başlatmak için daha yeni bir tam sayım gerekir."
        confirmLabel="Durdur"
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
      toast.success(`${res.data.count} kalem 0 sayıldı`, { description: "Yanlışsa Eldeki stok'tan boşa döndürebilirsiniz." });
    });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Kalan kalemleri 0 say
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={`${monthName} sayımında kalan ${missing} kalem 0 sayılsın mı?`}
        description={
          <>
            Boş kalan kalemlere 0 yazılır{names.length ? ` (${names.join(", ")}${missing > names.length ? " ve diğerleri" : ""})` : ""}. Boş “sayılmadı” demektir ve sürekli stok tam sayım olmadan başlamaz;
            0 ise o kalem stokta yok sayılır, satışta eksiye düşebilir. Gerçekten bitmemiş kalem varsa önce onu sayın. Yazılan sıfırlar sürekli stok başlamadan
            boşa döndürülebilir.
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
      toast.success(`${res.data.removed} kalem boşa döndürüldü`);
    });
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Boşa döndür
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title="Sıfırlanan kalemler boşa dönsün mü?"
        description="“Kalan kalemleri 0 say” ile yazılan 0'lar silinir, o kalemler yeniden “sayılmadı” olur. Sonradan sayılıp düzeltilmiş kaleme dokunulmaz."
        confirmLabel="Boşa döndür"
        pending={pending}
      />
    </>
  );
}

/** Bekleyen faturayı stoğa ekle (yönetici): satır satır (`invoiceId`) ya da toplu (`null`: bekleyenlerin hepsi) */
export function AcceptInvoiceButton({ branchId, invoiceId, count }: { branchId: string; invoiceId: number | null; count?: number }) {
  const [pending, start] = useActionTransition();
  function accept() {
    start(async () => {
      const res = await acceptInvoicesToStock({ branchId, invoiceIds: invoiceId === null ? null : [invoiceId] });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.data.added === 1 ? "Fatura stoğa eklendi" : `${res.data.added} fatura stoğa eklendi`);
    });
  }
  return (
    <Button variant="secondary" size="sm" onClick={accept} disabled={pending}>
      {invoiceId === null ? `Hepsini stoğa ekle${count ? ` (${count})` : ""}` : "Stoğa ekle"}
    </Button>
  );
}

/** "Faturaları şimdi çek" (yönetici): şubenin Paraşüt hesabını bekletmeden eşitler; günlük otomatik çekim sürer */
export function PullInvoicesButton({ branchId }: { branchId: string }) {
  const [pending, start] = useActionTransition();
  function pull() {
    start(async () => {
      const res = await pullInvoicesNow({ branchId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Faturalar çekildi", { description: res.data.summary });
    });
  }
  return (
    <Button variant="secondary" onClick={pull} disabled={pending} title="Faturaları günlük otomatik çekimi beklemeden şimdi alır. Arka arkaya en az 2 dakika arayla.">
      {pending ? "Çekiliyor…" : "Faturaları şimdi çek"}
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
        toast.success(`${branchName}: stok dönemi mühürlendi`, { description: `${dateTR(res.data.endsOn)} tarihine kadar kapandı; yeni dönem açıldı.` });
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
        Dönemi mühürle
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
            {failure ? <Notice tone="warn" size="sm" title="Dönem mühürlenmedi" text={failure} live="polite" /> : null}
          </div>
        }
        confirmLabel="Mühürle"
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
        toast.success(`${branchName}: stok dönemi yeniden mühürlendi`, { description: res.data.text });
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
        Yeniden mühürle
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
            {failure ? <Notice tone="warn" size="sm" title="Dönem yeniden mühürlenmedi" text={failure} live="polite" /> : null}
          </div>
        }
        confirmLabel="Yeniden mühürle"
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
        toast.success(`${branchName}: kalemler açılışa eklendi`, { description: res.data.text });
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
        {OPENING_ADD_LABEL}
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
            {failure ? <Notice tone="warn" size="sm" title="Açılışa eklenmedi" text={failure} live="polite" /> : null}
          </div>
        }
        confirmLabel={OPENING_ADD_LABEL}
        pending={pending}
      />
    </>
  );
}
