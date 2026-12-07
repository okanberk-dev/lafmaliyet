"use client";

import { ArrowRight, Globe, Link2, ListChecks, Plug, Plus, RefreshCw, Store, Unlink } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox } from "@/components/ui/form";
import { EmptyState, KeyValue } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { dateTimeTR, num, tl } from "@/lib/format";
import type { KasaName } from "@/lib/asilpos/kasa";
import { bulkDroppedPlans, bulkPlansNote, type LinkPricePreview, type PlanGroup } from "@/lib/site-menu/link-prices";
import { CONFIDENCE_LABEL, type LinkSuggestion, type SiteGap } from "@/lib/site-menu/names";
import { BULK_NEW_FROM_SITE_CHUNK, bulkNewFromSite, type NewFromSiteDraft } from "@/lib/site-menu/new-product";
import type { SiteMenuItem } from "@/lib/site-menu/schema";
import { fromMinor, linkStatus, slotLabel, slotPriceMinor, toMinor, visibilityFromSite, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { cn } from "@/lib/utils";
import { createAllProductsFromSite, linkSuggestedProducts, syncSiteMenuNow, unlinkProductFromSite } from "@/server/actions/site-menu";
import type { MenuSyncState } from "@/server/site-menu/sync";

import { productHref } from "../logic";
import { SiteLinkDialog } from "../site-link-dialog";

import { SiteNewProductDialog } from "./site-new-product";

export interface MatchProduct {
  id: number;
  name: string;
  size: string;
  categoryId: number;
  category: string;
  price: number;
  active: boolean;
  showOnMenu: boolean;
  link: { siteMenuId: string; slot: SiteMenuSlot } | null;
}

type Tab = "oneriler" | "bagli" | "bagsiz" | "site";

const money = (minor: number) => tl(fromMinor(minor), minor % 100 ? 2 : 0);
/** Liste satırı: ürün · sitedeki kalem · durum · eylemler (telefonda alt alta) */
const ROW = "grid gap-x-4 gap-y-1.5 px-5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:items-center";
const panelMoney = (v: number) => tl(v, Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2);
/** Satır başındaki yuva adı büyük harfle: "Tek fiyat", "M fiyatı" */
const capSlot = (slot: SiteMenuSlot, item: SiteMenuItem) => {
  const t = slotLabel(slot, item);
  return t.charAt(0).toLocaleUpperCase("tr-TR") + t.slice(1);
};

/** Bağlanınca / bağlıyken panel satırında ne değişir: "fiyat 195 ₺ → 200 ₺ · QR menüden kalkar" */
function adoptionText(p: Pick<MatchProduct, "price" | "active" | "showOnMenu">, item: SiteMenuItem, slot: SiteMenuSlot): string | null {
  const minor = slotPriceMinor(item, slot);
  const v = visibilityFromSite(item.isActive, p);
  const parts = [
    minor !== null && minor !== toMinor(p.price) ? `fiyat ${panelMoney(p.price)} → ${money(minor)}` : null,
    v.showOnMenu !== p.showOnMenu || v.active !== p.active ? (item.isActive ? "menüye açılır (sitede Satışta)" : "QR menüden kalkar (sitede Tükendi)") : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Tek ürünün bağlama penceresine ileri tarihli satırların önizlemesi (ana şubenin elle fiyatı burada okunmaz; bağlama yine denetler) */
function dialogPlans(groups: readonly PlanGroup[], p: MatchProduct): LinkPricePreview | null {
  if (p.link) return null;
  const g = groups.find((x) => x.rowIds.includes(p.id));
  return g ? { home: null, plans: g.plans, split: g.split.find((x) => x.productId === p.id)?.plans ?? [], alone: g.rowIds.length === 1 } : null;
}

/**
 * Site menüsü eşleştirme ekranı: bağlantının durumu ve "Siteyle eşitle", ada göre öneriler (seçilip toplu bağlanır;
 * hiçbiri kendiliğinden uygulanmaz), bağlı ürünler (kopuk ve sitede olmayanlar işaretli), bağlı olmayan panel
 * ürünleri ve panelde bağlısı olmayan site kalemleri. Kalemin adı, fiyatı ve durumu son çekmedeki listeden.
 */
export function SiteMenuMatching({
  configured,
  state,
  snapshotAt,
  items,
  products,
  suggestions,
  gaps,
  drafts = [],
  categories = [],
  pendingNew = [],
  planGroups = [],
  unlinkPlans = {},
  kasa = "Eski kasa",
}: {
  configured: boolean;
  state: MenuSyncState;
  snapshotAt: string | null;
  items: SiteMenuItem[];
  products: MatchProduct[];
  suggestions: LinkSuggestion[];
  gaps: SiteGap[];
  /** "Panelde aç ve bağla" penceresinin ön dolumu, kalem başına (src/lib/site-menu/new-product.ts; denetim E-48) */
  drafts?: NewFromSiteDraft[];
  categories?: { id: number; name: string }[];
  /** Bekleyen yeni ürün önerileri (aynı ad + boyda öneri varken pencere ürün açmaz) */
  pendingNew?: { name: string; size: "M" | "L" | "Tek"; by: string | null }[];
  /** İleri tarihli panel şube fiyatı olan bağsız kalemler: seçili öneriler bağlanınca kalkacaklar önceden söylenir (KALANLAR §4 #11 c) */
  planGroups?: PlanGroup[];
  /** Bağlı ürün → "Bağlantıyı kaldır"da panelde kalacak sitenin ileri tarihli şube fiyatlarının cümlesi (keptPlansText) */
  unlinkPlans?: Record<number, string>;
  /** Bugünün kasası (src/lib/asilpos/kasa.ts): AsilPOS fiyatı siteden kendisi alır */
  kasa?: KasaName;
}) {
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const suggestionOf = useMemo(() => new Map(suggestions.map((s) => [s.productId, s])), [suggestions]);
  const linked = products.filter((p) => p.link);
  const unlinkedNoSuggestion = products.filter((p) => !p.link && !suggestionOf.has(p.id));
  const problems = linked.filter((p) => snapshotAt && linkStatus(itemById.get(p.link!.siteMenuId), p.link!.slot) !== "ok");
  // ?sekme=site: Yalnız sitede ile açılır (Yeni ürün'ün "sitede açıldı ama panelde açılamadı" kurtarma bağlantısı)
  const sekme = useSearchParams().get("sekme");
  const [tab, setTab] = useState<Tab>(sekme === "site" ? "site" : suggestions.length ? "oneriler" : "bagli");
  // Aynı ad ve eski ad önerileri seçili gelir (aktif ürünlerde); benzer adlar elle seçilir. Bağlamak yine düğmeyle
  const [chosen, setChosen] = useState<ReadonlySet<number>>(
    () => new Set(suggestions.filter((s) => s.confidence !== "similar" && productById.get(s.productId)?.active).map((s) => s.productId)),
  );
  const [pending, start] = useActionTransition();
  const [dialogFor, setDialogFor] = useState<MatchProduct | null>(null);
  const [unlinkFor, setUnlinkFor] = useState<MatchProduct | null>(null);
  const [busy, setBusy] = useState(false);
  // "Yalnız sitede" kalemden ürün açma penceresi (kalemin kimliği)
  const [openFor, setOpenFor] = useState<string | null>(null);
  const draftOf = useMemo(() => new Map(drafts.map((d) => [d.siteMenuId, d])), [drafts]);
  // "Hepsini panelde aç ve bağla": ön dolumu eksiksiz kalemler (fiyat sitenin); atlananlar nedeniyle (HER-ÜRÜN)
  // Önerisi olan ya da sitede aynı adlı başka kalemi panelde bağlı olan kalem toplu açılmaz (çift ürün olurdu)
  const bulk = useMemo(() => bulkNewFromSite(drafts, items, products, pendingNew, suggestions), [drafts, items, products, pendingNew, suggestions]);
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const [bulkOpen, setBulkOpen] = useState(false);
  /** Kalemin boş fiyatlarına önerilen panel ürünleri: "Ice Latte · M" */
  const coveringOf = (g: SiteGap) =>
    suggestions
      .filter((sg) => sg.siteMenuId === g.item.id && g.slots.includes(sg.slot))
      .flatMap((c) => {
        const p = productById.get(c.productId);
        return p ? [`${p.name} · ${p.size}`] : [];
      });

  const selected = suggestions.filter((s) => chosen.has(s.productId));
  const plansNote = bulkPlansNote(bulkDroppedPlans(planGroups, selected));

  function syncNow() {
    start(async () => {
      const res = await syncSiteMenuNow();
      if (!res.ok) return void toast.error(res.error);
      const r = res.data;
      toast.success("laffogato.net menüsüyle eşitlendi", {
        description:
          r.status === "ok"
            ? r.changed || r.unlinked
              ? `${num(r.changed)} ürün güncellendi${r.unlinked ? `, ${num(r.unlinked)} bağlantı kaldırıldı (kalem sitede yok)` : ""}.`
              : `Değişiklik yok (${num(r.items)} kalem).`
            : "Panel zaten güncel.",
      });
    });
  }

  function linkChosen() {
    if (!selected.length) return;
    start(async () => {
      const res = await linkSuggestedProducts(selected.map((s) => ({ productId: s.productId, siteMenuId: s.siteMenuId, slot: s.slot })));
      if (!res.ok) return void toast.error(res.error);
      const { linked: n, skipped, plansDropped } = res.data;
      setChosen(new Set());
      if (n) {
        const head = skipped.length
          ? `Bağlanamayan ${num(skipped.length)}: ${skipped.map((x) => `${x.label ?? x.productId} (${x.reason})`).join("; ")}`
          : "Her biri sitenin fiyatını ve menü durumunu aldı.";
        // Kalkan ileri tarihli şube fiyatları (KALANLAR §4 #11 c) iletinin sonunda
        toast.success(`${num(n)} ürün siteye bağlandı`, { description: plansDropped ? `${head} ${plansDropped}` : head });
      } else {
        toast.error(`Hiçbiri bağlanamadı: ${skipped.map((x) => `${x.label ?? x.productId} (${x.reason})`).join("; ")}`);
      }
    });
  }

  function openAll() {
    if (!bulk.ready.length) return;
    start(async () => {
      // Parça parça (sunucuda her istek en çok BULK_NEW_FROM_SITE_CHUNK kalem): uzun tek istek süre sınırına takılıp
      // bildirimi kaybetmesin; bir parça düşerse o ana dek açılanlar yine yazılır
      const created: { name: string }[] = [];
      const skipped: { name: string; reason: string }[] = [];
      let failed: string | null = null;
      for (let i = 0; i < bulk.ready.length; i += BULK_NEW_FROM_SITE_CHUNK) {
        const part = bulk.ready.slice(i, i + BULK_NEW_FROM_SITE_CHUNK);
        const res = await createAllProductsFromSite(part.map((r) => ({ siteMenuId: r.siteMenuId, name: r.name, categoryId: r.categoryId, rows: r.rows.map((x) => ({ slot: x.slot, size: x.size })) })));
        if (!res.ok) {
          failed = res.error;
          break;
        }
        created.push(...res.data.created);
        skipped.push(...res.data.skipped);
      }
      setBulkOpen(false);
      const why = skipped.length ? `Açılamayan ${num(skipped.length)}: ${skipped.map((x) => `${x.name} (${x.reason})`).join("; ")}` : null;
      if (failed) {
        toast.error(created.length ? `${num(created.length)} kalem açıldı, sonrası durdu: ${failed}` : failed, why ? { description: why } : undefined);
      } else if (created.length) {
        toast.success(`${num(created.length)} kalem panelde açıldı ve bağlandı`, {
          description: why ?? "Fiyatlar sitenin; reçetelerini Ürünler'de girin (Reçete yok süzgeci).",
        });
      } else {
        toast.error(why ?? "Hiçbiri açılamadı");
      }
    });
  }

  async function unlink(p: MatchProduct) {
    setBusy(true);
    const res = await tryAction(() => unlinkProductFromSite(p.id));
    setBusy(false);
    if (!res) return;
    setUnlinkFor(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${p.name} ${p.size}: site bağlantısı kaldırıldı`, res.data?.plansKept ? { description: res.data.plansKept, duration: 15_000 } : undefined);
  }

  const health = !configured
    ? { tone: "gray" as const, text: "Kurulmadı" }
    : state.lastError && (!state.lastOkAt || Date.parse(state.lastPullAt ?? "") > Date.parse(state.lastOkAt))
      ? { tone: "red" as const, text: "Hata" }
      : state.lastOkAt
        ? { tone: "green" as const, text: "Bağlı" }
        : { tone: "amber" as const, text: "Henüz eşitlenmedi" };

  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: "oneriler", label: "Öneriler", count: suggestions.length },
    { value: "bagli", label: "Bağlı", count: linked.length },
    { value: "bagsiz", label: "Panelde bağlı değil", count: unlinkedNoSuggestion.length },
    { value: "site", label: "Yalnız sitede", count: gaps.length },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4 xl:order-2">
          <StatusCard
            configured={configured}
            state={state}
            health={health}
            linkedCount={linked.length}
            itemCount={items.length}
            onSync={syncNow}
            syncing={pending}
            kasa={kasa}
          />
        </div>

        <div className="min-w-0 space-y-4 xl:order-1">
          {problems.length ? (
            <Card>
              <CardHeader icon={<Plug />} title="Bağlantısında sorun olan ürünler" description="Kopuk bağlantıda fiyata ve menü durumuna dokunulmaz, fiyat da değiştirilemez; düzeltin ya da kaldırın." />
              <ul className="divide-y divide-line border-t border-line">
                {problems.map((p) => {
                  const item = itemById.get(p.link!.siteMenuId);
                  const status = linkStatus(item, p.link!.slot);
                  return (
                    <li key={p.id} className={ROW}>
                      <Link href={productHref(p.id)} className="min-w-0 font-medium text-ink hover:underline">
                        {p.name} · {p.size}
                      </Link>
                      <span className="min-w-0 text-[13px] text-ink-mute">
                        {status === "broken"
                          ? `${item?.name ?? p.link!.siteMenuId}: sitede L fiyatı yok (tek boy)`
                          : `${p.link!.siteMenuId} sitenin listesinde yok; sonraki eşitlemede bağlantı kaldırılır`}
                      </span>
                      <span>
                        <Badge tone={status === "broken" ? "red" : "amber"} dot>
                          {status === "broken" ? "Kopuk" : "Sitede yok"}
                        </Badge>
                      </span>
                      <span className="flex gap-1.5">
                        <Button size="xs" variant="secondary" onClick={() => setDialogFor(p)} disabled={!configured}>
                          <Link2 size={13} aria-hidden="true" /> Değiştir
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setUnlinkFor(p)} className="text-bad hover:bg-bad-soft hover:text-bad">
                          <Unlink size={13} aria-hidden="true" /> Kaldır
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}

          <Segmented<Tab> label="Eşleştirme görünümü" value={tab} onChange={setTab} options={tabs} />

          {!snapshotAt && configured ? (
            <Notice
              tone="neutral"
              live="polite"
              title="Sitenin menüsü henüz alınmadı"
              text="Sağdaki “Siteyle eşitle” ile listeyi alın; öneriler ve sitedeki kalemler ondan sonra görünür."
            />
          ) : null}

          {tab === "oneriler" ? (
            <Card>
              <CardHeader
                icon={<ListChecks />}
                title="Öneriler"
                description="Bağlı olmayan ürünler için ada göre öneri: aynı ad, sitenin eski İngilizce adı ya da benzer ad. Hiçbiri kendiliğinden bağlanmaz; seçip “Önerileri bağla”ya basın. Bağlanan ürün sitenin fiyatını ve menü durumunu alır."
                meta={<span className="tabular">{num(selected.length)} / {num(suggestions.length)} seçili</span>}
                actions={
                  suggestions.length ? (
                    <Button size="sm" onClick={linkChosen} disabled={!configured || pending || !selected.length}>
                      <Link2 size={15} aria-hidden="true" /> {pending ? "Bağlanıyor…" : `Önerileri bağla (${num(selected.length)})`}
                    </Button>
                  ) : undefined
                }
              />
              {suggestions.length ? (
                <>
                  <ul className="divide-y divide-line border-t border-line">
                    {suggestions.map((sg) => {
                      const p = productById.get(sg.productId);
                      const item = itemById.get(sg.siteMenuId);
                      if (!p || !item) return null;
                      const adopt = adoptionText(p, item, sg.slot);
                      return (
                        <li key={sg.productId} className="px-5 py-3">
                          <div className="flex items-start gap-3">
                            <Checkbox
                              label={<span className="sr-only">{`${p.name} ${p.size} → ${item.name} bağlansın`}</span>}
                              checked={chosen.has(sg.productId)}
                              onChange={(e) =>
                                setChosen((cur) => {
                                  const next = new Set(cur);
                                  if (e.target.checked) next.add(sg.productId);
                                  else next.delete(sg.productId);
                                  return next;
                                })
                              }
                              className="mt-0.5"
                            />
                            <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
                              <span className="min-w-0">
                                <Link href={productHref(p.id)} className="font-medium text-ink hover:underline">
                                  {p.name} · {p.size}
                                </Link>
                                <span className="block text-xs text-ink-mute">
                                  {p.category} · panelde {panelMoney(p.price)}
                                  {!p.active ? " · pasif" : !p.showOnMenu ? " · QR menüde gizli" : ""}
                                </span>
                              </span>
                              <ArrowRight size={15} className="hidden text-ink-quiet sm:block" aria-hidden="true" />
                              <span className="min-w-0">
                                <span className="inline-flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-ink">{item.name}</span>
                                  <Badge tone={sg.confidence === "similar" ? "amber" : sg.confidence === "exact" ? "green" : "blue"}>{CONFIDENCE_LABEL[sg.confidence]}</Badge>
                                </span>
                                <span className="block text-xs text-ink-mute">
                                  {capSlot(sg.slot, item)} {money(sg.sitePriceMinor)} · {item.isActive ? "Satışta" : "Tükendi"}
                                </span>
                              </span>
                            </div>
                          </div>
                          {adopt ? <p className="mt-1 pl-7 text-xs text-warn">Bağlanınca: {adopt}</p> : null}
                        </li>
                      );
                    })}
                  </ul>
                  {plansNote ? (
                    <div className="border-t border-line px-5 py-3">
                      <Notice tone={plansNote.tone} size="sm" live="polite" title={plansNote.title} text={plansNote.text} />
                    </div>
                  ) : null}
                  <CardFooter>
                    <span className="flex flex-wrap gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setChosen(new Set(suggestions.map((x) => x.productId)))}>
                        Tümünü seç
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())} disabled={!selected.length}>
                        Seçimi temizle
                      </Button>
                    </span>
                    <Button onClick={linkChosen} disabled={!configured || pending || !selected.length}>
                      <Link2 size={16} aria-hidden="true" /> {pending ? "Bağlanıyor…" : `Önerileri bağla (${num(selected.length)})`}
                    </Button>
                  </CardFooter>
                </>
              ) : (
                <EmptyState
                  icon={<ListChecks />}
                  title={snapshotAt ? "Öneri yok" : "Önce siteyle eşitleyin"}
                  description={
                    snapshotAt
                      ? "Bağlı olmayan ürünlerin adı sitedeki bir kalemle eşleşmiyor. “Panelde bağlı değil” sekmesinden elle bağlayabilirsiniz."
                      : "Öneriler sitenin menü listesinden çıkar."
                  }
                />
              )}
            </Card>
          ) : null}

          {tab === "bagli" ? (
            <Card>
              <CardHeader icon={<Globe />} title="Bağlı ürünler" description="Fiyat ve menü durumu iki yerde aynı: panelde değişince önce siteye gider, sitede değişince panele gelir." />
              {linked.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {linked.map((p) => {
                    const item = itemById.get(p.link!.siteMenuId);
                    const status = snapshotAt ? linkStatus(item, p.link!.slot) : "ok";
                    const minor = item ? slotPriceMinor(item, p.link!.slot) : null;
                    const priceDiffers = minor !== null && minor !== toMinor(p.price);
                    return (
                      <li key={p.id} className={ROW}>
                        <span className="min-w-0">
                          <Link href={productHref(p.id)} className="font-medium text-ink hover:underline">
                            {p.name} · {p.size}
                          </Link>
                          <span className="block text-xs text-ink-mute">
                            {p.category} · panelde {panelMoney(p.price)}
                            {!p.active ? " · pasif" : !p.showOnMenu ? " · QR menüde gizli" : ""}
                          </span>
                        </span>
                        <span className="min-w-0">
                          <span className="font-medium text-ink">{item?.name ?? p.link!.siteMenuId}</span>
                          <span className="block text-xs text-ink-mute">
                            {item ? `${capSlot(p.link!.slot, item)} ${minor !== null ? money(minor) : "yok"} · ${item.isActive ? "Satışta" : "Tükendi"}` : `${p.link!.slot} fiyatı`}
                            {priceDiffers ? " · panelde farklı, sonraki eşitlemede düzelir" : ""}
                          </span>
                        </span>
                        <span>
                          <Badge tone={status === "ok" ? "blue" : status === "broken" ? "red" : "amber"} dot>
                            {status === "ok" ? "Sitede" : status === "broken" ? "Kopuk" : "Sitede yok"}
                          </Badge>
                        </span>
                        <span className="flex gap-1.5">
                          <Button size="xs" variant="secondary" onClick={() => setDialogFor(p)} disabled={!configured}>
                            <Link2 size={13} aria-hidden="true" /> Değiştir
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => setUnlinkFor(p)} className="text-bad hover:bg-bad-soft hover:text-bad">
                            <Unlink size={13} aria-hidden="true" /> Kaldır
                          </Button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState icon={<Globe />} title="Henüz bağlı ürün yok" description="Önerileri bağlayın ya da ürünleri tek tek bağlayın." />
              )}
            </Card>
          ) : null}

          {tab === "bagsiz" ? (
            <Card>
              <CardHeader
                icon={<Store />}
                title="Panelde bağlı olmayan ürünler"
                description="Önerisi olmayan ürünler. Yalnız panelde olanlar (Su, Damla Soda gibi) bağlı kalmaz; fiyatları ve menü durumları yalnız panelde değişir."
              />
              {unlinkedNoSuggestion.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {unlinkedNoSuggestion.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 text-sm">
                      <span className="min-w-0 flex-1">
                        <Link href={productHref(p.id)} className="font-medium text-ink hover:underline">
                          {p.name} · {p.size}
                        </Link>
                        <span className="block text-xs text-ink-mute">
                          {p.category} · {panelMoney(p.price)}
                          {!p.active ? " · pasif" : ""}
                        </span>
                      </span>
                      <Button size="xs" variant="secondary" onClick={() => setDialogFor(p)} disabled={!configured}>
                        <Link2 size={13} aria-hidden="true" /> Bağla
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Store />} title="Hepsi bağlı ya da önerisi var" />
              )}
            </Card>
          ) : null}

          {tab === "site" ? (
            <Card>
              <CardHeader
                icon={<Globe />}
                title="Yalnız sitede olan kalemler"
                description="Panelde bağlı ürünü olmayan site kalemleri ve fiyatları. Panelde ürünü yoksa “Panelde aç ve bağla” her fiyatı bir boy olarak sitenin adı, fiyatı ve menü durumuyla açar ve bağlar; reçetesini sonra girin. Panelde başka adla varsa “Panelde bağlı değil” sekmesinden bağlayın."
                actions={
                  bulk.ready.length > 1 ? (
                    <Button
                      size="sm"
                      onClick={() => setBulkOpen(true)}
                      disabled={!configured || pending}
                      title={configured ? "Listedeki kalemleri sitenin adı, fiyatı ve menü durumuyla panelde açar ve bağlar; fiyat değişmez" : "Site bağlantısı kurulmamış"}
                    >
                      <Plus size={14} aria-hidden="true" /> Hepsini panelde aç ve bağla ({num(bulk.ready.length)})
                    </Button>
                  ) : undefined
                }
                actionsClassName="max-sm:w-full"
              />
              {gaps.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {gaps.map((g) => {
                    const covering = coveringOf(g);
                    return (
                      <li key={g.item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 text-sm">
                        {/* Telefonda ad kendi satırında; fiyatlar ve düğme altında */}
                        <span className="min-w-0 flex-1 max-sm:basis-full">
                          <span className="font-medium text-ink">{g.item.name}</span>
                          <span className="block text-xs text-ink-mute">
                            {g.item.categoryLabel} · {g.item.id}
                          </span>
                        </span>
                        <span className="text-xs text-ink-mute tabular">
                          {g.slots.map((sl) => `${capSlot(sl, g.item)} ${money(slotPriceMinor(g.item, sl) ?? 0)}`).join(" · ")}
                        </span>
                        {!g.item.isActive ? <Badge tone="amber">Tükendi</Badge> : null}
                        {draftOf.get(g.item.id)?.rows.length ? (
                          <Button
                            size="xs"
                            variant="secondary"
                            className="max-sm:ml-auto"
                            onClick={() => setOpenFor(g.item.id)}
                            disabled={!configured}
                            title={configured ? "Ürünü sitenin adı ve fiyatıyla panelde açar ve bu kaleme bağlar" : "Site bağlantısı kurulmamış"}
                          >
                            <Plus size={13} aria-hidden="true" /> Panelde aç ve bağla
                          </Button>
                        ) : null}
                        {covering.length ? <span className="w-full text-xs text-info">Öneride: {covering.join(", ")}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState icon={<Globe />} title={snapshotAt ? "Sitedeki her kalemin panelde bağlısı var" : "Sitenin menüsü henüz alınmadı"} />
              )}
            </Card>
          ) : null}
        </div>
      </div>

      {openFor && itemById.get(openFor) && draftOf.get(openFor) ? (
        <SiteNewProductDialog
          item={itemById.get(openFor)!}
          draft={draftOf.get(openFor)!}
          categories={categories}
          products={products}
          pendingNew={pendingNew}
          covering={coveringOf(gaps.find((g) => g.item.id === openFor) ?? { item: itemById.get(openFor)!, slots: [] })}
          onClose={() => setOpenFor(null)}
        />
      ) : null}

      <ConfirmDialog
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onConfirm={openAll}
        pending={pending}
        tone="primary"
        title={`${num(bulk.ready.length)} kalem panelde açılıp bağlansın mı?`}
        confirmLabel="Hepsini aç ve bağla"
        description={
          <div className="space-y-3">
            <p>Her kalem sitenin adı, fiyatı ve menü durumuyla açılır ve bağlanır: fiyat hiçbir yerde değişmez. Reçeteleri boş açılır; sonra Ürünler&apos;de girin.</p>
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-line px-3 py-2 text-xs">
              {bulk.ready.map((r) => (
                <li key={r.siteMenuId}>
                  <span className="font-medium text-ink">{r.name}</span> · {r.rows.map((x) => `${x.size} ${money(x.priceMinor)}`).join(", ")} ·{" "}
                  {categoryName.get(r.categoryId) ?? "kategori"}
                </li>
              ))}
            </ul>
            {bulk.skipped.length ? (
              <p className="text-xs">
                Bunlar tek tek açılır: {bulk.skipped.map((x) => `${x.siteName} (${x.reason})`).join("; ")}.
              </p>
            ) : null}
          </div>
        }
      />

      {dialogFor ? (
        <SiteLinkDialog
          open
          onClose={() => setDialogFor(null)}
          product={{ id: dialogFor.id, name: dialogFor.name, size: dialogFor.size, price: dialogFor.price, active: dialogFor.active, showOnMenu: dialogFor.showOnMenu }}
          current={dialogFor.link}
          linkPrices={dialogPlans(planGroups, dialogFor)}
        />
      ) : null}

      <ConfirmDialog
        open={unlinkFor !== null}
        onClose={() => setUnlinkFor(null)}
        onConfirm={() => unlinkFor && void unlink(unlinkFor)}
        pending={busy}
        title="Site bağlantısı kaldırılsın mı?"
        confirmLabel="Bağlantıyı kaldır"
        description={
          unlinkFor
            ? `${unlinkFor.name} · ${unlinkFor.size} ile ${itemById.get(unlinkFor.link?.siteMenuId ?? "")?.name ?? unlinkFor.link?.siteMenuId ?? ""} arasındaki bağlantı kalkar. Ürün şubelerin menüsünden çıkar (Şubesiz); şubesini ürün kartından yeniden seçin. Bundan sonra iki yer ayrı değişir.${unlinkPlans[unlinkFor.id] ? ` ${unlinkPlans[unlinkFor.id]}` : ""}`
            : undefined
        }
      />
    </div>
  );
}

/** Bağlantının durumu: son eşitleme, ping, kalem sayısı, son değişiklikler ve kaldırılan bağlantılar; "Siteyle eşitle" */
function StatusCard({
  configured,
  state,
  health,
  linkedCount,
  itemCount,
  onSync,
  syncing,
  kasa,
}: {
  configured: boolean;
  state: MenuSyncState;
  health: { tone: "gray" | "red" | "green" | "amber"; text: string };
  linkedCount: number;
  itemCount: number;
  onSync: () => void;
  syncing: boolean;
  kasa: KasaName;
}) {
  return (
    <Card>
      <CardHeader
        icon={<Plug />}
        title="laffogato.net bağlantısı"
        meta={
          <Badge tone={health.tone} dot>
            {health.text}
          </Badge>
        }
        actions={
          configured ? (
            <Button variant="secondary" size="sm" onClick={onSync} disabled={syncing}>
              <RefreshCw size={14} className={cn(syncing && "animate-spin")} aria-hidden="true" /> Siteyle eşitle
            </Button>
          ) : undefined
        }
      />
      <CardContent className="space-y-3 text-sm">
        {configured ? (
          <>
            <div className="divide-y divide-line rounded-2xl bg-surface px-4 ring-1 ring-line">
              <KeyValue className="py-2.5" label="Son eşitleme" value={state.lastOkAt ? dateTimeTR(state.lastOkAt) : "—"} />
              <KeyValue className="py-2.5" label="Sitenin son pingi" value={state.lastPingAt ? dateTimeTR(state.lastPingAt) : "—"} />
              <KeyValue className="py-2.5" label="Sitedeki kalem" value={state.itemCount !== null ? num(state.itemCount) : itemCount ? num(itemCount) : "—"} />
              <KeyValue className="py-2.5" label="Bağlı ürün" value={num(linkedCount)} />
              <KeyValue className="py-2.5" label="Son eşitlemede değişen" value={state.changedRows !== null ? `${num(state.changedRows)} ürün` : "—"} />
            </div>
            {health.tone === "red" && state.lastError ? <Notice tone="bad" size="sm" title={state.lastError} /> : null}
            {state.lastChanges.length ? (
              <details className="rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-line">
                <summary className="cursor-pointer text-[13px] font-medium text-ink-soft">
                  Siteden gelen son değişiklikler{state.lastChangedAt ? ` · ${dateTimeTR(state.lastChangedAt)}` : ""}
                </summary>
                <ul className="mt-2 space-y-1 text-[13px] text-ink-mute">
                  {state.lastChanges.map((c, i) => (
                    <li key={`${c.productId}-${i}`}>
                      <span className="text-ink">{c.label}</span>: {c.text}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {state.unlinked.length ? (
              <Notice tone="warn" size="sm" title={`Sitede silindiği için bağlantısı kaldırılanlar (${num(state.unlinked.length)})`}>
                <ul className="space-y-1">
                  {state.unlinked.map((u, i) => (
                    <li key={`${u.productId}-${u.at}-${i}`}>
                      {dateTimeTR(u.at)} · {u.label} ({u.siteMenuId}, {u.slot})
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : null}
            <p className="text-[13px] leading-5 text-ink-mute">
              Sitede bir kalem değişince panel birkaç saniyede alır. Fiyat panelde değişince önce siteye yazılır;{" "}
              {kasa === "AsilPOS" ? "AsilPOS yeni fiyatı siteden kendisi alır." : "kasadaki (eski kasa) fiyat elle değişir."}
            </p>
          </>
        ) : (
          // H4: kurulum talimatı sahibin işi değil; evi Ayarlar › laffogato.net, burada yalnız Teknik ayrıntı'da
          <Notice
            tone="neutral"
            title="Site bağlantısı kurulmadı: eşleştirme yapılamaz"
            tech={
              <ol className="list-decimal space-y-1.5 pl-5">
                <li>
                  Bağlantı karaokeyle aynı anahtarı kullanır: Vercel&apos;de iki projeye de (laffogato.net ve bu panel) aynı değerle <code>KARAOKE_SYNC_SECRET</code>{" "}
                  ekleyin (en az 32 karakter), ikisini yeniden yayınlayın.
                </li>
                <li>Bu sayfayı yenileyin, “Siteyle eşitle”ye basın; öneriler görünür.</li>
                <li>
                  Anahtar yokken bağlı olmayan ürünler eskisi gibi çalışır; bağlı kalmış ürünlerin fiyatı ve menü durumu anahtar gelene kadar değiştirilemez
                  (iki yer ayrışmasın) ya da bağlantıları kaldırılır. Ayrıntı: docs/SITE-MENU.md.
                </li>
              </ol>
            }
          />
        )}
      </CardContent>
    </Card>
  );
}
