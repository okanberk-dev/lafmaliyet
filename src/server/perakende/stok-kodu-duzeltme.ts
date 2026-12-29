import "server-only";

import { createHash } from "node:crypto";

import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { perakendeKalemKimligi } from "@/lib/perakende/kasa-menu";
import { kodDuzeltmeOzu, kodDuzeltmePlani, type KodDuzeltmePlani, type KodGeriSatiri } from "@/lib/perakende/stok-kodu-duzeltme";
import { schema as s, type DB } from "@/server/db";
import { touchBranchMenu } from "@/server/menu/sale-items";
import { UserError } from "@/server/user-error";

import { aktarmaKilidi, kilitDoldu } from "./ice-aktarma";
import { PARTI, subeKilitle, tekilIhlali, urunEtiketi, URUN_KILIDI } from "./katalog";
import { perakendeKasaMenusu } from "./kasa-menu";

/**
 * Kayıtlı stok kodlarının sonundaki noktayı temizleme (docs/PERAKENDE-KATALOG.md §10.17). Panelde düğmesi yok, zamanlayıcıya
 * ve göçe bağlı değil: yalnız scripts/stok-kodu-noktasi.ts çağırır, yazan iki işlev sahibin onayından sonra çalıştırılır.
 * Kapısızdır: kimlik veritabanı adresine sahip olmaktan gelir, kişi yok (işlem geçmişinde "Komut satırı").
 *
 * Kasa ürünü panelin ürün kimliğiyle (`r<id>`) tanır: kod değişince yeni ürün açılmaz, fiyat, stok ve bağ değişmez, yalnız
 * stok kodu sütunu yenilenir.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
const U = s.perakendeUrunler;

export const DUZELTEN = "Komut satırı";
export const DUZELTME_KAYDI = "Stok kodlarının sonundaki nokta temizlendi (komut satırı)";
export const DUZELTME_GERI_KAYDI = "Stok kodlarının sonundaki nokta geri kondu (komut satırı)";
export const DUZELTME_DEGISTI = "Katalog kuru çalışmadan sonra değişti. Hiçbir şey yazılmadı: yeniden kuru çalıştırıp yeni özetle uygulayın.";
export const DUZELTME_MESGUL = "Katalog şu anda başka bir işlemde kilitli. Hiçbir şey yazılmadı: biraz sonra aynı komutla yeniden deneyin.";
export const DUZELTME_YOK = "Temizlenecek stok kodu yok. Hiçbir şey yazılmadı.";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

async function planOku(db: Tx, subeId: string): Promise<{ plan: KodDuzeltmePlani; ozet: string }> {
  const rows = await db.select({ id: U.id, rev: U.rev, ad: U.ad, barkod: U.barkod, sku: U.sku, arsivlendiAt: U.arsivlendiAt }).from(U).where(eq(U.branchId, subeId)).orderBy(asc(U.id));
  const plan = kodDuzeltmePlani(rows.map(({ arsivlendiAt, ...r }) => ({ ...r, arsivde: arsivlendiAt !== null })));
  return { plan, ozet: sha256(kodDuzeltmeOzu(plan)) };
}

export interface KodDuzeltmeOnizlemesi {
  sube: { id: string; name: string };
  plan: KodDuzeltmePlani;
  ozet: string;
  /** Düzeltileceklerden kasaya giden ürün */
  kasada: number;
}

/** Kuru çalışma: salt okunur işlemde; veritabanı yazımı reddeder */
export async function stokKoduDuzeltmeOnizle(subeId: string, db: DB): Promise<KodDuzeltmeOnizlemesi> {
  return db.transaction(
    async (tx) => {
      const sube = await magazaOku(tx, subeId);
      const { plan, ozet } = await planOku(tx, subeId);
      const menu = await perakendeKasaMenusu(tx as unknown as DB, sube);
      const kasadakiler = new Set(menu.items.map((i) => i.id));
      return { sube: { id: sube.id, name: sube.name }, plan, ozet, kasada: plan.duzeltilecek.filter((x) => kasadakiler.has(perakendeKalemKimligi(x.id))).length };
    },
    { accessMode: "read only", isolationLevel: "repeatable read" },
  );
}

async function magazaOku(tx: Tx, subeId: string): Promise<{ id: string; name: string; country: string | null; locale: string | null }> {
  const b = s.branches;
  const [sube] = await tx.select({ id: b.id, name: b.name, country: b.country, locale: b.locale, businessType: b.businessType }).from(b).where(eq(b.id, subeId));
  if (!sube) throw new UserError(`"${subeId}" şubesi yok. Hiçbir şey yazılmadı.`);
  if (sube.businessType !== "perakende") throw new UserError(`"${subeId}" mağaza değil: stok kodu yalnız mağaza kataloğunda var. Hiçbir şey yazılmadı.`);
  return sube;
}

/**
 * Uygular: içe aktarmanın kilitleriyle (danışma kilidi, şube, ürünler kimlik sırasıyla) tek işlemde. Plan kilit altında yeniden
 * kurulur; özeti kuru çalışmanınkinden farklıysa (ürün, kod ya da çakışma değiştiyse) hiçbir şey yazılmaz
 */
