"use client";

import { ArrowUp, LoaderCircle, Mic, Paperclip, PhoneOff, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";

import { PhotoStatus, usePhotoUpload } from "@/components/panel/photo-picker";
import { ASISTAN_KVKK_BASLIGI, ASISTAN_KVKK_METNI } from "@/lib/asistan-kvkk";
import { belgeIste, belgeOzeti, type BelgeKarti, type BelgeOlayi, type BelgeOnizleme } from "@/lib/asistan-ses/belge";
import { istemciAraclari } from "@/lib/asistan-ses/istemci-araclari";
import {
  baslatSecenekleri,
  kalanSure,
  mikrofonHataMetni,
  mikrofonIzniAl,
  oturumIste,
  oturumOzeti,
  SESLI_BAGLANTI_HATASI,
  sesAracEtiketi,
  sesliDestekli,
  type SesliKanal,
  type SesliSekme,
} from "@/lib/asistan-ses/istemci";
import type { OpCard, OpCardState } from "@/lib/assistant/ops";
import { businessDate } from "@/lib/cash-report";
import { cn } from "@/lib/utils";

import { BelgeOnizlemeKarti } from "./belge-onizleme";
import { OpCardView } from "./op-card";
import { alanaYaz, gorunurFormAlanlari, kartiVurgula } from "./sesli-dom";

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
 * - İstemci araçları (sayfa aç, form doldur, kart göster) kaydetmez; yaptığı her şey sohbette kısa notla görünür.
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
  | { tur: "kart"; state: OpCardState };

type Durum = "bos" | "baglaniyor" | "bagli";

/** SDK'nın görüşme nesnesinden kullanılan kısım */
interface Gorusme {
  endSession(): Promise<void>;
  sendUserMessage(text: string): void;
  setMicMuted(muted: boolean): void;
  sendContextualUpdate(text: string): void;
}

/** Onay kartının süresinin bitmesine kalan (ms); tarih okunamazsa NaN */
const kartinKalani = (expiresAt: string) => Date.parse(expiresAt) - Date.now();

export function SesliAsistan({ sesli, sheet, branch, onGezinme }: { sesli: SesliSekme; sheet: boolean; branch?: string; onGezinme?: (yol: string) => void }) {
  const router = useRouter();
  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [durum, setDurum] = useState<Durum>("bos");
  const [kanal, setKanal] = useState<SesliKanal | null>(null);
  const [input, setInput] = useState("");
  const [hata, setHata] = useState<string | null>(null);
  const [kalan, setKalan] = useState<number | null>(null);
  const [konusuyor, setKonusuyor] = useState(false);
  const [duyuru, setDuyuru] = useState("");
  const gorusmeRef = useRef<Gorusme | null>(null);
  /** Kapanış nedeni: bağlantı kapanınca sohbete yazılacak not */
  const kapanisRef = useRef<string | null>(null);
  const bitisRef = useRef<number | null>(null);
  /** Yazılı gönderilen metinler: sesli görüşmede aynı metin döküm olarak gelirse iki kez yazılmaz */
  const yazilanlar = useRef<string[]>([]);
  /** Sekme çizili mi: görüşme bağlanırken pano kapanırsa açılan görüşme hemen kapatılır */
  const etkin = useRef(true);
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

  // Kalan süre: her saniye; dolunca görüşme kapanır
  useEffect(() => {
    if (durum !== "bagli") return;
    const t = window.setInterval(() => {
      const b = bitisRef.current;
      if (!b) return;
      const sn = Math.ceil((b - Date.now()) / 1000);
      setKalan(sn);
      if (sn <= 0) void bitir("Görüşme süresi doldu; yeni bir soruyla yeniden başlayabilirsiniz.");
    }, 1000);
    return () => window.clearInterval(t);
  }, [durum, bitir]);

  // Yeni satırda sona kaydır
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [satirlar, durum]);

  /** Görüşmeyi açar; açılamazsa null (hata ekranda) */
  const baslat = async (istenen: SesliKanal): Promise<Gorusme | null> => {
    setHata(null);
    setDurum("baglaniyor");
    const r = await oturumIste(window.fetch.bind(window), istenen);
    if (!r.ok) {
      setDurum("bos");
      setHata(r.metin);
      return null;
    }
    const ozet = oturumOzeti(r.yanit);
    const araclar = istemciAraclari({
      rol: sesli.rol,
      git: (yol) => {
        onGezinme?.(yol);
        router.push(yol);
      },
      alanlar: gorunurFormAlanlari,
      yaz: alanaYaz,
      kartiGoster: kartiVurgula,
      bildir: (metin) => ekle({ tur: "not", metin }),
    });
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
              ekle({ tur: "kisi", metin });
              return;
            }
            ekle({ tur: "asistan", metin });
            setDuyuru(`Asistan: ${metin.slice(0, 200)}`);
          },
          onAgentToolResponse: (p: { tool_name?: string; tool_call_id?: string; is_error?: boolean }) => {
            if (!p.tool_name || !p.tool_call_id) return;
            ekle({ tur: "arac", kartId: p.tool_call_id, ad: p.tool_name, hata: p.is_error === true });
          },
          onError: () => setHata(SESLI_BAGLANTI_HATASI),
          onDisconnect: (d: { reason: "user" | "agent" | "error" }) => {
            gorusmeRef.current = null;
            bitisRef.current = null;
            setDurum("bos");
            setKanal(null);
            setKalan(null);
            setKonusuyor(false);
            const not = kapanisRef.current ?? (d.reason === "error" ? "Bağlantı koptu; yeni bir soruyla yeniden başlayabilirsiniz." : d.reason === "agent" ? "Asistan görüşmeyi bitirdi." : "Görüşme bitti.");
            kapanisRef.current = null;
            ekle({ tur: "not", metin: not, hata: d.reason === "error" });
            setDuyuru(not);
          },
        }),
      );
      if (!etkin.current) {
        void g.endSession().catch(() => {});
        return null;
      }
      gorusmeRef.current = g;
      bitisRef.current = Date.now() + ozet.enCokSureSn * 1000;
      setKalan(ozet.enCokSureSn);
      setKanal(ozet.kanal);
      setDurum("bagli");
      if (ozet.kanal === "sesli") g.setMicMuted(true);
      if (istenen === "sesli" && ozet.kanal !== "sesli") ekle({ tur: "not", metin: "Mikrofon ayarı kapalı: görüşme yazılı sürüyor." });
      return g;
    } catch (e) {
      setDurum("bos");
      setHata(mikrofonHataMetni(e) ?? SESLI_BAGLANTI_HATASI);
      return null;
    }
  };

  /** Görüşme açıksa ajana yalnız belgenin özet metni (durum ve kalem sayısı); kapalıysa hiçbir şey gitmez */
  const ajanaBildir = (olay: BelgeOlayi) => {
    const g = gorusmeRef.current;
    if (!g) return;
    try {
      g.sendContextualUpdate(belgeOzeti(olay));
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
    setDuyuru("Belge yükleniyor");
    const r = await foto.upload(file, { kind: "fis", day: businessDate(), read: true });
    if (!r) {
      setDuyuru("Belge eklenemedi");
      return;
    }
    const on = await belgeIste<{ onizleme: BelgeOnizleme }>(window.fetch.bind(window), { islem: "onizle", fotoId: r.photo.id, ...(branch ? { sube: branch } : {}) });
    if (!on.ok) {
      setHata(on.metin);
      return;
    }
    // Yüklemenin okuma hatası (sınır, servis) aynen: önizlemenin genel metninden önce
    const onizleme = r.readError && !on.veri.onizleme.okundu ? { ...on.veri.onizleme, hata: r.readError } : on.veri.onizleme;
    ekle({ tur: "belge", onizleme, hazir: false });
    setDuyuru(onizleme.okundu ? "Belge okundu; önizleme ekranda" : "Belge okunamadı; nedeni ekranda");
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
    });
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
    setDuyuru("Onay kartı hazırlandı; Onayla'ya basmadıkça kaydedilmez");
    ajanaBildir({ tur: "taslak" });
  };

  /** Kartın durumu; Vazgeç, yapılamadı ya da süresi dolduysa önizlemenin düğmeleri geri gelir (fotoğraf kayda bağlanmadı) */
  const kartDegisti = useCallback((next: OpCardState) => {
    const acilir = next.status === "cancelled" || next.status === "failed" || next.status === "expired";
    setSatirlar((l) =>
      l.map((x) =>
        x.tur === "kart" && x.state.card.id === next.card.id ? { ...x, state: next } : acilir && x.tur === "belge" && x.onizleme.fotoId === next.card.photoId ? { ...x, hazir: false } : x,
      ),
    );
  }, []);

  const gonder = async () => {
    const metin = input.trim();
    if (!metin || durum === "baglaniyor") return;
    setInput("");
    ekle({ tur: "kisi", metin });
    const g = gorusmeRef.current ?? (await baslat("yazili"));
    if (!g) return;
    yazilanlar.current = [...yazilanlar.current.slice(-9), metin];
    try {
      g.sendUserMessage(metin);
    } catch {
      setHata(SESLI_BAGLANTI_HATASI);
    }
  };

  const sesliBaslat = async () => {
    if (durum === "baglaniyor") return;
    // Önce mikrofon izni: yoksa oturum istenmez (günlük görüşme hakkı düşmez)
    setHata(null);
    const izin = await mikrofonIzniAl(navigator.mediaDevices);
    if (izin) {
      setHata(izin);
      return;
    }
    // Yazılı görüşme açıksa kapanır: sesli görüşme yeni bir oturumdur
    if (gorusmeRef.current) await bitir("Yazılı görüşme kapandı; sesli görüşme açılıyor.");
    await baslat("sesli");
  };

  const mikrofon = (acik: boolean) => {
    const g = gorusmeRef.current;
    if (!g || kanal !== "sesli") return;
    setKonusuyor(acik);
    try {
      g.setMicMuted(!acik);
    } catch {
      setHata(SESLI_BAGLANTI_HATASI);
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
      void gonder();
    }
  };

  const sesliAcik = durum === "bagli" && kanal === "sesli";
  const mesgul = durum === "baglaniyor";

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-component="sesli-asistan">
      <div ref={listRef} tabIndex={-1} aria-label="Sesli asistanla konuşma" className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 focus:outline-none max-lg:space-y-5 max-lg:px-5 max-lg:pt-2">
        {!satirlar.length ? (
          <div className="space-y-2 text-[14px] leading-6 text-ink-soft max-lg:text-[16px] max-lg:leading-7">
            <p>
              Sorunuzu yazın; asistan panelin rakamlarını araçlarla okuyup yanıtlar.
              {sesliDugme ? " Sesli konuşmak için Sesli başlat'a basın, sonra düğmeyi basılı tutup konuşun." : sesli.mikrofon ? " Bu tarayıcıda sesli görüşme açılamıyor; yazarak sorabilirsiniz." : ""}
            </p>
            <p className="text-[12.5px] leading-5 text-ink-mute max-lg:text-[14px]">
              {sesli.deneme ? "Deneme sürecinde. " : ""}
              {sesli.kapsamAdi ? `Yalnız ${sesli.kapsamAdi} şubesinin verisine bakar. ` : ""}
              Hiçbir kaydı değiştirmez; yalnız Kaydet düğmeli formlara yazar ve siz Kaydet&apos;e basmadan kaydedilmez. Görüşme en çok 10 dakika.
              {belgeAcik ? " Ataş düğmesiyle fiş ya da fatura fotoğrafı ekleyebilirsiniz: önizleme ve onay kartı ekranda, belge ses hizmetine gönderilmez." : ""}
            </p>
            <details className="group rounded-card px-3 py-2 text-[12.5px] leading-5 text-ink-mute ring-1 ring-line max-lg:text-[14px]" data-kvkk="asistan">
              <summary className="cursor-pointer font-medium text-ink-soft">{ASISTAN_KVKK_BASLIGI}</summary>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-pretty">
                {ASISTAN_KVKK_METNI.map((m) => (
                  <li key={m}>{m}</li>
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
            <OpCardView key={s.state.card.id} state={s.state} onChange={kartDegisti} />
          ) : s.tur === "arac" ? (
            <p key={i} data-kart-id={s.kartId} className="flex items-center gap-1.5 rounded-lg px-1 text-[12.5px] leading-5 text-ink-mute ring-brand-500 data-[vurgu]:ring-2 max-lg:text-[14px]">
              <Wrench className="size-3.5 shrink-0" aria-hidden="true" />
              {sesAracEtiketi(s.ad)}
              {s.hata ? " okunamadı" : " okundu"}
            </p>
          ) : (
            <p key={i} className={cn("text-[12.5px] leading-5 max-lg:text-[14px]", s.hata ? "text-warn-ink dark:text-brass-300" : "text-ink-mute")}>
              {s.metin}
            </p>
          ),
        )}
        {mesgul ? (
          <p className="flex items-center gap-2 text-[13px] text-ink-mute max-lg:text-[14px]">
            <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Bağlanıyor…
          </p>
        ) : null}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {duyuru}
      </p>

      <div className="shrink-0 border-t border-line px-3 pt-2.5 pb-3 max-lg:border-t-0 max-lg:px-4 max-lg:pt-1">
        {hata ? (
          <p className="mb-2 rounded-card bg-panel px-3 py-2 text-[13px] leading-5 text-ink-soft max-lg:text-[15px] max-lg:leading-6" role="alert">
            {hata}
          </p>
        ) : null}
        {foto.phase.kind !== "idle" ? <PhotoStatus phase={foto.phase} className="mb-1.5 px-1" /> : null}
        {durum === "bagli" ? (
          <div className="mb-1.5 flex items-center gap-2 px-1 text-[12px] leading-4 text-ink-mute max-lg:text-[13px]">
            <span className="flex-1">
              {kanal === "sesli" ? "Sesli görüşme" : "Yazılı görüşme"}
              {kalan !== null ? ` · kalan ${kalanSure(kalan)}` : ""}
            </span>
            <button
              type="button"
              onClick={() => void bitir(null)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2 text-[12.5px] font-medium text-ink-mute hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-lg:h-11 max-lg:text-[14px] pointer-coarse:h-11"
            >
              <PhoneOff className="size-3.5" aria-hidden="true" /> Görüşmeyi bitir
            </button>
          </div>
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
            {konusuyor ? "Dinliyor… bırakınca gönderilir" : "Basılı tutun ve konuşun"}
          </button>
        ) : null}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void gonder();
          }}
        >
          {sesliDugme && !sesliAcik ? (
            <button
              type="button"
              onClick={() => void sesliBaslat()}
              disabled={mesgul}
              aria-label="Sesli görüşmeyi başlat"
              title="Sesli görüşmeyi başlat (mikrofon izni istenir)"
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
                aria-label="Belge ekle"
                title="Belge ekle (fiş ya da fatura fotoğrafı): okunur, önizleme ve onay kartı ekranda"
                data-belge-dugmesi
                className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-panel text-ink-mute hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
              >
                {foto.busy ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Paperclip className="size-5" aria-hidden="true" />}
              </button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void belgeSec(e)} />
            </>
          ) : null}
          <label htmlFor={`${id}-soru`} className="sr-only">
            Sesli asistana sorunuz
          </label>
          <textarea
            id={`${id}-soru`}
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onInputKey}
            rows={1}
            maxLength={1000}
            placeholder="Sorunuzu yazın…"
            className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-card bg-panel px-3.5 py-2.5 text-[16px] leading-6 text-ink placeholder:text-ink-mute focus:ring-2 focus:ring-ink/25 focus:outline-none lg:text-[14px]"
          />
          <button
            type="submit"
            aria-label="Gönder"
            title="Gönder (Enter)"
            disabled={!input.trim() || mesgul}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
          >
            <ArrowUp className="size-5" aria-hidden="true" />
          </button>
        </form>
        <p className={cn("mt-1.5 px-1 text-[11.5px] leading-4 text-ink-mute max-lg:text-[13px] max-lg:leading-5", sheet && "max-lg:hidden")}>
          ElevenLabs ile çalışır; önemli rakamları ekranda kontrol edin.
        </p>
      </div>
    </div>
  );
}
