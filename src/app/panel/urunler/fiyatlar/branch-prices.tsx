"use client";

import { Store } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { matches, SearchField, useQueryText } from "@/components/ui/filters";
import { Checkbox, Field, NumberInput } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { parseNumberTR } from "@/lib/calc/expr";
import { locativeTR, money, num } from "@/lib/format";
import { aliasCaption, aliasSearchText } from "@/lib/product-aliases";
import type { KasaName } from "@/lib/asilpos/kasa";
import {
  branchDialogSeed,
  branchDialogSet,
  branchPriceAt,
  effectiveChoiceText,
  effectiveFromText,
  effectiveText,
  homeChangedSlots,
  homeFollowers,
  homePinnedNote,
  homePlannedNote,
} from "@/lib/prices/branch";
import type { PinRecord } from "@/lib/prices/pin";
import { batchPosNote } from "@/lib/prices/pos";
import type { SiteBranchPrice } from "@/lib/site-menu/schema";
import { fromMinor, toMinor } from "@/lib/site-menu/slot";
import { cancelBranchPriceRow, setBranchPrice } from "@/server/actions/prices";
import { cancelPanelBranchPriceRow } from "@/server/actions/sale-item-branches";
import type { BranchPriceContext, BranchPriceItem, BranchTarget, PanelBranchPriceItem } from "@/server/data/branch-prices";

import { BranchPin } from "./branch-pin";
import { EffectiveChoice, useEffectiveChoice } from "./effective-choice";
import { PanelBranchPriceDialog } from "./panel-branch-price-dialog";

import { priceText } from "../price-text";

/** "205 ₺ / 225 ₺"; tek boyda yalnız M */
const pair = (p: { M: number; L: number }) => `${money(p.M)}${p.L > 0 ? ` / ${money(p.L)}` : ""}`;

/** Satırın fiyatı: "205 ₺ / 225 ₺", "taban L" ya da "tabana döner" (sitenin ve panelin satırı aynı biçimde) */
function rowText(r: Pick<SiteBranchPrice, "priceMinor" | "priceMinorL">, hasL: boolean): string {
  if (r.priceMinor === null) return "tabana döner";
  return `${money(fromMinor(r.priceMinor))}${hasL ? ` / ${r.priceMinorL > 0 ? money(fromMinor(r.priceMinorL)) : "taban L"}` : ""}`;
}

/**
 * Fiyatlar › Şube fiyatı (docs/FIYATLAR.md › Şube fiyatı): sol menüde seçili şubenin (Tuzla dahil) kalemleri, tabanı
 * (sitenin fiyatı, Tuzla), şubede şu an geçerli fiyatı ve planlanan değişiklikleri. "Değiştir" bir kalemin şube fiyatını
 * bir andan itibaren yazar (varsayılan Hemen); anı gelmemiş satır "İptal" ile geri alınır. Tuzla'da Hemen tabanı yazar,
 * ileri an site `writes.homeBranchPrice` duyurduysa Tuzla satırıdır. Site şube fiyatını duyurmadıysa (Tuzla dışı) yalnız
 * okunur.
 */
