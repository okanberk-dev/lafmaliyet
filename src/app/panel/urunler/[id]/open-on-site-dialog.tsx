"use client";

import { useId, useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, NumberInput, Select } from "@/components/ui/form";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { parseNumberTR } from "@/lib/calc/expr";
import {
  duplicateMessage,
  openedNotice,
  openExistingDescription,
  SITE_ITEM_NAME_MAX,
  SITE_ONLY_HREF,
  SITE_TAX_CHOICES,
  siteNameTaken,
  validSitePrice,
  type ExistingSiteRow,
  type SiteFace,
} from "@/lib/site-menu/create";
import type { LinkPricePreview } from "@/lib/site-menu/link-prices";
import type { SiteCategory } from "@/lib/site-menu/schema";
import { fromMinor, toMinor } from "@/lib/site-menu/slot";
import { openExistingOnSite } from "@/server/actions/site-menu";

import { LinkPriceNotes } from "../link-price-notes";
import { priceText } from "../price-text";
import type { LinkedValues } from "../site-link-dialog";

/** Siteye giden istek sonucu belirsiz kaldı ya da kalem sitede açıldı: pencerede kalan açıklama */
interface SiteProblem {
  tone: "bad" | "warn";
  title: string;
  message: string;
  recover: boolean;
}

/**
 * Ürün kartı › Site menüsü › "Sitede aç ve bağla" penceresi (docs/SITE-MENU.md › Var olan ürünü sitede açmak).
 * Alanlar Yeni ürün'ün "Sitede de satılsın"ıyla aynı: sitedeki ad (panelin adı), sitenin kategorisi, fiyat(lar)
 * (panelin satış fiyatları), KDV, "Menüde hemen görünsün" (ürün menüdeyse açık). Ürünün M ve L boyu varsa ikisi
 * birlikte açılır ve bağlanır. İstek kimliği pencere açıkken sabit: sonucu bilinmeyen denemeden sonra alanlar
 * kilitlenir, Tekrar dene aynı kalemi ikinci kez açmaz.
 */
