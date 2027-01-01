// yönetici-kapsamı: kapali dosya: sesli asistan şubelerle sınırlı yöneticiye kapalı (K12)
import { z } from "zod";

import { KartReddi, QuestionError } from "@/lib/assistant/ask";
import { errorTag } from "@/lib/assistant/error-tag";
import { OP_INPUTS, type OpName } from "@/lib/assistant/op-specs";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import type { OpCard } from "@/lib/assistant/ops";
import type { AssistantTurn } from "@/lib/assistant/protocol";
import type { Question } from "@/lib/assistant/question";
import { DOGRUDAN_ARACLAR } from "@/lib/asistan-ses/op-araclari";
import { sesHata } from "@/lib/asistan-ses/ses-metin";
import { soyleMetin } from "@/lib/asistan-ses/soyle-metin";
import { ALL_BRANCHES, type BranchRow, type BranchScope } from "@/lib/branches";
import { DILLER, type Dil } from "@/lib/dil";
import { cozHata, hataIngilizcesi } from "@/lib/dil/hata";
import { ToolInputError } from "@/lib/mcp/answers/common";
import type { createLimiter } from "@/server/auth/rate-limit";

import { asistanSesAyariOku, GORUSME_EN_COK_SN, type AsistanSesAyari } from "./bayrak";
import type { OturumKapsami } from "./belirtec";
import { eksikBilgi } from "./eksik";
import type { SesKullanici } from "./kapi";
import { oturumIzni } from "./oturum";

/*
 * Sesli asistanın iş ucu: POST /api/asistan-ses/islem (docs/ASISTAN-SES.md › Sesle iş yapma). Saf: bağımlılıklar
 * dışarıdan verilir (gerçekleri islem-varsayilan.ts; ajanın araç ucundan AYRI dosya: ElevenLabs'in sunucu araçları onay
 * kartına uzanmaz). Çağıran kişinin tarayıcısıdır.
 *
 * - `kart`: doğrudan kart aracı. Kart yazılı asistanınkiyle aynı yoldan hazırlanır (planOp); burada hiçbir kayıt
 *   değişmez. Onay, kesin yap ve geri al panelin kart eylemlerindedir.
 * - `olcum`: konuşmanın bitişinden sonuca geçen süre ve hata; söz, işin adı ve sonucu gelmez.
 *
 * İstek kişinin son sözüyle gelir (`soz`; tarayıcının döküm olayından ya da dokunduğu seçenekten, o zaman `secim` de dolu). Önceki sözler yalnız bağlamdır: işi sorulmadan
 * yaptıramaz. Sözün insandan geldiği sunucuda kanıtlanamaz; bu yüzden kart yine sınıfına göre sorar.
 * Kart, soru ve ret panelin dilindedir. Kişi başka dilde söylediyse (`dil`) eksik bilginin sorusu o dilde, soru ve ret ayrıca
 * o dilde (`sozlu`) döner.
 *
 * Kapı (sırayla): bayrak (404), aynı köken, panel oturumu, hız, kişi veritabanından yeniden ve yalnız yönetici; sonra
 * görüşme: kişinin kendi açtığı, süresi geçmemiş ve ekranın şubesi hâlâ görüşmenin şubesi. Deneme modunda kapsam deneme
 * şubesi; ekranda başka şube varken iş yapılmaz.
 */

export const ISLEM_SINIRI = { limit: 30, windowMs: 60_000 } as const;
/** Öbür dildeki söz bu kadar beklenir; gelmezse kişi sabit cümleyi duyar ("seçenekler ekranda") */
export const SOZLU_BEKLE_MS = 2_500;
/** Gövdenin en uzun boyu (karakter) */
const GOVDE_EN_UZUN = 16_000;
/** Görüşme açıldıktan sonra iş istenebilen süre: en uzun görüşme ve son sözün işi */
const GORUSME_OMRU_MS = (GORUSME_EN_COK_SN + 180) * 1000;

const S = sesHata.tr;
export const ISLEM_METINLERI = {
  koken: S.oturum.koken,
  oturumYok: S.durum[401],
  hiz: S.oturum.hiz,
  yonetici: S.islem.yonetici,
  gorusmeBitti: S.islem.gorusmeBitti,
  subeDegisti: S.islem.subeDegisti,
  tavan: S.islem.tavan,
  hata: S.islem.hata,
} as const;

export interface SesGorusmesi {
  id: number;
  userId: number | null;
  sube: string | null;
  createdAt: Date;
}

