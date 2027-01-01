import "server-only";

// yönetici-kapsamı: kapali dosya: kalıcı izin şubelerle sınırlı yöneticiye kapalı (K12); yazılı asistanın açılması onu açmaz

import { eq } from "drizzle-orm";

import { needsTwoFactorSetup } from "@/lib/admin-security";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { DegisiklikYokReddi, HaftaKopyaReddi, kisiyeRet, QuestionError } from "@/lib/assistant/ask";
import { errorTag } from "@/lib/assistant/error-tag";
import {
  isProductTool,
  standingBreach,
  standingDue,
  standingEnd,
  standingInput,
  standingLabel,
  standingRunOf,
  standingTemplateOf,
  type StandingCloseReason,
  type StandingReason,
  type StandingRun,
  type StandingRunStatus,
  type StandingTool,
  type UrunKalibi,
  type YalinNeden,
} from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import { OP_INPUTS } from "@/lib/assistant/op-specs";
import { isOpStatus, type OpCard, type OpCardState } from "@/lib/assistant/ops";
import { stepRecords } from "@/lib/assistant/plan-card";
import { ALL_BRANCHES, type BranchRow, tillBranches } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { ToolInputError } from "@/lib/mcp/answers/common";
import { subeParasi } from "@/lib/para";
import { todayTR } from "@/lib/reminders";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { izinDuragi } from "@/server/asistan-acik";
import { confirmOp, readOp } from "@/server/assistant-ops/confirm";
import { kaliciIzinleYapilirMi } from "@/server/assistant-ops/izin-kapisi";
import { planOp } from "@/server/assistant-ops/plan";
import { cancelPlan, failPending, getPlan } from "@/server/assistant-ops/store";
import { kisiDeposu } from "@/server/auth/istek-tutucusu";
import { withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { soldOutNoteFor } from "@/server/data/menu-status";
import { getDb, schema as s } from "@/server/db";
import { iletiDiliOf } from "@/server/dil";
import { kaliciIzinAdina, siteYazimiBelirsizMi } from "@/server/kalici-izin-baglami";

import { bekleyenKartlar, buHaftaEksik, claimStanding, closeStanding, haftayaYazdi, kaleminUrunu, markStandingLate, openStanding, saveStandingRun, standingActive, type StandingRow } from "./kalici-izin-kayit";

/*
 * Kalıcı iznin sabah işi (docs/ASISTAN-ISLEMLER.md § 1.24; tasarım docs/planlar/asistan-2.md § 4.9). cron/gunluk her sabah
 * çağırır. İzin tablosu boş başlar: asıl yönetici Ayarlar'da izin vermedikçe burada hiçbir şey yazılmaz.
 *
 * Her açık izin için sırayla:
 * 1. Kapanış: süresi (en çok 90 gün) dolan, veren hesabı kapanan ya da artık asıl yönetici olmayan, parolası değişen ya da
 *    oturumları kapatılan, şubesi kapanan, kalıbı bozuk izin kapanır (günü gelmese de). Kapanış zile düşer.
 * 2. Gün: haftanın günü seçili değilse, bugün çalıştıysa ya da vardiya izni bu hedef haftaya zaten yazdıysa geçilir (iz
 *    bırakmaz); "gelecek hafta" izni, aynı şubenin "bu hafta" izni bu sabah haftayı tamamlayamadıysa da. O sabahki menü eşitlemesi hata verdiyse "satışa aç" üstlenilmez, nedeni yazılır. Çalıştırma tek koşullu UPDATE ile üstlenilir: aynı izin
 *    aynı gün iki kez çalışmaz (iki örnek, gün içindeki telafi). Üstlenirken "yarıda kesildi" yazılır; sonuç üzerine yazılır.
 * 3. Kuru çalıştırma: kalıbın bugünkü girdisiyle sohbetin kart yolu (planOp: rol, şema, önizleme; yalnız bekleyen plan satırı).
 * 4. Sınır: değişecek kayıt ya da para etkisi iznin sınırını aşarsa, etki bilinmiyorsa ya da ürünü bir yönetici kapalı tutuyorsa
 *    YAZILMAZ: kart 24 saat onay bekler (zil, Ayarlar › Kartı aç).
 * 5. Uygulama: kartın onay yolu (confirmOp; soru aşaması yok, onay iznin kendisidir): tek kullanımlık tüketim, yeniden
 *    ayrıştırma, bayatlık, asıl eylem kendi yetki, şube, kapalı ay denetimleriyle, ardından doğrulama. İş izni verenin adına
 *    çalışır (kaliciIzinAdina) ve işlem geçmişine "asistan aracılığıyla · kalıcı izin #…" düşer. Geri al 24 saat.
 *
 * Asistan kapalıyken (ASISTAN_KAPALI=1, Ayarlar'ın genel kapatması ya da Asistan kartının anahtarı) ve deneme modunda adım hiçbir
 * şey yapmaz. Bir iznin hatası ötekileri ve sabah işinin geri kalanını durdurmaz. Süre yetmediği için başlanamayan izin de iz bırakır.
 */

export interface StandingSummary {
  /** Bugün üstlenilen izin */
  ran: number;
  applied: number;
  cards: number;
  /** Yapılacak bir şey yoktu */
  idle: number;
  /** Yapılamadı ya da sonucu belirsiz */
  failed: number;
  closed: number;
  /** Günü gelmişti ama süre yetmediği için başlanamadı */
  skipped: number;
  /** Beklenmeyen hatayla (ör. veritabanı) denetlenemedi: sonucu yazılamamış olabilir */
  errors: number;
}

interface Owner {
  id: number;
  name: string;
  email: string;
  role: string;
  active: boolean;
  sessionVersion: number;
  totpEnabled: boolean;
}

async function ownerOf(userId: number): Promise<Owner | null> {
  const [u] = await getDb()
    .select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role, active: s.users.active, sessionVersion: s.users.sessionVersion, totpEnabled: s.users.totpEnabled })
    .from(s.users)
    .where(eq(s.users.id, userId))
    .limit(1);
  return u ?? null;
}

