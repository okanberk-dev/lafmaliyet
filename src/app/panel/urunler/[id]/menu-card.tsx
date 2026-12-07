"use client";

import { ImageIcon, ListChecks, Pencil, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { KeyValue } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { gorselAdresiSorunu, type GorselKaynagi } from "@/lib/menu/urun-gorseli";
import type { SlotPrices } from "@/lib/prices/branch";
import { pinnedOnAddText as pinnedText } from "@/lib/prices/pin";
import {
  ARCHIVE_UNSUPPORTED,
  archiveConfirmText,
  branchOffConfirmText,
  CATEGORY_OPTIONS_NOTE,
  CATEGORY_UNSUPPORTED,
  RESTORE_NOTE,
  restoreConfirmText,
  SITE_CLOSED_NOTE,
} from "@/lib/site-menu/item-writes";
import { nameProblem } from "@/lib/site-menu/rename";
import type { SiteCategory } from "@/lib/site-menu/schema";
import { setProductBranch, setProductCustomerMenu } from "@/server/actions/sale-item-branches";
import { renameSiteItem } from "@/server/actions/site-menu";
import { setProductImage } from "@/server/actions/urun-gorseli";
import { setProductMenuRemoved, setProductSiteCategory } from "@/server/actions/urun-menusu";

/** "Menüde" kartındaki bir şube: ürün orada satılıyor mu ve "Bu şubede satılmasın / satılsın" kapalıysa nedeni */
export interface ProductMenuBranch {
  id: string;
  name: string;
  /** Sitenin ana şubesi (web ve şube seçilmemiş uygulama onun listesi) */
  home: boolean;
  selling: boolean;
  /** Düğme kapalı: nedeni (bayrak yok, ürün menüden kaldırılmış, yalnız bu şubede satılıyor...); açıksa null */
  reason: string | null;
}

/** "Kasadaki görsel" (7 Ara; kural src/lib/menu/urun-gorseli.ts) */
export interface ProductImageInfo {
  /** Kasaya giden görsel; yoksa null */
  url: string | null;
  /** `panel`: elle verildi; `site`: laffogato.net'teki görsel; null: görsel yok */
  source: GorselKaynagi;
  /** Bağlı üründe sitenin görseli (elle verilen kaldırılınca bu döner); yoksa null */
  siteImage: string | null;
  /** Sitenin adı (`laffogato.net`): elle verilen adres yalnız oradan */
  siteHost: string;
}

/** Ürün kartının "Menüde" kartının verisi (sunucudan; src/app/panel/urunler/[id]/page.tsx) */
export interface ProductMenuInfo {
  productId: number;
  /** Ürünün paneldeki adı (onay metni) */
  name: string;
  /** laffogato.net'e bağlı: yazım önce siteye */
  bound: boolean;
  /** Menüden kaldırılmış (her şube); bağlı üründe sitenin kopyası */
  removed: boolean;
  /** Bağlı, kaldırılmamış kalemde sitenin menü bayrağı her şubede kapalı (`onMenu: false`) */
  siteClosed?: boolean;
  /** Menüsünde olduğu şubelerin adları ("Tuzla ve Marina"); hiçbiri yoksa boş */
  branchNames: string;
  /**
   * Tek şubeden kaldır (P10): bağlı üründe sitenin şubeleri (önce sitede, `listed`), bağsız üründe açık şubeler (panelin
   * kaydı). Verilmezse liste yok
   */
  branches?: ProductMenuBranch[];
  /** Müşteriye (ve kasaya) görünen ad: bağlıda sitedeki ad, bağsızda ürünün adı */
  displayName: string;
  /** Menü kategorisi: bağlıda sitenin kategorisi, bağsızda panelin kategorisi */
  categoryLabel: string;
  /** Kasadaki görsel; verilmezse bölüm yok */
  image?: ProductImageInfo;
  /** Bağlı üründe sitenin desteği ve kategorileri; bağsızda null */
  site: {
    /** Site bağlantısının anahtarı tanımlı */
    configured: boolean;
    siteMenuId: string;
    categoryKey: string;
    /** `writes.archive`, `writes.name`, `writes.category` (son çekmede) */
    archiveOk: boolean;
    renameOk: boolean;
    categoryOk: boolean;
    categories: SiteCategory[];
  } | null;
}

const LINK_OFF_TEXT = "Site bağlantısı kurulmamış: siteye bağlı ürünün menüsü buradan değişmez.";

/**
 * "Menüde" (P10; tasarım docs/planlar/kasa-menu-panelden.md §8.3 M-C2 ve M-E1): ürünün menüde olup olmadığı, müşteriye
 * görünen adı ve menü kategorisi. Bağlı üründe her değişiklik önce laffogato.net'e yazılır; site kabul etmezse panelde
 * hiçbir şey değişmez ve neden söylenir. Site desteklemiyorsa düğme kapalı, nedeni yazılı. Bağsız üründe menüden
 * kaldırma panelin kendi kaydıdır (site yokken de çalışır); adı ve kategorisi ürün bilgilerinden değişir.
 */
export function ProductMenuCard({ info }: { info: ProductMenuInfo }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [branchOff, setBranchOff] = useState<ProductMenuBranch | null>(null);
  const site = info.site;
  const offReason = info.bound && site && !site.configured ? LINK_OFF_TEXT : null;
  const archiveReason = offReason ?? (info.bound && site && !site.archiveOk ? ARCHIVE_UNSUPPORTED : null);
  const renameReason =
    offReason ??
    (info.bound && site && !site.renameOk ? "Sitenin bu sürümü panelden ad değiştirmeyi desteklemiyor (laffogato.net güncellenince açılır)." : null);
  const categoryReason = offReason ?? (info.bound && site && (!site.categoryOk || !site.categories.length) ? CATEGORY_UNSUPPORTED : null);

  async function setRemoved(removed: boolean) {
    setBusy(true);
    const res = await tryAction(() => setProductMenuRemoved({ productId: info.productId, removed }));
    setBusy(false);
    if (!res) return;
    setConfirm(false);
    setRestoring(false);
    if (!res.ok) return void toast.error(res.error);
    if (!res.data.changed) return void toast.info(removed ? `${info.displayName} zaten menüden kaldırılmış` : `${info.displayName} zaten menüde`);
    toast.success(removed ? `${info.displayName} menüden kaldırıldı` : `${info.displayName} menüye geri kondu`, {
      description: info.bound
        ? removed
          ? "Uygulamadan, webden ve kasalardan birkaç dakika içinde kalkar."
          : "Uygulamada, webde ve kasalarda (sitenin bütün şubelerinde) birkaç dakika içinde yeniden satışa açılır."
        : removed
          ? "Kasalardan bir sonraki menü güncellemesinde kalkar."
          : "Kasalara bir sonraki menü güncellemesinde eski hâliyle döner.",
    });
  }

  /** Tek şubeden kaldır / geri koy: bağlıda önce sitede (`listed`), bağsızda panelin kaydı; öbür şubeler etkilenmez */
  async function setSelling(b: ProductMenuBranch, selling: boolean) {
    setBusy(true);
    const res = await tryAction(() =>
      info.bound
        ? setProductCustomerMenu({ productId: info.productId, branchId: b.id, listed: selling })
        : setProductBranch({ productId: info.productId, branchId: b.id, onMenu: selling }),
    );
    setBusy(false);
    if (!res) return;
    setBranchOff(null);
    if (!res.ok) return void toast.error(res.error);
    if (!res.data.changed) return void toast.info(selling ? `${info.displayName} zaten ${b.name}'da satılıyor` : `${info.displayName} zaten ${b.name}'da satılmıyor`);
    // P5-Ş1 (bağsız, panelde) ve P5-Ş1-b (bağlı, siteye): şubeye eklerken bugünkü fiyat şubenin kendi fiyatı olur (sunucu
    // söyler); bağlı üründe site yazamadıysa şube eklenmiştir, uyarı nedeni ve Sabitleme yolunu söyler
    const pinned: SlotPrices | null = res.data.pinned;
    const pinError = "pinError" in res.data && typeof res.data.pinError === "string" ? res.data.pinError : null;
    const title = selling ? `${info.displayName} ${b.name}'da yeniden satılıyor` : `${info.displayName} ${b.name}'da satılmayacak`;
    if (selling && pinError) return void toast.warning(title, { description: pinError, duration: 15_000 });
    toast.success(title, {
      description: info.bound
        ? selling
          ? `${b.name} kasasına, uygulamaya ve masa QR'ına birkaç dakika içinde gelir${b.home ? "; webde de görünür" : ""}.${pinned ? ` ${pinnedText(b.name, pinned)}` : ""}`
          : `${b.name} kasasından, uygulamadan ve masa QR'ından birkaç dakika içinde kalkar${b.home ? "; webden de" : ""}. Öbür şubeler etkilenmez.`
        : selling
          ? `${b.name} kasasına bir sonraki menü güncellemesinde gelir.${pinned ? ` ${pinnedText(b.name, pinned)}` : ""}`
          : `${b.name} kasasından bir sonraki menü güncellemesinde kalkar. Öbür şubeler etkilenmez.`,
    });
  }

  return (
    <Card>
      <CardHeader
        icon={<ListChecks />}
        title="Menüde"
        description={
          info.bound
            ? "Müşteri menüsü (uygulama, web, masa QR'ı) ve kasalar: değişiklik önce laffogato.net'e yazılır."
            : "Kasaların menüsü: değişiklik yalnız bu panelde ve şubelerin kasasında."
        }
        meta={
          info.removed ? (
            <Badge tone="amber" dot>
              Menüden kaldırıldı
            </Badge>
          ) : (
            <Badge tone="green" dot>
              Menüde
            </Badge>
          )
        }
      />
      <CardContent className="space-y-3 text-sm">
        <div className="divide-y divide-line rounded-2xl bg-surface px-4 ring-1 ring-line">
          <KeyValue
            className="py-2.5"
            label={info.bound ? "Müşteriye görünen ad" : "Kasada görünen ad"}
            value={
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                {info.displayName}
                {info.bound && site && !renameReason ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRenaming(true)}
                    disabled={busy}
                    aria-label={`Müşteriye görünen adı değiştir: ${info.displayName}`}
                  >
                    <Pencil size={14} aria-hidden="true" /> Değiştir
                  </Button>
                ) : null}
              </span>
            }
          />
          <KeyValue
            className="py-2.5"
            label="Menü kategorisi"
            value={
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                {info.categoryLabel || "—"}
                {info.bound && site && !categoryReason ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setMoving(true)}
                    disabled={busy}
                    aria-label={`Menü kategorisini değiştir: ${info.categoryLabel}`}
                  >
                    <Pencil size={14} aria-hidden="true" /> Değiştir
                  </Button>
                ) : null}
              </span>
            }
          />
          {info.branches?.length ? null : (
            <KeyValue className="py-2.5" label="Satıldığı şubeler" value={info.branchNames || "Hiçbir şubede değil"} />
          )}
        </div>

        {info.branches?.length ? (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-ink-mute">Hangi şubede satılsın</p>
            <ul className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
              {info.branches.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <span className="min-w-0 flex-1 font-medium text-ink">{b.name}</span>
                  <Badge tone={b.selling ? "green" : "gray"} dot>
                    {b.selling ? "Satılıyor" : "Satılmıyor"}
                  </Badge>
                  <Button
                    size="sm"
                    variant={b.selling ? "ghost" : "secondary"}
                    onClick={() => (b.selling ? setBranchOff(b) : void setSelling(b, true))}
                    disabled={busy || b.reason !== null}
                    aria-label={b.selling ? `${info.displayName} ${b.name}'da satılmasın` : `${info.displayName} ${b.name}'da satılsın`}
                  >
                    {b.selling ? "Bu şubede satılmasın" : "Bu şubede satılsın"}
                  </Button>
                  {b.reason ? <p className="basis-full text-xs leading-5 text-ink-mute">{b.reason}</p> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {info.image ? <ProductImageRow productId={info.productId} name={info.displayName} image={info.image} bound={info.bound} /> : null}

        {info.bound ? (
          <ul className="space-y-1 text-xs leading-5 text-ink-mute">
            {renameReason ? <li>Ad: {renameReason}</li> : null}
            {categoryReason ? <li>Kategori: {categoryReason}</li> : null}
            <li>Paneldeki ürün adı ve kategorisi (maliyet ve raporlar için) ayrıdır; burada değişmez.</li>
          </ul>
        ) : (
          <p className="text-xs leading-5 text-ink-mute">
            Ad ve kategori ürünün kendi adı ve kategorisidir: yukarıdaki ürün bilgilerinden değiştirin, kaydedince kasalara da gider.
          </p>
        )}

        {info.siteClosed && !info.removed ? <p className="text-xs leading-5 text-ink-mute">{SITE_CLOSED_NOTE}</p> : null}

        {info.removed ? (
          <Notice
            tone="warn"
            size="sm"
            title="Bu ürün menüden kaldırıldı"
            text={
              info.bound
                ? `Uygulamada, webde, masa QR'ında ve kasalarda satılmıyor. Ürün, reçetesi ve geçmiş satışları yerinde. ${RESTORE_NOTE}`
                : "Kasalarda satılmıyor. Ürün, reçetesi ve geçmiş satışları yerinde; geri koyunca her şubede eski hâliyle döner."
            }
          />
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {info.removed ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => (info.bound ? setRestoring(true) : void setRemoved(false))}
              disabled={busy || !!archiveReason}
            >
              <RotateCcw size={15} aria-hidden="true" /> Menüye geri koy
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirm(true)}
              disabled={busy || !!archiveReason}
              className="text-bad hover:bg-bad-soft hover:text-bad"
            >
              <Undo2 size={15} aria-hidden="true" /> Menüden kaldır
            </Button>
          )}
          {archiveReason ? <p className="text-xs leading-5 text-ink-mute">{archiveReason}</p> : null}
        </div>
      </CardContent>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => void setRemoved(true)}
        pending={busy}
        title="Menüden kaldırılsın mı?"
        confirmLabel="Menüden kaldır"
        description={archiveConfirmText(info.displayName, {
          bound: info.bound,
          branches: info.branchNames,
        })}
      />

      <ConfirmDialog
        open={restoring}
        onClose={() => setRestoring(false)}
        onConfirm={() => void setRemoved(false)}
        pending={busy}
        title="Menüye geri konsun mu?"
        confirmLabel="Menüye geri koy"
        tone="primary"
        description={restoreConfirmText(info.displayName)}
      />

      <ConfirmDialog
        open={branchOff !== null}
        onClose={() => setBranchOff(null)}
        onConfirm={() => {
          if (branchOff) void setSelling(branchOff, false);
        }}
        pending={busy}
        title={branchOff ? `${branchOff.name}'da satılmasın mı?` : ""}
        confirmLabel="Bu şubede satılmasın"
        description={branchOff ? branchOffConfirmText(info.displayName, branchOff.name, { bound: info.bound, home: branchOff.home }) : ""}
      />

      {renaming && site ? <DisplayNameDialog siteMenuId={site.siteMenuId} current={info.displayName} onClose={() => setRenaming(false)} /> : null}
      {moving && site ? (
        <CategoryDialog
          productId={info.productId}
          name={info.displayName}
          current={site.categoryKey}
          categories={site.categories}
          onClose={() => setMoving(false)}
        />
      ) : null}
    </Card>
  );
}