export interface SesPlanBaglami {
  scope: BranchScope;
  turns: readonly AssistantTurn[];
  temiz: boolean;
  dil: Dil;
  kanal: "ses";
  yalnizSube?: string;
  /** İptal edilmişse kart açılmaz, yalnız neden açılamayacağı öğrenilir (planOp) */
  signal?: AbortSignal;
}

export interface IslemDeps {
  env: Record<string, string | undefined>;
  ayar: () => Promise<AsistanSesAyari>;
  sameOrigin: (req: Request) => boolean;
  oturum: () => Promise<{ id: number } | null>;
  kullanici: (id: number) => Promise<SesKullanici | null>;
  subeler: () => Promise<BranchRow[]>;
  ekranSubesi: (raw: string | null) => Promise<BranchScope>;
  /** Oturum kimliğinden görüşme */
  gorusme: (kimlik: string) => Promise<SesGorusmesi | null>;
  /** Onay kartı (planOp); açılamıyorsa fırlatır */
  planla: (me: { id: number; role: "admin" }, arac: OpName, girdi: unknown, ctx: SesPlanBaglami) => Promise<OpCard>;
  olc: (gorusmeId: number, ms: number, hata: boolean) => Promise<void>;
  dil?: () => Promise<Dil>;
  sinir: ReturnType<typeof createLimiter>;
  now: () => number;
}

/** Oturum kimliği (oturum.ts › randomBytes(18), base64url) */
export const OTURUM_KIMLIGI = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

const GOVDE = z.discriminatedUnion("is", [
  z
    .object({
      is: z.literal("kart"),
      oturum: OTURUM_KIMLIGI,
      arac: z.enum(DOGRUDAN_ARACLAR as readonly [OpName, ...OpName[]]),
      girdi: z.record(z.string(), z.unknown()),
      soz: z.string().trim().min(1).max(2000),
      onceki: z.array(z.string().trim().min(1).max(2000)).max(3).default([]),
      temiz: z.boolean(),
      secim: z.record(z.string().regex(/^[A-Za-z]{1,40}$/), z.string().trim().min(1).max(160)).optional(),
      sube: z.string().max(40).nullable().default(null),
      dil: z.enum(DILLER).optional(),
    })
    .strict(),
  z.object({ is: z.literal("olcum"), oturum: OTURUM_KIMLIGI, ms: z.number().int().min(0).max(600_000), hata: z.boolean() }).strict(),
]);

export type IslemYanitGovdesi =
  | { tur: "kart"; kart: OpCard }
  /** `sozlu`: kişinin dilindeki hâli, panelin dilinden ayrıysa */
  | { tur: "soru"; soru: Question; sozlu?: Question }
  | { tur: "ret"; metin: string; sozlu?: string }
  /** Girdi eksik ya da biçimsiz: ajana alan adları, kişiye soru (eksik.ts) */
  | { tur: "eksik"; alanlar: string[]; soyle: string };

const BASLIK = { "Cache-Control": "no-store" } as const;

