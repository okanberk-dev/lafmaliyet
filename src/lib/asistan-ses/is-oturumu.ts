import { disMetinOkur } from "@/lib/assistant/dis-metin";
import type { OpName } from "@/lib/assistant/op-specs";
import { OP_KESIN_BEKLE_MS, type OpCard, type OpCardState } from "@/lib/assistant/ops";
import type { Question } from "@/lib/assistant/question";
import { DILLER, type Dil } from "@/lib/dil";

import type { AjanaGiden } from "./ajan-kapisi";
import { ISTEMCI_ARAC_ADLARI, sadeMetin } from "./istemci-araclari";
import { geriAlGeciyor, onaySozu, type OnaySozu } from "./onay-sozu";
import { DOGRUDAN_ARACLAR, dogrudanAracMi, KART_DURUMU_ARACI, PANEL_ASISTANI_ARACI } from "./op-araclari";
import { soyleMetin } from "./soyle-metin";
import { acanIs, bekliyorSozu, kartSozu, reddedildiSozu, retSozu, secenekGizli, sesleGeriAlinir, sesleKesinlesir, sesleOnaylanir, soruSozu } from "./soylenen";
import { GEC_DOKUM_MS, sozDefteri, type Soz } from "./soz-defteri";
import { sozDili } from "./soz-dili";

/*
 * Sesli görüşmede iş yapmanın olay sırası (docs/ASISTAN-SES.md › Sesle iş yapma). Tarayıcıda çalışır ama saat, panelin ucu ve
 * kartın düğmeleri dışarıdan verilir; testler sahte ses bağlantısıyla koşar.
 *
 * - Ajan (dil modeli) yalnız kart İSTER. Kişinin sözü buradaki defterden, yani döküm olayından gider; araç, son basışın dökümü
 *   gelmeden sunucuya istek atmaz.
 * - Onayı ajan vermez, aracın çağrılması da vermez: yalnız kart göründükten SONRA başlayan bir basışta söylenen tam onay sözü
 *   ya da ekrandaki dokunuş verir. Her söz bir kez kullanılır, yalnız son açılan karta bağlanır.
 * - Onay sözü yalnız kişiye EN SON sorulan soruya sayılır (`sonSoru`). Kart sorulduktan sonra araya başka söz girdiyse ya da başka
 *   kartın (önceki görüşmeninki ve belgeninki de) sorusu ekranda açıldıysa kartın sorusu adıyla yinelenir, ondan sonraki söz
 *   sayılır; bir iş kendi sorusunu sorduysa söz o işin yanıtıdır. Son iş bitmeden "geri al" eskisine gitmez.
 * - Yanıtı geciken istek görüşmeyi tutmaz: süresi dolunca sıradaki iş başlar, kartı sonradan gelirse ekranda yine görünür ama
 *   kendiliğinden uygulanmaz.
 * - Son onayı tutar yazan işte yalnız ekrandan alınır.
 * - Ajana dönen cümle kartın durumundan kurulur (soylenen.ts); ajanın "yaptım" demesi hiçbir şeyi değiştirmez.
 * - Söylenen her cümle kişinin son sözünün dilindedir (soz-dili.ts); ekrandaki kart, soru ve ret panelin dilinde kalır.
 * - Görüşme tek şubeye bağlıdır: ekranın şubesi değişince açık kart ve ilk onay düşer.
 */

/** Soru sorulduktan (ya da yinelendikten) sonra yanıtı sayılacak basışın en erken başlayacağı süre */
const ILK_ONAY_OKUMA_MS = 800;
/** Ajan bundan uzun konuşuyorsa soruyu çoktan okumuştur: basış engellenmez */
const KONUSMA_KILIDI_MS = 12_000;
/** Aracın ajana yanıt vermek için beklediği en uzun süre; iş sürerse sonucu ekranda çıkar (araç tanımındaki süreden kısa) */
export const ARAC_EN_COK_MS = 25_000;
export const KOPRU_EN_COK_MS = 110_000;
/** Bu kadar süre hiçbir hareket yoksa görüşme kapanır: açık bağlantının dakikası ücretlidir */
export const SESSIZLIK_MS = 60_000;
/** Kart açıkken ajan bu kadar sessiz kaldıysa görüşmeye etkinlik bildirilir: ajan araya "orada mısınız" diye girmesin */
const ETKINLIK_BOSLUGU_MS = 5_000;
const ETKINLIK_ARASI_MS = 1_500;
/** Aracın yanıtından sonra ajanın konuşmaya başlaması için tanınan süre: etkinlik bildirimi onu susturur */
const SORU_OKUMA_PAYI_MS = 12_000;
/** Onaydan sonra kartın yeni hâlinin çizilmesi için beklenen en uzun süre */
const CIZIM_EN_COK_MS = 1_000;

export interface KartIstegi {
  arac: OpName;
  girdi: unknown;
  /** Son basışın dökümü: tek istek budur */
  soz: string;
  /** Önceki sözler, yalnız bağlam */
  onceki: string[];
  /** Görüşmede dış metin (fatura, belge, site) okunmadı */
  temiz: boolean;
  /** Bu istek için ekrandan seçilenler, alanıyla: ajan seçilen metni görmedi, girdiye panel ekler */
  secim?: Record<string, string>;
  /** Kişinin dili panelinkinden ayrıysa: sunucu söylenecek sözü bu dilde de verir */
  dil?: Dil;
}

