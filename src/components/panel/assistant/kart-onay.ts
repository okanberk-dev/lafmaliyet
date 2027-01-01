"use client";

import { useEffect, useRef, useState } from "react";

import { useDil } from "@/components/dil/dil-saglayici";
import { BRANCH_LEAVE } from "@/components/ui/leave-guard";
import { kartMetin } from "@/lib/assistant/kart-metin";
import { typedAmountMatches } from "@/lib/assistant/op-contract";
import {
  afterReread,
  awaitsResult,
  cardExpired,
  confirmAmountsOf,
  isSettled,
  kartDili,
  OP_IKINCI_EN_COK_MS,
  OP_KESIN_BEKLE_MS,
  serverCard,
  type OnayIstegi,
  type OpCardState,
  type OpOutcome,
} from "@/lib/assistant/ops";
import { sonucMetin } from "@/lib/assistant/sonuc-metin";
import { BRANCH_PARAM } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { tasiniyorKoduMu, tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { istekCumlesi, kodlu } from "@/lib/uyari/cumle";
import { istekHatasi } from "@/lib/uyari/siniflandir";
import { cancelAssistantOp, confirmAssistantOp, readAssistantOp, undoAssistantOp } from "@/server/actions/assistant-ops";

/**
 * Onay kartının akışı (docs/ASISTAN-ISLEMLER.md § 1.3a): yazılı sohbetin ve sesli asistanın kartı aynı kancayı kullanır, yalnız
 * çizimleri ayrıdır (op-card.tsx).
 *
 * - `kendiligindenUygula`: yalnız canlı akıştan gelen `hemen` kart, kimlik başına bir kez. Geçmişten, öneriden, sekmeden geri
 *   yüklenen ya da belgeden hazırlanan kart için ÇAĞRILMAZ; onlar Onayla'yı bekler.
 * - `useKartOnay`: Onayla (iki kez sorulan işte yalnız birinci onay), Kesin yap (tek kullanımlık anahtarla), Vazgeç, Geri al.
 *   Birinci onayın anahtarı yalnız burada, bellekte durur: sayfa yenilenince kart ilk adıma döner.
 * - Yazabilecek bir çağrının yanıtı gelmezse (bağlantı koptu ya da YANIT_EN_COK_MS doldu) kart "sonucu belirsiz" olur ve çağrı
 *   yinelenmez: kişi "Sonucu denetle"ye basar.
 *   Birinci onay hiçbir şey yazmaz, onun yanıtı gelmezse kart beklemeye döner.
 * - Şube görünümünü değiştiren kart (ve geri alması) şube seçicisi gibi önce açık formu sorar: kaydedilmemiş değişiklik varsa
 *   hiçbir şey çağrılmaz, formun kendi penceresi açılır. Görünüm değişmeyecekse sorulmaz; "Kaydetmeden geç" görünümü kartın
 *   dışından değiştirir, kart onu panelin şubesinden (`sube`) anlar.
 */

/** Doğrulaması ya da geri alması süren kart bu kadar sonra yeniden okunur (doğrulamada sunucu en geç 12 sn'de "doğrulanamadı" der) */
const CHECK_AGAIN_MS = 3000;

/** Sunucunun yanıtı en çok bu kadar beklenir: asılı kalan çağrı kartı ve görüşmeyi tutmaz, yanıtı gelmemiş sayılır */
export const YANIT_EN_COK_MS = 60_000;

/** Eylemin yanıtı; süresi dolarsa fırlatır. Geç gelen yanıt okunmaz: kart sonucu sunucudan denetler */
function sureli<T>(eylem: Promise<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([eylem, new Promise<never>((_, ret) => (t = setTimeout(() => ret(new Error("timeout")), YANIT_EN_COK_MS)))]).finally(() => clearTimeout(t));
}

type Is = "confirm" | "cancel" | "undo";

/** Eylemin yanıtı → kartın yeni hâli */
export function sonucHali(state: OpCardState, out: OpOutcome, is: Is): OpCardState {
  if (out.status === "refused") {
    // Hiçbir şey yapılmadı. Plan zaten işlenmişse (ağ hatasından sonra yeniden deneme, başka sekme) sunucu gerçek
    // durumunu verir: kart onu gösterir (yapıldıysa Geri al da gelir); yoksa önceki durumunda kalır, ileti görünür
    if (out.current) return serverCard(state, out.current, out.message, out.steps);
    return { ...state, status: is === "undo" ? "done" : "pending", message: out.message };
  }
  return {
    ...state,
    status: out.status,
    message: out.message,
    undoUntil: out.undoUntil ?? (out.status === "done" ? state.undoUntil : null),
    // Geri alma düşerse kart yapılmış kalır: önceki doğrulama uyarısı da
    verify: out.status === "done" ? (out.verify ?? state.verify) : undefined,
    // Çok adımlı planda adımların durumu (yanıtta yoksa öncekiler)
    ...(out.steps ? { steps: out.steps } : {}),
  };
}

/** Yanıt gelmedi. `yazar`: çağrı işi yapmış olabilir. Panel taşınırken plan tüketilemeden düşer, hiçbir şey yapılmamıştır */
export function yanitsizHal(state: OpCardState, e: unknown, is: Is, yazar: boolean, dil: Dil): OpCardState {
  const m = kartMetin(dil).kart;
  const tasiniyor = tasiniyorKoduMu(e);
  if (is === "confirm" && yazar && !tasiniyor) return { ...state, status: "unknown", message: m.belirsizYanit, recheck: true };
  // Geri almanın sonucu da belli değildir: düğmesi kalır, `recheck` bunu söyler
  return { ...state, status: is === "undo" ? "done" : "pending", message: tasiniyor ? tasiniyorMetin(dil).ileti : m.yanitYok, ...(is === "undo" && !tasiniyor ? { recheck: true } : {}) };
}

/** Sunucudan okunan durum → kartın yeni hâli. İş orada daha sürüyorsa sonuç belli değildir: kart yeniden denetlenebilir kalır */
function okunanHal(state: OpCardState, out: OpOutcome): OpCardState {
  if (!out.current) return { ...state, recheck: undefined, message: out.message };
  return { ...serverCard(state, out.current, out.message, out.steps), ...(out.current.status === "running" ? { recheck: true } : {}) };
}

/** "Sonucu denetle" de düştü: kart belirsiz kalır, nedeni yazar; yeniden denetlenebilir */
function okunamadi(state: OpCardState, e: unknown, dil: Dil): OpCardState {
  const m = kartMetin(dil).kart;
  const h = istekHatasi(e, { gitmedi: false });
  // "Yeniden deneyin" işin kendisi sanılabilir: yeniden yapılacak olan yalnız denetlemektir
  const neden = h.kapali || h.kod === "P-112" ? istekCumlesi(h, "oku", dil) : kodlu(m.yenidenDenetle, h.kod, h.kayit, dil);
  return { ...state, message: `${m.denetlenemedi} ${neden}` };
}

/** Görünümü değiştirecek karttan önce açık form sorulur (branch-picker.tsx'teki olay ve adres). `true`: form geçişi durdurdu */
function formDurdurdu(card: OpCardState["card"], hedef: "once" | "sonra"): boolean {
  if (!card.gorunum) return false;
  const q = new URLSearchParams(window.location.search);
  q.set(BRANCH_PARAM, card.gorunum[hedef]);
  return !window.dispatchEvent(new CustomEvent(BRANCH_LEAVE, { cancelable: true, detail: `${window.location.pathname}?${q}` }));
}

/**
 * Basınca görünüm değişmeyecek: panel zaten hedefte, ya da arada başka görünüme geçildi ve sunucu geri almayı reddedecek
 * (doğrulaması tutmayan kartı okuduğu görünümden geri alır). Emin olunamayan her durumda form sorulur
 */
const gorunumAyni = ({ card: { gorunum }, verify }: OpCardState, is: Is, sube: string | undefined): boolean =>
  !!gorunum && sube !== undefined && (sube === gorunum[is === "undo" ? "once" : "sonra"] || (is === "undo" && verify !== "mismatch" && sube !== gorunum.sonra));

/** Kartın iletisi: form bırakılıp görünüm değiştiyse artık formu söylemez */
export function kartIletisi({ card: { gorunum }, status, message }: OpCardState, sube: string | undefined, dil: Dil): string | undefined {
  if (!gorunum || sube !== gorunum[status === "done" ? "once" : "sonra"]) return message;
  return message === kartMetin.tr.kart.kaydedilmemis || message === kartMetin.en.kart.kaydedilmemis ? kartMetin(dil).kart.gorunumDegisti : message;
}

/** Bu sayfada kendiliğinden uygulanmış kartlar: aynı kart ikinci kez gelse de yeniden çağrılmaz */
const uygulananlar = new Set<string>();

/**
 * Canlı akıştan yeni gelen kart: `hemen` ise Onayla beklemeden bir kez uygulanır ve son hâli döner; değilse null (kart onay
 * bekler). Kararı yine sunucu verir: o anki sınıf `hemen` değilse hiçbir aşama yazılmaz, kart Onayla'yla kalır
 */
export async function kendiligindenUygula(card: OpCardState["card"], onChange: (next: OpCardState) => void, dil: Dil, kanal: OnayIstegi["kanal"] = "ekran"): Promise<OpCardState | null> {
  if (card.sinif !== "hemen" || cardExpired(card) || uygulananlar.has(card.id)) return null;
  uygulananlar.add(card.id);
  if (formDurdurdu(card, "sonra")) {
    const bekleyen: OpCardState = { card, status: "pending", message: kartMetin(dil).kart.kaydedilmemis };
    onChange(bekleyen);
    return bekleyen;
  }
  const state: OpCardState = { card, status: "running" };
  onChange(state);
  let next: OpCardState;
  try {
    next = sonucHali(state, await sureli(confirmAssistantOp(card.id, [], { niyet: "kendiliginden", kanal })), "confirm");
  } catch (e) {
    next = yanitsizHal(state, e, "confirm", true, dil);
  }
  onChange(next);
  return next;
}

/** Ekranda duran ikinci soru (anahtarı kancada kalır). `kisisel`: kişiye bağlı tutar içerir, sesli okunmaz */
export interface IkinciSoru {
  soru: string;
  kisisel: boolean;
}

export interface KartOnay {
  /** Süren çağrı; `check`: "Sonucu denetle" */
  busy: Is | "check" | null;
  /** Birinci onay alındı, kart ikinci kez soruyor */
  ikinci: IkinciSoru | null;
  /** Kesin yap'a basılabilir (soru en az OP_KESIN_BEKLE_MS durdu, tutarlar tuttu) */
  kesinHazir: boolean;
  /** Yeniden yazılan tutarlar (yalnız yüksek riskli kartta; sırası confirmAmountsOf) */
  typed: string[];
  setTyped: (next: string[]) => void;
  expired: boolean;
  canUndo: boolean;
  /** İlk onay. İki kez sorulan işte yazmaz: `ikinci` dolar. `kanal` verilmezse kancanınki */
  onayla: (kanal?: OnayIstegi["kanal"]) => Promise<void>;
  /** İkinci onay: yazan çağrı */
  kesinYap: (kanal?: OnayIstegi["kanal"]) => Promise<void>;
  /** İkinci sorudan ilk adıma döner (yazılan tutarlar kalır) */
  geri: () => void;
  vazgec: () => Promise<void>;
  geriAl: () => Promise<void>;
  /** Yanıtı gelmeyen kartın gerçek durumunu okur; hiçbir şey yazmaz */
  denetle: () => Promise<void>;
}

/** `sube`: panelin o anki görünümü; bilinmiyorsa görünüm kartı formu her zaman sorar */
export function useKartOnay(state: OpCardState, onChange: (next: OpCardState) => void, kanal: OnayIstegi["kanal"] = "ekran", sube?: string): KartOnay {
  const { card, status } = state;
  const dil = useDil();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<KartOnay["busy"]>(null);
  const [ikinci, setIkinci] = useState<(IkinciSoru & { anahtar: string }) | null>(null);
  const [beklendi, setBeklendi] = useState(false);
  const amounts = confirmAmountsOf(card);
  const [typed, setTyped] = useState<string[]>(() => amounts.map(() => ""));
  const tutarlarTuttu = amounts.every((a, i) => typedAmountMatches(typed[i] ?? "", a.amount, kartDili(card)));

  // Süre ve geri al penceresi: kart açıkken dakikada birkaç kez, kartın süresi dolduğu anda ayrıca bakılır (düğmeler
  // zamanında kapansın)
  useEffect(() => {
    if (isSettled(status) && !(status === "done" && state.undoUntil)) return;
    const bak = () => setNow(Date.now());
    const t = setInterval(bak, 15_000);
    const son = status === "pending" ? setTimeout(bak, Math.max(0, Date.parse(card.expiresAt) - Date.now()) + 50) : undefined;
    return () => {
      clearInterval(t);
      clearTimeout(son);
    };
  }, [status, state.undoUntil, card.expiresAt]);

  // Sekmeden geri yüklenen, işlem sürerken kalmış kart: planın gerçek durumu bir kez sunucudan okunur
  useEffect(() => {
    if (!state.recheck) return;
    let live = true;
    readAssistantOp(card.id)
      .then((out) => {
        if (live) onChange(okunanHal(state, out));
      })
      .catch((e) => {
        if (live) onChange(okunamadi(state, e, dil));
      });
    return () => {
      live = false;
    };
    // Yalnız ilk çizimde (kartın kimliği değişmez)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id]);

  // Doğrulama ya da geri alma sürerken okunan kart (yanıtı gelmeyen dokunuş, başka sekme): sonucu çıkınca gösterir
  const rereads = useRef(0);
  useEffect(() => {
    if (busy || !awaitsResult(state)) {
      rereads.current = 0;
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      rereads.current++;
      // Düşen okuma kartı bitirmez (telefonda bağlantı bir an kesilir): sayaç dolana dek yeniden denenir
      readAssistantOp(card.id)
        .catch(() => null)
        .then((out) => {
          if (live) onChange(afterReread(state, rereads.current, out, dil));
        });
    }, CHECK_AGAIN_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [busy, card.id, state, onChange, dil]);

  // İkinci soru: Kesin yap kısa süre kapalı durur; süresi geçen anahtarla beklenmez, kart ilk adıma döner
  const son = useRef({ state, onChange });
  useEffect(() => {
    son.current = { state, onChange };
  });
  useEffect(() => {
    if (!ikinci) return;
    const ac = setTimeout(() => setBeklendi(true), OP_KESIN_BEKLE_MS);
    const kapat = setTimeout(() => {
      setIkinci(null);
      const x = son.current;
      if (x.state.status === "pending") x.onChange({ ...x.state, message: sonucMetin(dil).onay.bastan });
    }, OP_IKINCI_EN_COK_MS);
    return () => {
      clearTimeout(ac);
      clearTimeout(kapat);
    };
  }, [ikinci, dil]);

  const cagir = async (is: Is, anahtar?: string, iz: OnayIstegi["kanal"] = kanal) => {
    if (busy) return;
    if (is !== "cancel" && !gorunumAyni(state, is, sube) && formDurdurdu(card, is === "undo" ? "once" : "sonra")) {
      onChange({ ...state, message: kartMetin(dil).kart.kaydedilmemis });
      return;
    }
    setBusy(is);
    // İki kez sorulan kartta anahtarsız çağrı yalnız birinci onaydır; sınıfı yazmayan eski kart yazabilir sayılır
    const yazar = is === "confirm" && (anahtar !== undefined || card.sinif !== "ikiKez");
    const once: OpCardState = { ...state, recheck: undefined };
    const temiz: OpCardState = { ...once, message: undefined };
    if (yazar) onChange({ ...temiz, status: "running" });
    if (is === "undo") onChange({ ...once, status: "undoing" });
    let out: OpOutcome;
    try {
      out = await sureli(
        is === "confirm"
          ? confirmAssistantOp(card.id, anahtar ? typed : [], { niyet: "onay", kanal: iz, ...(anahtar ? { anahtar } : {}) })
          : is === "cancel"
            ? cancelAssistantOp(card.id)
            : undoAssistantOp(card.id, state.verify === "mismatch"),
      );
    } catch (e) {
      setIkinci(null);
      setBusy(null);
      onChange(yanitsizHal(once, e, is, yazar, dil));
      return;
    }
    setBusy(null);
    if (out.ikinci) {
      setBeklendi(false);
      setIkinci({ anahtar: out.ikinci.anahtar, soru: out.ikinci.soru, kisisel: out.ikinci.kisisel === true });
      onChange({ ...temiz, status: "pending" });
      return;
    }
    const next = sonucHali(once, out, is);
    // Anahtarın hâlâ geçerli olduğu retler (tutar tutmadı, çok çabuk basıldı): soru ekranda kalır
    if (out.bastan || next.status !== "pending") setIkinci(null);
    onChange(next);
  };

  const expired = status === "pending" && cardExpired(card, now);
  // Süresi dolan kartın ikinci sorusu da kapanır: Kesin yap zaten reddedilirdi
  const sorulan = status === "pending" && !expired ? ikinci : null;
  return {
    busy,
    ikinci: sorulan && { soru: sorulan.soru, kisisel: sorulan.kisisel },
    kesinHazir: sorulan !== null && beklendi && tutarlarTuttu && busy === null,
    typed,
    setTyped,
    expired,
    canUndo: status === "done" && card.undoable && !!state.undoUntil && Date.parse(state.undoUntil) > now,
    onayla: (iz) => cagir("confirm", undefined, iz),
    kesinYap: async (iz) => {
      if (sorulan) await cagir("confirm", sorulan.anahtar, iz);
    },
    geri: () => setIkinci(null),
    vazgec: () => cagir("cancel"),
    geriAl: () => cagir("undo"),
    denetle: async () => {
      if (busy) return;
      setBusy("check");
      try {
        onChange(okunanHal(state, await sureli(readAssistantOp(card.id))));
      } catch (e) {
        onChange(okunamadi(state, e, dil));
      } finally {
        setBusy(null);
      }
    },
  };
}
