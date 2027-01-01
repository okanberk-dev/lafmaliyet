import "server-only";

import { and, eq, gte, inArray, lte } from "drizzle-orm";

import { karaokeBranchOf } from "@/lib/branch-features";
import { anaParaSubesi, kapsamIcerir, kapsamKasalari, toplamaSubeleri, tumuMu, type BranchRow, type BranchScope } from "@/lib/branches";
import type { Model } from "@/lib/calc/engine";
import { giderArtisiOf } from "@/lib/calc/gider-artisi";
import {
  icgoruBirlestir,
  modelOlgulari,
  nakitIcgorusu,
  subeIcgoruleri,
  urunEtkisiOf,
  type GiderArtisi,
  type Icgoru,
  type KaraokeBosOlgusu,
  type ModelOlgulari,
  type SubeGirdisi,
  type TukenenOlgusu,
} from "@/lib/calc/icgoruler";
import type { CashPlan } from "@/lib/cash-plan";
import type { TillRow } from "@/lib/cash-month";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { bosSaatOlgusu } from "@/lib/karaoke/bos-saat";
import { periodBounds, resolvePeriod } from "@/lib/karaoke/occupancy";
import { subeParasi } from "@/lib/para";
import { addDays, todayTR } from "@/lib/reminders";
import { sikTukenen, tukenenIlkGun } from "@/lib/site-menu/sik-tukenen";
import { SOLD_OUT_ACTIONS } from "@/lib/site-menu/sold-out";
import { ekranTipteAcik, isTuruOf } from "@/lib/sube-tipi";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { karaokeBranchId, listBranches } from "@/server/branches";
import { closedDaysBetween } from "@/server/closed-days";
import { tillRows } from "@/server/data/cash-reports";
import { islemKosulu, type IslemBakan } from "@/server/data/islem-gecmisi";
import { loadBranchModelOnce } from "@/server/data/model-once";
import { loadPriceAlerts, type PriceAlerts } from "@/server/data/price-alerts";
import { getDb, schema as s, type DB } from "@/server/db";
import { capped } from "@/server/jobs/capped";
import { loadOccupancySessions, readKaraokeHours } from "@/server/karaoke/occupancy";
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