/** `sozlu`: sorunun ya da reddin kişinin dilindeki hâli, panelin dili ayrıysa; eksik bilginin sorusu hep kişinin dilinde */
export type IslemYaniti = { tur: "kart"; kart: OpCard } | { tur: "soru"; soru: Question; sozlu?: Question } | { tur: "ret"; metin: string; sozlu?: string } | { tur: "eksik"; alanlar: string[]; soyle?: string };

export interface KopruYaniti {
  kart: OpCard | null;
  soru: Question | null;
  /** Yazılı asistanın serbest metni: ekrana yazılır, sesle okunmaz */
  metin: string;
  hata: string | null;
  /** Yazılı asistan bu yanıtta dış metin okumadı */
  temiz: boolean;
}

/** Ekrandaki kartın düğmeleri (kart-onay.ts › KartOnay) */
export interface Kumanda {
  state: OpCardState;
  busy: boolean;
  /** Kart ikinci kez soruyor */
  ikinci: boolean;
  kesinHazir: boolean;
  canUndo: boolean;
  onayla: () => Promise<void>;
  kesinYap: () => Promise<void>;
  geri: () => void;
  vazgec: () => Promise<void>;
  geriAl: () => Promise<void>;
}

export interface IsOrtami {
  /** Panelin dili: kişinin sözünden dili anlaşılana dek */
  dil: Dil;
  /** Yazılı görüşmede konuşma düğmesi yoktur: cümleler yazdırır. Verilmezse sesli */
  kanal?: "sesli" | "yazili";
  simdi: () => number;
  bekle: (ms: number) => Promise<void>;
  /** Ekranın şubesi görüşmenin başladığı şube mi */
  subeAyni: () => boolean;
  /** Görüşmenin şubesi, söylenecek hâliyle */
  subeAdi: () => string;
  kartIste: (g: KartIstegi) => Promise<IslemYaniti>;
  kopru: (g: Omit<KartIstegi, "arac" | "girdi">) => Promise<KopruYaniti>;
  kartGoster: (kart: OpCard) => void;
  /** `hemen` kartı bir kez, onay beklemeden uygular; sunucu yine kendi karar verir. Uygulamadıysa null */
  uygula: (kart: OpCard) => Promise<OpCardState | null>;
  kumanda: (id: string) => Kumanda | null;
  soruGoster: (q: Question) => void;
  metinGoster: (metin: string) => void;
  /** Konuşmanın bitişinden sonuca geçen süre (kişisel veri yok) */
  olcum: (x: { ms: number; hata: boolean }) => void;
  /** Ekrandaki durum değişmiş olabilir (`evre`) */
  degisti?: () => void;
}

/** Ekrandaki durum cümlesi */
export type Evre = "hazir" | "dinliyor" | "yaziliyor" | "calisiyor" | "konusuyor" | "onay" | "ikinciOnay";

interface Yanit {
  durum: string;
  soyle: string;
  /** Ajanın vermediği ya da biçimini tutturamadığı alanlar (yalnız ad) */
  eksik?: string[];
}

export interface IsOturumu {
  /** Ajanın çağıracağı araçlar; dönen metin JSON `{durum, soyle}` (eksik girdide alan adları da) */
  araclar: Readonly<Record<string, (girdi: unknown) => Promise<string>>>;
  bas: () => void;
  birak: () => void;
  dokum: (metin: string) => void;
  yaz: (metin: string) => void;
  /** Sorunun düğmesine dokunuldu: tam metin kişinin sözü olarak deftere girer; ajana gidecek olan döner (ajan-kapisi.ts) */
  sec: (soru: Question, deger: string) => AjanaGiden;
  /** Ajanın söylediği yalnız hareket sayılır */
  ajanSoyledi: (metin: string) => void;
  konusuyor: (evet: boolean) => void;
  /** Ajanın sunucu aracı yanıt aldı */
  aracOkudu: (ad: string) => void;
  /** Konuşmaya dış metin girdi (belge) */
  kirlet: () => void;
  /** Ekrandaki kartın durumu değişti (söz ya da dokunuş) */
  kartGuncellendi: (id: string) => void;
  subeDegisti: () => void;
  /** Görüşme bitti: kartlar ekranda kalır, sözle onay ve kendiliğinden uygulama biter */
  kapat: () => void;
  /** Kişi yazı yazıyor: yalnız hareket */
  kipirdadi: () => void;
  evre: () => Evre;
  /** Kişinin son sözünün dili (belli değilse önceki sözününki, o da yoksa panelin) */
  dil: () => Dil;
  /** Sözle onaylanabilecek kartın kimliği; bekleyen kart yoksa ya da kartı başka görüşme açtıysa null */
  acikKart: () => string | null;
  /** Kart açık ve ajan sustu: görüşmeye şimdi etkinlik bildirilsin mi (evetse bir süre yeniden istenmez). Sessizliği uzatmaz */
  canliTut: () => boolean;
  sessizMi: () => boolean;
}

/** Sözün sonucu: istek olabilir mi, onay olarak işlendi mi, söylenecek sabit cümle var mı */
/**
 * `hal`: karar verilirken kartın hâli. Kart sonra ekrandan ilerlediyse kararın cümlesi eskimiştir, söylenmez. `kart`: kararın
 * ilgilendirdiği kart (geri alınan ya da yapılamayan iş); yazmıyorsa son kart. `durum`: cümle kartın durumunu anlatmıyorsa. `olmadi`: cümle
 * "yapılamadı" diyor
 */
