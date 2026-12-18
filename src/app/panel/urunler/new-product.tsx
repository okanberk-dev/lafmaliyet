"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fold, useQueryState } from "@/components/ui/filters";
import { Checkbox, Field, Input, NumberInput, Select } from "@/components/ui/form";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { ToggleRow } from "@/components/ui/toggle-row";
import { isNextSubmit, useWizard, WizardLayout, WizardPanel, WizardSummary, type WizardStep } from "@/components/ui/wizard";
import { parseNumberTR } from "@/lib/calc/expr";
import type { Size } from "@/lib/calc/types";
import { SIZE_LABELS, SIZES } from "@/lib/constants";
import { customerMenuChoice, NEW_PRODUCT_BRANCHES_REQUIRED } from "@/lib/menu/branches";
import { pinnedOnAddText } from "@/lib/prices/pin";
import {
  createdNotice,
  duplicateMessage,
  otherBranchMessage,
  SITE_CREATE_UNSUPPORTED,
  siteCreateKasaNote,
  siteCreateLabel,
  SITE_ITEM_NAME_MAX,
  SITE_ONLY_HREF,
  SITE_TAX_CHOICES,
  siteNameTaken,
  validSitePrice,
  type SiteCreateOption,
} from "@/lib/site-menu/create";
import { toMinor } from "@/lib/site-menu/slot";
import { createProduct } from "@/server/actions/products";
import { createProductOnSite } from "@/server/actions/site-menu";

import { categoryFireDefault, copiedSummary, firePct, newProductFireHint, productHref } from "./logic";
import { priceText } from "./price-text";

/** Reçetesi kopyalanabilecek ürün (kopyalama listesi ve aynı ad + boy denetimi için) */
export interface ProductOption {
  id: number;
  name: string;
  size: string;
  label: string;
  categoryId?: number;
  active?: boolean;
  price?: number;
  /** Ürüne özel zayi oranı (boş = genel oran); yeni ürünün kategoriden alacağı oranı göstermek için */
  fireOverride?: number | null;
}

/**
 * "Hangi şubede satılacak" (Ş-E4; docs/planlar/kasa-menu-panelden.md §2.5): satılabilen şubeler (açık, fiziksel) ve
 * `site` özellikleri, varsayılan seçim (seçili şube; "Tümü"de boş, seçim zorunlu) ve sitenin ana şubesi ("Müşteri
 * menüsünde de göster" yalnız o seçiliyken açılır; src/lib/menu/branches.ts › customerMenuChoice)
 */
export interface NewProductBranches {
  branches: { id: string; name: string; site: boolean }[];
  defaults: string[];
  homeBranch: string | null;
  /** Site kalem açmada `branches` alıyor (`writes.createBranches`, P5): Marina'ya özel ürün yalnız Marina'da açılır */
  createBranches?: boolean;
}

/**
 * "Müşteri menüsünde de göster" seçeneği (eski adı "Sitede de satılsın"; B2; docs/SITE-MENU.md). Site bağı yoksa verilmez (seçenek hiç
 * görünmez); bağ var ama site kalem açma ucunu duyurmadıysa yerinde tek cümle (`unsupported`); şube seçimi "Tümü" ya da
 * sitenin ana şubesi değilse anahtar yok, yerinde "şimdilik yalnız ana şube için" cümlesi (`other-branch`).
 */
export interface NewProductSite {
  option: Exclude<SiteCreateOption, { kind: "hidden" }>;
  /** Sitenin son listesindeki kalemler: aynı adlı kalem istek gitmeden uyarılır */
  items: { id: string; name: string }[];
}

/**
 * Sayfa başlığındaki "Yeni ürün" düğmesi; kategori süzgeci açıksa o kategori seçili gelir. `/panel/urunler?yeni=1`
 * pencereyi açık getirir (Reçete defterinin "Yeni ürün"ü; denetim E-48); kapanınca adres temizlenir.
 */
