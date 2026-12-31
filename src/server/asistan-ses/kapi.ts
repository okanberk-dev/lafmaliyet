import type { z } from "zod";

import type { AracKapsami } from "@/lib/assistant/arac-kapsami";
import { errorTag } from "@/lib/assistant/error-tag";
import { VIEW_AREA_KEYS, type BranchViewPrefs } from "@/lib/branch-view";
import { ALL_BRANCHES, type BranchRow, type BranchScope, branchScopeLabel, tumuMu } from "@/lib/branches";
import { kapaliYanit, yabanciKapsamKapali, type CiktiAdi } from "@/lib/cikti-para";
import type { Role } from "@/lib/constants";
import { paraBicimi, type ParaBicimi } from "@/lib/format";
import { fitOutput, foldName, ToolInputError } from "@/lib/mcp/answers/common";
import { subeParaBirimi, subeParasi } from "@/lib/para";
import { can, managerWithoutBranch } from "@/lib/roles";
import { clientIp, createLimiter } from "@/server/auth/rate-limit";

import { asistanRoluIzinli, asistanSesAyariOku, denemeKapsamindaMi, type AsistanSesAyari } from "./bayrak";
import { belirtecDogrula, sabitSureliEsit, type AsistanKanali, type OturumKapsami } from "./belirtec";
import { adaylarOf, donemOf, sesVerisi, temizMetin } from "./bicim";
import { sesAraciIzinli, sesAraciMi, sesYazmaAraciMi, type SesAracAdi } from "./matris";

/*
 * Asistanın (ElevenLabs ajanı) araç ucunun kapısı ve çalıştırıcısı (docs/ASISTAN-SES.md; EL1 planı §4). Veritabanı,
 * araçlar ve işlem geçmişi dışarıdan verilir (`AracDeps`; gerçekleri src/server/asistan-ses/varsayilan.ts): testler
 * sahte bağımlılıkla bütün kapıyı sınar. Sıra:
 *
 * 1. Bayrak: üç ortam değişkeni ve Ayarlar'daki "asistan açık" (varsayılan kapalı). Değilse 404, hiçbir iş yok.
 * 2. `X-Agent-Secret` başlığı AGENT_TOOL_SECRET ile sabit sürede karşılaştırılır.
 * 3. `X-Asistan-Oturum` belirteci doğrulanır (imza, süre, biçim; src/server/asistan-ses/belirtec.ts).
 * 4. Araç listede mi (okuma araçları ve TEK yazma aracı `fiyat_onerisi`; yoksa 404). Yazma aracı yalnız matristeki
 *    SES_YAZMA_ARACLARI'nda ve tanımı `yazma` taşıyorsa çalışır; o da yalnız Onaylar'a öneri yazar, fiyatı değiştirmez.
 * 5. Kullanıcı veritabanından YENİDEN okunur: var, etkin, rolü ve oturum sürümü belirteçtekiyle aynı; müdürün şubesi
 *    etkin; hesap şubelerle sınırlı değil (`sesKisisi`; belirteç sınırlanmadan önce verilmiş olabilir).
 * 6. Rol izni: aracın yeteneği (src/server/asistan-ses/matris.ts; src/lib/roles.ts › can).
 * 7. Hız sınırı: kişi + araç başına dakikada `ARAC_SINIRI`.
 * 8. Gövde aracın zod şemasından geçer.
 * 9. Şube kapsamı: müdür yalnız kendi şubesi; belirteçteki kapsam dışı şube (adı ya da kimliği) istenirse ret.
 * 10. Ayarın ikinci kilidi (oturum ucuyla aynı kural, bayrak.ts): rol ayarda izinli olmalı (personel hiç; deneme modunda
 *    yalnız yönetici) ve deneme modunda belirtecin kapsamı yalnız deneme şubesi olmalı. Ayar sonradan değişirse (deneme
 *    açıldı, şube değişti, rol listeden çıktı) eski belirteç genişlemez.
 *
 * 2-9'dan biri düşerse 403 ve "bu işlem için yetkin yok": hangi denetimin düştüğü yanıtta söylenmez, sunucu günlüğüne
 * yalnız kısa neden yazılır (başlık, belirteç, gövde yazılmaz). Yanlış gizli değer IP başına sayılır; sınırı aşan IP'nin
 * yanlış gizli değerli isteği 403 alır, doğru gizli değer taşıyan istek IP engeline girmez (ElevenLabs'in çıkış adresleri
 * ortak). Belirteç kişiye bağlı imza olduğu için tahmin edilemez; hatası yalnız günlüğe yazılır. Tek şubelik okumada
 * `gorunum: "firma"` ret (okumayı "Tümü"ye açardı). Başarılı çağrı İşlem geçmişi'ne kısa satır yazar (araç + dönem).
 */

