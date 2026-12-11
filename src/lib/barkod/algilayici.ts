/**
 * Klavye gibi çalışan okuyucunun algılayıcısı (KP-47a; docs/BARKOD.md › Okutma nasıl tanınır). USB ve Bluetooth okuyucu
 * ile el terminalinin (ZEBRA TC21, DataWedge "Keystroke output") karakterleri sayfaya tuş olayı olarak gelir; insan
 * yazımından ayıran hızdır. Algılayıcı tuşları sırayla alır ve her tuş için karar verir: olay geçsin mi, yutulsun mu,
 * okutma kesinleşti mi, yutulmuş karakterler kutuya geri yazılsın mı.
 *
 * Kurallar:
 * - Dizi: ardışık iki karakter arası en çok KOPMA_MS olan karakterler. Daha uzun ara yeni dizi başlatır.
 * - Okutma: dizi en az EN_AZ_UZUNLUK karakter, ardışık karakterler arası ortalama en çok ARALIK_UST_MS, sonunda Enter ya da
 *   Tab (son ek) ya da son karakterden sonra SESSIZLIK_MS sessizlik (son eksiz okuyucu). Kod, dizinin karakterleridir.
 * - İnsan yazımı (≥ 80 ms aralık) ortalamayı geçemez: olay olduğu gibi geçer, kutuya düşer.
 * - Yutma: dizi YUTMA_EN_AZ karaktere ulaşıp ortalaması okuyucu hızındaysa sonraki karakterler yutulur (kutuya yazılmaz).
 *   İlk karakterler okuyucu olduğu anlaşılmadan kutuya düşmüş olabilir: okutma kesinleşince çağıran kutuyu dizinin
 *   başındaki hâline döndürür (`ilkSira`). Dizi okutma çıkmazsa (kısa kaldı, yavaşladı, başka tuş geldi) yutulan
 *   karakterler `geriYaz` ile geri verilir: insan yazımı kaybolmaz.
 * - Değiştirici tuşlar (Shift, Ctrl, Alt, Meta, AltGr, CapsLock) sayılmaz; büyük harf için Shift'le gelen karakter sayılır.
 * - IME olayları (key "Unidentified" / "Process", keyCode 229, isComposing) yok sayılır: karakter taşımazlar (Android'in
 *   ekran klavyesi ve DataWedge'in dize biçimi; dize biçimini okutma kutusu karşılar, tekSeferdeMetinMi).
 * - Ctrl ya da Meta ile basılan tuş (kısayol), basılı tutulan tuşun tekrarı, Backspace, oklar ve öbür denetim tuşları diziyi
 *   bitirir (okutma sayılmaz).
 * - Son eksiz okutmadan sonra GEC_SONEK_MS içinde gelen tek Enter ya da Tab, geç kalmış son ektir: yutulur.
 *
 * Zaman damgaları milisaniyedir ve tek saatten gelir (tarayıcıda KeyboardEvent.timeStamp ve performance.now()).
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

/** Okutma sayılmak için ardışık karakterler arası ortalamanın üst sınırı (ms). Bluetooth okuyucu için kurulumda denenir */
export const ARALIK_UST_MS = 35;
/** Okutma sayılan en kısa kod (karakter) */
export const EN_AZ_UZUNLUK = 6;
/** Ardışık iki karakter arası bundan uzunsa yeni dizi başlar (ms) */
export const KOPMA_MS = 100;
/** Son eksiz okuyucu: son karakterden sonra bu kadar sessizlik okutmayı bitirir (ms) */
export const SESSIZLIK_MS = 100;
/** Yutma bu kadar karakterlik hızlı diziden sonra başlar */
export const YUTMA_EN_AZ = 3;
/** Yutarken iki karakter arası bundan uzunsa yutma bırakılır, yutulanlar geri yazılır (ms) */
export const YUTMA_ARALIK_UST_MS = 70;
/** Son eksiz okutmadan sonra bu süre içinde gelen Enter ya da Tab geç kalmış son ek sayılır, yutulur (ms) */
export const GEC_SONEK_MS = 300;

export interface OkuyucuAyarlari {
  aralikUstMs: number;
  enAzUzunluk: number;
  kopmaMs: number;
  sessizlikMs: number;
  yutmaEnAz: number;
  yutmaAralikUstMs: number;
  gecSonekMs: number;
}

export const OKUYUCU_AYARLARI: Readonly<OkuyucuAyarlari> = {
  aralikUstMs: ARALIK_UST_MS,
  enAzUzunluk: EN_AZ_UZUNLUK,
  kopmaMs: KOPMA_MS,
  sessizlikMs: SESSIZLIK_MS,
  yutmaEnAz: YUTMA_EN_AZ,
  yutmaAralikUstMs: YUTMA_ARALIK_UST_MS,
  gecSonekMs: GEC_SONEK_MS,
};

/** Tuş olayının algılayıcının gördüğü kadarı (KeyboardEvent'ten) */
export interface TusGirdisi {
  key: string;
  /** ms (KeyboardEvent.timeStamp) */
  zaman: number;
  keyCode?: number;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
  /** IME bileşimi sürüyor (KeyboardEvent.isComposing) */
  composing?: boolean;
  /** Basılı tutulan tuşun tekrarı (KeyboardEvent.repeat) */
  repeat?: boolean;
}

