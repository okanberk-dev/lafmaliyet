import "server-only";

import { eq } from "drizzle-orm";

import { SES_DAR_CIKTI } from "@/lib/kisisel-ucret";
import { logActivity } from "@/server/actions/log";
import { runViaAsistanSes } from "@/server/activity-via";
import { assistantReads, pendingFor, todayFor } from "@/server/assistant-reads";
import { userBranchViewOf, withBranchScope, withBranchView } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getCurrentUser } from "@/server/auth/dal";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb, schema as s } from "@/server/db";
import { mcpBase } from "@/server/mcp/base";
import { TOOLS, type ToolDef } from "@/server/mcp/tools";
import { sameOrigin } from "@/server/same-origin";

import { sesAraclari } from "./araclar";
import { loadAsistanSesAyari } from "./ayar";
import type { AsistanKanali } from "./belirtec";
import { ekOkuyucular } from "./ek-okuyucular";
import { imzaliAdres, webhookDogrula } from "./elevenlabs-istemci";
import { sesSinirlari, subeGorunumu, type AracDeps, type SesAracBaglami, type SesAraci, type SesKullanici } from "./kapi";
import { bugunkuOturumSayisi, gorusmeKaydet, oturumBul, oturumKaydet } from "./kayit";
import { OTURUM_SINIRI, type OturumDeps } from "./oturum";
import type { WebhookDeps } from "./webhook";

/*
 * Araç ucunun gerçek bağımlılıkları (kapı src/server/asistan-ses/kapi.ts). İstekte panel oturumu (çerez) yoktur:
 * kişi belirteçten gelir ve burada veritabanından yeniden okunur; şube kapsamı `withBranchScope` ile, kişinin şube
 * görünümü `withBranchView` ile verilir (Claude bağlantısı gibi, src/server/mcp/server.ts). Bugün özeti ve bekleyen
 * işler kişiyle okunur (todayFor, pendingFor); zilin satırları oturuma bağlı olduğu için bu kanalda okunmaz, yalnız
 * kişinin hatırlatıcıları gelir. Bu kanal DAR okur (src/lib/kisisel-ucret.ts; docs/ASISTAN-SES.md › Kişisel ücret):
 * araçlara `sesKanali` verilir (ay ve yıl özeti yalnız izinli alanlar), Bugün'ün Ödemeler satırı yalnız sayı, kasa raporu
 * notu yok; gün sonunun kasa sayımı yalnız kasa farkı ve durumu, bekleyen işler yalnız sayı ve saat (SES_DAR_CIKTI);
 * serbest metin alanlarını ve kasa akışı tutarlarını yanıt biçimleyici düşürür (bicim.ts › sesVerisi). Tek şubelik
 * kapsamda şube görünümü bütün alanlarda şube kipindedir (`subeGorunumu`).
 */

const sinirlar = sesSinirlari();

export async function kullanici(id: number): Promise<SesKullanici | null> {
  const [u] = await getDb()
    .select({
      id: s.users.id,
      name: s.users.name,
      email: s.users.email,
      role: s.users.role,
      active: s.users.active,
      sessionVersion: s.users.sessionVersion,
      branchId: s.users.branchId,
      branchActive: s.branches.active,
    })
    .from(s.users)
    .leftJoin(s.branches, eq(s.branches.id, s.users.branchId))
    .where(eq(s.users.id, id))
    .limit(1);
  if (!u) return null;
  return { id: u.id, name: u.name, role: u.role, active: u.active, sessionVersion: u.sessionVersion, branchId: u.branchId, branchActive: u.branchActive };
}

/**
 * Kişinin araçları: okuyucular panel asistanınınkiler, yalnız Bugün ve bekleyen işler kişiyle; gün sonu ve bekleyen işler
 * bu kanalın dar biçimiyle. PEL-4'ün araçları kendi okuyucularıyla (ek-okuyucular.ts; fiyat önerisi kişi ve kanalla yazılır)
 */
function araclar(k: SesKullanici, kanal: AsistanKanali): SesAraci[] {
  const ben = { id: k.id, name: k.name, email: "", role: k.role, branchId: k.branchId };
  const list = sesAraclari(
    {
      ...assistantReads,
      today: () => todayFor(ben, { ses: true }),
      pending: async () => pendingFor(ben, async () => []),
    },
    TOOLS as unknown as readonly ToolDef[],
    ekOkuyucular(k, kanal),
  );
  return list.map((t) => {
    const dar = SES_DAR_CIKTI[t.name];
    return dar ? { ...t, run: async (a: never, c: SesAracBaglami) => dar(await t.run(a, c), c.now) } : t;
  });
}

export const sesAracDeps: AracDeps = {
  env: process.env,
  ayar: loadAsistanSesAyari,
  kullanici,
  subeler: () => listBranches(),
  araclar,
  calistir: async ({ arac, args, kapsam, kullanici: k, base }) => {
    // Tek şubelik kapsamda bütün alanlar şube kipinde (kişinin "firma" tercihi okumayı "Tümü"ye açmaz); bu kanalın dar biçimi
    const prefs = subeGorunumu(await userBranchViewOf(k.id), kapsam);
    return withBranchView(prefs, () => withBranchScope(kapsam, () => arac.run(args as never, { base, now: new Date(), sesKanali: true })));
  },
  gunluk: ({ kullanici: k, kanal, arac, donem, sube }) => runViaAsistanSes(kanal, () => logActivity({ id: k.id, name: k.name }, "Asistan okuması", `${arac} · ${donem}`, { branchId: sube })),
  base: (req) => mcpBase(req),
  now: () => Date.now(),
  ...sinirlar,
};

/** Oturum ucunun gerçek bağımlılıkları (src/server/asistan-ses/oturum.ts): panel çerez oturumu, aynı köken, kayıt, ElevenLabs */
export const sesOturumDeps: OturumDeps = {
  env: process.env,
  ayar: loadAsistanSesAyari,
  sameOrigin,
  oturum: async () => {
    const u = await getCurrentUser();
    return u ? { id: u.id } : null;
  },
  kullanici,
  subeler: () => listBranches(),
  bugunkuSayi: (userId, now) => bugunkuOturumSayisi(getDb(), userId, now),
  kaydet: (g, sinir, now) => oturumKaydet(getDb(), g, sinir, now),
  signedUrl: imzaliAdres,
  now: () => Date.now(),
  sinir: createLimiter(OTURUM_SINIRI),
};

/** Webhook ucunun gerçek bağımlılıkları (src/server/asistan-ses/webhook.ts): SDK'nın imza doğrulaması ve kayıt */
export const sesWebhookDeps: WebhookDeps = {
  env: process.env,
  ayar: loadAsistanSesAyari,
  dogrula: webhookDogrula,
  oturumBul: (kimlik) => oturumBul(getDb(), kimlik),
  kaydet: (k) => gorusmeKaydet(getDb(), k),
};
