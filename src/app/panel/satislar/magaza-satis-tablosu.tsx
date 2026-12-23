"use client";

import { ListChecks, Trash2 } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useHataMetni } from "@/components/magaza/hata-metni";
import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { keepScroll } from "@/components/ui/filters";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { ALT_BIRIM, skuGosterimi } from "@/lib/perakende/katalog";
import type { BagsizSatir, CesitSatiri } from "@/lib/perakende/satis-gruplari";
import { magazaSatisMetinleri } from "@/lib/perakende/satislar-metin";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import { fiyatMetni } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { deleteLine } from "@/server/actions/sales";

/** Tablonun ortak satırı: çeşit ya da bağsız satır */
interface Satir {
  key: string;
  ad: string;
  /** Adın altında: nitelikler ve stok kodu ya da elle satırın notu */
  alt: string;
  qty: number;
  revenue: number;
  elle: BagsizSatir | null;
}

/**
 * Mağazanın ay satırları (sayfa ve kural: magaza-satislari.tsx, src/lib/perakende/satis-gruplari.ts): önce çeşitler (ad,
 * altında nitelikler ve stok kodu), sonra ürün kimliği olmayan satırlar kendi başlığıyla. Salt okunur; yalnız önceden elle
 * yazılmış satır silinir
 */
