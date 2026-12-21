import "server-only";

import { and, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";

import { assistantEnabled } from "@/lib/assistant/protocol";
import { QuestionError } from "@/lib/assistant/ask";
import { OP_INPUTS } from "@/lib/assistant/op-specs";
import type { OpCard, OpStatus } from "@/lib/assistant/ops";
import {
  ayniOneri,
  isOneriIslemi,
  ONERI_ACILAMADI,
  ONERI_GUNCEL_DEGIL,
  ONERI_ISLEMLERI,
  ONERI_KAYNAGI,
  ONERI_SINIRI,
  oneriAcilisi,
  oneriKimligi,
  oneriSecimi,
  onerisiz,
  type OneriKaydi,
  type OneriKimligi,
  type OneriSonucu,
} from "@/lib/assistant/oneri";
import { anaParaSubesi, kapsamKasalari, type BranchScope } from "@/lib/branches";
import { fiyatOnerisi, urunEtkisiOf, type Icgoru, type IcgoruOnerisi } from "@/lib/calc/icgoruler";
import { businessDate } from "@/lib/cash-report";
import { ToolInputError } from "@/lib/mcp/answers/common";
import { subeParasi } from "@/lib/para";
import { addDays } from "@/lib/reminders";
import { planOp } from "@/server/assistant-ops/plan";
import { listBranches } from "@/server/branches";
import { loadModel } from "@/server/data/dataset";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { getDb, schema as s, type DB } from "@/server/db";

/*
 * Asistanın öneri modu, sunucu tarafı (AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20; saf kurallar src/lib/assistant/oneri.ts).
 * Kişinin öneri kaydı `assistant_suggestions`'ta: gösterilen öneri o gün sayılır (günde en çok 3), kapatılan ya da kartında
 * Vazgeç'e basılan öneri 7 gün gelmez. Burada hiçbir eylem çağrılmaz ve içe aktarılmaz: kart `planOp`'la açılır (önizleme
 * salt okur, yalnız bekleyen plan satırı yazılır), yazım yalnız kartın Onayla'sında (src/server/actions/assistant-ops.ts).
 * Kayıt yalnız yöneticinin (öneriler İçgörüler kartında, kart yöneticinin işlemi); asistan kapalıysa (ASISTAN_KAPALI) öneri yok.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Öneri bu rolde ve kurulumda açık mı: yalnız yönetici, asistan açıkken */
const acik = (role: string) => role === "admin" && assistantEnabled();

/** Kişinin son 8 iş gününün öneri kaydı ve açılan kartların durumu (susturma 7 gün, sınır bugün) */
async function kayitlar(db: DB | Tx, userId: number, now: Date): Promise<OneriKaydi[]> {
  const since = addDays(businessDate(now), -(ONERI_SINIRI.susturGun + 1));
  const rows = await db
    .select({
      tool: s.assistantSuggestions.tool,
      subject: s.assistantSuggestions.subject,
      day: s.assistantSuggestions.day,
      dismissedAt: s.assistantSuggestions.dismissedAt,
      openedAt: s.assistantSuggestions.openedAt,
      opStatus: s.assistantOps.status,
    })
    .from(s.assistantSuggestions)
    .leftJoin(s.assistantOps, eq(s.assistantOps.id, s.assistantSuggestions.opId))
    .where(and(eq(s.assistantSuggestions.userId, userId), gte(s.assistantSuggestions.day, since)));
  return rows.map((r) => ({ islem: r.tool, konu: r.subject, gun: r.day, kapatildi: r.dismissedAt, acildi: r.openedAt, kartDurumu: (r.opStatus ?? null) as OpStatus | null }));
}

/** Kişinin öneri kaydı tek tek yazılır: sınır denetimi ile yazım aynı kilidin altında (iki sekme sınırı aşmasın) */
const kilit = (tx: Tx, userId: number) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assistant_suggestions:${userId}`}))`);

