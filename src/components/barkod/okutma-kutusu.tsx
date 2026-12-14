"use client";

import { Camera, Keyboard, KeyboardOff, LoaderCircle, ScanBarcode, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { fieldControl } from "@/components/ui/form";
import { metinSonekiMi, tekSeferdeMetinMi, type OlayAni } from "@/lib/barkod/algilayici";
import type { KameraSonucu } from "@/lib/barkod/kamera";
import { KAMERA_YENILE_ANAHTARI } from "@/lib/barkod/kamera-anahtar";
import { barkodMetinleri, kameraHataMetni } from "@/lib/barkod/metin";
import { odakGeriAlinsinMi, type OdakHedefi, type SonGiris } from "@/lib/barkod/odak";
import { OkutmaIsleyici, type IslemSonucu, type Okutma, type OkutmaHatasi, type OkutmaKaynagi } from "@/lib/barkod/okutma";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { kameraSonucunuBildir, sesiHazirla, sonucuBildir } from "./geri-bildirim";
import type { KameraOkutmaProps } from "./kamera-okutma";
import { kutuyuBosalt } from "./kutu-deger";

/**
 * Kamera penceresi yalnız düğmeye basılınca yüklenir: mağaza ekranlarının ilk yükü büyümez (KP-47b). Parça inemezse
 * (çevrimdışı, yeni deploy'dan sonra eski sekmenin parça adı) sayfa yaşar: pencere yerine "yüklenemedi" uyarısı
 * (KameraYuklenemedi); kapanınca parça yeniden kurulur, sonraki basış yeniden dener (React.lazy hatayı saklar)
 */
let kameraParcasiInmedi = false;
const kameraParcasi = () =>
  lazy(() =>
    import("./kamera-okutma").catch(() => {
      kameraParcasiInmedi = true;
      return { default: KameraYuklenemedi };
    }),
  );
let KameraOkutma = kameraParcasi();

/** Kamera penceresinin parçası inmedi: aynı yerde kısa uyarı ve Kapat (Esc de kapatır) */
function KameraYuklenemedi({ dil, onKapat }: KameraOkutmaProps) {
  const m = barkodMetinleri(dil);
  const pencere = useRef<HTMLDialogElement>(null);
  const geriCagir = useRef(onKapat);
  useEffect(() => {
    geriCagir.current = onKapat;
  });
  useLayoutEffect(() => {
    const el = pencere.current;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
      // Kalktı (kutu kapandı, sayfadan çıkıldı): kutunun durumu da sıfırlanır; geliştirmedeki çift çalıştırma sayılmaz
      setTimeout(() => {
        if (el && !el.open) geriCagir.current();
      }, 0);
    };
  }, []);
  return (
    <dialog
      ref={pencere}
      lang={dil}
      aria-label={m.kameraAc}
      data-kamera-penceresi=""
      data-durum="hata"
      data-hata="yuklenemedi"
      onCancel={(e) => {
        e.preventDefault();
        onKapat();
      }}
      className="fixed inset-0 m-0 hidden h-dvh max-h-none w-screen max-w-none flex-col items-center justify-center gap-4 bg-black p-6 text-center text-white backdrop:bg-black open:flex"
    >
      <TriangleAlert size={28} className="text-[#ffb020]" aria-hidden="true" />
      <p role="alert" className="max-w-sm text-[15px] leading-6">
        {kameraHataMetni("yuklenemedi", dil)}
      </p>
      <button type="button" onClick={onKapat} className="h-12 w-full max-w-xs cursor-pointer rounded-full bg-white/15 text-[15px] font-medium text-white hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none">
        {m.kameraKapat}
      </button>
    </dialog>
  );
}

