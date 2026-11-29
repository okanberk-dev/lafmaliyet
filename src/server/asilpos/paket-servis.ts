import "server-only";

import { createHash } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import { PAKET_SERVIS_PLATFORMLARI, paketServisDegeri, paketServisPlatformu, type PaketServisPlatformId } from "@/lib/asilpos/paket-servis";
import { currentVia } from "@/server/activity-via";
import { getDb, schema as s, type DB } from "@/server/db";
import { open, seal } from "@/server/secret-box";
import { UserError } from "@/server/user-error";

/*
 * Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları): yönetici şubenin Trendyol ve
 * Yemeksepeti bilgilerini Şube ayarları'ndan girer; değer şifreli saklanır (secret-box, amaç "paket-servis", anahtar
 * AUTH_SECRET'tan türetilir) ve kasaya bağlantı sorusunun yanıtında gider (GET /api/panel/pos/baglanti › `platform`).
 *
 * Değer hiçbir yanıta (yalnız kasanın kendi şubesinin yanıtı hariç), günlüğe, işlem geçmişine ve hata iletisine girmez:
 * ekran yalnız "kayıtlı", kim ve ne zaman görür; işlem geçmişi alanların etiketini. Boş bırakılan alan değişmez; silme
 * ayrı eylemdir. Yetki çağıranda (yalnız yönetici; src/server/actions/paket-servis.ts).
 */

type Reader = Pick<DB, "select">;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** İşlem geçmişindeki eylem adı */
export const PAKET_SERVIS_EYLEMI = "Paket servis bağlantısı";

export type PaketServisDurumu = "saved" | "unreadable" | "none";

export interface PaketServisAlanGorunumu {
  key: string;
  /** Kayıtlı, kayıtlı ama açılamıyor (AUTH_SECRET değişti), yok */
  state: PaketServisDurumu;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface PaketServisGorunumu {
  branchId: string;
  branchName: string;
  platforms: { id: PaketServisPlatformId; fields: PaketServisAlanGorunumu[] }[];
}

/** Şube var, fiziksel ve kasası AsilPOS mu (ekran da yalnız orada çıkar); değilse kullanıcıya gidecek neden */
async function asilposSubesi(db: Reader, branchId: string): Promise<{ name: string }> {
  const [b] = await db.select({ name: s.branches.name, kind: s.branches.kind, posSource: s.branches.posSource }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  if (!b) throw new UserError("Şube bulunamadı");
  if (b.kind !== "fiziksel" || b.posSource !== "asilpos") throw new UserError(`${b.name} şubesinin kasası AsilPOS değil; paket servis bilgileri yalnız AsilPOS kasasına gider`);
  return { name: b.name };
}

/** Şubenin kayıtları (değer açılmaz) */
async function rowsOf(db: Reader, branchId: string) {
  return db.select().from(s.posPlatformKeys).where(eq(s.posPlatformKeys.branchId, branchId));
}

/** Ekranın görünümü: alan başına durum, son değiştiren ve zamanı; değer yok */
export async function paketServisGorunumu(branchId: string, db: Reader = getDb()): Promise<PaketServisGorunumu> {
  const { name } = await asilposSubesi(db, branchId);
  const rows = await rowsOf(db, branchId);
  return {
    branchId,
    branchName: name,
    platforms: PAKET_SERVIS_PLATFORMLARI.map((p) => ({
      id: p.id,
      fields: p.fields.map((f) => {
        const r = rows.find((x) => x.platform === p.id && x.field === f.key);
        const state: PaketServisDurumu = !r ? "none" : open(r.sealed, "paket-servis") === null ? "unreadable" : "saved";
        return { key: f.key, state, updatedAt: r ? r.updatedAt.toISOString() : null, updatedBy: r?.updatedBy ?? null };
      }),
    })),
  };
}

const log = (tx: Tx, me: { id?: number; name: string }, detail: string, branchId: string) =>
  tx.insert(s.activityLog).values({ userName: me.name, userId: typeof me.id === "number" ? me.id : null, action: PAKET_SERVIS_EYLEMI, detail: detail.slice(0, 500), via: currentVia(), branchId });

/**
 * Platformun dolu alanlarını yazar (boş alan değişmez). Bütün alanlar önce denetlenir: biri geçersizse hiçbiri
 * yazılmaz, ileti alanın adını söyler, değeri değil. Tek işlem; işlem geçmişine yalnız etiketler.
 */
export async function savePaketServis(
  tx: Tx,
  input: { branchId: string; platform: string; values: Record<string, string> },
  me: { id?: number; name: string },
  now: Date = new Date(),
): Promise<{ saved: string[] }> {
  const platform = paketServisPlatformu(input.platform);
  if (!platform) throw new UserError("Platform bulunamadı");
  const { name } = await asilposSubesi(tx, input.branchId);
  const known = new Set(platform.fields.map((f) => f.key));
  const unknown = Object.keys(input.values).filter((k) => !known.has(k));
  if (unknown.length) throw new UserError(`${platform.label} için bilinmeyen alan: ${unknown.join(", ").slice(0, 120)}`);
  const clean: { key: string; label: string; value: string }[] = [];
  for (const f of platform.fields) {
    const raw = input.values[f.key];
    if (typeof raw !== "string") continue;
    const r = paketServisDegeri(f, raw);
    if ("error" in r) throw new UserError(r.error);
    if (r.value) clean.push({ key: f.key, label: f.label, value: r.value });
  }
  if (!clean.length) return { saved: [] };
  for (const c of clean) {
    const row = { branchId: input.branchId, platform: platform.id, field: c.key, sealed: seal(c.value, "paket-servis"), updatedBy: me.name, updatedById: typeof me.id === "number" ? me.id : null, updatedAt: now };
    await tx
      .insert(s.posPlatformKeys)
      .values(row)
      .onConflictDoUpdate({ target: [s.posPlatformKeys.branchId, s.posPlatformKeys.platform, s.posPlatformKeys.field], set: { sealed: row.sealed, updatedBy: row.updatedBy, updatedById: row.updatedById, updatedAt: now } });
  }
  await log(tx, me, `${name} · ${platform.label}: ${clean.map((c) => c.label).join(", ")} kaydedildi (değerler gösterilmez; kasa en geç 10 dakikada alır)`, input.branchId);
  return { saved: clean.map((c) => c.key) };
}

/**
 * Platformun kayıtlarını siler: `fields` verilmezse hepsini. Kasa bir sonraki soruda o platformun panel değerlerini
 * bırakır (başka platformun değeri de yoksa `platform` hiç gitmez, kasa AsilPOS Uzaktan'daki değerlere döner)
 */
export async function deletePaketServis(
  tx: Tx,
  input: { branchId: string; platform: string; fields?: string[] },
  me: { id?: number; name: string },
): Promise<{ removed: string[] }> {
  const platform = paketServisPlatformu(input.platform);
  if (!platform) throw new UserError("Platform bulunamadı");
  const [b] = await tx.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, input.branchId)).limit(1);
  if (!b) throw new UserError("Şube bulunamadı");
  const keys = input.fields ?? platform.fields.map((f) => f.key);
  const bad = keys.filter((k) => !platform.fields.some((f) => f.key === k));
  if (bad.length) throw new UserError(`${platform.label} için bilinmeyen alan: ${bad.join(", ").slice(0, 120)}`);
  if (!keys.length) return { removed: [] };
  const gone = await tx
    .delete(s.posPlatformKeys)
    .where(and(eq(s.posPlatformKeys.branchId, input.branchId), eq(s.posPlatformKeys.platform, platform.id), inArray(s.posPlatformKeys.field, keys)))
    .returning({ field: s.posPlatformKeys.field });
  if (!gone.length) return { removed: [] };
  const labels = platform.fields.filter((f) => gone.some((g) => g.field === f.key)).map((f) => f.label);
  await log(tx, me, `${b.name} · ${platform.label}: ${input.fields ? labels.join(", ") : "bütün bilgiler"} silindi`, input.branchId);
  return { removed: gone.map((g) => g.field) };
}