/** Bugünün satırı (yoksa açılır): gösterildi sayılır */
async function bugununSatiri(tx: Tx, userId: number, k: OneriKimligi, gun: string): Promise<void> {
  await tx.insert(s.assistantSuggestions).values({ userId, source: ONERI_KAYNAGI, tool: k.islem, subject: k.konu, day: gun }).onConflictDoNothing();
}

/**
 * İçgörüler kartında gösterilecek öneriler (src/app/panel/page.tsx): kaydı okur, susturulmuşu ve günün sınırını aşanı
 * çıkarır, bugün ilk kez gösterilenleri kayda yazar. Öneri yoksa veritabanına gidilmez. Okunamazsa (kayıt yazılamadı)
 * öneriler düşer, içgörüler kalır. Öneri olmayan alanlar değişmez
 */
export async function onerileriSec(me: { id: number; role: string }, items: readonly Icgoru[], now: Date = new Date()): Promise<Icgoru[]> {
  if (!items.some((x) => x.oneri)) return [...items];
  if (!acik(me.role)) return items.map(onerisiz);
  try {
    const gun = businessDate(now);
    return await getDb().transaction(async (tx) => {
      await kilit(tx, me.id);
      const secim = oneriSecimi(items, await kayitlar(tx, me.id, now), gun, now);
      for (const k of secim.yeni) await bugununSatiri(tx, me.id, k, gun);
      return secim.items;
    });
  } catch (e) {
    console.error("[asistan-onerisi] seçim", e);
    return items.map(onerisiz);
  }
}

/** Tarayıcıdan gelen öneri: yalnız sözleşmesi olan işlem ve onun girdisi (aracın zod şemasıyla; asistanın notu alınmaz) */
const oneriGirdisi = z.object({ islem: z.enum(ONERI_ISLEMLERI), girdi: z.record(z.string(), z.unknown()) }).passthrough();

type Cozulen = { islem: (typeof ONERI_ISLEMLERI)[number]; girdi: { urun: string; boy?: string; yeniFiyat: number }; k: OneriKimligi };

function coz(raw: unknown): Cozulen | null {
  const o = oneriGirdisi.safeParse(raw);
  if (!o.success || !isOneriIslemi(o.data.islem)) return null;
  const girdi = { ...o.data.girdi };
  delete girdi.not;
  const p = OP_INPUTS[o.data.islem].safeParse(girdi);
  if (!p.success) return null;
  return { islem: o.data.islem, girdi: p.data, k: oneriKimligi({ islem: o.data.islem, girdi: p.data }) };
}

/**
 * Motorun bugünkü önerisi, İçgörüler'in kurduğu yolla (src/server/data/icgoruler.ts modelOlgulariOf: şubenin modeli, zam
 * etkisi, urunEtkisiOf, fiyatOnerisi; hesap yok): kapsamdaki ana para birimli şubelerden birinin modeli bu ürün ve boy için
 * bugün AYNI tutarı öneriyorsa o taslak (metni ve dayanağı güncel fiyatla), değilse null. Sayfa açıkken fiyat ya da maliyet
 * değiştiyse ("böyle kalsın" denmiş, fiyat önerilenin üstüne çıkmış, motor başka tutar öneriyor) tarayıcının bayat taslağıyla
 * kart açılmaz
 */
async function motorunOnerisi(scope: BranchScope, o: Cozulen): Promise<IcgoruOnerisi | null> {
  for (const b of kapsamKasalari(scope, await listBranches(getDb())).filter(anaParaSubesi)) {
    const alerts = await loadPriceAlerts(await loadModel({ scope: b.id }));
    for (const i of alerts.impacts) {
      const t = fiyatOnerisi(urunEtkisiOf(i, true), subeParasi(b));
      if (!t) continue;
      if (ayniOneri(oneriKimligi(t), o.k) && Math.abs(t.girdi.yeniFiyat - o.girdi.yeniFiyat) < 0.005) return t;
    }
  }
  return null;
}

