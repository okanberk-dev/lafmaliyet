import { z } from "zod";

import { errorTag } from "@/lib/assistant/error-tag";
import type { OpCard } from "@/lib/assistant/ops";
import { BELGE_GOVDE_EN_UZUN, BELGE_METINLERI, belgeDenemeFarkli, belgeDenemeNotu, belgeOnizlemesi, belgeTaslakGirdisi, type BelgeOkumasi, type BelgeOnizleme } from "@/lib/asistan-ses/belge";
import { ALL_BRANCHES, anaParaSubesi, costBranchDefault, toplamaSubeleri, tumuMu, type BranchRow, type BranchScope } from "@/lib/branches";
import { paraKapaliMetni, yabanciKapsamKapali } from "@/lib/cikti-para";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import type { createLimiter } from "@/server/auth/rate-limit";

import { asistanSesAyariOku, type AsistanSesAyari } from "./bayrak";
import type { SesKullanici } from "./kapi";
import { oturumIzni } from "./oturum";

/*
 * Sesli asistan sekmesinde dosya ekleme: POST /api/asistan-ses/belge (docs/ASISTAN-SES.md › Dosya ekleme; EL1 planı
 * §3.4 "Belge okuma"). Saf: panel oturumu, veritabanı, fiş okuması ve onay kartı dışarıdan verilir (gerçekleri
 * belge-varsayilan.ts; ElevenLabs araç ucunun bağımlılıklarından AYRI dosya: ajanın araçları onay kartına uzanmaz).
 *
 * Fotoğraf panelin kendi ucuyla yüklenir ve okunur (`POST /api/foto`, tür `fis`, `oku=1`; readPhotoFor). Bu uç yeni bir
 * yapay zekâ çağrısı yapmaz:
 * - `onizle`: fotoğrafın son okuması yöneticinin kurallarıyla yeniden kurulur (kategoriler, son eklenen fişlerle
 *   karşılaştırma); ekranda yapılandırılmış önizleme.
 * - `taslak`: mevcut onay kartı (planOp: `kasadan_cikan_ekle` ya da `harcama_ekle`, `fisFotografi` ile). Hiçbir kayıt
 *   yazılmaz; yazım yalnız kartın Onayla'sında (src/server/actions/assistant-ops.ts).
 *
 * Kapı (sırayla): bayrak (sekmenin kararıyla aynı: ajan kimliği, ortam, Ayarlar'da açık; değilse 404), aynı köken, panel
 * oturumu, kişi veritabanından yeniden (oturum ucunun `oturumIzni`'si: personel hiçbir koşulda, deneme modunda yalnız
 * yönetici ve deneme şubesi) ve YALNIZ YÖNETİCİ (müdür ve öteki roller 403). Kişi başı dakikada `BELGE_SINIRI` istek.
 *
 * Şube (`belgeSubesi`): ekranın şubesi (tarayıcı panelin seçicisini gönderir, tanınmazsa çerezdeki seçim). "Tümü"de
 * panelin ortak kuralı (costBranchDefault, docs/SUBE.md › Yeni kaydın şubesi), ana para birimindeki kasalarla (P6): tek
 * kasa varsa o; birden çoksa kart hazırlanmaz (kayıt tek şubeye yazılır), önizleme yine gösterilir. Şube para birimi Türk
 * lirası olmayan şubeyse önizleme de kart da yok (409, kapalı metin). Deneme modunda (oturum kapsamı tek şube)
 * kayıt yalnız deneme şubesine; ekranda başka şube seçiliyse kart hazırlanmaz.
 */

export const BELGE_SINIRI = { limit: 20, windowMs: 60_000 } as const;

type Limiter = ReturnType<typeof createLimiter>;

/** Fiş fotoğrafının sunucu okuması (chatReceipt'in kısmı); eklenemiyorsa `hata` (Türkçe, kullanıcıya) */
export type BelgeFisi = { ok: true; reading: BelgeOkumasi | null; categoryName: string | null; itemCount: number; cashDay: string } | { ok: false; hata: string };

