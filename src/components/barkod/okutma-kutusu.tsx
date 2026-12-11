"use client";

import { Keyboard, KeyboardOff, ScanBarcode } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { fieldControl } from "@/components/ui/form";
import { GEC_SONEK_MS, tekSeferdeMetinMi } from "@/lib/barkod/algilayici";
import { barkodMetinleri } from "@/lib/barkod/metin";
import { OkutmaIsleyici, type Okutma, type OkutmaHatasi } from "@/lib/barkod/okutma";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { sonucuBildir } from "./geri-bildirim";
import { kutuyuBosalt } from "./kutu-deger";

/*
 * Okutma kutusu (KP-47a; docs/BARKOD.md › Okutma kutusu): DataWedge'in dize biçimi (metin odaktaki kutuya tek seferde,
 * IME ile girer; tuş olayı yoktur) ve elle yazma için. Tek seferde gelen en az 6 karakterlik metin kutuya yazılmadan
 * okutma sayılır; ardından gelen Enter ya da Tab (DataWedge'in son eki) yutulur. Elle yazılıp Enter'a basılan kod da
 * okutma sayılır (elle giriş yedeği; EAN/UPC'nin sağlaması yine denetlenir). Klavye gibi okuyucunun tuş patlamasını sayfa
 * kancası (useBarkodOkuyucu) yakalar; ikisi aynı ekranda birlikte kullanılır.
 *
 * Varsayılan olarak ekran klavyesi açılmaz (inputmode="none"): el terminalinde okutma için klavye ekranı kapatmasın.
 * Yandaki düğme klavyeyi açar (elle yazmak için) ve kapatır. Kutu odakta tutulur: odak boşluğa ya da bir düğmeye geçerse
 * geri gelir (pencere içindeki düğme ve başka yazı kutusu hariç). Yükseklik 48 px, düğme 44 px; metinler şubenin dilinde.
 */

