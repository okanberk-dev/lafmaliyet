/**
 * Basılan düğme kalkınca ya da kapanınca (disabled) tarayıcı odağı sayfanın gövdesine düşürür: klavyeyle çalışan kişi yerini
 * kaybeder. Odak gerçekten düştüyse `el`'e konur; kişi bu arada başka yere geçtiyse dokunulmaz. Sayfa kaymaz
 */
export function dusenOdagiKoy(el: HTMLElement | null | undefined): void {
  if (!el) return;
  const odak = document.activeElement;
  if (!odak || odak === document.body) el.focus({ preventScroll: true });
}