/**
 * "Müşteriye görünen ad" (docs/SITE-MENU.md › Sitedeki ad): laffogato.net'teki kalemin adı; sitede, uygulamada ve kasada
 * (AsilPOS adı siteden alır) görünür. Paneldeki ürün adı değişmez. Boy adın parçası değildir.
 */
function DisplayNameDialog({ siteMenuId, current, onClose }: { siteMenuId: string; current: string; onClose: () => void }) {
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const problem = nameProblem(name);
  const same = name.replace(/\s+/g, " ").trim() === current;

  async function save() {
    if (problem || same) return;
    setBusy(true);
    const res = await tryAction(() => renameSiteItem({ siteMenuId, name, expectName: current }));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(`Müşteriye görünen ad: ${current} → ${res.data.done[0]?.to ?? name}`, {
      description: "Uygulama, web ve kasalar yeni adı birkaç dakikada gösterir.",
    });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Müşteriye görünen ad"
      description="Uygulamada, webde, masa QR'ında ve kasada görünen ad. Paneldeki ürün adı değişmez; boy (M / L) adda yazılmaz."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          <Button onClick={() => void save()} disabled={busy || !!problem || same}>
            Kaydet
          </Button>
        </>
      }
    >
      <Field label="Yeni ad" htmlFor="musteri-adi" error={name && problem ? problem : undefined} hint={`Şimdiki: ${current}`}>
        <Input id="musteri-adi" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} data-autofocus autoComplete="off" />
      </Field>
    </Dialog>
  );
}