/*
 * Okutma kutusu (KP-47a; docs/BARKOD.md › Okutma kutusu): DataWedge'in dize biçimi (metin odaktaki kutuya tek seferde,
 * IME ile girer; tuş olayı yoktur) ve elle yazma için. Tek seferde gelen en az 6 karakterlik metin kutuya yazılmadan
 * okutma sayılır; ardından gelen Enter ya da Tab (DataWedge'in son eki) yutulur. Elle yazılıp Enter'a basılan kod da
 * okutma sayılır (elle giriş yedeği; EAN/UPC'nin sağlaması yine denetlenir). Kutuda elle yarım yazılmış metin varken gelen
 * okutma o metne eklenmez: metin kalır, okutma ayrı sayılır, son eki ikinci okutma çıkarmaz. Klavye kipinde (ekran klavyesi
 * açık) yalnız 8, 12 ya da 13 haneli sayı tek seferde gelirse okutma sayılır (ekran klavyesinin sözcük önerisi okutma
 * değildir). Klavye gibi okuyucunun tuş patlamasını sayfa kancası (useBarkodOkuyucu) yakalar; ikisi aynı ekranda birlikte
 * kullanılır.
 *
 * Varsayılan olarak ekran klavyesi açılmaz (inputmode="none"): el terminalinde okutma için klavye ekranı kapatmasın.
 * Yandaki düğme klavyeyi açar (elle yazmak için) ve kapatır. Kutu odakta tutulur: odak boşluğa düşerse ya da dokunarak
 * bir düğmeye geçerse geri gelir (src/lib/barkod/odak.ts); klavyeyle (Tab) geçilen öğeden geri alınmaz, kutudan Tab ile
 * çıkılır. Yükseklik 48 px, düğme 44 px; metinler şubenin dilinde. Kanca kutuyu `data-barkod-kutusu` işaretiyle tanır.
 *
 * Kamera (KP-47b; `kamera`, yalnız okuyucunun etkin olduğu mağaza ekranlarında): kutunun yanındaki "Kamerayla okut"
 * düğmesi kamera penceresini açar (kamera-okutma.tsx, yalnız o an yüklenir). Kameranın bulduğu kod bu kutunun
 * işleyicisinden geçer: elle ve dize biçimindeki okutmayla aynı sağlama, susturma, ses, titreşim ve `onOkut` / `onHata`.
 * Tek fark: ekran okutmayı reddederse (`onOkut` ret cümlesini döndürür) pencere o cümleyi gösterir ve hata sesi çalar
 * (geri-bildirim.ts › kameraSonucunuBildir); ekranın kendi uyarısı tam ekran pencerenin arkasında kalırdı. Kutu
 * kapanınca (`disabled`: ör. belge başka telefonda bitti) pencere de kapanır. Pencere WebAssembly'ye izin vermeyen bir
 * belgede sayfayı yeniden yüklediyse (kamera-okutma.tsx) yüklenince kendiliğinden yeniden açılır.
 */