export function NewProductButton({
  categories,
  products,
  site = null,
  branches = null,
}: {
  categories: { id: number; name: string }[];
  products: ProductOption[];
  site?: NewProductSite | null;
  branches?: NewProductBranches | null;
}) {
  const [open, setOpen] = useState(false);
  const [yeni, setYeni] = useQueryState<string>("yeni", "");
  const [kategori] = useQueryState<string>("kategori", "");
  const initialCategory = categories.find((c) => String(c.id) === kategori)?.id;
  const shown = open || yeni === "1";
  function close() {
    setOpen(false);
    if (yeni) setYeni("");
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus size={16} /> Yeni ürün
      </Button>
      {shown ? <NewProductDialog categories={categories} products={products} initialCategory={initialCategory} site={site} branches={branches} onClose={close} /> : null}
    </>
  );
}

/** Siteye giden istek sonucu belirsiz kaldı ya da kalem sitede açıldı: pencerede kalan açıklama */
interface SiteProblem {
  tone: "bad" | "warn";
  title: string;
  message: string;
  /** Site menüsü › Yalnız sitede bağlantısı gösterilsin */
  recover: boolean;
}

/**
 * Yeni ürün penceresi, kitin sihirbazı (components/ui/wizard): 1 Ürün (ad, kategori, reçete kopyası) · 2 Fiyat ve şube
 * (boy, fiyat, şubeler, müşteri menüsü). Yanda canlı özet ve zorunlu alan sayacı. Her açılışta temiz başlar (açılınca
 * bağlanır). Enter bir sonraki adıma geçer, son adımda oluşturur; oluşturma düğmesi her adımdan basılır, eksik alanın
 * adımına götürür. Esc kapatır. Aynı ad + boyda ürün varsa daha göndermeden uyarır (adın ve boyun altında); kopyalanan
 * ürünün fiyatı ve kategorisi öneri olarak gelir.
 *
 * "Sitede de satılsın" (site bağı kuruluysa ve site kalem açma ucunu duyurduysa; varsayılan açık): ürün laffogato.net
 * menüsünde de açılır ve bu ürüne bağlanır (createProductOnSite). Fiyat sitenin alanlarında (M ya da tek, isteğe bağlı
 * L); L yazılırsa panelde M ve L iki boy açılır. İstek kimliği pencere açıkken sabittir: sonucu bilinmeyen denemeden
 * sonra sitenin alanları kilitlenir, Tekrar dene aynı kalemi ikinci kez açmaz. Kapalıyken bugünkü createProduct.
 *
 * "Hangi şubede satılacak" (`branches` verildiyse; Ş-E4): çoklu seçim, varsayılan seçili şube, "Tümü"de boş ve zorunlu.
 * Ürün seçilen şubelerin menüsüne girer (o şubelerin kasasına; menünün kaynağı geçiş dönemindeyse). "Müşteri menüsünde de
 * göster": site kalem açmada şubeyi duyurduysa (P5) seçilen her site şubesi için (yalnız Marina seçiliyse kalem sitede
 * yalnız Marina'da: uygulamada şube Marina ve Marina masa QR'ında; web menüsünde ve Tuzla'da görünmez); eski sitede
 * yalnız ana şube seçiliyken, ana şube dışındaki site şubesinde kapalı ve nedeni yazılı (tasarım §8.1). Açıkken
 * ürünün şubeleri sitenin kuralıyla yazılır: site şubesi olmayan seçilen şubeler eklenmez (pencere söyler)
 */
