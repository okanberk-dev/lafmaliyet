"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { parseNumberTR } from "@/lib/calc/expr";
import { SIZE_LABELS, SIZES } from "@/lib/constants";
import { cleanName, nameKey } from "@/lib/count-item";
import { num, tl } from "@/lib/format";
import { pendingProposalIssue } from "@/lib/recipe-change";
import { createProductForSalesLine } from "@/server/actions/sales";

import { suggestNewProduct } from "./sales-logic";

/** Pencerenin satırı: Satışlar'ın satırından ad, adet ve tutar (öneri için) */
export interface NewProductLine {
  /** ModPOS satırının kimliği; AsilPOS ay toplamında (asilposDays dolu) kullanılmaz */
  id: number;
  asilposDays: number | null;
  posName: string;
  qty: number;
  revenue: number;
  gross: number | null;
}

/**
 * "Yeni ürün aç" (Satışlar › Ürünle eşleştir; her şubede, siteye bağlı olmasa da): POS adı menüde olmayan bir ürünse panelde
 * açılır ve satır ona eşlenir. Ad, boy ve fiyat satırdan önerilir (değiştirilebilir), kategori seçilir. Ürün reçetesiz
 * açılır (maliyet tahmini kalır) ve şubesiz kalır; aynı adın öbür boyu bir şubenin menüsündeyse sunucu açmaz (yeni boy o menüye girerdi). Sunucu aynı ad + boy ve bekleyen öneri denetimini
 * yeniden yapar.
 */
export function NewProductDialog({
  line,
  month,
  categories,
  products,
  pendingNew,
  onClose,
}: {
  line: NewProductLine;
  month: string;
  categories: { id: number; name: string }[];
  /** Panelin ürünleri (aynı ad + boy denetimi) */
  products: { name: string; size: string }[];
  /** Bekleyen yeni ürün önerileri: aynı ad + boyda öneri varken ürün açılmaz (sunucu da reddeder) */
  pendingNew: { name: string; size: "M" | "L" | "Tek"; by: string | null }[];
  onClose: () => void;
}) {
  const formId = useId();
  const draft = useMemo(() => suggestNewProduct(line), [line]);
  const [name, setName] = useState(draft.name);
  const [size, setSize] = useState<"M" | "L" | "Tek">(draft.size);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [price, setPrice] = useState(draft.price ? num(draft.price, 2, 2) : "");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const clean = cleanName(name);
  const priceNum = parseNumberTR(price);
  const priceBad = price.trim() === "" ? tried : priceNum === null || priceNum < 0;
  const taken = clean && products.some((p) => p.size === size && nameKey(p.name) === nameKey(clean)) ? `“${clean} · ${size}” panelde zaten var; yenisini açmak yerine listeden seçin` : null;
  const proposal = taken ? null : pendingProposalIssue(clean, [size], pendingNew, "önce Onaylar'da onaylayın ya da reddedin");
  const nameError = clean && clean.length < 2 ? "Ürün adı en az 2 harf olmalı" : (taken ?? proposal ?? undefined);
  const ready = !busy && clean.length >= 2 && categoryId !== null && !priceBad && priceNum !== null && !taken && !proposal;
  // İstek sürerken pencere kapanmaz: kapanırsa ürün yine açılır ama sonuç görünmezdi
  const close = () => {
    if (!busy) onClose();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!ready || categoryId === null || priceNum === null) return;
    setBusy(true);
    // Yeni kayıt açar: yanıt yolda kaybolursa ürün açılmış olabilir (ikinci dokunuş kopya açmasın; sunucu da aynı ad + boyu reddeder)
    const res = await tryAction(
      () => createProductForSalesLine({ month, posName: line.posName, lineId: line.asilposDays === null ? line.id : null, name: clean, size, categoryId, price: priceNum }),
      { maybeSaved: true },
    );
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${clean} açıldı; “${line.posName}” ona eşlendi`, {
      description: `${size === "Tek" ? "Tek boy" : SIZE_LABELS[size]} · ${tl(priceNum, Number.isInteger(priceNum) ? 0 : 2)}. Reçete boş: maliyet, reçeteyi Ürünler'de girene dek tahmini görünür.${
        res.data.others ? ` Aynı adlı ${num(res.data.others)} satır daha bağlandı.` : ""
      }`,
    });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={close}
      title="Yeni ürün aç"
      description={`“${line.posName}” menüde yok: ürün açılır ve bu satır ona eşlenir. Ad ve fiyat satırdan önerildi, değiştirebilirsiniz.`}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Vazgeç
          </Button>
          <Button type="submit" form={formId} disabled={busy || (tried && !ready)}>
            {busy ? "Açılıyor…" : "Ürünü aç ve eşle"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4 pb-3" noValidate>
        <Field label="Ürün adı" htmlFor="np-name" error={nameError} hint="Panelde görünecek ad (düzgün yazımla)">
          <Input id="np-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required aria-invalid={nameError ? true : undefined} data-autofocus autoComplete="off" />
        </Field>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field label="Boy" htmlFor="np-size">
            <Select id="np-size" value={size} onChange={(e) => setSize(e.target.value as "M" | "L" | "Tek")}>
              {SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} — {SIZE_LABELS[sz]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Satış fiyatı, KDV dahil (₺)"
            htmlFor="np-price"
            error={priceBad ? "Fiyatı yazın (ör. 185 ya da 185,50)" : undefined}
            hint={line.qty > 0 && line.revenue > 0 ? `Satırın ortalaması ${tl(line.revenue / line.qty, 2)} / adet` : undefined}
          >
            <NumberInput id="np-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0,00" aria-invalid={priceBad || undefined} />
          </Field>
        </div>
        <Field label="Kategori" htmlFor="np-cat" error={tried && categoryId === null ? "Kategori seçin" : undefined}>
          <Select id="np-cat" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)} aria-invalid={(tried && categoryId === null) || undefined}>
            <option value="">Kategori seçin</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Notice
          tone="neutral"
          size="sm"
          title="Reçetesiz açılır"
          text="Reçeteyi Ürünler'de girene dek maliyet tahmini görünür. Ürün şubesiz açılır, kasa menüsü değişmez. Aynı adın öbür boyu bir şubenin menüsündeyse açılmaz: o zaman Ürünler'den açın."
        />
      </form>
    </Dialog>
  );
}