export function BranchPrices({
  ctx,
  branch,
  items,
  panelItems = null,
  now,
  kasa = "Eski kasa",
  pin = null,
}: {
  ctx: BranchPriceContext;
  branch: BranchTarget;
  items: BranchPriceItem[];
  /** Şubenin menüsündeki bağsız kalemler (Ş-E4); okunamazsa null */
  panelItems?: PanelBranchPriceItem[] | null;
  now: string;
  /** Şubenin bugünkü kasası: Tuzla'nın Hemen'i eski kasada Kasaya işle'ye düşen fiyatı söyler */
  kasa?: KasaName;
  /** Şubenin son sabitlemesi (Bugünkü fiyatları bu şubeye sabitle; Tuzla'da yok) */
  pin?: PinRecord | null;
}) {
  const [q, setQ] = useQueryText("ara");
  const [editing, setEditing] = useState<BranchPriceItem | null>(null);
  const [pending, start] = useActionTransition();
  const nowMs = Date.parse(now);
  // Sitenin adı, panelin ve kasanın adları ("çay" → sitede "Tea" olan kalem; src/lib/product-aliases.ts)
  const shown = useMemo(() => items.filter((i) => matches(`${i.name}${aliasSearchText(i.aliases)} ${i.category} ${i.id}`, q)), [items, q]);
  const home = branch.home === true;
  // Tuzla'da "Değiştir" Hemen'de tabanı yazar (sitenin düz taban yazımı): şube fiyatı duyurusu gerekmez; iptal yalnız
  // zamanlı satırda (site `writes.homeBranchPrice`)
  const canWrite = home ? ctx.configured : ctx.configured && ctx.writes;
  const canCancel = home ? ctx.configured && ctx.writesHome : canWrite;
  const planned = items.reduce((n, i) => n + i.rows.filter((r) => Date.parse(r.effectiveFrom) > nowMs).length, 0);

  function cancel(i: BranchPriceItem, r: SiteBranchPrice) {
    start(async () => {
      const res = await cancelBranchPriceRow({ branch: branch.id, siteMenuId: i.id, effectiveFrom: r.effectiveFrom });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${i.name}: ${effectiveText(r.effectiveFrom)} fiyatı iptal edildi`);
    });
  }

  return (
    <div className="space-y-4">
      {!ctx.configured ? (
        <Notice tone="warn" title="Site bağlantısı kurulmamış" text="Şube fiyatı sitede tutulur; site bağlantısı olmadan okunmaz ve yazılmaz." tech="KARAOKE_SYNC_SECRET tanımlı değil" />
      ) : home && !ctx.writesHome ? (
        <Notice
          tone="neutral"
          title={`${branch.name} için ileri tarihli fiyat henüz yok`}
          text={`Ana şubenin fiyatı sitenin taban fiyatıdır; "Değiştir" onu hemen değiştirir. laffogato.net ileri tarihli ana şube fiyatını duyurunca (menü eşitlemesinde) ${locativeTR(branch.name)} de bir an seçebilirsiniz.`}
        />
      ) : !home && !ctx.writes ? (
        <Notice
          tone="neutral"
          title="Site şube fiyatını henüz kabul etmiyor"
          text="laffogato.net şube fiyatını duyurunca (menü eşitlemesinde) burada değiştirebilirsiniz. Şimdilik yalnız okunur."
        />
      ) : null}
      {home ? null : <BranchPin branch={branch} items={items} panelItems={panelItems} siteWritable={ctx.configured && ctx.writes} now={now} record={pin} />}
      <Card>
        <CardHeader
          icon={<Store />}
          title={`${branch.name} fiyatları`}
          description={
            home
              ? `${branch.name} ana şubedir: fiyatı sitenin taban fiyatıdır, kendi fiyatı olmayan her şube de onu izler. "Değiştir" hemen ya da seçtiğiniz anda değiştirir; AsilPOS fiyatı siteden alır. Öteki şubenin fiyatı ${locativeTR(branch.name)} değişince değişmesin isterseniz o şubeyi seçip "Bugünkü fiyatları bu şubeye sabitle"yi kullanın (${locativeTR(branch.name)} sabitleme yok: fiyatı tabanın kendisidir).`
              : "Taban sitenin fiyatıdır (ana şube ve kendi fiyatı olmayan her şube). Şube fiyatı bir andan itibaren geçerli olur; AsilPOS o anda fiyatı siteden alır."
          }
          meta={<span className="tabular">{planned ? `${num(planned)} planlanan değişiklik` : `${num(items.length)} kalem`}</span>}
        />
        <div className="px-5 pb-3">
          <SearchField value={q} onChange={setQ} placeholder="Kalem ara" label="Kalem ya da kategori ara" className="max-w-sm max-sm:[&_input]:h-11" />
        </div>
        {!ctx.rowsAt && ctx.configured ? <p className="px-5 pb-3 text-xs text-ink-mute">Şube satırları henüz alınmadı; Ürünler › Site menüsü&apos;nden &quot;Siteyle eşitle&quot;.</p> : null}
        {shown.length ? (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Kalem</TH>
                  <TH numeric>Taban</TH>
                  <TH numeric>{branch.name} (şimdi)</TH>
                  <TH>Planlanan</TH>
                  <TH className="w-0" />
                </tr>
              </THead>
              <tbody>
                {shown.map((i) => {
                  const future = i.rows.filter((r) => Date.parse(r.effectiveFrom) > nowMs);
                  const own = i.current.from !== null;
                  return (
                    <TR key={i.id}>
                      <TD>
                        <span className="block font-medium break-words">{i.name}</span>
                        <span className="block text-xs text-ink-mute">{i.category}</span>
                        {i.aliases?.length ? <span className="block text-xs text-ink-mute">{aliasCaption(i.aliases)}</span> : null}
                      </TD>
                      <TD numeric className="text-ink-soft">
                        {pair(i.base)}
                      </TD>
                      <TD numeric>
                        <span className="font-semibold">{pair(i.current)}</span>
                        {own ? <span className="block text-xs text-ink-mute">{effectiveFromText(i.current.from!)}</span> : <span className="block text-xs text-ink-mute">taban</span>}
                      </TD>
                      <TD>
                        {future.length ? (
                          <ul className="space-y-1">
                            {future.map((r) => (
                              <li key={r.effectiveFrom} className="flex flex-wrap items-center gap-2 text-sm">
                                <Badge tone="blue">{effectiveText(r.effectiveFrom)}</Badge>
                                <span className="tabular">{rowText(r, i.base.L > 0)}</span>
                                {canCancel ? (
                                  <Button size="sm" variant="ghost" onClick={() => cancel(i, r)} disabled={pending} aria-label={`${i.name} ${effectiveText(r.effectiveFrom)} fiyatını iptal et`}>
                                    İptal
                                  </Button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-xs text-ink-mute">—</span>
                        )}
                      </TD>
                      <TD className="text-right">
                        {/* Tuzla'nın satmadığı kalemde taban yalnız öteki şubelerin fiyatıdır: oradan değiştirilir */}
                        {canWrite && (i.sold || !home) ? (
                          <Button size="sm" variant="secondary" onClick={() => setEditing(i)} className="pointer-coarse:h-11">
                            Değiştir
                          </Button>
                        ) : null}
                        {!i.sold ? (
                          <span className="block text-xs whitespace-nowrap text-ink-mute">
                            {home && i.others?.length ? `${locativeTR(branch.name)} satılmıyor; ${i.others.map((o) => o.name).join(", ")}'dan değiştirin` : `${locativeTR(branch.name)} satılmıyor`}
                          </span>
                        ) : null}
                      </TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState title="Kalem yok" description={items.length ? "Aramayı kısaltın." : "Sitenin menüsü henüz alınmadı."} />
        )}
      </Card>
      {editing ? (
        <EditDialog key={editing.id} item={editing} branch={branch} defaultEffective={ctx.defaultEffective} timed={!home || ctx.writesHome} kasa={kasa} onClose={() => setEditing(null)} />
      ) : null}
      {panelItems ? <PanelBranchPrices branch={branch} items={panelItems} q={q} now={now} defaultEffective={ctx.defaultEffective} /> : null}
    </div>
  );
}