/**
 * "Kartı aç": öneriyi yeniden denetler (sözleşme ve girdi şeması, susturma, günün sınırı, motorun bugünkü önerisi), kartı
 * sözleşmenin kendi yoluyla açar (planOp; rol sözleşmeden, önizleme salt okur, para etkisi motorla; model çağrısı yok) ve
 * kayda kartın kimliğini yazar. Hiçbir şey yazılmaz: yalnız bekleyen plan satırı ve öneri kaydı. Motor bugün bu taslağı
 * önermiyorsa ONERI_GUNCEL_DEGIL; kart açılamıyorsa (fiyat zaten o, ürün bulunamadı) önizlemenin kendi metni döner. Sohbete
 * düşen metin motorun bugünkü taslağınındır (dönen `oneri`), tarayıcınınki değil
 */
export async function oneriyiAc(me: { id: number; role: string }, raw: unknown, ctx: { scope: BranchScope; now?: Date }): Promise<OneriSonucu> {
  if (!acik(me.role)) return { ok: false, message: "Asistanın önerilerini yalnız yönetici açar." };
  const o = coz(raw);
  if (!o) return { ok: false, message: ONERI_ACILAMADI };
  const now = ctx.now ?? new Date();
  const gun = businessDate(now);
  const db = getDb();
  const ret = await db.transaction(async (tx) => {
    await kilit(tx, me.id);
    const neden = oneriAcilisi(await kayitlar(tx, me.id, now), o.k, gun, now);
    if (!neden) await bugununSatiri(tx, me.id, o.k, gun);
    return neden;
  });
  if (ret) return { ok: false, message: ret };
  let guncel: IcgoruOnerisi | null;
  try {
    guncel = await motorunOnerisi(ctx.scope, o);
  } catch (e) {
    console.error("[asistan-onerisi] motor", e);
    return { ok: false, message: ONERI_ACILAMADI };
  }
  if (!guncel) return { ok: false, message: ONERI_GUNCEL_DEGIL };
  let card: OpCard;
  try {
    card = await planOp({ id: me.id, role: "admin" }, guncel.islem, guncel.girdi, { scope: ctx.scope, now, oneri: true });
  } catch (e) {
    if (e instanceof QuestionError || e instanceof ToolInputError) return { ok: false, message: e.message };
    console.error("[asistan-onerisi] kart", e);
    return { ok: false, message: ONERI_ACILAMADI };
  }
  await db
    .update(s.assistantSuggestions)
    .set({ opId: card.id, openedAt: now })
    .where(and(eq(s.assistantSuggestions.userId, me.id), eq(s.assistantSuggestions.tool, o.k.islem), eq(s.assistantSuggestions.subject, o.k.konu), eq(s.assistantSuggestions.day, gun)));
  return { ok: true, card, oneri: guncel };
}

/** "Kapat": öneri 7 gün gelmez (bugünün satırına yazılır; satır yoksa açılır). Hiçbir kayıt değişmez */
export async function oneriyiKapat(me: { id: number; role: string }, raw: unknown, now: Date = new Date()): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!acik(me.role)) return { ok: false, message: "Asistanın önerilerini yalnız yönetici kapatır." };
  const o = coz(raw);
  if (!o) return { ok: false, message: "Öneri kapatılamadı; yeniden deneyin." };
  const gun = businessDate(now);
  await getDb()
    .insert(s.assistantSuggestions)
    .values({ userId: me.id, source: ONERI_KAYNAGI, tool: o.k.islem, subject: o.k.konu, day: gun, dismissedAt: now })
    .onConflictDoUpdate({ target: [s.assistantSuggestions.userId, s.assistantSuggestions.tool, s.assistantSuggestions.subject, s.assistantSuggestions.day], set: { dismissedAt: now } });
  return { ok: true };
}
