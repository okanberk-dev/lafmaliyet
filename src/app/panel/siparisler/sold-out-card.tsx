"use client";

import { LoaderCircle, PackageX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useClock } from "@/components/panel/live/clock";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/form";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { STAFF_TOGGLE_LIMIT, soldOutAllBranchesText, soldOutMeta, soldOutWhen, type SoldOutEntry } from "@/lib/site-menu/sold-out";
import { siparisMetin } from "@/lib/site-orders/siparis-metin";
import { holdSoldOut, setSoldOut } from "@/server/actions/menu-status";

import { siteNameDiffers, soldOutHits } from "./sold-out-search";

/** Başarılı bir dokunuştan sonra satırın düğmesi bu kadar kapalı kalır (çift dokunuş açıp kapatmasın) */
const ROW_LOCK_MS = 1_500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Bildirimin kimliği ürünün ve işindir: bir işin reddi, ötekinin "yapılmış olabilir" kartının arkasında kalmaz */
type Is = "kapat" | "ac" | "tut";
const kart = (id: string, is: Is) => `tukendi-${id}-${is}`;
/** İş oldu: üçü de ürünün aynı durumunu yazar, öteki ikisinin kartı kapanır. Dönen: işin kendi kartı */
const oldu = (id: string, is: Is): string => {
  for (const x of ["kapat", "ac", "tut"] as const) if (x !== is) toast.dismiss(kart(id, x));
  return kart(id, is);
};

/**
 * Siparişler ekranının "Tükenenler" kartı (dalga 10 §2.1; docs/SITE-MENU.md › Personel: Tükendi / Satışa aç; 22 Kasım
 * 2026'da Karaoke ekranından buraya taşındı: tükenen ürün uygulama siparişinin işi, karaokenin değil). Biten ürün
 * sitede, uygulamada ve QR menüde "Tükendi" yapılır (M ve L birlikte), gelince "Satışa aç". Kartta yalnız bu kartla
 * kapatılıp kaydı hâlâ geçerli ürünler durur; "Tükendi işaretle" penceresi yalnız kapatır. Personel yöneticinin
 * kapattığını açamaz; yönetici her kapalıyı açar ve "Kapalı tut" ile kaydı düşürür. Onay sorulmaz; fiyat yok. Birden çok
 * şube açıkken pencere ürünün bütün şubelerde kapandığını söyler (sitede şube başına durum yok); şubesine kilitli
 * personelin "Tükendi"si önce onay ister (`lockedStaff`; şube kapsamı C P1-7).
 */
