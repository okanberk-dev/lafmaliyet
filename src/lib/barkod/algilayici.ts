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
 * - Hızlı kuyruk: dizinin başındaki yavaş karakterler (insanın okutmadan hemen önce, KOPMA_MS'den yakın yazdıkları) koda
 *   girmeyebilir. İlk karakterle ikincisi arası ARALIK_UST_MS'den ve geri kalanın ortalamasının ON_EK_KAT katından uzunsa ilk
 *   karakter önek adayıdır; kural sırayla uygulanır. Ortalama, uzunluk ve yutma kararı kuyruğa bakar. Zaman, insanın
 *   önekini okuyucunun ilk karakterden sonraki takılmasından (DataWedge'de ana iş parçacığı takılması, Bluetooth paketi)
 *   ayıramaz; önek atılıp atılmayacağına okutma kesinleşince sonuç karar verir (onekSec): dizinin tamamı sağlaması tutan
 *   EAN/UPC ise tamamı alınır; değilse sağlaması tutan EAN/UPC veren en kısa önek atılır; harfli kodda (Code 128)
 *   tamamı alınır. Okutma seçilen ilk karakterin hâline döner; atılan önek kutuda kalır.
 * - İnsan yazımı (≥ 80 ms aralık) ortalamayı geçemez: olay olduğu gibi geçer, kutuya düşer.
 * - Yutma: dizi YUTMA_EN_AZ karaktere ulaşıp ortalaması okuyucu hızındaysa sonraki karakterler yutulur (kutuya yazılmaz).
 *   İlk karakterler okuyucu olduğu anlaşılmadan kutuya düşmüş olabilir: okutma kesinleşince çağıran kutuyu dizinin
 *   başındaki hâline döndürür (`ilkSira`). Dizi okutma çıkmazsa (kısa kaldı, yavaşladı, başka tuş geldi) yutulan
 *   karakterler `geriYaz` ile geri verilir: insan yazımı kaybolmaz.
 * - Değiştirici tuşlar (Shift, Ctrl, Alt, Meta, AltGr, CapsLock) sayılmaz; büyük harf için Shift'le gelen karakter sayılır.
 * - IME olayları (key "Unidentified" / "Process" / "Dead", keyCode 229) yok sayılır: karakter taşımazlar (Android'in ekran
 *   klavyesi ve DataWedge'in dize biçimi; dize biçimini okutma kutusu ve kanca karşılar, tekSeferdeMetinMi). Bileşim
 *   sürerken (isComposing) gelen gerçek karakter tuşu (ekran klavyesiyle sözcük yazılırken okutma) zaman kuralıyla sayılır
 *   ama yutulmaz: bileşimi bozmamak için kutuya düşer, okutma kesinleşince kutu dizinin başındaki hâline döner.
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
/**
 * Dizinin başındaki karakter, ardındaki ara geri kalanın ortalamasının bu kadar katından (ve ARALIK_UST_MS'den) uzunsa
 * önek adayıdır (okutmadan hemen önce elle yazılan olabilir). Aday yalnız sonuç doğrularsa atılır (onekSec)
 */
export const ON_EK_KAT = 5;

export interface OkuyucuAyarlari {
  aralikUstMs: number;
  enAzUzunluk: number;
  kopmaMs: number;
  sessizlikMs: number;
  yutmaEnAz: number;
  yutmaAralikUstMs: number;
  gecSonekMs: number;
  onEkKat: number;
}

export const OKUYUCU_AYARLARI: Readonly<OkuyucuAyarlari> = {
  aralikUstMs: ARALIK_UST_MS,
  enAzUzunluk: EN_AZ_UZUNLUK,
  kopmaMs: KOPMA_MS,
  sessizlikMs: SESSIZLIK_MS,
  yutmaEnAz: YUTMA_EN_AZ,
  yutmaAralikUstMs: YUTMA_ARALIK_UST_MS,
  gecSonekMs: GEC_SONEK_MS,
  onEkKat: ON_EK_KAT,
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
  /**
   * `geriYaz`ın ilk karakterinin sıra numarası: yutulan karakterler o karakter geldiğinde odakta olan kutuya geri yazılır
   * (o anki odağa değil; arada başka kutuya geçilmiş olabilir)
   */
  geriYazSira?: number;
}

import { barkodCoz, type BarkodBicimi } from "./bicim";

const DEGISTIRICI = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "OS", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock", "Hyper", "Super", "Symbol", "SymbolLock"]);

/**
 * Karakter taşımayan IME olayı mı (Android ekran klavyesi, DataWedge dize biçimi, bileşimdeki tuş: keyCode 229). Bileşim
 * sürerken gelen ama gerçek karakter taşıyan tuş (keyCode 229 değil) IME olayı değildir: zaman kuralıyla değerlendirilir
 */
export function imeOlayi(g: Pick<TusGirdisi, "key" | "keyCode" | "composing">): boolean {
  return g.keyCode === 229 || g.key === "Unidentified" || g.key === "Process" || g.key === "Dead";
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

/** Okutmadan başka bir şey olamayacak kadar barkoda benzeyen metin: yalnız rakam, 8, 12 ya da 13 hane (EAN-8, UPC-E, UPC-A, EAN-13) */
const BARKOD_BENZERI = /^(?:\d{8}|\d{12}|\d{13})$/;

/**
 * Tek seferde gelen metin okutma mı (DataWedge dize biçimi: metin IME commitText ile tek `insertText` olarak gelir).
 * Okutma kutusu (ekran klavyesi kapalıyken): en az EN_AZ_UZUNLUK karakter, satır sonu ve denetim karakteri yok. `siki`:
 * elle yazmaya açık kutu (okutma kutusunun klavye kipi, sayfadaki öbür yazı kutuları; ekran klavyesi sözcük önerisini de
 * tek seferde yazar): yalnız 8, 12 ya da 13 haneli sayı (EAN/UPC; sağlaması işleyicide denetlenir)
 */
export function tekSeferdeMetinMi(inputType: string | null | undefined, data: string | null | undefined, o: { siki?: boolean } = {}): boolean {
  if (inputType !== "insertText" || !data) return false;
  const kod = data.trim();
  if (o.siki) return BARKOD_BENZERI.test(kod);
  return [...kod].length >= EN_AZ_UZUNLUK && !/[\u0000-\u001f\u007f]/.test(kod);
}

/**
 * Bir olayın iki zamanı (ms, tek saat): `zaman` olayın kendi damgası (KeyboardEvent.timeStamp tuşun donanım zamanıdır,
 * beforeinput'unki olayın oluşturulduğu an), `islenme` dinleyicinin olayı işlediği an (performance.now())
 */
export interface OlayAni {
  zaman: number;
  islenme: number;
}

/**
 * Tek seferlik metin okutmasından (dize biçimi) sonra gelen ilk Enter ya da Tab DataWedge'in son ekidir: GEC_SONEK_MS
 * içindeyse yutulur, kutuda elle yazılmış metin olsa da (o metin kalır, ikinci okutma çıkmaz, form gönderilmez). Çağıran
 * metin okutmasını arada gelen her başka tuşta unutur, yani yalnız metinden sonra İŞLENEN ilk tuş sorulur. Yakınlık iki
 * saatle ölçülür, biri yetmez: DataWedge Enter'ı commitText'in hemen ardından gönderir; görüntüleyici metni geç işlerse
 * Enter'ın donanım zamanı beforeinput'tan önce kalır (damgalar arası mutlak fark), metin işlendikten sonra sayfa
 * takılırsa (okutmanın yeniden çizimi) Enter geç işlenir ama damgası yakındır (yine mutlak fark); metnin kendisi geç
 * oluşturulup damgası Enter'dan çok sonra kalırsa işlenme anları yakındır
 */
export function metinSonekiMi(sonMetin: OlayAni | null, simdi: OlayAni, gecSonekMs = GEC_SONEK_MS): boolean {
  if (!sonMetin) return false;
  const islenme = simdi.islenme - sonMetin.islenme;
  return Math.abs(simdi.zaman - sonMetin.zaman) <= gecSonekMs || (islenme >= 0 && islenme <= gecSonekMs);
}

/** Dize biçiminde gelen sayının okutma sayılmayacağı kutu türleri: telefon, e-posta, adres, parola, tarih ve saat */
const BARKOD_DISI_TUR = new Set(["tel", "email", "url", "password", "date", "time", "datetime-local", "month", "week"]);
const BARKOD_DISI_KIP = new Set(["tel", "email", "url"]);
/** autocomplete belirteçleri: telefon (tel, tel-national…), e-posta, tek kullanımlık kod, kart */
const BARKOD_DISI_TAMAMLAMA = /^(?:tel(?:-.+)?|email|one-time-code|cc-.+)$/;

/** Kutunun barkodla ilgili nitelikleri (DOM'dan) */
export interface KutuNitelikleri {
  /** input'un type'ı (textarea için null) */
  tur?: string | null;
  /** inputmode */
  kip?: string | null;
  /** autocomplete */
  tamamlama?: string | null;
  /** Kutu ya da bir atası `data-barkod-yok` taşıyor */
  isaretli?: boolean;
}

/**
 * Okutma kutusu dışındaki bir kutuya tek seferde gelen 8, 12 ya da 13 haneli sayı bu kutuda okutma sayılmasın mı.
 * Android'de ekran klavyesinin pano önerisi ve sesle yazma da metni tek `insertText` olarak yazar (DataWedge'in dize
 * biçimi gibi): telefon, e-posta, tarih gibi kutulara ve `data-barkod-yok` işaretli kutulara (fatura no, belge no) gelen
 * sayı kutuya yazılır. Tuş olayı olarak gelen okutma (klavye gibi okuyucu) bu kutularda da tanınır
 */
export function barkodDisiKutu(k: KutuNitelikleri): boolean {
  if (k.isaretli) return true;
  if (k.tur && BARKOD_DISI_TUR.has(k.tur.toLowerCase())) return true;
  if (k.kip && BARKOD_DISI_KIP.has(k.kip.toLowerCase())) return true;
  return (k.tamamlama ?? "")
    .toLowerCase()
    .split(/\s+/)
    .some((b) => BARKOD_DISI_TAMAMLAMA.test(b));
}

/** Sağlama hanesiyle denetlenen biçimler */
const EAN_UPC: ReadonlySet<BarkodBicimi> = new Set(["ean_13", "ean_8", "upc_a", "upc_e"]);

/**
 * Okutmanın kaçıncı karakterden başlayacağı (0: tamamı), zamanın bulduğu önek adaylarından (`aday`: en çok bu kadar
 * karakter önek olabilir) sonuca bakarak: (1) tamamı sağlaması tutan EAN/UPC ise 0 (okuyucunun ilk karakterden sonraki
 * takılması); (2) değilse sağlaması tutan EAN/UPC veren en kısa önek; (3) o da yoksa ve tamamı EAN/UPC biçimindeyse
 * (okuyucunun kodu yanlış okunmuş) 0; (4) kuyruk EAN/UPC biçimindeyse (sağlaması tutmuyor) `aday`, önek kutuda kalır;
 * ikisinde de okunamadı uyarısı çıkar; (5) başka her durumda 0: harfli kodda (Code 128) ilk karakterden sonraki takılma
 * ile önek ayrılamaz, kodu bölmek yerine tamamı alınır
 */
export function onekSec(kod: readonly string[], aday: number): number {
  if (aday <= 0) return 0;
  const coz = (i: number) => barkodCoz(kod.slice(i).join(""));
  const tutar = (i: number) => {
    const c = coz(i);
    return c.tamam && EAN_UPC.has(c.bicim);
  };
  for (let i = 0; i <= aday; i++) if (tutar(i)) return i;
  const saglamasiz = (i: number) => {
    const c = coz(i);
    return !c.tamam && c.neden === "saglama";
  };
  // Tamamı EAN/UPC biçiminde (okuyucunun kendi kodu yanlış okunmuş): tamamı, okunamadı uyarısıyla
  if (saglamasiz(0)) return 0;
  return saglamasiz(aday) ? aday : 0;
}

interface Karakter {
  c: string;
  t: number;
  sira: number;
  /** Yutuldu ve henüz geri yazılmadı */
  yutuldu: boolean;
}

/** Ardışık karakterler arası ortalama (ms), `bas`tan sona; tek karakterde sonsuz */
function ortalamaAralik(dizi: readonly Karakter[], bas = 0): number {
  if (dizi.length - bas < 2) return Number.POSITIVE_INFINITY;
  return (dizi[dizi.length - 1].t - dizi[bas].t) / (dizi.length - 1 - bas);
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

  /**
   * Hızlı kuyruğun başı: dizinin başındaki yavaş karakterler (ardındaki ara ARALIK_UST_MS'den ve geri kalanın ortalamasının
   * ON_EK_KAT katından uzun) önektir, okutmaya girmez
   */
  private kuyrukBasi(): number {
    let i = 0;
    while (this.dizi.length - i >= 3) {
      const ara = this.dizi[i + 1].t - this.dizi[i].t;
      if (ara > this.ayar.aralikUstMs && ara > this.ayar.onEkKat * ortalamaAralik(this.dizi, i + 1)) i++;
      else break;
    }
    return i;
  }

  /** Dizi şu an okutma sayılır mı (son ek ya da sessizlik gelse): hızlı kuyruğu en az EN_AZ_UZUNLUK ve okuyucu hızında */
  private uygun(): boolean {
    const bas = this.kuyrukBasi();
    return this.dizi.length - bas >= this.ayar.enAzUzunluk && ortalamaAralik(this.dizi, bas) <= this.ayar.aralikUstMs;
  }

  /** Yutulmuş ve geri yazılmamış karakterleri (`bitis`e kadar) verir, işaretlerini kaldırır */
  private birak(bitis = this.dizi.length): { metin: string; sira?: number } {
    let metin = "";
    let sira: number | undefined;
    for (const k of this.dizi.slice(0, bitis)) {
      if (k.yutuldu) {
        metin += k.c;
        sira ??= k.sira;
        k.yutuldu = false;
      }
    }
    return { metin, sira };
  }

  /**
   * Diziyi okutma sayar: önek adayları sonuca göre atılır ya da koda katılır (onekSec); atılan önekte yutulmuş karakter
   * olduysa (olmaz: önek yutma eşiğine ulaşamaz) geri yazılır
   */
  private okutmaYap(sonek: Sonek): AlgilayiciKarari {
    const bas = onekSec(
      this.dizi.map((k) => k.c),
      this.kuyrukBasi(),
    );
    const onek = this.birak(bas);
    const kuyruk = this.dizi.slice(bas);
    const okutma = { kod: kuyruk.map((k) => k.c).join(""), ilkSira: kuyruk[0].sira, sonek };
    this.dizi = [];
    return { yut: false, okutma, ...(onek.metin ? { geriYaz: onek.metin, geriYazSira: onek.sira } : {}) };
  }

  /** Diziyi okutma saymadan bitirir; yutulanlar geri yazılmak üzere döner */
  private bitir(): AlgilayiciKarari {
    const b = this.birak();
    this.dizi = [];
    return b.metin ? { yut: false, geriYaz: b.metin, geriYazSira: b.sira } : { yut: false };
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
      onceki = this.uygun() ? this.okutmaYap("yok") : this.bitir();
      if (onceki.okutma && sonek && !g.repeat) {
        // Okutmanın hemen ardından gelen son ek (sessizlikten uzun gecikmiş): yutulur
        return { ...onceki, yut: true };
      }
    }

    if (sonek && !g.repeat) {
      if (this.dizi.length && this.uygun()) return birlestir(onceki, { ...this.okutmaYap(sonek), yut: true });
      return birlestir(onceki, this.bitir());
    }

    if (g.repeat || !karakterMi(g)) {
      // Kısayol, tuş tekrarı ya da denetim tuşu: dizi okutma sayılmadan biter
      return birlestir(onceki, this.bitir());
    }

    const k: Karakter = { c: g.key, t, sira: ++this.siraSayaci, yutuldu: false };
    const onceki2 = this.dizi[this.dizi.length - 1];
    this.dizi.push(k);
    const bas = this.kuyrukBasi();
    const yutmali =
      !g.composing &&
      this.dizi.length - bas >= this.ayar.yutmaEnAz &&
      ortalamaAralik(this.dizi, bas) <= this.ayar.aralikUstMs &&
      onceki2 !== undefined &&
      t - onceki2.t <= this.ayar.yutmaAralikUstMs;
    if (yutmali) {
      k.yutuldu = true;
      return birlestir(onceki, { yut: true, sira: k.sira });
    }
    const geri = this.birak();
    return birlestir(onceki, { yut: false, sira: k.sira, ...(geri.metin ? { geriYaz: geri.metin, geriYazSira: geri.sira } : {}) });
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
      return temiz(this.okutmaYap("yok"));
    }
    return temiz(this.bitir());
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
  if (k.geriYaz) {
    out.geriYaz = k.geriYaz;
    if (k.geriYazSira !== undefined) out.geriYazSira = k.geriYazSira;
  }
  return out;
}

/**
 * Önceki dizinin kararı (okutma ya da geri yazma) ile bu tuşun kararını birleştirir. İkisinden yalnız biri geri yazma
 * taşır: önceki dizi koptuktan sonra yeni dizinin en çok bir karakteri vardır, o da yutulmamıştır
 */
function birlestir(onceki: AlgilayiciKarari | null, simdi: AlgilayiciKarari): AlgilayiciKarari {
  if (!onceki) return simdi;
  const geri = (onceki.geriYaz ?? "") + (simdi.geriYaz ?? "");
  const geriYazSira = onceki.geriYaz ? onceki.geriYazSira : simdi.geriYazSira;
  return { ...simdi, okutma: onceki.okutma ?? simdi.okutma, geriYaz: geri || undefined, geriYazSira: geri ? geriYazSira : undefined };
}