export const YETKISIZ_METNI = "bu işlem için yetkin yok";
export const ARAC_OKUNAMADI = "Panel verisi şu an okunamadı. Biraz sonra yeniden deneyin.";
/** Bir aracın en uzun süresi (ElevenLabs'in sunucu aracı bekler; hedef 3 sn altı) */
export const ARAC_SURESI_MS = 15_000;
/** Ajana giden yanıtın en uzun boyu (karakter) */
export const CIKTI_EN_UZUN = 16_000;
/** Gövdenin en uzun boyu (bayt) */
export const GOVDE_EN_UZUN = 8_192;
/** Kişi + araç başına dakikada en çok çağrı */
export const ARAC_SINIRI = { limit: 20, windowMs: 60_000 } as const;
/** IP başına 10 dakikada en çok hatalı gizli değer ya da belirteç */
export const HATA_SINIRI = { limit: 30, windowMs: 10 * 60_000 } as const;

/** Veritabanından yeniden okunan kişi */
export interface SesKullanici {
  id: number;
  name: string;
  role: Role;
  active: boolean;
  sessionVersion: number;
  branchId: string | null;
  branchActive: boolean | null;
  /** Şubelerle sınırlı yönetici (kapsamliHesapMi; kisi.ts): bu kanal ona kapalı (sesKisisi) */
  sinirli: boolean;
}

/**
 * Yeniden okunan kişi bu kanalı kullanabilir mi: var, etkin, müdürün şubesi var ve hesap şubelerle sınırlı değil. Oturum
 * ucu (oturum.ts › oturumIzni) ve her araç çağrısı (aracIstegi) buradan sorar. Sınırlı hesabın oturum sürümü artmadan
 * düşmesi gerekir: kişi asıl yöneticiyken belirteç almış, sonra asıl yönetici değişmiş olabilir. Kanal sınırlı yöneticiye
 * açılırken bu ret onun şube kapsamına dönüşür
 */
export function sesKisisi(k: SesKullanici | null): k is SesKullanici {
  // yönetici-kapsamı: kapali sesli asistan şubelerle sınırlı yöneticiye kapalı (K12)
  return k !== null && k.active && !managerWithoutBranch(k) && !k.sinirli;
}

/** Aracın bağlamı: `sesKanali` bu kanalda hep verilir (ay özeti yalnız izinli alanlar; src/lib/kisisel-ucret.ts) */
export interface SesAracBaglami {
  base: string;
  now: Date;
  sesKanali: true;
}

/** Sarılan araç: mevcut tanım (src/server/ai/assistant/read-tools.ts ya da src/server/mcp/tools.ts) */
export interface SesAraci {
  name: string;
  /** Şube kapsamı (sarılan aracınki; aracAcik); ElevenLabs tanımına gitmez */
  kapsam: AracKapsami;
  title: string;
  label?: string;
  description: string;
  inputSchema: z.ZodType;
  /**
   * Yazan araç (yalnız `fiyat_onerisi`; matris.ts › SES_YAZMA_ARACLARI): kapı yalnız listedeki araca izin verir, işlem
   * geçmişi satırını aracın okuyucusu yazar ("Asistan fiyat önerisi")
   */
  yazma?: true;
  run: (args: never, ctx: SesAracBaglami) => Promise<Record<string, unknown>>;
}

export interface CalistirGirdisi {
  arac: SesAraci;
  args: Record<string, unknown>;
  /** Okumanın şube kapsamı ("hepsi" ya da tek şube) */
  kapsam: BranchScope;
  kullanici: SesKullanici;
  base: string;
}

