import "server-only";

import { eq } from "drizzle-orm";

import { kisiselUcretKurali } from "@/lib/kisisel-ucret";
import { logActivity } from "@/server/actions/log";
import { runViaAsistanSes } from "@/server/activity-via";
import { assistantReads, pendingFor, todayFor } from "@/server/assistant-reads";
import { userBranchViewOf, withBranchScope, withBranchView } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { mcpBase } from "@/server/mcp/base";
import { TOOLS, type ToolDef } from "@/server/mcp/tools";

import { sesAraclari } from "./araclar";
import { loadAsistanSesAyari } from "./ayar";
import { sesSinirlari, subeGorunumu, type AracDeps, type SesAracBaglami, type SesAraci, type SesKullanici } from "./kapi";

/*
 * Araç ucunun gerçek bağımlılıkları (kapı src/server/asistan-ses/kapi.ts). İstekte panel oturumu (çerez) yoktur:
 * kişi belirteçten gelir ve burada veritabanından yeniden okunur; şube kapsamı `withBranchScope` ile, kişinin şube
 * görünümü `withBranchView` ile verilir (Claude bağlantısı gibi, src/server/mcp/server.ts). Bugün özeti ve bekleyen
 * işler kişiyle okunur (todayFor, pendingFor); zilin satırları oturuma bağlı olduğu için bu kanalda okunmaz, yalnız
 * kişinin hatırlatıcıları gelir. Maaş ve kişisel ücret gitmez (src/lib/kisisel-ucret.ts; docs/ASISTAN-SES.md › Kişisel
 * ücret): odemeler `maasGizli` ile kalemi listeden ve toplamdan çıkarır, Bugün'ün Ödemeler satırında "gösterilmeyen
 * ödeme" (SGK "SGK ödemesi", tutarsız), bekleyen işlerde "Bu kanalda gösterilmeyen kalem"; kural personelin adlarını
 * (staff, etkin ve pasif, bütün şubeler) da tanır. Tek şubelik kapsamda şube görünümü bütün alanlarda şube kipindedir (`subeGorunumu`).
 */

const sinirlar = sesSinirlari();

async function kullanici(id: number): Promise<SesKullanici | null> {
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
 * Personelin adları (staff, etkin ve pasif): kişisel ücret kuralı adı geçen ödemeyi ve hatırlatıcıyı gizler. Bütün
 * şubelerin personeli okunur (kapsamdakinden geniş): şube görünümünde işletme geneli kalemler de listelenir ve öteki
 * şubenin kişisinin adını taşıyabilir; fazladan gizlenen kalem yalnız sesli yanıttan düşer
 */
async function personelAdlari(): Promise<string[]> {
  return (await getDb().select({ name: s.staff.name }).from(s.staff)).map((r) => r.name);
}

/** Kişinin araçları: okuyucular panel asistanınınkiler, yalnız Bugün ve bekleyen işler kişiyle (kişisel ücret gizli) */
function araclar(k: SesKullanici): SesAraci[] {
  const ben = { id: k.id, name: k.name, email: "", role: k.role, branchId: k.branchId };
  const kural = async () => kisiselUcretKurali(await personelAdlari());
  const list = sesAraclari(
    {
      ...assistantReads,
      today: async () => todayFor(ben, { kisiselUcret: await kural() }),
      pending: async () => pendingFor(ben, async () => [], { kisiselUcret: await kural() }),
    },
    TOOLS as unknown as readonly ToolDef[],
  );
  return list.map((t) =>
    t.name === "bekleyen_isler"
      ? { ...t, run: async (a: never, c: SesAracBaglami) => ({ ...(await t.run(a, c)), not: ZIL_YOK }) }
      : t,
  );
}

/** Bekleyen işler bu kanalda: zil oturuma bağlı */
const ZIL_YOK = "Zilin satırları (onaylar, ödemeler, uyarılar) bu kanalda okunmaz; yalnız kişinin geciken ve bugünkü hatırlatıcıları var. Ayrıntı için panelde Bugün ekranı.";

export const sesAracDeps: AracDeps = {
  env: process.env,
  ayar: loadAsistanSesAyari,
  kullanici,
  subeler: () => listBranches(),
  araclar,
  calistir: async ({ arac, args, kapsam, kullanici: k, base }) => {
    // Tek şubelik kapsamda bütün alanlar şube kipinde (kişinin "firma" tercihi okumayı "Tümü"ye açmaz); maaş gizli
    const prefs = subeGorunumu(await userBranchViewOf(k.id), kapsam);
    return withBranchView(prefs, () => withBranchScope(kapsam, () => arac.run(args as never, { base, now: new Date(), maasGizli: true, personelAdlari })));
  },
  gunluk: ({ kullanici: k, kanal, arac, donem, sube }) => runViaAsistanSes(kanal, () => logActivity({ id: k.id, name: k.name }, "Asistan okuması", `${arac} · ${donem}`, { branchId: sube })),
  base: (req) => mcpBase(req),
  now: () => Date.now(),
  ...sinirlar,
};
