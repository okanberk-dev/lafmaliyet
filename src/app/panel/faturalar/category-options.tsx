import type { Tone } from "@/components/ui/badge";
import type { InvoiceCategory, InvoiceCategoryRole } from "@/lib/invoice-categories";

/** Kategori rozetinin rengi: faturanın gelir-gider tablosunda nereye gittiğini söyler */
export const ROLE_TONE: Record<InvoiceCategoryRole, Tone> = { mal: "green", komisyon: "blue", kafe_disi: "violet", ortak_hesabi: "violet", gider: "gray" };

/**
 * Kategori seçicinin seçenekleri (çağıran süzer: formda selectableCategories). Seçeneğin değeri kategorinin değişmeyen
 * anahtarı; adı değiştirilmemiş kategoride anahtar yazının kendisidir, ayrıca yazılmaz
 */
export function CategoryOptions({ options }: { options: readonly InvoiceCategory[] }) {
  return options.map((c) => (
    <option key={c.key} value={c.key === c.name ? undefined : c.key}>
      {c.name}
    </option>
  ));
}
