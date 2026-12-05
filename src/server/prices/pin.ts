import "server-only";

import { eq, inArray } from "drizzle-orm";

import { siteBagli } from "@/lib/branch-features";
import { runSiteGroups, pushFailureOf, type SiteWriteOutcome } from "@/lib/prices/bulk";
import { OPTION_MENU_ITEM_IDS, rowsOf, siteSellsAt, type SlotPrices } from "@/lib/prices/branch";
import {
  HOME_AHEAD_TEXT,
  homeAhead,
  listBranchView,
  mergePinRecord,
  PIN_ON_ADD_CONSEQUENCE,
  PIN_STALE_REASON,
  pinFreshness,
  pinRecordKey,
  pinRow,
  pinsOnAdd,
  parsePinRecord,
  samePin,
  unpinPlan,
  type AddPinFailure,
  type PinRecord,
  type PinRow,
} from "@/lib/prices/pin";
import type { PushFailure } from "@/lib/site-menu/push";
import type { SiteBranchPrice, SiteBranchView, SiteMenuItem, SiteMenuList } from "@/lib/site-menu/schema";
import { fromMinor } from "@/lib/site-menu/slot";
import { UserError } from "@/server/actions/util";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { BRANCH_ROW_BUSY, pinOnAddActor, writePanelBranchRow } from "@/server/menu/sale-items";
import { pullSoon } from "@/server/site-menu/push";
import { lockMenu, readMenuSyncState, syncSiteMenu } from "@/server/site-menu/sync";
import { GoneError } from "@/server/user-error";

import { CHANGED_ERROR } from "./batch";
import { writeBranchRow } from "./branch-write";

/**
 * Bugünkü fiyatları şubeye sabitle ve geri alması (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme; saf kural
 * src/lib/prices/pin.ts). Bağsız kalemin satırı panelde (`sale_item_branch_prices`), siteye bağlı kalemin satırı siteye
 * gider (şube fiyatı yazımının yolu, src/server/prices/branch-write.ts › writeBranchRow). Önce hızlı olan panel aşaması
 * çalışır ve kaydı yazılır, sonra site aşaması; site aşamasının kaydı `finally`'de yazılır (beklenmedik hatada da
 * siteye yazılmış satırlar geri alınabilir kalır). Bütün satırlar aynı anda ("Hemen", sunucunun saati) yazılır. Şubenin
 * geri alınmamış sabitlemeleri integration_state'te tek kayıtta birikir (mergePinRecord), geri alma onunla kalemleri
 * bulur. Kısmi sonuç hata değildir: yazılanlar, yazılamayanlar (nedeniyle) ve atlananlar döner.
 */

export interface PinSeen {
  site: { id: string; M: number; L: number }[];
  panel: { saleItemId: number; M: number; L: number }[];
}

export interface PinResult {
  at: string;
  applied: { name: string; price?: SlotPrices }[];
  failed: { name: string; reason: string }[];
  skipped: { name: string; reason: string }[];
  siteDown: boolean;
}

/** Kalem artık sabitlenecek durumda değil (kendi fiyatı yazılmış) ya da geri alınmayacak: atlanır, hata sayılmaz */
class Skip extends UserError {}

/** Tuzla'nın zamanlı fiyatı panele henüz gelmedi (homeAhead): Sabitleme'de kalemin hatası, şubeye eklerken eşitleme beklenir */
class HomeAheadError extends UserError {}

/** Şubeye eklerken panelin kopyası sitenin yanıtıyla aynı değil (pinFreshness): yazılmaz, metni PIN_STALE_REASON'dan */
class StaleCopy extends UserError {}

/**
 * Site aşamasında yeni kalem bu süreden sonra başlamaz (işin başından; yoldaki son istek en çok 8 sn sürer): panel
 * aşaması ve geri almanın eşitlemesiyle birlikte sayfanın 60 saniyelik süresinde biter
 */
const DEADLINE_MS = 40_000;
const SITE_CONCURRENCY = 4;

/** "Hemen": sunucunun saati, saniyeye yuvarlı (Şube fiyatı'nın Hemen'iyle aynı) */
const serverNow = () => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();

export async function loadPinRecord(branchId: string): Promise<PinRecord | null> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, pinRecordKey(branchId))).limit(1);
  return parsePinRecord(row?.value);
}

