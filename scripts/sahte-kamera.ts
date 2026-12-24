/**
 * Tarayıcı denemelerinin sahte kamerası (barkod-kamera-e2e.ts, magaza-depo-bolumu-e2e.ts): sayfaya `addInitScript` ile metin olarak
 * verilir. EAN-13 çizimi burada, yeni bağımlılık yok
 */

/**
 * Tuvaldeki kodun yeri: ortada (okuma bandının içinde), üst / alt kenarda (bandın dışında) ya da ikisi birlikte bandın
 * içinde (`bantOrta` bandın ortasına yakın, `bantAlt` bandın içinde ama ortadan uzak; 320 × 640 telefonda)
 */
export type KodYeri = "orta" | "ust" | "alt" | "bantOrta" | "bantAlt";

export interface KameraDurumu {
  /** Ortada tek kod (kısa yol; `kodlar` boşsa) */
  kod: string | null;
  kodlar: { kod: string; yer: KodYeri }[];
  akislar: MediaStream[];
  istekler: MediaStreamConstraints[];
  titresim: (number | number[])[];
  ihlaller: string[];
  gizli: boolean;
  /** getUserMedia'nın yanıtı bu kadar bekletilir (izin istemi açık; ms) */
  gecikme: number;
  /** Kamera fener, yakınlaştırma ve sürekli odak bildirir (akış açılmadan önce verilir) */
  yetenekli: boolean;
  /** applyConstraints'e verilen kümeler (yalnız yetenekli kamerada) */
  kisitlar: MediaTrackConstraints[];
  /** Ekran kilidi: "istek" ve "birak" sırayla */
  kilit: string[];
}
declare global {
  interface Window {
    __kamera?: KameraDurumu;
    __kameraBostaMs?: number;
    __yerelKalsin?: boolean;
  }
}

/**
 * Sahte kamera (her belgenin başında): getUserMedia sayfanın çizdiği tuvalin akışını döndürür. Tuvalde `__kamera.kodlar`
 * (boşsa ortada `__kamera.kod`) EAN-13 olarak çizilir: ortadaki 640 × 480 karenin ortasında, "ust"/"alt" karenin üst ve
 * alt %15'inde (okuma bandının dışında); kod yoksa boş beyaz kare. Kare her 50 ms yeniden çizilir (akış yeni kare
 * üretsin). Titreşim, ekran kilidi ve içerik güvenliği ihlalleri kaydedilir; `__kamera.gizli` sayfanın gizlendiğini
 * öykünür; `__kamera.yetenekli` kameraya fener, yakınlaştırma (1-4) ve sürekli odak verir, kısıtları kaydeder
 */
export function sahteKamera(): void {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
  const R = L.map((p) => p.replace(/./g, (c) => (c === "0" ? "1" : "0")));
  const ESLIK = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const bitler = (kod: string) => {
    const ilk = Number(kod[0]);
    let s = "101";
    for (let i = 1; i <= 6; i++) s += ESLIK[ilk][i - 1] === "L" ? L[Number(kod[i])] : G[Number(kod[i])];
    s += "01010";
    for (let i = 7; i <= 12; i++) s += R[Number(kod[i])];
    return `${s}101`;
  };
  const k: KameraDurumu = { kod: null, kodlar: [], akislar: [], istekler: [], titresim: [], ihlaller: [], gizli: false, gecikme: 0, yetenekli: false, kisitlar: [], kilit: [] };
  window.__kamera = k;
  // Tarayıcının kendi algılayıcısı (macOS Chrome) kaldırılır: Linux Chromium'daki gibi doldurucu yolu denenir
  if (!window.__yerelKalsin) delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
  const tuval = document.createElement("canvas");
  tuval.width = 640;
  tuval.height = 480;
  const c = tuval.getContext("2d")!;
  let sayac = 0;
  /**
   * Yerin dikey aralığı (y, yükseklik): ortadaki bandın içinde; üst ve alt karenin %15'inde. 320 × 640 telefonda bandın
   * videodaki karşılığı (pay dahil) y 142-337: `bantOrta` ile `bantAlt` ikisi de içinde, ortaya yakın olan `bantOrta`
   */
  const YER: Record<KodYeri, [number, number]> = { orta: [120, 220], ust: [4, 62], alt: [414, 62], bantOrta: [190, 60], bantAlt: [258, 70] };
  const ciz = () => {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 640, 480);
    const kodlar = k.kodlar.length ? k.kodlar : k.kod ? [{ kod: k.kod, yer: "orta" as KodYeri }] : [];
    for (const { kod, yer } of kodlar) {
      const b = bitler(kod);
      // 3 px modül: geniş ekranda (kamera kutusu kareyi yanlardan kırpar) bant içinde sessiz bölge kalsın
      const modul = 3;
      const x0 = Math.round((640 - b.length * modul) / 2);
      const [y, h] = YER[yer];
      c.fillStyle = "#000";
      for (let i = 0; i < b.length; i++) if (b[i] === "1") c.fillRect(x0 + i * modul, y, modul, h);
    }
    // Köşede değişen bir piksel: akış her seferinde yeni kare üretsin
    c.fillStyle = sayac++ % 2 ? "#fefefe" : "#fdfdfd";
    c.fillRect(0, 0, 1, 1);
  };
  setInterval(ciz, 50);
  ciz();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async (istek: MediaStreamConstraints) => {
        k.istekler.push(JSON.parse(JSON.stringify(istek)));
        if (k.gecikme) await new Promise((r) => setTimeout(r, k.gecikme));
        const akis = tuval.captureStream(20);
        k.akislar.push(akis);
        return akis;
      },
      enumerateDevices: async () => [],
    },
  });
  // Kameranın yetenekleri: yalnız `yetenekli` iken fener, yakınlaştırma ve sürekli odak; kısıt kümeleri kaydedilir
  const asilYetenek = MediaStreamTrack.prototype.getCapabilities;
  MediaStreamTrack.prototype.getCapabilities = function (this: MediaStreamTrack) {
    if (k.yetenekli) return { torch: true, zoom: { min: 1, max: 4, step: 0.1 }, focusMode: ["continuous"] } as MediaTrackCapabilities;
    return asilYetenek ? asilYetenek.call(this) : {};
  };
  const asilKisit = MediaStreamTrack.prototype.applyConstraints;
  MediaStreamTrack.prototype.applyConstraints = function (this: MediaStreamTrack, kisit?: MediaTrackConstraints) {
    if (!k.yetenekli) return asilKisit.call(this, kisit);
    k.kisitlar.push(JSON.parse(JSON.stringify(kisit ?? {})));
    return Promise.resolve();
  };
  // Ekran kilidi (Screen Wake Lock): istek ve bırakma kaydedilir
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: {
      request: async () => {
        k.kilit.push("istek");
        const s = {
          released: false,
          type: "screen",
          onrelease: null,
          release: async () => {
            if (!s.released) k.kilit.push("birak");
            s.released = true;
          },
          addEventListener: () => {},
          removeEventListener: () => {},
        };
        return s;
      },
    },
  });
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: (d: number | number[]) => (k.titresim.push(d), true) });
  // Sekmenin gizlenmesi öykünmesi (Playwright'ta sekme hep görünür)
  Object.defineProperty(document, "hidden", { configurable: true, get: () => k.gizli });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (k.gizli ? "hidden" : "visible") });
  document.addEventListener("securitypolicyviolation", (e) => k.ihlaller.push(`${e.effectiveDirective} ${e.blockedURI} (${e.disposition})`));
}