/** İzin kapanmalı mı: nedeni ya da null. `tills`: etkin fiziksel şubelerin kimlikleri */
export function closeReasonOf(
  row: Pick<StandingRow, "tool" | "template" | "branch" | "createdAt" | "expiresAt" | "sessionVersion">,
  owner: Pick<Owner, "active" | "role" | "email" | "sessionVersion"> | null,
  now: Date,
  tills: ReadonlySet<string>,
): StandingCloseReason | null {
  if (standingEnd(row).getTime() <= now.getTime()) return "sure";
  if (!owner?.active) return "hesap";
  if (owner.role !== "admin") return "rol";
  if (!isAnaAdmin(owner)) return "asil";
  if (owner.sessionVersion !== row.sessionVersion) return "oturum";
  if (!kaliciIzinleYapilirMi(row.tool) || !standingTemplateOf(row.tool, row.template).ok) return "kalip";
  if (row.branch && !tills.has(row.branch)) return "sube";
  return null;
}

type Sonuc = { neden: StandingReason } | { message: string };
const run = (day: string, now: Date, status: StandingRunStatus, sonuc: Sonuc, opId?: string): StandingRun => ({ day, at: now.toISOString(), status, ...sonuc, ...(opId ? { opId } : {}) });
const neden = (kod: YalinNeden): Sonuc => ({ neden: { kod } });
const ileti = (v: string): Sonuc => ({ message: v.slice(0, 300) });

/** Kart açılamamasının kişiye metni: modele yazılmış metin (araç adı, "Kullanıcıya sor") gösterilmez */
function acilamadi(e: ToolInputError, dil: Dil): Sonuc {
  const text = kisiyeRet(e, dil, izinMetin(dil).neden.acilamadi);
  return text && !/\b[a-z]+_[a-z_]+\b|[Kk]ullanıcı/.test(text) ? ileti(text) : neden("acilamadi");
}

