/**
 * Metni panoya alır; alınamazsa false (çağıran metni seçilebilir bir kutuda gösterir ya da bildirir; test:
 * tests/uyari-kopya.test.ts). Pano API'si yalnız güvenli bağlamda var (https ya da localhost). Yoksa ya da izin vermezse ekran
 * dışındaki salt okunur bir metin alanı seçilip eski kopyalama komutu denenir (dokunuşun içinde çalışır; iOS dahil).
 * AsilPOS'taki eşi: src/lib/clipboard.ts
 */
export async function panoyaKopyala(metin: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(metin);
      return true;
    }
  } catch {
    // İzin verilmedi ya da sayfa odakta değil: eski yol denenir
  }
  return eskiYol(metin);
}

function eskiYol(metin: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  const alan = document.createElement("textarea");
  alan.value = metin;
  // Salt okunur: telefonda klavye açılmaz. 16 px: iOS odaklanınca yakınlaştırmaz. Sabit konum: sayfa kaymaz
  alan.setAttribute("readonly", "");
  alan.setAttribute("aria-hidden", "true");
  alan.style.position = "fixed";
  alan.style.top = "0";
  alan.style.left = "-9999px";
  alan.style.fontSize = "16px";
  const onceki = document.activeElement as HTMLElement | null;
  // Açık modal pencerenin dışındaki her şey etkisizdir: seçim yalnız en üstteki pencerenin içinde çalışır
  const pencereler = document.querySelectorAll("dialog[open]");
  (pencereler[pencereler.length - 1] ?? document.body).appendChild(alan);
  try {
    alan.select();
    alan.setSelectionRange(0, metin.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    alan.remove();
    onceki?.focus?.();
  }
}