async function savePinRecord(branchId: string, value: PinRecord): Promise<void> {
  await getDb()
    .insert(s.integrationState)
    .values({ key: pinRecordKey(branchId), value })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
}

/** Sitenin zaman aşımı: yazım sitede yapılmış olabilir (yanıt gelmedi) */
const timedOut = (e: unknown) => pushFailureOf(e)?.kind === "timeout";

/** Sitenin 409 `stale`'i (aynı anda başka fiyatlı satır): hiçbir şey yazılmadı, kalemin satırları kopyaya yazıldı */
function staleRefusal(e: unknown): boolean {
  const c = e instanceof UserError ? (e.cause as Partial<Extract<PushFailure, { kind: "http" }>> | undefined) : undefined;
  return c?.kind === "http" && c.status === 409 && c.error === "stale";
}

/**
 * Siteye bağlı kalemin sabitleme satırı, kalemin kopyadaki son satırlarından: Sabitleme'nin site aşaması ve şubeye eklerken
 * aynı denetim. Kalem şubede satılmıyorsa ya da şubenin kendi fiyatı varsa atlanır (Skip); Tuzla'nın zamanlı fiyatı panele
 * gelmemişse yazılmaz (homeAhead: şubeye eski taban yazılırdı). Satır şubenin `t` anındaki fiyatıdır (pinRow: fiyat değişmez)
 */
function sitePinRow(branch: string, t: number, siteItem: SiteMenuItem, rows: readonly SiteBranchPrice[], homeRows: readonly SiteBranchPrice[]): PinRow {
  if (!siteSellsAt(siteItem, branch)) throw new Skip("Kalem bu şubede satılmıyor");
  const row = pinRow(siteItem, rows, t);
  if (!row) throw new Skip("Şubenin kendi fiyatı zaten var");
  if (homeAhead(siteItem, homeRows, t)) throw new HomeAheadError(HOME_AHEAD_TEXT);
  return row;
}

/**
 * Siteye bağlı kalemlerin yazımı: her kalem tek istek, sıra ve devre kesici toplu değişikliğinkiyle aynı (runSiteGroups).
 * `write` hata atarsa (Skip ya da UserError) kalem yazılmaz. `onFailed`'in hatası denenmeyen kalemde null
 */
async function runSite<T extends { id: string }>(
  items: readonly T[],
  write: (item: T) => Promise<{ name: string }>,
  out: PinResult,
  names: Map<string, string>,
  on: { applied: (item: T, name: string) => void; skipped?: (item: T, e: Skip) => void; failed: (item: T, e: unknown) => void },
  deadline: number,
): Promise<void> {
  if (!items.length) return;
  const errors = new Map<T, unknown>();
  const run = await runSiteGroups(
    items.map((i) => [i]),
    async (item): Promise<SiteWriteOutcome> => {
      try {
        const w = await write(item);
        on.applied(item, w.name);
        return { ok: true };
      } catch (e) {
        const name = names.get(item.id) ?? item.id;
        if (e instanceof Skip) {
          out.skipped.push({ name, reason: e.message });
          on.skipped?.(item, e);
          return { ok: true };
        }
        const reason = e instanceof UserError ? e.message : "İşlem tamamlanamadı; tekrar deneyin";
        if (!(e instanceof UserError)) console.error("[sube-sabitle] site yazımı", e);
        errors.set(item, e);
        return { ok: false, reason, failure: pushFailureOf(e) };
      }
    },
    { concurrency: SITE_CONCURRENCY, deadline },
  );
  // Yazılamayanlar ve denenmeyenler (devre kesici ya da süre; hatası yok)
  for (const f of run.failed) {
    out.failed.push({ name: names.get(f.item.id) ?? f.item.id, reason: f.reason });
    on.failed(f.item, errors.has(f.item) ? errors.get(f.item) : null);
  }
  out.siteDown = run.siteDown;
}

/**
 * Bağsız kalemlerin yazımı: tek işlemde, menü kilidi altında; kaleme özgü hata öteki kalemleri durdurmaz. Yazılanlar
 * işlem kaydedildikten sonra bildirilir (işlem geri dönerse hiçbiri yazılmamıştır)
 */