type SozKarari = { tur: "soz"; islendi: boolean; soyle?: string; hal?: string; kart?: string; durum?: string; olmadi?: true };
type Karar = { tur: "yok" } | SozKarari;

interface KartIzi {
  gosterildi: number;
  /** İkinci soru ekrana çıktı */
  ikinciAni: number | null;
  /** Kartı açan söz */
  soz: number;
}

const DURUM_ADI: Readonly<Record<OpCardState["status"], string>> = {
  pending: "onay_bekliyor",
  running: "suruyor",
  done: "yapildi",
  failed: "olmadi",
  cancelled: "vazgecildi",
  expired: "suresi_doldu",
  undoing: "suruyor",
  undone: "geri_alindi",
  unknown: "belirsiz",
};

/** Kişiye soru soran iş yanıtları: ret de sorabilir ("sorun olarak işaretleyelim mi?") */
const IS_SORUSU: ReadonlySet<string> = new Set(["soru", "eksik", "ret"]);
/** Son sözü soru olmayan iş (yazılı yanıt, hata, süresi dolan istek): sonraki "evet"in kime olduğu belli değil */
const SORUSUZ = "";

/** Yalnız ekranla ilgili ya da yanıtı kendi kodumuzdan gelen araçlar konuşmayı kirletmez */
const EKRAN_ARACLARI: ReadonlySet<string> = new Set([...ISTEMCI_ARAC_ADLARI, ...DOGRUDAN_ARACLAR, PANEL_ASISTANI_ARACI, KART_DURUMU_ARACI]);