/** Next'in yönlendirmesi (redirect(): ileti "NEXT_REDIRECT", özet "NEXT_REDIRECT;…"): eylemin kapısı yazmadan durdu */
const isRedirect = (e: unknown): boolean => e instanceof Error && (e.message === "NEXT_REDIRECT" || String((e as { digest?: unknown }).digest ?? "").startsWith("NEXT_REDIRECT"));

/**
 * "Satışa aç" izni yalnız önceki günden kalan "Tükendi"yi açar. Yöneticinin "Kapalı tut"u ve sitede kapatılan kalem (kartın
 * kaydı yok) ile bugün Tükendi yapılan ürün (iş gün içinde telafi edilirse personelin bugünkü kararı) onaya kalır
 */
async function acmaEngeli(tool: StandingTool, kalem: string, now: Date): Promise<StandingReason | null> {
  if (tool !== "urun_satisa_ac") return null;
  const kayit = await soldOutNoteFor(kalem);
  if (!kayit) return { kod: "elleKapali" };
  return businessDate(new Date(kayit.at)) >= businessDate(now) ? { kod: "bugunTukendi" } : null;
}

/** Bir iznin bugünkü çalıştırması (izni verenin adına); hiçbir koşulda fırlatmaz */
async function runOne(row: StandingRow, owner: Owner, branch: BranchRow | null, day: string, now: Date): Promise<StandingRun> {
  const son = (status: StandingRunStatus, sonuc: Sonuc, opId?: string) => run(day, now, status, sonuc, opId);
  let opId: string | undefined;
  let yaziliyor = false;
  try {
    const tool = row.tool as StandingTool;
    const tpl = standingTemplateOf(tool, row.template);
    if (!tpl.ok) return son("yapilamadi", neden("kalip"));
    const dil = await iletiDiliOf(owner.id);
    let template = tpl.value;
    const kalem = isProductTool(tool) ? (template as UrunKalibi).kalem : null;
    if (kalem) {
      // İzin kaleme bağlı: ürünün bugünkü adıyla sorulur, açılan kartın kalemi aşağıda yeniden denetlenir
      const urun = await kaleminUrunu(kalem);
      if (!urun) return son("yapilamadi", neden("urunYok"));
      template = { kalem, urun };
    }
    const input = standingInput(tool, template, day);
    // dil-sabit: girdinin şeması
    if (!OP_INPUTS[tool].safeParse(input).success) return son("yapilamadi", neden("kalip"));
    const scope = row.branch ?? ALL_BRANCHES;
    const me = { id: owner.id, name: owner.name, role: "admin" as const };
    return await kaliciIzinAdina({ userId: owner.id, standingId: row.id, sessionVersion: row.sessionVersion }, () =>
      withBranchScope(scope, async () => {
        let card: OpCard;
        try {
          card = await planOp(me, tool, input, { scope, now, standing: { id: row.id }, dil });
        } catch (e) {
          // Kart açılmadı: hiçbir şey yazılmadı
          if (e instanceof QuestionError) return son("yapilamadi", neden("soru"));
          if (e instanceof HaftaKopyaReddi) return son("yapilamadi", { neden: e.neden });
          // Ürün zaten istenen hâlinde (kişinin dilinde, türüyle tanınır) ya da haftada boş hücre yok (modelin metni, her dilde Türkçe)
          // dil-sabit: önizlemenin model metni her dilde Türkçedir
          if (e instanceof ToolInputError) return e instanceof DegisiklikYokReddi || /değişiklik yok/.test(e.message) ? son("degisiklik-yok", neden("degisiklikYok")) : son("yapilamadi", acilamadi(e, dil));
          throw e;
        }
        opId = card.id;
        // Yarıda kesilirse "Kartı aç" bu kartı bulsun (yazılamazsa üstlenirken yazılan sonuç kalır; iş sürer)
        await saveStandingRun(row.id, son("belirsiz", neden("yarida"), opId)).catch((e: unknown) => console.error("[kalıcı izin] ara sonuç", row.id, errorTag(e)));
        try {
          for (const eski of await bekleyenKartlar(row, day, opId, now)) await cancelPlan(eski, owner.id);
        } catch (e) {
          console.error("[kalıcı izin] eski kart", row.id, errorTag(e));
        }
        const plan = await getPlan(opId, owner.id);
        const stored = (plan?.preview ?? {}) as { args?: { siteMenuId?: unknown }; before?: unknown };
        if (kalem && stored.args?.siteMenuId !== kalem) {
          await failPending(opId, owner.id, izinMetin(dil).neden.soru);
          return son("yapilamadi", neden("soru"));
        }
        const engel = (kalem ? await acmaEngeli(tool, kalem, now) : null) ?? standingBreach(row, plan ? stepRecords(tool, stored.args, stored.before) : null, card.money ?? [], !branch || !yabanciParada(subeParasi(branch).birim));
        if (engel) return son("kart", { neden: engel }, opId);
        // Yazımın hemen öncesi: izin ya da asistan bu sırada kapatıldıysa kart da kapanır
        if (!(await standingActive(row.id)) || (await izinDuragi())) {
          await failPending(opId, owner.id, izinMetin(dil).neden.durduruldu);
          return son("yapilamadi", neden("durduruldu"), opId);
        }
        yaziliyor = true;
        const out = await confirmOp(me, opId, now, [], dil);
        if (out.status === "done") return son(out.verify === "mismatch" || out.verify === "unread" ? "belirsiz" : "yapildi", ileti(out.message), opId);
        return son(out.status === "unknown" ? "belirsiz" : "yapilamadi", siteYazimiBelirsizMi() ? neden("siteBelirsiz") : ileti(out.message), opId);
      }),
    );
  } catch (e) {
    if (isRedirect(e)) return son("yapilamadi", neden("yetki"), opId);
    console.error("[kalıcı izin] çalıştırma", row.id, errorTag(e));
    return yaziliyor ? son("belirsiz", neden("hata"), opId) : son("yapilamadi", neden("acilamadi"), opId);
  }
}

