/**
 * Odaktaki kutunun değeri ve seçimi (KP-47a): okuyucunun kutuya düşen ilk karakterleri geri alınır, yutulan karakterler
 * geri yazılır. React'in denetimli kutularında da çalışır: değer, kutunun kendi (örnek üstündeki) özelliği atlanarak
 * prototipin yerleşik ayarlayıcısıyla yazılır ve `input` olayı gönderilir; React değişikliği görür, onChange çağrılır.
 *
 * Üç tür kutu:
 * - yazı kutusu (metin türünde input, textarea): değer ve seçim saklanır, aynen geri yüklenir;
 * - açılır liste (select): okutmanın ilk karakterleri yazarak seçimle seçeneği değiştirebilir; seçili değer saklanır ve
 *   geri yüklenir (`input` ve `change` olayıyla);
 * - düzenlenebilir alan (contenteditable; panelde bugün yok): metni saklanır; okutmada kutuya düşen karakterler imlecin
 *   önünden silinir, yutulan karakterler imlece yazılır (tarayıcının kendi düzenleme komutlarıyla, geri alınabilir).
 */

/** Kutunun bir anki hâli */
export type KutuAnligi =
  | { tur: "yazi"; el: HTMLInputElement | HTMLTextAreaElement; deger: string; bas: number | null; son: number | null }
  | { tur: "liste"; el: HTMLSelectElement; deger: string }
  | { tur: "duzenlenebilir"; el: HTMLElement; metin: string };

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

/** Öğenin anlığı; kutu değilse null */
export function anlikOf(el: Element | null): KutuAnligi | null {
  const yazi = yaziKutusu(el);
  if (yazi) {
    const [bas, son] = secim(yazi);
    return { tur: "yazi", el: yazi, deger: yazi.value, bas, son };
  }
  if (el instanceof HTMLSelectElement && !el.disabled) return { tur: "liste", el, deger: el.value };
  if (el instanceof HTMLElement && el.isContentEditable) return { tur: "duzenlenebilir", el, metin: el.textContent ?? "" };
  return null;
}

/** Odaktaki kutunun anlığı; odakta kutu yoksa null */
export function odaktakiAnlik(): KutuAnligi | null {
  return anlikOf(document.activeElement);
}

function yerlesikYaz(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, deger: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const ayarlayici = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (ayarlayici) ayarlayici.call(el, deger);
  else el.value = deger;
}

function bildir(el: HTMLElement, inputType: string, data: string | null): void {
  el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType, data }));
}

/** Düzenlenebilir alan odakta ve imleç içinde mi (tarayıcının düzenleme komutları yalnız odaktaki alana yazar) */
function imlecIcinde(el: HTMLElement): Selection | null {
  if (document.activeElement !== el && !el.contains(document.activeElement)) return null;
  const s = document.getSelection();
  if (!s || !s.rangeCount || !s.anchorNode || !el.contains(s.anchorNode)) return null;
  return s;
}

/** Kutuyu anlıktaki hâline döndürür (değer ve seçim); değişmediyse bir şey yapmaz */
export function anligaDon(a: KutuAnligi): void {
  if (!a.el.isConnected) return;
  if (a.tur === "liste") {
    if (a.el.value === a.deger) return;
    yerlesikYaz(a.el, a.deger);
    a.el.dispatchEvent(new Event("input", { bubbles: true }));
    a.el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if (a.tur === "duzenlenebilir") {
    // Okutmanın kutuya düşen karakterleri imlecin hemen önündedir: o kadar karakter geriye seçilip silinir
    const fazla = [...(a.el.textContent ?? "")].length - [...a.metin].length;
    const s = imlecIcinde(a.el);
    if (fazla <= 0 || !s || !s.isCollapsed) return;
    for (let i = 0; i < fazla; i++) s.modify("extend", "backward", "character");
    document.execCommand("delete");
    return;
  }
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

/**
 * Metni kutuya, seçimin yerine yazar (yutulan karakterlerin geri yazılması). Kutu, karakterler geldiğinde odakta olandır:
 * arada odak başka kutuya geçtiyse de oraya yazılır. Düzenlenebilir alana yalnız hâlâ odaktaysa yazılır; açılır listeye
 * yazılmaz (yazarak seçim tuşun kendisiyle olur)
 */
export function kutuyaYaz(el: Element | null, metin: string): void {
  if (!metin || !el?.isConnected) return;
  const yazi = yaziKutusu(el);
  if (yazi) {
    const [bas, son] = secim(yazi);
    if (bas !== null && son !== null) {
      yazi.setRangeText(metin, bas, son, "end");
    } else {
      yerlesikYaz(yazi, yazi.value + metin);
    }
    bildir(yazi, "insertText", metin);
    return;
  }
  if (el instanceof HTMLElement && el.isContentEditable && imlecIcinde(el)) document.execCommand("insertText", false, metin);
}

/** Kutuyu boşaltır (okutma kutusu) */
export function kutuyuBosalt(el: HTMLInputElement): void {
  if (!el.value) return;
  yerlesikYaz(el, "");
  bildir(el, "deleteContentBackward", null);
}
