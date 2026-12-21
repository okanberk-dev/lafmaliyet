"use client";

import { Camera, Check, Flashlight, FlashlightOff, LoaderCircle, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import {
  algilayiciSec,
  KAMERA_ACILIS_MS,
  KAMERA_BICIMLERI,
  kameraHami,
  kameraHatasi,
  kameraOnKosulu,
  KameraSusturma,
  kameraYolu,
  kareOlcusu,
  sonrakiBekleme,
  yerelBicimleri,
  type KameraAlgilayici,
  type KameraHatasi,
  type KameraKesinSonuc,
  type KameraSonucu,
} from "@/lib/barkod/kamera";
import { KAMERA_YENILE_ANAHTARI } from "@/lib/barkod/kamera-anahtar";
import { barkodMetinleri, kameraHataMetni, okunamadiMetni } from "@/lib/barkod/metin";
import { wasmYoluMu } from "@/lib/csp";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { sesiHazirla } from "./geri-bildirim";

/*
 * Kamerayla okutma penceresi (KP-47b; docs/BARKOD.md › Kamerayla okutma). Okutma kutusunun "Kamerayla okut" düğmesi
 * açar; bu modül yalnız o an yüklenir (React.lazy), çoklu doldurucu ve WebAssembly'si de yalnız gerekirse (dinamik
 * import). Arka kamera (`facingMode: environment`) açılır, görüntüde EAN-13, EAN-8, UPC-A, UPC-E, Code 128 ve ITF aranır.
 * Bulunan kod okutma kutusunun işleyicisine verilir (`onKod`): klavye gibi okuyucunun ve elle girişin okutmasıyla aynı
 * sağlama, susturma, ses, titreşim ve ekran geri çağrısı. Ekranın reti (sayımda metreyle satılan ürün, okutmaya kapanmış
 * belge) pencerede uyarı olarak görünür. Kod görüş alanında kaldıkça bir kez sayılır (kamera.ts › KameraSusturma).
 * Pencere okutmadan sonra açık kalır (sayımda art arda okutma); Kapat, Esc ve Android'in geri hareketi kapatır.
 *
 * Algılayıcı: tarayıcının kendi BarcodeDetector'ı (Android Chrome, macOS) varsa o; yoksa `barcode-detector` paketi
 * (zxing-wasm). WebAssembly panelin kendi kökeninden (public/barkod/, sürümlü ad; CDN yok) iner ve yalnız mağazanın kamera
 * sayfalarının güvenlik başlığı derlemesine izin verir (src/lib/csp.ts › WASM_YOLLARI). Sayfaya panelin başka bir
 * yerinden geçildiyse belgenin başlığı ilk yüklenen sayfanınkidir: sayfa yeniden yüklenir, pencere kendiliğinden açılır
 * (okutma-kutusu.tsx, KAMERA_YENILE_ANAHTARI). Yeniden yüklenen sayfada ses kilitlidir (tarayıcı sesi ancak dokunuşla
 * açar; iPhone'da titreşim de yok): pencere "Kamerayı başlat" dokunuşunu bekler, dokunuş sesi ve kamerayı birlikte açar.
 *
 * Pil ve ısı: aynı anda tek algılama, saniyede en çok ~10 kare (yavaş cihazda daha seyrek); doldurucuya kare küçültülerek
 * (uzun kenar 960 px) tek bir tuvalden verilir. Kamera akışı kapanınca, sekme gizlenince (dönünce yeniden açılır) ve
 * bileşen kalkınca durur (izler `stop()`).
 */

interface BulunanKod {
  rawValue: string;
  format: string;
}
interface Algilayici {
  detect(kaynak: HTMLVideoElement | ImageData): Promise<BulunanKod[]>;
}
interface AlgilayiciSinifi {
  new (o: { formats: string[] }): Algilayici;
  getSupportedFormats(): Promise<readonly string[]>;
}

/** Tarayıcının kendi algılayıcısı (yoksa null) */
function yerelSinif(): AlgilayiciSinifi | null {
  const s = (globalThis as { BarcodeDetector?: AlgilayiciSinifi }).BarcodeDetector;
  return typeof s === "function" && typeof s.getSupportedFormats === "function" ? s : null;
}

/** Çoklu doldurucu: WebAssembly panelin kendi kökeninden; hemen indirilip derlenir (hata açılışta görünsün) */
async function dolguYukle(): Promise<AlgilayiciSinifi> {
  const m = await import("barcode-detector/ponyfill");
  await m.prepareZXingModule({
    overrides: {
      locateFile: (yol: string, onek: string) => (yol.endsWith(".wasm") ? `/barkod/zxing_reader-${m.ZXING_WASM_VERSION}.wasm` : onek + yol),
    },
    fireImmediately: true,
  });
  return m.BarcodeDetector as unknown as AlgilayiciSinifi;
}

/** Belgenin ilk yüklendiği yol (Next'in yumuşak geçişleri değiştirmez): güvenlik başlığı o yolunkidir */
function ilkBelgeYolu(): string {
  try {
    const n = performance.getEntriesByType("navigation")[0];
    if (n?.name) return new URL(n.name).pathname;
  } catch {
    // ölçüm yok
  }
  return "";
}

type Durum = "dokunus" | "hazirlaniyor" | "aciliyor" | "canli" | "duraklatildi" | "yenileniyor" | "hata";
type Son = { tur: "okundu" | "uyari" | "okunamadi"; metin: string; kod: string } | null;

export interface KameraOkutmaProps {
  /** Metinlerin dili (şubenin dili) */
  dil: SubeDili;
  /**
   * Bulunan kodun ham metni (AIM simge kimlikli; kamera.ts › kameraHami): okutma kutusunun işleyicisi sonucu döndürür
   * (ekran reddettiyse `reddedildi` ve cümlesi)
   */
  onKod: (ham: string) => KameraSonucu;
  onKapat: () => void;
  /** Pencere sayfa yeniden yüklendikten sonra açıldı: bir daha yeniden yüklenmez */
  yenilendi: boolean;
}

export default function KameraOkutma({ dil, onKod, onKapat, yenilendi }: KameraOkutmaProps) {
  const m = barkodMetinleri(dil);
  const baslikId = useId();
  const pencere = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const akis = useRef<MediaStream | null>(null);
  const fenerRef = useRef(false);
  const geriCagir = useRef({ onKod, onKapat });
  useEffect(() => {
    geriCagir.current = { onKod, onKapat };
  });

  /** Sayfa kamera için yeniden yüklendi: ses kilitli, kamera bir dokunuşla başlar (dokunuş sesi de açar) */
  const [dokunusBekleniyor, setDokunusBekleniyor] = useState(yenilendi);
  const [durum, setDurum] = useState<Durum>(yenilendi ? "dokunus" : "hazirlaniyor");
  const [hata, setHata] = useState<KameraHatasi | null>(null);
  const [algilayici, setAlgilayici] = useState<KameraAlgilayici | null>(null);
  const [son, setSon] = useState<Son>(null);
  const [fener, setFener] = useState<{ var: boolean; acik: boolean }>({ var: false, acik: false });
  /** "Yeniden dene": kamera ve algılayıcı baştan */
  const [deneme, setDeneme] = useState(0);

  const akisiDurdur = () => {
    for (const t of akis.current?.getTracks() ?? []) t.stop();
    akis.current = null;
    if (video.current) video.current.srcObject = null;
  };

  const kapat = () => {
    akisiDurdur();
    geriCagir.current.onKapat();
  };

  // Pencere: yerel <dialog> üst katmanda; Esc kapatır (onCancel). Bileşen kalkınca ya da sayfa gizli tutulunca (Next
  // önceki sayfayı <Activity> ile gizli saklar: DOM kalır, etkiler temizlenir) pencere kapanır, yoksa açık kalan modal
  // pencere yeni sayfayı tıklanamaz bırakırdı; ardından kutunun durumu da sıfırlanır (geri dönünce kamera açılmaz).
  // React'in geliştirmedeki çift çalıştırması pencereyi hemen yeniden açar: o zaman kapanmış sayılmaz
  useLayoutEffect(() => {
    const el = pencere.current;
    if (!el) return;
    if (!el.open) {
      el.showModal();
      el.focus({ preventScroll: true });
    }
    return () => {
      if (el.open) el.close();
      setTimeout(() => {
        if (!el.open) geriCagir.current.onKapat();
      }, 0);
    };
  }, []);

  useEffect(() => {
    if (dokunusBekleniyor) return;
    let canli = true;
    let zamanlayici: ReturnType<typeof setTimeout> | null = null;
    let tespit: Algilayici | null = null;
    let tur: KameraAlgilayici = "dolgu";
    let mesgul = false;
    let aciliyor = false;
    /** Sekme gizlenince kamera kapandı: görünür olunca yeniden açılır */
    let duraklatildi = false;
    let hataVar = false;
    const susturma = new KameraSusturma();
    const tuval = document.createElement("canvas");
    const cizim = tuval.getContext("2d", { willReadFrequently: true });

    /** Okutmanın sonucu pencerenin sonuç satırında (ekranın uyarısı ve reti de) */
    const sonucuGoster = (r: KameraKesinSonuc) => {
      if (r.tur === "okundu") setSon({ tur: "okundu", metin: m.kameraOkundu, kod: r.okutma.kod });
      else if (r.tur === "uyari") setSon({ tur: "uyari", metin: r.metin, kod: r.kod });
      else if (r.tur === "reddedildi") setSon({ tur: "okunamadi", metin: r.metin, kod: r.kod });
      else if (r.tur === "okunamadi") setSon({ tur: "okunamadi", metin: okunamadiMetni(r.hata.neden, dil), kod: r.hata.kod });
    };

    const hataVer = (h: KameraHatasi) => {
      if (!canli) return;
      hataVar = true;
      akisiDurdur();
      setHata(h);
      setDurum("hata");
    };

    const kur = (ms: number) => {
      if (zamanlayici) clearTimeout(zamanlayici);
      zamanlayici = setTimeout(tara, ms);
    };

    // Tek algılama: bitmeden yenisi başlamaz; sonraki, sürenin uzunluğuna göre (kamera.ts › sonrakiBekleme)
    async function tara() {
      zamanlayici = null;
      const v = video.current;
      if (!canli || !tespit || mesgul || document.hidden || !akis.current) return;
      if (!v || v.readyState < 2 || !v.videoWidth) return kur(100);
      mesgul = true;
      const bas = performance.now();
      let bulunan: BulunanKod[] = [];
      try {
        if (tur === "yerel") bulunan = await tespit.detect(v);
        else if (cizim) {
          const o = kareOlcusu(v.videoWidth, v.videoHeight);
          if (tuval.width !== o.genislik || tuval.height !== o.yukseklik) {
            tuval.width = o.genislik;
            tuval.height = o.yukseklik;
          }
          cizim.drawImage(v, 0, 0, o.genislik, o.yukseklik);
          bulunan = await tespit.detect(cizim.getImageData(0, 0, o.genislik, o.yukseklik));
        }
      } catch {
        // tek karenin hatası (video henüz hazır değil): sonraki kare
        bulunan = [];
      }
      mesgul = false;
      if (!canli || !akis.current) return;
      const simdi = performance.now();
      // ITF'nin yarım okuması (null) sessizce atlanır
      const hamlar = bulunan
        .filter((b) => b.rawValue?.trim())
        .map((b) => kameraHami(b.format, b.rawValue))
        .filter((h): h is string => h !== null);
      for (const ham of susturma.gor(hamlar, simdi)) {
        const r = geriCagir.current.onKod(ham);
        if (r.tur === "bekliyor") void r.sonuc.then((k) => canli && sonucuGoster(k));
        else sonucuGoster(r);
      }
      kur(sonrakiBekleme(simdi - bas));
    }

    async function kamerayiAc() {
      if (!canli || akis.current || aciliyor) return;
      aciliyor = true;
      setDurum("aciliyor");
      let s: MediaStream;
      try {
        s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        aciliyor = false;
        return hataVer(kameraHatasi(e instanceof Error ? e.name : null));
      }
      aciliyor = false;
      // Kapandı, izin istemi açıkken hata çıktı (ör. okuyucu yüklenemedi) ya da sekme gizlendi: akış hemen bırakılır
      // (gizlendiyse dönünce yeniden açılır; hatada hata ve "Yeniden dene" ekranda kalır, kamera ışığı söner)
      if (!canli || hataVar || document.hidden || akis.current) {
        for (const t of s.getTracks()) t.stop();
        if (canli && !hataVar && document.hidden) {
          duraklatildi = true;
          setDurum("duraklatildi");
        }
        return;
      }
      akis.current = s;
      const iz = s.getVideoTracks()[0] ?? null;
      const yetenek = (iz?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
      fenerRef.current = false;
      setFener({ var: Boolean(yetenek.torch), acik: false });
      if (yetenek.focusMode?.includes("continuous")) iz?.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
      const v = video.current;
      if (!v) return;
      v.srcObject = s;
      v.play().catch(() => {});
      const basladi = performance.now();
      const hazir = () => {
        if (!canli || hataVar || akis.current !== s) return;
        if (v.videoWidth && v.readyState >= 2) {
          setDurum("canli");
          kur(0);
          return;
        }
        if (performance.now() - basladi > KAMERA_ACILIS_MS) return hataVer("acilmadi");
        setTimeout(hazir, 100);
      };
      hazir();
    }

    async function basla() {
      const onKosul = kameraOnKosulu({ guvenli: window.isSecureContext, medya: typeof navigator.mediaDevices?.getUserMedia === "function" });
      if (onKosul) return hataVer(onKosul);
      const yerel = yerelSinif();
      const yerelBicimler = yerel ? await yerel.getSupportedFormats().catch(() => [] as readonly string[]) : null;
      tur = algilayiciSec(yerelBicimler);
      const yol = kameraYolu({ algilayici: tur, belgedeWasmIzni: wasmYoluMu(ilkBelgeYolu()), yenilendi });
      if (!canli) return;
      if (yol === "yenile") {
        // Belgenin güvenlik başlığı WebAssembly'ye izin vermiyor (sayfaya yumuşak geçişle gelindi): başlığı bu sayfanınki
        // olan yeni belge; kamera yüklenince kendiliğinden açılır
        setDurum("yenileniyor");
        try {
          sessionStorage.setItem(KAMERA_YENILE_ANAHTARI, location.pathname);
        } catch {
          // depo kapalı: yeniden yüklenince düğmeye yeniden basılır
        }
        location.reload();
        return;
      }
      setAlgilayici(tur);
      // Kamera ve algılayıcı birlikte hazırlanır (izin istemi açıkken WebAssembly iner)
      const algilayiciHazir = (async () => {
        if (yol === "yerel" && yerel && yerelBicimler) return new yerel({ formats: yerelBicimleri(yerelBicimler) });
        const Dolgu = await dolguYukle();
        return new Dolgu({ formats: [...KAMERA_BICIMLERI] });
      })();
      void kamerayiAc();
      try {
        tespit = await algilayiciHazir;
      } catch {
        return hataVer("yuklenemedi");
      }
      if (canli && akis.current) kur(0);
    }

    // Sekme gizlenince kamera kapanır (pil; ışık söner), dönünce yeniden açılır
    const gorunurluk = () => {
      if (hataVar || !canli) return;
      if (document.hidden) {
        if (zamanlayici) clearTimeout(zamanlayici);
        zamanlayici = null;
        akisiDurdur();
        duraklatildi = true;
        setDurum("duraklatildi");
      } else if (duraklatildi) {
        duraklatildi = false;
        void kamerayiAc();
      }
    };

    document.addEventListener("visibilitychange", gorunurluk);
    void basla();
    return () => {
      canli = false;
      document.removeEventListener("visibilitychange", gorunurluk);
      if (zamanlayici) clearTimeout(zamanlayici);
      akisiDurdur();
      tuval.width = 0;
      tuval.height = 0;
    };
    // Açılışta (yeniden yüklenen sayfada dokunuştan sonra) ve "Yeniden dene"de; geri çağrılar ref'le
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deneme, dokunusBekleniyor]);

  async function fenerDegistir() {
    const iz = akis.current?.getVideoTracks()[0];
    if (!iz) return;
    const acik = !fenerRef.current;
    try {
      await iz.applyConstraints({ advanced: [{ torch: acik } as MediaTrackConstraintSet] });
      fenerRef.current = acik;
      setFener((f) => ({ ...f, acik }));
    } catch {
      setFener({ var: false, acik: false });
    }
  }

  const durumMetni =
    durum === "dokunus"
      ? m.kameraDokunun
      : durum === "hata" && hata
      ? kameraHataMetni(hata, dil)
      : durum === "yenileniyor"
        ? m.kameraYenileniyor
        : durum === "duraklatildi"
          ? m.kameraDuraklatildi
          : durum === "canli"
            ? m.kameraAriyor
            : m.kameraAciliyor;

  return (
    <dialog
      ref={pencere}
      tabIndex={-1}
      lang={dil}
      aria-labelledby={baslikId}
      data-kamera-penceresi=""
      data-durum={durum}
      data-algilayici={algilayici ?? ""}
      data-hata={hata ?? ""}
      onCancel={(e) => {
        e.preventDefault();
        kapat();
      }}
      onPointerDown={sesiHazirla}
      className="fixed inset-0 m-0 hidden h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-black p-0 text-white outline-none backdrop:bg-black open:flex"
    >
      <header className="flex items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <button type="button" onClick={kapat} aria-label={m.kameraKapat} title={m.kameraKapat} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-white/90 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none">
          <X size={22} aria-hidden="true" />
        </button>
        <h2 id={baslikId} className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold tracking-tight">
          {m.kameraAc}
        </h2>
        {fener.var && durum === "canli" ? (
          <button
            type="button"
            onClick={() => void fenerDegistir()}
            aria-pressed={fener.acik}
            aria-label={fener.acik ? m.kameraFenerKapat : m.kameraFenerAc}
            title={fener.acik ? m.kameraFenerKapat : m.kameraFenerAc}
            className={cn("grid size-11 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none", fener.acik ? "bg-[#c0f21e] text-black" : "text-white/90 hover:bg-white/10")}
          >
            {fener.acik ? <Flashlight size={20} aria-hidden="true" /> : <FlashlightOff size={20} aria-hidden="true" />}
          </button>
        ) : (
          <span className="size-11 shrink-0" aria-hidden="true" />
        )}
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <video ref={video} playsInline muted autoPlay aria-label={m.kameraGoruntu} className="absolute inset-0 size-full object-cover" />
        {durum === "canli" ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="aspect-[2/1] w-[min(80%,420px)] rounded-2xl shadow-[0_0_0_9999px_rgb(0_0_0/0.35)] ring-2 ring-[#c0f21e]/90" />
          </div>
        ) : null}
        <div className="absolute inset-0 grid place-items-center p-6">
          {durum === "hata" ? (
            <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
              <TriangleAlert size={28} className="text-[#ffb020]" aria-hidden="true" />
              <p className="text-[15px] leading-6">{durumMetni}</p>
              {hata !== "guvensiz" && hata !== "desteklenmiyor" ? (
                <button
                  type="button"
                  onClick={() => {
                    setHata(null);
                    setDurum("hazirlaniyor");
                    setDeneme((d) => d + 1);
                  }}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-black hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  {m.kameraYeniden}
                </button>
              ) : null}
            </div>
          ) : durum === "dokunus" ? (
            <div className="flex max-w-sm flex-col items-center gap-4 text-center">
              <p className="text-[15px] leading-6">{durumMetni}</p>
              <button
                type="button"
                data-kamera-baslat=""
                onClick={() => {
                  // Tıklama kullanıcı hareketi: ses burada açılır (pencerenin onPointerDown'u da açar; klavyeyle Enter için)
                  sesiHazirla();
                  setDurum("hazirlaniyor");
                  setDokunusBekleniyor(false);
                }}
                className="flex min-h-12 cursor-pointer items-center gap-2 rounded-full bg-[#c0f21e] px-6 text-[15px] font-semibold text-black hover:bg-[#c0f21e]/90 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
              >
                <Camera size={18} aria-hidden="true" />
                {m.kameraBaslat}
              </button>
            </div>
          ) : durum !== "canli" ? (
            <p className="flex items-center gap-2 text-sm text-white/80">
              {durum === "duraklatildi" ? null : <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
              {durumMetni}
            </p>
          ) : null}
        </div>
        {durum === "canli" ? (
          <p className="absolute inset-x-4 bottom-3 mx-auto w-fit max-w-full rounded-full bg-black/60 px-3.5 py-1.5 text-center text-[13px] leading-5 font-medium backdrop-blur">{durumMetni}</p>
        ) : null}
      </div>

      <footer className="flex flex-col items-center gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p aria-live="polite" data-kamera-son={son?.tur ?? ""} data-kamera-kod={son?.kod ?? ""} className={cn("flex min-h-6 max-w-full items-center gap-2 text-sm", son && son.tur !== "okundu" ? "text-[#ff8a80]" : "text-white/90")}>
          {son ? (
            <>
              {son.tur === "okundu" ? <Check size={16} className="shrink-0 text-[#c0f21e]" aria-hidden="true" /> : <TriangleAlert size={16} className="shrink-0" aria-hidden="true" />}
              <span className="min-w-0 break-all">{son.tur === "okundu" ? `${son.metin}: ${son.kod}` : son.metin}</span>
            </>
          ) : null}
        </p>
        <button type="button" onClick={kapat} className="h-12 w-full max-w-xs cursor-pointer rounded-full bg-white/15 text-[15px] font-medium text-white hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none">
          {m.kameraKapat}
        </button>
      </footer>
    </dialog>
  );
}