/** Kasaya giden bölüm (`platform`): şube kimliği, değerlerin özeti ve kasadaki adlarla değerler */
export interface PaketServisDagitimi {
  /** Değerlerin hangi şubenin olduğu (kasa kendi şubesiyle karşılaştırır, uyuşmazsa uygulamaz) */
  sube: string;
  /** Değerlerin kısa özeti (16 onaltılık); kasa değişimi bundan anlar */
  surum: string;
  /** Kasadaki ayar adı → değer (yalnız kayıtlı ve açılabilen alanlar) */
  anahtarlar: Record<string, string>;
}

/**
 * Kasanın şubesinin paket servis değerleri; hiç yoksa null (yanıtta `platform` gitmez, kasa bugünkü yola, AsilPOS
 * Uzaktan'a döner). Açılamayan değer (AUTH_SECRET değişti) gitmez. Şube imzadaki kasa anahtarından bulunur: başka
 * şubenin değeri hiçbir zaman eklenmez
 */
export async function paketServisDagitimi(db: Reader, branchId: string): Promise<PaketServisDagitimi | null> {
  const rows = await rowsOf(db, branchId);
  const anahtarlar: Record<string, string> = {};
  for (const p of PAKET_SERVIS_PLATFORMLARI) {
    for (const f of p.fields) {
      const r = rows.find((x) => x.platform === p.id && x.field === f.key);
      const v = r ? open(r.sealed, "paket-servis") : null;
      if (v) anahtarlar[f.key] = v;
    }
  }
  const keys = Object.keys(anahtarlar).sort();
  if (!keys.length) return null;
  const sorted = Object.fromEntries(keys.map((k) => [k, anahtarlar[k]]));
  const surum = createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 16);
  return { sube: branchId, surum, anahtarlar: sorted };
}
