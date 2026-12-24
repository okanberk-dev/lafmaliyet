/** İngilizce metinde tekil ve çoğul: sayı 1 ya da biçimlenmiş "1" ise tekil (kataloglar kullanır; Türkçede ad çoğullanmaz) */
export const bir = (n: number | string): boolean => String(n) === "1";

/** "1 item", "3 items" */
export const cogul = (n: number | string, tek: string, cok: string): string => `${n} ${bir(n) ? tek : cok}`;