async function runPanel<T extends { saleItemId: number }>(
  items: readonly T[],
  write: (tx: Parameters<typeof writePanelBranchRow>[0], item: T) => Promise<{ name: string }>,
  out: PinResult,
  on: { applied: (item: T, name: string) => void; skipped?: (item: T, e: Skip) => void; failed: (item: T, e: UserError) => void },
): Promise<void> {
  if (!items.length) return;
  const named = await getDb()
    .select({ id: s.saleItems.id, name: s.saleItems.name })
    .from(s.saleItems)
    .where(
      inArray(
        s.saleItems.id,
        items.map((i) => i.saleItemId),
      ),
    );
  const nameOf = (id: number) => named.find((n) => n.id === id)?.name ?? `Ürün #${id}`;
  const applied: { item: T; name: string }[] = [];
  const skipped: { item: T; e: Skip }[] = [];
  const failed: { item: T; e: UserError }[] = [];
  await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    for (const item of items) {
      try {
        applied.push({ item, name: (await write(tx, item)).name });
      } catch (e) {
        // UserError yazımdan önce atılır (okuma ve denetim): işlem bozulmaz, öteki kalemler sürer
        if (!(e instanceof UserError)) throw e;
        if (e instanceof Skip) skipped.push({ item, e });
        else failed.push({ item, e });
      }
    }
  });
  for (const a of applied) on.applied(a.item, a.name);
  for (const x of skipped) {
    out.skipped.push({ name: nameOf(x.item.saleItemId), reason: x.e.message });
    on.skipped?.(x.item, x.e);
  }
  for (const f of failed) {
    out.failed.push({ name: nameOf(f.item.saleItemId), reason: f.e.message });
    on.failed(f.item, f.e);
  }
}

/**
 * Şubenin tabanı izleyen kalemlerini bugünkü fiyatlarıyla sabitler. Yalnız önizlemede görülen (`seen`) kalemler yazılır;
 * sunucu şubenin şu anki fiyatını yeniden hesaplar: görülenden farklıysa (bu arada Tuzla'nın fiyatı değişti) o kalem
 * yazılmaz, artık tabanı izlemiyorsa, şubede satılmıyorsa (menüden kaldırılmış) atlanır. Tuzla'nın zamanlı fiyatı
 * panele henüz gelmemiş kalem (homeAhead) yazılmaz: şubeye eski taban yazılırdı. Fiyat hiçbir kalemde değişmez (pinRow).
 * Zaman aşımına uğrayan site yazımı da kayda girer (`unsure`: sitede yapılmış olabilir; geri alma önce siteyle eşitler)
 */
export async function pinBranchPrices(user: { name: string }, branchId: string, seen: PinSeen): Promise<PinResult> {
  const deadline = Date.now() + DEADLINE_MS;
  const at = serverNow();
  const t = Date.parse(at);
  const out: PinResult = { at, applied: [], failed: [], skipped: [], siteDown: false };
  const actor = `${user.name} (Sabitleme)`;
  const names = new Map<string, string>();
  let record = await loadPinRecord(branchId);
  const save = async (site: { id: string; unsure?: boolean }[], panel: { id: number }[]) => {
    if (!site.length && !panel.length) return;
    record = mergePinRecord(record, { at, by: user.name, site, panel });
    await savePinRecord(branchId, record);
  };

  // Panel aşaması (tek işlem, hızlı): kaydı hemen yazılır
  const panelDone: { id: number }[] = [];
  await runPanel(
    seen.panel,
    (tx, item) =>
      writePanelBranchRow(tx, {
        saleItemId: item.saleItemId,
        branchId,
        effectiveFrom: at,
        by: actor,
        make: (base, rows, member) => {
          if (!member.onMenu) throw new Skip("Şubenin menüsünden kaldırılmış");
          const row = pinRow(base, rows, t);
          if (!row) throw new Skip("Şubenin kendi fiyatı zaten var");
          if (!samePin(item, row)) throw new UserError(CHANGED_ERROR);
          return row;
        },
      }),
    out,
    {
      applied: (item, name) => {
        panelDone.push({ id: item.saleItemId });
        out.applied.push({ name, price: { M: item.M, L: item.L } });
      },
      failed: () => {},
    },
  );
  await save([], panelDone);

  // Site aşaması: yazılanlar (ve zaman aşımına uğrayanlar) ne olursa olsun kayda girer
  const siteDone: { id: string; unsure?: boolean }[] = [];
  try {
    await runSite(
      seen.site,
      (item) =>
        writeBranchRow(
          actor,
          {
            siteMenuId: item.id,
            branch: branchId,
            effectiveFrom: at,
            make: (siteItem, rows, homeRows) => {
              names.set(item.id, siteItem.name);
              const row = sitePinRow(branchId, t, siteItem, rows, homeRows);
              if (!samePin(item, row)) throw new UserError(CHANGED_ERROR);
              return row;
            },
          },
          "sabitlenmedi",
        ),
      out,
      names,
      {
        applied: (item, name) => {
          siteDone.push({ id: item.id });
          out.applied.push({ name, price: { M: item.M, L: item.L } });
        },
        failed: (item, e) => {
          if (e && timedOut(e)) siteDone.push({ id: item.id, unsure: true });
        },
      },
      deadline,
    );
  } finally {
    await save(siteDone, []);
  }
  return out;
}

