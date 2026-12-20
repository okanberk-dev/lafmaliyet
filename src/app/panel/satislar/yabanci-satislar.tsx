"use client";

import { ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useParaBicimi } from "@/components/panel/para-kapsami";
import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { keepScroll } from "@/components/ui/filters";
import { EmptyState } from "@/components/ui/misc";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { num } from "@/lib/format";
import { deleteLine } from "@/server/actions/sales";

import { LineDialog, type BranchOption } from "./sales-client";

/**
 * Yabancı para birimli şubenin satış satırı: elle girilen ad, adet ve ciro (KDV dahil, şubenin para biriminde) ya da
 * AsilPOS'un ay toplamı (P12; `asilposGun`: satırın kaç günün gün sonundan toplandığı). AsilPOS satırı salt okunurdur:
 * kimliği eksi (ay toplamı, veritabanında satırı yok), düzenlenmez ve silinmez; günün satırları kasanın gün sonundan gelir
 */
export interface YabanciSatisSatiri {
  id: number;
  posName: string;
  qty: number;
  revenue: number;
  note: string | null;
  asilposGun?: number;
  /** Mağaza ürünü (PN07): AsilPOS satırının bütün günleri kasanın mağaza kataloğundan (perakende kimlikli). Yalnız doğruyken */
  magaza?: true;
}

/**
 * Yabancı para birimli şubenin satış satırları (P10a; docs/PARA-BICIMI.md › P10a): adı, adedi, cirosu ve ortalama fiyatı,
 * şubenin para biriminde (Kenya şubesinde "5.260 KES", kuruşsuz). Türkiye tablosundaki eşleşen ürün, maliyet, POS
 * komisyonu, brüt kâr ve marj sütunları yok: ürün kataloğu ve reçeteler Türk lirası fiyatlı, satır Türkiye ürünlerine
 * bağlanmaz (P7; sunucu da reddeder). Ürün seçici, "Yeni ürün aç" ve öneriler bu yüzden çizilmez. Satır ekle / düzenle
 * Türkiye'nin penceresiyle (LineDialog; ad hafızası boş verilir: hafıza Türkiye ürünlerine bağlar). Sayfanın `SayfaParasi`'si
 * içinde çizilir
 */
