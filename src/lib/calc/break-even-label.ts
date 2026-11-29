/**
 * Standart ayın günlük başabaşının adı ve ipucu cümlesi (docs/planlar/ay-sonu-tahmini.md §12.1, §12.6): aynı rakamı yazan
 * her yer (Genel bakış ve dökümü, Analiz, Ayarlar önizlemesi, Sabit giderler, Yardım, dışa aktarım, Claude'un ay özeti) aynı
 * adı kullanır. Bu ayın kalan günlerinin başabaşı Ay sonu tahmini kartındadır ("kalan N günde günde en az"); iki rakam
 * karışmasın diye ad "olağan bir ay"ı söyler. Bağımlılıksız: istemci bileşenleri de içe aktarır (src/lib/calc/ay-sonu-text.ts
 * yeniden dışa açar)
 */

/** Standart ayın başabaş KPI'ının adı */
export const BREAK_EVEN_STANDARD_LABEL = "Olağan bir ayda günlük başabaş";
/** Aynı rakamın aylık hâli (döküm ve ara satırlar) */
export const BREAK_EVEN_STANDARD_MONTHLY_LABEL = "Olağan bir ayda başabaş (aylık)";
/** Başabaş KPI'ının ipucunun sonuna eklenen cümle */
export const BREAK_EVEN_STANDARD_NOTE = "Bu, standart bir ayın günlük başabaşıdır. Bu ayın kalan günleri için Ay sonu tahmini kartına bakın.";
