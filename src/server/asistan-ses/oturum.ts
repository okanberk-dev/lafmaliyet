import { randomBytes } from "node:crypto";

import { sesHata } from "@/lib/asistan-ses/ses-metin";
import { gorusmeTakvimi, TAKVIM_DEGISKENI } from "@/lib/asistan-ses/takvim";
import { errorTag } from "@/lib/assistant/error-tag";
import { ALL_BRANCHES, type BranchRow, type BranchScope } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { managerWithoutBranch } from "@/lib/roles";
import type { createLimiter } from "@/server/auth/rate-limit";

import { asistanRoluIzinli, asistanSesAyariOku, GORUSME_EN_COK_SN, type AsistanSesAyari } from "./bayrak";
import { BELIRTEC_OMRU_MS, belirtecUret, type AsistanKanali, type OturumKapsami } from "./belirtec";
import { OTURUM_DEGISKENI } from "./elevenlabs";
import type { SesKullanici } from "./kapi";
import type { OturumKaydiGirdisi } from "./kayit";
import { OTURUM_KIMLIGI_DEGISKENI } from "./webhook";

/*
 * Asistanın oturum ucu: POST /api/asistan-ses/oturum (docs/ASISTAN-SES.md › Oturum ucu; EL1 planı §4 madde 1–3). Saf:
 * panel oturumu, veritabanı, ElevenLabs ve kayıt dışarıdan verilir (gerçekleri src/server/asistan-ses/varsayilan.ts;
 * testler sahte bağımlılıkla bütün kapıyı sınar). Sıra:
 *
 * 1. Bayrak: üç ortam değişkeni, ELEVENLABS_PANEL_AGENT_ID ve Ayarlar'da "asistan açık". Değilse 404, hiçbir iş yok.
 * 2. Aynı köken (panelin kendi sayfası; tarayıcı POST'ta Origin'i hep yollar) yoksa 403.
 * 3. Panel çerez oturumu yoksa 401. Kişi başı dakikada `OTURUM_SINIRI` istek (429).
 * 4. Kişi veritabanından yeniden okunur (etkin, müdürün şubesi etkin).
 * 5. Rol: personel HİÇBİR koşulda; deneme modunda yalnız yönetici; deneme kapalıyken ayardaki roller (403).
 * 6. Kapsam: deneme modunda yalnız ayardaki deneme şubesi (seçilmemiş ya da kapalıysa açık Türkçe hata, 409); deneme
 *    kapalıyken müdür kendi şubesi, yönetici bütün şubeler.
 * 7. Kişi başı günlük görüşme sınırı (veritabanından sayılır; 429).
 * 8. ElevenLabs'ten imzalı adres (signed URL; API anahtarı yalnız sunucuda). Hata anlaşılır Türkçe metinle 502; anahtar
 *    ve ElevenLabs'in yanıtı sızmaz.
 * 9. Oturum satırı (kişi, rol, kanal, kapsam, rastgele oturum kimliği; belirteç SAKLANMAZ) günlük sınırla tek işlemde
 *    yazılır; sonra imzalı oturum belirteci (belirtec.ts). Kanal: mikrofon ayarı kapalıysa ya da sesin aylık tutar sınırı
 *    dolduysa (tavan.ts) yalnız "yazili". Satır ekranın şubesini de taşır: sesle iş yalnız ekran hâlâ oradayken (islem.ts).
 *
 * Yanıt `Cache-Control: no-store`: imzalı adres, belirteç, kanal, kişinin adı, işletme adı (ayardan; koda gömülü ad yok),
 * bitiş, görüşme başına en çok süre ve tarayıcının ajana vereceği dinamik değişkenler (takvim dahil: takvim.ts).
 */

/** Kişi başı dakikada en çok oturum isteği */
export const OTURUM_SINIRI = { limit: 6, windowMs: 60_000 } as const;
/** Gövdenin en uzun boyu (bayt) */
export const OTURUM_GOVDE_EN_UZUN = 1_024;
/** İşletme adı ayarda yoksa ajana giden genel ifade */
// dil-sabit: ajan okur
export const GENEL_ISLETME_ADI = "işletmeniz";

