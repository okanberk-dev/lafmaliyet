import "server-only";

import { and, eq } from "drizzle-orm";

import { sesBekleyenIsler, sesKurali, type SesIzinleri } from "@/lib/kisisel-ucret";
import { todayTR } from "@/lib/reminders";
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
 * kişinin hatırlatıcıları gelir. Bu kanal İZİN LİSTESİYLE okur (src/lib/kisisel-ucret.ts; docs/ASISTAN-SES.md › Kişisel
 * ücret): araçlara `sesKanali` verilir, Bugün'ün Ödemeler satırı yalnız izinli kalemleri adıyla verir, bekleyen işler
 * yalnız sayı ve saat. Tek şubelik kapsamda şube görünümü bütün alanlarda şube kipindedir (`subeGorunumu`).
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
 * İzin listesinin okudukları: personelin adları (staff, etkin ve pasif, bütün şubeler; tedarikçi adı personelin tam adıysa,
 * hatırlatıcının ham başlığı ya da notu personelin tam adını içeriyorsa gizlenir), Paraşüt'ten gelen ödenmemiş faturaların
 * kimlikleri (yalnız bunlar adı ve tutarıyla görünür) ve etkin hatırlatıcıların kaydı (kayıtlı tür, ham başlık, not):
 * ödeme listesindeki başlık "Tümü"de şubeyle birleşik olduğundan kural kaydın kendisine bakar
 */
async function sesIzinleri(): Promise<SesIzinleri> {
  const db = getDb();
  const [staff, invoices, reminders] = await Promise.all([
    db.select({ name: s.staff.name }).from(s.staff),
    db
      .select({ id: s.invoices.id })
      .from(s.invoices)
      .where(and(eq(s.invoices.unpaid, true), eq(s.invoices.source, "parasut"))),
    db.select({ id: s.reminders.id, kind: s.reminders.kind, title: s.reminders.title, note: s.reminders.note }).from(s.reminders).where(eq(s.reminders.active, true)),
  ]);
  return {
    personelAdlari: staff.map((r) => r.name),
    parasutFaturalari: new Set(invoices.map((r) => r.id)),
    hatirlaticilar: new Map(reminders.map(({ id, ...h }) => [id, h])),
  };
}

/** Kişinin araçları: okuyucular panel asistanınınkiler, yalnız Bugün ve bekleyen işler kişiyle ve izin listesiyle */
function araclar(k: SesKullanici): SesAraci[] {
  const ben = { id: k.id, name: k.name, email: "", role: k.role, branchId: k.branchId };
  const list = sesAraclari(
    {
      ...assistantReads,
      today: async () => todayFor(ben, { ses: sesKurali(await sesIzinleri()) }),
      pending: async () => pendingFor(ben, async () => []),
    },
    TOOLS as unknown as readonly ToolDef[],
  );
  return list.map((t) =>
    t.name === "bekleyen_isler"
      ? {
          ...t,
          run: async (a: never, c: SesAracBaglami) => {
            const out = (await t.run(a, c)) as unknown as Parameters<typeof sesBekleyenIsler>[0];
            return { ...sesBekleyenIsler(out, todayTR(c.now)), not: ZIL_YOK };
          },
        }
      : t,
  );
}

/** Bekleyen işler bu kanalda: zil oturuma bağlı; hatırlatıcıların başlığı verilmez */
const ZIL_YOK =
  "Zilin satırları (onaylar, ödemeler, uyarılar) bu kanalda okunmaz; kişinin geciken ve bugünkü hatırlatıcıları yalnız sayı ve saat olarak (başlıkları panelde Bugün ekranında).";

export const sesAracDeps: AracDeps = {
  env: process.env,
  ayar: loadAsistanSesAyari,
  kullanici,
  subeler: () => listBranches(),
  araclar,
  calistir: async ({ arac, args, kapsam, kullanici: k, base }) => {
    // Tek şubelik kapsamda bütün alanlar şube kipinde (kişinin "firma" tercihi okumayı "Tümü"ye açmaz); izin listesi
    const prefs = subeGorunumu(await userBranchViewOf(k.id), kapsam);
    return withBranchView(prefs, () => withBranchScope(kapsam, () => arac.run(args as never, { base, now: new Date(), sesKanali: sesIzinleri })));
  },
  gunluk: ({ kullanici: k, kanal, arac, donem, sube }) => runViaAsistanSes(kanal, () => logActivity({ id: k.id, name: k.name }, "Asistan okuması", `${arac} · ${donem}`, { branchId: sube })),
  base: (req) => mcpBase(req),
  now: () => Date.now(),
  ...sinirlar,
};
