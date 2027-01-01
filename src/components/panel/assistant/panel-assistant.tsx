"use client";

import { ArrowUp, Brain, Camera, Check, Copy, History, LoaderCircle, RefreshCw, RotateCcw, Sparkles, Square, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { PhotoStatus, usePhotoUpload } from "@/components/panel/photo-picker";
import { gezinmeHedefi, type SesliSekme } from "@/lib/asistan-ses/istemci";
import { pencereKapandi } from "@/components/ui/pencere-kapandi";
import { SegmentedHighlight, segmentedItem, segmentedTrack } from "@/components/ui/segmented";
import { useMediaQuery } from "@/components/ui/use-media";
import { opStateLabel, type OpCardState } from "@/lib/assistant/ops";
import { splitFollowups } from "@/lib/assistant/followups";
import { fromStored, gecmisSahibi, type GecmisSahibi, loadHistory, newConversationId, removeConversation, saveHistory, sohbetAnahtari, upsertConversation, type Conversation, type KeyValueStore } from "@/lib/assistant/history";
import { markdownToPlain } from "@/lib/assistant/markdown";
import { pageFromLocation, suggestionsFor } from "@/lib/assistant/page-context";
import { ASSISTANT_DAILY_CAP, ASSISTANT_DEEP_WEIGHT, ASSISTANT_LIMITS, eventReader, historyForRequest, sohbetTemizMi, takipIletisi, type AssistantEvent, type ChatMessage } from "@/lib/assistant/protocol";
import type { Question } from "@/lib/assistant/question";
import { receiptChipStale, receiptChipText } from "@/lib/assistant/receipt";
import { answerAnnouncement, failReply, onReplyEvent, restoreMessages, stopReply } from "@/lib/assistant/reply";
import { sohbetMetin } from "@/lib/assistant/sohbet-metin";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { photoUrl } from "@/lib/photo-rules";
import { cn } from "@/lib/utils";

import { assistantInboxWaiting, onAssistantInbox, takeAssistantInbox } from "./assistant-inbox";
import { onAssistantOpened, setAssistantOpen, toggleAssistant, useAssistantOpen } from "./assistant-open";
import { FollowupChips, QuestionChips } from "./followup-chips";
import { HistoryList } from "./history-list";
import { kendiligindenUygula } from "./kart-onay";
import { MarkdownView } from "./markdown-view";
import { aracAdi } from "./arac-metin";
import { OpCardView } from "./op-card";
import { halMetni, pencereMetin, ucHatasi } from "./pencere-metin";
import { VoiceButton } from "./voice-button";

/**
 * Sesli asistan sekmesi (docs/ASISTAN-SES.md › Ekran): yalnız sunucu izin verdiyse (`sesli`, assistant-gate.tsx) ve sekme
 * seçilince yüklenir; ElevenLabs'in tarayıcı kitaplığı da yalnız görüşme başlarken (sesli-asistan.tsx)
 */
const SesliAsistan = dynamic(() => import("./sesli-asistan").then((m) => m.SesliAsistan), { ssr: false });

/**
 * Panel asistanı (docs/ASISTAN.md): masaüstünde (lg+) sağ altta küçük yuvarlak düğme ve 400×560'lık pencere; telefon
 * ve tablette (lg altı) yüzen düğme YOK: asistan alt menünün ortasındaki "Asistan" sekmesinden açılır (bottom-nav.tsx,
 * nav.ts › bottomNavFor) ve alt menünün üstünde biten tam ekran, sade bir sayfadır. Açık / kapalı durumu
 * assistant-open.ts'te (sekme ile bu bileşen ayrı ağaçlarda). Yalnız yöneticiye çizilir (assistant-gate.tsx, sunucuda).
 *
 * - Düğmenin yeri globals.css'te (--assistant-bottom): masaüstünde köşede, hatırlatma kartı ya da kaydetme çubuğu
 *   açıkken onların üstünde; baskıda görünmez. Telefonda düğme hiç çizilmez (`!sheet`, sınıfta da `max-lg:hidden`).
 * - Sayfa bağlamı (src/lib/assistant/page-context.ts): boşken açık ekrana özel 3–4 öneri çipi; her soruda açık ekranın
 *   yolu, adresteki ?ay / ?gun ve ekranın şubesi (`branch`, kabuğun seçicisi; assistant-gate.tsx) gider: sunucu değişken
 *   bağlama tek satır yazar, araçlar o şubeyle okur (çerez sekmeler arasında ortak; ekranın şubesi esastır).
 * - Takip önerileri (src/lib/assistant/followups.ts): yanıtın sonundaki <takip> bloğu ayrılır, son yanıtın altında çip.
 * - Seçenekli soru (src/lib/assistant/question.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme): işlem aracı belirsizlikte kart
 *   yerine soru döndürür (`question` olayı); seçenekler son yanıtın altında düğme, dokununca yanıt olarak gider.
 * - Derin analiz anahtarı (yazı kutusunun üstünde): varsayılan kapalı, bir soruluk; efor high, 2 soru sayılır (loop.ts
 *   ASSISTANT_DEEP). Hak 2'den azsa kapalı.
 * - Sohbet geçmişi (src/lib/assistant/history.ts): son 10 sohbet cihazda (localStorage, kullanıcıya özel), yalnız
 *   görünen metin ve kartın özeti; başlıktaki Geçmiş düğmesi listeler, açar, siler. Çıkışta silinir (sidebar.tsx).
 * - Sesle soru (voice-button.tsx; telefonda, tarayıcı destekliyorsa): tanınan metin kutuya yazılır, kullanıcı gönderir.
 * - Yanıtın altında Kopyala (düz metin) ve son yanıtta Yeniden sor; masaüstünde ⌘J / Ctrl+J açar ve kapatır.
 * - Etkin sohbet bu sekmede durur (sessionStorage, kullanıcıya özel anahtar); "Yeni sohbet" yenisini açar. Sunucuya yalnız
 *   önceki turların görünen metni gider (historyForRequest); sunucu hiçbir mesajı saklamaz.
 * - Yanıt akarak gelir (satır satır JSON): metin parça parça, araç çalışırken durum satırı ("Tedarikçi özeti…"),
 *   "Durdur" isteği keser. Yanıt güvenli markdown'la çizilir (markdown-view.tsx; HTML yok).
 * - Klavye: Esc kapatır (masaüstünde odak sayfadayken de), Enter gönderir, Shift+Enter yeni satır. Masaüstünde pencere
 *   modal değildir (sayfa kullanılabilir). Telefonda alt menü görünür ve kullanılabilir kalır (sekme etkin görünür),
 *   arkadaki sayfa ve üst çubuk etkisizdir (`inert`): odak yalnız asistanla alt menü arasında gezer; aria-modal yok.
 *   Başka bir ekrana geçilince (alt menü ya da yanıttaki bağlantı) telefondaki sayfa kapanır.
 * - Açılış odağı: masaüstünde yazı alanı; telefonda başlık (klavye kullanıcı alana dokununca açılır: iOS hareketsiz
 *   focus()'ta klavye açmaz, odak yine de bottom-nav.tsx'te "klavye açık" sayılır ve alt menü gizlenirdi). Kapanınca
 *   odak açan öğeye (sekme ya da düğme) döner.
 * - Karaoke "süre doldu" şeridi (z-70) varken telefondaki sayfa şeridin altından başlar (--alarm-h, globals.css).
 * - Telefon (390 ve 360 px): sayfa görünür alana oturur (--vvh yüksekliği, --vv-top üstü; bottom-nav.tsx yazar) ve alt
 *   menünün üstünde biter (--assistant-nav: alt menü + alt güvenli alan; klavye açıkken 0, alt menü de gizlenir): ekran
 *   klavyesi açıkken giriş kutusu klavyenin hemen üstünde kalır; üstte, solda ve sağda güvenli alan (çentik).
 *   "Göz yormasın": sayfa zemininde, kenarlık ve gölge yok; soru hafif zeminli bir blok, yanıt düz metin (16 px, geniş
 *   satır aralığı, koyu temada saf beyaz yerine bir ton kısık); dokunulan her düğme en az 44 px; yazı kutusu 16 px
 *   (iOS odakta yakınlaştırmasın).
 * - İşlemler (docs/ASISTAN-ISLEMLER.md): asistan istenen işi onay kartıyla hazırlar (`card` olayı; op-card.tsx). Kart yanıtın
 *   altında durur. Geri alınabilen küçük iş (`hemen`) yalnız burada, akıştan geldiği anda bir kez kendiliğinden uygulanır
 *   (kart-onay.ts › kendiligindenUygula); ötekiler Onayla'yı, risklisi ardından Kesin yap'ı bekler. Kartların son durumu da
 *   sekmede saklanır ve sonraki sorunun geçmişine kısa bir satır olarak gider.
 * - Asistanın önerisi (AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20): İçgörüler kartındaki "Kartı aç"ın kartı gelen kutusundan
 *   (assistant-inbox.ts) sohbetin sonuna düşer, yanıt akarken bitmesini bekler; model çağrılmaz.
 * - Sesli asistan (docs/ASISTAN-SES.md › Ekran): sunucu izin verdiyse (`sesli`) başlığın altında iki sekme: "Panel
 *   asistanı" (bu sohbet) ve "Sesli asistan" (ElevenLabs ajanı; sesli-asistan.tsx). Sekme değişince Claude sohbeti
 *   gizlenir ama durur; sesli görüşme pano kapanınca kapanır. Telefonda sesli asistan bir ekran açınca pano açık kalır.
 */


/** Sekmede en çok bu kadar mesaj saklanır (sunucuya yalnız son 20'si gider) */
const KEEP = 40;

interface Gate {
  state: "on" | "nokey" | "off" | "cap";
  left: number;
  cap: number;
  message: string | null;
}

function loadMessages(userId: GecmisSahibi, dil: Dil): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(sohbetAnahtari(userId));
    return restoreMessages(raw ? JSON.parse(raw) : null, dil);
  } catch {
    return [];
  }
}