export function YabanciSatisTablosu({
  rows,
  month,
  lineBranches,
  totals,
}: {
  rows: YabanciSatisSatiri[];
  month: string;
  /** Satır ekle'nin şubesi (seçili şube); boşsa satır eklenmez (online kanal; ayı AsilPOS'tan gelen şube) */
  lineBranches: BranchOption[];
  totals: { qty: number; revenue: number };
}) {
  const para = useParaBicimi();
  const [editing, setEditing] = useState<Partial<YabanciSatisSatiri> | null>(null);
  const [deleting, setDeleting] = useState<YabanciSatisSatiri | null>(null);
  const canAdd = lineBranches.length > 0;
  /** Ortalama satış fiyatı (adet yoksa boş) */
  const avg = (r: { qty: number; revenue: number }) => (r.qty ? para.tl(r.revenue / r.qty, 2) : "–");

  async function remove() {
    const target = deleting;
    if (!target) return;
    setDeleting(null);
    keepScroll();
    const res = await tryAction(() => deleteLine(target.id));
    if (!res) return;
    if (!res.ok) toast.error(res.error);
    else toast.success("Satır silindi", { description: `${target.posName} · ${num(target.qty)} adet` });
  }

  const add = () => setEditing({ posName: "", qty: 1, revenue: 0 });
  const actions = (r: YabanciSatisSatiri, coarse?: boolean) =>
    r.asilposGun !== undefined ? (
      // AsilPOS'un ay toplamı (P12): salt okunur, düğme yok
      <Badge tone="gray" title={r.magaza ? "Kasanın mağaza kataloğundan, gün sonlarından; düzenlenmez" : "Kasanın gün sonlarından; düzenlenmez"}>
        {r.magaza ? "Mağaza ürünü · " : ""}AsilPOS · {num(r.asilposGun)} gün
      </Badge>
    ) : (
      <>
        <IconButton label="Düzenle" onClick={() => setEditing(r)} className={coarse ? "pointer-coarse:size-11" : undefined}>
          <Pencil size={15} />
        </IconButton>
        <IconButton label="Sil" tone="danger" onClick={() => setDeleting(r)} className={coarse ? "pointer-coarse:size-11" : undefined}>
          <Trash2 size={15} />
        </IconButton>
      </>
    );

  return (
    <Card id="satirlar" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
      <CardHeader
        icon={<ListChecks />}
        title="Satış satırları"
        description="Satışları ürün adı, adet ve ciroyla elle girin. Satırlar Türkiye'nin ürünlerine bağlanmaz; maliyet ve kâr bu şubede henüz hesaplanmıyor."
        actions={
          canAdd ? (
            <Button size="sm" variant="secondary" onClick={add} className="pointer-coarse:h-11">
              <Plus size={16} /> Satır ekle
            </Button>
          ) : undefined
        }
      />
      {rows.length ? (
        <>
          {/* Telefon: kart listesi */}
          <ul className="divide-y divide-line-strong/70 border-t border-line md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words text-ink">{r.posName}</p>
                  <p className="mt-0.5 text-[13px] text-ink-mute tabular">
                    {num(r.qty)} adet · {para.tl(r.revenue)} · ort. {avg(r)}
                  </p>
                  {r.note ? <p className="text-xs break-words text-ink-mute">{r.note}</p> : null}
                </div>
                <div className="flex shrink-0 gap-1.5">{actions(r, true)}</div>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between gap-3 border-t border-line-strong px-5 py-3 text-sm font-semibold md:hidden">
            <span>Ay toplamı</span>
            <span className="text-right tabular">
              {para.tl(totals.revenue)}
              <span className="block text-xs font-normal text-ink-mute">{num(totals.qty)} adet</span>
            </span>
          </div>

          <TableWrap className="max-md:hidden">
            <Table>
              <THead>
                <tr>
                  <TH sticky>POS ürün adı</TH>
                  <TH numeric>Adet</TH>
                  <TH numeric>Ciro (KDV dahil)</TH>
                  <TH numeric>Ort. fiyat</TH>
                  <TH className="w-px px-2">
                    <span className="sr-only">İşlemler</span>
                  </TH>
                </tr>
              </THead>
              <tbody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD sticky className="max-w-72 min-w-40">
                      <p className="font-medium break-words">{r.posName}</p>
                      {r.note ? (
                        <p className="truncate text-xs text-ink-mute" title={r.note}>
                          {r.note}
                        </p>
                      ) : null}
                    </TD>
                    <TD numeric>{num(r.qty)}</TD>
                    <TD numeric>{para.tl(r.revenue)}</TD>
                    <TD numeric>{avg(r)}</TD>
                    <TD className="px-2">
                      <div className="flex justify-end gap-1">{actions(r)}</div>
                    </TD>
                  </TR>
                ))}
              </tbody>
              <tfoot>
                <TFootRow>
                  <TD sticky>Ay toplamı</TD>
                  <TD numeric>{num(totals.qty)}</TD>
                  <TD numeric>{para.tl(totals.revenue)}</TD>
                  <TD numeric>{avg(totals)}</TD>
                  <TD />
                </TFootRow>
              </tfoot>
            </Table>
          </TableWrap>
        </>
      ) : (
        <div className="border-t border-line">
          <EmptyState
            icon={<ListChecks />}
            title="Bu ay için satış satırı yok"
            description={canAdd ? "Ürün satışlarını satır satır ekleyebilirsiniz; ayın cirosu yukarıdaki ay bilgisinden ya da kasa raporlarından gelir." : "Bu seçimde satış satırı yazılmaz."}
            action={
              canAdd ? (
                <Button variant="secondary" onClick={add}>
                  <Plus size={16} /> Satır ekle
                </Button>
              ) : undefined
            }
          />
        </div>
      )}

      {editing ? <LineDialog line={editing} month={month} mappings={[]} products={[]} branches={lineBranches} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Satır silinsin mi?"
        confirmLabel="Satırı sil"
        description={
          deleting ? (
            <>
              <span className="font-medium text-ink">{deleting.posName}</span> ({num(deleting.qty)} adet · {para.tl(deleting.revenue)}) bu aydan silinir.
            </>
          ) : null
        }
      />
    </Card>
  );
}
