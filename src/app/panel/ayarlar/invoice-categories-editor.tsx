"use client";

import { FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/misc";
import { num } from "@/lib/format";
import { categoryNameIssue, INVOICE_CATEGORY_ROLE_LABEL, NEW_CATEGORY_ROLES, type InvoiceCategoryRole } from "@/lib/invoice-categories";
import { deleteInvoiceCategory, saveInvoiceCategories } from "@/server/actions/invoice-categories";

import { ROLE_TONE } from "../faturalar/category-options";
import { categoryForm, type CategoryRow, type InvoiceCategoryItem } from "./invoice-category-rows";
import { ListEditor } from "./list-editor";
import { listSummary } from "./summaries";

const usedIn = (c: InvoiceCategoryItem) => c.invoices > 0 || c.rules > 0 || c.expenseName !== null;
/** "12 fatura · Aylık harcamalar: Reklam · 2 kural"; adı değiştirildiyse ilk adı da (kayıtlarda o durur) */
function usageText(c: InvoiceCategoryItem): string {
  const parts = [
    c.invoices ? `${num(c.invoices)} fatura` : null,
    c.expenseName ? `Aylık harcamalar: ${c.expenseName}` : null,
    c.rules ? `${num(c.rules)} Paraşüt kuralı` : null,
    c.name !== c.key ? `ilk adı ${c.key}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "kullanılmıyor";
}

/**
 * Fatura kategorilerinin düzenleyicisi (ortak düzenleyici list-editor.tsx): rol yalnız yeni satırda seçilir. Ad değişince
 * faturalara dokunulmaz, eski faturalar yeni adla aynı satırda sayılır.
 */
export function InvoiceCategoriesEditor({ categories }: { categories: InvoiceCategoryItem[] }) {
  return (
    <ListEditor
      listed={categories}
      form={categoryForm}
      id="fatura-kategorileri"
      icon={<FileText />}
      title="Fatura kategorileri"
      description={
        <>
          Faturalar, Paraşüt kuralları ve raporlar bu listeyi bu sırayla kullanır. Adı değiştirince eski faturalar aynı satırda, yeni adla kalır.{" "}
          <InfoTip text="Mal alışı mal maliyetine girer. Gider, Aylık harcamalar'da bir kategoriye bağlıysa orada sayılır. Kafe dışı ve ortak hesabı kafenin hiçbir toplamına girmez. Kategorinin yeri eklerken seçilir, sonradan değişmez: geçmiş ayların rakamları oynamasın." />
        </>
      }
      summary={(items) => listSummary(items, "kategori")}
      noun="kategori"
      inputId="fatura-kat"
      nameLabel="fatura kategorisinin adı"
      namePlaceholder="Kategori adı"
      nameIssue={categoryNameIssue}
      repeated={(name) => `“${name}” iki kez yazılmış; her kategorinin adı farklı olmalı`}
      newRow={(id): CategoryRow => ({ id, saved: null, name: "", role: "gider", active: true })}
      cell={(r, { label, busy, patch }) =>
        r.saved ? (
          <span className="ml-7 flex min-w-0 flex-1 basis-[calc(100%-1.75rem)] flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-mute tabular sm:ml-0 sm:basis-40">
            <Badge tone={ROLE_TONE[r.role]}>{INVOICE_CATEGORY_ROLE_LABEL[r.role]}</Badge>
            <span className="min-w-0">{usageText(r.saved)}</span>
          </span>
        ) : (
          <Select
            aria-label={`${label}: gelir-giderdeki yeri`}
            value={r.role}
            // Yer kayıtla kesinleşir: kayıt sürerken değiştirilen yer yazılamazdı
            disabled={busy}
            onChange={(e) => patch({ role: e.target.value as InvoiceCategoryRole })}
            className="ml-7 min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:ml-0 sm:basis-40"
          >
            {NEW_CATEGORY_ROLES.map((role) => (
              <option key={role} value={role}>
                {INVOICE_CATEGORY_ROLE_LABEL[role]}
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
      saved={{ title: "Fatura kategorileri kaydedildi", description: "Faturalarınız değişmedi; seçim listeleri ve raporlar yeni adları ve sırayı kullanır." }}
      remove={deleteInvoiceCategory}
      deleteBlock={(c) => (c.builtIn ? "Yerleşik kategori, silinemez; kullanmıyorsanız pasif yapın" : usedIn(c) ? "Kullanılan kategori silinemez; pasif yapın" : null)}
      alwaysActive={(c) => (c.alwaysActive ? "Yeni faturalar buraya yazılır; pasif yapılamaz" : null)}
      confirm={{
        title: (name) => `“${name}” kategorisi silinsin mi?`,
        description: "Kategori listeden silinir. Hiçbir faturada kullanılmadığı için raporlar etkilenmez; aynı adla yeniden ekleyebilirsiniz.",
        confirmLabel: "Kategoriyi sil",
      }}
    />
  );
}