export function OpenOnSiteDialog({
  product,
  rows,
  categories,
  homeName,
  items,
  linkPrices,
  onClose,
  onAdopted,
}: {
  product: { id: number; name: string; active: boolean; showOnMenu: boolean };
  rows: ExistingSiteRow[];
  categories: SiteCategory[];
  /** Müşteri yüzü: ana şubenin adı ya da (P5) ürünün site şubeleri */
  homeName: string | SiteFace;
  /** Sitenin son listesi: aynı adlı kalem istek gitmeden uyarılır */
  items: { id: string; name: string }[];
  /** Bağlama önizlemesi: ana şubenin elle fiyatı ve kalkacak ileri tarihli şube fiyatları (KALANLAR §4 #11) */
  linkPrices?: LinkPricePreview | null;
  onClose: () => void;
  /** Bağlanınca kartın ürününün aldığı değerler */
  onAdopted: (values: LinkedValues) => void;
}) {
  const formId = useId();
  const two = rows.length === 2;
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [siteName, setSiteName] = useState(product.name);
  const [categoryKey, setCategoryKey] = useState("");
  const [price, setPrice] = useState(rows[0] ? priceText(fromMinor(rows[0].priceMinor)) : "");
  const [priceL, setPriceL] = useState(two ? priceText(fromMinor(rows[1].priceMinor)) : "");
  const [tax, setTax] = useState("");
  const [onMenu, setOnMenu] = useState(product.active && product.showOnMenu);
  const [errors, setErrors] = useState<{ field: "name" | "category" | "price" | "priceL"; text: string } | null>(null);
  const [locked, setLocked] = useState(false);
  const [problem, setProblem] = useState<SiteProblem | null>(null);
  const siteDuplicate = locked ? null : siteNameTaken(siteName, items);
  // Önizleme girilen fiyatlarla: ana şube bağlanınca sitenin bu fiyatını alır
  const typed = [parseNumberTR(price), two ? parseNumberTR(priceL) : null];
  const previewLinks = rows.flatMap((r, i) => {
    const v = typed[i];
    return v !== null && v !== undefined && validSitePrice(toMinor(v)) ? [{ productId: r.productId, siteMinor: toMinor(v) }] : [];
  });

  function fail(field: NonNullable<typeof errors>["field"], text: string, id: string) {
    setErrors({ field, text });
    document.getElementById(id)?.focus();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const p = parseNumberTR(price);
    if (p === null || !validSitePrice(toMinor(p))) return fail("price", "Geçerli bir fiyat girin (ör. 185 ya da 185,50)", "os-price");
    const l = two ? parseNumberTR(priceL) : 0;
    if (two && (l === null || !validSitePrice(toMinor(l)))) return fail("priceL", "Geçerli bir L fiyatı girin", "os-price-l");
    if (!siteName.trim()) return fail("name", "Sitedeki adı yazın", "os-site-name");
    if (!categoryKey) return fail("category", "Sitenin kategorisini seçin", "os-site-cat");
    if (siteDuplicate) return;
    setBusy(true);
    const res = await tryAction(() =>
      openExistingOnSite({
        requestId,
        productId: product.id,
        siteName,
        categoryKey,
        priceMinor: toMinor(p),
        priceMinorL: two && l ? toMinor(l) : 0,
        taxRatePct: tax ? Number(tax) : null,
        onMenu,
      }),
    );
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere ve yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    const r = res.data;
    if (r.status === "linked") {
      const notice = openedNotice(r.siteName, { onMenu: r.onMenu, recovered: r.recovered, homeName: r.face.home && !r.face.others.length ? r.homeName : r.face });
      toast.success(notice.title, {
        description: r.plansDropped ? `${notice.description} ${r.plansDropped}` : notice.description,
        duration: 12_000,
        action: { label: "Sitenin paneli", onClick: () => void window.open(r.adminUrl, "_blank", "noopener,noreferrer") },
      });
      const mine = r.linked.find((x) => x.productId === product.id);
      if (mine) onAdopted(mine.after);
      onClose();
      return;
    }
    toast.error(r.message);
    if (r.status === "duplicate") {
      setProblem({ tone: "bad", title: "Sitede aynı adla bir ürün var", message: r.message, recover: true });
      return;
    }
    // Sonucu bilinmeyen ya da sitede açılmış: sitenin alanları kilitlenir, Tekrar dene aynı isteği gönderir
    setLocked(true);
    setProblem(
      r.status === "site-only"
        ? { tone: "bad", title: "Ürün sitede açıldı, bu ürüne bağlanamadı", message: r.message, recover: true }
        : { tone: "warn", title: "Ürün sitede açılmış olabilir", message: r.message, recover: false },
    );
  }

  // Sitede açarken (site en çok 8 sn) pencere kapanmaz
  const close = () => {
    if (!busy) onClose();
  };
  const err = (f: NonNullable<typeof errors>["field"]) => (errors?.field === f ? errors.text : undefined);

  return (
    <Dialog
      open
      onClose={close}
      title="Sitede aç ve bağla"
      description={openExistingDescription(homeName)}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Vazgeç
          </Button>
          <Button type="submit" form={formId} disabled={busy || !!siteDuplicate}>
            {busy ? "Açılıyor…" : locked ? "Tekrar dene" : "Sitede aç ve bağla"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4 pb-3" noValidate>
        <fieldset className="space-y-4" disabled={busy}>
          <legend className="sr-only">Sitedeki bilgiler</legend>
          <Field
            label="Sitedeki ad"
            htmlFor="os-site-name"
            error={
              siteDuplicate ? (
                <>
                  {duplicateMessage(siteDuplicate.name)} <NoticeLink href={SITE_ONLY_HREF}>Site menüsü</NoticeLink>
                </>
              ) : (
                err("name")
              )
            }
            hint={locked ? "İlk istekle aynı kalır (aynı ürün ikinci kez açılmasın)" : "Uygulamada, webde ve kasalarda görünen ad; panelin adı varsayılan"}
          >
            <Input
              id="os-site-name"
              value={siteName}
              onChange={(e) => {
                setSiteName(e.target.value);
                setErrors(null);
                setProblem(null);
              }}
              required
              maxLength={SITE_ITEM_NAME_MAX}
              disabled={locked}
              aria-invalid={siteDuplicate || err("name") ? true : undefined}
              data-autofocus="always"
            />
          </Field>
          <Field label="Sitenin kategorisi" htmlFor="os-site-cat" error={err("category")}>
            <Select
              id="os-site-cat"
              value={categoryKey}
              onChange={(e) => {
                setCategoryKey(e.target.value);
                setErrors(null);
              }}
              disabled={locked}
              aria-invalid={err("category") ? true : undefined}
            >
              {categoryKey ? null : <option value="">Kategori seçin</option>}
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PriceField id="os-price" label={two ? "M fiyatı (KDV dahil)" : "Fiyat (KDV dahil)"} value={price} onChange={setPrice} error={err("price")} disabled={locked} clear={() => setErrors(null)} />
            {two ? (
              <PriceField id="os-price-l" label="L fiyatı (KDV dahil)" value={priceL} onChange={setPriceL} error={err("priceL")} disabled={locked} clear={() => setErrors(null)} />
            ) : (
              <Field label="KDV" htmlFor="os-tax">
                <TaxSelect value={tax} onChange={setTax} disabled={locked} />
              </Field>
            )}
          </div>
          {two ? (
            <Field label="KDV" htmlFor="os-tax" hint="M ve L iki boy sitede tek kalem olarak açılır">
              <TaxSelect value={tax} onChange={setTax} disabled={locked} />
            </Field>
          ) : null}
          <p className="text-xs leading-5 text-ink-mute">Panelin satış fiyatı varsayılan; bağlanınca panelde de bu fiyat geçerli olur.</p>
          <Checkbox label="Menüde hemen görünsün" checked={onMenu} onChange={(e) => setOnMenu(e.target.checked)} disabled={locked} />
        </fieldset>
        {locked ? null : <LinkPriceNotes preview={linkPrices} links={previewLinks} whole />}
        {problem ? (
          <Notice
            tone={problem.tone}
            size="sm"
            live="assertive"
            title={problem.title}
            text={problem.message}
            action={problem.recover ? <NoticeLink href={SITE_ONLY_HREF}>Site menüsü › Yalnız sitede</NoticeLink> : undefined}
          />
        ) : null}
      </form>
    </Dialog>
  );
}

function PriceField({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
  clear,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  disabled: boolean;
  clear: () => void;
}) {
  return (
    <Field label={label} htmlFor={id} error={error}>
      <div className="relative">
        <NumberInput
          id={id}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            clear();
          }}
          placeholder="ör. 185"
          required
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          className="cell-input pr-7"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-mute">₺</span>
      </div>
    </Field>
  );
}

function TaxSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) {
  return (
    <Select id="os-tax" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      {SITE_TAX_CHOICES.map((v) => (
        <option key={v ?? "varsayilan"} value={v === null ? "" : String(v)}>
          {v === null ? "Menünün varsayılanı" : `%${v}`}
        </option>
      ))}
    </Select>
  );
}