// Metinler Türkçesiyle dolaşır; yanıtta kişinin diline çevrilir (`hata`)
const S = sesHata.tr;
export const OTURUM_METINLERI = {
  koken: S.oturum.koken,
  oturumYok: S.durum[401],
  hiz: S.oturum.hiz,
  personel: S.oturum.personel,
  deneme: S.oturum.deneme,
  rol: S.oturum.rol,
  kullanici: S.oturum.kullanici,
  denemeSubesiYok: S.oturum.denemeSubesiYok,
  denemeSubesiKapali: S.oturum.denemeSubesiKapali,
  govde: S.oturum.koken,
  gunlukSinir: S.oturum.gunlukSinir,
  elevenlabs: S.durum[502],
  kayit: S.durum[500],
} as const;

type Limiter = ReturnType<typeof createLimiter>;

export interface OturumDeps {
  env: Record<string, string | undefined>;
  ayar: () => Promise<AsistanSesAyari>;
  sameOrigin: (req: Request) => boolean;
  /** Panel çerez oturumunun kişisi (kimlik); yoksa null */
  oturum: () => Promise<{ id: number } | null>;
  /** Kişi veritabanından yeniden okunur */
  kullanici: (id: number) => Promise<SesKullanici | null>;
  subeler: () => Promise<BranchRow[]>;
  bugunkuSayi: (userId: number, now: Date) => Promise<number>;
  /** Oturum satırını günlük sınırla tek işlemde yazar */
  kaydet: (g: OturumKaydiGirdisi, sinir: number, now: Date) => Promise<{ ok: true; id: number } | { ok: false }>;
  /** ElevenLabs'ten imzalı adres (hata fırlatabilir) */
  signedUrl: (agentId: string) => Promise<string>;
  /**
   * Ajan görüşme dilinin tarayıcıdan seçilmesine açık mı (son kurulumun kaydı; geri okunarak doğrulanmış). ElevenLabs izin
   * verilmeyen geçersiz kılmada görüşmeyi kapatır: bilinmiyorsa dil gönderilmez. Yalnız İngilizce görende sorulur
   */
  dilSecimi?: (agentId: string) => Promise<boolean>;
  /** Ekranın şubesi: tarayıcının gönderdiği (tanınırsa) ya da çerezdeki seçim. Verilmezse görüşme şubeye bağlanmaz, sesle iş yapılmaz */
  ekranSubesi?: (raw: string | null) => Promise<BranchScope>;
  /** Sesin aylık tutar sınırı doldu mu (yalnız sesli istekte sorulur); okunamazsa dolmuş sayılır */
  tavanDolduMu?: (ayar: AsistanSesAyari, now: Date) => Promise<boolean>;
  /** İsteyenin dili (istekDili): hata metni ve ajanın konuşma dili. Verilmezse Türkçe */
  dil?: () => Promise<Dil>;
  now: () => number;
  sinir: Limiter;
  /** Sunucu günlüğü (testte susturulur) */
  uyar?: (neden: string, bilgi?: Record<string, string | number | null>) => void;
}

export interface OturumYaniti {
  signedUrl: string;
  belirtec: string;
  oturumKimligi: string;
  kanal: AsistanKanali;
  kullaniciAdi: string;
  isletmeAdi: string;
  /** Belirtecin bitişi (ISO) */
  bitis: string;
  /** Görüşme başına en çok süre (sn) */
  enCokSureSn: number;
  /** Tarayıcının ajana vereceği dinamik değişkenler (`secret__oturum` modele gitmez, yalnız araç başlığında) */
  dinamikDegiskenler: Record<string, string>;
  /** Ses ve yazı dökümü İngilizce: yalnız İngilizce görende ve ajan dil seçimine açıksa (son kurulumun kaydı) */
  dil?: "en";
  /** Görüşmenin bağlı olduğu ekran şubesi; "Tümü"de adı yok */
  sube: { id: BranchScope; ad: string | null } | null;
  /** Sesli istendi ama aylık tutar sınırı dolu: görüşme yazılı açıldı */
  tavan?: true;
}

const BASLIK = { "Cache-Control": "no-store" } as const;
/** Ret yanıtı kişinin dilinde */
const retci = (dil: Dil) => (status: number, metin: string) => Response.json({ hata: cozHata(metin, dil) }, { status, headers: BASLIK });

