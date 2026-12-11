/**
 * Odaktaki yazı kutusunun değeri ve seçimi (KP-47a): okuyucunun kutuya düşen ilk karakterleri geri alınır, yutulan
 * karakterler geri yazılır. React'in denetimli kutularında da çalışır: değer, kutunun kendi (örnek üstündeki) özelliği
 * atlanarak prototipin yerleşik ayarlayıcısıyla yazılır ve `input` olayı gönderilir; React değişikliği görür, onChange
 * çağrılır.
 */

/** Kutunun bir anki hâli */
export interface KutuAnligi {
  el: HTMLInputElement | HTMLTextAreaElement;
  deger: string;
  bas: number | null;
  son: number | null;
}

const METIN_TURLERI = new Set(["text", "search", "tel", "url", "email", "password", "number", ""]);

/** Yazı kutusu mu (metin türünde input ya da textarea; salt okunur ve devre dışı değil) */
export function yaziKutusu(el: Element | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (el instanceof HTMLTextAreaElement) return el.readOnly || el.disabled ? null : el;
  if (el instanceof HTMLInputElement && METIN_TURLERI.has(el.type) && !el.readOnly && !el.disabled) return el;
  return null;
}

/** Seçim (number ve email kutusunda seçim yoktur: null) */
function secim(el: HTMLInputElement | HTMLTextAreaElement): [number | null, number | null] {
  try {
    return [el.selectionStart, el.selectionEnd];
  } catch {
    return [null, null];
  }
}

/** Odaktaki yazı kutusunun anlığı; odakta yazı kutusu yoksa null */
export function odaktakiAnlik(): KutuAnligi | null {
  const el = yaziKutusu(document.activeElement);
  if (!el) return null;
  const [bas, son] = secim(el);
  return { el, deger: el.value, bas, son };
}

function yerlesikYaz(el: HTMLInputElement | HTMLTextAreaElement, deger: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const ayarlayici = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (ayarlayici) ayarlayici.call(el, deger);
  else el.value = deger;
}

function bildir(el: HTMLInputElement | HTMLTextAreaElement, inputType: string, data: string | null): void {
  el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType, data }));
}

/** Kutuyu anlıktaki hâline döndürür (değer ve seçim); değişmediyse bir şey yapmaz */
export function anligaDon(a: KutuAnligi): void {
  if (!a.el.isConnected) return;
  if (a.el.value !== a.deger) {
    yerlesikYaz(a.el, a.deger);
    bildir(a.el, "deleteContentBackward", null);
  }
  if (a.bas !== null && a.son !== null) {
    try {
      a.el.setSelectionRange(a.bas, a.son);
    } catch {
      // seçimsiz tür
    }
  }
}

/** Metni odaktaki yazı kutusuna, seçimin yerine yazar (yutulan karakterlerin geri yazılması) */
export function odagaYaz(metin: string): void {
  const el = yaziKutusu(document.activeElement);
  if (!el || !metin) return;
  const [bas, son] = secim(el);
  if (bas !== null && son !== null) {
    el.setRangeText(metin, bas, son, "end");
  } else {
    yerlesikYaz(el, el.value + metin);
  }
  bildir(el, "insertText", metin);
}

/** Kutuyu boşaltır (okutma kutusu) */
export function kutuyuBosalt(el: HTMLInputElement): void {
  if (!el.value) return;
  yerlesikYaz(el, "");
  bildir(el, "deleteContentBackward", null);
}
