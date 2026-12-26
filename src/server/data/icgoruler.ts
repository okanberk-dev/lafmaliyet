import "server-only";

import { and, gte, inArray, lte } from "drizzle-orm";

import { anaParaSubesi, kapsamKasalari, tumuMu } from "@/lib/branches";
import type { Model } from "@/lib/calc/engine";
import {
  icgoruBirlestir,
  modelOlgulari,
  subeIcgoruleri,
  urunEtkisiOf,
  type Icgoru,
  type ModelOlgulari,
  type SubeGirdisi,
} from "@/lib/calc/icgoruler";
import type { TillRow } from "@/lib/cash-month";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { subeParasi } from "@/lib/para";
import { addDays } from "@/lib/reminders";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { closedDaysBetween } from "@/server/closed-days";
import { tillRows } from "@/server/data/cash-reports";
import { loadBranchModelOnce } from "@/server/data/model-once";
import { loadPriceAlerts, type PriceAlerts } from "@/server/data/price-alerts";
import { getDb, schema as s } from "@/server/db";
import { capped } from "@/server/jobs/capped";
import { loadSwitchDays } from "@/server/pos/tills";

/** Okunan geçmiş: geçen yılın aynı haftası (364 gün) ve haftalık kıyas için; biraz pay */
const LOOKBACK_DAYS = 400;
/** "Tümü"de her şubenin modelini okumak (zayi, personel / ciro, ürün maliyeti) en çok bu kadar bekler; dolarsa o içgörüler çıkmaz */
const MODEL_WAIT_MS = 8_000;

export interface IcgoruSonucu {
  /** Sıralı içgörüler (önem, şiddet); kartın ilk beşi göstereceği, kalanı "tümü" ile açılacak */
  items: Icgoru[];
  /** Kapsamdaki şubelerin adları */
  branchNames: string[];
  /** Kasa satırı olan gün var mı (yoksa kart "henüz yeterli veri yok" der; var ve içgörü yoksa "öne çıkan bir şey yok") */
  veri: boolean;
}

/**
 * Genel bakış ve Bugün'ün "İçgörüler" kartının verisi (src/lib/calc/icgoruler.ts, docs/ICGORULER.md). Yalnız yönetici (tutar
 * taşır). Seçili şubeye uyar: tek şube seçiliyse yalnız o şube, "Tümü"de her etkin fiziksel şube AYRI hesaplanır; online kanal
 * seçiliyken kasa ve model olmadığından null (kart çizilmez). Yalnız OKUR: yeni sorgu kasa raporlarının (kasa farkı, fiş) ve
 * kapalı günlerin okunmasıdır; yazma, dış servis ve ortam değişkeni yok.
 *
 * `model` verilirse (Genel bakış: hesap motoru zaten yüklü) zayi, personel / ciro ve ürün maliyeti içgörüleri de çıkar; tek
 * şube seçiliyken verilen model o şubenin görünümüdür ve yeniden okunmaz, "Tümü"de her şubenin modeli ayrı okunur (istek başına
 * bir kez, React cache; `MODEL_WAIT_MS` ile sınırlı, okunamazsa yalnız o içgörüler çıkmaz). Verilmezse (Bugün'ün kısa hâli) yalnız
 * kasa satırlarından çıkan içgörüler (ciro, fiş, ödenmez / ikram, kasa farkı).
 *
 * `till` verilirse (Genel bakış kasa satırlarını zaten okudu) yeniden okunmaz. Okunamayan her şey o içgörüyü düşürür, sayfayı değil.
 * `dil` okuyan kişinin (docs/DIL.md): yalnız metinleri seçer; verilmezse Türkçe.
 * `ad` cümleye giren ürün ve şube adını yazan işlev: kart adı olduğu gibi yazar (verilmez), asistanın okuması temizler.
 */
