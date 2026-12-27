"use client";

import { FileText } from "lucide-react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/misc";
import { ayarListesiMetin } from "@/lib/ayar-listesi-metin";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { categoryNameIssue, invoiceCategoryRoleLabel, NEW_CATEGORY_ROLES, type InvoiceCategoryRole } from "@/lib/invoice-categories";
import { deleteInvoiceCategory, saveInvoiceCategories } from "@/server/actions/invoice-categories";

import { ROLE_TONE } from "../faturalar/category-options";
import { categoryForm, type CategoryRow, type InvoiceCategoryItem } from "./invoice-category-rows";
import { ListEditor } from "./list-editor";
import { ayarListeleriMetin } from "./liste-metin";
import { listSummary } from "./summaries";

const usedIn = (c: InvoiceCategoryItem) => c.invoices > 0 || c.rules > 0 || c.expenseName !== null;
/** "12 fatura · Aylık harcamalar: Reklam · 2 kural"; adı değiştirildiyse ilk adı da (kayıtlarda o durur) */
function usageText(c: InvoiceCategoryItem, dil: Dil): string {
  const m = ayarListeleriMetin(dil).kullanim;
  const { num } = ortakBicim(dil);
  const parts = [
    c.invoices ? m.fatura(num(c.invoices)) : null,
    c.expenseName ? m.harcama(kayitliKategori(c.expenseName, dil)) : null,
    c.rules ? m.kural(num(c.rules)) : null,
    c.name !== c.key ? m.ilkAdi(c.key) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : m.yok;
}

/**
 * Fatura kategorilerinin düzenleyicisi (ortak düzenleyici list-editor.tsx): rol yalnız yeni satırda seçilir. Ad değişince
 * faturalara dokunulmaz, eski faturalar yeni adla aynı satırda sayılır.
 */
export function InvoiceCategoriesEditor({ categories }: { categories: InvoiceCategoryItem[] }) {
  const dil = useDil();
  const m = useMetin(ayarListeleriMetin);
  const kural = useMetin(ayarListesiMetin);
  const t = m.fatura;
  return (
    <ListEditor
      listed={categories}
      form={categoryForm}
      id="fatura-kategorileri"
      icon={<FileText />}
      title={t.baslik}
      description={
        <>
          {t.aciklama} <InfoTip text={t.bilgi} />
        </>
      }
      summary={(items) => listSummary(items, m.kategori.tur, dil)}
      noun={m.kategori.tur}
      inputId="fatura-kat"
      nameLabel={t.adEtiketi}
      namePlaceholder={m.kategori.adOrnegi}
      nameIssue={(name) => categoryNameIssue(name, dil)}
      repeated={kural.ikiKez.kategori}
      newRow={(id): CategoryRow => ({ id, saved: null, name: "", role: "gider", active: true })}
      cell={(r, { label, busy, patch }) =>
        r.saved ? (
          <span className="ml-7 flex min-w-0 flex-1 basis-[calc(100%-1.75rem)] flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-mute tabular sm:ml-0 sm:basis-40">
            <Badge tone={ROLE_TONE[r.role]}>{invoiceCategoryRoleLabel(r.role, dil)}</Badge>
            <span className="min-w-0">{usageText(r.saved, dil)}</span>
          </span>
        ) : (
          <Select
            aria-label={t.yeri(label)}
            value={r.role}
            // Yer kayıtla kesinleşir: kayıt sürerken değiştirilen yer yazılamazdı
            disabled={busy}
            onChange={(e) => patch({ role: e.target.value as InvoiceCategoryRole })}
            className="ml-7 min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:ml-0 sm:basis-40"
          >
            {NEW_CATEGORY_ROLES.map((role) => (
              <option key={role} value={role}>
                {invoiceCategoryRoleLabel(role, dil)}
              </option>
            ))}
          </Select>
        )
      }
      save={(sent, seen) =>
        saveInvoiceCategories(
          sent.map((r) => ({ key: r.saved?.key ?? null, name: r.name, role: r.saved ? null : r.role, active: r.active })),
          seen,
        )
      }
      saved={{ title: t.kaydedildi, description: t.kaydedildiNot }}
      remove={deleteInvoiceCategory}
      deleteBlock={(c) => (c.builtIn ? t.yerlesik : usedIn(c) ? m.engel.kullanilan.kategori : null)}
      alwaysActive={(c) => (c.alwaysActive ? t.pasifOlmaz : null)}
      confirm={{ title: m.kategori.silSorusu, description: t.silNot, confirmLabel: m.kategori.silDugmesi }}
    />
  );
}
