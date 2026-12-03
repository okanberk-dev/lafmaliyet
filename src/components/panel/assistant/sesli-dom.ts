import type { FormAlani } from "@/lib/asistan-ses/istemci-araclari";

/*
 * Sesli asistanın istemci araçlarının tarayıcı işleri (kurallar src/lib/asistan-ses/istemci-araclari.ts'te). Yalnız
 * sayfanın içeriğine (`main#icerik`) bakar; asistanın kendi penceresine ve kenar çubuğuna dokunmaz. Alana yazmak dışında
 * hiçbir şey yapmaz: formu göndermez, düğmeye basmaz, kaydetmez.
 *
 * Yazmak `input` ve `change` olayı gönderir; değişince kendiliğinden kaydeden bir alan (formun dışındaki seçim kutusu,
 * onChange içinden sunucu eylemi) bu olayla kaydederdi. Bu yüzden yalnız Kaydet (gönder) düğmeli bir formun alanı
 * yazılabilir sayılır (`formda`); `data-asistan-yazma="hayir"` işaretli alan ya da kapsayıcı da yazılmaz.
 */

type Girdi = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Son okunan alanlar (kimlik → öğe); her okumada yenilenir */
let sonAlanlar = new Map<number, Girdi>();

const gorunur = (el: HTMLElement) => !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

function etiketOf(el: Girdi): string {
  const label = el.labels?.[0]?.textContent;
  const aria = el.getAttribute("aria-label");
  const ids = el.getAttribute("aria-labelledby");
  const bagli = ids
    ? ids
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
    : "";
  const yerTutucu = "placeholder" in el ? el.placeholder : "";
  return (label || aria || bagli || yerTutucu || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** Alan Kaydet (gönder) düğmeli bir formun içinde mi; işaretli (`data-asistan-yazma="hayir"`) alan hiçbir zaman */
function gonderilenFormda(el: Girdi): boolean {
  if (el.closest('[data-asistan-yazma="hayir"]')) return false;
  const f = el.form;
  if (!f) return false;
  return [...f.elements].some((x) => (x instanceof HTMLButtonElement && x.type === "submit") || (x instanceof HTMLInputElement && (x.type === "submit" || x.type === "image")));
}

/** Görünen sayfadaki form alanları (değerleri okunmaz) */
export function gorunurFormAlanlari(): FormAlani[] {
  const kok = document.getElementById("icerik");
  sonAlanlar = new Map();
  if (!kok) return [];
  const out: FormAlani[] = [];
  let i = 0;
  for (const el of kok.querySelectorAll<Girdi>("input, textarea, select")) {
    if (!gorunur(el)) continue;
    const kimlik = ++i;
    sonAlanlar.set(kimlik, el);
    out.push({
      kimlik,
      tur: el instanceof HTMLInputElement ? (el.type || "text").toLowerCase() : el.tagName.toLowerCase(),
      ad: (el.name || el.id || "").slice(0, 80),
      etiket: etiketOf(el),
      salt: el.disabled || ("readOnly" in el && el.readOnly),
      formda: gonderilenFormda(el),
    });
  }
  return out;
}

/** Değeri React'in kontrollü girdisinin göreceği biçimde yazar (yerel setter + input ve change olayları); göndermez */
export function alanaYaz(kimlik: number, deger: string): boolean {
  const el = sonAlanlar.get(kimlik);
  // Okumadan bu yana formdan çıkmış ya da işaretlenmiş alan da yazılmaz (olay onu kaydedebilir)
  if (!el || !el.isConnected || !gonderilenFormda(el)) return false;
  if (el instanceof HTMLSelectElement) {
    const q = deger.trim().toLocaleLowerCase("tr-TR");
    const secenek = [...el.options].find((o) => o.value === deger || o.text.trim().toLocaleLowerCase("tr-TR") === q);
    if (!secenek) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, secenek.value);
  } else {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, deger);
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

/** Kartı (`data-kart-id`) kaydırıp kısa süre vurgular; yoksa false */
export function kartiVurgula(kartId: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-kart-id="${CSS.escape(kartId)}"]`);
  if (!el) return false;
  const az = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "center", behavior: az ? "auto" : "smooth" });
  el.dataset.vurgu = "1";
  window.setTimeout(() => {
    delete el.dataset.vurgu;
  }, 2400);
  return true;
}