export interface GunlukGirdisi {
  kullanici: SesKullanici;
  kanal: AsistanKanali;
  arac: string;
  donem: string;
  /** Kaydın şubesi (tek şubeyse); "Tümü"de null */
  sube: string | null;
}

type Limiter = ReturnType<typeof createLimiter>;

export interface AracDeps {
  env: Record<string, string | undefined>;
  ayar: () => Promise<AsistanSesAyari>;
  kullanici: (id: number) => Promise<SesKullanici | null>;
  subeler: () => Promise<BranchRow[]>;
  /** Kişinin araçları (bugün ve bekleyen işler kişiyle okunur; fiyat önerisi kişi ve kanalla yazılır) */
  araclar: (k: SesKullanici, kanal: AsistanKanali) => readonly SesAraci[];
  /** Aracı kişinin şube görünümü ve verilen kapsamla çalıştırır */
  calistir: (g: CalistirGirdisi) => Promise<Record<string, unknown>>;
  /** İşlem geçmişine kısa okuma satırı (hata ana işi bozmaz) */
  gunluk: (g: GunlukGirdisi) => Promise<void>;
  base: (req: Request) => string;
  now: () => number;
  sinir: Limiter;
  hataSiniri: Limiter;
  /** Ret nedeninin sunucu günlüğü (testte susturulur) */
  uyar?: (neden: string, bilgi: Record<string, string | number | null>) => void;
}

const BASLIK = { "Cache-Control": "no-store" } as const;

const yok = () => Response.json({ error: "not_found" }, { status: 404, headers: BASLIK });
const yasak = () => Response.json({ tamam: false, hata: YETKISIZ_METNI }, { status: 403, headers: BASLIK });

/**
 * Kişinin geçerli şube kapsamı: müdür yalnız kendi (etkin) şubesi ve o şube belirteçteki kapsamda olmalı; bütün
 * şubeleri gören rol (yönetici) belirteçteki kapsam; öteki roller hiçbir şube. Uymazsa null
 */
export function gecerliKapsam(belirtec: OturumKapsami, k: SesKullanici): OturumKapsami | null {
  if (k.role === "manager") {
    // yönetici-kapsamı: muaf müdürün kendi şubesi
    if (!k.branchId || k.branchActive !== true) return null;
    // yönetici-kapsamı: muaf müdürün kendi şubesi, belirtecin kapsamındaysa
    return belirtec === ALL_BRANCHES || belirtec.includes(k.branchId) ? [k.branchId] : null;
  }
  // yönetici-kapsamı: kapali sınırlı yönetici buraya gelmez: geçerli belirteci olsa da aracIstegi onu kişiden reddeder (sesKisisi)
  if (!can(k.role, "sube.tumu")) return null;
  // yönetici-kapsamı: kapali yukarıdaki gibi; "hepsi" belirteç verildiği andaki kapsamdır, hesabın bugünkü hâlini söylemez
  return belirtec === ALL_BRANCHES ? ALL_BRANCHES : [...belirtec];
}

const TUMU = new Set([ALL_BRANCHES, "tümü", "tumu", "hepsi", "all"]);

/**
 * İstenen şube (gövdedeki `sube`) kapsamda mı: "hepsi" kapsamında araç kendisi çözer. Daraltılmış kapsamda ad ya da
 * kimlik iki çözücünün (src/lib/branches.ts › mcpBranchScope, read-tools.ts › readBranches) tutabileceği her şubeyle
 * karşılaştırılır: tutan şubelerin hepsi kapsamdaysa ve tek şubeyse gövdedeki ad o şubenin kimliğine çevrilir (araç
 * başka şubeye kayamaz); kapsam dışı, belirsiz ya da tanınmayan ad null. Ad verilmezse kapsam tek şubeyse o şube.
 */