export function isOturumu(o: IsOrtami): IsOturumu {
  let konusulan = o.dil;
  const yazili = o.kanal === "yazili";
  /** Kişinin dilindeki cümleler; `mk` kanala göre değişenler */
  const m = () => soyleMetin(konusulan);
  const mk = () => m()[yazili ? "yazili" : "sesli"];
  const duyuldu = (metin: string) => void (konusulan = sozDili(metin) ?? konusulan);
  const defter = sozDefteri();
  const kararlar = new Map<number, Promise<Karar>>();
  const yanitlar = new Map<string, Promise<Yanit>>();
  /** Yanıt verildiği andaki son soru: yinelenen çağrıda aradan başka soru geçti mi */
  const yanitSorusu = new Map<string, unknown>();
  const izler = new Map<string, KartIzi>();
  /** Ajan konuşurken başlayan basışların anı (`Soz.basladi`) */
  const konusurken = new Set<number>();
  /** Sözle onaylanabilecek tek kart: son açılan */
  let acik: string | null = null;
  /** Kişiye en son sorulan soru. `kart` null: işin kendi sorusu (seçenekli soru, eksik bilgi, ret); SORUSUZ: sahibi belli değil */
  let sonSoru: { kart: string | null; an: number } = { kart: null, an: -Infinity };
  /** Bu görüşmenin açmadığı, ekranda soran kartlar (önceki görüşmenin kartı, belge kartı): kaçıncı kez sorduğu */
  const yabanci = new Map<string, 1 | 2>();
  /** Sırada bekleyen ya da yanıtı gelmemiş iş istekleri */
  let yolda = 0;
  let kirli = false;
  let kapali = false;
  let konusmaBasi: number | null = null;
  let hareket = o.simdi();
  let suren = 0;
  /** Son etkinlik bildirimi */
  let bildirildi = 0;
  /** Araç yanıtladı, ajan daha konuşmadı */
  let okunacak = false;
  /** Kişi bir şey söyledi, ajan daha yanıtlamadı: düşünüyor */
  let dusunuyor = false;
  let kuyruk: Promise<unknown> = Promise.resolve();
  /** Ekrandaki son soru. `arac` null: yazılı asistan sordu, hangi işin sorusu olduğu belli değil */
  let sorulan: { soru: Question; arac: OpName | null; secim: Record<string, string>; soz: number; an: number } | null = null;
  /** Son dokunuşun seçtikleri; yalnız o sözün isteğine eklenir */
  /** Ekrandaki sorunun seçeneğine dokunularak söylenen sözler */
  const secimler = new Set<number>();
  let secilen: { soz: number; arac: OpName; secim: Record<string, string> } | null = null;

  const kipirda = () => {
    hareket = o.simdi();
    o.degisti?.();
  };
  const halOf = (id: string): OpCardState | null => o.kumanda(id)?.state ?? null;
  const acikKumanda = (): Kumanda | null => {
    const k = acik ? o.kumanda(acik) : null;
    return k?.state.status === "pending" ? k : null;
  };

  /** Ajana durumu söylenecek kart: açık olan, yoksa son açılan */
  const sonKart = (): string | undefined => acik ?? [...izler.keys()].at(-1);
  const sonHal = (id = sonKart()): string => {
    const k = id ? o.kumanda(id) : null;
    return k ? `${id}|${k.state.status}|${k.ikinci}` : "";
  };

  /** Sözün onay anlamı; "evet aç" yalnız açan işin kartında onaydır */
  const anlami = (metin: string): OnaySozu | null => {
    const k = acikKumanda();
    return onaySozu(metin, k !== null && acanIs(k.state.card));
  };

  /** Son sorudan sonra, verilen sözden önce onay olmayan bir söz söylendi mi: söylendiyse söz o soruya yanıt olmayabilir */
  const arayaGirdi = (once: number): boolean => defter.arada(sonSoru.an, once).some((x) => anlami(x) === null);

  /** Dokunulan seçenek kendi sorusunun yanıtıdır: "Evet" yazsa da hiçbir kartı onaylamaz */
  const onayi = (soz: Soz): OnaySozu | null => (secimler.has(soz.no) ? null : anlami(soz.metin));

  /**
   * Kart açmadan dönen iş: soru sorduysa son soru onundur. Yalnız "evet" denerek istenen iş yeniden sorduysa değildir: ajan onay
   * sözünü her seferinde işe yollasa bekleyen kart sözle hiç bitmezdi, önce kartın sorusu yinelenir
   */
  const isDondu = (soz: Soz, durum: string) => {
    sonSoru = { kart: IS_SORUSU.has(durum) && onayi(soz) === null ? null : SORUSUZ, an: o.simdi() };
  };

  const kartYaniti = (state: OpCardState, soyle?: string): Yanit => {
    const k = o.kumanda(state.card.id);
    const ikinci = state.status === "pending" && k?.ikinci === true;
    // Kart yeni hâliyle daha çizilmediyse geri alınabilirlik sunucunun yanıtından
    const geriAlinir = k?.state.status === state.status ? k.canUndo : state.status === "done" && state.card.undoable && !!state.undoUntil;
    const diger = [...izler.keys()].some((id) => id !== state.card.id && halOf(id)?.status === "pending");
    return {
      durum: ikinci ? "ikinci_onay_bekliyor" : DURUM_ADI[state.status],
      soyle: soyle ?? kartSozu(state, { dil: konusulan, panel: o.dil, ikinci, geriAlinir, yazili }) + (diger && state.status !== "pending" ? m().digerKart : ""),
    };
  };
  /** Kartın sorusu ajana döndü. Son soru bu değildiyse yinelenmiştir: evet bundan sonra sayılır */
  const soruldu = (id: string) => {
    if (yolda > 0 || sonSoru.kart !== id || arayaGirdi(Infinity)) sonSoru = { kart: id, an: o.simdi() };
  };
  const subeYaniti = (): Yanit => ({ durum: "sube", soyle: m().subeDegisti(o.subeAdi()) });
  const kapandi = (): Yanit => ({ durum: "kapandi", soyle: m().agHatasi });

  /** Eylemden sonra kartın yeni hâli çizilene dek bekler */
  async function cizilsin(id: string, oldu: (k: Kumanda) => boolean) {
    const son = o.simdi() + CIZIM_EN_COK_MS;
    while (o.simdi() < son) {
      const k = o.kumanda(id);
      if (!k || (!k.busy && oldu(k))) return;
      await o.bekle(50);
    }
  }

  /** Çağrı bitti ama kart eski durumunda: sunucu reddetti, nedeni kartta yazar */
  const degismedi = (id: string, eski: OpCardState["status"]): boolean => {
    const k = o.kumanda(id);
    return !!k && !k.busy && k.state.status === eski;
  };

  async function onayIsle(soz: Soz, anlam: OnaySozu): Promise<SozKarari> {
    const k = acikKumanda();
    const id = acik;
    if (anlam === "geriAl") {
      if (k && !k.busy) return { tur: "soz", islendi: true };
      const isler = [...izler.keys()];
      // Bitmemiş işin yerine eskisi geri alınmaz
      const suren = isler.some((x) => o.kumanda(x)?.busy || ["running", "undoing"].includes(halOf(x)?.status ?? ""));
      if (yolda > 0 || suren) return { tur: "soz", islendi: true, soyle: m().sonIsSuruyor, durum: "suruyor" };
      const sonuncu = isler.at(-1);
      if (sonuncu && halOf(sonuncu)?.status === "unknown") return { tur: "soz", islendi: true, kart: sonuncu };
      // Sondan başa, geri alınabilen ilk iş
      const son = isler.findLast((x) => halOf(x)?.status === "done" && o.kumanda(x)!.canUndo);
      const g = son ? o.kumanda(son) : null;
      if (!son || !g) return { tur: "soz", islendi: true, soyle: m().geriYok };
      if (izler.get(son)!.gosterildi > soz.basladi || !sesleGeriAlinir(g.state.card)) return { tur: "soz", islendi: true, soyle: m().geriEkrandan, kart: son };
      // Söz, kart açmadan dönen iş daha yoldayken başladı: hangi işin geri alınacağı önce adıyla söylenir
      if (!sonSoru.kart && soz.basladi < sonSoru.an) return { tur: "soz", islendi: true, kart: son };
      if (!o.subeAyni()) return { tur: "soz", islendi: true, soyle: m().subeDegisti(o.subeAdi()) };
      if (!defter.kullan(soz.no)) return { tur: "soz", islendi: true };
      await g.geriAl();
      await cizilsin(son, (x) => x.state.status !== "done" && x.state.status !== "undoing");
      if (!degismedi(son, "done")) return { tur: "soz", islendi: true, kart: son };
      // Yanıt gelmediyse geri alınmış da olabilir: "alınamadı" denmez
      if (halOf(son)?.recheck) return { tur: "soz", islendi: true, kart: son, soyle: kartSozu({ card: g.state.card, status: "unknown" }, { dil: konusulan, ikinci: false, geriAlinir: false }), durum: DURUM_ADI.unknown };
      return { tur: "soz", islendi: true, kart: son, olmadi: true, soyle: reddedildiSozu(g.state.card, "geri", konusulan) };
    }
    if (!k || !id) {
      // Son soruyu bu görüşmenin açmadığı kart sordu: onu söz onaylamaz
      if (sonSoru.kart && yabanci.has(sonSoru.kart)) return { tur: "soz", islendi: true, soyle: m().ekrandan, durum: DURUM_ADI.pending };
      // Açık kart yoksa bu bir onay değil, ajanın kendi sorusuna yanıttır: istek olarak gidebilir (sunucu yine sorar)
      return { tur: "soz", islendi: false };
    }
    if (!o.subeAyni()) return { tur: "soz", islendi: true, soyle: m().subeDegisti(o.subeAdi()) };
    const bekliyor = () => bekliyorSozu(k.state.card, { dil: konusulan, panel: o.dil, ikinci: k.ikinci, yazili });
    if (k.busy) return { tur: "soz", islendi: true, soyle: bekliyor() };
    // Son soru bir işin kendi sorusuysa söz onun yanıtıdır, istek olarak gider; başka kartınkiyse kime olduğu belli değildir:
    // bekleyen kartın sorusu adıyla yinelenir (durumYaniti). Yolda iş varken neden ilerlemediği söylenir
    if (yolda > 0) return { tur: "soz", islendi: true, soyle: m().istekSuruyor };
    if (sonSoru.kart === null && soz.basladi >= sonSoru.an) return { tur: "soz", islendi: false };
    if (sonSoru.kart !== id) return { tur: "soz", islendi: true };
    if (anlam === "hayir") {
      // Kart sorulmadan başlayan söz ona yanıt değildir
      if (soz.basladi < sonSoru.an) return { tur: "soz", islendi: true };
      defter.kullan(soz.no);
      await k.vazgec();
      await cizilsin(id, (x) => x.state.status !== "pending");
      return { tur: "soz", islendi: true };
    }
    const iz = izler.get(id)!;
    const { card } = k.state;
    if (!(k.ikinci ? sesleKesinlesir(card) : sesleOnaylanir(card))) return { tur: "soz", islendi: true, soyle: m().ekrandan };
    if (arayaGirdi(soz.no)) return { tur: "soz", islendi: true };
    if (soz.basladi < sonSoru.an + ILK_ONAY_OKUMA_MS) return { tur: "soz", islendi: true, soyle: mk().erken };
    const reddedildi = () => (degismedi(id, "pending") ? { kart: id, olmadi: true as const, soyle: reddedildiSozu(card, "onay", konusulan) } : {});
    if (!k.ikinci) {
      if (!defter.kullan(soz.no)) return { tur: "soz", islendi: true, soyle: bekliyor() };
      await k.onayla();
      await cizilsin(id, (x) => x.ikinci || x.state.status !== "pending");
      if (halOf(id)?.status === "done") olc(soz, false);
      return { tur: "soz", islendi: true, ...(o.kumanda(id)?.ikinci ? {} : reddedildi()) };
    }
    if (iz.ikinciAni === null || soz.basladi < iz.ikinciAni + OP_KESIN_BEKLE_MS || konusurken.has(soz.basladi) || !k.kesinHazir) return { tur: "soz", islendi: true, soyle: mk().erken };
    if (!defter.kullan(soz.no)) return { tur: "soz", islendi: true, soyle: bekliyor() };
    await k.kesinYap();
    await cizilsin(id, (x) => x.state.status !== "pending" && x.state.status !== "running");
    olc(soz, halOf(id)?.status !== "done");
    return { tur: "soz", islendi: true, ...reddedildi() };
  }

  async function kararVer(no: number): Promise<Karar> {
    while (!defter.hazir(no, o.simdi())) {
      const s = defter.soz(no);
      if (kapali || !s || (s.bitti !== null && !s.metin && o.simdi() - s.bitti >= GEC_DOKUM_MS)) return { tur: "yok" };
      await o.bekle(100);
    }
    if (kapali) return { tur: "yok" };
    const soz = defter.soz(no)!;
    const anlam = onayi(soz);
    if (!anlam) return { tur: "soz", islendi: false };
    const x = await onayIsle(soz, anlam);
    return { ...x, hal: sonHal(x.kart) };
  }

  /** Sözün kararı bir kez verilir; dökümü gelmediği için düşen karar, döküm gelince yeniden */
  const karar = (no: number): Promise<Karar> => {
    const verilen = kararlar.get(no);
    if (verilen) return verilen;
    const k = kararVer(no).then((x) => {
      if (x.tur === "yok") kararlar.delete(no);
      return x;
    });
    kararlar.set(no, k);
    return k;
  };

  const olc = (soz: Soz, hata: boolean) => o.olcum({ ms: Math.max(0, o.simdi() - (soz.bitti ?? soz.basladi)), hata });

  /** Süreyi aşan işi beklemeyi bırakır; iş kendisi sürer, sonucu belli değildir */
  const enCok = (is: Promise<Yanit>, ms: number, asti: () => void): Promise<Yanit> => {
    let bitti = false;
    return Promise.race([
      is.finally(() => void (bitti = true)),
      o.bekle(ms).then(() => {
        if (!bitti) asti();
        return { durum: "suruyor", soyle: m().suruyor(m().istek) };
      }),
    ]);
  };

  async function kartAc(kart: OpCard, soz: Soz, gecti: () => boolean): Promise<Yanit> {
    // Yeni kart eskinin ilk onayını düşürür. Aynı işin aynı konudaki, önceki sözle açılmış kartı kapanır (yerine bu geldi) ve
    // söylenir; konusu başkaysa ayrı iştir, ekranda bekler
    const eskiId = acik;
    const eski = acikKumanda();
    if (eski && eskiId) {
      const ayniIs = eski.state.card.tool === kart.tool && sadeMetin(eski.state.card.subject) === sadeMetin(kart.subject);
      if (ayniIs && izler.get(eskiId)!.soz !== soz.no) {
        await eski.vazgec();
        await cizilsin(eskiId, (x) => x.state.status !== "pending");
      } else if (eski.ikinci) eski.geri();
    }
    const eskiHali = eski && eskiId ? halOf(eskiId)?.status : undefined;
    const once = eskiHali === "cancelled" ? m().oncekiKapandi : eskiHali === "pending" ? `${m().digerKart.trim()} ` : "";
    o.kartGoster(kart);
    izler.set(kart.id, { gosterildi: o.simdi(), ikinciAni: null, soz: soz.no });
    acik = kart.id;
    // Ajanın artık söylemeyeceği kart sorulmuş sayılmaz: "evet"ten önce adıyla sorulur
    sonSoru = { kart: gecti() ? SORUSUZ : kart.id, an: o.simdi() };
    const kendiliginden = kart.sinif === "hemen" && !kapali && !gecti() && o.subeAyni() && defter.son()?.no === soz.no && defter.kullan(soz.no);
    const son = kendiliginden ? await o.uygula(kart) : null;
    const y = kartYaniti(son ?? halOf(kart.id) ?? { card: kart, status: "pending" });
    // Bitmiş kartın cümlesi öteki bekleyeni zaten sonunda söyler
    return once && (y.durum === "onay_bekliyor" || eskiHali === "cancelled") ? { ...y, soyle: once + y.soyle } : y;
  }

  /** İş isteyen iki aracın ortak yolu: söz → kuyruk → istek → kart. `gec`: ajana yanıt çoktan verildi */
  async function iste(anahtar: string, enCokMs: number, gecti: () => boolean, calis: (soz: Soz, temiz: boolean, gec: () => boolean) => Promise<Yanit>): Promise<Yanit> {
    if (kapali) return kapandi();
    if (!o.subeAyni()) return subeYaniti();
    const no = defter.son()?.no;
    if (no === undefined) return { durum: "soz_yok", soyle: mk().duyamadim };
    const k = await karar(no);
    if (kapali) return kapandi();
    if (k.tur === "yok") return { durum: "soz_yok", soyle: mk().duyamadim };
    // Onay olarak işlenen söz yeni bir istek değildir: ajana kartın durumu döner
    if (k.islendi) return durumYaniti(k, gecti);
    const tekil = `${no}|${anahtar}`;
    const onceki = yanitlar.get(tekil);
    if (onceki) {
      const y = await onceki;
      if (yanitSorusu.get(tekil) !== sonSoru) sonSoru = { kart: SORUSUZ, an: o.simdi() };
      return y;
    }
    yolda++;
    const sira = kuyruk
      .then(async () => {
        if (kapali) return kapandi();
        if (!o.subeAyni()) return subeYaniti();
        let asildi = false;
        const soz = defter.soz(no)!;
        return enCok(calis(soz, !kirli, () => asildi || gecti()), enCokMs, () => {
          asildi = true;
          // Sıra ilerler; yanıtı gelmeyen iş dış metin okumuş olabilir
          kirli ||= anahtar === PANEL_ASISTANI_ARACI;
          sonSoru = { kart: SORUSUZ, an: o.simdi() };
        });
      })
      .finally(() => void yolda--);
    const sonra = () => undefined;
    kuyruk = sira.then(sonra, sonra);
    yanitlar.set(tekil, sira);
    void sira.then(() => yanitSorusu.set(tekil, sonSoru), () => {});
    return sira;
  }

  const soruGoster = (soru: Question, arac: OpName | null, soz: Soz, secim: Record<string, string> = {}) => {
    sorulan = { soru, arac, secim, soz: soz.no, an: o.simdi() };
    o.soruGoster(soru);
  };

  const agHatasi = (soz: Soz): Yanit => {
    olc(soz, true);
    return { durum: "hata", soyle: m().agHatasi };
  };

  /** Kart açmayan yanıt: ajan artık söylemeyecekse ve ekranda izi yoksa cümlesi ekrana yazılır */
  const kartsiz = (soz: Soz, yanit: Yanit, gec: boolean, ekranda: boolean): Yanit => {
    if (gec && !ekranda) o.metinGoster(yanit.soyle);
    isDondu(soz, gec && yanit.durum !== "soru" ? "yanit_ekranda" : yanit.durum);
    return yanit;
  };

  const kartIste = (arac: OpName, girdi: unknown, gecti: () => boolean) =>
    iste(`${arac}|${JSON.stringify(girdi)}`, ARAC_EN_COK_MS, gecti, async (soz, temiz, gec) => {
      let y: IslemYaniti;
      // Yanıt gelene dek dil değişebilir: sunucunun cümlesi istendiği dildedir
      const dil = konusulan;
      const panelDili = dil === o.dil;
      const secim = secilen?.soz === soz.no && secilen.arac === arac ? secilen.secim : undefined;
      try {
        y = await o.kartIste({ arac, girdi, soz: soz.metin, onceki: defter.onceki(soz.no), temiz, ...(secim ? { secim } : {}), ...(panelDili ? {} : { dil }) });
      } catch {
        return kartsiz(soz, agHatasi(soz), gec(), false);
      }
      if (!o.subeAyni()) return subeYaniti();
      let yanit: Yanit;
      if (y.tur === "kart") yanit = await kartAc(y.kart, soz, gec);
      else if (y.tur === "soru") {
        soruGoster(y.soru, arac, soz, secim);
        // Panelin dilindeki metin başka dilde konuşana okunmaz
        const sozlu = panelDili ? y.soru : y.sozlu;
        yanit = { durum: "soru", soyle: sozlu ? soruSozu(sozlu, arac, dil) : soyleMetin(dil).secenekEkranda };
      } else if (y.tur === "eksik") {
        // Bu işin az önceki seçenekli sorusuna söylenen ad bulunamadı: seçenekler ekrana yeniden gelir (araya giren söz düğmeleri kapatır)
        const q = DILLER.some((d) => y.soyle === soyleMetin(d).kayitYok) && sorulan?.arac === arac && !defter.arada(sorulan.an, soz.no).length ? sorulan : null;
        if (q && q.soz !== soz.no) soruGoster(q.soru, arac, soz, q.secim);
        yanit = q ? { durum: "soru", soyle: m().secenektenSec } : { durum: "eksik", soyle: y.soyle ?? m().eksik, eksik: y.alanlar };
      } else {
        o.metinGoster(y.metin);
        yanit = { durum: "ret", soyle: retSozu(panelDili ? y.metin : (y.sozlu ?? ""), arac, dil) };
      }
      if (y.tur !== "kart") kartsiz(soz, yanit, gec(), yanit.durum !== "eksik");
      olc(soz, yanit.durum === "olmadi" || yanit.durum === "belirsiz");
      return yanit;
    });

  const kopru = (gecti: () => boolean) =>
    iste(PANEL_ASISTANI_ARACI, KOPRU_EN_COK_MS, gecti, async (soz, temiz, gec) => {
      let y: KopruYaniti;
      try {
        y = await o.kopru({ soz: soz.metin, onceki: defter.onceki(soz.no), temiz });
      } catch {
        return kartsiz(soz, agHatasi(soz), gec(), false);
      }
      if (!y.temiz) kirli = true;
      if (!o.subeAyni()) return subeYaniti();
      if (y.metin) o.metinGoster(y.metin);
      let yanit: Yanit;
      if (y.hata !== null) {
        o.metinGoster(y.hata);
        yanit = { durum: "hata", soyle: m().kopruOlmadi };
      } else if (y.kart) yanit = await kartAc(y.kart, soz, gec);
      else if (y.soru) {
        soruGoster(y.soru, null, soz);
        // Sorunun hangi işe ait olduğu belli değil: seçenekler yalnız ekranda
        yanit = { durum: "soru", soyle: m().secenekEkranda };
      } else yanit = { durum: "yanit_ekranda", soyle: m().yanitEkranda };
      if (y.hata !== null || !y.kart) kartsiz(soz, yanit, gec(), true);
      olc(soz, y.hata !== null || yanit.durum === "olmadi" || yanit.durum === "belirsiz");
      return yanit;
    });

  /** Son kartın durumu; `k`: son sözün kararı */
  function durumYaniti(k: Karar, gecti: () => boolean = () => false): Yanit {
    const id = (k.tur === "soz" ? k.kart : undefined) ?? sonKart();
    const state = id ? halOf(id) : null;
    const soyle = k.tur === "soz" && k.hal === sonHal(id) ? k.soyle : undefined;
    const durum = k.tur === "soz" && soyle && k.durum ? { durum: k.durum } : {};
    if (!id || !state) return { durum: "kart_yok", soyle: soyle ?? m().kartYok, ...durum };
    if (soyle) {
      // Başka kartın yapılamadığını yeni duydu: sonraki "evet" önceki soruya sayılmaz, o kartın sorusu adıyla yinelenir
      if (k.tur === "soz" && k.olmadi && sonSoru.kart && sonSoru.kart !== id) sonSoru = { kart: SORUSUZ, an: o.simdi() };
      return { ...kartYaniti(state, soyle), ...durum };
    }
    const islendi = k.tur === "soz" && k.islendi;
    if (state.status === "pending") {
      // Dökümü gelmeyen basış sürerken kart ikinci soruya geçtiyse kişi soruyu daha duymadı
      if (k.tur === "yok") return kartYaniti(state, (izler.get(id)!.ikinciAni ?? 0) > defter.son()!.basladi ? undefined : mk().duyamadim);
      if (!gecti()) soruldu(id);
      return kartYaniti(state, islendi ? undefined : bekliyorSozu(state.card, { dil: konusulan, panel: o.dil, ikinci: o.kumanda(id)!.ikinci, yazili }));
    }
    // "Limonatayı geri al": işletilmedi; "yapıldı" demek geri alınmış sanılmasına yol açar
    const geriIstedi = !islendi && state.status === "done" && geriAlGeciyor(defter.son()?.metin ?? "") && o.kumanda(id)!.canUndo;
    return kartYaniti(state, geriIstedi ? (sesleGeriAlinir(state.card) ? mk().geriAlinmadi : m().geriEkrandan) : undefined);
  }

  async function kartDurumu(_: unknown, gecti: () => boolean): Promise<Yanit> {
    if (kapali) return kapandi();
    const son = defter.son();
    const k: Karar = son ? await karar(son.no) : { tur: "soz", islendi: false };
    return !o.subeAyni() && !acik ? subeYaniti() : durumYaniti(k, gecti);
  }

  const arac = (enCokMs: number, calis: (girdi: unknown, gecti: () => boolean) => Promise<Yanit>) => async (girdi: unknown) => {
    let gecti = false;
    suren++;
    kipirda();
    try {
      return JSON.stringify(await enCok(calis(girdi, () => gecti), enCokMs, () => void (gecti = true)));
    } finally {
      suren--;
      okunacak = true;
      kipirda();
    }
  };

  const araclar: Record<string, (girdi: unknown) => Promise<string>> = {
    ...Object.fromEntries(DOGRUDAN_ARACLAR.map((ad) => [ad, arac(ARAC_EN_COK_MS, (girdi, gecti) => kartIste(ad, girdi, gecti))])),
    [PANEL_ASISTANI_ARACI]: arac(KOPRU_EN_COK_MS, (_, gecti) => kopru(gecti)),
    [KART_DURUMU_ARACI]: arac(ARAC_EN_COK_MS, kartDurumu),
  };

  return {
    araclar,
    bas() {
      const t = o.simdi();
      defter.bas(t);
      kipirda();
      if (konusmaBasi !== null && t - konusmaBasi < KONUSMA_KILIDI_MS) konusurken.add(t);
    },
    birak() {
      const no = defter.birak(o.simdi());
      kipirda();
      if (no !== null) void karar(no);
    },
    dokum(metin) {
      const s = defter.dokum(metin, o.simdi());
      if (s) duyuldu(metin);
      dusunuyor ||= s !== null;
      kipirda();
      if (s && s.bitti !== null) void karar(s.no);
    },
    yaz(metin) {
      duyuldu(metin);
      const no = defter.yaz(metin, o.simdi());
      dusunuyor = true;
      kipirda();
      void karar(no);
    },
    sec(soru, deger) {
      const q = sorulan?.soru === soru ? sorulan : null;
      const gizli = !q?.arac || secenekGizli(soru, q.arac);
      const no = defter.yaz(deger, o.simdi());
      secimler.add(no);
      dusunuyor = true;
      // Açık seçeneği ajan görür ve aracı onunla çağırır; gizlisini (önceki sorularınki de) bilmez
      const secim = { ...q?.secim, ...(gizli ? { [soru.field]: deger } : {}) };
      secilen = q?.arac && Object.keys(secim).length ? { soz: no, arac: q.arac, secim } : null;
      kipirda();
      void karar(no);
      return { tur: "secenek", metin: deger, gizli };
    },
    ajanSoyledi() {
      okunacak = dusunuyor = false;
      kipirda();
    },
    konusuyor(evet) {
      konusmaBasi = evet ? (konusmaBasi ?? o.simdi()) : null;
      if (evet) okunacak = dusunuyor = false;
      kipirda();
    },
    aracOkudu(ad) {
      kipirda();
      if (!EKRAN_ARACLARI.has(ad) && !dogrudanAracMi(ad) && disMetinOkur(ad)) kirli = true;
    },
    kirlet: () => void (kirli = true),
    kartGuncellendi(id) {
      const iz = izler.get(id);
      const k = o.kumanda(id);
      if (iz && k) {
        // İkinci soru ekranda açıldı: hangi kartın olursa olsun son soru odur
        if (k.ikinci && iz.ikinciAni === null) sonSoru = { kart: id, an: o.simdi() };
        iz.ikinciAni = k.ikinci ? (iz.ikinciAni ?? o.simdi()) : null;
      } else if (k?.state.status !== "pending") yabanci.delete(id);
      else if (k.ikinci || !k.busy) {
        // Bu görüşmenin açmadığı kart ekrana geldi ya da ikinci kez sordu: son soru odur
        const kez = k.ikinci ? 2 : 1;
        if ((yabanci.get(id) ?? 0) < kez) sonSoru = { kart: id, an: o.simdi() };
        yabanci.set(id, kez);
      }
      kipirda();
    },
    subeDegisti() {
      if (o.subeAyni()) return;
      for (const id of izler.keys()) {
        const k = o.kumanda(id);
        if (k?.state.status === "pending") void k.vazgec();
      }
      acik = null;
    },
    kapat() {
      kapali = true;
    },
    kipirdadi: kipirda,
    dil: () => konusulan,
    evre() {
      if (kapali) return "hazir";
      const son = defter.son();
      if (son?.bitti === null) return "dinliyor";
      if (suren > 0) return "calisiyor";
      if (konusmaBasi !== null) return "konusuyor";
      if (son && !son.metin && o.simdi() - son.bitti! < GEC_DOKUM_MS) return "yaziliyor";
      const k = acikKumanda();
      return !k ? "hazir" : k.ikinci ? "ikinciOnay" : "onay";
    },
    acikKart: () => (kapali || !acikKumanda() ? null : acik),
    canliTut() {
      const t = o.simdi();
      if (kapali || suren > 0 || dusunuyor || konusmaBasi !== null || defter.son()?.bitti === null || !acikKumanda()) return false;
      if (t - hareket < (okunacak ? SORU_OKUMA_PAYI_MS : ETKINLIK_BOSLUGU_MS) || t - bildirildi < ETKINLIK_ARASI_MS) return false;
      bildirildi = t;
      return true;
    },
    sessizMi: () => suren === 0 && konusmaBasi === null && defter.son()?.bitti !== null && o.simdi() - hareket >= SESSIZLIK_MS,
  };
}
