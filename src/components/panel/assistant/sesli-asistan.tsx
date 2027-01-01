"use client";

import { ArrowUp, LoaderCircle, Mic, Paperclip, PhoneOff, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";

import { PhotoStatus, usePhotoUpload } from "@/components/panel/photo-picker";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ajanaGonder, type AjanaGiden, type AjanBaglantisi } from "@/lib/asistan-ses/ajan-kapisi";
import { kartaSabit, tekAcilis } from "@/lib/asistan-ses/ekran";
import { belgeIste, type BelgeKarti, type BelgeOlayi, type BelgeOnizleme } from "@/lib/asistan-ses/belge";
import { istemciAraclari } from "@/lib/asistan-ses/istemci-araclari";
import { dogrudanAracMi, KART_DURUMU_ARACI, PANEL_ASISTANI_ARACI, yoneticisizAraclar } from "@/lib/asistan-ses/op-araclari";
import {
  baslatSecenekleri,
  kalanSure,
  mikrofonHataMetni,
  mikrofonIzniAl,
  oturumIste,
  oturumOzeti,
  sesAracEtiketi,
  sesliDestekli,
  type SesliKanal,
  type SesliSekme,
} from "@/lib/asistan-ses/istemci";
import { sesHata, sesMetin } from "@/lib/asistan-ses/ses-metin";
import { sesleKesinlesir, sesleOnaylanir } from "@/lib/asistan-ses/soylenen";
import type { OpCard, OpCardState } from "@/lib/assistant/ops";
import type { Question } from "@/lib/assistant/question";
import type { Dil } from "@/lib/dil";
import { businessDate } from "@/lib/cash-report";
import { cn } from "@/lib/utils";

import { BelgeOnizlemeKarti } from "./belge-onizleme";
import { QuestionChips } from "./followup-chips";
import { MarkdownView } from "./markdown-view";
import { OpCardView } from "./op-card";
import { alanaYaz, gorunurFormAlanlari, kartiVurgula } from "./sesli-dom";
import { useSesliIs } from "./sesli-is";

/**
 * Sesli asistan sekmesi (ElevenLabs ajanı; docs/ASISTAN-SES.md › Ekran). Panel asistanının sağ panosunda ikinci sekme
 * (panel-assistant.tsx); bu dosya yalnız sekme seçilince yüklenir (next/dynamic), ElevenLabs'in tarayıcı kitaplığı da
 * yalnız görüşme başlarken (`import("@elevenlabs/client")`). Sekme sunucu izin verdiyse çizilir (assistant-gate.tsx).
 *
 * - Yazılı varsayılan: ilk soru gönderilince oturum ucundan `{ kanal: "yazili" }` ile imzalı adres alınır ve yalnız metin
 *   kipinde bağlanılır. Bas-konuş yalnız mikrofon ayarı açıkken: "Sesli başlat" sesli görüşmeyi açar (mikrofon kapalı
 *   başlar), düğme basılı tutulunca (fare, dokunma ya da Boşluk / Enter) mikrofon açılır. Kanal oturum yanıtındakidir.
 * - Sesli başlamadan önce mikrofon izni alınır: izin yoksa oturum ucu çağrılmaz (günlük hak düşmez), ekranda nedeni yazar.
 *   Mikrofonun örnekleme hızı kısıtını desteklemeyen tarayıcıda (Firefox) "Sesli başlat" yok (istemci.ts › sesliDestekli).
 * - Mikrofon ayarı açıkken ElevenLabs kitaplığı sekme açılınca önden yüklenir: iPhone Safari'nin ses kilidini açan
 *   dinleyicisi kitaplık yüklenince kurulur ve "Sesli başlat" dokunuşundan önce hazır olmalıdır (yoksa ilk ses duyulmaz).
 * - Görüşme `enCokSureSn` dolunca kapanır; pano kapanınca ya da sekmeden çıkılınca da kapanır (mikrofon açık kalmaz).
 * - Belirteç yalnız `Conversation.startSession`'a gider: durumda, konsolda ve tarayıcı deposunda yok (istemci.ts).
 * - Sesle iş (yalnız yönetici; docs/ASISTAN-SES.md › Sesle iş yapma): ajan yalnız kart ister; kişinin sözü buradaki döküm
 *   olayından ya da yazılan iletiden gider, onayı sözü ya da dokunuşu verir (sesli-is.ts, is-oturumu.ts). Kart bu sekmede
 *   açılır, sınıfına göre hemen uygulanır ya da sorar. Yazılı asistana giden isteğin metni yalnız ekrana yazılır.
 * - Görüşme ekranın şubesine bağlıdır. Sesli görüşme 1 dakika sessizlikte kapanır.
 * - Öteki istemci araçları (sayfa aç, form doldur, kart göster) kaydetmez; yaptığı her şey sohbette kısa notla görünür.
 * - Ekran okuyucu: gelen yanıt `aria-live` ile okunur; düğmelerin etiketi var.
 * - Dosya ekleme (yalnız yönetici; docs/ASISTAN-SES.md › Dosya ekleme): fotoğraf panelin fiş okumasıyla yüklenip okunur
 *   (`/api/foto`, tür fis; sınırlar ve hata metinleri oradaki), önizleme ve onay kartı `/api/asistan-ses/belge`'den.
 *   Kayıt yalnız kartın Onayla'sında. Görüşme açıksa ajana YALNIZ `belgeOzeti` gider (durum ve kalem sayısı); dosya,
 *   görsel, okunan metin, tutar ve ad gitmez. Görüşme kapalıyken de çalışır (hiçbir şey gönderilmez).
 * - Kısa aydınlatma metni (KVKK; tek kaynak src/lib/asistan-kvkk.ts, Ayarlar › Asistan'la aynı): görüşme başlamadan önce
 *   tanıtım metninin altında katlanır not; tarayıcı deposu kullanılmaz (her açılışta katlı gelir).
 */

