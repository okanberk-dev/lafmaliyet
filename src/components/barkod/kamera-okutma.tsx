"use client";

import { Camera, Check, ChevronDown, Flashlight, FlashlightOff, LoaderCircle, Pause, Play, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useWakeLock } from "@/components/panel/live/wake-lock";
import {
  algilayiciSec,
  bantKirpimi,
  bantSecimi,
  izKisitlari,
  KAMERA_ACILIS_MS,
  KAMERA_BANT,
  KAMERA_BICIMLERI,
  KAMERA_BOSTA_MS,
  KAMERA_KARE_UZUN_KENAR,
  KAMERA_PARLAMA_MS,
  KAMERA_YEREL_UZUN_KENAR,
  kameraHami,
  kameraHatasi,
  kameraOnKosulu,
  KameraSusturma,
  kameraYolu,
  kareOlcusu,
  sonrakiBekleme,
  yakinlikAdimlari,
  yerelBicimleri,
  type KameraAlgilayici,
  type KameraHatasi,
  type KameraKesinSonuc,
  type KameraSonucu,
} from "@/lib/barkod/kamera";
import { KAMERA_YENILE_ANAHTARI, kameraYeri } from "@/lib/barkod/kamera-anahtar";
import { barkodMetinleri, kameraHataMetni, okunamadiMetni } from "@/lib/barkod/metin";
import type { OkutmaEylemi } from "@/lib/barkod/yanit";
import { wasmYoluMu } from "@/lib/csp";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { sesiHazirla } from "./geri-bildirim";
import { KameraListesi } from "./kamera-listesi";
import { kameraTercihi, kameraTercihiniYaz } from "./kamera-tercihi";
import { KameraTuslari } from "./kamera-tuslari";

/*
 * Kamerayla okutma penceresi (KP-47b; docs/BARKOD.md › Kamerayla okutma). Kamera düğmesi (kamera-dugmesi.tsx) açar; bu
 * modül yalnız o an yüklenir (React.lazy), çoklu doldurucu ve WebAssembly'si de yalnız gerekirse (dinamik import). Arka
 * kamera (`facingMode: environment`) açılır, görüntüde EAN-13, EAN-8, UPC-A, UPC-E, Code 128 ve ITF aranır. Bulunan kod
 * okutma kutusunun ya da düğmenin işleyicisine verilir (`onKod`): klavye gibi okuyucunun ve elle girişin okutmasıyla aynı
 * sağlama, susturma, ses, titreşim ve ekran geri çağrısı. Ekranın yanıtı (kabul, uyarı, ret; yanit.ts) pencerenin sonuç
 * satırında görünür. Kod görüş alanında kaldıkça bir kez sayılır (kamera.ts › KameraSusturma). Kapat, ✕, Esc ve Android'in
 * geri hareketi kapatır (tuş takımı açıksa önce onu).
 *
 * Görünüm (`gorunum`): `surekli` (belgeler: pencere okutmadan sonra açık kalır; ekran listeyi verirse kamera üstte, liste
 * altta, yatay ve genişte yan yana) ya da `tek` (Ürün bul, Ürünler, ürün formu: kabul ya da uyarıda pencere kapanır, retde
 * okutma "Yeniden okut"a kadar durur). Liste ve adetler ekranın durumudur; pencere yalnız çizer, adet değişikliğini ekrana
 * verir (`onAdet`). Görünüm algılama etkisinin bağımlılığı değildir (ref'le okunur): yeni satır kamerayı yeniden açmaz.
 *
 * Okuma bandı: yalnız ekrandaki parlak çerçevenin içi algılayıcıya verilir (kamera.ts › bantKirpimi; her karede ölçülür,
 * yerleşim ve dönüş değişebilir); karede birden çok kod varsa ortaya en yakını, bantta duran öbürleri sayıldılarsa
 * susturulmuş kalır. Bant henüz çizilmediyse (pencere canlıya geçmedi) algılama beklenir; ölçü alınamazsa bütün kare.
 * Duraklat (görüntü açık, okutma durur), tuş takımı, ekranın seçimi (deponun bölümü) ve araması döngüyü bekletir; bekletme sürerken biten
 * algılamanın karesi atılır. Sürünce susturma silinmez, o an çerçevede duran etiket yeniden sayılmaz; yalnız tek
 * seferlikteki "Yeniden okut" reddedilen kodu susturmadan çıkarır (çerçevede duruyorsa hemen yeniden okunur). Pencere
 * kapanınca ekranın sürmekte olan aramasından vazgeçilir. Fener ve yakınlaştırma yalnız kamera destekliyorsa; odakla
 * birlikte tek kısıt kümesinde (kamera.ts › izKisitlari), akış yeniden açılınca yeniden uygulanır. Kamera açıkken ekran
 * kararmaz (Screen Wake Lock); KAMERA_BOSTA_MS okutma ve dokunuş olmazsa kamera kapanır, kilit bırakılır, Sürdür yeniden
 * açar. Kamera kendiliğinden kapanırsa (telefon araması) "durdu" hatası, yeniden denenir.
 *
 * Algılayıcı: tarayıcının kendi BarcodeDetector'ı (Android Chrome, macOS) varsa o; yoksa `barcode-detector` paketi
 * (zxing-wasm). WebAssembly panelin kendi kökeninden (public/barkod/, sürümlü ad; CDN yok) iner ve yalnız mağazanın kamera
 * sayfalarının güvenlik başlığı derlemesine izin verir (src/lib/csp.ts › WASM_YOLLARI). Sayfaya panelin başka bir
 * yerinden geçildiyse belgenin başlığı ilk yüklenen sayfanınkidir: sayfa yeniden yüklenir, pencere kendiliğinden açılır
 * (kamera-dugmesi.tsx, KAMERA_YENILE_ANAHTARI); `yenileme.onay` verilmişse (ürün formu) önce sorulur. Yeniden yüklenen
 * sayfada ses kilitlidir (tarayıcı sesi ancak dokunuşla açar; iPhone'da titreşim de yok): pencere "Kamerayı başlat"
 * dokunuşunu bekler, dokunuş sesi ve kamerayı birlikte açar. Cihazın "Bu cihazda kamerayla okut" seçeneğiyle dokunuşsuz
 * açılan pencere de ses kilitliyse (`dokunusla`) aynı dokunuşu bekler. Seçenek kutusu (kamera-tercihi.ts) yalnız seçeneğe
 * uyan okutma ekranlarının penceresinde (`tercih`), listenin sonunda; listesiz pencerede alt çubuğun üstünde.
 *
 * Pil ve ısı: aynı anda tek algılama, saniyede en çok ~10 kare (yavaş cihazda daha seyrek); kare bantla kesilip küçültülerek
 * tek bir tuvalden verilir. Kamera akışı kapanınca, boşta kalınca, sekme gizlenince (dönünce yeniden açılır) ve bileşen
 * kalkınca durur (izler `stop()`).
 */