export type Sonek = "enter" | "tab" | "yok";

export interface AlgilananOkutma {
  /** Dizinin karakterleri (ham; biçim ve sağlama okutma.ts'te) */
  kod: string;
  /** Dizinin ilk karakterinin sıra numarası: çağıran kutuyu bu karakterden önceki hâline döndürür */
  ilkSira: number;
  sonek: Sonek;
}

export interface AlgilayiciKarari {
  /** Olay yutulsun mu (varsayılan davranışı ve yayılması durdurulur) */
  yut: boolean;
  /** Bu tuş bir karakter olarak diziye girdiyse sıra numarası (çağıran kutunun o anki hâlini bu numarayla saklar) */
  sira?: number;
  /** Kesinleşen okutma */
  okutma?: AlgilananOkutma;
  /**
   * Yutulmuş ama okutma çıkmamış karakterler: çağıran bunları (olay geçmeden önce) odaktaki kutuya sırasıyla yazar.
   * Okutma ile birlikte gelirse önce okutma uygulanır
   */
  geriYaz?: string;
}

const DEGISTIRICI = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "OS", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock", "Hyper", "Super", "Symbol", "SymbolLock"]);

/** Karakter taşımayan IME olayı mı (Android ekran klavyesi, DataWedge dize biçimi, bileşim) */
export function imeOlayi(g: Pick<TusGirdisi, "key" | "keyCode" | "composing">): boolean {
  return Boolean(g.composing) || g.keyCode === 229 || g.key === "Unidentified" || g.key === "Process" || g.key === "Dead";
}

/** Yazılabilir tek karakter mi: tek kod noktası, kısayol değil (Ctrl/Meta tek başına); AltGr (Ctrl + Alt) karakter yazar */
export function karakterMi(g: TusGirdisi): boolean {
  if ([...g.key].length !== 1) return false;
  if (g.meta) return false;
  if (g.ctrl && !g.alt) return false;
  return !/[\u0000-\u001f\u007f]/.test(g.key);
}

/** Son ek tuşu mu (değiştiricisiz Enter ya da Tab) */
function sonekOf(g: TusGirdisi): Sonek | null {
  if (g.ctrl || g.alt || g.meta || g.shift) return null;
  if (g.key === "Enter") return "enter";
  if (g.key === "Tab") return "tab";
  return null;
}

/**
 * Tek seferde gelen metin okutma mı (DataWedge dize biçimi: metin IME commitText ile tek `insertText` olarak gelir):
 * en az EN_AZ_UZUNLUK karakter, satır sonu ve denetim karakteri yok. Okutma kutusu kullanır
 */
export function tekSeferdeMetinMi(inputType: string | null | undefined, data: string | null | undefined, enAz = EN_AZ_UZUNLUK): boolean {
  if (inputType !== "insertText" || !data) return false;
  const kod = data.trim();
  return [...kod].length >= enAz && !/[\u0000-\u001f\u007f]/.test(kod);
}

interface Karakter {
  c: string;
  t: number;
  sira: number;
  /** Yutuldu ve henüz geri yazılmadı */
  yutuldu: boolean;
}

/** Ardışık karakterler arası ortalama (ms); tek karakterde sonsuz */
function ortalamaAralik(dizi: readonly Karakter[]): number {
  if (dizi.length < 2) return Number.POSITIVE_INFINITY;
  return (dizi[dizi.length - 1].t - dizi[0].t) / (dizi.length - 1);
}

export class OkutmaAlgilayici {
  readonly ayar: OkuyucuAyarlari;
  private dizi: Karakter[] = [];
  private siraSayaci = 0;
  /** Son eksiz okutmanın zamanı (geç son ek için); başka tuş gelince düşer */
  private sonSessizOkutma: number | null = null;

  constructor(ayar: Partial<OkuyucuAyarlari> = {}) {
    this.ayar = { ...OKUYUCU_AYARLARI, ...ayar };
  }

  /** Sürmekte olan dizinin ilk karakterinin sıra numarası (dizi yoksa null): çağıran eski anlık görüntüleri atar */
  get ilkSira(): number | null {
    return this.dizi[0]?.sira ?? null;
  }

  /** Sessizlik denetiminin zamanı (ms): bu anda `sessizlik` çağrılmalı; dizi yoksa null */
  get sessizlikZamani(): number | null {
    const son = this.dizi[this.dizi.length - 1];
    return son ? son.t + this.ayar.sessizlikMs : null;
  }

  /** Dizi şu an okutma sayılır mı (son ek ya da sessizlik gelse) */
  private uygun(): boolean {
    return this.dizi.length >= this.ayar.enAzUzunluk && ortalamaAralik(this.dizi) <= this.ayar.aralikUstMs;
  }

  /** Yutulmuş ve geri yazılmamış karakterleri verir, işaretlerini kaldırır */
  private birak(): string {
    let s = "";
    for (const k of this.dizi) {
      if (k.yutuldu) {
        s += k.c;
        k.yutuldu = false;
      }
    }
    return s;
  }

