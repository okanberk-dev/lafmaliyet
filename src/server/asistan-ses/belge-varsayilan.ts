import "server-only";

import { eq } from "drizzle-orm";

import { kisiyeRet } from "@/lib/assistant/ask";
import { screenBranch } from "@/lib/assistant/page-context";
import { BELGE_METINLERI } from "@/lib/asistan-ses/belge";
import type { Dil } from "@/lib/dil";
import { planOp } from "@/server/assistant-ops/plan";
import { chatReceipt } from "@/server/assistant-ops/receipt";
import { getCurrentUser } from "@/server/auth/dal";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { createLimiter } from "@/server/auth/rate-limit";
import { branchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { sameOrigin } from "@/server/same-origin";

import { loadAsistanSesAyari } from "./ayar";
import { BELGE_SINIRI, type BelgeDeps } from "./belge";
import { kullanici } from "./kisi";

/*
 * Dosya ekleme ucunun gerçek bağımlılıkları (kurallar belge.ts; docs/ASISTAN-SES.md › Dosya ekleme). ElevenLabs araç
 * ucunun bağımlılıklarından (varsayilan.ts) AYRI dosya: ajanın araçları onay kartına (planOp) uzanmaz (test kilitler).
 * Fişin okuması ve denetimi Panel asistanının fiş fotoğrafıyla aynı (chatReceipt: fiş türünde, yükleyeni bu kişi,
 * bağlanmamış, süresi işliyor; son okuması ai_calls'tan yöneticinin kurallarıyla). Kart planOp'la, verilen şubeyle.
 */

const metin = (e: unknown, dil: Dil): string | null => kisiyeRet(e, dil, BELGE_METINLERI.hata);

export const belgeDeps: BelgeDeps = {
  env: process.env,
  ayar: loadAsistanSesAyari,
  sameOrigin,
  oturum: async () => {
    // yönetici-kapsamı: kapali sesli asistan şubelerle sınırlı yöneticiye kapalı (K12); oturum kendi tutucusuyla okunur
    const u = await tutucuyla(getCurrentUser);
    return u && !kapsamliMi(u) ? { id: u.id } : null;
  },
  kullanici,
  subeler: () => listBranches(),
  ekranSubesi: async (raw) => {
    const cerez = await branchScope();
    return screenBranch(raw, cerez.branches) ?? cerez.scope;
  },
  fis: async (userId, fotoId, dil) => {
    try {
      // Ana para biriminde: sesli asistanın fişli önizlemesi ve kartı yalnız ana para birimindeki şubede açılır (belge.ts;
      // yabancı para birimli şubede 409), okuma o şubelerin kuralıyla aynı (Türkiye çıktısı değişmez)
      const r = await chatReceipt(userId, fotoId, null, new Date(), dil);
      return { ok: true, reading: r.gosterilen, categoryName: r.categoryName, itemCount: r.itemCount, cashDay: r.cashDay };
    } catch (e) {
      const m = metin(e, dil);
      if (m) return { ok: false, hata: m };
      throw e;
    }
  },
  kategoriler: async () =>
    (await getDb().select({ name: s.expenseCategories.name }).from(s.expenseCategories).where(eq(s.expenseCategories.active, true)).orderBy(s.expenseCategories.name)).map((c) => c.name),
  planla: async (userId, islem, girdi, scope, dil) => {
    try {
      return { ok: true, kart: await planOp({ id: userId, role: "admin" }, islem, girdi, { scope, dil }) };
    } catch (e) {
      const m = metin(e, dil);
      if (m) return { ok: false, hata: m };
      throw e;
    }
  },
  dil: istekDili,
  sinir: createLimiter(BELGE_SINIRI),
  now: () => Date.now(),
};