/** "Menü kategorisi": sitenin kategorilerinden biri; kalem yeni kategorinin sonuna düşer */
function CategoryDialog({
  productId,
  name,
  current,
  categories,
  onClose,
}: {
  productId: number;
  name: string;
  current: string;
  categories: SiteCategory[];
  onClose: () => void;
}) {
  const [key, setKey] = useState(current);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (key === current) return;
    setBusy(true);
    const res = await tryAction(() => setProductSiteCategory({ productId, categoryKey: key }));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    if (res.data.changed)
      toast.success(`${name}: menü kategorisi ${res.data.to}`, {
        description: "Uygulama, web ve kasalar birkaç dakikada yeni kategoride gösterir.",
      });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Menü kategorisi"
      description="Ürünün uygulamada, webde, masa QR'ında ve kasada durduğu kategori. Paneldeki kategori (maliyet ve raporlar) değişmez."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          <Button onClick={() => void save()} disabled={busy || key === current}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Kategori" htmlFor="menu-kategorisi">
          <Select id="menu-kategorisi" value={key} onChange={(e) => setKey(e.target.value)}>
            {categories.some((c) => c.key === current) ? null : <option value={current}>{current || "—"}</option>}
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Notice tone="neutral" size="sm" title="Seçenekler değişebilir" text={CATEGORY_OPTIONS_NOTE} />
      </div>
    </Dialog>
  );
}