export interface BelgeDeps {
  env: Record<string, string | undefined>;
  ayar: () => Promise<AsistanSesAyari>;
  sameOrigin: (req: Request) => boolean;
  oturum: () => Promise<{ id: number } | null>;
  kullanici: (id: number) => Promise<SesKullanici | null>;
  subeler: () => Promise<BranchRow[]>;
  /** Ekranın şubesi: tarayıcının gönderdiği (tanınırsa) ya da çerezdeki seçim */
  ekranSubesi: (raw: string | null) => Promise<BranchScope>;
  /** Fotoğraf bu kişinin mi, bağlanmamış mı, süresi işliyor mu; son okuması (yöneticinin kurallarıyla) */
  fis: (userId: number, fotoId: number, dil: Dil) => Promise<BelgeFisi>;
  /** Etkin gider kategorilerinin adları */
  kategoriler: () => Promise<string[]>;
  /** Onay kartı (planOp); kart açılamıyorsa `hata` (Türkçe) */
  planla: (userId: number, islem: "kasadan_cikan_ekle" | "harcama_ekle", girdi: Record<string, unknown>, scope: BranchScope, dil: Dil) => Promise<{ ok: true; kart: OpCard } | { ok: false; hata: string }>;
  /** İsteyenin dili: önizleme, ret ve kart. Verilmezse Türkçe */
  dil?: () => Promise<Dil>;
  sinir: Limiter;
  now: () => number;
}

const GOVDE = z.discriminatedUnion("islem", [
  z.object({ islem: z.literal("onizle"), fotoId: z.number().int().positive(), sube: z.string().max(40).optional() }).strict(),
  z
    .object({
      islem: z.literal("taslak"),
      fotoId: z.number().int().positive(),
      tur: z.enum(["kasadan_cikan", "harcama"]),
      tutar: z.number().finite().positive().max(100_000_000).optional(),
      // null: kullanıcı önizlemede "Seçilmedi" dedi (önerilen kategoriye düşülmez); alan yoksa önerilen
      kategori: z.string().trim().min(2).max(80).nullable().optional(),
      sube: z.string().max(40).optional(),
    })
    .strict(),
]);

const BASLIK = { "Cache-Control": "no-store" } as const;
/** Ret yanıtı kişinin dilinde (metinler Türkçesiyle dolaşır) */
const retci = (dil: Dil) => (status: number, metin: string) => Response.json({ hata: cozHata(metin, dil) }, { status, headers: BASLIK });