/** Bir iznin sabahki sırası: kapanış, gün, üstlenme, çalıştırma */
async function sirasi(row: StandingRow, branches: readonly BranchRow[], day: string, now: Date, summary: StandingSummary, menuHatasi: boolean): Promise<void> {
  const owner = await ownerOf(row.userId);
  const reason = closeReasonOf(row, owner, now, new Set(tillBranches(branches).map((b) => b.id)));
  if (reason) {
    if (await closeStanding(row.id, reason, null, now, run(day, now, "kapandi", { neden: { kod: "kapandi", kapanis: reason } }, standingRunOf(row.lastRun)?.opId))) summary.closed++;
    return;
  }
  if (!owner || !standingDue(row, day) || (await haftayaYazdi(row, day, now)) || (await buHaftaEksik(row, day, now))) return;
  // Panelin kopyası eski: yöneticinin sitede kapattığı ürün hâlâ "personelin Tükendi'si" görünebilir
  if (menuHatasi && row.tool === "urun_satisa_ac") {
    summary.failed += await markStandingLate([row.id], day, run(day, now, "yapilamadi", neden("menuOkunamadi")));
    return;
  }
  const claimed = await claimStanding(row.id, day, run(day, now, "belirsiz", neden("yarida")));
  if (!claimed) return;
  summary.ran++;
  // İki adımlıyı kurmamış yönetici (zorunluluk açıkken) paneli kullanamaz; izni de çalışmaz (burada kapanmaz; kurmak oturum sürümünü
  // artırır, izin sonraki sabah "oturum" nedeniyle kapanır: kişi yeniden verir)
  const r = needsTwoFactorSetup(owner) ? run(day, now, "yapilamadi", neden("ikiAdim")) : await runOne(claimed, owner, branches.find((b) => b.id === claimed.branch) ?? null, day, now);
  await saveStandingRun(row.id, r);
  if (r.status === "yapildi") summary.applied++;
  else if (r.status === "kart") summary.cards++;
  else if (r.status === "degisiklik-yok") summary.idle++;
  else summary.failed++;
}