export function subeSecimi(
  sube: unknown,
  kapsam: OturumKapsami,
  subeler: readonly BranchRow[],
): { kapsam: BranchScope; sube?: string } | null {
  // yönetici-kapsamı: kapali belirtecin kapsamı ("hepsi" ya da kimlik listesi), küme değil; sınırlı yönetici buraya gelmez (sesKisisi)
  if (kapsam === ALL_BRANCHES) return { kapsam: ALL_BRANCHES };
  const izinli = kapsam.filter((id) => subeler.some((b) => b.id === id && b.active));
  if (!izinli.length) return null;
  if (sube === undefined || sube === null) return izinli.length === 1 ? { kapsam: izinli[0] } : null;
  if (typeof sube !== "string") return null;
  const ham = sube.trim();
  const kucuk = ham.toLocaleLowerCase("tr-TR");
  const q = foldName(ham);
  if (!q || TUMU.has(kucuk) || TUMU.has(q)) return null;
  const tutan = subeAdaylari(ham, subeler);
  if (tutan.length !== 1 || !izinli.includes(tutan[0].id)) return null;
  return { kapsam: tutan[0].id, sube: tutan[0].id };
}

/**
 * Gövdedeki şube adının ya da kimliğinin tutabileceği her şube: iki çözücünün (src/lib/branches.ts › mcpBranchScope:
 * kimlik ya da ad küçük harfle birebir; read-tools.ts › readBranches: katlanmış ad birebir ya da başıyla) birleşimi,
 * etkin olmayan şube dahil. Kapı hem daraltılmış kapsamın denetiminde hem "hepsi" kapsamında para kapısının hedefinde
 * bunu kullanır: araç hangi çözücüyle çözerse çözsün, tutabileceği şube kapıdan kaçamaz. "Tümü" adları ve boş ad hiçbir şube
 */
export function subeAdaylari(sube: string, subeler: readonly BranchRow[]): BranchRow[] {
  const ham = sube.trim();
  const kucuk = ham.toLocaleLowerCase("tr-TR");
  const q = foldName(ham);
  if (!q || TUMU.has(kucuk) || TUMU.has(q)) return [];
  return subeler.filter((b) => {
    const ad = foldName(b.name);
    return b.id === ham || b.id === kucuk || b.name.toLocaleLowerCase("tr-TR") === kucuk || ad === q || ad.startsWith(q);
  });
}

/**
 * Para kapısı (P6; src/lib/cikti-para.ts): okumanın kapsamında ya da "hepsi" kapsamında gövdedeki şubenin tutabileceği
 * şubelerden biri para birimi Türk lirası olmayan şubeyse ve araç tutar taşıyorsa o şube ve kapalı metin, yoksa null.
 * Birden çok aday varsa biri yabancıysa kapalı (araç onu seçebilirdi)
 */
export function paraKapisiHedefi(arac: SesAracAdi, kapsam: BranchScope, sube: unknown, subeler: readonly BranchRow[]): { hedef: string; metin: string } | null {
  const hedefler = !tumuMu(kapsam) ? [kapsam] : typeof sube === "string" ? subeAdaylari(sube, subeler).map((b) => b.id) : [];
  for (const hedef of hedefler) {
    const metin = yabanciKapsamKapali(sesCiktisi(arac), hedef, subeler);
    if (metin) return { hedef, metin };
  }
  return null;
}

/**
 * Sesli okunuşun para biçimi (P8): okumanın şubesinin; "hepsi" kapsamında gövdedeki adın tutabileceği şubelerin (hepsi aynı
 * para birimindeyse), ad yoksa "Tümü" (ana para birimi). Adaylar farklı para birimindeyse ya da şube kütükte yoksa her
 * tutar "—" (yanlış işaretle okunmaz)
 */
export function sesParasi(kapsam: BranchScope, sube: unknown, subeler: readonly BranchRow[]): ParaBicimi {
  const hedefler = !tumuMu(kapsam) ? subeler.filter((b) => b.id === kapsam) : typeof sube === "string" ? subeAdaylari(sube, subeler) : [];
  if (tumuMu(kapsam) && !hedefler.length) return subeParasi(null);
  const birimler = new Set(hedefler.map((b) => subeParaBirimi(b)));
  return birimler.size === 1 ? subeParasi(hedefler[0]) : paraBicimi(null);
}

