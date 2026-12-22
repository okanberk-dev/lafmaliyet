"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { isAnaAdmin, isAnaAdminEmail } from "@/lib/asil-yonetici";
import { PAROLA_YENILENDI, YONETIM_GIRIS } from "@/lib/yonetim-host";
import { readDevice } from "@/server/auth/dal";
import { charge, hayaletDenemesi, knownDeviceId, LOCK_MS, lockedMessage, logLock, padTo, TOO_MANY } from "@/server/auth/giris-korumalari";
import { clearDeviceAttempts } from "@/server/auth/login-locks";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { kurtarmaKoduylaYaz, parolaKurtarmaBildirimi } from "@/server/auth/parola-kurtarma";
import { KURTARMA_RET, parolaKoduListesi, parolaKodunuDus, parolaKoduOzeti } from "@/server/auth/parola-kurtarma-kodu";
import { clientIp, createLimiter } from "@/server/auth/rate-limit";
import { getDb, schema as s } from "@/server/db";
import { formIletisi } from "@/server/dil";

import { logActivity } from "./log";

/*
 * Yönetim konsolu › "Parolamı unuttum" › Kurtarma koduyla yenile (sayfa src/app/yonetim/parola; docs/DEPLOY.md › Asıl
 * yönetici kilitlenirse). Oturumsuz: yalnız asıl yöneticinin etkin hesabı, parola kurtarma koduyla (Yöneticiler'de
 * parolayla üretilir, bir kez gösterilir) ve iki adımlı açıksa uygulamanın kodu ya da iki adımlının kurtarma koduyla.
 *
 * - Öteki her durumda (adres başka, hesap yok, pasif, yönetici değil, kod yok ya da yanlış, ikinci adım eksik ya da
 *   yanlış, kod bu arada kullanıldı) AYNI söz (KURTARMA_RET) ve aynı süre (padTo): hesap, rol ve neyin yanlış olduğu sızmaz.
 * - Kaba kuvvete karşı girişin düzeni (giris-korumalari.ts): IP başına 15 dakikada 10 deneme (bellekte); asıl yöneticinin
 *   hesabında girişle ORTAK kilit (5 hatada kademeli: 15 dakika, 1 saat, 6 saat; bilinen cihazda cihazın 10 deneme payı),
 *   kilit işlem geçmişine yazılır ve e-postayla bildirilir; öteki adreslerde girişin hayalet kilidi (ortak sayaç:
 *   giris-korumalari.ts › hayaletDenemesi).
 *   Deneme doğrulamadan ÖNCE sayılır. Parola kuralı ve tekrar sayılmadan denetlenir (hesaba bakılmadan).
 * - Başarıda tek işlemde kod düşer, parola yazılır, kilit kalkar, oturum sürümü artar, bekleyen bağlantılar biter
 *   (src/server/auth/parola-kurtarma.ts); işlem geçmişine yazılır, e-posta açıksa asıl yöneticiye bildirim gider, oturum
 *   AÇILMAZ: konsol girişine "Parolanız yenilendi" bildirimiyle gidilir.
 * Parola ve kodlar hiçbir kayda ya da günlüğe yazılmaz.
 */

export type ParolaKurtarState = { error?: string; email?: string };

/** Aynı IP'den 15 dakikada en fazla 10 kurtarma denemesi; başarılı deneme geri verilir */
const kurtarmaIp = createLimiter({ limit: 10, windowMs: LOCK_MS });

const zEmail = z.string().trim().toLowerCase().email().max(200);

