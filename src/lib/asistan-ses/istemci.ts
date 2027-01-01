import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";

import { sesHata, sesMetin } from "./ses-metin";

/*
 * Sesli asistanın (ElevenLabs ajanı) tarayıcı tarafı: oturum ucunun yanıtı, hata metinleri ve görüşmeyi başlatan
 * seçenekler (docs/ASISTAN-SES.md › Ekran). Saf ve istemciye güvenli: ağ ve SDK dışarıdan verilir, testler doğrudan
 * çağırır (tests/asistan-ses-pel3.test.ts).
 *
 * Belirteç (oturum ucunun `belirtec` alanı ve `dinamikDegiskenler.secret__oturum`) YALNIZ görüşmeyi başlatan seçeneklere
 * gider: ekranın durumuna, günlüğe, konsola ve tarayıcı deposuna (localStorage, sessionStorage) yazılmaz. Ekranın tuttuğu
 * tek şey `oturumOzeti`dir (kanal, süre, görüşmenin kimliği ve şubesi; belirteç ve imzalı adres yok).
 */

/** Ekranın "Sesli asistan" sekmesi: sunucu izin verdiyse (src/server/asistan-ses/gorunum.ts) dolu, yoksa sekme yok */
export interface SesliSekme {
  rol: Role;
  /** Mikrofon ayarı açık mı (kapalıyken bas-konuş düğmesi yok; oturum yine de sunucuda yazılıya düşer) */
  mikrofon: boolean;
  /** Deneme modu */
  deneme: boolean;
  /** Tek şubelik kapsamda şubenin adı (deneme şubesi ya da müdürün şubesi); bütün şubelerde null */
  kapsamAdi: string | null;
}

export type SesliKanal = "sesli" | "yazili";

/** Oturum ucunun yanıtı (src/server/asistan-ses/oturum.ts › OturumYaniti; yalnız ekranın kullandığı alanlar) */
export interface OturumYaniti {
  signedUrl: string;
  kanal: SesliKanal;
  kullaniciAdi: string;
  enCokSureSn: number;
  dinamikDegiskenler: Record<string, string>;
  /** Sesin ve yazı dökümünün dili: yalnız İngilizce görende ve ajan dil seçimine açıksa (oturum.ts); yoksa ajanın kendi dili */
  dil?: "en";
  /** Görüşmenin kimliği (gizli değil; iş isteğinde gider). Yoksa görüşmede iş yapılmaz */
  oturumKimligi?: string;
  /** Görüşmenin bağlandığı ekran şubesi; `ad` null: bütün şubeler */
  sube?: { id: string; ad: string | null } | null;
  /** Sesin aylık tutar sınırı doldu: görüşme yazılı açıldı */
  tavan?: true;
}

/** Ekranın tuttuğu özet: belirteç ve imzalı adres YOK */
export interface OturumOzeti {
  kanal: SesliKanal;
  enCokSureSn: number;
  oturumKimligi: string | null;
  sube: { id: string; ad: string | null } | null;
  tavan: boolean;
}

export const OTURUM_UCU = "/api/asistan-ses/oturum";

/** Durum koduna göre ekrandaki sade metin (sunucunun `hata` metni varsa o; 401 ve 404'te yalnız bu) */
export const SESLI_HATA_METINLERI: Record<number, string> = sesHata.tr.durum;
export const SESLI_AG_HATASI = sesHata.tr.ag;
export const SESLI_BAGLANTI_HATASI = sesHata.tr.baglanti;

/**
 * Ekranda gösterilecek hata metni: 404'te sunucunun metni yok (uç yokmuş gibi), 401'de de ekranınki (oturum kapanınca sunucu
 * kişinin dilini bilmez), ötekilerde sunucunun kişinin dilindeki metni
 */