function saveMessages(userId: GecmisSahibi, messages: ChatMessage[]) {
  try {
    if (messages.length) window.sessionStorage.setItem(sohbetAnahtari(userId), JSON.stringify(messages.slice(-KEEP)));
    else window.sessionStorage.removeItem(sohbetAnahtari(userId));
  } catch {
    // Gizli sekme ya da dolu depo: sohbet yalnız bu ekranda kalır
  }
}

/** Etkin sohbetin kimliği (geçmiş listesindeki kaydı; sekmede durur) */
function loadConversationId(userId: GecmisSahibi): string {
  try {
    const v = window.sessionStorage.getItem(`${sohbetAnahtari(userId)}.id`);
    if (v && /^[a-z0-9-]{1,64}$/i.test(v)) return v;
  } catch {
    // Depo kapalı
  }
  return newConversationId();
}

/** Cihazdaki geçmişin deposu (localStorage; yoksa ya da kapalıysa null) */
function localStore(): KeyValueStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * `rol`: müdürün asistanı (AS1-6; assistant-gate.tsx) kendi şubesinde, kendi araçlarıyla: karşılama ve öneriler onun
 * işleri, fiş fotoğrafı düğmesi yok (fiş kartları yöneticinin; uç da reddeder), sesli sekme yok. Şubelerle sınırlı
 * yöneticide (`sinirli`; docs/ROLLER.md) o ikisi yine yok, metinler kendi şubeleri ve ona açık konular için
 */