/** Şubeye eklerken sabitlemenin sonucu (pinAddedBranch) */
export type AddPinResult =
  /** Gerek yok: ana şube, ilk şube, siteye bağlı olmayan şube, seçenek kalemi, şubenin kendi fiyatı var ya da kalem orada satılmıyor */
  | { kind: "none" }
  /** Şubenin bugünkü fiyatı (TL) kendi satırı oldu; fiyat değişmedi */
  | { kind: "pinned"; price: SlotPrices }
  /** Yazılmadı ya da yazıldığı doğrulanamadı; neden ve metin AddPinFailure'da (src/lib/prices/pin.ts) */
  | ({ kind: "failed" } & AddPinFailure);

/**
 * P5-Ş1-b: siteye bağlı kalem bir şubenin menüsüne eklendikten sonra (site üyeliği kabul etti, src/server/site-menu/listed.ts
 * › writeSiteListed) kalem başka bir şubede de satılıyorsa eklenen şubenin bugünkü fiyatı kendi satırı olur (pinsOnAdd;
 * P5-Ş1'in bağlı ürün karşılığı, src/server/menu/sale-items.ts › setSaleItemBranches). Sabitleme'nin site yolu: satır
 * sitePinRow'la (pinRow, homeAhead; fiyat değişmez), imzalı yazım ve kopya writeBranchRow'dan (fiyat bağı kuralı dahil; yeni
 * uç yok). Satır kopyadan kurulduğu için önce kopyanın taze olduğu kanıtlanır: sitenin üyelik yanıtındaki şube görünümü
 * (`view`) kopyanın tabanı ve şubenin fiyatıyla aynı olmalı (pinFreshness). Değilse, Tuzla'nın zamanlı fiyatı panele
 * gelmemişse ya da site 409 `stale` derse yazılmaz, panel siteyi yeniden okur (pullSoon) ve kullanıcı eşitlenince
 * Sabitleme'den yeniden dener. Kim "Ad (şubeye eklenirken)", an "Hemen". Sabitleme'nin kaydına girmez: Fiyatlar'daki
 * "Geri al" bu satırı geri almaz (P5-Ş1 gibi). Yalnız siteye bağlı şubede (siteBagli). Hata atmaz: şube zaten eklenmiştir;
 * yazılamazsa nedeni döner (eylem söyler ve İşlem geçmişine yazar). `branches`: eklemeden sonra kalemi listeleyen şubeler
 */
