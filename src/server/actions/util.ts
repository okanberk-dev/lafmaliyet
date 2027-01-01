import "server-only";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { gecerliDil, VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { OTURUM_DILI_CEREZI } from "@/lib/dil/cerez";
import { hataKaydet, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { zodIletisi } from "@/lib/dil/zod-iletisi";
import { isCalendarDate } from "@/lib/reminders";
import { islemCumlesi, kaydaGirer } from "@/lib/uyari/cumle";
import { sunucuHatasi, uyariDigesti, yeniKayitNo } from "@/lib/uyari/siniflandir";
import type { UyariKodu } from "@/lib/uyari/uyari-metin";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { tasiniyorMu } from "@/server/db/tasiniyor";
import { izleyerek, type YazimIzi } from "@/server/db/yazim-izi";
import { reportActionError } from "@/server/errors/action";
import { UserError, userErrorMetni } from "@/server/user-error";

import { eylemMetin } from "./eylem-metin";

/**
 * `kod` ve `kayit`: uyarının kodu ve kayıt numarası (docs/UYARILAR.md). İkisi `error` metninin sonunda da yazar: sonucu
 * bildirime yazan ekranın bunlara bakması gerekmez
 */
export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string; kod?: UyariKodu; kayit?: string };

/**
 * Eylemi çalıştırır; yönlendirme hatalarını geçirir, diğer hataları kullanıcıya uygun mesaja çevirir. Doğrulama hatası ve
 * UserError kişinin düzelteceği iştir, kod almaz. Öteki her hata sınıflandırılır (src/lib/uyari/siniflandir.ts): ileti ne
 * olduğunu, nedenini, kaydın yapılıp yapılmadığını ve kodu söyler; bilinen kısıtlar (aynı ad, kullanılan kayıt) dışındakiler
 * günlüğe ve hata kaydına aynı numarayla yazılır (docs/HATA-KAYDI.md; kayıt beklenmez). İleti kişinin dilindedir (docs/DIL.md).
 */
export async function attempt<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  const iz: YazimIzi = { yazildi: false };
  try {
    // İsteğin tutucusu (src/server/auth/istek-tutucusu.ts): şubelerle sınırlı yöneticinin oturumu yalnız kurulmuş tutucuyla açılır
    return { ok: true, data: await izleyerek(iz, () => tutucuyla(fn)) };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof z.ZodError) {
      return { ok: false, error: zodIletisi(e.issues[0], await eylemDili()) };
    }
    // Panel taşınırken yazmanın reti (P-112) UserError olarak da gelir (yazmaAcikOlmali): o da kodunu alır
    if (e instanceof UserError && !tasiniyorMu(e)) return { ok: false, error: userErrorMetni(e, await eylemDili()) };
    const hata = beklenmeyenHata(e);
    const { kayit } = hata;
    const error = islemCumlesi({ ...hata, kayit, yazildi: iz.yazildi }, await eylemDili());
    return { ok: false, error, kod: hata.kod, ...(kayit ? { kayit } : {}) };
  }
}

/** Kişinin düzeltemeyeceği hatayı sınıflandırır, günlüğe ve hata kaydına yazar; uyarının sonuna yazılacak kod ve numara */
export function beklenmeyenHata(e: unknown): ReturnType<typeof sunucuHatasi> & { kayit: string | null } {
  const hata = sunucuHatasi(e);
  const kayit = kaydaGirer(hata) ? yeniKayitNo() : null;
  // Kapalı veritabanı ekranda numarasızdır ama hatanın kendi kodu günlükte ve kayıtta durur
  if (kayit || hata.kapali) {
    const digest = kayit ? uyariDigesti(hata.kod, kayit) : undefined;
    if (digest) console.error(`[uyarı] ${digest}`);
    console.error(e);
    reportActionError(e, digest);
  }
  return { ...hata, kayit };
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

/**
 * Düşen eylemin dili. Hesap okunamıyorsa (veritabanı kapalı) oturum açılırken yazılan dil çerezine bakılır; o da yoksa
 * ileti Türkçe kalır, asıl hatanın yerine geçmez
 */
async function eylemDili(): Promise<Dil> {
  try {
    return await tutucuyla(async () => (await import("@/server/dil")).istekDili());
  } catch {
    return cerezDili();
  }
}

async function cerezDili(): Promise<Dil> {
  try {
    const { cookies } = await import("next/headers");
    const v = (await cookies()).get(OTURUM_DILI_CEREZI)?.value;
    return gecerliDil(v) ? v : VARSAYILAN_DIL;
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
/**
 * Asistanın kartının gördüğü vade (ekran göndermez): vade bu arada değiştiyse ya da kayıt ödendiyse yazım hiçbir satıra
 * dokunmaz, `vadeDegisti` söylenir
 */
export const zGorulenVade = z.object({ dueDate: zDate.nullable() }).optional();
export type GorulenVade = z.input<typeof zGorulenVade>;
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