/**
 * Şubenin menüsündeki bağsız kalemler (Ş-E4; tasarım docs/planlar/kasa-menu-panelden.md §2.2, §2.5): taban panelin
 * fiyatıdır, şube fiyatı panelde yazılır (siteye gitmez; site bağlantısından bağımsız). Kasaya menünün kaynağı geçiş
 * dönemindeki şubede gider; kasanın menü işareti yalnız bu şubede oynar. Ürünü şubenin menüsüne almak ürün kartında
 */
function PanelBranchPrices({ branch, items, q, now, defaultEffective }: { branch: BranchTarget; items: PanelBranchPriceItem[]; q: string; now: string; defaultEffective: string }) {
  const [editing, setEditing] = useState<PanelBranchPriceItem | null>(null);
  const [pending, start] = useActionTransition();
  const nowMs = Date.parse(now);
  const shown = items.filter((i) => matches(`${i.name}${aliasSearchText(i.aliases)} ${i.category}`, q));

  function cancel(i: PanelBranchPriceItem, effectiveFrom: string) {
    start(async () => {
      const res = await cancelPanelBranchPriceRow({ saleItemId: i.saleItemId, branchId: branch.id, effectiveFrom });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${i.name}: ${effectiveText(effectiveFrom)} fiyatı iptal edildi`);
    });
  }

  return (
    <Card>
      <CardHeader
        icon={<Store />}
        title={`${branch.name}: yalnız panelde olan ürünler`}
        description="laffogato.net'e bağlı olmayan, bu şubenin menüsündeki ürünler. Taban panelin fiyatıdır; şube fiyatı burada yazılır, siteye gitmez. Ürünü şubenin menüsüne almak reçete kartındaki Satıldığı şubeler'den."
        meta={<span className="tabular">{num(items.length)} ürün</span>}
      />
      {shown.length ? (
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Ürün</TH>
                <TH numeric>Taban</TH>
                <TH numeric>{branch.name} (şimdi)</TH>
                <TH>Planlanan</TH>
                <TH className="w-0" />
              </tr>
            </THead>
            <tbody>
              {shown.map((i) => {
                const future = i.rows.filter((r) => Date.parse(r.effectiveFrom) > nowMs);
                return (
                  <TR key={i.saleItemId}>
                    <TD>
                      <span className="block font-medium break-words">{i.name}</span>
                      <span className="block text-xs text-ink-mute">
                        {i.category}
                        {i.onMenu ? "" : " · şubenin menüsünden çıkarılmış"}
                      </span>
                      {i.aliases?.length ? <span className="block text-xs text-ink-mute">{aliasCaption(i.aliases)}</span> : null}
                    </TD>
                    <TD numeric className="text-ink-soft">
                      {pair(i.base)}
                    </TD>
                    <TD numeric>
                      <span className="font-semibold">{pair(i.current)}</span>
                      <span className="block text-xs text-ink-mute">{i.current.from ? effectiveFromText(i.current.from) : "taban"}</span>
                    </TD>
                    <TD>
                      {future.length ? (
                        <ul className="space-y-1">
                          {future.map((r) => (
                            <li key={r.effectiveFrom} className="flex flex-wrap items-center gap-2 text-sm">
                              <Badge tone="blue">{effectiveText(r.effectiveFrom)}</Badge>
                              <span className="tabular">{rowText(r, i.base.L > 0)}</span>
                              <Button size="sm" variant="ghost" onClick={() => cancel(i, r.effectiveFrom)} disabled={pending} aria-label={`${i.name} ${effectiveText(r.effectiveFrom)} fiyatını iptal et`}>
                                İptal
                              </Button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-ink-mute">—</span>
                      )}
                    </TD>
                    <TD className="text-right">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(i)} className="pointer-coarse:h-11">
                        Değiştir
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        <EmptyState
          title="Ürün yok"
          description={items.length ? "Aramayı kısaltın." : `${branch.name} menüsünde laffogato.net'e bağlı olmayan ürün yok. Ürünü reçete kartındaki Satıldığı şubeler'den şubeye ekleyin.`}
        />
      )}
      {editing ? (
        <PanelBranchPriceDialog
          key={editing.saleItemId}
          item={{ saleItemId: editing.saleItemId, name: editing.name, base: editing.base, current: editing.current, rows: editing.rows }}
          branch={branch}
          defaultEffective={defaultEffective}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Card>
  );
}

/**
 * Bir kalemin şube fiyatı: M, L (kalem iki boyluysa), Geçerlilik; ya da tabana dön. Alanlar şubenin Geçerlilik anındaki
 * fiyatını gösterir; yalnız kullanıcının yazdığı boy gönderilir (dokunulmayan boy şubenin o andaki kendi değeriyle kalır,
 * kendi L'si yoksa taban L'yi izler; branchDialogSet).
 */
function EditDialog({
  item,
  branch,
  defaultEffective,
  timed,
  kasa,
  onClose,
}: {
  item: BranchPriceItem;
  branch: BranchTarget;
  defaultEffective: string;
  /** İleri an seçilebilir (Tuzla'da site `writes.homeBranchPrice` duyurduysa); değilse yalnız Hemen */
  timed: boolean;
  kasa: KasaName;
  onClose: () => void;
}) {
  const home = branch.home === true;
  const hasL = item.base.L > 0;
  // null: alana dokunulmadı (Geçerlilik anındaki fiyat gösterilir, gönderilmez)
  const [m, setM] = useState<string | null>(null);
  const [l, setL] = useState<string | null>(null);
  const choice = useEffectiveChoice(defaultEffective);
  const [toBase, setToBase] = useState(false);
  const [followersOk, setFollowersOk] = useState(false);
  const [pending, start] = useActionTransition();
  // Seçim yalnız Hemen'se (Tuzla, eski site) an hep şimdi
  const effective = timed ? choice.effective : ({ ok: true, iso: new Date(choice.now).toISOString(), hemen: true } as const);
  const seed = branchDialogSeed(item, effective.ok ? effective.iso : defaultEffective);
  const mValue = m === null ? null : parseNumberTR(m);
  const lValue = hasL && l !== null ? parseNumberTR(l) : null;
  const mError = !toBase && m !== null && !(mValue !== null && mValue > 0) ? "Fiyat 0'dan büyük olmalı" : null;
  const lError = !toBase && hasL && l !== null && !(lValue !== null && lValue > 0) ? "Fiyat 0'dan büyük olmalı" : null;
  const set = branchDialogSet({ toBase, hasL, M: mValue, L: lValue });
  const empty = !("base" in set) && set.M === undefined && set.L === undefined;
  // Tuzla: fiyatı tabandır; kendi fiyatı olmayan (ya da planlı olarak tabana dönecek) şubeler de değişir. Adıyla
  // gösterilir, onay istenir (sunucu da onaysız yazmaz; kasanın Uzaktan ucuyla aynı kural)
  const baseMinor = { priceMinor: toMinor(item.base.M), priceMinorL: toMinor(item.base.L) };
  const at = effective.ok ? Date.parse(effective.iso) : choice.now.getTime();
  const current = effective.ok && effective.hemen ? baseMinor : branchPriceAt(baseMinor, item.rows, at);
  const slots = home ? homeChangedSlots(current, set) : [];
  const next = { priceMinor: "M" in set && set.M !== undefined ? toMinor(set.M) : current.priceMinor, priceMinorL: "L" in set && set.L !== undefined ? toMinor(set.L) : current.priceMinorL };
  const followers = home ? homeFollowers({ base: baseMinor, others: item.others ?? [], slots, at, next }) : [];
  const followerNames = followers.map((f) => f.name).join(", ");
  const hemen = effective.ok && effective.hemen;
  const notes = home
    ? [
        homePinnedNote({ set, hemen, seedM: seed.M, when: effective.ok ? effectiveFromText(effective.iso) : "" }),
        hemen ? homePlannedNote(item.rows, choice.now.getTime()) : null,
      ].filter((n): n is string => n !== null)
    : [];
  const needsOk = followers.length > 0 && !followersOk;

  function save() {
    const when = timed ? choice.atSave() : ({ ok: true, iso: new Date().toISOString(), hemen: true } as const);
    if (!when.ok) return void toast.error(when.error);
    if (mError || lError || empty || needsOk) return;
    // Pencerenin gösterdiği fiyat (yalnız değişen boylar): bu arada değiştiyse yazılmaz
    const expectFrom = "base" in set ? undefined : { ...(set.M !== undefined ? { M: seed.M } : {}), ...(set.L !== undefined ? { L: seed.L } : {}) };
    start(async () => {
      const res = await setBranchPrice({ branch: branch.id, siteMenuId: item.id, effectiveFrom: when.iso, immediate: when.hemen, expectFrom, followersOk: followers.length > 0 && followersOk, ...set });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${item.name}: ${locativeTR(branch.name)} ${effectiveChoiceText(when)} ${pair(res.data.after)}`, {
        description: res.data.applied.length ? batchPosNote("bulk", res.data.applied, kasa) : undefined,
      });
      onClose();
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${item.name} · ${branch.name}`}
      description={`Taban ${pair(item.base)} · şimdi ${pair(item.current)}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button onClick={save} disabled={pending || !effective.ok || !!mError || !!lError || empty || needsOk}>
            {pending ? "Siteye yazılıyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!toBase ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={hasL ? "M fiyatı" : "Fiyat"} htmlFor="sube-m" error={mError}>
              <NumberInput id="sube-m" inputMode="decimal" value={m ?? priceText(seed.M)} onChange={(e) => setM(e.target.value)} className="h-11 sm:h-10" />
            </Field>
            {hasL ? (
              <Field label="L fiyatı" htmlFor="sube-l" error={lError}>
                <NumberInput id="sube-l" inputMode="decimal" value={l ?? priceText(seed.L)} onChange={(e) => setL(e.target.value)} className="h-11 sm:h-10" />
              </Field>
            ) : null}
          </div>
        ) : null}
        <EffectiveChoice
          id="sube-gecerlilik"
          state={choice}
          onlyNow={timed ? undefined : "Site bu şube için ileri tarihli fiyatı henüz kabul etmiyor."}
          extraHint={home ? "Yalnız değiştirdiğiniz boy yazılır." : "Alanlar şubenin bu andaki fiyatını gösterir; yalnız değiştirdiğiniz boy yazılır."}
        />
        {notes.map((n) => (
          <p key={n} className="text-xs text-ink-mute">
            {n}
          </p>
        ))}
        {followers.length ? (
          <Notice
            tone="warn"
            title={`${followerNames} şubesinde de değişir`}
            text={followers
              .map((f) => (f.now ? `${f.name} kendi fiyatını tutmuyor: orada da ${pair(f.after)} olur.` : `${f.name} planlı olarak tabana dönüyor: döndüğünde bu fiyatı alır.`))
              .join(" ")}
          >
            <Checkbox label={`${followerNames} şubesinde de değişsin`} checked={followersOk} onChange={(e) => setFollowersOk(e.target.checked)} />
          </Notice>
        ) : null}
        {home ? null : <Checkbox label="Taban fiyata dön (şubenin kendi fiyatı biter)" checked={toBase} onChange={(e) => setToBase(e.target.checked)} />}
      </div>
    </Dialog>
  );
}