export function PanelAssistant({
  userId: kisiId,
  kapsam,
  branch,
  para = null,
  sesli = null,
  rol = "admin",
  dugmeAdi,
}: {
  userId: number;
  /** Şubelerle sınırlı yöneticinin kapsamının imzası (kapsamImzasi; assistant-gate.tsx): cihazdaki sohbet ona bağlı */
  kapsam?: string;
  branch?: string;
  para?: string | null;
  sesli?: SesliSekme | null;
  rol?: "admin" | "manager" | "sinirli";
  /** Masaüstündeki düğmenin adı, kabuğun dilinde (assistant-gate.tsx) */
  dugmeAdi: string;
}) {
  /** Cihazdaki sohbetin sahibi (history.ts): bütün anahtarlar bundan */
  const userId = gecmisSahibi(kisiId, kapsam);
  const m = useMetin(pencereMetin);
  const dil = useDil();
  const { num, paraBicimi } = useBicim();
  const open = useAssistantOpen();
  /** Seçilen sekme: Panel asistanı (Claude) ya da Sesli asistan */
  const [secilenSekme, setSekme] = useState<"claude" | "sesli">("claude");
  /**
   * Etkin sekme: `sesli` yokken (Ayarlar'dan kapatıldı, şube değişti, karar okunamadı) her zaman Claude. Seçim durumda
   * kalsa da pano boş kalmaz; sekme listesi ve sesli pano çizilmediği için geri dönülecek düğme de gerekmez
   */
  const sekme = sesli ? secilenSekme : "claude";
  /** Sesli asistan bir kez seçilince pano açık kaldıkça çizili kalır (sekme değişince görüşme kapanmaz) */
  const [sesliYuklendi, setSesliYuklendi] = useState(false);
  /** Sesli asistanın açtığı ekranın adresi: telefonda pano yalnız bu adrese gelince kapanmaz (istemci.ts › gezinmeHedefi) */
  const sesliGezinme = useRef<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages(userId, dil));
  /** Etkin sohbetin geçmişteki kimliği; "Yeni sohbet" yenisini açar */
  const [convId, setConvId] = useState(() => (typeof window === "undefined" ? "" : loadConversationId(userId)));
  /** Geçmiş listesi: açılınca cihazdan okunur */
  const [view, setView] = useState<"chat" | "history">("chat");
  const [history, setHistory] = useState<Conversation[]>([]);
  /** Açılıştaki mesajlar: yalnız sonradan değişince geçmişe yazılır (açmak sırayı değiştirmesin) */
  const initialMessages = useRef(messages);
  const [input, setInput] = useState("");
  /** Derin analiz anahtarı: varsayılan kapalı, bir soru için açılır (gönderince kapanır; 2 soru sayılır) */
  const [deep, setDeep] = useState(false);
  /** Sesle sorunun kısa notu (izin yok, mikrofon yok…) */
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  /**
   * Sohbete eklenen fiş fotoğrafı (docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı): yüklenip okunur, yazı kutusunun üstünde
   * durur ve kaldırılana, kartı yapılana ya da yeni sohbete kadar her soruyla gider (sunucu okumasını mesaja ekler).
   * `para`: fişi okuyan yüklemenin para birimi; çipin tutarı onunla yazılıdır. Aynı sekmede seçici başka para birimli
   * şubeye dönünce (kabuk yerinde kalır, durum sıfırlanmaz) fiş çipten kalkar: yeni ekranda yeniden eklenir, o şubenin
   * parasıyla okunur. Aynı para birimli ekranlar arasında (Tuzla, Marina, "Tümü") çip kalır (receiptChipStale)
   */
  const [receipt, setReceipt] = useState<{ id: number; para: string | undefined; text: string } | null>(null);
  if (receipt && receiptChipStale(receipt.para, para)) setReceipt(null);
  const receiptRef = useRef(receipt);
  useEffect(() => {
    receiptRef.current = receipt;
  }, [receipt]);
  const photo = usePhotoUpload();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState<string | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [announce, setAnnounce] = useState("");
  const sheet = useMediaQuery("(width < 64rem)");
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  /** Asistanı açan öğe (telefonda alt menünün sekmesi, masaüstünde düğme): kapanınca odak ona döner */
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  /** Akan yanıtın metni (bitişte ekran okuyucuya ilk cümlesi okunur) */
  const lastText = useRef("");
  const titleId = useId();

  useEffect(() => saveMessages(userId, messages), [userId, messages]);

  useEffect(() => {
    try {
      if (convId) window.sessionStorage.setItem(`${sohbetAnahtari(userId)}.id`, convId);
    } catch {
      // Depo kapalı
    }
  }, [userId, convId]);

  // Cihazdaki geçmiş (history.ts): yanıt bitince etkin sohbet listenin başına yazılır (yalnız görünen metin, kartın özeti)
  useEffect(() => {
    if (busy || !convId || messages === initialMessages.current) return;
    const store = localStore();
    saveHistory(store, userId, upsertConversation(loadHistory(store, userId, dil), convId, messages, new Date(), dil));
  }, [userId, convId, messages, busy, dil]);

  // Açılınca: durum (anahtar, ayar, bugün kalan) sorulur; kapalı ya da sınırdaysa her açılışta yeniden (gece yarısı açılır)
  const loadGate = useCallback(async () => {
    try {
      const res = await fetch("/api/asistan", { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (Partial<Gate> & { error?: string }) | null;
      if (res.ok && body?.state) setGate({ state: body.state, left: body.left ?? 0, cap: body.cap ?? 0, message: halMetni(rol, body.state, body.message ?? null, dil) });
      else setGate({ state: "off", left: 0, cap: 0, message: ucHatasi(res.status, body?.error, m.kapi.acilamadi, dil) });
    } catch {
      setGate(null);
    }
  }, [m, dil, rol]);

  const close = useCallback(() => setAssistantOpen(false), []);

  // Açılınca (düğme ya da alt menünün sekmesi): durum sorulur (kapalı ya da sınırdaysa her açılışta yeniden; gece
  // yarısı sayfa yenilenmeden açılır)
  const gateRef = useRef(gate);
  useEffect(() => {
    gateRef.current = gate;
  }, [gate]);
  useEffect(
    () =>
      onAssistantOpened(() => {
        if (!gateRef.current || gateRef.current.state !== "on") void loadGate();
      }),
    [loadGate],
  );

  useEffect(() => {
    if (!open) {
      // Kapandı: odak sayfada kaybolmasın, açan öğeye döner (masaüstündeki düğme yeniden çizilince)
      if (!wasOpen.current) return;
      wasOpen.current = false;
      const t = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) (openerRef.current?.isConnected ? openerRef.current : triggerRef.current)?.focus();
        // Odak geri verildikten sonra: önce söylenirse okutma kutusu, asistana gelinen yazı kutusunun odağını alırdı
        pencereKapandi();
      });
      return () => cancelAnimationFrame(t);
    }
    wasOpen.current = true;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Telefonda yazı alanına değil başlığa: klavye kendiliğinden açılmasın, onay kartı ve çipler örtülmesin
    const t = requestAnimationFrame(() => (sheet ? headingRef.current?.focus() : inputRef.current?.focus()));
    return () => cancelAnimationFrame(t);
    // Yalnız açılış ve kapanışta (genişlik değişince odak taşınmaz)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Sesli asistan sekmesi seçiliyken açılınca odak başlığa (Claude'un yazı alanı gizli)
  useEffect(() => {
    if (!open || sekme !== "sesli") return;
    const t = requestAnimationFrame(() => requestAnimationFrame(() => headingRef.current?.focus()));
    return () => cancelAnimationFrame(t);
    // Yalnız açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Telefonda başka bir ekrana geçilince (alt menü, yanıttaki bağlantı) sayfa kapanır; masaüstünde pencere açık kalır
  useEffect(() => {
    // Sesli asistanın açtığı ekranda pano açık kalır (görüşme sürsün); başka adrese geçilince işaret düşer
    const hedef = sesliGezinme.current;
    sesliGezinme.current = null;
    if (hedef !== null && hedef === pathname) return;
    if (sheet) setAssistantOpen(false);
    // Yalnız adres değişince
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Telefonda sayfa açıkken arkadaki içerik ve üst çubuk etkisiz: odak ve ekran okuyucu yalnız asistanla alt menüde.
  // Sonradan belirebilen yüzen katmanlar (hatırlatma kartı) ve "İçeriğe geç" bağlantısı <html data-assistant="sheet">
  // ile gizlenir (`in-data-[assistant=sheet]:hidden`; reminder-alerts.tsx, panel/layout.tsx): Tab görünmeyene gitmez
  useEffect(() => {
    if (!open || !sheet) return;
    const root = document.documentElement;
    const behind = [document.getElementById("icerik"), document.querySelector<HTMLElement>("[data-mobile-top]")].filter((el): el is HTMLElement => !!el);
    for (const el of behind) el.inert = true;
    root.dataset.assistant = "sheet";
    return () => {
      for (const el of behind) el.inert = false;
      delete root.dataset.assistant;
    };
  }, [open, sheet]);

  // Masaüstünde ⌘J / Ctrl+J asistanı açar ve kapatır (telefonda alt menünün sekmesi; klavye kısayolu yok)
  useEffect(() => {
    if (sheet) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "j" || e.defaultPrevented) return;
      e.preventDefault();
      toggleAssistant();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet]);

  // Masaüstünde pencere modal değil: odak sayfadayken de Esc kapatır (telefonda panelin kendi onKeyDown'ı)
  useEffect(() => {
    if (!open || sheet) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Açık bir menü, pencere ya da açılır liste Esc'i önce kendisi kullanır
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"], [role="listbox"]')) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, sheet, close]);

  // Yeni metin gelince sona kaydır (kullanıcı yukarıda okumuyorsa). Boş sohbet (karşılama ve öneriler) baştan görünür.
  // Kart boyundan uzun eklenir: geldiğinde düğmeleri, kendiliğinden uygulanıyorsa sonucu ve Geri al'ı da görünsün (sonaRef)
  const sonaRef = useRef(false);
  const sonda = () => {
    const el = listRef.current;
    return el !== null && el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  };
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (!messages.length) el.scrollTop = 0;
    else if (sonaRef.current || sonda()) el.scrollTop = el.scrollHeight;
    sonaRef.current = false;
  }, [messages, tool, open, view]);

  // Seçenek düğmeleri yanıt bitince (busy kapanınca) çizilir: uzun sohbette ekranın altında kalmasınlar
  const asked = !busy && Boolean(messages.at(-1)?.question);
  useEffect(() => {
    const el = listRef.current;
    if (!el || !asked) return;
    const chips = el.querySelector('[data-component="question"]')?.clientHeight ?? 0;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240 + chips) el.scrollTop = el.scrollHeight;
  }, [asked]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Sayfanın düğmesinden gelen mesajlar (İçgörüler kartındaki "Asistanın önerisi", AS1-7; assistant-inbox.ts): yanıt
  // akmıyorken sohbetin sonuna eklenir (akan yanıtın yerine yazılmasın; yanıt bitince send alır), sohbet görünümü ve
  // Claude sekmesi açılır
  const busyRef = useRef(false);
  const drainInbox = useCallback(() => {
    if (busyRef.current || !assistantInboxWaiting()) return;
    const incoming = takeAssistantInbox();
    setView("chat");
    setSekme("claude");
    setMessages((list) => [...list, ...incoming]);
    setAnnounce(m.duyuru.oneriHazir);
  }, [m]);
  useEffect(() => onAssistantInbox(drainInbox), [drainInbox]);

  // Telefonda klavye açılınca (görünür alan küçülür) son mesaj giriş kutusunun üstünde görünür kalsın
  useEffect(() => {
    if (!open || !sheet) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const el = listRef.current;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTop = el.scrollHeight;
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, [open, sheet]);

  /** Son (asistanın) mesajını değiştirir */
  const patchLast = (fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((list) => {
      if (!list.length || list[list.length - 1].role !== "assistant") return list;
      return [...list.slice(0, -1), fn(list[list.length - 1])];
    });

  /** Bir kartın durumunu değiştirir (hangi mesajda olursa olsun); fişin kartı yapılınca fiş sohbetten kalkar */
  const patchCard = useCallback((next: OpCardState) => {
    setMessages((list) => list.map((m) => (m.cards?.some((c) => c.card.id === next.card.id) ? { ...m, cards: m.cards.map((c) => (c.card.id === next.card.id ? next : c)) } : m)));
    if (next.status === "done" && next.card.photoId && next.card.photoId === receiptRef.current?.id) setReceipt(null);
  }, []);

  /** Fiş fotoğrafı seçildi: küçültülür, yüklenir ve okunur (kasanın fiş okuması; önce ucuz model) */
  const pickReceipt = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || photo.busy) return;
    setAnnounce(m.duyuru.fisYukleniyor);
    // Ekranın şubesi yüklemeyle gider: fiş, sohbetin veri bloğu ve kartıyla aynı şubenin parasında okunur (çerez sekmeler
    // arasında ortak; başka sekmede seçici değişse de çip bu ekranın şubesinin parasıyla yazar)
    const r = await photo.upload(file, { kind: "fis", day: businessDate(), read: true, branch });
    if (!r) {
      setAnnounce(m.duyuru.fisEklenemedi);
      return;
    }
    const reading = r.reading?.kind === "fis" ? r.reading : null;
    // Tutar fişi okuyan yüklemenin para birimiyle (yanıtın `paraBirimi`). Alan boş metinse (şube kütüğü okunamadı) ya da
    // tanınmayan bir kodsa tutarın yerine "—" yazılır, Türk lirası varsayılmaz; alan hiç yoksa (okunmamış fiş: çipte tutar
    // zaten yok) receiptChipText'in varsayılanı
    setReceipt({ id: r.photo.id, para: r.paraBirimi, text: receiptChipText(reading, r.readError, r.paraBirimi === undefined ? undefined : paraBicimi(r.paraBirimi), dil) });
    setAnnounce(m.duyuru.fisEklendi);
  };

  /**
   * Soruyu gönderir. `base`: soruların ekleneceği konuşma (Yeniden sor'da son soru ve yanıtı çıkmış hâli; geçmiş de
   * ondan kurulur: aynı soru iki kez gitmez). `opts.deep`: anahtar yerine bu (Yeniden sor, sorunun kendi seçimi).
   * `opts.takip`: iletiyi kişi yazmadı, asistanın önerisine bastı
   */
  const send = async (text: string, base: ChatMessage[] = messages, opts: { deep?: boolean; takip?: boolean } = {}) => {
    // Fiş eklenmişse soru yazılmadan da gider ("Bu fişi kaydet."); fiş her soruyla gider (kaldırılana ya da kartı yapılana dek)
    const attached = receiptRef.current;
    const question = text.trim() || (attached ? sohbetMetin(dil).fis.varsayilanSoru : "");
    if (!question || busy || photo.busy || (gate && gate.state !== "on")) return;
    const history = historyForRequest(base);
    // Derin analiz yalnız bu soru için (yanlışlıkla iki kat hak harcanmasın); hak yetmiyorsa olağan soru gider
    const asDeep = (opts.deep ?? deep) && deepAllowed;
    const takip = takipIletisi(base, opts.takip === true) ? ({ takip: true } as const) : {};
    setMessages([...base, { role: "user", text: question, ...takip, ...(asDeep ? { deep: true } : {}), ...(attached ? { photoId: attached.id } : {}) }, { role: "assistant", text: "" }]);
    setInput("");
    setDeep(false);
    busyRef.current = true;
    setBusy(true);
    setTool(null);
    setAnnounce(m.duyuru.yanitliyor);
    const controller = new AbortController();
    abortRef.current = controller;
    let ended = false;
    const fail = (message: string, keepText = true) => {
      ended = true;
      patchLast((m) => failReply(m, message, keepText));
      setAnnounce(message);
    };
    lastText.current = "";
    /** Yanıttaki seçenekli soru (duyuru için; kart açılınca kalkar) */
    let asked: Question | undefined;
    /** Yanıtta hafızaya yazan araç çalıştı (hafiza_ekle) */
    let hafiza = false;
    /** Kendiliğinden uygulanan kartın sonucu (duyuru için); yanıt daha önce ya da daha sonra bitebilir */
    let sonuc = "";
    const handle = (gelen: AssistantEvent) => {
      const e = gelen.type === "error" ? { ...gelen, message: halMetni(rol, gelen.code, gelen.message, dil) } : gelen;
      // Yanıtın kendisi: src/lib/assistant/reply.ts (araç adı yalnız durum satırı)
      if (e.type !== "tool") patchLast((x) => onReplyEvent(x, e, dil));
      if (e.type === "text") lastText.current += e.text;
      else if (e.type === "tool") {
        setTool(aracAdi(e.name, e.label, dil));
        hafiza ||= e.name === "hafiza_ekle";
      }
      else if (e.type === "card") {
        asked = undefined;
        sonaRef.current = true;
        if (e.card.sinif === "hemen") {
          setAnnounce(m.duyuru.kartUygulaniyor);
          const isle = (next: OpCardState) => {
            sonaRef.current ||= sonda();
            patchCard(next);
          };
          void kendiligindenUygula(e.card, isle, dil).then((x) => {
            if (!x) return;
            sonuc = x.status === "pending" ? m.duyuru.kartHazir : m.duyuru.kartSonucu(e.card.title, opStateLabel(x, dil));
            setAnnounce(sonuc);
          });
        } else setAnnounce(m.duyuru.kartHazir);
      }
      else if (e.type === "question") asked = e.question;
      else if (e.type === "done") {
        ended = true;
        setTool(null);
        const split = splitFollowups(lastText.current, false, dil);
        if (e.left !== null) setGate((g) => (g ? { ...g, left: e.left!, ...(e.left! <= 0 ? { state: "cap", message: m.kapi.sinir(g.cap || ASSISTANT_DAILY_CAP) } : {}) } : g));
        setAnnounce([answerAnnouncement(split.body, asked, dil), sonuc].filter(Boolean).join(" "));
      } else if (e.type === "error") {
        ended = true;
        setTool(null);
        setAnnounce(e.message);
        if (typeof e.left === "number") setGate((g) => (g ? { ...g, left: e.left! } : g));
      }
    };
    try {
      const res = await fetch("/api/asistan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Açık ekran: yalnız yol, adresteki ?ay / ?gun ve ekranın şubesi (page-context.ts); sunucu bağlamın sonuna tek satır
        // yazar, araçlar o şubeyle okur
        body: JSON.stringify({
          message: question,
          history,
          page: pageFromLocation(window.location.pathname, window.location.search, branch) ?? undefined,
          ...(asDeep ? { deep: true } : {}),
          // Önceki yanıtlarda dış metin okunmadı: söylenen küçük iş sorulmadan yapılabilir (dis-metin.ts)
          ...(history.length && sohbetTemizMi(base) ? { gecmisTemiz: true } : {}),
          // Asistanın önerdiği cümle: hiçbir iş sorulmadan yapılmaz
          ...takip,
          ...(attached ? { photo: { id: attached.id } } : {}),
          // Sınırlı yöneticide geçmişin kapsamı: bugünkü kapsamı değilse sunucu geçmişi modele yollamaz (açık kalmış sekme)
          ...(kapsam ? { kapsam } : {}),
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string; code?: string; left?: number } | null;
        const hata = halMetni(rol, body?.code, body?.error, dil);
        // Fiş artık eklenemiyor (süresi doldu, başka kayda bağlandı): çipi kaldır, soru sayılmadı
        if (body?.code === "photo") setReceipt(null);
        // deep_cap: derin analize hak yetmedi, kapı açık kalır (olağan soru sorulabilir)
        if (body?.code && ["nokey", "off", "cap"].includes(body.code)) setGate({ state: body.code as Gate["state"], left: body.left ?? 0, cap: gate?.cap ?? 0, message: hata ?? null });
        // Kalan hak güncellenir: anahtar kapanır, Yeniden sor olağan soru olarak gider
        else if (body?.code === "deep_cap" && typeof body.left === "number") setGate((g) => (g ? { ...g, left: body.left! } : g));
        fail(ucHatasi(res.status, hata, m.hata.ulasilamadi, dil), false);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const events = eventReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        events.push(decoder.decode(value, { stream: true })).forEach(handle);
      }
      events.end().forEach(handle);
      if (!ended) fail(m.hata.yarida);
    } catch (e) {
      if (controller.signal.aborted) {
        if (!ended) patchLast((x) => stopReply(x, dil));
        setAnnounce(m.duyuru.durduruldu);
      } else fail(e instanceof Error && e.name === "TypeError" ? m.hata.internet : m.hata.alinamadi);
    } finally {
      abortRef.current = null;
      busyRef.current = false;
      setBusy(false);
      setTool(null);
      drainInbox();
      // Hafızanın listesi açık ekrandaysa (Ayarlar › Asistan) yeni kayıt görünsün: uç bir Route Handler, sayfayı yenileyemez
      if (hafiza && window.location.pathname === "/panel/ayarlar") router.refresh();
    }
  };

  const stop = () => abortRef.current?.abort();

  /**
   * Yeniden sor: son soru yeniden gider (son soru ve yanıtı konuşmadan çıkar; yeni bir soru sayılır). Derin analizle
   * sorulduysa yine derin gider (hak yetmiyorsa olağan). Yanıtında onay kartı olan soruda düğme yok (canRetry): kart
   * ekrandan sessizce kalkmasın, aynı iş için ikinci kart hazırlanmasın.
   */
  const retry = () => {
    const at = messages.findLastIndex((x) => x.role === "user");
    if (at < 0 || busy) return;
    void send(messages[at].text, messages.slice(0, at), { deep: messages[at].deep === true, takip: messages[at].takip === true });
  };

  /** Kopyala: yanıtın düz metni panoya (bağlantının yalnız etiketi, işaretsiz) */
  const [copied, setCopied] = useState<number | null>(null);
  const copy = async (i: number, text: string) => {
    try {
      await navigator.clipboard.writeText(markdownToPlain(text));
      setCopied(i);
      setAnnounce(m.duyuru.kopyalandi);
      window.setTimeout(() => setCopied((c) => (c === i ? null : c)), 2000);
    } catch {
      setAnnounce(m.duyuru.kopyalanamadi);
    }
  };

  const reset = () => {
    abortRef.current?.abort();
    setMessages([]);
    setConvId(newConversationId());
    setView("chat");
    setInput("");
    setReceipt(null);
    photo.reset();
    inputRef.current?.focus();
  };

  const showHistory = () => {
    setHistory(loadHistory(localStore(), userId, dil));
    setView((v) => (v === "history" ? "chat" : "history"));
  };

  const openConversation = (c: Conversation) => {
    if (busy) return;
    const restored = fromStored(c);
    // Yalnız açmak geçmişe yazmaz (sıra ve tarih değişmesin); yeni bir soru ya da yanıtla yazılır
    initialMessages.current = restored;
    setMessages(restored);
    setConvId(c.id);
    setView("chat");
  };

  const deleteConversation = (c: Conversation) => {
    const store = localStore();
    const list = removeConversation(loadHistory(store, userId, dil), c.id);
    saveHistory(store, userId, list);
    setHistory(list);
    // Açık sohbet silindiyse ekrandan da gider (yoksa sıradaki yanıtta yeniden yazılırdı)
    if (c.id === convId) {
      abortRef.current?.abort();
      setMessages([]);
      setConvId(newConversationId());
    }
  };

  /**
   * Çipten (öneri, takip) soru: çip kaybolur, odak boşa (body) düşmesin. Masaüstünde yazı alanına; telefonda konuşma
   * listesine (klavye açılmasın, ekran okuyucu yanıtın yerinde kalsın)
   */
  const sendChip = (q: string, takip = false) => {
    void send(q, messages, { takip });
    requestAnimationFrame(() => (sheet ? listRef.current : inputRef.current)?.focus({ preventScroll: true }));
  };

  const sekmeSec = (t: "claude" | "sesli") => {
    setSekme(t);
    if (t === "sesli") setSesliYuklendi(true);
  };

  /** Sekme listesinde sol / sağ ok ile geçiş (seçilen sekme odak alır) */
  const onSekmeKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const t = sekme === "claude" ? "sesli" : "claude";
    sekmeSec(e.key === "Home" ? "claude" : e.key === "End" ? "sesli" : t);
    requestAnimationFrame(() => document.getElementById(`${titleId}-${e.key === "Home" ? "claude" : e.key === "End" ? "sesli" : t}`)?.focus());
  };

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };

  const onInputKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  const blocked = gate !== null && gate.state !== "on";
  const last = messages[messages.length - 1];
  const waiting = busy && last?.role === "assistant" && !last.text;
  const tooLong = input.length > ASSISTANT_LIMITS.message;
  const lowLeft = !!gate && gate.state === "on" && gate.left <= 10;
  /** Derin analize hak yetiyor mu (2 soru sayılır); kapının durumu bilinmiyorsa sunucu karar verir */
  const deepAllowed = !gate || gate.left >= ASSISTANT_DEEP_WEIGHT;
  const warning = tooLong || lowLeft;
  /** Yeniden sor yalnız son yanıtta; kapı açık, yanıt bitmiş ve yanıtta onay kartı yokken */
  const canRetry = (i: number) => i === messages.length - 1 && !blocked && !busy && !messages[i]?.cards?.length && messages.some((x) => x.role === "user");

  return (
    <>
      {/* Masaüstünün düğmesi. Telefon ve tablette hiç çizilmez: asistan alt menünün sekmesinden açılır */}
      {!open && !sheet ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setAssistantOpen(true)}
          aria-label={dugmeAdi}
          title={`${dugmeAdi} (⌘J / Ctrl+J)`}
          aria-keyshortcuts="Meta+J Control+J"
          aria-haspopup="dialog"
          className={cn(
            "no-print fixed right-6 bottom-(--assistant-bottom) z-[36] flex size-12 cursor-pointer items-center justify-center rounded-full bg-surface text-ink shadow-[0_8px_24px_rgba(0,0,0,0.18)] ring-1 ring-line-strong max-lg:hidden",
            "transition-[scale,bottom] duration-200 hover:scale-105 active:scale-95 motion-reduce:transition-none",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
          )}
        >
          <Sparkles className="size-5 text-accent" aria-hidden="true" />
        </button>
      ) : null}

      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          onKeyDown={onPanelKey}
          data-scroll-lock={sheet || undefined}
          data-component="panel-assistant"
          className={cn(
            "no-print fixed z-[60] flex flex-col overflow-hidden bg-surface text-ink focus:outline-none",
            // Telefon ve tablet: tam ekran sayfa, görünür alana oturur ve alt menünün üstünde biter (--vvh, --vv-top,
            // --assistant-nav; klavye açıkken alt menü gizli, sayfa klavyenin üstünde biter); güvenli alan üstte ve
            // yanlarda (alttaki pay alt menünün içinde). Karaoke şeridi (z-70) varken onun altından başlar (--alarm-h).
            // Sayfa zemininde, kenarlık ve gölge yok
            "max-lg:inset-x-0 max-lg:top-[calc(var(--vv-top,0px)+var(--alarm-h,0px))] max-lg:bottom-auto max-lg:h-[calc(var(--vvh,100dvh)-var(--alarm-h,0px)-var(--assistant-nav,0px))]",
            "max-lg:bg-background max-lg:pt-[env(safe-area-inset-top)] max-lg:pr-[env(safe-area-inset-right)] max-lg:pl-[env(safe-area-inset-left)]",
            // Masaüstü: sağ altta 400 × 560 pencere
            "lg:right-6 lg:bottom-6 lg:h-[min(560px,calc(100dvh-3rem-var(--alarm-h,0px)))] lg:w-[400px] lg:rounded-modal lg:shadow-[0_16px_48px_rgba(0,0,0,0.22)] lg:ring-1 lg:ring-line-strong",
          )}
        >
          <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3 max-lg:gap-1 max-lg:border-b-0 max-lg:py-1.5 max-lg:pr-2 max-lg:pl-5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-panel max-lg:hidden">
              <Sparkles className="size-4 text-accent" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-[15px] leading-5 font-semibold focus:outline-none max-lg:text-[17px] max-lg:leading-6">
                {m.ad}
              </h2>
              <p className="text-[12px] leading-4 text-ink-mute max-lg:hidden">{rol === "sinirli" ? m.altAdSinirli : m.altAd}</p>
            </div>
            {sekme === "claude" ? (
            <button
              type="button"
              onClick={showHistory}
              aria-label={m.gecmis.ad}
              aria-pressed={view === "history"}
              title={m.gecmis.ad}
              className={cn(
                "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-mute hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:size-11 pointer-coarse:size-11",
                view === "history" && "bg-panel text-ink",
              )}
            >
              <History className="size-4 max-lg:size-5" aria-hidden="true" />
            </button>
            ) : null}
            {messages.length && sekme === "claude" ? (
              <button
                type="button"
                onClick={reset}
                title={m.yeniSohbet}
                className="inline-flex h-8 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-mute hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:h-11 max-lg:text-[14px] pointer-coarse:h-11"
              >
                <RotateCcw className="size-3.5 max-lg:size-4" aria-hidden="true" />
                {/* Dar telefonda (360 px) yalnız simge: başlık sığsın */}
                <span className="max-[400px]:sr-only">{m.yeniSohbet}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={close}
              aria-label={m.kapat}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-mute hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:size-11 pointer-coarse:size-11"
            >
              <X className="size-4 max-lg:size-5" aria-hidden="true" />
            </button>
          </header>

          {sesli ? (
            // Kitin Segmented görünümü (gri ray, seçili sekme beyaz hap); rolü sekme kalır: tablist / tab / tabpanel.
            // Koyu temada masaüstü penceresinin zemini rayla aynı (#181b1d): ray orada bir ton açık, yine görünür
            <div className="shrink-0 border-b border-line px-3 py-1.5 max-lg:border-b-0 max-lg:px-4 max-lg:pb-2">
              <div role="tablist" aria-label={m.sekmeler} className={cn(segmentedTrack, "flex w-full max-sm:flex-nowrap max-sm:rounded-full lg:dark:bg-panel-deep")}>
                {(["claude", "sesli"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    id={`${titleId}-${t}`}
                    aria-selected={sekme === t}
                    aria-controls={`${titleId}-${t}-pano`}
                    tabIndex={sekme === t ? 0 : -1}
                    onClick={() => sekmeSec(t)}
                    onKeyDown={onSekmeKey}
                    data-asistan-sekme={t}
                    className={cn(segmentedItem, "flex-1 justify-center max-lg:h-11 max-lg:px-4 max-lg:text-[15px]", sekme === t ? "text-ink" : "text-ink-mute hover:text-ink")}
                  >
                    {sekme === t ? <SegmentedHighlight id={`${titleId}-sekme`} /> : null}
                    <span className="relative z-10">{t === "claude" ? m.ad : m.sesli}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {sesli && sesliYuklendi ? (
            <div role="tabpanel" id={`${titleId}-sesli-pano`} aria-labelledby={`${titleId}-sesli`} hidden={sekme !== "sesli"} className="flex min-h-0 flex-1 flex-col">
              <SesliAsistan
                sesli={sesli}
                sheet={sheet}
                branch={branch}
                onGezinme={(yol) => {
                  sesliGezinme.current = gezinmeHedefi(yol, window.location.pathname);
                }}
              />
            </div>
          ) : null}

          <div ref={listRef} tabIndex={-1} aria-label={m.konusma} hidden={sekme !== "claude"} {...(sesli ? { role: "tabpanel", id: `${titleId}-claude-pano`, "aria-labelledby": `${titleId}-claude` } : {})} className="min-h-0 flex-1 space-y-4 overflow-y-auto focus:outline-none overscroll-contain px-4 py-4 max-lg:space-y-7 max-lg:px-5 max-lg:pt-2 max-lg:pb-6">
            {view === "history" ? (
              <HistoryList items={history} activeId={convId} onOpen={openConversation} onDelete={deleteConversation} onBack={() => setView("chat")} disabled={busy} />
            ) : (
              <>
                {!messages.length ? (
                  <div className="space-y-4 max-lg:space-y-5">
                    {/* Telefonda kısa (göz yormasın): iki cümle; ayrıntı masaüstünde ve bilgi tabanında. Müdürün ve şubelerle sınırlı yöneticinin metni kendi işleri */}
                    {rol === "manager" ? (
                      <p className="text-[14px] leading-6 text-ink-soft max-lg:hidden">
                        {m.karsilama.mudur}
                      </p>
                    ) : (
                      <p className="text-[14px] leading-6 text-ink-soft max-lg:hidden">
                        {rol === "sinirli" ? m.karsilama.sinirli : m.karsilama.yonetici}
                      </p>
                    )}
                    <p className="text-[16px] leading-7 text-ink-soft lg:hidden" data-welcome-short>
                      {rol === "sinirli" ? m.karsilama.sinirliKisa : m.karsilama.kisa}
                    </p>
                    {!blocked ? (
                      <div className="flex flex-wrap gap-2">
                        {suggestionsFor(pathname, rol, dil, para).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => sendChip(s, true)}
                            disabled={busy}
                            className="min-h-9 cursor-pointer rounded-full bg-panel px-3 py-1.5 text-left text-[13px] leading-5 text-ink-soft ring-1 ring-line hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50 max-lg:min-h-11 max-lg:px-4 max-lg:text-[15px] max-lg:ring-0 pointer-coarse:min-h-11"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {messages.map((x, i) =>
                  x.role === "user" ? (
                    // Soru: hafif zeminli düz blok (balon yok); yanıt altında düz metin
                    <p key={i} data-turn="user" className="rounded-card bg-panel px-3.5 py-2.5 text-[14px] leading-6 break-words whitespace-pre-wrap text-ink max-lg:text-[16px] max-lg:leading-7 dark:text-ink-soft">
                      {x.photoId ? (
                        // Fiş fotoğrafı: panelin yetkili yolundan; süresi dolmuşsa (2 gün, bağlanmadıysa) gizlenir
                        // eslint-disable-next-line @next/next/no-img-element -- yetkili yol; görsel iyileştirici giriş çerezini taşımaz
                        <img
                          src={photoUrl(x.photoId)}
                          alt={m.fis.ekli}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                          className="mb-2 block h-20 w-auto max-w-32 rounded-lg object-cover ring-1 ring-line"
                        />
                      ) : null}
                      {x.text}
                      {x.deep ? (
                        <span className="mt-1 flex items-center gap-1 text-[12px] leading-4 font-medium text-ink-mute max-lg:text-[13px]">
                          <Brain className="size-3" aria-hidden="true" /> {m.derin.ad}
                        </span>
                      ) : null}
                    </p>
                  ) : (
                    <div key={i} data-turn="assistant" className="space-y-2">
                      {x.text ? (
                        <MarkdownView
                          // Akarken sondaki takip bloğu (ve yarım "<tak") görünmez; bitince metin zaten bloksuzdur
                          text={busy && i === messages.length - 1 ? splitFollowups(x.text, true, dil).body : x.text}
                          onNavigate={sheet ? close : undefined}
                          className={cn("max-lg:text-[16px] max-lg:leading-7 dark:text-ink-soft", x.failed && "text-ink-mute")}
                        />
                      ) : null}
                      {x.cards?.map((c) => <OpCardView key={c.card.id} state={c} onChange={patchCard} sube={branch} />)}
                      {/* Kopyala (her bitmiş yanıtta) ve Yeniden sor (yalnız son yanıtta, hata ya da kesintide de; kartlı
                          yanıtta yok); sade, ikincil renk */}
                  {!(busy && i === messages.length - 1) && ((x.text && !x.failed) || canRetry(i)) ? (
                    <div className="flex items-center gap-1 text-ink-mute" data-component="answer-actions">
                      {x.text && !x.failed ? (
                        <button
                          type="button"
                          onClick={() => void copy(i, x.text)}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[12px] font-medium hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:h-11 max-lg:px-2.5 max-lg:text-[13px] pointer-coarse:h-11"
                        >
                          {copied === i ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                          {copied === i ? m.yanit.kopyalandi : m.yanit.kopyala}
                        </button>
                      ) : null}
                      {canRetry(i) ? (
                        <button
                          type="button"
                          onClick={retry}
                          title={m.yanit.yenidenSorNot}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[12px] font-medium hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:h-11 max-lg:px-2.5 max-lg:text-[13px] pointer-coarse:h-11"
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" /> {m.yanit.yenidenSor}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {/* İşlemin seçenekli sorusu ve takip önerileri yalnız son yanıtın altında */}
                      {i === messages.length - 1 && !busy && x.question ? <QuestionChips question={x.question} onPick={sendChip} disabled={blocked} /> : null}
                      {i === messages.length - 1 && !busy && x.followups?.length ? <FollowupChips items={x.followups} onPick={(q) => sendChip(q, true)} disabled={blocked} /> : null}
                      {x.note ? <p className={cn("text-[12.5px] leading-5 max-lg:text-[14px] max-lg:leading-6", x.failed ? "text-warn-ink" : "text-ink-mute")}>{x.note}</p> : null}
                    </div>
                  ),
                )}

                {busy ? (
                  <div className="flex items-center gap-2 text-[13px] text-ink-mute max-lg:text-[14px]" aria-hidden="true">
                    {tool ? (
                      <>
                        <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />
                        <span>{m.yanit.arac(tool)}</span>
                      </>
                    ) : waiting ? (
                      <span className="flex gap-1" title={m.yanit.yaziyor}>
                        <span className="size-1.5 animate-bounce rounded-full bg-ink-quiet motion-reduce:animate-none" />
                        <span className="size-1.5 animate-bounce rounded-full bg-ink-quiet [animation-delay:120ms] motion-reduce:animate-none" />
                        <span className="size-1.5 animate-bounce rounded-full bg-ink-quiet [animation-delay:240ms] motion-reduce:animate-none" />
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>

          <p className="sr-only" role="status" aria-live="polite" hidden={sekme !== "claude"}>
            {announce}
          </p>

          <div hidden={sekme !== "claude"} className="shrink-0 border-t border-line px-3 pt-2.5 pb-3 max-lg:border-t-0 max-lg:px-4 max-lg:pt-1 max-lg:in-data-[keyboard=open]:pb-2">
            {blocked ? (
              <p className="mb-2 rounded-xl bg-panel px-3 py-2 text-[13px] leading-5 text-ink-soft max-lg:text-[15px] max-lg:leading-6">{gate?.message ?? m.kapi.kapali}</p>
            ) : null}
            {voiceNote ? (
              <p className="mb-1.5 px-1 text-[13px] leading-5 text-warn-ink max-lg:text-[14px]" role="status">
                {voiceNote}
              </p>
            ) : null}
            {/* Fiş fotoğrafı: yüklenirken aşama, eklenince küçük resim ve okunan (her soruyla gider; Kaldır çıkarır) */}
            {photo.phase.kind !== "idle" ? <PhotoStatus phase={photo.phase} className="mb-1.5 px-1" /> : null}
            {receipt ? (
              <div className="mb-1.5 flex items-center gap-2.5 rounded-card bg-panel px-2.5 py-2" data-receipt-chip>
                {/* eslint-disable-next-line @next/next/no-img-element -- yetkili yol; görsel iyileştirici giriş çerezini taşımaz */}
                <img src={photoUrl(receipt.id)} alt="" className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-line" />
                <div className="min-w-0 flex-1 text-[13px] leading-5 max-lg:text-[14px]">
                  <p className="font-medium text-ink">{m.fis.eklendi}</p>
                  <p className="truncate text-ink-mute">{receipt.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  aria-label={m.fis.kaldir}
                  title={m.fis.kaldirNot}
                  disabled={busy}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-mute hover:bg-panel-deep hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-40 max-lg:size-11 pointer-coarse:size-11"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
            {!blocked ? (
              // Telefonda klavye açıkken gizli (yazı alanına yer kalsın), anahtar açıksa görünür (unutulmasın)
              <div className={cn("mb-1.5 flex items-center gap-2 px-0.5", !deep && "max-lg:in-data-[keyboard=open]:hidden")} data-deep-row>
                {/* Derin analiz: efor high, daha çok araç turu; günlük sınıra 2 soru sayılır (docs/ASISTAN.md) */}
                <button
                  type="button"
                  onClick={() => setDeep((v) => !v)}
                  aria-pressed={deep}
                  disabled={busy || !deepAllowed}
                  title={deepAllowed ? m.derin.not : m.derin.hakYok}
                  data-deep-toggle
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium ring-1 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:cursor-default disabled:opacity-50 max-lg:h-11 max-lg:px-3.5 max-lg:text-[14px] pointer-coarse:h-11",
                    deep ? "bg-ink text-on-solid ring-ink" : "text-ink-mute ring-line hover:text-ink",
                  )}
                >
                  <Brain className="size-3.5 max-lg:size-4" aria-hidden="true" />
                  {m.derin.ad}
                </button>
                {deep ? <span className="text-[12px] leading-4 text-ink-mute max-lg:text-[13px]">{m.derin.kisa}</span> : null}
              </div>
            ) : null}
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              {/* Fiş ya da fatura fotoğrafı: telefonda kamera ya da galeri (tarayıcının seçicisi); okunup kart hazırlanır. Müdürde ve şubelerle sınırlı yöneticide yok */}
              {rol !== "admin" ? null : (
                <>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    aria-label={m.fis.ekle}
                    title={m.fis.ekleNot}
                    disabled={blocked || busy || photo.busy}
                    data-receipt-button
                    className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-panel text-ink-mute hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                  >
                    {photo.busy ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
                  </button>
                  <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pickReceipt(e)} />
                </>
              )}
              <label htmlFor={`${titleId}-soru`} className="sr-only">
                {m.kutu.ad}
              </label>
              <textarea
                id={`${titleId}-soru`}
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onInputKey}
                rows={1}
                maxLength={ASSISTANT_LIMITS.message + 200}
                disabled={blocked}
                placeholder={blocked ? "" : receipt ? m.kutu.fisliYer : m.kutu.yer}
                aria-invalid={tooLong || undefined}
                className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-card bg-panel px-3.5 py-2.5 text-[16px] leading-6 text-ink placeholder:text-ink-mute focus:ring-2 focus:ring-ink/25 focus:outline-none disabled:opacity-60 max-lg:in-data-[keyboard=open]:max-h-28 lg:text-[14px]"
              />
              {/* Sesle soru: yalnız telefonda ve tarayıcı destekliyorsa (yoksa düğme hiç çizilmez); metin kutuya yazılır */}
              {sheet ? <VoiceButton value={input} onChange={setInput} onNote={setVoiceNote} disabled={blocked || busy} /> : null}
              {busy ? (
                <button
                  type="button"
                  onClick={stop}
                  aria-label={m.kutu.durdur}
                  title={m.kutu.durdur}
                  className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-panel text-ink ring-1 ring-line-strong hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:ring-0"
                >
                  <Square className="size-4 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  aria-label={m.kutu.gonder}
                  title={m.kutu.gonderNot}
                  disabled={blocked || (!input.trim() && !receipt) || tooLong || photo.busy}
                  className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                >
                  <ArrowUp className="size-5" aria-hidden="true" />
                </button>
              )}
            </form>
            {/* Telefonda yalnız uyarı varken (sınır, uzunluk): alt satır kalabalık etmesin; klavye açıkken yazı alanına yer */}
            <p className={cn("mt-1.5 px-1 text-[11.5px] leading-4 text-ink-mute max-lg:text-[13px] max-lg:leading-5", !warning && "max-lg:hidden")}>
              {tooLong
                ? m.kutu.uzun(num(ASSISTANT_LIMITS.message), num(input.length))
                : lowLeft
                  ? m.kutu.kalan(gate!.left)
                  : m.kutu.altSatir}
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