export function SoldOutCard({
  role,
  entries,
  serverNow,
  branches = [],
  baskaSube = false,
  lockedStaff = false,
  siteWide = null,
}: {
  role: Role;
  entries: SoldOutEntry[];
  serverNow: number;
  /** Açık şubelerin adları (birden çoksa "Bütün şubelerde kapanır") */
  branches?: string[];
  /** Kişinin görmediği açık şube de var (şubelerle sınırlı yönetici): adı yazılmadan "Bütün şubelerde kapanır" */
  baskaSube?: boolean;
  /** Şubesine kilitli personel ve birden çok şube açık: Tükendi önce onay ister */
  lockedStaff?: boolean;
  /** Tek şube seçiliyken "Bütün şubeler" rozeti (site şubeyi göndermiyor; şube ayrımı parça 6, siteWideBadge) */
  siteWide?: string | null;
}) {
  const dil = useDil();
  const m = useMetin(siparisMetin);
  const { num } = useBicim();
  // yönetici-kapsamı: isletme düzey sayfadan (isletmeDuzeyi)
  const admin = role === "admin";
  const allText = soldOutAllBranchesText(branches, dil, baskaSube);
  const [confirming, setConfirming] = useState<Pick<SoldOutEntry, "id" | "name"> | null>(null);
  const clock = useClock(60_000);
  const now = new Date(clock || serverNow);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [locked, setLocked] = useState<ReadonlySet<string>>(() => new Set());
  const [, run] = useActionTransition();
  const lastToggle = useRef(new Map<string, number>());
  const ref = useRef<HTMLElement>(null);
  const onCard = entries.filter((e) => e.state === "card");

  // Bugün'den #tukenenler ile gelinince: kart yerleşince görünür alana
  useEffect(() => {
    if (window.location.hash === "#tukenenler") ref.current?.scrollIntoView({ block: "start" });
  }, []);

  function lockRow(id: string) {
    setLocked((s) => new Set(s).add(id));
    setTimeout(
      () =>
        setLocked((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        }),
      ROW_LOCK_MS,
    );
  }

  /** Tek dokunuş: Tükendi (soldOut) ya da Satışa aç; sonuç bildirimle, Tükendi'nin "Geri al"ıyla */
  function toggle(entry: Pick<SoldOutEntry, "id" | "name">, soldOut: boolean) {
    if (busy || locked.has(entry.id)) return;
    const is: Is = soldOut ? "kapat" : "ac";
    setBusy(entry.id);
    run(async () => {
      try {
        // Aynı kalemde iki işlem arasında sunucunun beklediği süre (Geri al hemen basılırsa)
        const wait = (lastToggle.current.get(entry.id) ?? 0) + STAFF_TOGGLE_LIMIT.perItemMs + 100 - Date.now();
        if (wait > 0) await sleep(wait);
        const res = await setSoldOut({ siteMenuId: entry.id, soldOut });
        if (!res.ok) {
          toast.error(res.error, { id: kart(entry.id, is) });
          return;
        }
        lastToggle.current.set(entry.id, Date.now());
        lockRow(entry.id);
        const id = oldu(entry.id, is);
        if (!res.data.changed) toast(res.data.message, { id });
        else if (soldOut) {
          toast.success(res.data.message, {
            id,
            description: m.laffogatoNetUygulamaVe,
            action: { label: m.geriAl, onClick: () => toggle(entry, false) },
          });
        } else toast.success(res.data.message, { id });
      } finally {
        setBusy(null);
      }
    });
  }

  function hold(entry: SoldOutEntry) {
    if (busy) return;
    setBusy(entry.id);
    run(async () => {
      try {
        const res = await holdSoldOut({ siteMenuId: entry.id });
        if (!res.ok) toast.error(res.error, { id: kart(entry.id, "tut") });
        else toast.success(res.data.message, { id: oldu(entry.id, "tut") });
      } finally {
        setBusy(null);
      }
    });
  }

  const button = (
    <Button variant="secondary" size="sm" className="pointer-coarse:h-11" onClick={() => setOpen(true)}>
      {m.tukendiIsaretle}
    </Button>
  );

  return (
    <Card id="tukenenler" ref={ref} className="scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-ink [&>svg]:size-[18px] [&>svg]:stroke-[1.75]">
            <PackageX aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base leading-6 font-semibold tracking-tight text-ink">
              {m.tukenenler}
              {onCard.length ? <Badge tone="amber">{num(onCard.length)}</Badge> : null}
              {siteWide ? <Badge tone="gray">{siteWide}</Badge> : null}
            </h2>
            {onCard.length ? null : <p className="text-[13px] leading-5 text-ink-mute">{m.bitenUrunYok}</p>}
          </div>
        </div>
        {button}
      </div>
      {onCard.length ? (
        <ul className="mx-5 mb-5 divide-y divide-line rounded-card bg-surface ring-1 ring-line" aria-label={m.tukenenUrunler}>
          {onCard.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{e.name}</p>
                <p className="truncate text-[13px] text-ink-mute">{soldOutMeta(e, now, dil)}</p>
              </div>
              {admin ? (
                <Button variant="ghost" size="sm" className="pointer-coarse:min-h-11" disabled={busy !== null} onClick={() => hold(e)}>
                  {m.kapaliTut}
                </Button>
              ) : null}
              <Button variant="secondary" size="sm" className="min-h-11" disabled={busy !== null || locked.has(e.id)} onClick={() => toggle(e, false)}>
                {busy === e.id ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : null}
                {m.satisaAc}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <SoldOutDialog
        open={open}
        onClose={() => setOpen(false)}
        entries={entries}
        admin={admin}
        now={now}
        busy={busy}
        locked={locked}
        allText={allText}
        onToggle={(e, soldOut) => (soldOut && lockedStaff && allText ? setConfirming(e) : toggle(e, soldOut))}
      />
      <ConfirmDialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          const e = confirming;
          setConfirming(null);
          if (e) toggle(e, true);
        }}
        title={confirming ? m.tukendiYapilsinMi(confirming.name) : ""}
        description={allText}
        confirmLabel={m.tukendi}
        tone="primary"
      />
    </Card>
  );
}

/** Durum rozeti: satışta, kartla kapatıldı, yöneticinin kapattığı, sonra sitede değişti */
function stateBadge(e: SoldOutEntry, now: Date, dil: Dil = "tr") {
  const m = siparisMetin(dil);
  if (e.state === "on") return <Badge tone="green">{m.satista}</Badge>;
  if (e.state === "card" && e.marker) return <Badge tone="amber">{m.tukendi2(e.marker.by, soldOutWhen(e.marker.at, now, dil))}</Badge>;
  if (e.state === "drifted" && e.marker) return <Badge className="whitespace-normal">{m.tukendiYaptiSonraSitede(e.marker.by)}</Badge>;
  return <Badge>{m.kapaliYoneticiAcar}</Badge>;
}

/**
 * "Tükendi işaretle" penceresi: ürünler sitenin kategorilerine göre, arama panel ve sitedeki adda. Yalnız kapatır;
 * açma kartın gövdesinden. Yönetici kayıtsız kapalıyı da buradan açar.
 */
function SoldOutDialog({
  open,
  onClose,
  entries,
  admin,
  now,
  busy,
  locked,
  allText,
  onToggle,
}: {
  open: boolean;
  onClose: () => void;
  entries: SoldOutEntry[];
  admin: boolean;
  now: Date;
  busy: string | null;
  locked: ReadonlySet<string>;
  /** Birden çok şube açıkken "Bütün şubelerde kapanır" */
  allText: string | null;
  onToggle: (e: SoldOutEntry, soldOut: boolean) => void;
}) {
  const dil = useDil();
  const m = useMetin(siparisMetin);
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const hits = soldOutHits(entries, query);
    const map = new Map<string, SoldOutEntry[]>();
    for (const e of hits) map.set(e.category || m.diger, [...(map.get(e.category || m.diger) ?? []), e]);
    return [...map];
  }, [m, entries, query]);

  return (
    <Dialog open={open} onClose={onClose} title={m.tukendiIsaretle} description={allText ? `${m.sitedeBoyBoyDurum} ${allText}` : m.sitedeBoyBoyDurum} size="lg">
      <div className="space-y-4">
        <SearchInput placeholder={m.urunAra} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={m.urunAra} />
        {groups.length ? (
          groups.map(([category, list]) => (
            <section key={category} aria-label={category}>
              <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-ink-mute uppercase">{category}</h3>
              <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
                {list.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {e.name}
                        {e.sizes.length > 1 ? <span className="ml-1.5 text-[13px] font-normal text-ink-mute">{e.sizes.join(" · ")}</span> : null}
                      </p>
                      {siteNameDiffers(e) ? <p className="truncate text-[13px] text-ink-mute">{m.sitede(e.siteName)}</p> : null}
                      <div className="mt-1">{stateBadge(e, now, dil)}</div>
                    </div>
                    {e.state === "on" ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy !== null || locked.has(e.id)}
                        onClick={() => onToggle(e, true)}
                      >
                        {busy === e.id ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : null}
                        {m.tukendi}
                      </Button>
                    ) : admin && e.state !== "card" && e.reopenable ? (
                      <Button variant="ghost" size="sm" disabled={busy !== null || locked.has(e.id)} onClick={() => onToggle(e, false)}>
                        {m.satisaAc}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="rounded-card bg-surface px-4 py-3 text-sm text-ink-mute ring-1 ring-line">{query ? m.buAdlaUrunYok : m.siteyeBagliUrunYok}</p>
        )}
      </div>
    </Dialog>
  );
}