  private okutmaYap(sonek: Sonek): AlgilananOkutma {
    const o = { kod: this.dizi.map((k) => k.c).join(""), ilkSira: this.dizi[0].sira, sonek };
    this.dizi = [];
    return o;
  }

  /** Diziyi okutma saymadan bitirir; yutulanlar geri yazılmak üzere döner */
  private bitir(): string {
    const s = this.birak();
    this.dizi = [];
    return s;
  }

  /** Bir tuş olayı (keydown) */
  tus(g: TusGirdisi): AlgilayiciKarari {
    return temiz(this.tusKarari(g));
  }

  private tusKarari(g: TusGirdisi): AlgilayiciKarari {
    if (imeOlayi(g) || DEGISTIRICI.has(g.key)) return { yut: false };
    const t = g.zaman;
    const son = this.dizi[this.dizi.length - 1];
    const sonek = sonekOf(g);

    // Geç gelen son ek: son eksiz okutmanın hemen ardından tek Enter ya da Tab
    const gec = this.sonSessizOkutma;
    this.sonSessizOkutma = null;
    if (sonek && !g.repeat && !son && gec !== null && t - gec <= this.ayar.gecSonekMs) return { yut: true };

    // Önceki dizi sessizlik denetimi gelmeden koptu (zamanlayıcı geç kaldı): önce o değerlendirilir
    let onceki: AlgilayiciKarari | null = null;
    if (son && t - son.t > this.ayar.kopmaMs) {
      onceki = this.uygun() ? { yut: false, okutma: this.okutmaYap("yok") } : { yut: false, geriYaz: this.bitir() || undefined };
      if (onceki.okutma && sonek && !g.repeat) {
        // Okutmanın hemen ardından gelen son ek (sessizlikten uzun gecikmiş): yutulur
        return { yut: true, okutma: onceki.okutma };
      }
    }

    if (sonek && !g.repeat) {
      if (this.dizi.length && this.uygun()) return { ...(onceki ?? {}), yut: true, okutma: this.okutmaYap(sonek) };
      const geri = this.bitir();
      return birlestir(onceki, { yut: false, geriYaz: geri || undefined });
    }

    if (g.repeat || !karakterMi(g)) {
      // Kısayol, tuş tekrarı ya da denetim tuşu: dizi okutma sayılmadan biter
      const geri = this.bitir();
      return birlestir(onceki, { yut: false, geriYaz: geri || undefined });
    }

    const k: Karakter = { c: g.key, t, sira: ++this.siraSayaci, yutuldu: false };
    const onceki2 = this.dizi[this.dizi.length - 1];
    this.dizi.push(k);
    const yutmali =
      this.dizi.length >= this.ayar.yutmaEnAz &&
      ortalamaAralik(this.dizi) <= this.ayar.aralikUstMs &&
      onceki2 !== undefined &&
      t - onceki2.t <= this.ayar.yutmaAralikUstMs;
    if (yutmali) {
      k.yutuldu = true;
      return birlestir(onceki, { yut: true, sira: k.sira });
    }
    const geri = this.birak();
    return birlestir(onceki, { yut: false, sira: k.sira, geriYaz: geri || undefined });
  }

  /**
   * Sessizlik denetimi: `sessizlikZamani`nda (ya da sonra) çağrılır. Dizi okutma sayılırsa son eksiz okutma döner; sayılmazsa
   * yutulanlar geri yazılmak üzere döner. Süre dolmadıysa bir şey yapmaz
   */
  sessizlik(zaman: number): AlgilayiciKarari {
    const son = this.dizi[this.dizi.length - 1];
    if (!son || zaman - son.t < this.ayar.sessizlikMs) return { yut: false };
    if (this.uygun()) {
      this.sonSessizOkutma = zaman;
      return { yut: false, okutma: this.okutmaYap("yok") };
    }
    return temiz({ yut: false, geriYaz: this.bitir() });
  }

  /** Her şeyi unutur (dinleyici kapanırken) */
  sifirla(): void {
    this.dizi = [];
    this.sonSessizOkutma = null;
  }
}

/** Boş alanları atar (geriYaz "", okutma ya da sira tanımsız) */
function temiz(k: AlgilayiciKarari): AlgilayiciKarari {
  const out: AlgilayiciKarari = { yut: k.yut };
  if (k.sira !== undefined) out.sira = k.sira;
  if (k.okutma) out.okutma = k.okutma;
  if (k.geriYaz) out.geriYaz = k.geriYaz;
  return out;
}

/** Önceki dizinin kararı (okutma ya da geri yazma) ile bu tuşun kararını birleştirir */
function birlestir(onceki: AlgilayiciKarari | null, simdi: AlgilayiciKarari): AlgilayiciKarari {
  if (!onceki) return simdi;
  const geri = (onceki.geriYaz ?? "") + (simdi.geriYaz ?? "");
  return { ...simdi, okutma: onceki.okutma ?? simdi.okutma, geriYaz: geri || undefined };
}