export async function yonetimParolaKurtarAction(_prev: ParolaKurtarState, formData: FormData): Promise<ParolaKurtarState> {
  const started = Date.now();
  const ileti = await formIletisi(formData);
  const rawEmail = String(formData.get("email") ?? "").slice(0, 200);
  const kod = String(formData.get("kod") ?? "").trim();
  const ikinci = String(formData.get("ikinci") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const repeat = String(formData.get("repeat") ?? "");
  const parsed = zEmail.safeParse(rawEmail);
  if (!parsed.success) return { error: ileti("Geçerli bir e-posta girin"), email: rawEmail };
  const email = parsed.data;
  if (!kod) return { error: ileti("Parola kurtarma kodunu girin"), email };
  // Hesaba bakmadan: yalnız yazılanın kendisi (yazım hatası deneme hakkından düşmez; YO-06)
  const problem = passwordProblem(password, email);
  if (problem) return { error: ileti(problem), email };
  if (password !== repeat) return { error: ileti("İki parola aynı değil"), email };

  const fail = async (error: string = KURTARMA_RET): Promise<ParolaKurtarState> => {
    await padTo(started);
    return { error: ileti(error), email };
  };
  // Aşırı uzun kod hiçbir kod olamaz; özetlenmeden aynı sözle döner
  if (kod.length > 64 || ikinci.length > 64) return fail();
  const ip = clientIp(await headers());
  if (!kurtarmaIp.hit(ip)) return fail(TOO_MANY);
  // Yeni parolanın özeti her istekte, kod denetiminden önce (yanıt süresi kodun tutup tutmadığından okunmasın)
  const yeniOzet = await hashPassword(password);

  const [user] = isAnaAdminEmail(email) ? await getDb().select().from(s.users).where(eq(s.users.email, email)).limit(1) : [];
  if (!user || !user.active || !isAnaAdmin(user)) {
    // Hesaba hiç dokunulmaz; kod yine bir kez özetlenir (işlemci yükü asıl yöneticininkiyle aynı olsun)
    const h = hayaletDenemesi(email);
    if (!h.ok) {
      kurtarmaIp.undo(ip);
      return fail(lockedMessage(h.until));
    }
    await parolaKoduOzeti(0, kod);
    return fail(h.locked ? lockedMessage(h.locked) : KURTARMA_RET);
  }

  const deviceId = knownDeviceId(user, await readDevice());
  const r = await charge(user.id, deviceId, true);
  if (!r.ok) {
    // Kilitliyken deneme değerlendirilmez; IP'nin payından da düşmez
    kurtarmaIp.undo(ip);
    return fail(lockedMessage(r.until));
  }
  const reddet = async (neden: string): Promise<ParolaKurtarState> => {
    await logActivity(user, "Hatalı parola kurtarma denemesi", `${user.email} · ${neden}`);
    if (r.locked) await logLock(user, "parola kurtarma kodu (yönetim konsolu)", deviceId, r.seri);
    return fail(r.locked ? lockedMessage(r.locked) : KURTARMA_RET);
  };

  const once = parolaKoduListesi(user.passwordRecoveryCodes);
  const kalan = await parolaKodunuDus(user.id, once, kod);
  if (!kalan) return reddet("parola kurtarma kodu tutmadı");
  if (user.totpEnabled && !ikinci) return reddet("iki adımlı kod girilmedi");
  const sonuc = await kurtarmaKoduylaYaz(user, once, kalan, yeniOzet, ikinci);
  if (!sonuc.ok) return reddet(sonuc.neden === "ikinci" ? "iki adımlı kod tutmadı" : "kod bu arada kullanıldı ya da yenilendi");

  kurtarmaIp.undo(ip);
  if (deviceId) await clearDeviceAttempts(getDb(), user.id, deviceId);
  const ikinciNotu = sonuc.ikinciKurtarmaKalan === null ? "" : ` · iki adımlı kurtarma koduyla (${sonuc.ikinciKurtarmaKalan} kod kaldı)`;
  await logActivity(user, "Parola kurtarma koduyla yenilendi", `${user.email} · ${kalan.length} parola kurtarma kodu kaldı${ikinciNotu}`);
  parolaKurtarmaBildirimi(user, kalan.length);
  redirect(`${YONETIM_GIRIS}?parola=${PAROLA_YENILENDI}`);
}
