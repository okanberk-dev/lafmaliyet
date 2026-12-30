"use client";

import { Keyboard, KeyboardOff, ScanBarcode } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { fieldControl } from "@/components/ui/form";
import { PENCERE_KAPANDI } from "@/components/ui/pencere-kapandi";
import { metinSonekiMi, tekSeferdeMetinMi, type OlayAni } from "@/lib/barkod/algilayici";
import type { KameraSonucu } from "@/lib/barkod/kamera";
import { barkodMetinleri } from "@/lib/barkod/metin";
import { odakAcilista, odakGeriAlinsinMi, odakIstenince, type OdakHedefi, type SonGiris } from "@/lib/barkod/odak";
import { OkutmaIsleyici, type IslemSonucu, type Okutma, type OkutmaHatasi, type OkutmaKaynagi } from "@/lib/barkod/okutma";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { kameraSonucunuBildir, sonucuBildir, type Bekletilen, type KameraOkutDonusu } from "./geri-bildirim";
import { KameraDugmesi } from "./kamera-dugmesi";
import type { KameraGorunumu } from "./kamera-okutma";
import { kutuyuBosalt } from "./kutu-deger";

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
 * düğmesi (kamera-dugmesi.tsx) kamera penceresini açar (kamera-okutma.tsx, yalnız o an yüklenir). Kameranın bulduğu kod
 * bu kutunun işleyicisinden geçer: elle ve dize biçimindeki okutmayla aynı sağlama, susturma, ses, titreşim ve `onOkut` /
 * `onHata`.
 * Tek fark: ekran okutmayı reddederse (`onOkut` ret cümlesini döndürür) pencere o cümleyi gösterir ve hata sesi çalar
 * (geri-bildirim.ts › kameraSonucunuBildir); ekranın kendi uyarısı tam ekran pencerenin arkasında kalırdı. Kutu
 * kapanınca (`disabled`: ör. belge başka telefonda bitti) pencere de kapanır. Pencere WebAssembly'ye izin vermeyen bir
 * belgede sayfayı yeniden yüklediyse (kamera-okutma.tsx) yüklenince kendiliğinden yeniden açılır. Ekran pencereye
 * görünümünü verir (`kameraGorunumu`: sayım ve fişlerde okutulanların listesi, adetleri ve durum satırı; pencere yalnız
 * çizer) ve okutma ekranıysa cihazın kamera seçeneğine uyulmasını ister (`kameraOtomatik`).
 */

/**
 * Okunamayan koda ekranın tutumu (altındaki okutma kutuları için): `taniyor` kataloğun bildiği kodu okutma saydırır
 * (geri-bildirim.ts › taninanOkutma), `onHata` öbürlerinin nedenini ekrana yazdırır, `almaz` ekran okutma yazmazken hata sesi
 * çaldırır, `bekletilen` ekran hazır olana kadar okutmayı biriktirir. Verilmeyen ekranda kutu eskisi gibi
 */
export const OkunamayanKod = createContext<{ taniyor: (kod: string) => boolean; onHata: (hata: OkutmaHatasi) => void; almaz?: () => boolean; bekletilen?: Bekletilen } | null>(null);

