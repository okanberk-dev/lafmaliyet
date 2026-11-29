import "server-only";

import { createHash } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import {
  OTOMATIK_AC_BASLIGI,
  PAKET_SERVIS_PLATFORMLARI,
  durumlariOku,
  kasaRaporuSatiri,
  paketServisDegeri,
  paketServisPlatformu,
  pdurumYaz,
  yemeksepetiKimligiUret,
  type KasaRaporuSatiri,
  type PaketServisDurumlari,
  type PaketServisPlatformId,
} from "@/lib/asilpos/paket-servis";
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
 *
 * Kendiliğinden etkinleşme: şubenin "Anahtar gelince platformu kendiliğinden aç" işareti (`pos_platform_state`,
 * varsayılan açık) kasaya `platform.otomatik` olarak gider; kasa değerleri alınca bağlantıyı sınar, geçerse kapalı
 * platformu açar ve sonucu sonraki bağlantı sorusunda söyler (`psurum`, `pdurum`). Rapor aynı satıra yazılır
 * (notePaketServisRaporu), ekranda platform başına tek satır olur. Rapor yalnız sabit kodlardır, değer taşımaz.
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
  /** Yalnız sır olmayan alanlarda (`gorunur`: Yemeksepeti POS kimliği ve restoran kodu) kayıtlı değer; ötekilerde null */
  value: string | null;
}

export interface PaketServisGorunumu {
  branchId: string;
  branchName: string;
  /** "Anahtar gelince platformu kendiliğinden aç" (satır yokken de açık) */
  otomatik: boolean;
  /** `rapor`: kasanın son raporunun satırı (hazır metin ve ton); platformun kasaya giden değeri yoksa null */
  platforms: { id: PaketServisPlatformId; fields: PaketServisAlanGorunumu[]; rapor: KasaRaporuSatiri | null }[];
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

/** Şubenin durum satırı (işaret ve kasanın son raporu); yoksa null */
async function stateOf(db: Reader, branchId: string) {
  const [row] = await db.select().from(s.posPlatformState).where(eq(s.posPlatformState.branchId, branchId)).limit(1);
  return row ?? null;
}

type KeyRow = Awaited<ReturnType<typeof rowsOf>>[number];

/** Kasaya giden değerler (kasadaki adla, sıralı; yalnız kayıtlı ve açılabilen alanlar) ve özeti; hiç yoksa null */
function acilanDegerler(rows: KeyRow[]): { surum: string; anahtarlar: Record<string, string> } | null {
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
  return { surum: createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 16), anahtarlar: sorted };
}

/**
 * Ekranın görünümü: alan başına durum, son değiştiren ve zamanı, şubenin "kendiliğinden aç" işareti ve platform başına
 * kasanın son raporunun satırı. Değer de değerlerin özeti (`surum`) de görünüme girmez: özet burada karşılaştırılır,
 * ekrana yalnız hazır cümle gider
 */