async function govdeOku(req: Request): Promise<z.infer<typeof GOVDE> | null> {
  try {
    const text = await req.text();
    if (text.length > GOVDE_EN_UZUN) return null;
    const r = GOVDE.safeParse(JSON.parse(text));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Görüşme bu işi isteyebilir mi: kişinin kendi görüşmesi, süresi geçmemiş, ekran hâlâ aynı şubede. Değilse nedeni (Türkçe) */
export function gorusmeIzni(g: SesGorusmesi | null, userId: number, ekran: BranchScope, nowMs: number): string | null {
  if (!g || g.userId !== userId || nowMs - g.createdAt.getTime() > GORUSME_OMRU_MS) return ISLEM_METINLERI.gorusmeBitti;
  return g.sube === ekran ? null : ISLEM_METINLERI.subeDegisti;
}

/** İşin kapsamı: deneme modunda deneme şubesi (ekran orada ya da "Tümü"ndeyken), değilse ekranın şubesi */
export function islemKapsami(kapsam: OturumKapsami, ekran: BranchScope, subeler: readonly BranchRow[]): { scope: BranchScope; yalnizSube?: string } | { hata: string } {
  if (kapsam === "hepsi") return { scope: ekran };
  const [deneme] = kapsam;
  if (ekran !== ALL_BRANCHES && ekran !== deneme) return { hata: S.islem.denemeFarkli(subeler.find((b) => b.id === deneme)?.name ?? deneme) };
  return { scope: deneme, yalnizSube: deneme };
}

/**
 * Sesten yazılı asistana giden isteğin izni (POST /api/asistan, kanal "ses"): bu ucun kapısıyla aynı, ayrıca sesin aylık tutar
 * sınırı. Aynı köken, oturum ve hız o uçta denetlenmiştir
 */
export async function kopruIzni(
  userId: number,
  oturum: string,
  sube: string | null,
  deps: Pick<IslemDeps, "env" | "ayar" | "kullanici" | "subeler" | "ekranSubesi" | "gorusme" | "now"> & { tavanDolduMu: (ayar: AsistanSesAyari, now: Date) => Promise<boolean> },
): Promise<{ ok: true; yalnizSube?: string } | { ok: false; status: number; error: string }> {
  const ret = (status: number, error: string) => ({ ok: false as const, status, error });
  const ayar = deps.env.ELEVENLABS_PANEL_AGENT_ID?.trim() ? await asistanSesAyariOku(deps.env, deps.ayar) : null;
  if (!ayar) return ret(404, S.durum[404]);
  let subeler: BranchRow[] = [];
  const izin = await oturumIzni(ayar, await deps.kullanici(userId), async () => (subeler = await deps.subeler()));
  if (!izin.ok) return ret(izin.status, izin.metin);
  if (izin.kullanici.role !== "admin") return ret(403, ISLEM_METINLERI.yonetici);
  const nowMs = deps.now();
  const ekran = await deps.ekranSubesi(sube);
  const red = gorusmeIzni(await deps.gorusme(oturum), userId, ekran, nowMs);
  if (red) return ret(409, red);
  const kapsam = islemKapsami(izin.kapsam, ekran, subeler);
  if ("hata" in kapsam) return ret(409, kapsam.hata);
  if (await deps.tavanDolduMu(ayar, new Date(nowMs))) return ret(429, ISLEM_METINLERI.tavan);
  return { ok: true, ...(kapsam.yalnizSube !== undefined ? { yalnizSube: kapsam.yalnizSube } : {}) };
}

/** Sorunun alanı girdinin alanından başka adlıysa: faturanın düğmesi (günü, numarası, tutarı) fatura numarası yerine yazılır */
const SECIM_ALANI: Readonly<Record<string, string>> = { fatura: "faturaNo" };

/**
 * Ekrandan seçilenleri girdiye yazar. Ajan gizli seçeneğin metnini görmez (tutar taşıyabilir), yalnız seçildiğini bilir ve aracı
 * aynı bilgilerle yeniden çağırır. Alanı ya da biçimi tutmayan seçim `yazilmayan`dır: kart açılmaz, çünkü ajanın verdiği değer
 * kişinin seçtiği değildir
 */
export function secimiYaz(arac: OpName, girdi: Record<string, unknown>, secim: Readonly<Record<string, string>> = {}): { girdi: Record<string, unknown>; yazilmayan: string[] } {
  // dil-sabit: girdinin şeması
  const alanlar = OP_INPUTS[arac].shape as Record<string, z.ZodType>;
  const yazilmayan: string[] = [];
  const yazilan = Object.entries(secim).flatMap(([soru, deger]) => {
    const alan = Object.hasOwn(SECIM_ALANI, soru) ? SECIM_ALANI[soru] : soru;
    if (Object.hasOwn(alanlar, alan) && alanlar[alan].safeParse(deger).success) return [[alan, deger] as const];
    yazilmayan.push(soru);
    return [];
  });
  return { girdi: { ...girdi, ...Object.fromEntries(yazilan) }, yazilmayan };
}

/** Önceki sözler yalnız bağlam: araya seçenekli soru işareti girmez, son sözden önceki hiçbir söz istek sayılmaz (kisininSozu) */
const konusma = (onceki: readonly string[], soz: string): AssistantTurn[] => [...onceki.flatMap((text): AssistantTurn[] => [{ role: "user", text }, { role: "assistant", text: "…" }]), { role: "user", text: soz }];

/** Söz gelirse o, `ms` içinde gelmezse null */
function enCok(soz: Promise<unknown>, ms: number): Promise<unknown> {
  let sayac: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([soz, new Promise<null>((r) => (sayac = setTimeout(() => r(null), ms)))]).finally(() => clearTimeout(sayac));
}

export async function islemIstegi(req: Request, deps: IslemDeps): Promise<Response> {
  const ayar = deps.env.ELEVENLABS_PANEL_AGENT_ID?.trim() ? await asistanSesAyariOku(deps.env, deps.ayar) : null;
  if (!ayar) return Response.json({ error: "not_found" }, { status: 404, headers: BASLIK });
  const dil: Dil = deps.dil ? await deps.dil().catch(() => "tr" as const) : "tr";
  const hata = (status: number, metin: string) => Response.json({ hata: cozHata(metin, dil) }, { status, headers: BASLIK });
  const yanit = (govde: IslemYanitGovdesi) => Response.json(govde, { headers: BASLIK });
  if (!deps.sameOrigin(req)) return hata(403, ISLEM_METINLERI.koken);
  const ben = await deps.oturum();
  if (!ben) return hata(401, ISLEM_METINLERI.oturumYok);
  const nowMs = deps.now();
  if (!deps.sinir.hit(String(ben.id), nowMs)) return hata(429, ISLEM_METINLERI.hiz);

  let subeler: BranchRow[] = [];
  const izin = await oturumIzni(ayar, await deps.kullanici(ben.id), async () => (subeler = await deps.subeler()));
  if (!izin.ok) return hata(izin.status, izin.metin);
  if (izin.kullanici.role !== "admin") return hata(403, ISLEM_METINLERI.yonetici);

  const govde = await govdeOku(req);
  if (!govde) return hata(400, ISLEM_METINLERI.koken);
  const sozDili = (govde.is === "kart" && govde.dil) || dil;
  /**
   * Sorunun ve reddin kişinin dilindeki hâli: aynı istek o dilde, kart açmadan yinelenir. Diller aynıysa ya da istek gitmediyse yok.
   * Arada veri değiştiyse (başka soru, artık reddedilmeyen iş) kullanılmaz: kişi ekrandakinden başka bir şey duymaz
   */
  let sozlu = async (): Promise<unknown> => null;

  try {
    const g = await deps.gorusme(govde.oturum);
    if (govde.is === "olcum") {
      if (!g || g.userId !== ben.id) return hata(409, ISLEM_METINLERI.gorusmeBitti);
      await deps.olc(g.id, govde.ms, govde.hata);
      return Response.json({ tamam: true }, { headers: BASLIK });
    }
    const ekran = await deps.ekranSubesi(govde.sube);
    const red = gorusmeIzni(g, ben.id, ekran, nowMs);
    if (red) return hata(409, red);
    const kapsam = islemKapsami(izin.kapsam, ekran, subeler);
    if ("hata" in kapsam) return hata(409, kapsam.hata);
    const secilen = secimiYaz(govde.arac, govde.girdi, govde.secim);
    if (secilen.yazilmayan.length) return yanit({ tur: "eksik", alanlar: secilen.yazilmayan, soyle: soyleMetin(sozDili).secimYazilmadi });
    // dil-sabit: girdinin şeması
    const girdi = OP_INPUTS[govde.arac].safeParse(secilen.girdi);
    if (!girdi.success) {
      const { issues } = girdi.error;
      return yanit({ tur: "eksik", ...eksikBilgi(govde.arac, govde.girdi, { alanlar: [...new Set(issues.map((i) => String(i.path[0] ?? "")))], metin: issues[0].message }, sozDili) });
    }
    const planla = (ek: Pick<SesPlanBaglami, "dil" | "signal">) => deps.planla({ id: ben.id, role: "admin" }, govde.arac, girdi.data, { ...kapsam, turns: konusma(govde.onceki, govde.soz), temiz: govde.temiz, kanal: "ses", ...ek });
    if (sozDili !== dil) sozlu = () => enCok(planla({ dil: sozDili, signal: AbortSignal.abort() }).catch((e: unknown) => e), SOZLU_BEKLE_MS);
    const kart = await planla({ dil });
    return yanit({ tur: "kart", kart });
  } catch (e) {
    if (e instanceof QuestionError) {
      const s = await sozlu();
      const ayni = s instanceof QuestionError && s.question.field === e.question.field && s.question.options.length === e.question.options.length;
      return yanit({ tur: "soru", soru: e.question, ...(ayni ? { sozlu: s.question } : {}) });
    }
    if (e instanceof KartReddi) {
      const s = await sozlu();
      return yanit({ tur: "ret", metin: e.message, ...(s instanceof KartReddi && s.message !== onizlemeMetin(sozDili).red.zaman ? { sozlu: s.message } : {}) });
    }
    // Yalın hatanın metnini model okur; kişiye yalnız kataloğa kayıtlıysa gider
    if (e instanceof ToolInputError && govde.is === "kart") {
      const kayitli = hataIngilizcesi(e.message);
      if (kayitli !== null) {
        const metin = { tr: e.message, en: kayitli };
        return yanit({ tur: "ret", metin: metin[dil], ...(sozDili !== dil ? { sozlu: metin[sozDili] } : {}) });
      }
      return yanit({ tur: "eksik", ...eksikBilgi(govde.arac, govde.girdi, { metin: e.message }, sozDili) });
    }
    console.error("[asistan-ses islem]", errorTag(e));
    return hata(500, ISLEM_METINLERI.hata);
  }
}