export async function pinAddedBranch(
  user: { name: string },
  input: { siteMenuId: string; branch: string; branches: readonly string[]; view: SiteBranchView | null },
): Promise<AddPinResult> {
  try {
    const [state, branches] = await Promise.all([readMenuSyncState(), listBranches()]);
    const target = branches.find((b) => b.id === input.branch);
    if (!target || !siteBagli(target)) return { kind: "none" };
    if (!pinsOnAdd({ branch: input.branch, homeBranch: state.homeBranch, sellingAfter: input.branches })) return { kind: "none" };
    // Seçenek kaleminin fiyatı şubeye göre değişmez (Sabitleme'nin listesine de girmez)
    if (OPTION_MENU_ITEM_IDS.includes(input.siteMenuId)) return { kind: "none" };
    // Site şube fiyatını kabul etmiyor: Sabitleme kartı da siteye bağlı kalemi listelemez (metin o yolu önermez)
    if (!state.writesBranchPrice) return { kind: "failed", why: "unsupported" };
    const at = serverNow();
    const t = Date.parse(at);
    const seen: { price?: SlotPrices } = {};
    await writeBranchRow(
      pinOnAddActor(user.name),
      {
        siteMenuId: input.siteMenuId,
        branch: input.branch,
        effectiveFrom: at,
        make: (siteItem, rows, homeRows) => {
          // Önce tazelik: kopya bir değişikliği kaçırmışsa (taban ya da şubenin sitedeki kendi satırı) yazılmaz. Neden, biliniyorsa
          // Tuzla'nın panele gelmemiş zamanlı fiyatı (homeAhead)
          const fresh = pinFreshness({ base: siteItem, rows, t }, input.view);
          if (fresh !== "fresh") {
            throw new StaleCopy(homeAhead(siteItem, homeRows, t) ? PIN_STALE_REASON.homeAhead : fresh === "unknown" ? PIN_STALE_REASON.unknown : PIN_STALE_REASON.different);
          }
          const row = sitePinRow(input.branch, t, siteItem, rows, homeRows);
          seen.price = { M: fromMinor(row.priceMinor), L: fromMinor(row.priceMinorL) };
          return row;
        },
      },
      PIN_ON_ADD_CONSEQUENCE,
    );
    return seen.price ? { kind: "pinned", price: seen.price } : { kind: "none" };
  } catch (e) {
    if (e instanceof Skip) return { kind: "none" };
    const stale = e instanceof StaleCopy ? e.message : e instanceof HomeAheadError ? PIN_STALE_REASON.homeAhead : staleRefusal(e) ? PIN_STALE_REASON.row : null;
    if (stale !== null || timedOut(e)) {
      await pullSoon(false);
      return stale !== null ? { kind: "failed", why: "stale", reason: stale } : { kind: "failed", why: "unsure" };
    }
    if (e instanceof UserError) return { kind: "failed", why: "error", reason: e.message };
    console.error("[sube-ekle-sabitle] site yazımı", e);
    return { kind: "failed", why: "error", reason: "İşlem tamamlanamadı" };
  }
}

/**
 * P5-Ş1-c: yeni bağlı ürün birden çok site şubesiyle açılınca (src/server/site-menu/create.ts › createSiteProduct; ör.
 * Tuzla ve Marina birlikte) ana şube dışındaki şubelerin bugünkü fiyatı kendi satırı olur: her şube için pinAddedBranch
 * (aynı kurallar: ana şube ve ilk şube değil, kendi fiyatı ezilmez, tazelik kanıtı, aynı hata dili). Kalem açmanın
 * yanıtında şubenin görünümü yok: kanıt, kalem açıldıktan sonra okunan ve kopyaya yazılan sitenin listesi
 * (`list`; listBranchView). Hata atmaz; yalnız bir şey yazılan ya da yazılamayan şubeler döner
 */
export async function pinCreatedBranches(
  user: { name: string },
  input: { siteMenuId: string; list: SiteMenuList },
): Promise<{ branch: string; result: Exclude<AddPinResult, { kind: "none" }> }[]> {
  const item = input.list.items.find((i) => i.id === input.siteMenuId);
  const out: { branch: string; result: Exclude<AddPinResult, { kind: "none" }> }[] = [];
  if (!item?.branches) return out;
  for (const branch of item.branches) {
    const rows = input.list.branchPrices ? rowsOf(input.list.branchPrices, item.id, branch) : null;
    const view = listBranchView(item, rows, Date.now());
    const result = await pinAddedBranch(user, { siteMenuId: item.id, branch, branches: item.branches, view });
    if (result.kind !== "none") out.push({ branch, result });
  }
  return out;
}

/**
 * Yeniden denemek işe yarar mı: sitenin hatası (ağ, zaman aşımı, 5xx, 409), bağlantı ya da duyuru eksikliği, aynı
 * saniyede iki satır. Kalem artık yoksa (GoneError) ya da kural reddettiyse hayır: kayıttan düşer, "Geri al" onu
 * yeniden denemez
 */