export async function paketServisGorunumu(branchId: string, db: Reader = getDb(), now: Date = new Date()): Promise<PaketServisGorunumu> {
  const { name } = await asilposSubesi(db, branchId);
  const [rows, satir] = await Promise.all([rowsOf(db, branchId), stateOf(db, branchId)]);
  const giden = acilanDegerler(rows);
  const otomatik = satir?.autoEnable ?? true;
  const durumlar = durumlariOku(satir?.reportedStatus);
  const guncel = Boolean(giden && satir?.reportedSurum && satir.reportedSurum === giden.surum);
  return {
    branchId,
    branchName: name,
    otomatik,
    platforms: PAKET_SERVIS_PLATFORMLARI.map((p) => ({
      id: p.id,
      fields: p.fields.map((f) => {
        const r = rows.find((x) => x.platform === p.id && x.field === f.key);
        const state: PaketServisDurumu = !r ? "none" : giden && f.key in giden.anahtarlar ? "saved" : "unreadable";
        const value = "gorunur" in f && f.gorunur && giden && f.key in giden.anahtarlar ? giden.anahtarlar[f.key]! : null;
        return { key: f.key, state, updatedAt: r ? r.updatedAt.toISOString() : null, updatedBy: r?.updatedBy ?? null, value };
      }),
      rapor: kasaRaporuSatiri({
        platform: p.id,
        kayitli: p.fields.some((f) => giden !== null && f.key in giden.anahtarlar),
        rapor: satir?.reportedAt ? { at: satir.reportedAt, guncel, durum: durumlar[p.id] ?? null } : null,
        otomatik,
        now,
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
  // Bütün bilgiler silinirken artık tanınmayan eski alanlar da gider (Yemeksepeti'nin merkeze taşınan kullanıcı adı,
  // parola ve middleware adresi; 29 Kasım 2026)
  const gone = await tx
    .delete(s.posPlatformKeys)
    .where(and(eq(s.posPlatformKeys.branchId, input.branchId), eq(s.posPlatformKeys.platform, platform.id), ...(input.fields ? [inArray(s.posPlatformKeys.field, keys)] : [])))
    .returning({ field: s.posPlatformKeys.field });
  if (!gone.length) return { removed: [] };
  const labels = platform.fields.filter((f) => gone.some((g) => g.field === f.key)).map((f) => f.label);
  await log(tx, me, `${b.name} · ${platform.label}: ${input.fields ? labels.join(", ") : "bütün bilgiler"} silindi`, input.branchId);
  // Şubede hiç değer kalmadıysa kasanın eski raporu da kalmaz: aynı değerler yeniden girilirse özet aynı çıkar, ekran
  // kasa yeniden bildirmeden "Kasa aldı" demesin
  const [left] = await tx.select({ field: s.posPlatformKeys.field }).from(s.posPlatformKeys).where(eq(s.posPlatformKeys.branchId, input.branchId)).limit(1);
  if (!left) await tx.update(s.posPlatformState).set({ reportedSurum: null, reportedStatus: null, reportedAt: null }).where(eq(s.posPlatformState.branchId, input.branchId));
  return { removed: gone.map((g) => g.field) };
}

/**
 * Şubenin "Anahtar gelince platformu kendiliğinden aç" işaretini yazar (kasaya `platform.otomatik` olarak gider; kasa en
 * geç 10 dakikada alır). Açık platformu kapatmaz: kapatmak kasada Yönetim › Paket platformları'ndan. Tek işlem, işlem
 * geçmişine kayıt; değişmediyse hiçbir şey yazılmaz
 */
export async function setPaketServisOtomatik(tx: Tx, input: { branchId: string; otomatik: boolean }, me: { id?: number; name: string }): Promise<{ otomatik: boolean; changed: boolean }> {
  const { name } = await asilposSubesi(tx, input.branchId);
  const before = (await stateOf(tx, input.branchId))?.autoEnable ?? true;
  if (before === input.otomatik) return { otomatik: before, changed: false };
  await tx
    .insert(s.posPlatformState)
    .values({ branchId: input.branchId, autoEnable: input.otomatik })
    .onConflictDoUpdate({ target: s.posPlatformState.branchId, set: { autoEnable: input.otomatik } });
  await log(tx, me, `${name} · "${OTOMATIK_AC_BASLIGI}" ${input.otomatik ? "açıldı" : "kapatıldı"} (kasa en geç 10 dakikada alır)`, input.branchId);
  return { otomatik: input.otomatik, changed: true };
}

/** Kasanın bağlantı sorusundaki raporu: çözülmüş `psurum` ve `pdurum` (src/lib/asilpos/paket-servis.ts) */
export interface PaketServisRaporu {
  psurum: string | null;
  durum: PaketServisDurumlari;
}

/** Raporda yazılacak bir şey var mı (eski kasa ve panelden değer almamış kasa hiçbirini göndermez) */
export const paketServisRaporuVar = (r: PaketServisRaporu) => r.psurum !== null || Object.keys(r.durum).length > 0;

/**
 * Kasanın raporunu şubenin satırına yazar (son rapor; öncekinin üstüne). Şube imzadaki kasa anahtarının şubesidir: bir
 * kasa başka şubenin raporunu yazamaz. "Kendiliğinden aç" işaretine dokunmaz. Uçtan `after()` ile çağrılır: yanıtı
 * bekletmez; hata fırlatmaz. Günlüğe hatanın iletisi değil yalnız kodu düşer: sürücünün iletisi sorgunun değerlerini
 * (değerlerin özeti `psurum` dahil) taşır
 */
export async function notePaketServisRaporu(db: Pick<DB, "insert">, branchId: string, rapor: PaketServisRaporu, now: Date = new Date()): Promise<boolean> {
  if (!paketServisRaporuVar(rapor)) return false;
  try {
    // Yalnız tanınan kodlar yazılır (çağıran çözmüş olsa da)
    const row = { reportedSurum: rapor.psurum, reportedStatus: durumlariOku(rapor.durum), reportedAt: now };
    await db
      .insert(s.posPlatformState)
      .values({ branchId, ...row })
      .onConflictDoUpdate({ target: s.posPlatformState.branchId, set: row });
    return true;
  } catch (e) {
    const code = (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    console.error(`[asilpos paket servis] kasa raporu yazılamadı (${branchId}, ${pdurumYaz(rapor.durum) || "-"}): ${code ?? (e instanceof Error ? e.name : "hata")}`);
    return false;
  }
}

/** Kasaya giden bölüm (`platform`): şube kimliği, değerlerin özeti, kasadaki adlarla değerler ve "kendiliğinden aç" işareti */
export interface PaketServisDagitimi {
  /** Değerlerin hangi şubenin olduğu (kasa kendi şubesiyle karşılaştırır, uyuşmazsa uygulamaz) */
  sube: string;
  /** Değerlerin kısa özeti (16 onaltılık); kasa değişimi bundan anlar. `otomatik` özete girmez */
  surum: string;
  /** Kasadaki ayar adı → değer (yalnız kayıtlı ve açılabilen alanlar) */
  anahtarlar: Record<string, string>;
  /**
   * Şubenin "Anahtar gelince platformu kendiliğinden aç" işareti (varsayılan açık). Açıkken kasa bağlantı sınaması geçen
   * kapalı platformu kendiliğinden açar; kapalıyken yalnız sınar ve bildirir. Alanı okumayan (eski) kasa modu değiştirmez
   */
  otomatik: boolean;
}

/**
 * Kasanın şubesinin paket servis değerleri; hiç yoksa null (yanıtta `platform` gitmez, kasa bugünkü yola, AsilPOS
 * Uzaktan'a döner). Açılamayan değer (AUTH_SECRET değişti) gitmez. Şube imzadaki kasa anahtarından bulunur: başka
 * şubenin değeri hiçbir zaman eklenmez. Okuma hatası fırlatılır (uç 500 döner, kasa elindekini tutar): hatayı "değer yok"
 * diye yanıtlamak kasaya "panelden silindi" demek olurdu
 */
export async function paketServisDagitimi(db: Reader, branchId: string): Promise<PaketServisDagitimi | null> {
  const giden = acilanDegerler(await rowsOf(db, branchId));
  if (!giden) return null;
  const otomatik = (await stateOf(db, branchId))?.autoEnable ?? true;
  return { sube: branchId, surum: giden.surum, anahtarlar: giden.anahtarlar, otomatik };
}

/**
 * Şubenin Yemeksepeti POS kimliğini (remoteId) üretir ve kaydeder (Şube ayarları › Paket servis bağlantıları ›
 * Yemeksepeti › "POS kimliği üret"). Kimlik varsa yalnız `yenile` ile değişir (eski kimlikle Delivery Hero'ya bildirilmiş
 * restoranın siparişleri yeni kimlik bildirilene dek gelmez; ekran onay ister). Paneldeki başka şubenin kimliğiyle
 * çakışmaz; başka işletmeyle çakışmayı AsilPOS Uzaktan'ın kaydı reddeder (kasa "başka şubeye kayıtlı" bildirir).
 * `kod` (Yemeksepeti restoran kodu) verilirse birlikte yazılır. Tek işlem; işlem geçmişine değersiz satır
 */
export async function uretYemeksepetiKimligi(
  tx: Tx,
  input: { branchId: string; kod?: string | null; yenile?: boolean },
  me: { id?: number; name: string },
  now: Date = new Date(),
  uret: (subeId: string) => string = yemeksepetiKimligiUret,
): Promise<{ remoteId: string }> {
  await asilposSubesi(tx, input.branchId);
  const rows = await tx
    .select({ branchId: s.posPlatformKeys.branchId, sealed: s.posPlatformKeys.sealed })
    .from(s.posPlatformKeys)
    .where(and(eq(s.posPlatformKeys.platform, "yemeksepeti"), eq(s.posPlatformKeys.field, "YEMEKSEPETI_REMOTE_ID")));
  const own = rows.find((r) => r.branchId === input.branchId);
  if (own && !input.yenile) throw new UserError("Bu şubenin POS kimliği zaten var; değiştirmek için yeniden üretin");
  const taken = new Set(rows.map((r) => open(r.sealed, "paket-servis")).filter((v): v is string => !!v));
  let remoteId = uret(input.branchId);
  for (let i = 0; i < 5 && taken.has(remoteId); i++) remoteId = uret(input.branchId);
  if (taken.has(remoteId)) throw new UserError("POS kimliği üretilemedi; yeniden deneyin");
  const values: Record<string, string> = { YEMEKSEPETI_REMOTE_ID: remoteId };
  if (input.kod?.trim()) values.YEMEKSEPETI_RESTORAN_KODU = input.kod.trim();
  await savePaketServis(tx, { branchId: input.branchId, platform: "yemeksepeti", values }, me, now);
  return { remoteId };
}
