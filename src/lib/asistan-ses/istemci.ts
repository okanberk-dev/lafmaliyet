import type { Role } from "@/lib/constants";

/*
 * Sesli asistanın (ElevenLabs ajanı) tarayıcı tarafı: oturum ucunun yanıtı, hata metinleri ve görüşmeyi başlatan
 * seçenekler (docs/ASISTAN-SES.md › Ekran). Saf ve istemciye güvenli: ağ ve SDK dışarıdan verilir, testler doğrudan
 * çağırır (tests/asistan-ses-pel3.test.ts).
 *
 * Belirteç (oturum ucunun `belirtec` alanı ve `dinamikDegiskenler.secret__oturum`) YALNIZ görüşmeyi başlatan seçeneklere
 * gider: ekranın durumuna, günlüğe, konsola ve tarayıcı deposuna (localStorage, sessionStorage) yazılmaz. Ekranın tuttuğu
 * tek şey `oturumOzeti`dir (kanal, süre; belirteç ve imzalı adres yok).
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
}

/** Ekranın tuttuğu özet: belirteç ve imzalı adres YOK */
export interface OturumOzeti {
  kanal: SesliKanal;
  enCokSureSn: number;
}

export const OTURUM_UCU = "/api/asistan-ses/oturum";

/** Durum koduna göre ekrandaki sade metin (sunucunun Türkçe `hata` metni varsa o; 404'te yalnız bu) */
export const SESLI_HATA_METINLERI: Record<number, string> = {
  400: "Asistan başlatılamadı. Sayfayı yenileyip yeniden deneyin.",
  401: "Oturum kapanmış; sayfayı yenileyip yeniden giriş yapın.",
  403: "Asistanı kullanma izniniz yok.",
  404: "Asistan şu an kapalı (Ayarlar › Asistan).",
  409: "Deneme şubesi seçilmemiş ya da kapalı: Ayarlar › Asistan'dan deneme şubesini seçin.",
  429: "Bugünkü görüşme sınırınız doldu ya da çok sık denendi. Biraz sonra yeniden deneyin.",
  500: "Asistan şu an başlatılamadı. Biraz sonra yeniden deneyin.",
  502: "Asistan şu an başlatılamadı (ses hizmeti yanıt vermedi). Biraz sonra yeniden deneyin.",
};
export const SESLI_AG_HATASI = "Bağlantı kurulamadı. İnternet bağlantınızı denetleyip yeniden deneyin.";
export const SESLI_BAGLANTI_HATASI = "Asistana bağlanılamadı. Biraz sonra yeniden deneyin.";

/** Ekranda gösterilecek hata metni: 404'te sunucunun metni yok (uç yokmuş gibi), ötekilerde sunucunun Türkçe metni */
export function oturumHataMetni(status: number, govde: unknown): string {
  const sunucu = govde && typeof govde === "object" ? (govde as { hata?: unknown }).hata : undefined;
  if (status !== 404 && typeof sunucu === "string" && sunucu.trim() && sunucu.length <= 300) return sunucu.trim();
  return SESLI_HATA_METINLERI[status] ?? SESLI_HATA_METINLERI[500];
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
export async function oturumIste(fetcher: typeof fetch, kanal: SesliKanal): Promise<OturumSonucu> {
  let res: Response;
  try {
    res = await fetcher(OTURUM_UCU, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kanal }), cache: "no-store", credentials: "same-origin" });
  } catch {
    return { ok: false, status: 0, metin: SESLI_AG_HATASI };
  }
  const govde = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) return { ok: false, status: res.status, metin: oturumHataMetni(res.status, govde) };
  if (!yanitMi(govde)) return { ok: false, status: 502, metin: SESLI_HATA_METINLERI[502] };
  return { ok: true, yanit: govde };
}

/** Ekranın tuttuğu özet (belirteç ve imzalı adres dışarıda kalır) */
export function oturumOzeti(y: OturumYaniti): OturumOzeti {
  return { kanal: y.kanal, enCokSureSn: y.enCokSureSn };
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
 * yere kopyalanmaz. Bağlantı imzalı adresle websocket (LiveKit / WebRTC kullanılmaz)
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
  };
}

/** Kalan süre metni ("9:41") */
export function kalanSure(sn: number): string {
  const s = Math.max(0, Math.floor(sn));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Araç sonucu kartının adı (bu kanalın araçları ve istemci araçları; bilinmeyen ad olduğu gibi) */
const ARAC_ETIKETLERI: Record<string, string> = {
  bugun_ozeti: "Bugün özeti",
  gunluk_satislar: "Günlük satışlar",
  gun_sonu: "Gün sonu",
  kasa_raporlari: "Kasa raporları",
  asilpos_durumu: "AsilPOS durumu",
  menu_durumu: "Menü durumu",
  vardiya: "Vardiya",
  stok_tahmini: "Stok tahmini",
  bekleyen_isler: "Bekleyen işler",
  ay_ozeti: "Ay özeti",
  ara: "Arama",
  urun_karliligi: "Ürün kârlılığı",
  zam_etkisi: "Zam etkisi",
  sayfaAc: "Sayfa açma",
  formDoldur: "Form doldurma",
  kartiGoster: "Kart gösterme",
};

export function sesAracEtiketi(ad: string): string {
  return ARAC_ETIKETLERI[ad] ?? ad.replace(/_/g, " ").slice(0, 40);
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

export const MIKROFON_HATA_METINLERI = {
  izin: "Mikrofon izni verilmedi. Tarayıcının site ayarlarından bu panele mikrofon izni verin ya da yazarak sorun.",
  yok: "Mikrofon bulunamadı. Bir mikrofon bağlayıp yeniden deneyin ya da yazarak sorun.",
  mesgul: "Mikrofon şu an başka bir uygulamada kullanılıyor. Onu kapatıp yeniden deneyin ya da yazarak sorun.",
} as const;

/** Mikrofon hatasının sade metni (getUserMedia'nın hata adları); mikrofonla ilgili değilse null */
export function mikrofonHataMetni(e: unknown): string | null {
  const ad = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  if (ad === "NotAllowedError" || ad === "SecurityError" || ad === "PermissionDeniedError") return MIKROFON_HATA_METINLERI.izin;
  if (ad === "NotFoundError" || ad === "OverconstrainedError" || ad === "DevicesNotFoundError") return MIKROFON_HATA_METINLERI.yok;
  if (ad === "NotReadableError" || ad === "TrackStartError" || ad === "AbortError") return MIKROFON_HATA_METINLERI.mesgul;
  return null;
}

/**
 * Sesli görüşmeden ÖNCE mikrofon izni alınır ve akış hemen bırakılır: izin yoksa oturum ucu çağrılmaz (günlük
 * görüşme hakkı düşmez) ve ekranda neden yazar. Sorun yoksa null, varsa sade metin
 */
export async function mikrofonIzniAl(md: Pick<MediaDevices, "getUserMedia"> | undefined | null): Promise<string | null> {
  if (!md || typeof md.getUserMedia !== "function") return MIKROFON_HATA_METINLERI.yok;
  try {
    const akis = await md.getUserMedia({ audio: true });
    for (const t of akis.getTracks()) t.stop();
    return null;
  } catch (e) {
    return mikrofonHataMetni(e) ?? MIKROFON_HATA_METINLERI.izin;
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