/** Nakit planı alanının okunmuş planı (src/server/data/cash-plan.ts loadAreaCashPlan'ın dar hâli); `flow` doluysa şubenin akışı */
export interface IcgoruNakdi {
  view: { plan: CashPlan };
  flow: unknown;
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
 * Harcama artışı, sık tükenen ürün ve karaokenin boş saatleri de yalnız `model` verilince çıkar (dört küçük sorgu: personelin ve
 * hesapların adları, işlem geçmişi, karaoke oturumları ve saatleri); Bugün onlar için hiç sorgu yapmaz. `giderModeli`: yabancı
 * para birimli şubenin görünümü (Türkiye'nin bordrosu ve reçeteleriyle kurulan olgular orada yok), yalnız harcama artışı çıkar.
 * `nakit`: Nakit planı kartının okuduğu plan; burada okunmaz, verilmezse nakit uyarısı yok.
 *
 * `till` verilirse (Genel bakış kasa satırlarını zaten okudu) yeniden okunmaz. Okunamayan her şey o içgörüyü düşürür, sayfayı değil.
 * `dil` okuyan kişinin (docs/DIL.md): yalnız metinleri seçer; verilmezse Türkçe.
 * `ad` cümleye giren ürün ve şube adını yazan işlev: kart adı olduğu gibi yazar (verilmez), asistanın okuması temizler.
 */
export async function loadIcgoruler(
  o: {
    model?: Model | null;
    giderModeli?: Model | null;
    nakit?: IcgoruNakdi | null;
    till?: readonly TillRow[] | null;
    priceAlerts?: PriceAlerts | null | Promise<PriceAlerts | null>;
    now?: Date;
    dil?: Dil;
    ad?: (ad: string) => string;
  } = {},
): Promise<IcgoruSonucu | null> {
  const me = await requireAdmin("sube");
  const db = getDb();
  const ad = o.ad ?? ((x: string) => x);
  const now = o.now ?? new Date();
  const today = businessDate(now);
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

  const kapali = (branchId: string, date: string) => closedBy.get(branchId)?.has(date) ?? false;

  const modeller = new Map<string, Model>();
  const [olgular, kisiAdlari, tukenen, karaoke] = await Promise.all([
    o.model ? modelOlgulariOf(o.model, o.priceAlerts, branches, scope, today, ad, modeller) : new Map<string, ModelOlgulari>(),
    o.model || o.giderModeli ? notunVerisi("kişi adları", () => kisiAdlariOku(db)) : null,
    o.model ? notunVerisi("tükenenler", () => tukenenOlgulari(db, scope, me, branches, todayTR(now), kapali)) : null,
    o.model ? notunVerisi("karaoke", () => karaokeOlgusu(db, me, all, branches, now, kapali, o.dil ?? "tr")) : null,
  ]);
  const giderler = giderOlgulari({ genel: o.model ?? o.giderModeli ?? null, modeller, kisiAdlari, all, branches, scope, today, dil: o.dil ?? "tr" });
  const onek = branches.length > 1;
  const perSube = branches.map((b) => {
    const g: SubeGirdisi = {
      sube: { id: b.id, name: ad(b.name), openedOn: b.openedOn },
      today,
      rows: recent,
      switchDays,
      receipts,
      isClosed: kapali,
      kasaFarklari: reports.filter((r) => r.branchId === b.id).map((r) => ({ date: r.date, cashDiff: r.cashDiff })),
      model: olgular.get(b.id) ?? null,
      gider: adli(giderler.olgular.get(b.id), "ad", ad),
      tukenen: adli(adli(tukenen?.get(b.id), "urun", ad), "ara", ad),
      karaoke: karaoke?.sube === b.id ? karaoke.olgu : null,
      adresteSube: giderler.adresteSube,
    };
    // Tutarlar şubenin para biriminde ("Tümü"de yalnız ana para birimindeki kasalar; yabancı şube yalnız kendisi seçiliyken)
    return subeIcgoruleri(g, onek, subeParasi(b), o.dil);
  });
  // Nakit uyarısı işletmenin planından: şubenin akışında (`flow`) bakiye yok, yabancı para birimli şubede firmanın planına bakılmaz
  const plan = o.nakit && !o.nakit.flow && branches.every(anaParaSubesi) ? o.nakit.view.plan : null;
  const uyari = plan && nakitIcgorusu(plan, toplamaSubeleri(all).length > 1, subeParasi(branches[0]), o.dil);
  return { items: icgoruBirlestir(perSube, o.dil, uyari ? [uyari] : []), branchNames: branches.map((b) => b.name), veri: recent.length > 0 };
}

/** Olgunun cümleye giren adı (`ad` seçeneği: asistan temizler) */
const adli = <T, K extends keyof T>(olgu: T | null | undefined, alan: K, ad: (ad: string) => string): T | null => (olgu ? { ...olgu, [alan]: ad(String(olgu[alan])) } : null);

/** Bir notun kaynağı okunamazsa yalnız o not çıkmaz (null) */
async function notunVerisi<T>(ne: string, oku: () => Promise<T>): Promise<T | null> {
  try {
    return await oku();
  } catch (e) {
    console.error("[icgoruler]", ne, e);
    return null;
  }
}

/**
 * Personelin ve panel hesaplarının adları: harcama artışında kişinin adını taşıyan kategoriyi elemek ve asistanın kartında ve
 * ödeme listesinde kişiye bağlı hatırlatıcıyı tanımak için (kisiKategorisi). Yalnız ad okunur ve hiçbir metne girmez
 */
// yönetici-kapsamı: muaf bütün şubelerin ve ayrılanların adları; yalnız ad eşleştirmek için, kişiye gösterilmez
// şube-ayrımı: icgoru.kisi-adlari
export const kisiAdlariOku = async (db: DB): Promise<string[]> => (await db.select({ name: s.staff.name }).from(s.staff).union(db.select({ name: s.users.name }).from(s.users))).map((r) => r.name);

/**
 * Şubelerin harcama artışı (src/lib/calc/gider-artisi.ts). Kişi adları okunamadıysa hiç çıkmaz: kişinin adını taşıyan kategori
 * elenemez. Maaşlar ekranı kapalı şubede (yabancı ülke) yalnız panelin kendi kategorileri. Model, bağlantının açacağı Gelir-gider
 * görünümüyle aynıdır: şube seçiliyken o şubenin, "Tümü"de her şubenin kendi görünümü ve bağlantı şubeyi taşır (`adresteSube`).
 * Şube seçicisi çizilmeyen işletmede (tek etkin şube) ekran hep "Tümü"nün tablosudur: verilen model okunur (işletme geneli kayıt
 * dahil), bağlantı şubeyi taşımaz, yoksa kişi "Tümü"ye dönemezdi
 */
function giderOlgulari(g: {
  genel: Model | null;
  modeller: ReadonlyMap<string, Model>;
  kisiAdlari: readonly string[] | null;
  all: readonly BranchRow[];
  branches: readonly BranchRow[];
  scope: BranchScope;
  today: string;
  dil: Dil;
}): { olgular: Map<string, GiderArtisi>; adresteSube: boolean } {
  const olgular = new Map<string, GiderArtisi>();
  const secicili = g.all.filter((b) => b.active).length > 1;
  const adresteSube = tumuMu(g.scope) && secicili;
  if (!g.genel || !g.kisiAdlari) return { olgular, adresteSube };
  for (const b of g.branches) {
    const tek = tumuMu(g.scope) ? !secicili : g.genel.ds.branchView?.id === b.id;
    const model = tek ? g.genel : g.modeller.get(b.id);
    if (!model) continue;
    try {
      const olgu = giderArtisiOf(model, g.today, {
        openedOn: b.openedOn,
        kisiAdlari: g.kisiAdlari,
        yalnizPanelinki: !ekranTipteAcik("/panel/personel", b),
        ortakHaric: !(tumuMu(g.scope) && !secicili && kapsamIcerir(g.scope, null)),
        dil: g.dil,
      });
      if (olgu) olgular.set(b.id, olgu);
    } catch (e) {
      console.error("[icgoruler] harcama artışı", b.id, e);
    }
  }
  return { olgular, adresteSube };
}

/** Türkiye'nin kafeleri: Tükenenler kartı ve karaoke yalnız orada (mağazada menü yok, yabancı şubede ekranlar kapalı) */
const kafeler = <T extends Pick<BranchRow, "businessType" | "currency">>(branches: readonly T[]): T[] => branches.filter((b) => anaParaSubesi(b) && isTuruOf(b.businessType) === "kafe");

/**
 * Şubelerin sık tükenen ürünü (src/lib/site-menu/sik-tukenen.ts), işlem geçmişinin kendi şube koşuluyla: bağlantının açtığı ekran
 * aynı satırları gösterir. Kayıt işaretin yapıldığı şubenindir; "Tümü" seçiliyken yapılan işaret şubesizdir, yalnız tek kafe
 * varsa onundur, birden çok kafede kimseye yazılmaz (şubeler karışmasın; neden bunu söyler). `bugun` ekranın takvim günüdür (iş
 * günü değil). İşareti yapan okunmaz
 */
async function tukenenOlgulari(
  db: DB,
  scope: BranchScope,
  me: IslemBakan,
  branches: readonly BranchRow[],
  bugun: string,
  kapali: (branchId: string, date: string) => boolean,
): Promise<Map<string, TukenenOlgusu>> {
  const out = new Map<string, TukenenOlgusu>();
  const kafe = kafeler(branches);
  if (!kafe.length) return out;
  const a = s.activityLog;
  const rows = await db
    .select({ at: a.at, detail: a.detail, branchId: a.branchId })
    .from(a)
    .where(and(eq(a.action, SOLD_OUT_ACTIONS.close), gte(a.at, new Date(`${tukenenIlkGun(bugun)}T00:00:00+03:00`)), islemKosulu(scope, me)));
  const subesiz = tumuMu(scope) && kafe.length === 1;
  for (const b of kafe) {
    // yönetici-kapsamı: kendi şubesiz işaret sorguda süzülür (islemKosulu): şubelerle sınırlı yönetici yalnız kendi yaptığını okur
    const olgu = sikTukenen(rows.filter((r) => r.branchId === b.id || (subesiz && r.branchId === null)), bugun, (d) => kapali(b.id, d));
    if (olgu) out.set(b.id, { ...olgu, subesiz });
  }
  return out;
}

/** Karaokenin boş saatleri (src/lib/karaoke/bos-saat.ts), Doluluk ekranının okuyucularıyla; yalnız karaokenin şubesi kapsamdaysa okunur */
async function karaokeOlgusu(
  db: DB,
  me: IslemBakan,
  all: readonly BranchRow[],
  branches: readonly BranchRow[],
  now: Date,
  kapali: (branchId: string, date: string) => boolean,
  dil: Dil,
): Promise<{ sube: string; olgu: KaraokeBosOlgusu } | null> {
  // Şubelerle sınırlı yöneticinin listesi süzülmüştür: karaokenin şubesi kütüğün tamamından okunur (kendi kafesi karaoke sanılmasın)
  const sube = kapsamliMi(me) ? await karaokeBranchId(db) : karaokeBranchOf(all);
  if (!sube || !kafeler(branches).some((b) => b.id === sube)) return null;
  const { start, end } = periodBounds(resolvePeriod("4h", undefined, now.getTime()));
  const [sessions, { hours }] = await Promise.all([loadOccupancySessions(new Date(start), new Date(end)), readKaraokeHours()]);
  const olgu = bosSaatOlgusu({ sessions, hours, now: now.getTime(), kapali: (d) => kapali(sube, d), dil });
  return olgu && { sube, olgu };
}

/**
 * Şubelerin hesap motoru olguları. Tek şube seçiliyken verilen model o şubenin (şube görünümü); "Tümü"de her şubenin modeli ve
 * zam etkisi ayrı okunur. Zam etkisi (ürün maliyeti) verilmediyse okunur; okunamayan şubenin olguları düşer. Ürünün fiyatı ve
 * motorun önerdiği fiyat (asistanın önerisi, AS1-7) yalnız ana para birimindeki şubede alınır: ürün fiyatı kartı Türkiye'nin
 * menüsünü değiştirir (şubenin profili: para birimi). Okunan şube modelleri `modeller`e yazılır (harcama artışı ikinci kez okumaz)
 */
async function modelOlgulariOf(
  model: Model,
  priceAlerts: PriceAlerts | null | Promise<PriceAlerts | null> | undefined,
  branches: readonly { id: string; currency?: string }[],
  scope: string,
  today: string,
  ad: (ad: string) => string,
  modeller: Map<string, Model>,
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
          const m = await loadBranchModelOnce(b.id);
          modeller.set(b.id, m);
          await one(b.id, m, undefined);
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