export interface OkutmaKutusuProps {
  /** Metinlerin dili (şubenin dili) */
  dil: SubeDili;
  onOkut: (okutma: Okutma) => void;
  onHata?: (hata: OkutmaHatasi) => void;
  /** Aynı kodun art arda okutulması susturulsun mu (varsayılan true) */
  tekrarSustur?: boolean;
  /** Ses (varsayılan true) */
  ses?: boolean;
  /** Titreşim (varsayılan true) */
  titresim?: boolean;
  /** Ekran klavyesi kendiliğinden açılmasın (inputmode="none"; varsayılan true). false: masaüstü, klavye düğmesi yok */
  klavyesiz?: boolean;
  /** Odak kaçınca geri gelsin (varsayılan true) */
  odakta?: boolean;
  /** Açılışta odaklan (varsayılan true) */
  autoFocus?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/** Odak bu öğeye geçtiyse kutu odağı geri alır: boşluk ya da pencere dışındaki düğme ve bağlantı */
function odakGeriAlinir(a: Element | null): boolean {
  if (!a || a === document.body || a === document.documentElement) return true;
  if (a instanceof HTMLButtonElement || a instanceof HTMLAnchorElement) return !a.closest("dialog,[role=dialog],[role=alertdialog]");
  return false;
}

export function OkutmaKutusu({
  dil,
  onOkut,
  onHata,
  tekrarSustur = true,
  ses = true,
  titresim = true,
  klavyesiz = true,
  odakta = true,
  autoFocus = true,
  disabled = false,
  id,
  className,
}: OkutmaKutusuProps) {
  const m = barkodMetinleri(dil);
  const kutu = useRef<HTMLInputElement>(null);
  const [elle, setElle] = useState(false);
  const geriCagir = useRef({ onOkut, onHata, ses, titresim, tekrarSustur, elle, odakta, disabled });
  useEffect(() => {
    geriCagir.current = { onOkut, onHata, ses, titresim, tekrarSustur, elle, odakta, disabled };
  });

  useEffect(() => {
    const el = kutu.current;
    if (!el) return;
    const isleyici = new OkutmaIsleyici();
    /** Son tek seferlik metin okutmasının zamanı: ardından gelen Enter/Tab son ektir */
    let sonMetin: number | null = null;
    /** İptal edilemeyen beforeinput: metin düştükten sonra input olayında geri alınır */
    let bekleyen: { onceki: string; data: string } | null = null;

    const isle = (ham: string, kaynak: "metin" | "elle", zaman: number) => {
      const s = geriCagir.current;
      isleyici.tekrarSustur = s.tekrarSustur;
      sonucuBildir(isleyici.isle(ham, kaynak, zaman), s);
    };

    const once = (e: InputEvent) => {
      if (geriCagir.current.elle || !tekSeferdeMetinMi(e.inputType, e.data)) return;
      const data = e.data ?? "";
      sonMetin = e.timeStamp;
      if (e.cancelable) {
        e.preventDefault();
        isle(data, "metin", e.timeStamp);
      } else {
        bekleyen = { onceki: el.value, data };
      }
    };
    const sonra = (e: Event) => {
      if (!bekleyen) return;
      const b = bekleyen;
      bekleyen = null;
      if (el.value !== b.onceki) {
        const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (proto) proto.call(el, b.onceki);
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
      }
      isle(b.data, "metin", e.timeStamp);
    };
    const tus = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "Enter" && e.key !== "Tab") return;
      const gec = sonMetin !== null && e.timeStamp - sonMetin <= GEC_SONEK_MS && !el.value.trim();
      sonMetin = null;
      if (gec) {
        // DataWedge'in son eki: okutma zaten sayıldı
        e.preventDefault();
        return;
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      const deger = el.value.trim();
      if (!deger) return;
      kutuyuBosalt(el);
      isle(deger, "elle", e.timeStamp);
    };
    const odakKacti = () => {
      const s = geriCagir.current;
      if (!s.odakta || s.disabled) return;
      setTimeout(() => {
        if (el.isConnected && document.visibilityState === "visible" && odakGeriAlinir(document.activeElement)) el.focus({ preventScroll: true });
      }, 0);
    };

    el.addEventListener("beforeinput", once);
    el.addEventListener("input", sonra);
    el.addEventListener("keydown", tus);
    el.addEventListener("blur", odakKacti);
    return () => {
      el.removeEventListener("beforeinput", once);
      el.removeEventListener("input", sonra);
      el.removeEventListener("keydown", tus);
      el.removeEventListener("blur", odakKacti);
    };
  }, []);

  useEffect(() => {
    if (autoFocus && !disabled) kutu.current?.focus({ preventScroll: true });
  }, [autoFocus, disabled]);

  const klavyeDegistir = () => {
    const el = kutu.current;
    setElle((v) => !v);
    // inputmode odaktayken değişince ekran klavyesi kendiliğinden açılmaz: odak bırakılıp yeniden verilir
    requestAnimationFrame(() => {
      el?.blur();
      el?.focus({ preventScroll: true });
    });
  };

  return (
    <div className={cn("relative", className)}>
      <ScanBarcode size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
      <input
        ref={kutu}
        id={id}
        type="text"
        inputMode={klavyesiz && !elle ? "none" : "text"}
        enterKeyHint="go"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={disabled}
        aria-label={m.kutuAdi}
        placeholder={m.yerTutucu}
        className={cn(fieldControl, "h-12 pl-12 text-base", klavyesiz ? "pr-14" : "pr-4")}
      />
      {klavyesiz ? (
        <button
          type="button"
          onClick={klavyeDegistir}
          disabled={disabled}
          aria-pressed={elle}
          aria-label={elle ? m.klavyeKapat : m.klavyeAc}
          title={elle ? m.klavyeKapat : m.klavyeAc}
          className="absolute top-1/2 right-0.5 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-ink-mute hover:bg-sunken hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          {elle ? <KeyboardOff size={20} aria-hidden="true" /> : <Keyboard size={20} aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}