export function oturumHataMetni(status: number, govde: unknown, dil: Dil = "tr"): string {
  const durum: Record<number, string> = sesHata(dil).durum;
  const sunucu = govde && typeof govde === "object" ? (govde as { hata?: unknown }).hata : undefined;
  if (status !== 404 && status !== 401 && typeof sunucu === "string" && sunucu.trim() && sunucu.length <= 300) return sunucu.trim();
  return durum[status] ?? durum[500];
}

/** Yanıt beklenen biçimde mi (imzalı adres wss://, değişkenler düz metin) */
function yanitMi(v: unknown): v is OturumYaniti {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  const d = r.dinamikDegiskenler;
  return (
    typeof r.signedUrl === "string" &&
    /^wss:\/\//.test(r.signedUrl) &&
    (r.kanal === "sesli" || r.kanal === "yazili") &&
    typeof r.enCokSureSn === "number" &&
    Number.isFinite(r.enCokSureSn) &&
    r.enCokSureSn > 0 &&
    !!d &&
    typeof d === "object" &&
    !Array.isArray(d) &&
    Object.values(d).every((x) => typeof x === "string")
  );
}

export type OturumSonucu = { ok: true; yanit: OturumYaniti } | { ok: false; status: number; metin: string };

/** Oturum ucunu çağırır (panelin kendi sayfasından, çerez oturumu). Ağ hatası da sade metne döner */
export async function oturumIste(fetcher: typeof fetch, kanal: SesliKanal, dil: Dil = "tr", sube?: string): Promise<OturumSonucu> {
  let res: Response;
  try {
    res = await fetcher(OTURUM_UCU, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kanal, ...(sube ? { sube } : {}) }), cache: "no-store", credentials: "same-origin" });
  } catch {
    return { ok: false, status: 0, metin: sesHata(dil).ag };
  }
  const govde = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) return { ok: false, status: res.status, metin: oturumHataMetni(res.status, govde, dil) };
  if (!yanitMi(govde)) return { ok: false, status: 502, metin: sesHata(dil).durum[502] };
  return { ok: true, yanit: govde };
}

/** Ekranın tuttuğu özet (belirteç ve imzalı adres dışarıda kalır) */
export function oturumOzeti(y: OturumYaniti): OturumOzeti {
  const s = y.sube;
  return {
    kanal: y.kanal,
    enCokSureSn: y.enCokSureSn,
    oturumKimligi: typeof y.oturumKimligi === "string" ? y.oturumKimligi : null,
    sube: s && typeof s.id === "string" ? { id: s.id, ad: typeof s.ad === "string" ? s.ad : null } : null,
    tavan: y.tavan === true,
  };
}

/**
 * Ses işleme modülleri (AudioWorklet) panelin kendi kökeninden: CSP'nin script-src'si `blob:` ve `data:` istemez
 * (public/asistan-ses/; tests/asistan-ses-pel3.test.ts kopyaların kurulu sürümle aynı olduğunu denetler)
 */
export const SES_ISLEME_YOLLARI = {
  rawAudioProcessor: "/asistan-ses/rawAudioProcessor.js",
  audioConcatProcessor: "/asistan-ses/audioConcatProcessor.js",
} as const;

/**
 * `Conversation.startSession`'ın seçenekleri. Kanal oturum yanıtındaki kanaldır (sunucu yetkilidir: mikrofon ayarı
 * kapalıysa "sesli" istense de "yazili" döner). Dinamik değişkenler yanıttaki gibi aynen (secret__oturum dahil); başka
 * yere kopyalanmaz. Bağlantı imzalı adresle websocket (LiveKit / WebRTC kullanılmaz). `overrides` yalnız yanıtta dil
 * varsa: ajan onu tanımayıp görüşmeyi kapatabileceği için sunucu açmadıkça hiç gönderilmez
 */
export function baslatSecenekleri<A extends object, G extends object>(y: OturumYaniti, araclar: A, geriCagirmalar: G) {
  return {
    ...geriCagirmalar,
    signedUrl: y.signedUrl,
    connectionType: "websocket" as const,
    textOnly: y.kanal === "yazili",
    dynamicVariables: y.dinamikDegiskenler,
    clientTools: araclar,
    workletPaths: { ...SES_ISLEME_YOLLARI },
    ...(y.dil === "en" ? { overrides: { agent: { language: "en" as const } } } : {}),
  };
}

