/**
 * Fatura kategorisi ile Paraşüt kalemlerinin hammaddeye bağlanması arasındaki kurallar; istemci de kullanır
 * (sync.ts "server-only" olduğu için fatura penceresi oradan alamaz). Saf modül; tests/fatura-kalem-baglama.test.ts.
 */
import { COMMISSION_CATEGORY } from "./constants";
import { goodsCategoryNames, isGoodsCategory, isSeparateCategory, OTHER_INVOICE_CATEGORY, SUPPLIES_CATEGORY, type InvoiceCategories } from "./invoice-categories";

/**
 * Kalemi hammaddeye bağlıysa stoğa girip gelir-gidere girmeyen kategori (denetim 26 Eki, E-07). Böyle faturanın bağlı
 * kalemi alınan miktara, FIFO partisine ve hammadde fiyatına girer ama gelir-gider mal alışını saymaz; satılan malın
 * maliyeti eksik, kâr fazla görünür. 25 Kasım 2026'dan beri faturalar kalem kalem sayılır (src/lib/invoice-split.ts):
 * "Diğer", "Hizmet", "Temizlik & Sarf" faturasının bağlı kalemi mal alışıdır; bölünmeyen yalnız komisyon faturası kaldı
 * (kafe dışı faturanın kalemi stoğa girmez). Sunucudaki sorgu src/server/data/stock-only-invoices.ts
 */
export function stockOnlyCategory(category: string): boolean {
  return category === COMMISSION_CATEGORY;
}

/** "A, B ya da C": faturanın taşınabileceği mal alışı kategorileri */
function goodsList(cats: InvoiceCategories): string {
  const names = goodsCategoryNames(cats);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ya da ${names.at(-1)}` : (names[0] ?? "mal alışı");
}

/**
 * Fatura penceresinin, listenin ve kategori sayfasının uyarısı (kalemi hammaddeye bağlı, kategorisi mal alışı değil).
 * Kategori Aylık harcamalar'da bir gidere bağlıysa (`expenseLinks`: fatura kategorisi → giderin adı) fatura gelir-gidere
 * o giderde girer, yalnız mal maliyetine girmez: uyarı bunu söyler, faturanın tamamını mal alışı yaptırmaya zorlamaz
 * (deterjanlı market faturası mal maliyetine taşınmasın)
 */
export function stockOnlyText(cats: InvoiceCategories, category: string, expenseLinks?: Record<string, string>): string {
  const linked = expenseLinks?.[category];
  const goods = goodsList(cats);
  return linked
    ? `Bu fatura mal alışı (mal maliyeti) sayılmıyor: kalemleri hammaddeye bağlı, stoğa ve fiyata giriyor; gelir-giderde Aylık harcamalar'daki “${linked}” giderinde sayılıyor. Faturanın tamamı mal alışıysa kategorisini ${goods} yapın.`
    : `Bu fatura mal alışı sayılmıyor: kalemleri hammaddeye bağlı, stoğa ve fiyata giriyor ama gelir-gidere girmiyor. Kategorisini ${goods} yapın.`;
}

/**
 * Hammaddeye bağlanmaya aday kalemlerin geldiği fatura kategorileri: mal alışları, Temizlik & Sarf ve "Diğer". Komisyon, kira,
 * demirbaş, yazılım, reklam ve hizmet faturalarının kalemleri listeyi doldurmasın. Paraşüt sayfasının "Bekleyen"
 * listesi aynı kümeyi sorguda kullanır (src/server/invoice-category-where.ts linkableCategory). "Temizlik & Sarf" da
 * (25 Kasım 2026): karışık faturanın (Avansas) gıda kalemi bağlanınca mal alışı sayılır. Kalem "Hammaddeye bağla" ile
 * Paraşüt sayfasına gönderilebilir mi (orada listelenir mi)
 */
export function isLinkableCategory(cats: InvoiceCategories, category: string): boolean {
  return isGoodsCategory(cats, category) || category === SUPPLIES_CATEGORY || category === OTHER_INVOICE_CATEGORY;
}

/**
 * Kategori değişikliği kafe içi ↔ kafe dışı (karaoke box, ortak hesabı) sınırını geçiyor mu: applyProductLinks kafe dışı
 * faturaların kalemlerini alınan miktara ve fiyata saymaz; kafe içi kategoriler arası geçiş miktarı değiştirmez.
 */
export function crossesSeparate(cats: InvoiceCategories, from: string, to: string): boolean {
  return isSeparateCategory(cats, from) !== isSeparateCategory(cats, to);
}

/**
 * Alınan miktarı yeniden hesaplanacak aylar (YYYY-AA, tekrarsız): sınırı geçen ve kalemi okunmuş (`withLines`)
 * faturaların ayları. Kalemsiz faturanın (elle girilen, belgesi henüz okunmamış) hesaba katılacak kalemi yok.
 */
export function separateMoveMonths(cats: InvoiceCategories, moves: { id: number; date: string; from: string; to: string }[], withLines: ReadonlySet<number>): string[] {
  return [...new Set(moves.filter((m) => withLines.has(m.id) && crossesSeparate(cats, m.from, m.to)).map((m) => m.date.slice(0, 7)))];
}