export function NewProductDialog({
  categories,
  products,
  onClose,
  initialName = "",
  initialCategory,
  site = null,
  branches = null,
}: {
  categories: { id: number; name: string }[];
  products: ProductOption[];
  onClose: () => void;
  initialName?: string;
  initialCategory?: number;
  site?: NewProductSite | null;
  branches?: NewProductBranches | null;
}) {
  const router = useRouter();
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(initialName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [size, setSize] = useState<Size>("M");
  const [categoryId, setCategoryId] = useState<number>(initialCategory ?? categories[0]?.id ?? 0);
  const [categoryTouched, setCategoryTouched] = useState(initialCategory !== undefined);
  const [price, setPrice] = useState("");
  const [priceError, setPriceError] = useState<string | null>(null);
  const [copyFrom, setCopyFrom] = useState<string>("");
  // Listede seçili ay yeni ürünün kartına da taşınır
  const [ay] = useQueryState<string>("ay", "");

  // Hangi şubede satılacak: varsayılan seçili şube ("Tümü"de boş)
  const [selected, setSelected] = useState<string[]>(() => branches?.defaults ?? []);
  const [branchError, setBranchError] = useState<string | null>(null);
  const choice = branches ? customerMenuChoice({ selected, branches: branches.branches, homeBranch: branches.homeBranch, createBranches: branches.createBranches }) : null;
  // Müşteri yüzü: hangi şubenin menüsü (yalnız Marina seçiliyse web menüsünde görünmez)
  const face = choice?.kind === "available" ? choice.face : null;
  // Müşteri menüsünde de göster: seçenek varsa varsayılan açık (pencere açıkken şube seçimi değişirse dokunulmadıkça onu
  // izler); şube seçimi verildiyse yalnız sitenin ana şubesi seçiliyken
  const siteCategories = site?.option.kind === "available" && (choice === null || choice.kind === "available") ? site.option.categories : null;
  const [onSiteChoice, setOnSite] = useState<boolean | null>(null);
  const onSite = onSiteChoice ?? siteCategories !== null;
  const [requestId] = useState(() => crypto.randomUUID());
  const [siteName, setSiteName] = useState("");
  const [siteNameTouched, setSiteNameTouched] = useState(false);
  const [categoryKey, setCategoryKey] = useState("");
  const [priceL, setPriceL] = useState("");
  const [priceLError, setPriceLError] = useState<string | null>(null);
  const [tax, setTax] = useState<string>("");
  const [onMenu, setOnMenu] = useState(true);
  const [siteError, setSiteError] = useState<{ field: "name" | "category"; text: string } | null>(null);
  // Sonucu bilinmeyen deneme ya da sitede açılıp panelde açılamayan kalem: sitenin alanları değişmez (aynı istek)
  const [locked, setLocked] = useState(false);
  const [problem, setProblem] = useState<SiteProblem | null>(null);
  const siteMode = onSite && siteCategories !== null;
  const effectiveSiteName = siteNameTouched ? siteName : name;
  const lParsed = priceL.trim() ? parseNumberTR(priceL) : 0;
  const twoSizes = siteMode && lParsed !== null && lParsed > 0;
  const sizes: string[] = twoSizes ? ["M", "L"] : [size];

  // Kopyalama listesi kategori sırasıyla gruplanır; kategorisi bilinmeyenler en sona
  const known = new Set(categories.map((c) => c.id));
  const groups = [
    ...categories.map((c) => ({ key: String(c.id), label: c.name, items: products.filter((p) => p.categoryId === c.id) })),
    { key: "other", label: "Diğer", items: products.filter((p) => p.categoryId === undefined || !known.has(p.categoryId)) },
  ].filter((g) => g.items.length);

  const duplicate = name.trim() ? products.find((p) => sizes.includes(p.size) && fold(p.name.trim()) === fold(name.trim())) : undefined;
  // Sitenin son listesinde aynı adlı kalem: istek gitmez (sonucu bilinmeyen denemeden sonra kalem bu pencerenin olabilir)
  const siteDuplicate = siteMode && !locked && site ? siteNameTaken(effectiveSiteName, site.items) : null;
  // Kopyasız yeni ürünün zayi oranı: kategorideki en sık oran (sunucu da aynı kuralla yazar)
  const categoryFire = categoryFireDefault(products.filter((p) => p.categoryId === categoryId));
  const duplicateText = duplicate ? `“${duplicate.name} · ${duplicate.size}” zaten var. Başka bir boy seçin ya da adı değiştirin.` : undefined;

  const hasBranches = branches !== null;
  const steps = useMemo<WizardStep[]>(
    () => [
      { id: "urun", title: "Ürün" },
      { id: "satis", title: hasBranches ? "Fiyat ve şube" : "Fiyat" },
    ],
    [hasBranches],
  );
  const wizard = useWizard(steps);
  // Özetin sayacı: yalnız zorunlu alanlar (şubeler verildiyse, sitenin adı ve kategorisi müşteri menüsü açıkken)
  const required = [
    Boolean(name.trim()),
    Boolean(price.trim()) && parseNumberTR(price) !== null,
    ...(branches ? [selected.length > 0] : []),
    ...(siteMode ? [Boolean(effectiveSiteName.trim()), Boolean(categoryKey)] : []),
  ];

  function pickCopy(value: string) {
    setCopyFrom(value);
    const src = products.find((p) => String(p.id) === value);
    if (!src) return;
    if (!price.trim() && src.price !== undefined) setPrice(priceText(src.price));
    if (!categoryTouched && src.categoryId !== undefined && known.has(src.categoryId)) setCategoryId(src.categoryId);
  }

  async function submitSite() {
    const p = parseNumberTR(price);
    if (p === null || !validSitePrice(toMinor(p))) {
      setPriceError("Geçerli bir fiyat girin (ör. 185 ya da 185,50)");
      wizard.reveal("np-price");
      return;
    }
    if (lParsed === null || (lParsed > 0 && !validSitePrice(toMinor(lParsed)))) {
      setPriceLError("Geçerli bir L fiyatı girin ya da boş bırakın");
      wizard.reveal("np-price-l");
      return;
    }
    if (!effectiveSiteName.trim()) {
      setSiteError({ field: "name", text: "Sitedeki adı yazın" });
      wizard.reveal("np-site-name");
      return;
    }
    if (!categoryKey) {
      setSiteError({ field: "category", text: "Sitenin kategorisini seçin" });
      wizard.reveal("np-site-cat");
      return;
    }
    if (duplicate || siteDuplicate) return;
    setBusy(true);
    const res = await tryAction(() =>
      createProductOnSite({
        ...(branches ? { branches: selected } : {}),
        requestId,
        name,
        categoryId,
        size,
        copyFromId: copyFrom ? Number(copyFrom) : null,
        siteName: effectiveSiteName,
        categoryKey,
        priceMinor: toMinor(p),
        priceMinorL: lParsed > 0 ? toMinor(lParsed) : 0,
        taxRatePct: tax ? Number(tax) : null,
        onMenu,
      }),
    );
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere ve yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    const r = res.data;
    if (r.status === "created") {
      const notice = createdNotice(r.siteName, { onMenu: r.onMenu, recovered: r.recovered, homeName: r.face.home && !r.face.others.length ? r.homeName : r.face });
      // P5-Ş1-c: Tuzla ile birlikte açılan şubenin fiyatı kendi fiyatı oldu (söylenir) ya da olamadı (uyarı)
      const pins = [...r.pinned.map((p) => pinnedOnAddText(p.branch, p.price)), ...(r.pinError ? [r.pinError] : [])].join(" ");
      const description = [notice.description, copyFrom ? copiedSummary(r.first) : "", pins].filter(Boolean).join(" ");
      (r.pinError ? toast.warning : toast.success)(notice.title, {
        description,
        duration: r.pinError ? 20_000 : 12_000,
        action: { label: "Sitenin paneli", onClick: () => void window.open(r.adminUrl, "_blank", "noopener,noreferrer") },
      });
      onClose();
      router.push(productHref(r.created[0].productId, /^\d{4}-\d{2}$/.test(ay) ? ay : null));
      return;
    }
    toast.error(r.message);
    if (r.status === "duplicate") {
      setProblem({ tone: "bad", title: "Sitede aynı adla bir ürün var", message: r.message, recover: true });
      return;
    }
    // Sonucu bilinmeyen ya da sitede açılmış: ad sabitlenir, sitenin alanları kilitlenir, Tekrar dene aynı isteği gönderir
    setSiteName(effectiveSiteName);
    setSiteNameTouched(true);
    setLocked(true);
    setProblem(
      r.status === "site-only"
        ? { tone: "bad", title: "Ürün sitede açıldı, panelde açılamadı", message: r.message, recover: true }
        : { tone: "warn", title: "Ürün sitede açılmış olabilir", message: r.message, recover: false },
    );
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setNameError("Ürünün adını yazın");
      wizard.reveal("np-name");
      return;
    }
    // İleri: ilk adımda yalnız ad zorunlu (aynı ad + boy uyarısı boy seçilince ikinci adımda da yazar)
    if (isNextSubmit(e)) return wizard.next();
    // Az önce adım değişti: çift dokunuşun ikincisi bitirmeye düştü
    if (wizard.settling()) return;
    if (branches && !selected.length) {
      setBranchError(NEW_PRODUCT_BRANCHES_REQUIRED);
      wizard.reveal(`np-branch-${branches.branches[0]?.id ?? ""}`);
      return;
    }
    if (siteMode) return submitSite();
    const p = parseNumberTR(price);
    if (p === null || p < 0) {
      setPriceError("Geçerli bir fiyat girin (ör. 185 ya da 185,50)");
      wizard.reveal("np-price");
      return;
    }
    if (duplicate) return;
    setBusy(true);
    const res = await tryAction(() => createProduct({ name, size, categoryId, price: p, copyFromId: copyFrom ? Number(copyFrom) : null, ...(branches ? { branches: selected } : {}) }));
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere ve yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return toast.error(res.error);
    if (copyFrom) toast.success(`${name.trim()} oluşturuldu`, { description: copiedSummary(res.data) });
    else
      toast.success(
        `${name.trim()} oluşturuldu, şimdi reçetesini girin`,
        res.data.fireOverride !== null ? { description: `Zayi oranı ${firePct(res.data.fireOverride)} yazıldı (bu kategorideki ürünlerin çoğunda böyle).` } : undefined,
      );
    onClose();
    router.push(productHref(res.data.id, /^\d{4}-\d{2}$/.test(ay) ? ay : null));
  }

  // Sitede açarken (site en çok 8 sn) pencere kapanmaz: kapanırsa ürün yine açılır ve sayfa karta geçerdi
  const close = () => {
    if (!(busy && siteMode)) onClose();
  };
  const priceField = (
    <Field
      label={siteMode ? "Fiyat: M ya da tek (KDV dahil)" : "Satış fiyatı (KDV dahil)"}
      htmlFor="np-price"
      error={priceError}
      hint={siteMode ? "Sitede ve panelde aynı; virgüllü yazabilirsiniz" : "Menüdeki fiyat; virgüllü yazabilirsiniz"}
    >
      <div className="relative">
        <NumberInput
          id="np-price"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value);
            setPriceError(null);
          }}
          placeholder="ör. 185"
          required
          disabled={siteMode && locked}
          aria-invalid={priceError ? true : undefined}
          className="cell-input pr-7"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-mute">₺</span>
      </div>
    </Field>
  );
  const sizeField = (
    <Field label={siteMode ? "Paneldeki boy" : "Boy"} htmlFor="np-size" error={duplicateText} hint={twoSizes ? "L fiyatı yazıldı: panelde M ve L iki boy açılır" : undefined}>
      {twoSizes ? (
        <Select id="np-size" value="ML" disabled>
          <option value="ML">M ve L — iki boy</option>
        </Select>
      ) : (
        <Select id="np-size" value={size} onChange={(e) => setSize(e.target.value as Size)}>
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s} — {SIZE_LABELS[s]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
  const submitText = busy ? (siteMode ? "Açılıyor…" : "Oluşturuluyor…") : siteMode ? (locked ? "Tekrar dene" : "Sitede de aç ve reçeteye geç") : "Oluştur ve reçeteye geç";

  return (
    <Dialog
      open
      onClose={close}
      title="Yeni ürün"
      description="Ürünü oluşturduktan sonra reçete kartına malzemeleri eklersiniz."
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={wizard.first ? close : wizard.back} disabled={busy && siteMode} className="max-sm:h-11">
            {wizard.first ? "Vazgeç" : "Geri"}
          </Button>
          {/* İleri önce gelir: formun varsayılan düğmesi, Enter bir sonraki adıma geçer */}
          {wizard.last ? null : (
            <Button type="submit" form={formId} value="next" variant="secondary" disabled={busy} className="max-sm:h-11 max-sm:flex-1">
              İleri
            </Button>
          )}
          <Button type="submit" form={formId} value="finish" disabled={busy || !!duplicate || !!siteDuplicate} className="max-sm:h-11 max-sm:flex-1">
            {submitText}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="pb-3" noValidate>
        <WizardLayout
          wizard={wizard}
          steps={steps}
          summary={
            <WizardSummary
              rows={[
                { label: "Ad", value: name.trim() },
                { label: "Kategori", value: categories.find((c) => c.id === categoryId)?.name },
                { label: "Reçete", value: copyFrom ? `${products.find((p) => String(p.id) === copyFrom)?.label ?? ""} kopyası` : "Boş" },
                { label: "Boy", value: twoSizes ? "M ve L" : size },
                { label: "Fiyat", value: price.trim() ? `${price.trim()}${twoSizes ? ` / ${priceL.trim()}` : ""} ₺` : "" },
                ...(branches ? [{ label: "Şubeler", value: branches.branches.filter((b) => selected.includes(b.id)).map((b) => b.name).join(", ") }] : []),
                ...(siteCategories ? [{ label: "Müşteri menüsü", value: onSite ? "Açık" : "Kapalı" }] : []),
                ...(siteMode ? [{ label: "Sitedeki ad", value: effectiveSiteName.trim() }] : []),
              ]}
              filled={required.filter(Boolean).length}
              total={required.length}
            />
          }
        >
          <WizardPanel id="urun" title="Ürün" active={wizard.step.id === "urun"} className="space-y-4">
            <Field label="Ürün adı" htmlFor="np-name" error={duplicateText ?? nameError}>
              <Input
                id="np-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError(null);
                }}
                required
                maxLength={120}
                placeholder="ör. Caramel Biscoff Latte"
                aria-invalid={duplicate || nameError ? true : undefined}
                data-autofocus="always"
              />
            </Field>
            <Field label="Kategori" htmlFor="np-cat" hint={copyFrom ? undefined : newProductFireHint(categoryFire)}>
              <Select
                id="np-cat"
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(Number(e.target.value));
                  setCategoryTouched(true);
                }}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Reçeteyi şu üründen kopyala (isteğe bağlı)"
              hint={
                twoSizes
                  ? "Seçilen ürünün malzemeleri iki boya da kopyalanır; L'yi kartında ayarlarsınız."
                  : "Benzer bir ürünün malzemeleri, özel fire oranı ve notu hazır gelir; sonra değiştirirsiniz. Fiyat boşsa o ürünün fiyatı yazılır."
              }
              htmlFor="np-copy"
            >
              <Select id="np-copy" value={copyFrom} onChange={(e) => pickCopy(e.target.value)}>
                <option value="">Boş reçete</option>
                {groups.map((g) => (
                  <optgroup key={g.key} label={g.label}>
                    {g.items.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                        {p.active === false ? " (pasif)" : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
          </WizardPanel>
          <WizardPanel id="satis" title={steps[1]!.title} active={wizard.step.id === "satis"} className="space-y-4">
            {siteMode ? null : (
              <div className="grid gap-3 sm:grid-cols-2">
                {sizeField}
                {priceField}
              </div>
            )}
            {branches ? (
              <Field
                label="Hangi şubede satılacak"
                error={branchError}
                hint={selected.length ? "Ürün seçilen şubelerin menüsüne girer; şubeleri sonra ürün kartından değiştirirsiniz." : "En az bir şube seçin."}
              >
                <div className="flex flex-wrap gap-x-5 gap-y-1" role="group" aria-label="Hangi şubede satılacak">
                  {branches.branches.map((b) => (
                    <Checkbox
                      key={b.id}
                      id={`np-branch-${b.id}`}
                      label={b.name}
                      checked={selected.includes(b.id)}
                      disabled={busy || locked}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setSelected((cur) => (on ? branches.branches.filter((x) => x.id === b.id || cur.includes(x.id)).map((x) => x.id) : cur.filter((x) => x !== b.id)));
                        setBranchError(null);
                      }}
                    />
                  ))}
                </div>
              </Field>
            ) : null}
            {choice?.kind === "blocked" ? <p className="text-xs leading-5 text-ink-mute">{choice.reason}</p> : null}
            {site?.option.kind === "unsupported" && choice?.kind !== "hidden" ? <p className="text-xs leading-5 text-ink-mute">{SITE_CREATE_UNSUPPORTED}</p> : null}
            {site?.option.kind === "other-branch" ? <p className="text-xs leading-5 text-ink-mute">{otherBranchMessage(site.option.homeName)}</p> : null}
            {site?.option.kind === "available" && (choice === null || choice.kind === "available") ? (
              <ToggleRow
                title={siteCreateLabel(face ?? site.option.homeName)}
                description={`laffogato.net menüsünde de açılır ve bu ürüne bağlanır. ${siteCreateKasaNote(face ?? site.option.homeName)}${
                  branches && onSite && choice?.kind === "available" && selected.some((id) => !choice.siteBranches.includes(id))
                    ? " Siteye bağlı ürünün şubeleri sitenin durumunu izler: öbür seçilen şubeler eklenmez."
                    : ""
                }`}
                checked={onSite}
                onChange={(v) => {
                  setOnSite(v);
                  setPriceError(null);
                }}
                label="Müşteri menüsünde de göster"
                onText="Açık"
                offText="Kapalı"
                disabled={busy || locked}
              />
            ) : null}
            {siteMode && siteCategories ? (
              <fieldset className="space-y-4 rounded-card bg-surface p-4 ring-1 ring-line" disabled={busy}>
                <legend className="sr-only">Sitedeki bilgiler</legend>
                <Field
                  label="Sitedeki ad"
                  htmlFor="np-site-name"
                  error={
                    siteDuplicate ? (
                      <>
                        {duplicateMessage(siteDuplicate.name)} <NoticeLink href={SITE_ONLY_HREF}>Site menüsü</NoticeLink>
                      </>
                    ) : siteError?.field === "name" ? (
                      siteError.text
                    ) : undefined
                  }
                  hint={locked ? "İlk istekle aynı kalır (aynı ürün ikinci kez açılmasın)" : "Uygulamada, webde ve kasalarda görünen ad; panelin adı varsayılan"}
                >
                  <Input
                    id="np-site-name"
                    value={effectiveSiteName}
                    onChange={(e) => {
                      setSiteName(e.target.value);
                      setSiteNameTouched(true);
                      setSiteError(null);
                      setProblem(null);
                    }}
                    required
                    maxLength={SITE_ITEM_NAME_MAX}
                    disabled={locked}
                    aria-invalid={siteDuplicate || siteError?.field === "name" ? true : undefined}
                  />
                </Field>
                <Field label="Sitenin kategorisi" htmlFor="np-site-cat" error={siteError?.field === "category" ? siteError.text : undefined}>
                  <Select
                    id="np-site-cat"
                    value={categoryKey}
                    onChange={(e) => {
                      setCategoryKey(e.target.value);
                      setSiteError(null);
                    }}
                    disabled={locked}
                    aria-invalid={siteError?.field === "category" ? true : undefined}
                  >
                    {categoryKey ? null : <option value="">Kategori seçin</option>}
                    {siteCategories.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  {priceField}
                  <Field label="L fiyatı (isteğe bağlı)" htmlFor="np-price-l" error={priceLError} hint="Boşsa ürün tek fiyatlı">
                    <div className="relative">
                      <NumberInput
                        id="np-price-l"
                        value={priceL}
                        onChange={(e) => {
                          setPriceL(e.target.value);
                          setPriceLError(null);
                        }}
                        placeholder="ör. 205"
                        disabled={locked}
                        aria-invalid={priceLError ? true : undefined}
                        className="cell-input pr-7"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-mute">₺</span>
                    </div>
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {sizeField}
                  <Field label="KDV" htmlFor="np-tax">
                    <Select id="np-tax" value={tax} onChange={(e) => setTax(e.target.value)} disabled={locked}>
                      {SITE_TAX_CHOICES.map((v) => (
                        <option key={v ?? "varsayilan"} value={v === null ? "" : String(v)}>
                          {v === null ? "Menünün varsayılanı" : `%${v}`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Checkbox label="Menüde hemen görünsün" checked={onMenu} onChange={(e) => setOnMenu(e.target.checked)} disabled={locked} />
              </fieldset>
            ) : null}
          </WizardPanel>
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
        </WizardLayout>
      </form>
    </Dialog>
  );
}