async function govdeOku(req: Request): Promise<z.infer<typeof GOVDE> | null> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > BELGE_GOVDE_EN_UZUN) return null;
  try {
    const text = await req.text();
    if (text.length > BELGE_GOVDE_EN_UZUN) return null;
    const r = GOVDE.safeParse(JSON.parse(text));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Kaydın şubesi kararı: şube (ve deneme modunda önizlemenin notu) ya da kart hazırlanamıyorsa nedeni (Türkçe) */
export type BelgeSubeKarari = { sube: BranchRow; not: string | null } | { sube: null; not: string };

/**
 * Kaydın şubesi: yalnız etkin fiziksel şube. Deneme modunda (oturum kapsamı tek şube) deneme şubesi; ekranda başka bir şube
 * seçiliyse ret. Değilse ekranın şubesi; "Tümü"de ana para birimindeki tek kasa varsa o (tek şubeli kurulumda seçici
 * çizilmez; yabancı para birimli şube sayılmaz)
 */
export function belgeSubesi(kapsam: "hepsi" | readonly string[], ekran: BranchScope, subeler: readonly BranchRow[]): BelgeSubeKarari {
  const fiziksel = (id: string) => subeler.find((b) => b.id === id && b.active && b.kind === "fiziksel") ?? null;
  if (kapsam !== "hepsi") {
    if (kapsam.length !== 1) return { sube: null, not: BELGE_METINLERI.subeSec };
    const deneme = fiziksel(kapsam[0]);
    if (!deneme) return { sube: null, not: BELGE_METINLERI.denemeSubesiKullanilamaz };
    if (!tumuMu(ekran) && ekran !== deneme.id) return { sube: null, not: belgeDenemeFarkli(deneme.name) };
    return { sube: deneme, not: belgeDenemeNotu(deneme.name) };
  }
  if (tumuMu(ekran)) {
    // Kart tutar taşır (kasadan çıkan, harcama): "Tümü"nün tek şube kuralı ana para birimindeki kasalarla (P6;
    // src/server/assistant-ops/resolve.ts › expenseBranch ile aynı). Yabancı para birimli şube "tek şube" sayılmaz
    const kasalar = toplamaSubeleri(subeler);
    const d = costBranchDefault(ALL_BRANCHES, kasalar);
    const tek = "id" in d && d.id ? kasalar.find((b) => b.id === d.id) : undefined;
    return tek ? { sube: tek, not: null } : { sube: null, not: BELGE_METINLERI.subeSec };
  }
  const secili = fiziksel(ekran);
  return secili ? { sube: secili, not: null } : { sube: null, not: BELGE_METINLERI.subeSec };
}

/** POST /api/asistan-ses/belge */
export async function belgeIstegi(req: Request, deps: BelgeDeps): Promise<Response> {
  // Bayrak: sekme yoksa uç da yok (404, hiçbir iş yapılmaz)
  const ayar = deps.env.ELEVENLABS_PANEL_AGENT_ID?.trim() ? await asistanSesAyariOku(deps.env, deps.ayar) : null;
  if (!ayar) return Response.json({ error: "not_found" }, { status: 404, headers: BASLIK });
  const dil: Dil = deps.dil ? await deps.dil().catch(() => "tr" as const) : "tr";
  const hata = retci(dil);
  if (!deps.sameOrigin(req)) return hata(403, BELGE_METINLERI.koken);
  const ben = await deps.oturum();
  if (!ben) return hata(401, BELGE_METINLERI.oturumYok);
  if (!deps.sinir.hit(String(ben.id), deps.now())) return hata(429, BELGE_METINLERI.hiz);

  let subeler: BranchRow[] = [];
  const izin = await oturumIzni(ayar, await deps.kullanici(ben.id), async () => (subeler = await deps.subeler()));
  if (!izin.ok) return hata(izin.status, izin.metin);
  // Dosya ekleme yalnız yöneticide (müdüre sekme açma ayrı iş)
  // yönetici-kapsamı: kapali müdürün reddi; sınırlı yöneticiye oturum açılmaz (belge-varsayilan.ts)
  if (izin.kullanici.role !== "admin") return hata(403, BELGE_METINLERI.yonetici);

  const govde = await govdeOku(req);
  if (!govde) return hata(400, BELGE_METINLERI.govde);

  try {
    const fis = await deps.fis(ben.id, govde.fotoId, dil);
    if (!fis.ok) return hata(409, fis.hata);
    const karar = belgeSubesi(izin.kapsam, await deps.ekranSubesi(govde.sube ?? null), subeler);
    // Kaydın şubesi para birimi Türk lirası olmayan şubeyse (P6; src/lib/cikti-para.ts) önizleme de kart da yok: önizleme
    // okunan tutarı Türk lirasıyla gösterirdi. Yanıt kapalı metin, tutar yok. PN10'dan beri kasadan çıkan ve harcama kartı
    // yabancı şubede şilinle açık (kayıt hazır); panel sohbetinde fişli kart da açık (okuma kaydın şubesinin parasıyla),
    // sesli asistanın fişli kartı ise kapalı kalır (önizlemesi ana para biriminde kurulur: belge-varsayilan.ts). Metin değişmedi
    const cikti = govde.islem === "taslak" && govde.tur === "kasadan_cikan" ? "islem:kasadan_cikan_ekle" : "islem:harcama_ekle";
    const kapali = karar.sube ? (yabanciKapsamKapali(cikti, karar.sube.id, subeler, dil) ?? (anaParaSubesi(karar.sube) ? null : paraKapaliMetni(cikti, karar.sube, dil))) : null;
    if (kapali) return hata(409, kapali);

    if (govde.islem === "onizle") {
      const onizleme: BelgeOnizleme = belgeOnizlemesi({
        fotoId: govde.fotoId,
        reading: fis.reading,
        categoryName: fis.categoryName,
        itemCount: fis.itemCount,
        cashDay: fis.cashDay,
        sube: karar.sube?.name ?? null,
        subeNotu: karar.not && cozHata(karar.not, dil),
        kategoriler: await deps.kategoriler(),
        dil,
      });
      return Response.json({ tamam: true, onizleme }, { headers: BASLIK });
    }

    if (!karar.sube) return hata(409, karar.not);
    const t = belgeTaslakGirdisi(govde.tur, {
      fotoId: govde.fotoId,
      okuma: fis.reading,
      kasaGunu: fis.cashDay,
      tutar: govde.tutar ?? null,
      kategori: govde.kategori,
      varsayilanKategori: fis.categoryName,
    });
    if (!t.ok) return hata(409, t.metin);
    const kart = await deps.planla(ben.id, t.islem, t.girdi, karar.sube.id, dil);
    if (!kart.ok) return hata(409, kart.hata);
    return Response.json({ tamam: true, kart: kart.kart }, { headers: BASLIK });
  } catch (e) {
    console.error("[asistan-ses belge]", errorTag(e));
    return hata(500, BELGE_METINLERI.hata);
  }
}
