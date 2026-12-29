import "server-only";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { cozHata, hataKaydet, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { isCalendarDate } from "@/lib/reminders";
import { tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { tasiniyorMu } from "@/server/db/tasiniyor";
import { reportActionError } from "@/server/errors/action";
import { UserError, userErrorMetni } from "@/server/user-error";

import { eylemMetin } from "./eylem-metin";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Eylemi çalıştırır; yönlendirme hatalarını geçirir, diğer hataları kullanıcıya uygun mesaja çevirir. Beklenmeyen hata
 * (doğrulama, UserError ve bilinen veritabanı kısıtları dışında) günlüğe ve hata kaydına da yazılır (docs/HATA-KAYDI.md;
 * kayıt beklenmez). İleti kişinin dilindedir (docs/DIL.md); sonucun biçimi dilden bağımsız, Türkçe gören kişide metin aynı.
 */
export async function attempt<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    // İsteğin tutucusu (src/server/auth/istek-tutucusu.ts): şubelerle sınırlı yöneticinin oturumu yalnız kurulmuş tutucuyla açılır
    return { ok: true, data: await tutucuyla(fn) };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof z.ZodError) {
      const ileti = e.issues[0]?.message;
      const dil = await eylemDili();
      return { ok: false, error: ileti === undefined ? eylemMetin(dil).gecersizVeri : cozHata(ileti, dil) };
    }
    if (e instanceof UserError) return { ok: false, error: userErrorMetni(e, await eylemDili()) };
    if (tasiniyorMu(e)) return { ok: false, error: tasiniyorMetin(await eylemDili()).ileti };
    const code = (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") return { ok: false, error: eylemMetin(await eylemDili()).zatenVar };
    // Kaydı başka bir kayıt tutuyor. ON DELETE RESTRICT'li bağda Postgres 17 ve öncesi 23503, 18 ve sonrası 23001 verir
    // (tests/kullanilan-kayit-db.test.ts)
    if (code === "23503" || code === "23001") return { ok: false, error: eylemMetin(await eylemDili()).kullaniliyor };
    console.error(e);
    reportActionError(e);
    return { ok: false, error: eylemMetin(await eylemDili()).tamamlanamadi };
  }
}

/** `kesin`: kural reddetti, hiçbir şey yazılmadı; değilse (bağlantı, sunucu hatası) sonuç bilinmiyor */
export async function kesinSonuc<T>(is: () => Promise<T>): Promise<ActionResult<T> & { kesin?: boolean }> {
  let kesin = false;
  const r = await attempt(async () => {
    try {
      return await is();
    } catch (e) {
      kesin = e instanceof UserError;
      throw e;
    }
  });
  return r.ok ? r : { ...r, kesin };
}

/** Düşen eylemin dili; dil okunamazsa (oturum da okunamıyordur) ileti Türkçe kalır, asıl hatanın yerine geçmez */
async function eylemDili(): Promise<Dil> {
  try {
    return await tutucuyla(async () => (await import("@/server/dil")).istekDili());
  } catch {
    return VARSAYILAN_DIL;
  }
}

/** Kullanıcıya olduğu gibi gösterilecek hata (testli çekirdekler de fırlatır: src/server/user-error.ts) */
export { UserError } from "@/server/user-error";

/** Alan iletileri: değer bugünkü Türkçe metindir, İngilizcesi kayıt defterinden okunur (src/lib/dil/hata.ts) */
const M = {
  sayiGirin: zMetin(eylemMetin, (m) => m.alan.sayiGirin),
  gecersizSayi: zMetin(eylemMetin, (m) => m.alan.gecersizSayi),
  tutarGirin: zMetin(eylemMetin, (m) => m.alan.tutarGirin),
  gecersizTutar: zMetin(eylemMetin, (m) => m.alan.gecersizTutar),
  tutarEksi: zMetin(eylemMetin, (m) => m.alan.tutarEksi),
  tutarBuyuk: zMetin(eylemMetin, (m) => m.alan.tutarBuyuk),
  oranGirin: zMetin(eylemMetin, (m) => m.alan.oranGirin),
  oranEksi: zMetin(eylemMetin, (m) => m.alan.oranEksi),
  oranBuyuk: zMetin(eylemMetin, (m) => m.alan.oranBuyuk),
  gecersizAy: zMetin(eylemMetin, (m) => m.alan.gecersizAy),
  gecersizTarih: zMetin(eylemMetin, (m) => m.alan.gecersizTarih),
};

export const zMoney = z.number({ message: M.sayiGirin }).finite(M.gecersizSayi);
/** Kasa tutarı: eksi olamaz (kasa raporu, kasadan çıkanlar) */
export const zAmount = z.number({ message: M.tutarGirin }).finite(M.gecersizTutar).min(0, M.tutarEksi).max(100_000_000, M.tutarBuyuk);
/** Gelir-gider'in hücresi: elle yazılan tutar (eksi olabilir) ve ayın cirosu (olamaz); üst sınırları yok */
export const zHucreTutari = z.number({ message: M.tutarGirin }).finite(M.gecersizTutar);
export const zAylikCiro = zHucreTutari.min(0, M.tutarEksi);
/** Eksi olabilen tutar (iade, düzeltme): en çok ±100.000.000 ₺, fazladan yazılmış bir sıfır ayın kârını silmesin (FC-06) */
export const zSignedAmount = zMoney.min(-100_000_000, M.tutarBuyuk).max(100_000_000, M.tutarBuyuk);
export const zRate = z.number({ message: M.oranGirin }).min(0, M.oranEksi).max(1, M.oranBuyuk);
export const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, M.gecersizAy);
/**
 * Ay bazlı ayarın geçerliliği (docs/AYARLAR.md): "şu aydan itibaren" ya da "yalnız bu ay". Verilmezse bu aydan itibaren
 * (geçmiş aylar değişmez)
 */
export const zSettingEffective = z.object({ mode: z.enum(["from", "only"]), month: zMonth });
/** Takvimde var olan gün (YYYY-MM-DD): 2026-02-30 ve 2026-00-10 reddedilir (KP-09) */
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, M.gecersizTarih).refine(isCalendarDate, M.gecersizTarih);
/** Zorunlu metin; alanın adı Türkçe ya da iki dilli (`dilli(katalog, (m) => m.alan)`: İngilizce gören kişide ileti de çevrilir) */
export const zText = (label: string | DilliMetin, max = 200) => {
  const ileti = (tur: "gerekli" | "uzun") =>
    typeof label === "string" ? eylemMetin.tr.alan[tur](label) : hataKaydet({ tr: eylemMetin.tr.alan[tur](label.tr), en: eylemMetin.en.alan[tur](label.en) });
  return z.string({ message: ileti("gerekli") }).trim().min(1, ileti("gerekli")).max(max, ileti("uzun"));
};
export const zOptText = (max = 1000) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
/**
 * Yeni kaydın istemci anahtarı (pencerenin ya da formun ürettiği UUID; başarılı kayıttan sonra yenilenir). Aynı anahtarla
 * gelen ikinci istek (kısayola ikinci basış, yanıtı yolda kalan isteğin tekrarı) yeni satır açmaz, var olanı döner
 * (denetim UI-01, UI-03). Verilmezse eski davranış
 */
export const zClientKey = z
  .string()
  .min(8)
  .max(80)
  .nullish()
  .transform((v) => v ?? null);