interface BulunanKod {
  rawValue: string;
  format: string;
  boundingBox?: { x: number; y: number; width: number; height: number };
}
interface Algilayici {
  detect(kaynak: HTMLVideoElement | HTMLCanvasElement | ImageData): Promise<BulunanKod[]>;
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

/**
 * Pencerenin durumu (`data-durum`). `canli`: akış açık, okutuluyor; `bekletildi`: akış açık, okutma durdu (Duraklat, tuş
 * takımı ya da tek seferlikte ret); `araniyor`: akış açık, ekran ürünü arıyor; `bosta`: uzun süre okutma olmadı, akış
 * kapandı; `duraklatildi`: sekme gizli; `onay`: sayfanın yenilenmesine onay bekleniyor
 */
type Durum = "dokunus" | "hazirlaniyor" | "aciliyor" | "canli" | "bekletildi" | "araniyor" | "bosta" | "duraklatildi" | "yenileniyor" | "onay" | "hata";
type Son = { tur: "okundu" | "uyari" | "okunamadi"; metin: string; kod: string; eylemler?: readonly OkutmaEylemi[] } | null;
/** Döngüyü bekleten nedenler */
type Bekleme = { kullanici: boolean; tuslar: boolean; arama: boolean; ret: boolean; secim: boolean };
/** Kamera izinin kısıtları: tanımsız fener ve null yakınlık kamerada yok demek */
type Kisitlar = { odak: boolean; fener?: boolean; yakinlik: number | null };

const BEKLEMESIZ: Bekleme = { kullanici: false, tuslar: false, arama: false, ret: false, secim: false };

/** Pencerenin listesinin bir satırı (ekran çizer; okutma-listesi.ts) */
export interface KameraSatiri {
  /** Satırın kalıcı anahtarı (en eski okutmasının kimliği) */
  anahtar: string;
  ad: string;
  ayrinti?: string;
  /** Okutulduğu yer (deponun bölümü): kendi satırında, kesilmeden */
  yer?: string;
  /** 0: geri alındı */
  adet: number;
  /** Ekranın dilinde hazır ("Toplam 12") */
  toplam?: string;
  isaret?: "bekliyor" | "bilinmeyen" | "arsiv";
  isaretMetni?: string;
  duzenlenebilir: boolean;
}

/** Pencerenin görünümü: sürekli (belgeler) ya da tek seferlik okutma; liste ve satırlar ekrandan */
export interface KameraGorunumu {
  kip: "surekli" | "tek";
  /** En yeni önde; yoksa liste yok */
  satirlar?: readonly KameraSatiri[];
  /** "14 farklı ürün · 52 adet" */
  durumSatiri?: string;
  /** "3 okutma gönderilmeyi bekliyor" ya da çevrimdışı cümlesi */
  uyariSatiri?: string;
  onAdet?: (anahtar: string, hedef: number) => void;
  /** Tuş takımının sınırı (varsayılan 100 000) */
  adetEnCok?: number;
  /**
   * Listenin üstünde her zaman görünen seçim (deponun bölümü; docs/MAGAZA-STOK.md › Depo bölümleri): düğme `liste`yi açar, açıkken
   * okutma durur. Yoksa hiçbir şey çizilmez
   */
  secim?: { etiket: string; secili: string; baslik: string; kapat: string; liste: (kapat: () => void) => ReactNode };
}

/** Ekranın seçim listesi, pencereyi kapatma işiyle */
function SecimListesi({ liste, onKapat }: { liste: (kapat: () => void) => ReactNode; onKapat: () => void }) {
  return liste(onKapat);
}

export interface KameraOkutmaProps {
  /** Metinlerin dili (şubenin dili) */
  dil: SubeDili;
  /**
   * Bulunan kodun ham metni (AIM simge kimlikli; kamera.ts › kameraHami): okutma kutusunun ya da düğmenin işleyicisi
   * sonucu döndürür (ekranın yanıtıyla; ekran ararken `bekliyor`)
   */
  onKod: (ham: string) => KameraSonucu;
  onKapat: () => void;
  /** Pencere sayfa yeniden yüklendikten sonra açıldı: bir daha yeniden yüklenmez */
  yenilendi: boolean;
  /** Cihazın seçeneğiyle kullanıcı hareketi olmadan açıldı ve ses kilitli: kamera bir dokunuşla başlar */
  dokunusla?: boolean;
  /** "Bu cihazda kamerayla okut" kutusu görünsün (seçeneğe uyan okutma ekranları) */
  tercih?: boolean;
  /** Yeniden yükleme gerekirse önce sorulsun (`onay`); `once` yüklemeden hemen önce (ekran taslağını saklar) */
  yenileme?: { onay: boolean; once?: () => void };
  /** Kamera sayfanın bir penceresinde: yeniden yüklenince ekranınki değil bu kamera açılır (kamera-anahtar.ts) */
  yer?: string;
  /** Varsayılan: sürekli, listesiz */
  gorunum?: KameraGorunumu;
}

/** Boşta kapanma süresi: tarayıcı denemesi pencere açılırken `window.__kameraBostaMs` ile kısaltabilir */
function bostaSuresi(): number {
  const t = (globalThis as { __kameraBostaMs?: unknown }).__kameraBostaMs;
  return typeof t === "number" && t > 0 ? t : KAMERA_BOSTA_MS;
}

export default function KameraOkutma({ dil, onKod, onKapat, yenilendi, dokunusla = false, tercih = false, yenileme, yer, gorunum }: KameraOkutmaProps) {
  const m = barkodMetinleri(dil);
  const baslikId = useId();
  const pencere = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const bant = useRef<HTMLDivElement>(null);
  const akis = useRef<MediaStream | null>(null);
  const kisitlar = useRef<Kisitlar>({ odak: false, yakinlik: null });
  const geriCagir = useRef({ onKod, onKapat, gorunum, yenileme });
  useEffect(() => {
    geriCagir.current = { onKod, onKapat, gorunum, yenileme };
  });

  /**
   * Sayfa kamera için yeniden yüklendi ya da pencere cihazın seçeneğiyle dokunuşsuz açıldı: ses kilitli, kamera bir
   * dokunuşla başlar (dokunuş sesi de açar)
   */
  const [dokunusBekleniyor, setDokunusBekleniyor] = useState(yenilendi || dokunusla);
  const [durum, setDurum] = useState<Durum>(yenilendi || dokunusla ? "dokunus" : "hazirlaniyor");
  /** "Bu cihazda kamerayla okut": kutu depodaki değeri gösterir (depo yazmazsa kapalı kalır) */
  const [tercihAcik, setTercihAcik] = useState(kameraTercihi);
  const [hata, setHata] = useState<KameraHatasi | null>(null);
  const [algilayici, setAlgilayici] = useState<KameraAlgilayici | null>(null);
  const [son, setSon] = useState<Son>(null);
  /** Kameranın yetenekleri: fener ve yakınlaştırmanın adımları */
  const [yetenek, setYetenek] = useState<{ fener: boolean; adimlar: number[] }>({ fener: false, adimlar: [] });
  const [kisit, setKisit] = useState<Kisitlar>({ odak: false, yakinlik: null });
  /** Okutmadan sonra çerçevenin rengi (KAMERA_PARLAMA_MS) */
  const [parlama, setParlama] = useState<"basari" | "hata" | null>(null);
  /** Açık tuş takımının satırı */
  const [tuslar, setTuslar] = useState<{ anahtar: string; ad: string; adet: number } | null>(null);
  /** Ekranın seçimi (`gorunum.secim`) açık */
  const [secimAcik, setSecimAcik] = useState(false);
  const secimDugmesi = useRef<HTMLButtonElement>(null);
  const secimPenceresi = useRef<HTMLDivElement>(null);
  /** Adet değişikliğinin ekran okuyucusuna duyurusu (okutmada sonuç satırı duyurulur) */
  const [duyuru, setDuyuru] = useState<string | null>(null);
  const [bostaMs] = useState(bostaSuresi);
  /** "Yeniden dene": kamera ve algılayıcı baştan */
  const [deneme, setDeneme] = useState(0);

  /** Döngü bekliyor mu (Duraklat, tuş takımı, ekranın araması, tek seferlikte ret): algılama etkisi okur */
  const bekleme = useRef(false);
  const beklemeNedeni = useRef<Bekleme>(BEKLEMESIZ);
  const [bekle, setBekle] = useState<Bekleme>(BEKLEMESIZ);
  /**
   * Algılama etkisinin içinden verilenler: döngüyü sürdür, kamerayı yeniden aç (boştan), boşta süresini yenile, "Yeniden
   * okut"ta reddedilen kodu susturmadan çıkar
   */
  const denetim = useRef<{ surdur: () => void; ac: () => void; etkinlik: () => void; yeniden: () => void } | null>(null);
  const parlamaZamani = useRef<ReturnType<typeof setTimeout> | null>(null);

  const bekletmeyiDegistir = useCallback((d: Partial<Bekleme>) => {
    const yeni = { ...beklemeNedeni.current, ...d };
    const onceki = bekleme.current;
    beklemeNedeni.current = yeni;
    bekleme.current = yeni.kullanici || yeni.tuslar || yeni.arama || yeni.ret || yeni.secim;
    setBekle(yeni);
    if (onceki && !bekleme.current) denetim.current?.surdur();
  }, []);

  const parla = useCallback((tur: "basari" | "hata") => {
    if (parlamaZamani.current) clearTimeout(parlamaZamani.current);
    setParlama(tur);
    parlamaZamani.current = setTimeout(() => setParlama(null), KAMERA_PARLAMA_MS);
  }, []);
  useEffect(
    () => () => {
      if (parlamaZamani.current) clearTimeout(parlamaZamani.current);
    },
    [],
  );

  const akisiDurdur = () => {
    for (const t of akis.current?.getTracks() ?? []) t.stop();
    akis.current = null;
    if (video.current) video.current.srcObject = null;
  };

  /** Pencere bizim elimizle kapandı (kendiliğinden kapanışı ayırmak için) */
  const kapandi = useRef(false);

  const kapat = () => {
    akisiDurdur();
    kapandi.current = true;
    geriCagir.current.onKapat();
  };

  /** Belgenin güvenlik başlığı WebAssembly'ye izin vermiyor: başlığı bu sayfanınki olan yeni belge; kamera kendiliğinden açılır */
  const sayfayiYenile = () => {
    setDurum("yenileniyor");
    try {
      sessionStorage.setItem(KAMERA_YENILE_ANAHTARI, kameraYeri(location.pathname, yer));
    } catch {
      // depo kapalı: yeniden yüklenince düğmeye yeniden basılır
    }
    location.reload();
  };

  /** Akış açıldı: kameranın yetenekleri; odak, fener ve yakınlık tek kümede (önceki değerler yeniden uygulanır) */
  const kisitlariKur = (iz: MediaStreamTrack) => {
    const yt = (iz.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[]; zoom?: { min?: number; max?: number } };
    const adimlar = yakinlikAdimlari(yt.zoom);
    const once = kisitlar.current;
    const yeni: Kisitlar = {
      odak: Boolean(yt.focusMode?.includes("continuous")),
      fener: yt.torch ? (once.fener ?? false) : undefined,
      yakinlik: adimlar.length ? (once.yakinlik !== null && adimlar.includes(once.yakinlik) ? once.yakinlik : adimlar[0]) : null,
    };
    kisitlar.current = yeni;
    setYetenek({ fener: Boolean(yt.torch), adimlar });
    setKisit(yeni);
    if (yeni.odak || yeni.fener !== undefined || yeni.yakinlik !== null) iz.applyConstraints(izKisitlari(yeni)).catch(() => {});
  };

  // Pencere: yerel <dialog> üst katmanda; Esc kapatır (onCancel). Bileşen kalkınca ya da sayfa gizli tutulunca (Next
  // önceki sayfayı <Activity> ile gizli saklar: DOM kalır, etkiler temizlenir) pencere kapanır, yoksa açık kalan modal
  // pencere yeni sayfayı tıklanamaz bırakırdı; ardından kutunun durumu da sıfırlanır (geri dönünce kamera açılmaz).
  // React'in geliştirmedeki çift çalıştırması pencereyi hemen yeniden açar: o zaman kapanmış sayılmaz
  useLayoutEffect(() => {
    const el = pencere.current;
    if (!el) return;
    if (!el.open) {
      kapandi.current = false;
      el.showModal();
      el.focus({ preventScroll: true });
    }
    return () => {
      if (el.open) {
        kapandi.current = true;
        el.close();
      }
      setTimeout(() => {
        if (!el.open) geriCagir.current.onKapat();
      }, 0);
    };
  }, []);

  useEffect(() => {
    if (dokunusBekleniyor) return;
    let canli = true;
    let zamanlayici: ReturnType<typeof setTimeout> | null = null;
    let bostaZamani: ReturnType<typeof setTimeout> | null = null;
    let tespit: Algilayici | null = null;
    let tur: KameraAlgilayici = "dolgu";
    let mesgul = false;
    let aciliyor = false;
    /** Sekme gizlenince kamera kapandı: görünür olunca yeniden açılır */
    let duraklatildi = false;
    /** Uzun süre okutma olmadı, kamera kapandı: Sürdür açar (sekmenin görünürlüğü açmaz) */
    let bosta = false;
    let hataVar = false;
    const susturma = new KameraSusturma();
    /** Ekranın sürmekte olan araması (pencere kapanınca vazgeçilir: geç gelen yanıt sayfayı değiştirmez) */
    let bekleyen: { vazgec: () => void } | null = null;
    /** Tek seferlikte reddedilen kodun ham metni: "Yeniden okut" onu susturmadan çıkarır (çerçevede duruyorsa yeniden okunur) */
    let retHam: string | null = null;
    const tuval = document.createElement("canvas");
    const cizim = tuval.getContext("2d", { willReadFrequently: true });

    const tuvaliOlcule = (o: { genislik: number; yukseklik: number }) => {
      if (tuval.width !== o.genislik || tuval.height !== o.yukseklik) {
        tuval.width = o.genislik;
        tuval.height = o.yukseklik;
      }
    };

    const bostaDur = () => {
      if (bostaZamani) clearTimeout(bostaZamani);
      bostaZamani = null;
    };
    /** Boşta süresi baştan (okutma, dokunuş, tuş) */
    const bostaKur = () => {
      bostaDur();
      bostaZamani = setTimeout(bostaOl, bostaMs);
    };
    const bostaOl = () => {
      bostaZamani = null;
      if (!canli || hataVar || !akis.current) return;
      if (zamanlayici) clearTimeout(zamanlayici);
      zamanlayici = null;
      akisiDurdur();
      bosta = true;
      setDurum("bosta");
    };

    /**
     * Okutmanın sonucu pencerenin sonuç satırında (ekranın uyarısı ve reti de). Tek seferlikte kabul ve uyarı pencereyi
     * kapatır (yazıldı ya da bulundu), ret ve okunamayan okutmayı "Yeniden okut"a kadar durdurur
     */
    const sonucuIsle = (r: KameraKesinSonuc, aramadan: boolean, ham: string) => {
      const kip = geriCagir.current.gorunum?.kip ?? "surekli";
      let dur = false;
      if (r.tur === "okundu") {
        setSon({ tur: "okundu", metin: r.ad ?? r.okutma.kod, kod: r.okutma.kod });
        parla("basari");
      } else if (r.tur === "uyari") {
        setSon({ tur: "uyari", metin: r.metin, kod: r.kod });
        parla("hata");
      } else if (r.tur === "reddedildi") {
        setSon({ tur: "okunamadi", metin: r.metin, kod: r.kod, ...(r.eylemler?.length ? { eylemler: r.eylemler } : {}) });
        parla("hata");
        dur = kip === "tek";
      } else if (r.tur === "okunamadi") {
        setSon({ tur: "okunamadi", metin: okunamadiMetni(r.hata.neden, dil), kod: r.hata.kod });
        parla("hata");
        dur = kip === "tek";
      }
      if (dur) retHam = ham;
      if (r.tur !== "susturuldu") {
        setDuyuru(null);
        bostaKur();
        if (kip === "tek" && (r.tur === "okundu" || r.tur === "uyari")) return kapat();
      }
      if (aramadan || dur) bekletmeyiDegistir({ arama: false, ...(dur ? { ret: true } : {}) });
    };

    const hataVer = (h: KameraHatasi) => {
      if (!canli) return;
      hataVar = true;
      bostaDur();
      akisiDurdur();
      setHata(h);
      setDurum("hata");
    };

    const kur = (ms: number) => {
      if (zamanlayici) clearTimeout(zamanlayici);
      zamanlayici = setTimeout(tara, ms);
    };

    // Tek algılama: bitmeden yenisi başlamaz; sonraki, sürenin uzunluğuna göre (kamera.ts › sonrakiBekleme). Döngü
    // beklerken (Duraklat, tuş takımı, arama) yeni algılama başlamaz; bekleme bitince `surdur` yeniden kurar
    async function tara() {
      zamanlayici = null;
      const v = video.current;
      const b = bant.current;
      if (!canli || !tespit || mesgul || bekleme.current || document.hidden || !akis.current) return;
      // Görüntü ya da okuma bandı henüz yok (pencere canlıya geçmedi; algılayıcı görüntüden önce hazır olabilir):
      // bütün kare okunmaz, beklenir
      if (!v || v.readyState < 2 || !v.videoWidth || !b) return kur(100);
      mesgul = true;
      const bas = performance.now();
      let bulunan: BulunanKod[] = [];
      /** Algılayıcıya verilen görüntünün ölçüsü: bantta kod seçimi bunun ortasına göre */
      let olcu = { genislik: v.videoWidth, yukseklik: v.videoHeight };
      try {
        // Okuma bandı: ekrandaki çerçevenin videodaki karşılığı her karede (yerleşim ve dönüş değişebilir)
        const vk = v.getBoundingClientRect();
        const bk = b.getBoundingClientRect();
        const kirpim = bantKirpimi({
          kutu: { genislik: vk.width, yukseklik: vk.height },
          video: { genislik: v.videoWidth, yukseklik: v.videoHeight },
          bant: { x: bk.left - vk.left, y: bk.top - vk.top, genislik: bk.width, yukseklik: bk.height },
        });
        if (cizim && kirpim) {
          const o = kareOlcusu(kirpim.genislik, kirpim.yukseklik, tur === "yerel" ? KAMERA_YEREL_UZUN_KENAR : KAMERA_KARE_UZUN_KENAR);
          tuvaliOlcule(o);
          cizim.drawImage(v, kirpim.x, kirpim.y, kirpim.genislik, kirpim.yukseklik, 0, 0, o.genislik, o.yukseklik);
          bulunan = await (tur === "yerel" ? tespit.detect(tuval) : tespit.detect(cizim.getImageData(0, 0, o.genislik, o.yukseklik)));
          olcu = o;
        } else if (tur === "yerel") {
          // Bant ölçülemedi: bütün kare
          bulunan = await tespit.detect(v);
        } else if (cizim) {
          const o = kareOlcusu(v.videoWidth, v.videoHeight);
          tuvaliOlcule(o);
          cizim.drawImage(v, 0, 0, o.genislik, o.yukseklik);
          bulunan = await tespit.detect(cizim.getImageData(0, 0, o.genislik, o.yukseklik));
          olcu = o;
        }
      } catch {
        // tek karenin hatası (video henüz hazır değil): sonraki kare
        bulunan = [];
      }
      mesgul = false;
      if (!canli || !akis.current) return;
      // Algılama sürerken döngü bekletildi (Duraklat, tuş takımı): kare atılır, kod görülmüş sayılmaz (sürünce okunur;
      // sayılmış etiket bekletmede kare taranmadığı için yine susturulur)
      if (bekleme.current) return;
      const simdi = performance.now();
      // ITF'nin yarım okuması (null) sessizce atlanır; karede birden çok kod varsa bandın ortasına en yakını
      const adaylar: { ham: string; merkez: { x: number; y: number } | null }[] = [];
      for (const b of bulunan) {
        const ham = b.rawValue?.trim() ? kameraHami(b.format, b.rawValue) : null;
        const k = b.boundingBox;
        if (ham !== null) adaylar.push({ ham, merkez: k ? { x: k.x + k.width / 2, y: k.y + k.height / 2 } : null });
      }
      const secilen = bantSecimi(adaylar, olcu);
      // Boş kare de sayılır (susturmanın kare sayısı). Yalnız ortaya en yakın kod okunur; bantta duran öbür kodların
      // susturması sürer (sayıldılarsa: el kayıp öbürü bir süre ortaya geçince yeniden sayılmasınlar)
      const yeniler = susturma.gor(secilen ? [secilen.ham] : [], simdi, adaylar.map((a) => a.ham));
      for (const ham of yeniler) {
        const r = geriCagir.current.onKod(ham);
        if (r.tur === "bekliyor") {
          // Ekran ürünü arıyor: okutma yanıt gelene kadar durur
          bekleyen = r;
          bekletmeyiDegistir({ arama: true });
          void r.sonuc.then((k) => {
            if (bekleyen === r) bekleyen = null;
            if (canli) sonucuIsle(k, true, ham);
          });
        } else sonucuIsle(r, false, ham);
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
      if (iz) {
        // Kamerayı başka biri aldı ya da telefon araması: akış kendiliğinden bitti (bizim stop() çağrımız bu olayı vermez)
        iz.addEventListener("ended", () => {
          if (akis.current === s) hataVer("durdu");
        });
        kisitlariKur(iz);
      }
      const v = video.current;
      if (!v) return;
      v.srcObject = s;
      v.play().catch(() => {});
      const basladi = performance.now();
      const hazir = () => {
        if (!canli || hataVar || akis.current !== s) return;
        if (v.videoWidth && v.readyState >= 2) {
          setDurum("canli");
          bostaKur();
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
        // Ekran önce sorulmasını istedi (ürün formu: yazılanlar): "Yenile ve aç" ya da "Vazgeç"
        if (geriCagir.current.yenileme?.onay) return setDurum("onay");
        return sayfayiYenile();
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

    // Sekme gizlenince kamera kapanır (pil; ışık söner), dönünce yeniden açılır; boştaysa Sürdür'ü bekler
    const gorunurluk = () => {
      if (hataVar || !canli || bosta) return;
      if (document.hidden) {
        if (zamanlayici) clearTimeout(zamanlayici);
        zamanlayici = null;
        bostaDur();
        akisiDurdur();
        duraklatildi = true;
        setDurum("duraklatildi");
      } else if (duraklatildi) {
        duraklatildi = false;
        void kamerayiAc();
      }
    };

    denetim.current = {
      surdur: () => {
        if (canli && akis.current && !bekleme.current) kur(0);
      },
      ac: () => {
        if (!canli || hataVar || !bosta) return;
        bosta = false;
        void kamerayiAc();
      },
      etkinlik: () => {
        if (canli && akis.current) bostaKur();
      },
      yeniden: () => {
        if (retHam !== null) susturma.unut(retHam);
        retHam = null;
      },
    };
    document.addEventListener("visibilitychange", gorunurluk);
    void basla();
    return () => {
      canli = false;
      denetim.current = null;
      // Ekran hâlâ arıyorsa vazgeçilir: geç gelen yanıt ürünü açmaz, ses çalmaz
      bekleyen?.vazgec();
      bekleyen = null;
      document.removeEventListener("visibilitychange", gorunurluk);
      if (zamanlayici) clearTimeout(zamanlayici);
      bostaDur();
      akisiDurdur();
      tuval.width = 0;
      tuval.height = 0;
    };
    // Açılışta (yeniden yüklenen sayfada dokunuştan sonra) ve "Yeniden dene"de; geri çağrılar ve görünüm ref'le
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deneme, dokunusBekleniyor]);

  /** Görünen durum: akış açıkken döngüyü bekleten neden */
  const gorunen: Durum = durum === "canli" ? (bekle.arama ? "araniyor" : bekle.kullanici || bekle.tuslar || bekle.ret || bekle.secim ? "bekletildi" : "canli") : durum;
  // Kamera açıkken ekran kararmaz; boşta, sekme gizliyken ve kapanınca kilit bırakılır
  useWakeLock(gorunen === "canli" || gorunen === "bekletildi" || gorunen === "araniyor");

  /** Fener ve yakınlık: bütün küme yeniden gönderilir; kamera kabul etmezse düğme kalkar */
  async function kisitDegistir(d: Partial<Kisitlar>, olmazsa: () => void) {
    const iz = akis.current?.getVideoTracks()[0];
    if (!iz) return;
    const yeni = { ...kisitlar.current, ...d };
    try {
      await iz.applyConstraints(izKisitlari(yeni));
      kisitlar.current = yeni;
      setKisit(yeni);
    } catch {
      olmazsa();
    }
  }

  const fenerDegistir = () =>
    void kisitDegistir({ fener: !kisitlar.current.fener }, () => {
      kisitlar.current = { ...kisitlar.current, fener: undefined };
      setKisit(kisitlar.current);
      setYetenek((y) => ({ ...y, fener: false }));
    });

  const yakinlikDegistir = () => {
    const a = yetenek.adimlar;
    if (!a.length) return;
    const simdiki = kisitlar.current.yakinlik ?? a[0];
    void kisitDegistir({ yakinlik: a[(a.indexOf(simdiki) + 1) % a.length] }, () => {
      kisitlar.current = { ...kisitlar.current, yakinlik: null };
      setKisit(kisitlar.current);
      setYetenek((y) => ({ ...y, adimlar: [] }));
    });
  };

  /** Duraklat / Sürdür: boştaysa kamerayı yeniden açar; tek seferlikteki reti de kaldırır */
  const duraklatDegistir = () => {
    if (durum === "bosta") {
      bekletmeyiDegistir({ kullanici: false, ret: false });
      denetim.current?.ac();
    } else if (bekle.kullanici || bekle.ret) bekletmeyiDegistir({ kullanici: false, ret: false });
    else bekletmeyiDegistir({ kullanici: true });
  };

  /** Adet (eksi, artı, Geri al, tuş takımı): ekrana verilir; ekran okuyucusuna yeni adet */
  const adetDegistir = useCallback(
    (anahtar: string, hedef: number) => {
      const g = geriCagir.current.gorunum;
      const satir = g?.satirlar?.find((s) => s.anahtar === anahtar);
      g?.onAdet?.(anahtar, hedef);
      if (satir) setDuyuru(barkodMetinleri(dil).kameraSonuc(satir.ad, hedef));
    },
    [dil],
  );

  const tuslariAc = useCallback(
    (s: KameraSatiri) => {
      setTuslar({ anahtar: s.anahtar, ad: s.ad, adet: s.adet });
      bekletmeyiDegistir({ tuslar: true });
    },
    [bekletmeyiDegistir],
  );

  /** Tuş takımı kapanır: okutma sürer, odak satırın adedine döner */
  const tuslariKapat = () => {
    const anahtar = tuslar?.anahtar;
    setTuslar(null);
    bekletmeyiDegistir({ tuslar: false });
    if (anahtar === undefined) return;
    requestAnimationFrame(() => {
      const satir = pencere.current?.querySelector<HTMLElement>(`[data-kamera-satiri="${CSS.escape(anahtar)}"]`);
      (satir?.querySelector<HTMLElement>("[data-kamera-adet]") ?? satir)?.focus({ preventScroll: true });
    });
  };

  const secimiAc = () => {
    setSecimAcik(true);
    bekletmeyiDegistir({ secim: true });
    // Odak listeye geçer: seçili olana, yoksa Kapat'a (arama kutusuna değil: telefonun klavyesi açılmasın)
    requestAnimationFrame(() => {
      const p = secimPenceresi.current;
      (p?.querySelector<HTMLElement>("[aria-pressed='true']") ?? p?.querySelector<HTMLElement>("button"))?.focus();
    });
  };
  /** Seçim kapanır: okutma sürer, odak düğmesine döner */
  const secimiKapat = () => {
    setSecimAcik(false);
    bekletmeyiDegistir({ secim: false });
    requestAnimationFrame(() => secimDugmesi.current?.focus({ preventScroll: true }));
  };

  /** Tek seferlikte retten sonra: reddedilen etiket çerçevede duruyorsa hemen yeniden okunur (ör. bağlantı hatası) */
  const yenidenOkut = () => {
    setSon(null);
    denetim.current?.yeniden();
    bekletmeyiDegistir({ ret: false });
  };

  const kip = gorunum?.kip ?? "surekli";
  const satirlar = gorunum?.satirlar;
  const listeVar = satirlar !== undefined;
  const ilkSatir = satirlar?.[0];
  /** Sonuç satırı: sürekli okutmada adet listenin ilk satırından (ekran okutmayı yazdıktan sonra) */
  const sonucMetni = !son ? "" : son.tur === "okundu" && kip === "surekli" && ilkSatir ? m.kameraSonuc(ilkSatir.ad, ilkSatir.adet) : son.metin;
  /** Tek seferlikte ret: okutma "Yeniden okut"a kadar durur */
  const yenidenGorunur = kip === "tek" && bekle.ret && durum === "canli";
  const ekranEylemleri = son?.eylemler ?? [];

  /** Dokunuş beklenirken: yenilenen sayfada "Sayfa yenilendi…", seçenekle açılan pencerede yalnız istek */
  const dokunusMetni = yenilendi ? m.kameraDokunun : m.kameraBaslatDokunun;
  const durumMetni =
    gorunen === "dokunus"
      ? dokunusMetni
      : gorunen === "hata" && hata
        ? kameraHataMetni(hata, dil)
        : gorunen === "yenileniyor"
          ? m.kameraYenileniyor
          : gorunen === "duraklatildi"
            ? m.kameraDuraklatildi
            : gorunen === "bosta"
              ? m.kameraBosta
              : gorunen === "araniyor"
                ? m.kameraAraniyor
                : gorunen === "bekletildi"
                  ? bekle.kullanici
                    ? m.kameraBekletildi
                    : ""
                  : gorunen === "onay"
                    ? m.kameraYenilemeOnayi
                    : gorunen === "canli"
                      ? m.kameraAriyor
                      : m.kameraAciliyor;

  const duraklatildiMi = durum === "bosta" || bekle.kullanici || bekle.ret;
  const ikincil = "cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none";

  const sonucBlogu = (
    <div className="flex flex-col gap-2 px-4 pt-2 pb-1">
      <p
        aria-hidden="true"
        data-kamera-son={son?.tur ?? ""}
        data-kamera-kod={son?.kod ?? ""}
        className={cn("flex min-h-6 max-w-full items-start gap-2 text-[14px] leading-5", son && son.tur !== "okundu" ? (son.tur === "uyari" ? "text-[#ffb020]" : "text-[#ff8a80]") : "text-white/90")}
      >
        {son ? (
          <>
            {son.tur === "okundu" ? <Check size={16} className="mt-0.5 shrink-0 text-[#c0f21e]" aria-hidden="true" /> : <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 break-words">{sonucMetni}</span>
          </>
        ) : null}
      </p>
      {yenidenGorunur || ekranEylemleri.length ? (
        <div className="flex flex-wrap gap-2">
          {yenidenGorunur ? (
            <button type="button" data-kamera-eylem="yeniden" onClick={yenidenOkut} className={cn(ikincil, "flex min-h-11 items-center gap-2 bg-white px-4 text-[14px] font-medium text-black hover:bg-white/90")}>
              <RotateCcw size={16} aria-hidden="true" />
              {m.kameraYenidenOkut}
            </button>
          ) : null}
          {/* Ekranın eylemi (Ürün ekle, Listede ara) pencereyi kapatır, sonra çalışır */}
          {ekranEylemleri.map((e, i) => (
            <button
              key={i}
              type="button"
              data-kamera-eylem={i}
              onClick={() => {
                kapat();
                e.onSec();
              }}
              className={cn(ikincil, "flex min-h-11 items-center gap-2 bg-white/15 px-4 text-[14px] font-medium text-white hover:bg-white/25")}
            >
              {e.ad}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );

  /** "Bu cihazda kamerayla okut" (kamera-tercihi.ts): listenin sonunda, listesiz pencerede alt çubuğun üstünde */
  const tercihKutusu = tercih ? (
    <label className={cn("flex min-h-12 cursor-pointer items-center gap-3 text-left", listeVar ? "px-4 py-3" : "px-1 py-1")}>
      <input
        type="checkbox"
        data-kamera-tercih=""
        checked={tercihAcik}
        onChange={(e) => {
          kameraTercihiniYaz(e.target.checked);
          setTercihAcik(kameraTercihi());
        }}
        className="size-5 shrink-0 cursor-pointer accent-[#c0f21e]"
      />
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] leading-5 font-medium text-white/90">{m.kameraTercih}</span>
        <span className="text-[12px] leading-4 text-white/60">{m.kameraTercihAciklama}</span>
      </span>
    </label>
  ) : null;

  return (
    <dialog
      ref={pencere}
      tabIndex={-1}
      lang={dil}
      aria-labelledby={baslikId}
      data-kamera-penceresi=""
      data-durum={gorunen}
      data-algilayici={algilayici ?? ""}
      data-hata={hata ?? ""}
      onCancel={(e) => {
        e.preventDefault();
        if (secimAcik) secimiKapat();
        else if (tuslar) tuslariKapat();
        else kapat();
      }}
      // Tarayıcı pencereyi kendisi kapattı (art arda iki Esc ya da geri hareketinde ikincisi kullanıcı hareketi olmadan
      // iptal edilemez): kamera durur, sahibinin durumu sıfırlanır. Olay sıraya girdikten sonra pencere yeniden açıldıysa
      // (React'in geliştirmedeki çift çalıştırması: kapat, hemen aç) yok sayılır
      onClose={() => {
        if (!kapandi.current && !pencere.current?.open) kapat();
      }}
      onPointerDown={() => {
        sesiHazirla();
        denetim.current?.etkinlik();
      }}
      onKeyDown={() => denetim.current?.etkinlik()}
      className="fixed inset-0 m-0 hidden h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-black p-0 text-white outline-none backdrop:bg-black open:flex"
    >
      <header inert={secimAcik} className="flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <button type="button" onClick={kapat} aria-label={m.kameraKapat} title={m.kameraKapat} className={cn(ikincil, "grid size-11 shrink-0 place-items-center text-white/90 hover:bg-white/10")}>
          <X size={22} aria-hidden="true" />
        </button>
        <h2 id={baslikId} className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold tracking-tight">
          {m.kameraAc}
        </h2>
        <span className="size-11 shrink-0" aria-hidden="true" />
      </header>

      <div inert={secimAcik} className={cn("flex min-h-0 flex-1 flex-col", listeVar && "landscape:min-[560px]:flex-row")}>
        <div
          className={cn(
            "relative overflow-hidden bg-black",
            listeVar ? "h-[clamp(180px,34dvh,300px)] shrink-0 landscape:min-[560px]:h-auto landscape:min-[560px]:min-w-0 landscape:min-[560px]:flex-1" : "min-h-0 flex-1",
          )}
        >
          <video ref={video} playsInline muted autoPlay aria-label={m.kameraGoruntu} className="absolute inset-0 size-full object-cover" />
          {durum === "canli" ? (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div
                ref={bant}
                data-kamera-bant=""
                style={{
                  left: `${((1 - KAMERA_BANT.genislik) / 2) * 100}%`,
                  top: `${((1 - KAMERA_BANT.yukseklik) / 2) * 100}%`,
                  width: `${KAMERA_BANT.genislik * 100}%`,
                  height: `${KAMERA_BANT.yukseklik * 100}%`,
                }}
                className={cn(
                  "absolute rounded-2xl shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]",
                  parlama === "basari" ? "ring-4 ring-[#c0f21e]" : parlama === "hata" ? "ring-4 ring-[#ff8a80]" : gorunen === "canli" ? "ring-2 ring-white/85" : "ring-2 ring-white/30",
                )}
              />
            </div>
          ) : null}
          <div className="absolute inset-0 grid place-items-center p-6">
            {gorunen === "hata" ? (
              <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
                <TriangleAlert size={28} className="text-[#ffb020]" aria-hidden="true" />
                <p className="text-[15px] leading-6">{durumMetni}</p>
                {hata !== "guvensiz" && hata !== "desteklenmiyor" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHata(null);
                      setDurum("hazirlaniyor");
                      bekletmeyiDegistir({ kullanici: false, arama: false, ret: false });
                      setDeneme((d) => d + 1);
                    }}
                    className={cn(ikincil, "flex min-h-11 items-center gap-2 bg-white px-5 text-sm font-medium text-black hover:bg-white/90")}
                  >
                    <RotateCcw size={16} aria-hidden="true" />
                    {m.kameraYeniden}
                  </button>
                ) : null}
              </div>
            ) : gorunen === "dokunus" ? (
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
                  className={cn(ikincil, "flex min-h-12 items-center gap-2 bg-[#c0f21e] px-6 text-[15px] font-semibold text-black hover:bg-[#c0f21e]/90")}
                >
                  <Camera size={18} aria-hidden="true" />
                  {m.kameraBaslat}
                </button>
              </div>
            ) : gorunen === "onay" ? (
              <div className="flex max-w-sm flex-col items-center gap-4 text-center">
                <p className="text-[15px] leading-6">{durumMetni}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={kapat} className={cn(ikincil, "min-h-12 bg-white/15 px-5 text-[15px] font-medium hover:bg-white/25")}>
                    {m.kameraVazgec}
                  </button>
                  <button
                    type="button"
                    data-kamera-yenile=""
                    onClick={() => {
                      yenileme?.once?.();
                      sayfayiYenile();
                    }}
                    className={cn(ikincil, "flex min-h-12 items-center gap-2 bg-[#c0f21e] px-5 text-[15px] font-semibold text-black hover:bg-[#c0f21e]/90")}
                  >
                    <RotateCcw size={16} aria-hidden="true" />
                    {m.kameraYenileVeAc}
                  </button>
                </div>
              </div>
            ) : gorunen !== "canli" && durumMetni ? (
              <p role="status" className="flex max-w-sm items-center gap-2 rounded-2xl bg-black/60 px-4 py-2 text-center text-sm text-white/90">
                {gorunen === "duraklatildi" || gorunen === "bosta" || gorunen === "bekletildi" ? null : <LoaderCircle size={16} className="shrink-0 animate-spin" aria-hidden="true" />}
                {durumMetni}
              </p>
            ) : null}
          </div>
          {gorunen === "canli" ? (
            <p className="absolute inset-x-4 bottom-2 mx-auto w-fit max-w-full rounded-full bg-black/60 px-3.5 py-1.5 text-center text-[13px] leading-5 font-medium backdrop-blur">{durumMetni}</p>
          ) : null}
        </div>

        {listeVar ? (
          <div className="flex min-h-0 flex-1 flex-col border-white/10 landscape:min-[560px]:w-[min(48%,440px)] landscape:min-[560px]:flex-none landscape:min-[560px]:border-l">
            {gorunum?.secim ? (
              <button
                ref={secimDugmesi}
                type="button"
                data-kamera-secim=""
                onClick={secimiAc}
                aria-haspopup="dialog"
                aria-expanded={secimAcik}
                className={cn(ikincil, "mx-4 mt-2 flex min-h-12 shrink-0 items-center gap-2 rounded-2xl bg-white/15 px-4 py-1.5 text-left hover:bg-white/25")}
              >
                <span className="shrink-0 text-[13px] text-white/70">{gorunum.secim.etiket}</span>
                <span className="min-w-0 flex-1 text-[15px] leading-5 font-semibold [overflow-wrap:anywhere]">{gorunum.secim.secili}</span>
                <ChevronDown size={18} className="shrink-0 text-white/70" aria-hidden="true" />
              </button>
            ) : null}
            {sonucBlogu}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-white/10">
              <KameraListesi dil={dil} satirlar={satirlar} adetEnCok={gorunum?.adetEnCok ?? 100_000} onAdet={gorunum?.onAdet ? adetDegistir : undefined} onTuslar={tuslariAc} />
              {tercihKutusu}
            </div>
          </div>
        ) : null}
      </div>

      <footer inert={secimAcik} className="flex shrink-0 flex-col gap-2 border-t border-white/10 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {listeVar ? null : sonucBlogu}
        {gorunum?.durumSatiri || gorunum?.uyariSatiri ? (
          <div className="px-1 text-[13px] leading-5">
            {gorunum.durumSatiri ? <p className="text-white/85">{gorunum.durumSatiri}</p> : null}
            {gorunum.uyariSatiri ? <p className="text-[#ffb020]">{gorunum.uyariSatiri}</p> : null}
          </div>
        ) : null}
        {listeVar ? null : tercihKutusu}
        <div className="mx-auto flex w-full max-w-md items-center gap-2">
          {durum === "canli" || durum === "bosta" ? (
            <button
              type="button"
              data-kamera-duraklat=""
              onClick={duraklatDegistir}
              className={cn(ikincil, "flex h-12 min-w-0 flex-1 items-center justify-center gap-2 px-3 text-[15px] font-medium", duraklatildiMi ? "bg-[#c0f21e] text-black hover:bg-[#c0f21e]/90" : "bg-white/15 text-white hover:bg-white/25")}
            >
              {duraklatildiMi ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
              <span className="truncate">{duraklatildiMi ? m.kameraSurdur : m.kameraDuraklat}</span>
            </button>
          ) : null}
          {yetenek.fener && durum === "canli" ? (
            <button
              type="button"
              data-kamera-fener=""
              onClick={fenerDegistir}
              aria-pressed={Boolean(kisit.fener)}
              aria-label={kisit.fener ? m.kameraFenerKapat : m.kameraFenerAc}
              title={kisit.fener ? m.kameraFenerKapat : m.kameraFenerAc}
              className={cn(ikincil, "grid size-12 shrink-0 place-items-center", kisit.fener ? "bg-[#c0f21e] text-black" : "bg-white/15 text-white hover:bg-white/25")}
            >
              {kisit.fener ? <Flashlight size={20} aria-hidden="true" /> : <FlashlightOff size={20} aria-hidden="true" />}
            </button>
          ) : null}
          {yetenek.adimlar.length && durum === "canli" && kisit.yakinlik !== null ? (
            <button
              type="button"
              data-kamera-yakinlik={kisit.yakinlik}
              onClick={yakinlikDegistir}
              aria-label={m.kameraYakinlik(kisit.yakinlik)}
              title={m.kameraYakinlik(kisit.yakinlik)}
              className={cn(ikincil, "grid h-12 min-w-12 shrink-0 place-items-center bg-white/15 px-3 text-[15px] font-semibold tabular-nums hover:bg-white/25")}
            >
              {`${kisit.yakinlik}×`}
            </button>
          ) : null}
          <button type="button" data-kamera-kapat="" onClick={kapat} className={cn(ikincil, "h-12 min-w-0 flex-1 bg-white/15 px-3 text-[15px] font-medium text-white hover:bg-white/25")}>
            {m.kameraKapat}
          </button>
        </div>
      </footer>

      {tuslar ? (
        <KameraTuslari
          dil={dil}
          ad={tuslar.ad}
          adet={tuslar.adet}
          enCok={gorunum?.adetEnCok ?? 100_000}
          onTamam={(n) => {
            adetDegistir(tuslar.anahtar, n);
            tuslariKapat();
          }}
          onVazgec={tuslariKapat}
        />
      ) : null}

      {secimAcik && gorunum?.secim ? (
        <div ref={secimPenceresi} role="dialog" aria-modal="true" aria-label={gorunum.secim.baslik} data-kamera-secim-listesi="" className="absolute inset-0 z-10 flex flex-col bg-black">
          <div className="flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
            <h3 className="min-w-0 flex-1 truncate pl-1 text-[15px] font-semibold">{gorunum.secim.baslik}</h3>
            <button type="button" onClick={secimiKapat} aria-label={gorunum.secim.kapat} title={gorunum.secim.kapat} className={cn(ikincil, "grid size-11 shrink-0 place-items-center text-white/90 hover:bg-white/10")}>
              <X size={22} aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <SecimListesi liste={gorunum.secim.liste} onKapat={secimiKapat} />
          </div>
        </div>
      ) : null}

      {/* Ekran okuyucusu: kabul edilen okutma ve adet değişikliği nazikçe, uyarı ve ret hemen (görünen satırlar aria-hidden) */}
      <p className="sr-only" aria-live="polite">
        {duyuru ?? (son?.tur === "okundu" ? sonucMetni : "")}
      </p>
      <p className="sr-only" role="alert">
        {son && son.tur !== "okundu" ? son.metin : ""}
      </p>
    </dialog>
  );
}