type Satir =
  | { tur: "kisi" | "asistan" | "not"; metin: string; hata?: boolean }
  | { tur: "arac"; kartId: string; ad: string; hata: boolean }
  | { tur: "belge"; onizleme: BelgeOnizleme; hazir: boolean }
  /** `is`: sesle istenen işin kartı (sözle de onaylanır); yoksa belgenin kartı */
  | { tur: "kart"; state: OpCardState; is?: true }
  /** Yazılı asistanın yanıtı: yalnız ekranda */
  | { tur: "metin"; metin: string }
  | { tur: "soru"; soru: Question };

type Durum = "bos" | "baglaniyor" | "bagli";

/** SDK'nın görüşme nesnesinden kullanılan kısım */
interface Gorusme extends AjanBaglantisi {
  endSession(): Promise<void>;
  setMicMuted(muted: boolean): void;
  sendUserActivity(): void;
}

/** İş araçlarının sonucu kart ya da metin olarak zaten ekranda: ayrıca araç satırı yazılmaz */
const isAraci = (ad: string) => dogrudanAracMi(ad) || ad === PANEL_ASISTANI_ARACI || ad === KART_DURUMU_ARACI;

/** Onay kartının süresinin bitmesine kalan (ms); tarih okunamazsa NaN */
const kartinKalani = (expiresAt: string) => Date.parse(expiresAt) - Date.now();

/** Listeyi sona ya da son bekleyen kartın düğmelerine kaydırır */
function kaydir(el: HTMLElement | null, karta: boolean) {
  if (!el) return;
  const onay = karta ? [...el.querySelectorAll<HTMLElement>("[data-kart-onay]")].at(-1) : undefined;
  const ust = onay ? el.scrollTop + onay.getBoundingClientRect().top - el.getBoundingClientRect().top - 8 : Infinity;
  el.scrollTop = Math.min(ust, el.scrollHeight);
}