export interface OkutmaKutusuProps {
  /** Metinlerin dili (şubenin dili) */
  dil: SubeDili;
  /**
   * Okutma geldi. Ekran ne yaptığını döndürebilir (src/lib/barkod/yanit.ts): ret cümlesi ya da yanıt (kabul, uyarı, ret);
   * kamera penceresi uyarıyı ve reti gösterir, hata sesi çalar (KP-47b). Ürünü sunucuda arayan ekran söz döndürebilir.
   * Elle ve dize biçimindeki okutmada dönüş kullanılmaz, söz beklenmez (ekranın uyarısı görünür; hatasını ekran yakalar)
   */
  onOkut: (okutma: Okutma) => KameraOkutDonusu;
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
  /** Değişince kutu odağı geri alır (kişi başka bir kutuya yazmıyor ve klavyeyle gezinmiyorsa): açık kalan kutuda dize biçimindeki okutma kaybolmasın */
  odakAni?: number;
  /** Kutu bir `Dialog`'un içinde: pencere açılınca odağı (dokunmatikte de) bu kutuya verir */
  pencerede?: boolean;
  /** "Kamerayla okut" düğmesi (KP-47b; varsayılan false): yalnız okuyucunun etkin olduğu mağaza ekranlarında */
  kamera?: boolean;
  /** Kamera şimdilik beklesin: yalnız düğmesi (ve penceresi) kalkar, kutu aynı öğe kalır; dinleyicileri ve odağı kaybolmaz */
  kameraBekler?: boolean;
  /**
   * Kamera penceresinin görünümü (sürekli ya da tek seferlik; liste, adetler ve durum satırı ekrandan). Verilmezse bugünkü
   * gibi sürekli ve listesiz
   */
  kameraGorunumu?: KameraGorunumu;
  /** Okutma ekranı: cihazın "Bu cihazda kamerayla okut" seçeneği açıksa pencere sayfa açılınca kendiliğinden açılır */
  kameraOtomatik?: boolean;
  /** Kutu bir pencerede: kamera sayfayı yeniden yüklerse ekranınki değil bu kutununki açılır (kamera-anahtar.ts › kameraYeri) */
  kameraYeri?: string;
  /** Kutunun erişilebilir adı (varsayılan "Barkod okut") */
  ad?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/** Odağın geçtiği öğenin türü (odakGeriAlinsinMi için) */
function odakHedefi(a: Element | null, kendi: Element | null): OdakHedefi {
  if (!a || a === document.body || a === document.documentElement) return "bos";
  if (a.tagName === "MAIN") return "zemin";
  if (a === kendi) return "kendi-dugmesi";
  if (a instanceof HTMLButtonElement || a instanceof HTMLAnchorElement || a.tagName === "SUMMARY" || (a instanceof HTMLInputElement && (a.type === "checkbox" || a.type === "radio"))) {
    return a.closest("dialog,[role=dialog],[role=alertdialog]") ? "pencerede" : "dugme";
  }
  return a instanceof HTMLSelectElement ? "secici" : "diger";
}

/** Yazı kutusu mu: Enter'la kaydedilip kaybolan adet kutusundan ve okutma kutusunun kendisinden kaçan odak kutuya döner */
const yaziKutusuMu = (x: EventTarget | null) => x instanceof HTMLTextAreaElement || (x instanceof HTMLInputElement && x.type !== "checkbox" && x.type !== "radio");

/**
 * Son kullanıcı girdisi: odak işaretçiyle mi klavyeyle mi geçti. Sayfada bir kez dinlenir: kutu açılmadan önceki girdi de
 * bilinsin (seçim yapılınca açılan kutu, klavyeyle seçeni seçiciden çıkarmasın)
 */
let sonGiris: SonGiris = null;
/**
 * Açık pencerenin dışındaki son girdi: pencereyi açan. Pencere sunucuyu beklerken okutulan barkodun tuşları boşluğa düşer;
 * onlar da pencerenin kutusuna yazılan da "klavyeyle geziniyor" sayılmaz
 */
let pencereyiAcan: SonGiris = null;
if (typeof window !== "undefined") {
  const girdi = (tur: SonGiris) => (e: Event) => {
    sonGiris = tur;
    if (e.target instanceof Element && e.target !== document.body && !e.target.closest("dialog, [role=dialog]")) pencereyiAcan = tur;
  };
  window.addEventListener("pointerdown", girdi("isaretci"), { capture: true });
  window.addEventListener("keydown", girdi("klavye"), { capture: true });
}

export function OkutmaKutusu({
  dil,
  onOkut,
  onHata: kutununHatasi,
  tekrarSustur = true,
  ses = true,
  titresim = true,
  klavyesiz = true,
  odakta = true,
  autoFocus = true,
  odakAni = 0,
  pencerede = false,
  kamera = false,
  kameraBekler = false,
  kameraGorunumu,
  kameraOtomatik = false,
  kameraYeri,
  ad,
  disabled = false,
  id,
  className,
}: OkutmaKutusuProps) {
  const m = barkodMetinleri(dil);
  const kutu = useRef<HTMLInputElement>(null);
  const dugme = useRef<HTMLButtonElement>(null);
  const [elle, setElle] = useState(false);
  const okunamayan = useContext(OkunamayanKod);
  const onHata = kutununHatasi ?? okunamayan?.onHata;
  const taniyor = okunamayan?.taniyor;
  const almaz = okunamayan?.almaz;
  const bekletilen = okunamayan?.bekletilen;
  const geriCagir = useRef({ onOkut, onHata, taniyor, almaz, bekletilen, ses, titresim, tekrarSustur, elle, odakta, disabled, dil });
  useEffect(() => {
    geriCagir.current = { onOkut, onHata, taniyor, almaz, bekletilen, ses, titresim, tekrarSustur, elle, odakta, disabled, dil };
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
    let basili = false;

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
    /** Odak bir yerden kaçtı, ekrana dokunuldu ya da pencere kapandı: odağın yeni yeri belli olunca bakılır */
    const odagaBak = (e: Event) => {
      // Sayfanın içerik alanının dışı (asistan, panel araması, telefon menüsü) kutunun değildir: oraya yazılan okutma olmasın
      const alan = el.closest("main");
      if (alan && e.target instanceof Element && !e.target.contains(alan) && !alan.contains(e.target)) return;
      const giris = e.type === PENCERE_KAPANDI && pencereyiAcan === "isaretci" ? pencereyiAcan : sonGiris;
      const yazidan = e.type === "focusout" && yaziKutusuMu(e.target);
      setTimeout(() => {
        const s = geriCagir.current;
        const simdiki = document.activeElement;
        if (!s.odakta || s.disabled || simdiki === el || !el.isConnected || document.visibilityState !== "visible" || !document.hasFocus()) return;
        const hedef = odakHedefi(simdiki, dugme.current);
        // Fareyle yazı seçiliyor olabilir: parmak kalkınca yeniden bakılır, seçili yazı bozulmaz
        if (hedef === "zemin" && (basili || getSelection()?.toString())) return;
        if (!odakGeriAlinsinMi(hedef, giris, yazidan)) return;
        if (hedef === "zemin" && s.elle) {
          // Boş yere dokunan, ekran klavyesini kapatmak istedi: odak klavyesiz döner
          el.inputMode = "none";
          setElle(false);
        }
        el.focus({ preventScroll: true });
      }, 0);
    };
    const basildi = () => {
      basili = true;
    };
    const birakildi = (e: Event) => {
      basili = false;
      odagaBak(e);
    };

    el.addEventListener("beforeinput", once);
    el.addEventListener("input", sonra);
    el.addEventListener("keydown", tus);
    // Kutununki değil sayfanın odağı: adet formundan ve seçiciden kaçan odak da kutuya döner. Sunucuyu bekleyen pencere
    // kapanınca odak zaten boşluktadır, focusout gelmez: pencerenin haberine bakılır (ui/pencere-kapandi.tsx)
    window.addEventListener("focusout", odagaBak, { capture: true });
    window.addEventListener(PENCERE_KAPANDI, odagaBak);
    window.addEventListener("pointerdown", basildi, { capture: true });
    window.addEventListener("pointerup", birakildi, { capture: true });
    window.addEventListener("pointercancel", birakildi, { capture: true });
    return () => {
      el.removeEventListener("beforeinput", once);
      el.removeEventListener("input", sonra);
      el.removeEventListener("keydown", tus);
      window.removeEventListener("focusout", odagaBak, { capture: true });
      window.removeEventListener(PENCERE_KAPANDI, odagaBak);
      window.removeEventListener("pointerdown", basildi, { capture: true });
      window.removeEventListener("pointerup", birakildi, { capture: true });
      window.removeEventListener("pointercancel", birakildi, { capture: true });
    };
    // `kamera` değişince kutu yeni bir öğedir: dinleyiciler ona da bağlanır
  }, [isle, kamera]);

  /** Kamera penceresi kapandı: odak okutma kutusuna döner (DataWedge'in dize biçimi kutuya gelsin) */
  const kameraKapandi = useCallback(() => kutu.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    if (autoFocus && !disabled && odakAcilista(odakHedefi(document.activeElement, dugme.current), sonGiris)) kutu.current?.focus({ preventScroll: true });
  }, [autoFocus, disabled]);
  useEffect(() => {
    if (odakAni && odakIstenince(odakHedefi(document.activeElement, dugme.current), sonGiris)) kutu.current?.focus({ preventScroll: true });
  }, [odakAni]);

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
        data-autofocus={pencerede ? "always" : undefined}
        aria-label={ad ?? m.kutuAdi}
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
      {kameraBekler ? null : <KameraDugmesi dil={dil} onKod={kameradan} gorunum={kameraGorunumu} otomatik={kameraOtomatik} yer={kameraYeri} disabled={disabled} onKapandi={kameraKapandi} etiketli />}
    </div>
  );
}