export async function stokKoduDuzeltmeUygula(subeId: string, ozet: string, db: DB): Promise<KodGeriSatiri[]> {
  return yarisaKapali(() => db.transaction(async (tx) => {
    await aktarmaKilidi(tx, subeId);
    await subeKilitle(tx, subeId);
    const ilk = await planOku(tx, subeId);
    await kilitle(tx, subeId, ilk.plan.duzeltilecek.map((x) => x.id));
    const { plan, ozet: guncel } = await planOku(tx, subeId);
    if (guncel !== ozet) throw new UserError(DUZELTME_DEGISTI);
    if (!plan.duzeltilecek.length) throw new UserError(DUZELTME_YOK);
    await kodlariYaz(tx, subeId, plan.duzeltilecek.map((x) => ({ ...x, once: x.eski, sonra: x.yeni })), DUZELTME_KAYDI);
    return plan.duzeltilecek.map(({ id, eski, yeni }) => ({ id, eski, yeni }));
  }));
}

/**
 * Aynı anda formdan eklenen ürün kodu kaptıysa (tekil dizin) ya da ürünün kilidi süresinde açılmadıysa işlem geri sarılır:
 * ham veritabanı hatası yerine cümle. `UserError` hiçbir şeyin yazılmadığı anlamına gelir (betik liste dosyasını buna göre siler)
 */
async function yarisaKapali<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (tekilIhlali(e) !== null) throw new UserError(DUZELTME_DEGISTI);
    if (kilitDoldu(e)) throw new UserError(DUZELTME_MESGUL);
    throw e;
  }
}

/** Geri alır: listedeki ürünün kodu hâlâ temizlenen hali ise noktalı kodu geri yazar; sonradan değişen ürün atlanır */
export async function stokKoduDuzeltmeGeriAl(subeId: string, liste: readonly KodGeriSatiri[], db: DB): Promise<{ yazilan: number; atlanan: number }> {
  return yarisaKapali(() => db.transaction(async (tx) => {
    await aktarmaKilidi(tx, subeId);
    await subeKilitle(tx, subeId);
    const ids = liste.map((x) => x.id);
    await kilitle(tx, subeId, ids);
    const rows = await tx.select({ id: U.id, ad: U.ad, barkod: U.barkod, sku: U.sku }).from(U).where(eq(U.branchId, subeId));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const sahip = new Map(rows.flatMap((r) => (r.sku ? [[r.sku, r.id] as const] : [])));
    const yazilacak = liste.flatMap((x) => {
      const r = byId.get(x.id);
      return r && r.sku === x.yeni && !sahip.has(x.eski) ? [{ id: x.id, ad: r.ad, barkod: r.barkod, once: x.yeni, sonra: x.eski }] : [];
    });
    if (yazilacak.length) await kodlariYaz(tx, subeId, yazilacak, DUZELTME_GERI_KAYDI);
    return { yazilan: yazilacak.length, atlanan: liste.length - yazilacak.length };
  }));
}

async function kilitle(tx: Tx, subeId: string, ids: readonly number[]): Promise<void> {
  const sirali = [...new Set(ids)].sort((a, b) => a - b);
  for (let i = 0; i < sirali.length; i += PARTI) {
    await tx.select({ id: U.id }).from(U).where(and(eq(U.branchId, subeId), inArray(U.id, sirali.slice(i, i + PARTI)))).orderBy(asc(U.id)).for(URUN_KILIDI);
  }
}

/** Kodları, ürünlerin kendi geçmişini, işlem geçmişini (ürün başına eski → yeni ve özet) ve menü işaretini aynı işlemde yazar */
async function kodlariYaz(tx: Tx, subeId: string, satirlar: readonly { id: number; ad: string; barkod: string | null; once: string; sonra: string }[], kayit: string): Promise<void> {
  const at = new Date();
  for (let i = 0; i < satirlar.length; i += PARTI) {
    const parti = satirlar.slice(i, i + PARTI);
    const yazilan = await tx.execute(sql`
      update perakende_urunler p
         set sku = v.sonra, rev = p.rev + 1, updated_at = ${at.toISOString()}::timestamptz
        from jsonb_to_recordset(${JSON.stringify(parti.map(({ id, once, sonra }) => ({ id, once, sonra })))}::jsonb) as v(id int, once text, sonra text)
       where p.id = v.id and p.branch_id = ${subeId} and p.sku = v.once
      returning p.id`);
    if (yazilan.length !== parti.length) throw new UserError(DUZELTME_DEGISTI);
    await tx.insert(s.perakendeUrunGecmisi).values(parti.map((x) => ({ branchId: subeId, urunId: x.id, tur: "guncellendi" as const, degisim: { alanlar: ["sku"] }, toplu: true, kisiId: null, kisiAdi: DUZELTEN, at })));
    await tx.insert(s.activityLog).values(
      parti.map((x) => ({ userName: DUZELTEN, userId: null, action: "Perakende ürünü güncellendi", detail: `${urunEtiketi({ ad: x.ad, barkod: x.barkod, sku: x.once })}: stok kodu ${x.once} → ${x.sonra} (toplu)`.slice(0, 500), branchId: subeId, at })),
    );
  }
  await tx.insert(s.activityLog).values({ userName: DUZELTEN, userId: null, action: kayit, detail: `${satirlar.length} ürün`, branchId: subeId, at });
  // Sayaç en sonda (kilit sırası: şube satırı, ürün satırları, sayaç; tests/kasa-menu-ucu.test.ts)
  await touchBranchMenu(tx, [subeId], at);
}