export function SesliAsistan({ sesli, sheet, branch, onGezinme }: { sesli: SesliSekme; sheet: boolean; branch?: string; onGezinme?: (yol: string) => void }) {
  const router = useRouter();
  const dil = useDil();
  const m = useMetin(sesMetin);
  const baglantiHatasi = useMetin(sesHata).baglanti;
  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [durum, setDurum] = useState<Durum>("bos");
  const [kanal, setKanal] = useState<SesliKanal | null>(null);
  const [input, setInput] = useState("");
  const [hata, setHata] = useState<string | null>(null);
  const [kalan, setKalan] = useState<number | null>(null);
  /** Görüşmenin bağlandığı şube; sunucu bildirmediyse boş */
  const [gorusmeSubesi, setGorusmeSubesi] = useState("");
  const [konusuyor, setKonusuyor] = useState(false);
  const [duyuru, setDuyuru] = useState("");
  const gorusmeRef = useRef<Gorusme | null>(null);
  /** Kapanış nedeni: bağlantı kapanınca sohbete yazılacak not */
  const kapanisRef = useRef<string | null>(null);
  const bitisRef = useRef<number | null>(null);
  /** Ajana giden iletiler: ses hizmeti birini geri yankılarsa yeni söz sayılmaz */
  const yazilanlar = useRef<string[]>([]);
  /** Ajana son bildirilen yanıt dili */
  const ajanDili = useRef<Dil>("tr");
  /** Sekme çizili mi: görüşme bağlanırken pano kapanırsa açılan görüşme hemen kapatılır */
  const etkin = useRef(true);
  const [acilis] = useState(tekAcilis);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  /** Bu tarayıcıda sesli görüşme açılabilir mi (bileşen yalnız tarayıcıda çizilir: next/dynamic, ssr: false) */
  const [sesDestek] = useState(() => sesliDestekli(typeof navigator === "undefined" ? null : navigator.mediaDevices));
  const sesliDugme = sesli.mikrofon && sesDestek;
  /** Dosya ekleme yalnız yöneticide (sunucu da denetler: /api/asistan-ses/belge) */
  const belgeAcik = sesli.rol === "admin";
  const foto = usePhotoUpload();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kartMesgul, setKartMesgul] = useState(false);

  const ekle = useCallback((s: Satir) => setSatirlar((l) => [...l, s].slice(-80)), []);

  /** Kartın durumu; Vazgeç, yapılamadı ya da süresi dolduysa önizlemenin düğmeleri geri gelir (fotoğraf kayda bağlanmadı) */
  const kartDegisti = useCallback((next: OpCardState) => {
    const acilir = next.status === "cancelled" || next.status === "failed" || next.status === "expired";
    setSatirlar((l) =>
      l.map((x) =>
        x.tur === "kart" && x.state.card.id === next.card.id ? { ...x, state: next } : acilir && x.tur === "belge" && x.onizleme.fotoId === next.card.photoId ? { ...x, hazir: false } : x,
      ),
    );
  }, []);

  const is = useSesliIs({
    branch,
    kartEkle: (state) => {
      ekle({ tur: "kart", state, is: true });
      setDuyuru(m.duyuru.isKarti(state.card.title));
    },
    kartDegisti,
    metinEkle: (metin) => ekle({ tur: "metin", metin }),
    soruEkle: (soru) => {
      ekle({ tur: "soru", soru });
      setDuyuru(m.duyuru.soru(soru.text));
    },
    subeAyrildi: (sube) => ekle({ tur: "not", metin: m.not.subeAyrildi(sube) }),
  });
  const { simdiki, nabiz, kapat: isKapat, kumanda } = is;

  const bitir = useCallback(async (not: string | null) => {
    const g = gorusmeRef.current;
    if (!g) return;
    kapanisRef.current = not;
    bitisRef.current = null;
    setKonusuyor(false);
    try {
      await g.endSession();
    } catch {
      // Zaten kapanmış
    }
  }, []);

  // Pano kapanınca ya da sekme çizilmeyince görüşme kapanır (mikrofon açık kalmaz)
  useEffect(() => {
    etkin.current = true;
    return () => {
      etkin.current = false;
      const g = gorusmeRef.current;
      gorusmeRef.current = null;
      void g?.endSession().catch(() => {});
    };
  }, []);

  // iPhone Safari: kitaplık yüklenince kurulan ses kilidi dinleyicisi "Sesli başlat" dokunuşundan önce hazır olsun
  useEffect(() => {
    if (sesliDugme) void import("@elevenlabs/client").catch(() => {});
  }, [sesliDugme]);

  // Kalan süre, sessizlik ve durum cümlesi: her saniye
  useEffect(() => {
    if (durum !== "bagli") return;
    const t = window.setInterval(() => {
      const b = bitisRef.current;
      if (!b) return;
      const n = nabiz();
      if (kanal === "sesli" && n === "sessiz") {
        void bitir(m.not.sessizlik);
        return;
      }
      if (kanal === "sesli" && n === "etkin") gorusmeRef.current?.sendUserActivity();
      const sn = Math.ceil((b - Date.now()) / 1000);
      setKalan(sn);
      if (sn <= 0) void bitir(m.not.sureDoldu);
    }, 1000);
    return () => window.clearInterval(t);
  }, [durum, kanal, bitir, nabiz, m]);

  // Yeni satırda sona kaydır; kart son içerikken sorusu ve düğmeleri görünür kalır (tutarlı işin son onayı onlara dokunarak verilir)
  useEffect(() => {
    kaydir(listRef.current, kartaSabit(satirlar));
  }, [satirlar, durum]);

  // İkinci soru açılınca düğmeleri görünür; düğmeye basmak, söz ve durum cümlesi kişinin kaydırdığı yeri bozmaz
  const ikinciSoru = is.acik?.ikinci ? is.acik.id : null;
  useEffect(() => {
    if (ikinciSoru) kaydir(listRef.current, true);
  }, [ikinciSoru]);

  /** Ajana gider; gidenin aynısı yankı listesine yazılır */
  const ilet = useCallback(
    (x: AjanaGiden) => {
      const g = gorusmeRef.current;
      if (!g) return;
      try {
        yazilanlar.current = [...yazilanlar.current.slice(-9), ajanaGonder(g, x, simdiki()?.dil() ?? dil)];
      } catch {
        setHata(baglantiHatasi);
      }
    },
    [dil, baglantiHatasi, simdiki],
  );

  /** Kişi başka dile geçtiyse ajan öğrenir; söz aynı dildeyse hiçbir şey gitmez */
  const dilBildir = useCallback(() => {
    const g = gorusmeRef.current;
    const yeni = simdiki()?.dil();
    if (!g || !yeni || yeni === ajanDili.current) return;
    ajanDili.current = yeni;
    try {
      ajanaGonder(g, { tur: "yanitDili", dil: yeni }, yeni);
    } catch {
      // Görüşme kapanmış: sonraki söz zaten hata gösterir
    }
  }, [simdiki]);

  /** Görüşmeyi açar; açılamazsa null (hata ekranda) */
  const baslat = async (istenen: SesliKanal): Promise<Gorusme | null> => {
    setHata(null);
    setDurum("baglaniyor");
    const r = await oturumIste(window.fetch.bind(window), istenen, dil, branch);
    if (!r.ok) {
      setDurum("bos");
      setHata(r.metin);
      return null;
    }
    const ozet = oturumOzeti(r.yanit);
    const isler = is.ac(ozet, branch);
    const ekranAraclari = istemciAraclari({
      rol: sesli.rol,
      git: (yol) => {
        onGezinme?.(yol);
        router.push(yol);
      },
      alanlar: gorunurFormAlanlari,
      yaz: alanaYaz,
      kartiGoster: kartiVurgula,
      bildir: (metin) => ekle({ tur: "not", metin }),
      dil,
    });
    // Sesle iş yalnız yöneticide ve sunucu görüşmenin kimliğini verdiyse (sunucu da denetler); müdürde araçlar yalnız bunu söyler
    const isAraclari = sesli.rol !== "admin" ? yoneticisizAraclar(isler.dil) : ozet.oturumKimligi ? isler.araclar : {};
    const araclar = { ...ekranAraclari, ...isAraclari };
    try {
      const { Conversation } = await import("@elevenlabs/client");
      const g: Gorusme = await Conversation.startSession(
        baslatSecenekleri(r.yanit, araclar, {
          onMessage: ({ message, role }: { message: string; role: "user" | "agent" }) => {
            const metin = message.trim();
            if (!metin) return;
            if (role === "user") {
              const i = yazilanlar.current.indexOf(metin);
              if (i >= 0) {
                yazilanlar.current.splice(i, 1);
                return;
              }
              // Kişinin sözü: iş isteği ve onay yalnız buradan (ajanın metninden değil)
              isler.dokum(metin);
              dilBildir();
              ekle({ tur: "kisi", metin });
              return;
            }
            isler.ajanSoyledi(metin);
            ekle({ tur: "asistan", metin });
            setDuyuru(m.duyuru.asistan(metin.slice(0, 200)));
          },
          onAgentToolResponse: (p: { tool_name?: string; tool_call_id?: string; is_error?: boolean }) => {
            if (!p.tool_name || !p.tool_call_id) return;
            isler.aracOkudu(p.tool_name);
            if (isAraci(p.tool_name)) return;
            ekle({ tur: "arac", kartId: p.tool_call_id, ad: p.tool_name, hata: p.is_error === true });
          },
          onModeChange: ({ mode }: { mode: "speaking" | "listening" }) => isler.konusuyor(mode === "speaking"),
          onError: () => setHata(baglantiHatasi),
          onDisconnect: (d: { reason: "user" | "agent" | "error" }) => {
            gorusmeRef.current = null;
            bitisRef.current = null;
            isler.kapat();
            if (simdiki() === isler) isKapat();
            setDurum("bos");
            setKanal(null);
            setKalan(null);
            setKonusuyor(false);
            const not = kapanisRef.current ?? (d.reason === "error" ? m.not.koptu : d.reason === "agent" ? m.not.asistanBitirdi : m.not.bitti);
            kapanisRef.current = null;
            ekle({ tur: "not", metin: not, hata: d.reason === "error" });
            setDuyuru(not);
          },
        }, isler.dil),
      );
      if (!etkin.current) {
        void g.endSession().catch(() => {});
        return null;
      }
      gorusmeRef.current = g;
      bitisRef.current = Date.now() + ozet.enCokSureSn * 1000;
      setKalan(ozet.enCokSureSn);
      setKanal(ozet.kanal);
      setGorusmeSubesi(ozet.sube ? (ozet.sube.ad ?? m.butunSubeler) : "");
      setDurum("bagli");
      if (ozet.kanal === "sesli") g.setMicMuted(true);
      // Ajan Türkçe başlar: Türkçe panelde Türkçe konuşana hiçbir şey gitmez
      ajanDili.current = "tr";
      dilBildir();
      if (istenen === "sesli" && ozet.kanal !== "sesli") ekle({ tur: "not", metin: ozet.tavan ? m.not.tavan : m.not.mikrofonKapali });
      return g;
    } catch (e) {
      isKapat();
      setDurum("bos");
      setHata(mikrofonHataMetni(e, dil) ?? baglantiHatasi);
      return null;
    }
  };

  /** Görüşme açıksa ajana yalnız belgenin özet metni (durum ve kalem sayısı); kapalıysa hiçbir şey gitmez */
  const ajanaBildir = (olay: BelgeOlayi) => {
    // Belge dış metindir: bu görüşmede artık hiçbir iş sorulmadan yapılmaz
    simdiki()?.kirlet();
    const g = gorusmeRef.current;
    if (!g) return;
    try {
      ajanaGonder(g, { tur: "belge", olay }, dil);
    } catch {
      // Görüşme kapanmış: önizleme ekranda kalır
    }
  };

  /** Belge seçildi: panelin fiş okumasıyla yüklenir ve okunur, önizleme sunucudan */
  const belgeSec = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || foto.busy || !belgeAcik) return;
    setHata(null);
    setDuyuru(m.duyuru.belgeYukleniyor);
    const r = await foto.upload(file, { kind: "fis", day: businessDate(), read: true });
    if (!r) {
      setDuyuru(m.duyuru.belgeEklenemedi);
      return;
    }
    const on = await belgeIste<{ onizleme: BelgeOnizleme }>(window.fetch.bind(window), { islem: "onizle", fotoId: r.photo.id, ...(branch ? { sube: branch } : {}) }, dil);
    if (!on.ok) {
      setHata(on.metin);
      return;
    }
    // Yüklemenin okuma hatası (sınır, servis) aynen: önizlemenin genel metninden önce
    const onizleme = r.readError && !on.veri.onizleme.okundu ? { ...on.veri.onizleme, hata: r.readError } : on.veri.onizleme;
    ekle({ tur: "belge", onizleme, hazir: false });
    setDuyuru(onizleme.okundu ? m.duyuru.belgeOkundu : m.duyuru.belgeOkunamadi);
    ajanaBildir(onizleme.okundu ? { tur: "okundu", kalem: onizleme.kalem } : { tur: "okunamadi" });
  };

  /** Önizlemeden onay kartı: mevcut kart akışı (planOp); kayıt yalnız kartın Onayla'sında */
  const belgeKarti = async (fotoId: number, tur: BelgeKarti, secim: { tutar: number | null; kategori: string | null }) => {
    if (kartMesgul) return;
    setKartMesgul(true);
    setHata(null);
    const r = await belgeIste<{ kart: OpCard }>(window.fetch.bind(window), {
      islem: "taslak",
      fotoId,
      tur,
      ...(secim.tutar !== null ? { tutar: secim.tutar } : {}),
      // "Seçilmedi" açıkça gider (null): sunucu önerilen kategoriye düşmez
      kategori: secim.kategori,
      ...(branch ? { sube: branch } : {}),
    }, dil);
    setKartMesgul(false);
    if (!r.ok) {
      setHata(r.metin);
      return;
    }
    const kart = r.veri.kart;
    setSatirlar((l) => [...l.map((x) => (x.tur === "belge" && x.onizleme.fotoId === fotoId ? { ...x, hazir: true } : x)), { tur: "kart" as const, state: { card: kart, status: "pending" as const } }].slice(-80));
    // Kartın süresi ekranda dolar (OpCardView kendi içinde hesaplar, durum "pending" kalır): önizlemenin düğmeleri geri
    // gelsin, aynı fotoğraftan yeni kart yeni okuma yapmadan hazırlanabilsin
    const kalan = kartinKalani(kart.expiresAt);
    if (Number.isFinite(kalan)) {
      window.setTimeout(
        () => setSatirlar((l) => (l.some((x) => x.tur === "kart" && x.state.card.id === kart.id && x.state.status === "pending") ? l.map((x) => (x.tur === "belge" && x.onizleme.fotoId === fotoId ? { ...x, hazir: false } : x)) : l)),
        Math.min(Math.max(0, kalan) + 1_000, 2 ** 31 - 1),
      );
    }
    setDuyuru(m.duyuru.kartHazir);
    ajanaBildir({ tur: "taslak" });
  };

  const gonder = async (yazi: string) => {
    const metin = yazi.trim();
    if (!metin || durum === "baglaniyor") return;
    ekle({ tur: "kisi", metin });
    if (!gorusmeRef.current && !(await acilis.calistir(() => baslat("yazili")))) return;
    // Yazılan da kişinin sözüdür; ajana gitmeden deftere girer
    simdiki()?.yaz(metin);
    dilBildir();
    ilet({ tur: "yazilan", metin });
  };

  /** Sorunun düğmesi: seçilen ekrana ve panelin ucuna tam gider, ajana kapıdan (tutarlı ya da gizli seçenek yerine sabit cümle) */
  const secenek = (soru: Question, deger: string) => {
    const oturum = simdiki();
    if (!gorusmeRef.current || !oturum) return;
    ekle({ tur: "kisi", metin: deger });
    ilet(oturum.sec(soru, deger));
  };

  const yaziyiGonder = () => {
    // Görüşme açılırken (izin penceresi dahil) yazı kutuda kalır
    if (durum === "baglaniyor" || acilis.suruyor()) return;
    setInput("");
    void gonder(input);
  };

  const sesliAc = async () => {
    // Önce mikrofon izni: yoksa oturum istenmez (günlük görüşme hakkı düşmez)
    setHata(null);
    const izin = await mikrofonIzniAl(navigator.mediaDevices, dil);
    if (izin) {
      setHata(izin);
      return;
    }
    if (!etkin.current) return;
    // Yazılı görüşme açıksa kapanır: sesli görüşme yeni bir oturumdur
    if (gorusmeRef.current) await bitir(m.not.yaziliKapandi);
    await baslat("sesli");
  };
  /** İzin beklenirken ya da bağlanırken ikinci dokunuş ikinci görüşme açmaz */
  const sesliBaslat = () => acilis.calistir(sesliAc);

  const mikrofon = (acik: boolean) => {
    const g = gorusmeRef.current;
    if (!g || kanal !== "sesli") return;
    setKonusuyor(acik);
    if (acik) simdiki()?.bas();
    else simdiki()?.birak();
    try {
      g.setMicMuted(!acik);
    } catch {
      setHata(baglantiHatasi);
    }
  };

  const basKonusTus = (e: KeyboardEvent<HTMLButtonElement>, acik: boolean) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (acik && e.repeat) return;
    mikrofon(acik);
  };

  const onInputKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      yaziyiGonder();
    }
  };

  const sesliAcik = durum === "bagli" && kanal === "sesli";
  const mesgul = durum === "baglaniyor";
  const sonSoru = satirlar.at(-1)?.tur === "asistan" ? satirlar.length - 2 : satirlar.length - 1;

  /** Kart beklerken düğmelerin üstündeki cümle: söz yalnız bu görüşmenin açık kartına bağlıdır, önceki görüşmenin kartı ekrandan */
  const kartIpucu = (card: OpCard, ikinci: boolean): string => {
    const t = m.kartIpucu;
    const sozle = durum === "bagli" && card.id === is.acik?.id && (ikinci ? sesleKesinlesir(card) : sesleOnaylanir(card));
    if (!sozle) return ikinci ? t.kesinEkran : t.ekran;
    return sesliAcik ? (ikinci ? t.kesinSoyle : t.soyle) : ikinci ? t.kesinYaz : t.yaz;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-component="sesli-asistan">
      <div ref={listRef} tabIndex={-1} aria-label={m.konusma} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 focus:outline-none max-lg:space-y-5 max-lg:px-5 max-lg:pt-2">
        {!satirlar.length ? (
          <div className="space-y-2 text-[14px] leading-6 text-ink-soft max-lg:text-[16px] max-lg:leading-7">
            <p>
              {m.tanitim}
              {sesliDugme ? m.tanitimSesli : sesli.mikrofon ? m.tanitimSessiz : ""}
            </p>
            <p className="text-[12.5px] leading-5 text-ink-mute max-lg:text-[14px]">
              {sesli.deneme ? m.deneme : ""}
              {sesli.kapsamAdi ? m.kapsam(sesli.kapsamAdi) : ""}
              {m.kurallar}
              {belgeAcik ? m.kurallarBelge : ""}
            </p>
            <details className="group rounded-xl px-3 py-2 text-[12.5px] leading-5 text-ink-mute ring-1 ring-line max-lg:text-[14px]" data-kvkk="asistan">
              <summary className="cursor-pointer font-medium text-ink-soft">{m.kvkk.baslik}</summary>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-pretty">
                {m.kvkk.maddeler.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </details>
          </div>
        ) : null}
        {satirlar.map((s, i) =>
          s.tur === "kisi" ? (
            <p key={i} className="rounded-card bg-panel px-3.5 py-2.5 text-[14px] leading-6 break-words whitespace-pre-wrap text-ink max-lg:text-[16px] max-lg:leading-7">
              {s.metin}
            </p>
          ) : s.tur === "asistan" ? (
            <p key={i} className="text-[14px] leading-6 break-words whitespace-pre-wrap text-ink max-lg:text-[16px] max-lg:leading-7 dark:text-ink-soft">
              {s.metin}
            </p>
          ) : s.tur === "belge" ? (
            <BelgeOnizlemeKarti
              key={`belge-${s.onizleme.fotoId}`}
              onizleme={s.onizleme}
              mesgul={kartMesgul}
              hazir={s.hazir}
              onKart={(tur, secim) => void belgeKarti(s.onizleme.fotoId, tur, secim)}
              onKaldir={() => setSatirlar((l) => l.filter((x) => x !== s))}
            />
          ) : s.tur === "kart" ? (
            // Kumanda belge kartında da var: sözle onaylanmaz ama ekrandaki sorusu son soru sayılır (is-oturumu.ts)
            <OpCardView key={s.state.card.id} state={s.state} onChange={kartDegisti} kumanda={kumanda} {...(s.is ? { ipucu: (ikinci: boolean) => kartIpucu(s.state.card, ikinci) } : {})} />
          ) : s.tur === "metin" ? (
            <MarkdownView key={i} text={s.metin} className="max-lg:text-[16px] max-lg:leading-7" />
          ) : s.tur === "soru" ? (
            // Seçim kişinin yeni sözüdür; yalnız son soru seçilebilir
            <div key={i}>
              <p className="text-[14px] leading-6 break-words text-ink max-lg:text-[16px] max-lg:leading-7">{s.soru.text}</p>
              {i === sonSoru ? <QuestionChips question={s.soru} onPick={(v) => secenek(s.soru, v)} disabled={mesgul} /> : null}
            </div>
          ) : s.tur === "arac" ? (
            <p key={i} data-kart-id={s.kartId} className="flex items-center gap-1.5 rounded-lg px-1 text-[12.5px] leading-5 text-ink-mute ring-brand-500 data-[vurgu]:ring-2 max-lg:text-[14px]">
              <Wrench className="size-3.5 shrink-0" aria-hidden="true" />
              {(s.hata ? m.aracOkunamadi : m.aracOkundu)(sesAracEtiketi(s.ad, dil))}
            </p>
          ) : (
            <p key={i} className={cn("text-[12.5px] leading-5 max-lg:text-[14px]", s.hata ? "text-warn-ink dark:text-brass-300" : "text-ink-mute")}>
              {s.metin}
            </p>
          ),
        )}
        {mesgul ? (
          <p className="flex items-center gap-2 text-[13px] text-ink-mute max-lg:text-[14px]">
            <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> {m.baglaniyor}
          </p>
        ) : null}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {duyuru}
      </p>

      <div className="shrink-0 border-t border-line px-3 pt-2.5 pb-3 max-lg:border-t-0 max-lg:px-4 max-lg:pt-1">
        {hata ? (
          <p className="mb-2 rounded-xl bg-panel px-3 py-2 text-[13px] leading-5 text-ink-soft max-lg:text-[15px] max-lg:leading-6" role="alert">
            {hata}
          </p>
        ) : null}
        {foto.phase.kind !== "idle" ? <PhotoStatus phase={foto.phase} className="mb-1.5 px-1" /> : null}
        {durum === "bagli" ? (
          <div className="mb-1.5 flex items-center gap-2 px-1 text-[12px] leading-4 text-ink-mute max-lg:text-[13px]">
            <span className="flex-1">
              {kanal === "sesli" ? m.sesliGorusme : m.yaziliGorusme}
              {gorusmeSubesi ? ` · ${gorusmeSubesi}` : ""}
              {kalan !== null ? m.kalan(kalanSure(kalan)) : ""}
            </span>
            <button
              type="button"
              onClick={() => void bitir(null)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2 text-[12.5px] font-medium text-ink-mute hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:h-11 max-lg:text-[14px] pointer-coarse:h-11"
            >
              <PhoneOff className="size-3.5" aria-hidden="true" /> {m.bitir}
            </button>
          </div>
        ) : null}
        {durum === "bagli" && is.evre !== "hazir" ? (
          <p
            data-ses-evre={is.evre}
            className={cn("mb-1.5 flex items-center gap-1.5 px-1 text-[13px] leading-5 max-lg:text-[15px]", is.evre === "onay" || is.evre === "ikinciOnay" ? "font-medium text-ink" : "text-ink-mute")}
          >
            {is.evre === "yaziliyor" || is.evre === "calisiyor" ? <LoaderCircle className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {m.evre[is.evre]}
          </p>
        ) : null}
        {sesliAcik ? (
          <button
            type="button"
            aria-pressed={konusuyor}
            aria-keyshortcuts="Space Enter"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              mikrofon(true);
            }}
            onPointerUp={() => mikrofon(false)}
            onPointerCancel={() => mikrofon(false)}
            onLostPointerCapture={() => mikrofon(false)}
            onBlur={() => konusuyor && mikrofon(false)}
            onKeyDown={(e) => basKonusTus(e, true)}
            onKeyUp={(e) => basKonusTus(e, false)}
            onContextMenu={(e) => e.preventDefault()}
            className={cn(
              "mb-2 flex min-h-12 w-full cursor-pointer touch-none items-center justify-center gap-2 rounded-full text-[15px] font-medium select-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:min-h-14 max-lg:text-[16px]",
              konusuyor ? "bg-primary text-on-primary" : "bg-panel text-ink ring-1 ring-line-strong",
            )}
          >
            <Mic className="size-5" aria-hidden="true" />
            {konusuyor ? m.dinliyor : m.basili}
          </button>
        ) : null}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            yaziyiGonder();
          }}
        >
          {sesliDugme && !sesliAcik ? (
            <button
              type="button"
              onClick={() => void sesliBaslat()}
              disabled={mesgul}
              aria-label={m.baslat}
              title={m.baslatNot}
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-panel text-ink-mute hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
            >
              <Mic className="size-5" aria-hidden="true" />
            </button>
          ) : null}
          {belgeAcik ? (
            <>
              {/* Belge (fiş, e-Arşiv, fatura): panelin fiş okuması; önizleme ve onay kartı ekranda, ElevenLabs'e gitmez */}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={foto.busy}
                aria-label={m.belgeEkle}
                title={m.belgeEkleNot}
                data-belge-dugmesi
                className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-panel text-ink-mute hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
              >
                {foto.busy ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Paperclip className="size-5" aria-hidden="true" />}
              </button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void belgeSec(e)} />
            </>
          ) : null}
          <label htmlFor={`${id}-soru`} className="sr-only">
            {m.sorunuz}
          </label>
          <textarea
            id={`${id}-soru`}
            ref={inputRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              simdiki()?.kipirdadi();
            }}
            onKeyDown={onInputKey}
            rows={1}
            maxLength={1000}
            placeholder={m.yazin}
            className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-card bg-panel px-3.5 py-2.5 text-[16px] leading-6 text-ink placeholder:text-ink-mute focus:ring-2 focus:ring-ink/25 focus:outline-none lg:text-[14px]"
          />
          <button
            type="submit"
            aria-label={m.gonder}
            title={m.gonderNot}
            disabled={!input.trim() || mesgul}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
          >
            <ArrowUp className="size-5" aria-hidden="true" />
          </button>
        </form>
        <p className={cn("mt-1.5 px-1 text-[11.5px] leading-4 text-ink-mute max-lg:text-[13px] max-lg:leading-5", sheet && "max-lg:hidden")}>
          {m.altNot}
        </p>
      </div>
    </div>
  );
}
