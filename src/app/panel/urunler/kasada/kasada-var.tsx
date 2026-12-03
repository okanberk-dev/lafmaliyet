"use client";

import { Link2, Plus, Store } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { baglaHedefleri, paneleAlTaslagi, type KasadaVarSatiri, type PanelBoy } from "@/lib/asilpos/yerel-urunler";
import { cleanName, nameKey } from "@/lib/count-item";
import { dateTimeTR, num, tl } from "@/lib/format";
import { bindLocalProduct, takeLocalProduct } from "@/server/actions/kasada-var";

import { productHref } from "../logic";

/** Şubenin bölümü: kasanın listesi panelle karşılaştırılmış */
export interface KasadaVarBolum {
  branchId: string;
  branchName: string;
  /** Kasanın listesi (anı ve sayıları); null: bu şubenin kasası liste göndermedi */
  liste: { at: string; alindi: string; total: number; truncated: number } | null;
  satirlar: KasadaVarSatiri[];
  bagli: number;
  /** Kasa menüyü siteden (ya da kendisinden) alıyor: "Panele al" ürünü şubenin menüsüne koyar */
  menuyeGirer: boolean;
  /** Kasanın geçiş raporundaki "Kasada var, panelde yok" satırları (siteden gelmiş ürünler) */
  rapor: { at: string; satirlar: { ad: string; detay: string; siteMenuId: string | null }[] } | null;
}

const money = (v: number) => tl(v, Number.isInteger(v) ? 0 : 2);
const fiyatlar = (u: KasadaVarSatiri["urun"]) => (u.priceL !== null ? `${money(u.price)} / ${money(u.priceL)}` : money(u.price));
const DURUM_ADI: Record<KasadaVarSatiri["durum"], string> = { yok: "Panelde yok", "ayni-ad": "Panelde aynı adla var", ikiz: "İkizi var" };

/**
 * Ürünler › "Kasada var, panelde yok" (HER-ÜRÜN; kasa K7): kasada açılmış, panelde karşılığı olmayan ürünler şube şube.
 * "Panele al" ürünü panelde açar (kasanın adı, fiyatı ve satır adlarıyla; reçete boş), "Bağla" aynı adlı panel ürününe
 * bağlar. İkizli ürünün eylemi yok (kasada yerel kopya gizlenince listeden düşer). Kasaya hiçbir şey yazılmaz.
 */