/** Kalan süre metni ("9:41") */
export function kalanSure(sn: number): string {
  const s = Math.max(0, Math.floor(sn));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Görüşme açılınca İngilizce görende ajana giden bağlam (yalnız model okur; kişiye ait bilgi yok) */
// dil-sabit: ajan okur
export const YANIT_DILI_BAGLAMI = "Kullanıcının paneli İngilizce: bu görüşmedeki bütün yanıtlarını İngilizce ver (British English). Ürün ve kişi adlarını çevirme.";

/** Araç sonucu kartının adı (bu kanalın araçları ve istemci araçları; bilinmeyen ad olduğu gibi) */
export function sesAracEtiketi(ad: string, dil: Dil = "tr"): string {
  return (sesMetin(dil).arac as Record<string, string>)[ad] ?? ad.replace(/_/g, " ").slice(0, 40);
}

/**
 * Bu tarayıcıda sesli görüşme açılabilir mi. Mikrofonun örnekleme hızı kısıtı desteklenmiyorsa (ör. Firefox) ElevenLabs
 * kitaplığı yeniden örnekleme modülünü üçüncü taraf bir adresten (cdn.jsdelivr.net) yükler: CSP bunu engeller ve
 * panelin kendi kökeninden sunulmuyor. Bu tarayıcılarda "Sesli başlat" çizilmez, görüşme yazılı sürer
 */
export function sesliDestekli(md: Pick<MediaDevices, "getSupportedConstraints"> | undefined | null): boolean {
  try {
    return typeof md?.getSupportedConstraints === "function" && md.getSupportedConstraints().sampleRate === true;
  } catch {
    return false;
  }
}

export const MIKROFON_HATA_METINLERI = sesHata.tr.mikrofon;

/** Mikrofon hatasının sade metni (getUserMedia'nın hata adları); mikrofonla ilgili değilse null */
export function mikrofonHataMetni(e: unknown, dil: Dil = "tr"): string | null {
  const m = sesHata(dil).mikrofon;
  const ad = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  if (ad === "NotAllowedError" || ad === "SecurityError" || ad === "PermissionDeniedError") return m.izin;
  if (ad === "NotFoundError" || ad === "OverconstrainedError" || ad === "DevicesNotFoundError") return m.yok;
  if (ad === "NotReadableError" || ad === "TrackStartError" || ad === "AbortError") return m.mesgul;
  return null;
}

/**
 * Sesli görüşmeden ÖNCE mikrofon izni alınır ve akış hemen bırakılır: izin yoksa oturum ucu çağrılmaz (günlük
 * görüşme hakkı düşmez) ve ekranda neden yazar. Sorun yoksa null, varsa sade metin
 */
export async function mikrofonIzniAl(md: Pick<MediaDevices, "getUserMedia"> | undefined | null, dil: Dil = "tr"): Promise<string | null> {
  const m = sesHata(dil).mikrofon;
  if (!md || typeof md.getUserMedia !== "function") return m.yok;
  try {
    const akis = await md.getUserMedia({ audio: true });
    for (const t of akis.getTracks()) t.stop();
    return null;
  } catch (e) {
    return mikrofonHataMetni(e, dil) ?? m.izin;
  }
}

/**
 * Sesli asistanın açtığı yolun adres kısmı (pano bu gezintide kapanmasın diye işaret). Şimdiki ekranla aynıysa (yalnız
 * sorgu ya da çapa değişiyor) null: adres değişmez, işaret kurulursa sonraki gezintide pano kapanmazdı
 */
export function gezinmeHedefi(yol: string, simdiki: string): string | null {
  let hedef: string;
  try {
    hedef = new URL(yol, "https://panel.invalid").pathname;
  } catch {
    return null;
  }
  return hedef === simdiki ? null : hedef;
}