/** Kişinin oturum kapsamı; kapsam kurulamıyorsa Türkçe hata (409) */
export function oturumKapsami(ayar: AsistanSesAyari, k: SesKullanici, subeler: readonly BranchRow[]): { kapsam: OturumKapsami } | { hata: string } {
  if (ayar.deneme) {
    if (!ayar.denemeSubesi) return { hata: OTURUM_METINLERI.denemeSubesiYok };
    const sube = subeler.find((b) => b.id === ayar.denemeSubesi);
    if (!sube || !sube.active) return { hata: OTURUM_METINLERI.denemeSubesiKapali };
    return { kapsam: [sube.id] };
  }
  if (k.role === "manager") return k.branchId && k.branchActive === true ? { kapsam: [k.branchId] } : { hata: OTURUM_METINLERI.kullanici };
  return { kapsam: "hepsi" };
}

export type OturumIzni = { ok: true; kullanici: SesKullanici; kapsam: OturumKapsami } | { ok: false; status: 403 | 409; metin: string; neden: "kullanici" | "personel" | "rol" | "kapsam" };

/**
 * Kişi asistanı açabilir mi (oturum ucunun 4–6. adımları; ekranın "Sesli asistan" sekmesi de aynı kararı okur:
 * src/server/asistan-ses/gorunum.ts). Kişi etkin ve müdürün şubesi etkin olmalı; personel HİÇBİR koşulda; rol ayarda
 * izinli (bayrak.ts › asistanRoluIzinli); kapsam kurulabilmeli (deneme modunda yalnız deneme şubesi). Şubeler yalnız rol
 * geçerse okunur
 */
export async function oturumIzni(ayar: AsistanSesAyari, k: SesKullanici | null, subeler: () => Promise<BranchRow[]>): Promise<OturumIzni> {
  if (!k || !k.active || managerWithoutBranch(k)) return { ok: false, status: 403, metin: OTURUM_METINLERI.kullanici, neden: "kullanici" };
  if (k.role === "staff") return { ok: false, status: 403, metin: OTURUM_METINLERI.personel, neden: "personel" };
  if (!asistanRoluIzinli(ayar, k.role)) return { ok: false, status: 403, metin: ayar.deneme ? OTURUM_METINLERI.deneme : OTURUM_METINLERI.rol, neden: "rol" };
  const kapsam = oturumKapsami(ayar, k, await subeler());
  if ("hata" in kapsam) return { ok: false, status: 409, metin: kapsam.hata, neden: "kapsam" };
  return { ok: true, kullanici: k, kapsam: kapsam.kapsam };
}

async function govdeOku(req: Request): Promise<{ ok: true; kanal: AsistanKanali | null; sube: string | null } | { ok: false }> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > OTURUM_GOVDE_EN_UZUN) return { ok: false };
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false };
  }
  if (text.length > OTURUM_GOVDE_EN_UZUN) return { ok: false };
  if (!text.trim()) return { ok: true, kanal: null, sube: null };
  try {
    const v = JSON.parse(text) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false };
    const { kanal: k = null, sube = null } = v as Record<string, unknown>;
    if ((sube !== null && (typeof sube !== "string" || sube.length > 40)) || (k !== null && k !== "sesli" && k !== "yazili")) return { ok: false };
    return { ok: true, kanal: k, sube };
  } catch {
    return { ok: false };
  }
}

