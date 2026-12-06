import { Notice } from "@/components/ui/notice";
import { linkPreviewNotes, type LinkPricePreview } from "@/lib/site-menu/link-prices";

/**
 * Bağlamadan önce fiyat önizlemesi (KALANLAR §4 #11; cümleler src/lib/site-menu/link-prices.ts › linkPreviewNotes): ana
 * şubenin elle girilmiş fiyatı sitedekinden farklıysa bağlama reddedilir; kalem bağ alacaksa ileri tarihli şube fiyatları
 * kalkar. Önizleme yoksa ya da söylenecek bir şey yoksa çizilmez
 */
export function LinkPriceNotes({
  preview,
  links,
  whole = false,
}: {
  preview: LinkPricePreview | null | undefined;
  /** `target`: bağlanacak site kalemi ve boyu (`kimlik:M`); sitenin aynı fiyatı planladığı satır uyarıda sayılmaz */
  links: readonly { productId: number; siteMinor: number; target?: string | null }[];
  whole?: boolean;
}) {
  const notes = preview ? linkPreviewNotes(preview, links, whole) : [];
  if (!notes.length) return null;
  return (
    <div className="space-y-2">
      {notes.map((n, i) => (
        <Notice key={`${i}-${n.title}`} tone={n.tone} size="sm" live="polite" title={n.title} text={n.text} />
      ))}
    </div>
  );
}