export function MagazaSatisTablosu({
  cesitler,
  bagsiz,
  toplam,
  dil,
  yerel,
  currency,
}: {
  cesitler: CesitSatiri[];
  bagsiz: BagsizSatir[];
  toplam: { qty: number; revenue: number };
  dil: SubeDili;
  yerel: string;
  currency: string;
}) {
  const m = magazaSatisMetinleri(dil);
  const [silinecek, setSilinecek] = useState<BagsizSatir | null>(null);
  const [bekliyor, setBekliyor] = useState(false);
  const tutar = (n: number) => fiyatMetni(n * ALT_BIRIM, currency, yerel);
  const miktar = (n: number) => miktarMetni(n, yerel);
  const ortalama = (r: { qty: number; revenue: number }) => (r.qty ? tutar(r.revenue / r.qty) : "–");

  const bolumler: { key: string; baslik: ReactNode; satirlar: Satir[] }[] = [];
  if (cesitler.length)
    bolumler.push({
      key: "cesit",
      baslik: null,
      satirlar: cesitler.map((c) => ({
        key: `u${c.id}`,
        ad: c.ad,
        alt: [c.nitelik, c.sku ? `${m.skuKisa} ${skuGosterimi(c.sku)}` : ""].filter(Boolean).join(" · "),
        qty: c.qty,
        revenue: c.revenue,
        elle: null,
      })),
    });
  if (bagsiz.length)
    bolumler.push({
      key: "bagsiz",
      baslik: (
        <>
          <span className="font-medium text-ink">
            {m.bagsizBaslik} · {m.bagsizSayisi(bagsiz.length)}
          </span>
          <span className="mt-0.5 block text-xs font-normal text-ink-mute">{m.bagsizAciklama}</span>
        </>
      ),
      satirlar: bagsiz.map((b) => ({ key: `b${b.id}`, ad: b.ad, alt: b.not ?? "", qty: b.qty, revenue: b.revenue, elle: b.elle ? b : null })),
    });

  const hataMetni = useHataMetni();
  async function sil() {
    if (!silinecek) return;
    setBekliyor(true);
    keepScroll();
    const r = await tryAction(() => deleteLine(silinecek.id));
    setBekliyor(false);
    if (!r) return;
    if (!r.ok) return void toast.error(hataMetni(r.error, dil));
    setSilinecek(null);
    toast.success(m.silindi);
  }

  const silDugmesi = (b: BagsizSatir, buyuk?: boolean) => (
    <span className="flex items-center justify-end gap-1.5">
      <Badge tone="gray">{m.elle}</Badge>
      <IconButton label={m.sil(b.ad)} tone="danger" onClick={() => setSilinecek(b)} className={buyuk ? "pointer-coarse:size-11" : undefined}>
        <Trash2 size={15} />
      </IconButton>
    </span>
  );

  return (
    <Card id="satirlar" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
      <CardHeader icon={<ListChecks />} title={m.tabloBaslik} description={m.tabloAciklama} />

      {/* Telefon: kart listesi */}
      <div className="border-t border-line md:hidden">
        {bolumler.map((bolum) => (
          <Fragment key={bolum.key}>
            {bolum.baslik ? <p className="border-t border-line bg-sunken px-4 py-2.5 text-sm">{bolum.baslik}</p> : null}
            <ul className="divide-y divide-line-strong/70">
              {bolum.satirlar.map((r) => (
                <li key={r.key} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words text-ink">{r.ad}</p>
                    {r.alt ? <p className="text-sm [overflow-wrap:anywhere] text-ink-soft">{r.alt}</p> : null}
                    <p className="mt-0.5 text-[13px] text-ink-mute tabular">
                      {miktar(r.qty)} {m.adet(r.qty)} · {tutar(r.revenue)} · {m.ortalama} {ortalama(r)}
                    </p>
                  </div>
                  {r.elle ? silDugmesi(r.elle, true) : null}
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-line-strong px-5 py-3 text-sm font-semibold">
          <span>{m.ayToplami}</span>
          <span className="text-right tabular">
            {tutar(toplam.revenue)}
            <span className="block text-xs font-normal text-ink-mute">
              {miktar(toplam.qty)} {m.adet(toplam.qty)}
            </span>
          </span>
        </div>
      </div>

      <TableWrap className="max-md:hidden">
        <Table>
          <THead>
            <tr>
              <TH sticky>{m.sutun.urun}</TH>
              <TH numeric>{m.sutun.adet}</TH>
              <TH numeric>{m.sutun.ciro}</TH>
              <TH numeric>{m.sutun.ortalama}</TH>
              <TH className="w-px px-2">
                <span className="sr-only">{m.sutun.islem}</span>
              </TH>
            </tr>
          </THead>
          {bolumler.map((bolum) => (
            <tbody key={bolum.key}>
              {bolum.baslik ? (
                <tr className="border-y border-line bg-sunken">
                  <th scope="rowgroup" colSpan={5} className="px-4 py-2.5 text-left text-sm whitespace-normal">
                    {bolum.baslik}
                  </th>
                </tr>
              ) : null}
              {bolum.satirlar.map((r) => (
                <TR key={r.key}>
                  <TD sticky className="max-w-80 min-w-40">
                    <p className="font-medium break-words">{r.ad}</p>
                    {r.alt ? <p className="text-xs [overflow-wrap:anywhere] text-ink-mute">{r.alt}</p> : null}
                  </TD>
                  <TD numeric>{miktar(r.qty)}</TD>
                  <TD numeric>{tutar(r.revenue)}</TD>
                  <TD numeric>{ortalama(r)}</TD>
                  <TD className="px-2">{r.elle ? silDugmesi(r.elle) : null}</TD>
                </TR>
              ))}
            </tbody>
          ))}
          <tfoot>
            <TFootRow>
              <TD sticky>{m.ayToplami}</TD>
              <TD numeric>{miktar(toplam.qty)}</TD>
              <TD numeric>{tutar(toplam.revenue)}</TD>
              <TD numeric>{ortalama(toplam)}</TD>
              <TD />
            </TFootRow>
          </tfoot>
        </Table>
      </TableWrap>

      <Dialog
        open={silinecek !== null}
        onClose={() => !bekliyor && setSilinecek(null)}
        title={m.silBaslik}
        closeLabel={m.kapat}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSilinecek(null)} disabled={bekliyor}>
              {m.vazgec}
            </Button>
            <Button variant="danger" onClick={sil} disabled={bekliyor}>
              {m.silOnay}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-soft" lang={dil}>
          {silinecek ? m.silAciklama(silinecek.ad) : null}
        </p>
      </Dialog>
    </Card>
  );
}