/** POST /api/asistan-ses/oturum */
export async function oturumIstegi(req: Request, deps: OturumDeps): Promise<Response> {
  const agentId = deps.env.ELEVENLABS_PANEL_AGENT_ID?.trim();
  const ayar = agentId ? await asistanSesAyariOku(deps.env, deps.ayar) : null;
  if (!agentId || !ayar) return Response.json({ error: "not_found" }, { status: 404, headers: BASLIK });
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn("[asistan-ses oturum] ret", neden, bilgi ? JSON.stringify(bilgi) : ""));
  const dil: Dil = deps.dil ? await deps.dil().catch(() => "tr" as const) : "tr";
  const hata = retci(dil);
  if (!deps.sameOrigin(req)) return hata(403, OTURUM_METINLERI.koken);
  const ben = await deps.oturum();
  if (!ben) return hata(401, OTURUM_METINLERI.oturumYok);
  const nowMs = deps.now();
  if (!deps.sinir.hit(String(ben.id), nowMs)) return hata(429, OTURUM_METINLERI.hiz);

  const izin = await oturumIzni(ayar, await deps.kullanici(ben.id), deps.subeler);
  if (!izin.ok) {
    if (izin.neden === "kullanici") uyar("kullanici", { uid: ben.id });
    return hata(izin.status, izin.metin);
  }
  const { kullanici: k, kapsam } = izin;

  const now = new Date(nowMs);
  if ((await deps.bugunkuSayi(k.id, now)) >= ayar.gunlukSinir) return hata(429, OTURUM_METINLERI.gunlukSinir(ayar.gunlukSinir));
  const govde = await govdeOku(req);
  if (!govde.ok) return hata(400, OTURUM_METINLERI.govde);
  // Mikrofon kapalıyken yalnız yazılı; açıkken istenen (varsayılan yazılı)
  const sesliIstendi = ayar.mikrofon && govde.kanal === "sesli";
  const tavan =
    sesliIstendi &&
    deps.tavanDolduMu !== undefined &&
    (await deps.tavanDolduMu(ayar, now).catch((e) => {
      console.error("[asistan-ses oturum] aylık sınır okunamadı; sesli açılmadı", errorTag(e));
      return true;
    }));
  const kanal: AsistanKanali = sesliIstendi && !tavan ? "sesli" : "yazili";
  const ekran = deps.ekranSubesi ? await deps.ekranSubesi(govde.sube) : null;

  let signedUrl: string;
  try {
    signedUrl = await deps.signedUrl(agentId);
    // dil-sabit: sunucu kaydı
    if (typeof signedUrl !== "string" || !/^wss:\/\//.test(signedUrl)) throw new Error("imzalı adres biçimsiz");
  } catch (e) {
    // ElevenLabs'in yanıtı ve anahtar günlüğe de yanıta da yazılmaz: yalnız hata türü
    console.error("[asistan-ses oturum] imzalı adres alınamadı", errorTag(e));
    return hata(502, OTURUM_METINLERI.elevenlabs);
  }

  const oturumKimligi = randomBytes(18).toString("base64url");
  let kayit: { ok: true; id: number } | { ok: false };
  try {
    kayit = await deps.kaydet({ kimlik: oturumKimligi, userId: k.id, userName: k.name, rol: k.role, kanal, kapsam, sube: ekran }, ayar.gunlukSinir, now);
  } catch (e) {
    console.error("[asistan-ses oturum] kayıt", errorTag(e));
    return hata(500, OTURUM_METINLERI.kayit);
  }
  if (!kayit.ok) return hata(429, OTURUM_METINLERI.gunlukSinir(ayar.gunlukSinir));

  const belirtec = belirtecUret({ uid: k.id, rol: k.role, sv: k.sessionVersion, kapsam, kanal }, deps.env.AGENT_SESSION_SECRET ?? "", nowMs);
  const isletmeAdi = ayar.isletmeAdi || GENEL_ISLETME_ADI;
  const ingilizce = dil === "en" && deps.dilSecimi ? await deps.dilSecimi(agentId).catch(() => false) : false;
  // yönetici-kapsamı: kapali sesli asistan şubelerle sınırlı yöneticiye kapalı (K12)
  const sube = ekran === null ? null : { id: ekran, ad: ekran === ALL_BRANCHES ? null : ((await deps.subeler()).find((b) => b.id === ekran)?.name ?? null) };
  const body: OturumYaniti = {
    signedUrl,
    belirtec,
    oturumKimligi,
    kanal,
    kullaniciAdi: k.name,
    isletmeAdi,
    bitis: new Date(nowMs + BELIRTEC_OMRU_MS).toISOString(),
    enCokSureSn: GORUSME_EN_COK_SN,
    dinamikDegiskenler: { [OTURUM_DEGISKENI]: belirtec, kullanici_adi: k.name, isletme: isletmeAdi, [OTURUM_KIMLIGI_DEGISKENI]: oturumKimligi, [TAKVIM_DEGISKENI]: gorusmeTakvimi(now, dil) },
    ...(ingilizce ? { dil: "en" as const } : {}),
    sube,
    ...(tavan ? { tavan: true as const } : {}),
  };
  return Response.json(body, { headers: BASLIK });
}