const IMAGE_SOURCE_TEXT: Record<Exclude<GorselKaynagi, null>, string> = {
  panel: "Bu panelde verildi",
  site: "laffogato.net'teki fotoğraf",
};

/**
 * "Kasadaki görsel": kasalardaki ürün kartının fotoğrafı. Bağlı üründe kendiliğinden laffogato.net'teki fotoğraf; isteğe
 * bağlı olarak sitedeki başka bir görselin adresi verilebilir (yükleme görsel deposu gelince). Elle verilen kaldırılınca
 * bağlı üründe sitenin fotoğrafı döner, bağsız üründe görsel kalmaz (kasada baş harfler)
 */
function ProductImageRow({ productId, name, image, bound }: { productId: number; name: string; image: ProductImageInfo; bound: boolean }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    const res = await tryAction(() => setProductImage({ productId, url: null }));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${name}: elle verilen görsel kaldırıldı`, {
      description: image.siteImage ? "Kasalarda yine laffogato.net'teki fotoğraf görünür (bir sonraki menü güncellemesinde)." : "Kasalarda bir sonraki menü güncellemesinde görselsiz görünür.",
    });
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-ink-mute">Kasadaki görsel</p>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-line">
        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-panel ring-1 ring-line">
          {image.url && broken !== image.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- laffogato.net'teki herkese açık görsel; iyileştirici gerekmez
            <img src={image.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" onError={() => setBroken(image.url)} />
          ) : (
            <ImageIcon size={20} aria-hidden="true" className="text-ink-quiet" />
          )}
        </span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block font-medium text-ink">{image.source ? IMAGE_SOURCE_TEXT[image.source] : "Görsel yok"}</span>
          <span className="block text-xs leading-5 text-ink-mute">
            {image.source === null
              ? "Kasada ürün kartı baş harflerle görünür."
              : image.source === "panel" && bound
                ? "Menüyü Asil yönetim panelinden alan kasalarda laffogato.net'teki fotoğrafın yerine bu görsel görünür; menüyü siteden alan kasada ve müşteri menüsünde sitedeki fotoğraf kalır."
                : "Kasalara bir sonraki menü güncellemesinde gider."}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={busy} aria-label={`Kasadaki görseli ${image.source ? "değiştir" : "ver"}: ${name}`}>
            <Pencil size={14} aria-hidden="true" /> {image.source ? "Değiştir" : "Görsel ver"}
          </Button>
          {image.source === "panel" ? (
            <Button size="sm" variant="ghost" onClick={() => void remove()} disabled={busy} aria-label={`Elle verilen görseli kaldır: ${name}`}>
              <Trash2 size={14} aria-hidden="true" /> Kaldır
            </Button>
          ) : null}
        </span>
      </div>
      {editing ? <ImageDialog productId={productId} name={name} image={image} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

/** Görsel adresi: yalnız laffogato.net'teki bir görselin https adresi (kasalar görseli yalnız oradan alır) */
function ImageDialog({ productId, name, image, onClose }: { productId: number; name: string; image: ProductImageInfo; onClose: () => void }) {
  const [url, setUrl] = useState(image.source === "panel" ? (image.url ?? "") : "");
  const [busy, setBusy] = useState(false);
  const problem = url.trim() ? gorselAdresiSorunu(url, `https://${image.siteHost}`) : null;
  const same = image.source === "panel" && url.trim() === image.url;

  async function save() {
    if (!url.trim() || problem || same) return;
    setBusy(true);
    const res = await tryAction(() => setProductImage({ productId, url }));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.data.changed ? `${name}: kasadaki görsel kaydedildi` : `${name}: görsel zaten bu`, {
      description: "Kasalar bir sonraki menü güncellemesinde gösterir.",
    });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Kasadaki görsel"
      description={`Kasalardaki ürün kartında görünen fotoğraf. ${image.siteHost}'teki bir görselin adresini yapıştırın (görselin üstüne sağ tıklayıp "Görsel adresini kopyala"). Fotoğraf yükleme, görsel deposu kurulunca gelecek.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          <Button onClick={() => void save()} disabled={busy || !url.trim() || !!problem || same}>
            Kaydet
          </Button>
        </>
      }
    >
      <Field label="Görselin adresi" htmlFor="urun-gorsel-adresi" error={problem ?? undefined} hint={image.siteImage ? "Boş bırakıp vazgeçerseniz laffogato.net'teki fotoğraf kalır." : undefined}>
        <Input
          id="urun-gorsel-adresi"
          value={url}
          maxLength={300}
          inputMode="url"
          placeholder={`https://${image.siteHost}/menu/…`}
          onChange={(e) => setUrl(e.target.value)}
          data-autofocus
          autoComplete="off"
        />
      </Field>
    </Dialog>
  );
}