export interface OkutmaKutusuProps {
  /** Metinlerin dili (şubenin dili) */
  dil: SubeDili;
  /**
   * Okutma geldi. Ekran okutmayı reddederse nedenini (şubenin dilinde cümle) döndürebilir: kamera penceresi onu uyarı
   * olarak gösterir ve hata sesi çalar (KP-47b). Elle ve dize biçimindeki okutmada dönüş kullanılmaz (ekranın uyarısı görünür)
   */
  onOkut: (okutma: Okutma) => string | null | void;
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
  /** "Kamerayla okut" düğmesi (KP-47b; varsayılan false): yalnız okuyucunun etkin olduğu mağaza ekranlarında */
  kamera?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/** Odağın geçtiği öğenin türü (odakGeriAlinsinMi için) */
function odakHedefi(a: Element | null, kendi: Element | null): OdakHedefi {
  if (!a || a === document.body || a === document.documentElement) return "bos";
  if (a === kendi) return "kendi-dugmesi";
  if (a instanceof HTMLButtonElement || a instanceof HTMLAnchorElement) {
    return a.closest("dialog,[role=dialog],[role=alertdialog]") ? "pencerede" : "dugme";
  }
  return "diger";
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
  kamera = false,
  disabled = false,
  id,
  className,
}: OkutmaKutusuProps) {
  const m = barkodMetinleri(dil);
  const kutu = useRef<HTMLInputElement>(null);
  const dugme = useRef<HTMLButtonElement>(null);
  const [elle, setElle] = useState(false);
  /** Kamera penceresi açık mı; `yenilendi`: sayfa kamera için yeniden yüklendikten sonra açıldı */
  const [kameraAcik, setKameraAcik] = useState<{ yenilendi: boolean } | null>(null);
  const geriCagir = useRef({ onOkut, onHata, ses, titresim, tekrarSustur, elle, odakta, disabled });
  useEffect(() => {
    geriCagir.current = { onOkut, onHata, ses, titresim, tekrarSustur, elle, odakta, disabled };
  });
  /** Kutunun işleyicisi: elle, dize biçimi ve kamera aynı susturma hafızasını paylaşır */
  const isleyiciRef = useRef<OkutmaIsleyici | null>(null);
  const isle = useCallback((ham: string, kaynak: OkutmaKaynagi, zaman: number): IslemSonucu => {
    const s = geriCagir.current;
    const isleyici = (isleyiciRef.current ??= new OkutmaIsleyici());
    isleyici.tekrarSustur = s.tekrarSustur;
    const sonuc = isleyici.isle(ham, kaynak, zaman);
    sonucuBildir(sonuc, s);
    return sonuc;
  }, []);
  /** Kameranın kodu: aynı işleyici; ekranın kararı pencereye döner (ret: hata sesi) */
  const kameradan = useCallback((ham: string): KameraSonucu => {
    const s = geriCagir.current;
    const isleyici = (isleyiciRef.current ??= new OkutmaIsleyici());
    isleyici.tekrarSustur = s.tekrarSustur;
    return kameraSonucunuBildir(isleyici.isle(ham, "kamera", performance.now()), s);
  }, []);

  useEffect(() => {
    const el = kutu.current;
    if (!el) return;
    /** Son tek seferlik metin okutmasının anı: ardından işlenen ilk Enter/Tab son ektir (arada başka tuş gelirse unutulur) */
    let sonMetin: OlayAni | null = null;
    /** İptal edilemeyen beforeinput: metin düştükten sonra input olayında geri alınır */
    let bekleyen: { onceki: string; bas: number | null; son: number | null; data: string } | null = null;
    /** Son kullanıcı girdisi: odak işaretçiyle mi klavyeyle mi kaçtı */
    let sonGiris: SonGiris = null;

    const once = (e: InputEvent) => {
      // Klavye kipinde (ekran klavyesi açık) yalnız barkoda benzeyen sayı: sözcük önerisi okutma değildir
      if (!tekSeferdeMetinMi(e.inputType, e.data, { siki: geriCagir.current.elle })) return;
      const data = e.data ?? "";
      sonMetin = { zaman: e.timeStamp, islenme: performance.now() };
      if (e.cancelable) {
        // Kutuda elle yarım yazılmış metin varsa yerinde kalır; okutma ona eklenmez
        e.preventDefault();
        isle(data, "metin", e.timeStamp);
      } else {
        bekleyen = { onceki: el.value, bas: el.selectionStart, son: el.selectionEnd, data };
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
        if (b.bas !== null && b.son !== null) el.setSelectionRange(b.bas, b.son);
      }
      isle(b.data, "metin", e.timeStamp);
    };
    const tus = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.key === "Unidentified" || e.key === "Process") return;
      const son = sonMetin;
      sonMetin = null;
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "Enter" && e.key !== "Tab") return;
      const gec = metinSonekiMi(son, { zaman: e.timeStamp, islenme: performance.now() });
      if (gec) {
        // DataWedge'in son eki: okutma zaten sayıldı; kutuda elle yazılmış metin varsa o da kalır (ikinci okutma yok)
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
      const giris = sonGiris;
      setTimeout(() => {
        if (!el.isConnected || document.visibilityState !== "visible" || !document.hasFocus()) return;
        if (odakGeriAlinsinMi(odakHedefi(document.activeElement, dugme.current), giris)) el.focus({ preventScroll: true });
      }, 0);
    };
    const isaretci = () => {
      sonGiris = "isaretci";
    };
    const klavye = () => {
      sonGiris = "klavye";
    };

    el.addEventListener("beforeinput", once);
    el.addEventListener("input", sonra);
    el.addEventListener("keydown", tus);
    el.addEventListener("blur", odakKacti);
    window.addEventListener("pointerdown", isaretci, { capture: true });
    window.addEventListener("keydown", klavye, { capture: true });
    return () => {
      el.removeEventListener("beforeinput", once);
      el.removeEventListener("input", sonra);
      el.removeEventListener("keydown", tus);
      el.removeEventListener("blur", odakKacti);
      window.removeEventListener("pointerdown", isaretci, { capture: true });
      window.removeEventListener("keydown", klavye, { capture: true });
    };
  }, [isle]);

  // Sayfa kamera için yeniden yüklendiyse (belgenin güvenlik başlığı; kamera-okutma.tsx) pencere kendiliğinden açılır
  useEffect(() => {
    if (!kamera || disabled) return;
    const t = setTimeout(() => {
      try {
        if (sessionStorage.getItem(KAMERA_YENILE_ANAHTARI) !== location.pathname) return;
        sessionStorage.removeItem(KAMERA_YENILE_ANAHTARI);
      } catch {
        return;
      }
      setKameraAcik({ yenilendi: true });
    }, 0);
    return () => clearTimeout(t);
  }, [kamera, disabled]);

  const kameraKapat = useCallback(() => {
    setKameraAcik(null);
    // Parça inmediyse sonraki basış yeniden denesin
    if (kameraParcasiInmedi) {
      kameraParcasiInmedi = false;
      KameraOkutma = kameraParcasi();
    }
    // Odak okutma kutusuna döner (DataWedge'in dize biçimi kutuya gelsin)
    setTimeout(() => kutu.current?.focus({ preventScroll: true }), 0);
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

  const kutuOgesi = (
    <div className={cn("relative", kamera ? "min-w-0 flex-1" : className)}>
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
        data-barkod-kutusu=""
        aria-label={m.kutuAdi}
        placeholder={m.yerTutucu}
        className={cn(fieldControl, "h-12 pl-12 text-base", klavyesiz ? "pr-14" : "pr-4")}
      />
      {klavyesiz ? (
        <button
          ref={dugme}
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
  if (!kamera) return kutuOgesi;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      {kutuOgesi}
      <button
        type="button"
        onClick={() => {
          sesiHazirla();
          setKameraAcik({ yenilendi: false });
        }}
        disabled={disabled}
        aria-label={m.kameraAc}
        title={m.kameraAc}
        data-kamera-dugmesi=""
        className="flex h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-sunken px-3 text-sm font-medium text-ink ring-1 ring-line hover:bg-line/60 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Camera size={20} aria-hidden="true" />
        <span className="hidden sm:inline">{m.kameraAc}</span>
      </button>
      {/* Kutu kapanınca (disabled) pencere de kapanır: kalkan pencere kamerayı durdurur, kutunun durumunu sıfırlar */}
      {kameraAcik && !disabled ? (
        <Suspense
          fallback={
            <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-black/85 text-sm text-white">
              <span className="flex items-center gap-2">
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                {m.kameraAciliyor}
              </span>
            </div>
          }
        >
          <KameraOkutma dil={dil} onKod={kameradan} onKapat={kameraKapat} yenilendi={kameraAcik.yenilendi} />
        </Suspense>
      ) : null}
    </div>
  );
}
