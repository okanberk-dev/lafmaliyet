import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { anaParaSubesi, kapsamIcerir, type BranchRow } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { anahtarUyarilari, uyariGovdesi } from "@/lib/asilpos/anahtar-uyumu";
import { dagitilanBaglantilar } from "@/lib/asilpos/baglanti-dagitim";
import { asilposSettingsHref } from "@/lib/asilpos/kart-yolu";
import { rejectionBells, type RejectionBell } from "@/lib/asilpos/status";
import { magazaDiliCoz, VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { gunSonuRetSatirlari } from "@/lib/perakende/magaza-bildirim";
import { LEGACY_POS_BRANCH_ID } from "@/lib/pos/tills";
import { addDays, todayTR } from "@/lib/reminders";
import { isTuruOf } from "@/lib/sube-tipi";
import { zilGunu } from "@/lib/zil-metin";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { getDb, schema as s, type DB } from "@/server/db";
import { kendiAnahtarliSubeler, readAnahtarUyumu } from "@/server/asilpos/anahtar-uyumu";
import { readAsilposState } from "@/server/asilpos/status";
import { currentBranches, currentBranchScope } from "@/server/branch-scope";
import { loadPosTills } from "@/server/pos/tills";

/*
 * AsilPOS'un reddedilen gün sonunun zil satırı (yalnız yönetici; docs/ASILPOS.md › Durum ve onarım). Ret `POST /api/pos/gun`
 * sonucunda integration_state'in durum satırına güne göre yazılır (src/server/asilpos/status.ts noteDayRejection); bu modül onu
 * okur, ayrı kayıt tutmaz. Kurallar saf modülde (src/lib/asilpos/status.ts rejectionBells). Önceden ret yalnız Ayarlar ›
 * AsilPOS kartında görünüyordu, e-posta da gitmiyordu: yönetici günün gelmediğini fark etmeyebilirdi. Ayrıca Uzaktan'ın ya
 * da sitenin panelin dağıttığı kasa anahtarını reddettiğinin satırı (asilposAnahtarBell; anahtar değişimi, 27 Kasım 2026).
 */

/**
 * Zilin Sistem başlığında "Marina gün sonu alınamadı: <neden>" (toplayıcı src/server/actions/notifications.ts yönetici
 * dalında çağırır), şubenin AsilPOS kartına götürür (asilposSettingsHref: Türk lirasında Ayarlar, öbüründe şubenin sayfası). Çok şube: her açık AsilPOS kasası kendi satırlarıyla, başlıkta şubenin
 * adı; şube seçiliyken yalnız o şubenin kasası (`scope`; verilmezse seçicinin seçimi). Birden çok kasada Marina dışındaki
 * satırların kimliği şubeyi taşır (aynı günün iki reddi ayrı satır). Açık ret yoksa kasa başına tek sorgu (durum satırı)
 */
export async function asilposRejectionBell(db: DB = getDb(), now = new Date(), scope?: string, dil: Dil = VARSAYILAN_DIL): Promise<PanelNotification[]> {
  const [{ active, switchDays }, sel] = await Promise.all([loadPosTills(db), scope !== undefined ? Promise.resolve(scope) : currentBranchScope()]);
  const tills = active.filter((id) => kapsamIcerir(sel, id));
  const out = await Promise.all(tills.map((id) => tillRejectionBell(db, id, switchDays[id] ?? null, now, active.length > 1, dil)));
  return out.flat();
}

/** Satırın günü: bugün, dün ya da tarih */
function dayLabel(at: string, now: Date, dil: Dil): string {
  const today = todayTR(now);
  return zilGunu(todayTR(new Date(at)), today, addDays(today, -1), dil);
}

/**
 * Zilin Sistem başlığında Uzaktan'ın ya da sitenin anahtar uyarısı (yalnız yönetici; docs/ASILPOS.md › Anahtar değişimi):
 * son sınamada panelin dağıttığı anahtarı reddeden (401) ya da anahtarı olmayan (503) uç, ne yapılacağıyla. Kasa yeni
 * değeri uyguladıysa kırmızı ("Uzaktan'daki anahtar eski"), gün kapanmasını bekliyorsa turuncu ("Uzaktan yeni anahtarı
 * kabul etmiyor"). Ayrı kayıt yok: sınamanın sonucundan türer (src/lib/asilpos/anahtar-uyumu.ts anahtarUyarilari), sınama
 * geçince ya da değerler değişince satır kalkar. Kimlik uç, durum, ton ve değerlerin sürümünden: yeni bir değişimin ya da
 * kırmızıya dönen uyarının satırı yeniden okunmamış olur. Anahtarlar şubeye göre değişmez: şube seçimine bakılmaz. Ayarlar ›
 * AsilPOS'a, ilk AsilPOS kasasının şubesi seçili götürür (başka şube seçiliyken kart "kullanılmıyor" der)
 */
export async function asilposAnahtarBell(db: DB = getDb(), now = new Date(), env: Record<string, string | undefined> = process.env, dil: Dil = VARSAYILAN_DIL): Promise<PanelNotification[]> {
  const { surum } = dagitilanBaglantilar(env);
  if (!surum) return [];
  const state = await readAnahtarUyumu(db);
  if (!anahtarUyarilari({ state, surum, now, env }).length) return [];
  const uyarilar = anahtarUyarilari({ state, surum, now, env, kendiAnahtarli: (await kendiAnahtarliSubeler(db)).map((b) => b.name), dil });
  const { active } = await loadPosTills(db);
  const href = asilposSettingsHref(active[0] ?? LEGACY_POS_BRANCH_ID);
  return uyarilar.map((u) => ({
    id: `asilpos-anahtar-${u.hedef}-${u.durum}-${u.kind}-${surum.slice(0, 8)}`,
    kind: u.kind,
    title: u.title,
    body: uyariGovdesi(u),
    timeLabel: dayLabel(u.at, now, dil),
    unread: true,
    href,
    group: "sistem",
  }));
}

async function tillRejectionBell(db: DB, branchId: string, switchDay: string | null, now: Date, many: boolean, dil: Dil): Promise<PanelNotification[]> {
  const { rows, branch } = await acikRetler(db, branchId, switchDay, now, dil);
  const satirlar: PanelNotification[] = rows.map((r) => ({
    // Eski kurulumun şubesinin kimliği değişmez (okundu işaretleri kalsın)
    id: many && branchId !== LEGACY_POS_BRANCH_ID ? `${r.id}-${branchId}` : r.id,
    kind: "danger",
    title: r.title,
    body: r.body,
    timeLabel: dayLabel(r.at, now, dil),
    unread: true,
    href: asilposSettingsHref(branchId),
    group: "sistem",
  }));
  // Para birimi Türk lirası olmayan şubede Ayarlar kapalı: kart şubenin kendi sayfasında
  return branch && !anaParaSubesi(branch) ? satirlar.map((r) => ({ ...r, href: asilposSettingsHref(branch) })) : satirlar;
}

/** Kasanın zile düşen açık retleri (rejectionBells) ve şubenin satırı; ret yoksa tek sorgu (durum satırı) */
async function acikRetler(db: DB, branchId: string, switchDay: string | null, now: Date, dil: Dil = VARSAYILAN_DIL): Promise<{ rows: RejectionBell[]; branch: Pick<BranchRow, "id" | "name" | "currency"> | null }> {
  const state = await readAsilposState(db, branchId);
  const dates = Object.keys(state.rejections);
  if (!dates.length) return { rows: [], branch: null };
  const [days, [branch]] = await Promise.all([
    db
      .select({ date: s.posDayReports.date, receivedAt: s.posDayReports.receivedAt })
      .from(s.posDayReports)
      .where(and(inArray(s.posDayReports.date, dates), eq(s.posDayReports.branchId, branchId))),
    db.select({ id: s.branches.id, name: s.branches.name, currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1),
  ]);
  const rows = rejectionBells({
    rejections: state.rejections,
    switchDay,
    received: Object.fromEntries(days.map((d) => [d.date, d.receivedAt.toISOString()])),
    branchName: branch?.name ?? branchId,
    today: businessDate(now),
    now,
    subeSayfasinda: branch ? !anaParaSubesi(branch) : false,
    dil,
  });
  return { rows, branch: branch ?? null };
}

/**
 * Mağaza müdürünün zilinde "Kasanın gün sonu panele yazılamadı": ayrıntı ve çözüm yok (onlar yöneticinin satırında),
 * kime haber vereceği ve satışın sürdüğü yazar; kendi dilinde, seçmemişse şubenin dilinde. Kafe müdüründe satır da
 * sorgu da yok (kütük isteğin belleğinden). Kütük okunamazsa satır atlanır: kafe müdürüne "yüklenemedi" düşmesin
 */
export async function mudurRetBell(user: Pick<CurrentUser, "role" | "branchId" | "locale">, db: DB = getDb(), now = new Date(), kutukOku: () => Promise<BranchRow[]> = currentBranches): Promise<PanelNotification[]> {
  // yönetici-kapsamı: muaf müdürün kendi şubesi, şubesizde satır yok
  if (user.role !== "manager" || !user.branchId) return [];
  let sube: BranchRow | undefined;
  try {
    sube = (await kutukOku()).find((b) => b.id === user.branchId);
  } catch (e) {
    console.error("Zil: şube kütüğü okunamadı, gün sonu reddi satırı atlandı", e);
    return [];
  }
  if (!sube?.active || isTuruOf(sube.businessType) !== "perakende") return [];
  const { active, switchDays } = await loadPosTills(db);
  if (!active.includes(sube.id)) return [];
  const dil = magazaDiliCoz(user, sube.locale);
  const { rows } = await acikRetler(db, sube.id, switchDays[sube.id] ?? null, now, dil);
  return gunSonuRetSatirlari(rows, dil);
}