function retryable(e: unknown): boolean {
  if (e === null) return true;
  if (e instanceof GoneError) return false;
  if (!(e instanceof UserError)) return true;
  return pushFailureOf(e) !== null || e.message === BRANCH_ROW_BUSY || e.message.startsWith("Site ");
}

/**
 * Şubenin geri alınmamış sabitlemelerini geri alır: kalemin geçerli satırı sabitleme satırıysa sabitlemeden önceki
 * satır şimdi yeniden yazılır (unpinPlan; kalem yine tabanı izler). Arada fiyatı değişen kaleme dokunulmaz. Zaman
 * aşımına uğramış yazımı olan kayıtta önce siteyle eşitlenir (satır sitede yazıldıysa kopyaya gelir). Yeniden denenebilir
 * hatası olan kalem kayıtta kalır ("Geri al" yalnız onları yeniden dener); kalmayınca kayıt geri alınmış olur. Geri alma
 * kendisi geri alınmaz
 */
export async function unpinBranchPrices(user: { name: string }, branchId: string): Promise<PinResult & { record: PinRecord }> {
  const deadline = Date.now() + DEADLINE_MS;
  const record = await loadPinRecord(branchId);
  if (!record || record.undoneAt || (!record.site.length && !record.panel.length)) throw new UserError("Geri alınacak sabitleme yok; sayfayı yenileyin");
  const now = serverNow();
  const t = Date.parse(now);
  if (!(t > Date.parse(record.at))) throw new UserError("Sabitleme az önce yazıldı; bir saniye sonra tekrar deneyin");
  if (record.site.some((e) => e.unsure)) {
    try {
      await syncSiteMenu("manual");
    } catch (e) {
      console.error("[sube-sabitle] geri alma öncesi eşitleme", e);
    }
  }
  const out: PinResult = { at: now, applied: [], failed: [], skipped: [], siteDown: false };
  const actor = `${user.name} (Sabitleme geri alındı)`;
  const names = new Map<string, string>();
  // Kayıtta kalanlar: başta hepsi; yazılan, atlanan ve yeniden denenmeyecek kalem düşer (beklenmedik hatada kalanlar korunur)
  const leftSite = new Map(record.site.map((e) => [e.id, e]));
  const leftPanel = new Map(record.panel.map((e) => [e.id, e]));
  const plan = <R extends { priceMinor: number | null; priceMinorL: number; effectiveFrom: string }>(rows: readonly R[], ats: readonly string[]) => {
    const p = unpinPlan(rows, ats, t);
    if (p.kind === "skip") throw new Skip(p.reason);
    return p.row;
  };
  const finish = async () => {
    const done = !leftSite.size && !leftPanel.size;
    await savePinRecord(branchId, done ? { ...record, undoneAt: now } : { ...record, site: [...leftSite.values()], panel: [...leftPanel.values()] });
  };
  try {
    await runPanel(
      record.panel.map((e) => ({ saleItemId: e.id, ats: e.ats })),
      (tx, item) => writePanelBranchRow(tx, { saleItemId: item.saleItemId, branchId, effectiveFrom: now, by: actor, make: (_base, rows) => plan(rows, item.ats) }),
      out,
      {
        applied: (item, name) => {
          leftPanel.delete(item.saleItemId);
          out.applied.push({ name });
        },
        skipped: (item) => leftPanel.delete(item.saleItemId),
        failed: (item, e) => {
          if (!retryable(e)) leftPanel.delete(item.saleItemId);
        },
      },
    );
    await runSite(
      record.site.map((e) => ({ id: e.id, ats: e.ats })),
      (item) =>
        writeBranchRow(
          actor,
          {
            siteMenuId: item.id,
            branch: branchId,
            effectiveFrom: now,
            make: (siteItem, rows) => {
              names.set(item.id, siteItem.name);
              return plan(rows, item.ats);
            },
          },
          "geri alınmadı",
        ),
      out,
      names,
      {
        applied: (item, name) => {
          leftSite.delete(item.id);
          out.applied.push({ name });
        },
        skipped: (item) => leftSite.delete(item.id),
        failed: (item, e) => {
          if (!retryable(e)) leftSite.delete(item.id);
        },
      },
      deadline,
    );
  } finally {
    await finish();
  }
  return { ...out, record };
}