export function KasadaVar({ bolumler, categories, siteVisible }: { bolumler: KasadaVarBolum[]; categories: { id: number; name: string }[]; siteVisible: boolean }) {
  const [alFor, setAlFor] = useState<{ bolum: KasadaVarBolum; satir: KasadaVarSatiri } | null>(null);
  const [baglaFor, setBaglaFor] = useState<{ bolum: KasadaVarBolum; satir: KasadaVarSatiri } | null>(null);
  const [busy, setBusy] = useState(false);

  async function bagla() {
    if (!baglaFor) return;
    setBusy(true);
    const res = await tryAction(() => bindLocalProduct({ branchId: baglaFor.bolum.branchId, kasaId: baglaFor.satir.urun.id }));
    setBusy(false);
    if (!res) return;
    setBaglaFor(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${baglaFor.satir.urun.name} bağlandı`, {
      description: `${res.data.names.map((n) => `${n.posName} → ${n.product}`).join(", ")}${res.data.lines ? ` · ${num(res.data.lines)} geçmiş satır bağlandı` : ""}`,
    });
  }

  if (!bolumler.length) {
    return (
      <Card>
        <EmptyState icon={<Store />} title="Şube yok" description="Kasası olan bir şube seçin ya da Tümü'ne geçin." />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {bolumler.map((b) => (
        <Card key={b.branchId}>
          <CardHeader
            icon={<Store />}
            title={`${b.branchName} kasası`}
            description={
              b.liste
                ? `Kasada açılmış ürünler; son liste ${dateTimeTR(b.liste.at)} gün sonuyla geldi. ${num(b.liste.total)} ürünün ${num(b.bagli)} tanesi panelde bağlı.`
                : "Bu şubenin kasası ürün listesini henüz göndermedi. Kasa güncellenince her gün sonuyla gönderir; liste gelene dek burada bir şey görünmez."
            }
          />
          {b.liste?.truncated ? (
            <Notice tone="warn" size="sm" className="mx-5 mb-3" title={`${num(b.liste.truncated)} ürün listeye sığmadı`} text="Kasa listeyi gün sonuna sığdırmak için kısalttı; sonraki gün sonunda yeniden gelir." />
          ) : null}
          {b.liste ? (
            b.satirlar.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {b.satirlar.map((r) => (
                  <li key={r.urun.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 max-sm:basis-full">
                      <span className="font-medium text-ink">{r.urun.name}</span>
                      <span className="block text-xs text-ink-mute">
                        {r.urun.category ?? "Kategorisiz"} · kasada {r.acik.join(", ")}
                        {r.durum === "ikiz" && r.urun.twin ? ` · ${r.urun.twin.source === "panel" ? "panelden" : "siteden"} gelen “${r.urun.twin.name}” ile ikiz` : null}
                        {r.durum === "ayni-ad" ? ` · panelde ${r.ayniAd.map((p) => `${p.name} · ${p.size}`).join(", ")}` : null}
                      </span>
                    </span>
                    <span className="text-xs text-ink-mute tabular">{fiyatlar(r.urun)}</span>
                    {!r.urun.active ? <Badge tone="amber">Tükendi</Badge> : null}
                    {r.urun.hidden ? <Badge tone="gray">Kasada gizli</Badge> : null}
                    <Badge tone={r.durum === "ikiz" ? "amber" : r.durum === "ayni-ad" ? "blue" : "red"}>{DURUM_ADI[r.durum]}</Badge>
                    {r.durum === "yok" ? (
                      <Button size="xs" variant="secondary" className="max-sm:ml-auto" onClick={() => setAlFor({ bolum: b, satir: r })}>
                        <Plus size={13} aria-hidden="true" /> Panele al
                      </Button>
                    ) : r.durum === "ayni-ad" ? (
                      <Button size="xs" variant="secondary" className="max-sm:ml-auto" onClick={() => setBaglaFor({ bolum: b, satir: r })}>
                        <Link2 size={13} aria-hidden="true" /> Bağla
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Store />} title="Kasadaki her ürün panelde bağlı" />
            )
          ) : null}
          {b.rapor?.satirlar.length ? (
            <div className="border-t border-line px-5 py-3 text-sm">
              <p className="font-medium text-ink">Siteden gelmiş, panelin bu şubeye listesinde yok ({num(b.rapor.satirlar.length)})</p>
              <p className="text-xs text-ink-mute">
                Kasanın geçiş raporundan ({dateTimeTR(b.rapor.at)}). Panelde ürünü yoksa{" "}
                {siteVisible ? (
                  <Link href="/panel/urunler/site?sekme=site" className="font-medium underline underline-offset-2">
                    Site menüsü › Yalnız sitede
                  </Link>
                ) : (
                  "Site menüsü › Yalnız sitede"
                )}
                ’den açılır; varsa ürün kartında şubesi düzeltilir.
              </p>
              <ul className="mt-2 space-y-1 text-xs">
                {b.rapor.satirlar.map((x, i) => (
                  <li key={`${x.ad}-${i}`}>
                    <span className="font-medium text-ink">{x.ad}</span>
                    {x.siteMenuId ? <span className="text-ink-mute"> · {x.siteMenuId}</span> : null} · {x.detay}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      ))}

      {alFor ? <PaneleAlDialog bolum={alFor.bolum} satir={alFor.satir} categories={categories} onClose={() => setAlFor(null)} /> : null}

      <ConfirmDialog
        open={baglaFor !== null}
        onClose={() => setBaglaFor(null)}
        onConfirm={() => void bagla()}
        pending={busy}
        tone="primary"
        title="Kasanın ürünü panelde aynı adlı ürüne bağlansın mı?"
        confirmLabel="Bağla"
        description={baglaFor ? baglaMetni(baglaFor.satir) : undefined}
      />
    </div>
  );
}

/** "Bağla" onayının metni: hangi satır adı hangi ürüne */
function baglaMetni(satir: KasadaVarSatiri): string {
  const ad = (id: number | null) => {
    const p = satir.ayniAd.find((x) => x.id === id);
    return p ? `${p.name} · ${p.size}` : "bulunamadı (Satışlar › Ürünle eşleştir'den elle)";
  };
  const hedef = baglaHedefleri(satir.urun, satir.acik, satir.ayniAd).map((h) => `“${h.posName}” → ${ad(h.productId)}`);
  return `${hedef.join(", ")}. Bu adla gelen gün sonu satırları (geçmişte ürünsüz kalanlar da) bu ürüne yazılır. Fiyat, menü ve kasa değişmez.`;
}

/** "Panele al" penceresi: ad (düzeltilebilir), kategori, boylar; fiyat kasanın */
function PaneleAlDialog({ bolum, satir, categories, onClose }: { bolum: KasadaVarBolum; satir: KasadaVarSatiri; categories: { id: number; name: string }[]; onClose: () => void }) {
  const formId = useId();
  const draft = useMemo(() => paneleAlTaslagi(satir.urun, categories), [satir, categories]);
  const [name, setName] = useState(draft.name);
  const [categoryId, setCategoryId] = useState<number | null>(draft.categoryId);
  const [sizes, setSizes] = useState<PanelBoy[]>(draft.rows.map((r) => r.size));
  const [busy, setBusy] = useState(false);
  const clean = cleanName(name);
  const dup = new Set(sizes).size !== sizes.length;
  const ready = !busy && clean.length >= 2 && categoryId !== null && !dup && nameKey(clean) !== "";
  const close = () => {
    if (!busy) onClose();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || categoryId === null) return;
    setBusy(true);
    const res = await tryAction(
      () => takeLocalProduct({ branchId: bolum.branchId, kasaId: satir.urun.id, name: clean, categoryId, rows: draft.rows.map((r, i) => ({ posName: r.posName, size: sizes[i] })) }),
      { maybeSaved: true },
    );
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${clean} panelde açıldı`, {
      description: `${res.data.created.map((c) => `${c.size} ${money(c.price)}`).join(", ")}: kasanın fiyatı. ${res.data.onMenu ? `${bolum.branchName} menüsünde.` : "Şubesiz açıldı."}${
        res.data.lines ? ` ${num(res.data.lines)} geçmiş satır bağlandı.` : ""
      } Reçetesini ürün kartında girin.`,
      action: { label: "Ürüne git", onClick: () => window.location.assign(productHref(res.data.created[0].productId)) },
    });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={close}
      title="Panele al"
      description={`${bolum.branchName} kasasında açılmış “${satir.urun.name}” panelde açılır; kasanın satırları ona bağlanır. Fiyat kasanındır.`}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Vazgeç
          </Button>
          <Button type="submit" form={formId} disabled={!ready}>
            {busy ? "Açılıyor…" : "Panelde aç ve bağla"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4 pb-3" noValidate>
        <Field label="Ürün adı" htmlFor="ka-name" error={clean && clean.length < 2 ? "Ürün adı en az 2 harf olmalı" : undefined} hint="Panelde görünecek ad (düzgün yazımla); kasadaki ad değişmez">
          <Input id="ka-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required data-autofocus autoComplete="off" />
        </Field>
        <Field label="Kategori" htmlFor="ka-cat" hint={satir.urun.category ? `Kasada: ${satir.urun.category}` : "Kasada kategorisiz"}>
          <Select id="ka-cat" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Kategori seçin</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="space-y-2">
          {draft.rows.map((r, i) => (
            <div key={r.posName} className="grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-3">
              <Field label={`Kasada “${r.posName}” · ${money(r.price)}`} htmlFor={`ka-size-${i}`} error={dup && i === 1 ? "İki satıra aynı boy seçildi" : undefined}>
                <Select id={`ka-size-${i}`} value={sizes[i]} onChange={(e) => setSizes((s) => s.map((x, j) => (j === i ? (e.target.value as PanelBoy) : x)))}>
                  <option value="M">M</option>
                  <option value="L">L</option>
                  <option value="Tek">Tek</option>
                </Select>
              </Field>
              <span className="pb-2 text-sm text-ink tabular">{money(r.price)}</span>
            </div>
          ))}
        </div>
        <Notice
          tone="neutral"
          size="sm"
          title="Reçetesiz açılır"
          text={
            bolum.menuyeGirer
              ? `Ürün ${bolum.branchName} menüsüne girer. Kasa menüyü siteden aldığı için kasada hiçbir şey değişmez. Reçeteyi ürün kartında girin.`
              : `Ürün şubesiz açılır: ${bolum.branchName} kasası menüyü panelden de alıyor, menüye girseydi kasada aynı ürünün ikizi açılırdı. Satışlar yine bu ürüne yazılır; reçeteyi ürün kartında girin.`
          }
        />
      </form>
    </Dialog>
  );
}
