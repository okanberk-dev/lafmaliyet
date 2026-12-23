import { hasFeature, type FeatureBranch } from "@/lib/branch-features";
import { bolumTipteAcik, subeninKatalogu } from "@/lib/sube-tipi";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kasaRaporuMetin } from "./kasa-raporu-metin";

/**
 * Kasa raporu formunun ülkeye bağlı ödeme alanları (docs/KASA-RAPORU.md › Ülkeye bağlı alanlar). Yemek kartı ve yemek
 * platformları (Yemeksepeti, Getir) Türkiye'dedir: ülkesi TR olmayan şubede "Yemek kartı" sorulmaz, "Online" yalnız
 * şubede online satış kanalı açıksa ve platform adı yazılmadan sorulur. Türkiye'deki her şubede form bugünkü gibidir.
 *
 * Gizli alan hiçbir değeri düşürmez: kayıtlı raporda, istekte, AsilPOS'un gün sonunda ya da taslakta tutarı olan alan
 * yine çizilir ve kaydedilir. Saf; testleri tests/kasa-alanlari.test.ts.
 */
export interface OdemeAlanlari {
  /** "Yemek kartı" alanı (kasanın ve yazarkasanın Z'sinde) */
  yemekKarti: boolean;
  /** "Online" alanı: platform adlarıyla, adsız ya da hiç */
  online: "platform" | "adsiz" | null;
}

/** Türkiye'nin formu; kural verilmeyen form da budur */
export const TUM_ODEME_ALANLARI: OdemeAlanlari = { yemekKarti: true, online: "platform" };

/** Müşterinin online ödediği satış kanalları: biri açıksa yurt dışı şubesinin formunda da "Online" sorulur */
const ONLINE_KANALLAR = ["siparis", "pazaryeri", "onlineteslim"] as const;

/** Şubenin formundaki ödeme alanları */
export function odemeAlanlari(sube: FeatureBranch): OdemeAlanlari {
  if (bolumTipteAcik("yemekKartiPlatform", sube)) return TUM_ODEME_ALANLARI;
  const katalog = new Set<string>(subeninKatalogu(sube).map((o) => o.id));
  const kanal = ONLINE_KANALLAR.some((k) => katalog.has(k) && hasFeature(sube, k));
  return { yemekKarti: false, online: kanal ? "adsiz" : null };
}

/** Kurala göre gizlenebilen form alanları */
export const GIZLENEN_ODEMELER = ["mealCard", "online", "okcMealCard"] as const;
export type GizlenenOdeme = (typeof GIZLENEN_ODEMELER)[number];

/** Alanda sıfırdan başka bir şey yazılı mı (okunamayan metin de yazılıdır: gizlenirse hatası görünmezdi) */
export function tutarYazili(v: string | number | null | undefined, dil: Dil = "tr"): boolean {
  const { tutarOku } = ortakBicim(dil);
  if (v === null || v === undefined) return false;
  if (typeof v === "number") return v !== 0;
  return v.trim() !== "" && tutarOku(v) !== 0;
}

/** Kaynaklardan (kayıtlı rapor, isteğin değerleri, ön doldurma, formdaki metin) birinde tutarı olan alanlar */
export function tutarliOdemeler(...kaynaklar: (Partial<Record<GizlenenOdeme, string | number | null>> | null | undefined)[]): GizlenenOdeme[] {
  return GIZLENEN_ODEMELER.filter((k) => kaynaklar.some((v) => tutarYazili(v?.[k])));
}

/** Formda çizilmeyen alanlar: kuralın sormadığı ve hiçbir yerde tutarı olmayanlar (`tutarli`) */
export function gizliOdemeler(kural: OdemeAlanlari, tutarli: readonly GizlenenOdeme[]): GizlenenOdeme[] {
  return GIZLENEN_ODEMELER.filter((k) => !(k === "online" ? kural.online !== null : kural.yemekKarti) && !tutarli.includes(k));
}

/** "Online" alanının etiketi: platform adları yalnız Türkiye'de */
export function onlineEtiketi(kural: OdemeAlanlari): string {
  return kural.online === "platform" ? "Online (Yemeksepeti, Getir…)" : "Online";
}

/** Z'nin katlı bölümünün boşkenki özeti: yalnız çizilen alanların adı */
export function zKatiOzeti(gizli: readonly GizlenenOdeme[], mobilPara: boolean, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  return [gizli.includes("mealCard") ? null : m.kasaAlanlari.yemekKarti, gizli.includes("online") ? null : "online", mobilPara ? m.kasaAlanlari.mobilPara : null, m.kasaAlanlari.indirim, m.kasaAlanlari.fisSayisi].filter(Boolean).join(", ");
}