/**
 * Sabah işinin adımı: bugünün (İstanbul takvim günü) izinleri, sırayla. `deadline` (Date.now ölçeğinde) geçince yeni izne
 * başlanmaz (başlamış olan biter): günü gelmiş kalanlar "yapılamadı: süre yetmedi" olur, sayısı `skipped`. `menuHatasi`: o
 * sabahki menü eşitlemesi hata verdi; "satışa aç" izinleri çalışmaz (gün üstlenilmez, telafi yeniden dener)
 */
export async function runStandingPermissions(now: Date = new Date(), opts: { deadline?: number; menuHatasi?: boolean } = {}): Promise<StandingSummary> {
  const day = todayTR(now);
  const summary: StandingSummary = { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0, errors: 0 };
  // İzin yoksa tek okuma: ayara bile bakılmaz
  const rows = await openStanding(day);
  if (!rows.length || (await izinDuragi())) return summary;
  const branches = await listBranches();
  for (const [i, row] of rows.entries()) {
    if (opts.deadline !== undefined && Date.now() > opts.deadline) {
      try {
        const late: number[] = [];
        // Haftasını yazmış ya da kartı hâlâ açılabilen izin süre yetse de çalışmazdı: sonucu ve "Kartı aç"ı ezilmez
        for (const r of rows.slice(i)) if (standingDue(r, day) && !(await haftayaYazdi(r, day, now, 0))) late.push(r.id);
        summary.skipped += late.length;
        await markStandingLate(late, day, run(day, now, "yapilamadi", neden("sure")));
      } catch (e) {
        console.error("[kalıcı izin] süre", errorTag(e));
        summary.errors++;
      }
      break;
    }
    try {
      // Her izin kendi tutucusuyla: oturum, şube süzgeci ve dil önceki iznin kişisinden kalmaz
      await kisiDeposu.run({}, () => sirasi(row, branches, day, now, summary, opts.menuHatasi === true));
    } catch (e) {
      console.error("[kalıcı izin]", row.id, errorTag(e));
      summary.errors++;
    }
  }
  return summary;
}

/**
 * Ayarlar'daki "Kartı aç" (yalnız izni veren): son çalıştırmanın kartı ve bugünkü durumu (readOp: salt okur). Kart sohbete
 * düşer; Onayla, Vazgeç ve Geri al kartın kendi düğmeleridir, burada hiçbir şey yazılmaz
 */
export async function standingCardFor(me: { id: number; name: string }, standingId: number, now: Date = new Date(), dil: Dil = "tr"): Promise<{ ok: true; label: string; state: OpCardState } | { ok: false; error: string }> {
  const ret = izinMetin.tr.ret;
  const [row] = await getDb().select().from(s.assistantStanding).where(eq(s.assistantStanding.id, standingId)).limit(1);
  if (!row || row.userId !== me.id) return { ok: false, error: ret.baskasinin };
  const opId = standingRunOf(row.lastRun)?.opId;
  const plan = opId ? await getPlan(opId, me.id) : null;
  const stored = ((plan?.preview ?? {}) as { card?: Omit<OpCard, "id" | "tool" | "expiresAt" | "note"> }).card;
  if (!opId || !plan || !stored) return { ok: false, error: ret.kartYok };
  const card: OpCard = { ...stored, id: plan.id, tool: plan.tool, note: null, expiresAt: plan.expiresAt.toISOString() };
  const out = await readOp({ id: me.id, name: me.name, role: "admin" }, opId, now, dil);
  const current = out.current;
  if (!current || !isOpStatus(current.status)) return { ok: false, error: ret.kartYok };
  const state: OpCardState = {
    card,
    status: current.status,
    ...(current.status === "pending" ? {} : { message: out.message }),
    undoUntil: current.undoUntil,
    ...(current.status === "done" && current.verify ? { verify: current.verify } : {}),
  };
  return { ok: true, label: standingLabel(row.tool, dil), state };
}
