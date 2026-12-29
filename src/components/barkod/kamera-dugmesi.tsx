"use client";

import { Camera, LoaderCircle, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { audioState } from "@/components/panel/live/sounds";
import type { KameraSonucu } from "@/lib/barkod/kamera";
import { KAMERA_YENILE_ANAHTARI, kameraYeri, kameraYeriOku } from "@/lib/barkod/kamera-anahtar";
import { barkodMetinleri, kameraHataMetni } from "@/lib/barkod/metin";
import { OkutmaIsleyici, type Okutma, type OkutmaHatasi } from "@/lib/barkod/okutma";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { kameraSonucunuBildir, sesiHazirla, type KameraOkutDonusu } from "./geri-bildirim";
import type { KameraGorunumu, KameraOkutmaProps } from "./kamera-okutma";
import { kameraTercihi } from "./kamera-tercihi";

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

/** Tek başına düğmenin varsayılan görünümü: tek seferlik okutma (kabulde pencere kapanır) */
const TEK_SEFERLIK: KameraGorunumu = { kip: "tek" };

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
 * "Kamerayla okut" düğmesi (KP-47b; docs/BARKOD.md › Kamerayla okutma): kamera penceresini (kamera-okutma.tsx) açar;
 * pencere ve algılayıcısı yalnız o an yüklenir. Bu dosya mağaza ekranlarının ilk yüküne girer: küçük kalır, kameranın
 * kurallarını (kamera.ts) yalnız tip olarak alır. Pencereyi dinamik olarak yalnız bu dosya içe aktarır.
 *
 * İki kullanım: okutma kutusunun içinde (`onKod`: kutunun işleyicisi; elle, dize biçimi ve kamera aynı susturma
 * hafızasını paylaşır) ya da tek başına (`onOkut`: düğme kendi işleyicisini tutar; aynı sağlama, ses ve titreşim).
 * Düğme kapanınca (`disabled`: ör. belge başka telefonda bitti) pencere de kapanır. Pencere WebAssembly'ye izin vermeyen
 * bir belgede sayfayı yeniden yüklediyse yüklenince kendiliğinden yeniden açılır (anahtarın değeri sayfanın yolu ve varsa
 * düğmenin penceresi, `yer`: başka sayfadaki ya da aynı sayfadaki öbür düğme açmaz). Pencere kapanınca odak `onKapandi`'ya (okutma kutusu kendi kutusuna alır), yoksa düğmeye döner.
 *
 * Okutma ekranı (`otomatik`: belgeler, Ürün bul) cihazın "Bu cihazda kamerayla okut" seçeneği açıksa (kamera-tercihi.ts)
 * pencereyi sayfa açılınca kendisi açar; seçenek kutusu da yalnız bu ekranların penceresinde görünür. Dokunuşsuz açılan
 * pencerede ses kilitliyse (tarayıcı sesi ancak dokunuşla açar; düşük güç kipi görüntüyü de oynatmaz) "Kamerayı başlat"
 * dokunuşu beklenir. Kendiliğinden açılış ziyarette bir kez: elle kapatılan pencere aynı ziyarette yeniden açılmaz,
 * sayfaya yeniden gelinince (Next gizlediği sayfayı yeniden gösterir) açılır.
 */

export interface KameraDugmesiProps {
  /** Metinlerin dili (şubenin dili) */
  dil: SubeDili;
  /**
   * Tek başına kullanım: okutma geldi. Ekran ne yaptığını döndürür (src/lib/barkod/yanit.ts: ret cümlesi ya da kabul,
   * uyarı, ret); ürünü sunucuda arayan ekran söz döndürür. Pencere uyarıyı ve reti gösterir, hata sesi çalar. `sinyal`
   * pencere aramadan vazgeçince iptal edilir (geri-bildirim.ts › kameraSonucunuBildir): geç gelen yanıt sayfayı
   * değiştirmez. `onKod` verilince kullanılmaz
   */
  onOkut?: (okutma: Okutma, sinyal: AbortSignal) => KameraOkutDonusu;
  /** Tek başına kullanım: okunamadı (sağlama, simge) */
  onHata?: (hata: OkutmaHatasi) => void;
  /** Aynı kodun art arda okutulması susturulsun mu (varsayılan true) */
  tekrarSustur?: boolean;
  /** Ses (varsayılan true) */
  ses?: boolean;
  /** Titreşim (varsayılan true) */
  titresim?: boolean;
  /** Okutma kutusunun içinde: kutunun işleyicisi (ortak susturma hafızası); `onOkut`un yerini alır */
  onKod?: (ham: string) => KameraSonucu;
  /**
   * Pencerenin görünümü (sürekli ya da tek seferlik; liste ve adetler ekrandan). Tek başına varsayılan tek seferlik;
   * kutunun içinde verilmezse bugünkü gibi sürekli ve listesiz
   */
  gorunum?: KameraGorunumu;
  /**
   * Okutma ekranı: cihazın "Bu cihazda kamerayla okut" seçeneğine uyulur, seçenek açıksa pencere sayfa açılınca açılır;
   * seçenek kutusu pencerede görünür (varsayılan false)
   */
  otomatik?: boolean;
  /** Kamera için sayfa yenilenecekse önce sorulsun; `once` yenilemeden hemen önce (ekran yazılanları saklar) */
  yenileme?: { onay: boolean; once?: () => void };
  /** Düğme sayfanın bir penceresinde: pencerenin adı (kamera-anahtar.ts › kameraYeri). Yenilenen sayfada pencereyi ekran açar */
  yer?: string;
  /** Erişilebilir ad ve başlık (varsayılan "Kamerayla okut") */
  ad?: string;
  /** Simgenin yanında yazı da görünsün (`sm` ve üstü; okutma kutusundaki düğme) */
  etiketli?: boolean;
  disabled?: boolean;
  /** Pencere kapandı: odağı geri alacak olan (okutma kutusu kendi kutusuna) */
  onKapandi?: () => void;
  className?: string;
}

export function KameraDugmesi({
  dil,
  onOkut,
  onHata,
  tekrarSustur = true,
  ses = true,
  titresim = true,
  onKod,
  gorunum,
  otomatik = false,
  yenileme,
  yer,
  ad,
  etiketli = false,
  disabled = false,
  onKapandi,
  className,
}: KameraDugmesiProps) {
  const m = barkodMetinleri(dil);
  const etiket = ad ?? m.kameraAc;
  const dugme = useRef<HTMLButtonElement>(null);
  /**
   * Kamera penceresi açık mı; `yenilendi`: sayfa kamera için yeniden yüklendikten sonra açıldı; `dokunusla`: cihazın
   * seçeneğiyle dokunuşsuz açıldı, ses kilitli
   */
  const [kameraAcik, setKameraAcik] = useState<{ yenilendi: boolean; dokunusla?: boolean } | null>(null);
  /** Cihazın seçeneğiyle kendiliğinden açılış bu ziyarette denendi mi (elle kapatılan pencere yeniden açılmaz) */
  const otomatikDenendi = useRef(false);
  const geriCagir = useRef({ onOkut, onHata, ses, titresim, tekrarSustur, onKod, onKapandi, dil });
  useEffect(() => {
    geriCagir.current = { onOkut, onHata, ses, titresim, tekrarSustur, onKod, onKapandi, dil };
  });
  /** Tek başına kullanımın işleyicisi (kutunun içindeyken kutununki kullanılır) */
  const isleyiciRef = useRef<OkutmaIsleyici | null>(null);
  const kameradan = useCallback((ham: string): KameraSonucu => {
    const s = geriCagir.current;
    if (s.onKod) return s.onKod(ham);
    const isleyici = (isleyiciRef.current ??= new OkutmaIsleyici());
    isleyici.tekrarSustur = s.tekrarSustur;
    return kameraSonucunuBildir(isleyici.isle(ham, "kamera", performance.now()), {
      onOkut: s.onOkut ?? (() => undefined),
      onHata: s.onHata,
      ses: s.ses,
      titresim: s.titresim,
      dil: s.dil,
    });
  }, []);

  // Pencere kendiliğinden açılır: sayfa kamera için yeniden yüklendiyse (belgenin güvenlik başlığı; kamera-okutma.tsx),
  // değilse okutma ekranında cihazın seçeneği açıksa (ziyarette bir kez; ses kilitliyse dokunuş beklenir)
  useEffect(() => {
    if (disabled) return;
    const t = setTimeout(() => {
      let yenilendi = false;
      let isaret: string | null = null;
      try {
        isaret = sessionStorage.getItem(KAMERA_YENILE_ANAHTARI);
        yenilendi = isaret === kameraYeri(location.pathname, yer);
        if (yenilendi) sessionStorage.removeItem(KAMERA_YENILE_ANAHTARI);
      } catch {
        // depo kapalı: sayfa kamera için yenilenmiş sayılmaz
      }
      if (yenilendi) {
        otomatikDenendi.current = true;
        setKameraAcik({ yenilendi: true });
        return;
      }
      // Sayfa bir pencerenin kamerası için yenilendi: ekranınki onun üstüne açılmaz
      if (kameraYeriOku(isaret, location.pathname) !== null) {
        otomatikDenendi.current = true;
        return;
      }
      if (!otomatik || otomatikDenendi.current) return;
      otomatikDenendi.current = true;
      if (kameraTercihi()) setKameraAcik({ yenilendi: false, dokunusla: audioState() !== "ready" });
    }, 0);
    return () => clearTimeout(t);
  }, [disabled, otomatik, yer]);
  // Sayfadan çıkılınca (bileşen kalkar ya da Next sayfayı gizler) ziyaret biter: yeniden gelinince seçenek yeniden açar
  useEffect(
    () => () => {
      otomatikDenendi.current = false;
    },
    [],
  );

  const kameraKapat = useCallback(() => {
    setKameraAcik(null);
    // Parça inmediyse sonraki basış yeniden denesin
    if (kameraParcasiInmedi) {
      kameraParcasiInmedi = false;
      KameraOkutma = kameraParcasi();
    }
    // Odak geri döner: okutma kutusunda kutuya (DataWedge'in dize biçimi kutuya gelsin), tek başınayken düğmeye
    setTimeout(() => {
      const kapandi = geriCagir.current.onKapandi;
      if (kapandi) kapandi();
      else dugme.current?.focus({ preventScroll: true });
    }, 0);
  }, []);

  return (
    <>
      <button
        ref={dugme}
        type="button"
        onClick={() => {
          sesiHazirla();
          setKameraAcik({ yenilendi: false });
        }}
        disabled={disabled}
        aria-label={etiket}
        title={etiket}
        data-kamera-dugmesi=""
        className={cn(
          "flex h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-sunken px-3 text-sm font-medium text-ink ring-1 ring-line hover:bg-line/60 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40",
          className,
        )}
      >
        <Camera size={20} aria-hidden="true" />
        {etiketli ? <span className="hidden sm:inline">{etiket}</span> : null}
      </button>
      {/* Düğme kapanınca (disabled) pencere de kapanır: kalkan pencere kamerayı durdurur, sahibinin durumunu sıfırlar */}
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
          <KameraOkutma
            dil={dil}
            onKod={kameradan}
            onKapat={kameraKapat}
            yenilendi={kameraAcik.yenilendi}
            dokunusla={kameraAcik.dokunusla}
            tercih={otomatik}
            yenileme={yenileme}
            yer={yer}
            gorunum={gorunum ?? (onKod ? undefined : TEK_SEFERLIK)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