/**
 * Okumanın şube görünümü: kapsam tek şubeyse kişinin kayıtlı tercihi ne derse desin bütün alanlar şube kipinde ("firma"
 * kipi okumayı "Tümü"ye açar: src/lib/branch-view.ts › viewScope); "Tümü"de kişinin tercihi aynen. İstekte panel oturumu
 * olmadığı için kilit (`effectiveView`) burada kurulur
 */
export function subeGorunumu(prefs: BranchViewPrefs, kapsam: BranchScope): BranchViewPrefs {
  if (tumuMu(kapsam)) return prefs;
  return Object.fromEntries(VIEW_AREA_KEYS.map((a) => [a, "sube"])) as BranchViewPrefs;
}

class SureDoldu extends Error {}

function sureli<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new SureDoldu()), ms)))]).finally(() => clearTimeout(timer));
}

async function govdeOku(req: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > GOVDE_EN_UZUN) return { ok: false };
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false };
  }
  if (text.length > GOVDE_EN_UZUN) return { ok: false };
  if (!text.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Asistanın aracının ekran dışı çıktı kaydı (src/lib/cikti-para.ts): her araç kayıtta (tip denetler) */
export const sesCiktisi = (arac: SesAracAdi): CiktiAdi => `arac:${arac}` satisfies CiktiAdi;

/** POST /api/asistan-ses/arac/<ad> */
export async function aracIstegi(req: Request, ad: string, deps: AracDeps): Promise<Response> {
  const ayar = await asistanSesAyariOku(deps.env, deps.ayar);
  if (!ayar) return yok();
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn("[asistan-ses] ret", neden, JSON.stringify(bilgi)));
  const ip = clientIp(req.headers);
  const arac = sesAraciMi(ad) ? ad : null;
  const reddet = (neden: string, bilgi: Record<string, string | number | null> = {}) => {
    uyar(neden, { arac: arac ?? "?", ...bilgi });
    return yasak();
  };
  // IP sınırı yalnız yanlış gizli değere: bütün meşru çağrılar ElevenLabs'in ortak çıkış adreslerinden gelir, doğru gizli
  // değer taşıyan istek IP engeline girmez (yoksa yanlış başlıklı 30 istek herkesin asistanını kilitlerdi)
  const gizli = req.headers.get("x-agent-secret");
  if (!gizli || !sabitSureliEsit(gizli, deps.env.AGENT_TOOL_SECRET ?? "")) {
    if (deps.hataSiniri.blocked(ip)) return reddet("ip-siniri");
    deps.hataSiniri.hit(ip);
    return reddet("gizli-deger");
  }
  const now = deps.now();
  const yuk = belirtecDogrula(req.headers.get("x-asistan-oturum"), deps.env.AGENT_SESSION_SECRET, now);
  if (!yuk) return reddet("belirtec");
  if (!arac) return yok();

  const k = await deps.kullanici(yuk.uid);
  if (!sesKisisi(k) || k.role !== yuk.rol || k.sessionVersion !== yuk.sv) return reddet("kullanici", { uid: yuk.uid });
  if (!sesAraciIzinli(k.role, arac)) return reddet("rol", { uid: k.id, rol: k.role });
  // Ayarın ikinci kilidi: rol ayarda izinli mi, deneme modunda belirtecin kapsamı yalnız deneme şubesi mi
  if (!asistanRoluIzinli(ayar, k.role)) return reddet("ayar-rol", { uid: k.id, rol: k.role });
  if (!denemeKapsamindaMi(ayar, yuk.kapsam)) return reddet("deneme-kapsam", { uid: k.id });
  if (!deps.sinir.hit(`${k.id}:${arac}`, now)) return reddet("hiz-siniri", { uid: k.id });

  const tanim = deps.araclar(k, yuk.kanal).find((t) => t.name === arac);
  if (!tanim) return yok();
  // Yazma kanalı dar: yalnız SES_YAZMA_ARACLARI'ndaki araç ve yalnız tanımı `yazma` taşıyorsa (biri tutmazsa araç yok sayılır)
  if (sesYazmaAraciMi(arac) !== (tanim.yazma === true)) return yok();
  const govde = await govdeOku(req);
  if (!govde.ok) return reddet("govde", { uid: k.id });
  const parsed = tanim.inputSchema.safeParse(govde.value ?? {});
  if (!parsed.success) return reddet("sema", { uid: k.id });
  const args = { ...(parsed.data as Record<string, unknown>) };

  const kapsam = gecerliKapsam(yuk.kapsam, k);
  if (!kapsam) return reddet("kapsam", { uid: k.id });
  const subeler = await deps.subeler();
  const secim = subeSecimi(args.sube, kapsam, subeler);
  if (!secim) return reddet("sube", { uid: k.id });
  // Para birimi Türk lirası olmayan şubenin kapsamında tutar taşıyan araç çalışmaz (P6; src/lib/cikti-para.ts): yanıt
  // `{ kapsam, kapali }`, tutar yok. Kapsam "hepsi"yken araç şubeyi adıyla soruyorsa adın tutabileceği her şube (aracın
  // çözücüsü ne olursa olsun; sesli asistanın kendi araçlarında ikinci kilit ek-okuyucular.ts › kapsamla)
  const kapali = paraKapisiHedefi(arac, secim.kapsam, args.sube, subeler);
  if (kapali) return Response.json({ tamam: true, arac, veri: kapaliYanit(branchScopeLabel(kapali.hedef, subeler), kapali.metin) }, { headers: BASLIK });
  // Tutarların okunuşu okunan şubenin para biriminde ("Tümü" ana para birimi)
  const para = sesParasi(secim.kapsam, args.sube, subeler);
  if (secim.sube !== undefined) args.sube = secim.sube;
  // Tek şubelik okumada "firma" görünümü öteki şubeleri de okurdu: ret (bu kanalın araçlarında görünüm girdisi yok; testle
  // kilitli, ikinci kilit)
  if (!tumuMu(secim.kapsam) && args.gorunum === "firma") return reddet("gorunum", { uid: k.id });

  try {
    const out = await sureli(deps.calistir({ arac: tanim, args, kapsam: secim.kapsam, kullanici: k, base: deps.base(req) }), ARAC_SURESI_MS);
    const ham = JSON.parse(fitOutput(out, CIKTI_EN_UZUN)) as Record<string, unknown>;
    const veri = sesVerisi(ham, para, arac) as Record<string, unknown>;
    const adaylar = adaylarOf(arac, args, ham).map((a) => temizMetin(a, 80));
    try {
      // Yazan aracın satırını okuyucusu yazar (ürün ve öneriyle); okuma satırı yalnız okuyan araçlarda
      if (!tanim.yazma) await deps.gunluk({ kullanici: k, kanal: yuk.kanal, arac: tanim.label ?? tanim.title, donem: donemOf(args), sube: tumuMu(secim.kapsam) ? null : secim.kapsam });
    } catch (e) {
      console.error("[asistan-ses] işlem geçmişi", errorTag(e));
    }
    return Response.json(
      {
        tamam: true,
        arac,
        veri,
        ...(adaylar.length ? { adaylar, not: "Birden çok eşleşme var: kullanıcıya hangisini kastettiğini sor, tahmin etme." } : {}),
      },
      { headers: BASLIK },
    );
  } catch (e) {
    if (e instanceof ToolInputError) return Response.json({ tamam: false, hata: temizMetin(e.message, 300) }, { headers: BASLIK });
    if (e instanceof SureDoldu) return Response.json({ tamam: false, hata: "Araç zamanında yanıt vermedi; daha dar bir aralık deneyin." }, { status: 504, headers: BASLIK });
    console.error("[asistan-ses] araç", arac, errorTag(e));
    return Response.json({ tamam: false, hata: ARAC_OKUNAMADI }, { status: 500, headers: BASLIK });
  }
}

/** Uç örneğinin sınırlayıcıları (bellekte; sunucusuz ortamda örnek başına) */
export const sesSinirlari = () => ({ sinir: createLimiter(ARAC_SINIRI), hataSiniri: createLimiter(HATA_SINIRI) });

export type { SesAracAdi };