export async function loadIcgoruler(o: { model?: Model | null; till?: readonly TillRow[] | null; priceAlerts?: PriceAlerts | null | Promise<PriceAlerts | null>; now?: Date; dil?: Dil; ad?: (ad: string) => string } = {}): Promise<IcgoruSonucu | null> {
  await requireAdmin("sube");
  const db = getDb();
  const ad = o.ad ?? ((x: string) => x);
  const today = businessDate(o.now ?? new Date());
  const from = addDays(today, -LOOKBACK_DAYS);
  const scope = await currentBranchScope();
  const all = await listBranches(db);
  // "Tümü"de ana para birimindeki kasalar (P4: yabancı para birimli şubenin kasa farkı ve içgörüsü Tümü'ye girmez)
  const branches = kapsamKasalari(scope, all);
  if (!branches.length) return null;
  const ids = branches.map((b) => b.id);

  const [rows, switchDays, reports, closed] = await Promise.all([
    o.till ? Promise.resolve(o.till) : tillRows(db),
    loadSwitchDays(db),
    db
      .select({ branchId: s.cashReports.branchId, date: s.cashReports.date, receipts: s.cashReports.receipts, cashDiff: s.cashReports.cashDiff })
      .from(s.cashReports)
      // para-kapsamı: kimlikler kapsamKasalari'ndan ("Tümü"de ana para birimindeki kasalar, yabancı şube yokken sorgu aynı)
      .where(and(gte(s.cashReports.date, from), lte(s.cashReports.date, today), inArray(s.cashReports.branchId, ids))),
    Promise.all(branches.map(async (b) => [b.id, new Set(await closedDaysBetween(from, today, db, b.id))] as const)),
  ]);
  const recent = rows.filter((r) => r.date >= from && r.date <= today && ids.includes(r.branchId ?? ""));
  const closedBy = new Map(closed);
  const receipts = new Map(reports.map((r) => [`${r.branchId}|${r.date}`, r.receipts] as const));

  const olgular = o.model !== undefined && o.model !== null ? await modelOlgulariOf(o.model, o.priceAlerts, branches, scope, today, ad) : new Map<string, ModelOlgulari>();
  const onek = branches.length > 1;
  const perSube = branches.map((b) => {
    const g: SubeGirdisi = {
      sube: { id: b.id, name: ad(b.name), openedOn: b.openedOn },
      today,
      rows: recent,
      switchDays,
      receipts,
      isClosed: (branchId, date) => closedBy.get(branchId)?.has(date) ?? false,
      kasaFarklari: reports.filter((r) => r.branchId === b.id).map((r) => ({ date: r.date, cashDiff: r.cashDiff })),
      model: olgular.get(b.id) ?? null,
    };
    // Tutarlar şubenin para biriminde ("Tümü"de yalnız ana para birimindeki kasalar; yabancı şube yalnız kendisi seçiliyken)
    return subeIcgoruleri(g, onek, subeParasi(b), o.dil);
  });
  return { items: icgoruBirlestir(perSube, o.dil), branchNames: branches.map((b) => b.name), veri: recent.length > 0 };
}

/**
 * Şubelerin hesap motoru olguları. Tek şube seçiliyken verilen model o şubenin (şube görünümü); "Tümü"de her şubenin modeli ve
 * zam etkisi ayrı okunur. Zam etkisi (ürün maliyeti) verilmediyse okunur; okunamayan şubenin olguları düşer. Ürünün fiyatı ve
 * motorun önerdiği fiyat (asistanın önerisi, AS1-7) yalnız ana para birimindeki şubede alınır: ürün fiyatı kartı Türkiye'nin
 * menüsünü değiştirir (şubenin profili: para birimi)
 */
async function modelOlgulariOf(
  model: Model,
  priceAlerts: PriceAlerts | null | Promise<PriceAlerts | null> | undefined,
  branches: readonly { id: string; currency?: string }[],
  scope: string,
  today: string,
  ad: (ad: string) => string,
): Promise<Map<string, ModelOlgulari>> {
  const out = new Map<string, ModelOlgulari>();
  const fiyatli = new Set(branches.filter(anaParaSubesi).map((b) => b.id));
  const one = async (id: string, m: Model, alerts: Promise<PriceAlerts | null> | PriceAlerts | null | undefined): Promise<void> => {
    try {
      const pa = (await alerts) ?? (await loadPriceAlerts(m).catch(() => null));
      out.set(id, modelOlgulari(m, today, pa ? pa.impacts.map((i) => urunEtkisiOf(i, fiyatli.has(id))).map((u) => ({ ...u, ad: ad(u.ad) })) : []));
    } catch (e) {
      console.error("[icgoruler] model olguları", id, e);
    }
  };
  // Tek şube seçiliyken verilen model o şubenin görünümüdür (şube kimliği tutuyorsa); değilse şubenin modeli ayrıca okunur
  if (!tumuMu(scope) && branches.length === 1 && model.ds.branchView?.id === branches[0].id) {
    await one(branches[0].id, model, priceAlerts);
    return out;
  }
  await capped(
    Promise.all(
      branches.map(async (b) => {
        try {
          await one(b.id, await loadBranchModelOnce(b.id), undefined);
        } catch (e) {
          console.error("[icgoruler] şube modeli", b.id, e);
        }
      }),
    ),
    MODEL_WAIT_MS,
    [],
  );
  return out;
}
