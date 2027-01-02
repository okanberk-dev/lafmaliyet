import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { posEnv } from "@/lib/asilpos/env";
import { envSyncSecret } from "@/lib/asilpos/request";
import {
  ANA_SUBE_ZAMAN_ENGELI,
  fiyatHatasi,
  fiyatOzeti,
  gecerlilik,
  govdeOzeti,
  hata,
  IPTAL_YOK,
  iptalOzeti,
  kalemGorunumu,
  kalemTutar,
  KASAYA_ULASMAZ_ENGELI,
  parseUzaktanIstek,
  sabitlemeNotu,
  sabitlenenHataEki,
  SATIRSIZ_ENGELI,
  SECENEK_ENGELI,
  takipciKipi,
  UZAKTAN_BIRLIKTE_ROLU,
  UZAKTAN_TAKIPCI,
  UZAKTAN_FIYAT_MAX_BODY,
  UZAKTAN_FIYAT_RATE,
  UZAKTAN_ISTEK_ISLENIYOR_MS,
  UZAKTAN_ISTEK_SAKLAMA_MS,
  UZAKTAN_ROLLERI,
  uzaktanIstekKey,
  uzaktanKisi,
  yarin0500,
  type KalemGirdisi,
  type KalemGorunumu,
  type KalemRef,
  type UzaktanFiyat,
  type UzaktanHata,
  type UzaktanIptal,
  type UzaktanOku,
} from "@/lib/asilpos/uzaktan-fiyat";
import { anaParaSubesi } from "@/lib/branches";
import { verifySignature } from "@/lib/karaoke/signature";
import { slotRows } from "@/lib/menu/sale-items";
import { menuIsaret, posMenuKasaKey } from "@/lib/menu/pos-menu";
import { UZAKTAN_PANEL_ANAHTARI_ENV, ISARET_ANAHTARI_MIN } from "@/lib/menu/isaret-tasiyici";
import { branchPriceAt, HOME_BRANCH_ID, homeFollowers, homeOthers, OPTION_MENU_ITEM_IDS, rowsOf, siteSellsAt, type HomeFollower, type HomeOther } from "@/lib/prices/branch";
import { pushFailureOf } from "@/lib/prices/bulk";
import type { PriceSource } from "@/lib/prices/history";
import { pinRow } from "@/lib/prices/pin";
import type { SiteMenuItem } from "@/lib/site-menu/schema";
import { fromMinor, toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { logActivity } from "@/server/actions/log";
import { resolvePosCaller } from "@/server/asilpos/branch";
import { readMenuDurumu } from "@/server/asilpos/menu";
import { createLimiter } from "@/server/auth/rate-limit";
import { listBranches, listBranchesTam } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { yoneticiKitlesi } from "@/server/notify/reachable";
import { cancelPanelBranchPrice, writePanelBranchPrice } from "@/server/menu/sale-items";
import { CHANGED_ERROR } from "@/server/prices/batch";
import { cancelBranchPrice, writeBranchPrice } from "@/server/prices/branch-write";
import { pinBranchPrices } from "@/server/prices/pin";
import { PriceChangedError, writeSalePrice } from "@/server/prices/write";
import { lockMenu, readBranchPrices, readMenuSyncState, readSiteSnapshot } from "@/server/site-menu/sync";
import { UserError } from "@/server/user-error";

/**
 * AsilPOS Uzaktan'ın fiyat ucu `POST /api/asilpos/uzaktan/menu` (P7-a; docs/ASILPOS.md › Uzaktan'ın fiyat ucu; tasarım
 * docs/planlar/k5-p7-tasarim.md §4). Uzaktan'ın bulutu panelin anahtarıyla (`ASILPOS_UZAKTAN_PANEL_SECRET`, menü işaretinin
 * ters yönü) imzalı ister; kasa bu uca hiç gelmez (kasa anahtarıyla imzalı istek 403). Saf kurallar
 * src/lib/asilpos/uzaktan-fiyat.ts.
 *
 * - `oku`: şubenin kalemleri; her kalemin şu anki fiyatı, kendi fiyatı mı, anı gelmemiş satırları ve özeti (`surum`).
 * - `fiyat`: bir kalemin şubedeki fiyatı, Hemen ya da bir andan (ör. Yarın 05:00). Yazım panelin bugünkü çekirdekleriyle:
 *   sitesiz (panel) kalemde her şubede (Tuzla dahil) panelin şube fiyatı satırı (`writePanelBranchPrice`, menü kilidi
 *   altında); siteli kalemde ana şube dışı şubede önce sitenin şube fiyatı (`writeBranchPrice`); ana şubede (Tuzla) siteli
 *   kalemin fiyatı tabandır: önce site, sonra panel (`writeSalePrice`, kaynak "Uzaktan'dan"); ileri an aşağıda. Kim: panelin
 *   kullanıcısının adı + " (Uzaktan)". Çekirdekler menü işaretini oynatır; kasa fiyatı bugünkü yollarla alır.
 * - Yetki her istekte panelde yeniden denetlenir: `actor.email` etkin bir yönetici (`users.role = admin`) olmalı ve
 *   Uzaktan'daki rolü sahip ya da yönetici. Uzaktan'a güvenilmez.
 * - Çakışma: `surum` tutmazsa hiçbir şey yazılmaz (409 `stale` + güncel kalem); çekirdekler de okumadan sonraki değişikliği
 *   yakalar (`expectFrom`, menü kilidi).
 * - Aynı `requestId` (48 saat) ilk başarılı yanıtı aynen döner: zaman aşımından sonra "Tekrar dene" ikinci satır yazmaz.
 * - Şubeler bağımsız (PR-P1): Tuzla'nın tabanı yazılırken tabanı izleyen şube `takipci: "sabitle"` ile önce bugünkü
 *   fiyatında sabitlenir (Sabitleme'nin yolu, pinBranchPrices); `birlikte` (onlar da değişsin; eski `tabanOnay: true` de)
 *   yalnız sahibin. Kasası menüyü panelden almayan şubede (kip `site`) sitesiz kalemin fiyatı kasaya ulaşmaz: yazılmaz
 *   (KASAYA_ULASMAZ_ENGELI).
 * - Uzaktan dalga 2: ana şubede (Tuzla) siteli kalemin zamanlı fiyatı sitenin Tuzla satırıdır (site `writes.homeBranchPrice`
 *   duyurduysa; Fiyatlar › Şube fiyatı'nın yolu, `writeBranchPrice`); `oku` Tuzla'nın anı gelmemiş satırlarını da
 *   gösterir. `iptal`: anı gelmemiş satır geri alınır (siteli kalemde `cancelBranchPrice`, sitesizde
 *   `cancelPanelBranchPrice`); Tuzla'nın satırı tabanı izleyen başka şubeyi de etkiliyorsa yalnız sahip iptal eder.
 *   Yetenek `oku`'nun `iptal: true` alanıyla duyurulur.
 */

type Env = Readonly<Record<string, string | undefined>>;
type Exec = Pick<DB, "execute">;

export interface UzaktanIstegi {
  method: string;
  url: URL;
  body: string;
  timestamp: string | null;
  signature: string | null;
  contentLength?: string | null;
}

export interface UzaktanYaniti {
  status: number;
  body: Record<string, unknown>;
}

const limiter = createLimiter(UZAKTAN_FIYAT_RATE);

/** Sayacı sıfırlar (testler için) */
export const uzaktanFiyatSayaciniSifirla = () => limiter.reset();

/**
 * Panelin anahtarları: şimdiki ve (geçerliyse) önceki. Şimdiki tanımsız ya da kısaysa `yok`; kasaların ortam anahtarıyla
 * (ortak ya da eski tek kasa) aynıysa `gecersiz`. Şubelerin saklanan anahtarları istekte ayrıca denenir (aşağıda)
 */
export function panelAnahtarlari(env: Env = process.env): { durum: "yok" } | { durum: "gecersiz" } | { durum: "tamam"; anahtarlar: string[] } {
  const simdiki = (env[UZAKTAN_PANEL_ANAHTARI_ENV] ?? "").trim();
  if (simdiki.length < ISARET_ANAHTARI_MIN) return { durum: "yok" };
  // Kasaların ortam anahtarları ve sitenin anahtarı: hiçbiriyle aynı olamaz
  const kasa = new Set(
    [posEnv("CLOUD_SECRET", env as Record<string, string | undefined>), envSyncSecret(env as Record<string, string | undefined>), env.KARAOKE_SYNC_SECRET].map((v) => (v ?? "").trim()).filter(Boolean),
  );
  if (kasa.has(simdiki)) return { durum: "gecersiz" };
  const onceki = (env[`${UZAKTAN_PANEL_ANAHTARI_ENV}_ONCEKI`] ?? "").trim();
  const gecerliOnceki = onceki.length >= ISARET_ANAHTARI_MIN && onceki !== simdiki && !kasa.has(onceki);
  return { durum: "tamam", anahtarlar: gecerliOnceki ? [simdiki, onceki] : [simdiki] };
}

const yanit = (h: UzaktanHata): UzaktanYaniti => ({ status: h.status, body: h.body });

/** Para birimi Türk lirası olmayan şubenin reddi (oku, fiyat ve iptal) */
const UZAKTAN_YABANCI_PARA = "Bu şubenin para birimi Türk lirası değil: Uzaktan'dan fiyatı henüz okunmaz ve değişmez";

/** İsteğin tamamı: imza, gövde, şube, kişi; sonra `oku` ya da `fiyat` */
export async function serveUzaktanMenu(req: UzaktanIstegi, db: DB = getDb(), env: Env = process.env, now: Date = new Date()): Promise<UzaktanYaniti> {
  if (req.method !== "POST") return yanit(hata(405, "Yalnız POST", "method_not_allowed"));
  const anahtar = panelAnahtarlari(env);
  if (anahtar.durum === "yok") return yanit(hata(503, `Uzaktan'ın fiyat ucu kapalı (${UZAKTAN_PANEL_ANAHTARI_ENV} tanımlı değil)`, "not_configured"));
  if (anahtar.durum === "gecersiz") return yanit(hata(503, `${UZAKTAN_PANEL_ANAHTARI_ENV} bir kasa ya da sitenin anahtarıyla aynı olamaz`, "panel_key_invalid"));
  if (Number(req.contentLength ?? "0") > UZAKTAN_FIYAT_MAX_BODY || Buffer.byteLength(req.body, "utf8") > UZAKTAN_FIYAT_MAX_BODY) return yanit(hata(413, "Gövde çok büyük", "too_large"));
  const imza = { method: req.method, url: req.url, body: req.body, timestamp: req.timestamp, signature: req.signature, now: now.getTime() };
  const panelinki = anahtar.anahtarlar.some((k) => verifySignature(k, imza));
  // Kasanın anahtarıyla imzalı istek (ya da bir şubenin anahtarı panelinkiyle aynı): gövde okunmaz. Kasa fiyat yazamaz
  const kasa = await resolvePosCaller(imza, db, env as Record<string, string | undefined>, now.getTime());
  if (kasa.branchId !== null) return yanit(hata(403, "Bu uç yalnız AsilPOS Uzaktan'ın anahtarıyla", "forbidden"));
  if (!panelinki) return yanit(hata(401, "İmza geçersiz", "unauthorized"));

  const parsed = parseUzaktanIstek(req.body);
  if (!parsed.ok) return yanit(parsed.hata);
  const istek = parsed.istek;
  // yönetici-kapsamı: tam-kutuk makine ucu, oturumu yok; kişinin şubeleri aşağıda ayrıca sorulur
  const branch = (await listBranchesTam(db)).find((b) => b.id === istek.branch && b.active && b.kind === "fiziksel");
  if (!branch) return yanit(hata(400, "Şube açık bir şube değil", "invalid", { field: "branch" }));
  // Para birimi Türk lirası olmayan şube (Kenya; P9): kalemin tabanı ve Uzaktan'ın tutarları Türk lirası. O şubenin fiyatı
  // buradan okunmaz ve yazılmaz (lira tabanı şilin diye gösterilmez, sabitlenmez); fiyat ekranlarıyla birlikte açılır (P10)
  if (!anaParaSubesi(branch)) return yanit(hata(400, UZAKTAN_YABANCI_PARA, "invalid", { field: "branch" }));
  if (!(UZAKTAN_ROLLERI as readonly string[]).includes(istek.actor.role)) return yanit(hata(403, "Fiyatı yalnız sahip ya da yönetici değiştirir", "not_admin"));
  const [user] = await db
    .select({ id: s.users.id, name: s.users.name, gorur: yoneticiKitlesi(branch.id).mapWith(Boolean) })
    .from(s.users)
    .where(and(sql`lower(${s.users.email}) = ${istek.actor.email}`, eq(s.users.active, true), eq(s.users.role, "admin")))
    .limit(1);
  if (!user) return yanit(hata(403, "Bu e-posta Asil yönetim panelinde etkin bir yönetici değil: fiyat panelde yönetici olan kişiyle değişir", "not_admin"));
  // Şubelerle sınırlı yönetici (docs/ROLLER.md) yalnız kendi şubesinin fiyatını okur ve yazar; kod aynı, kasa değişmez
  if (!user.gorur) return yanit(hata(403, "Bu şube bu yöneticinin şubeleri arasında değil", "not_admin"));

  if (istek.op === "oku") return oku(db, istek, branch, now);
  if (!limiter.hit(istek.actor.email, now.getTime())) return yanit(hata(429, "Çok sık fiyat değiştirildi; biraz sonra tekrar deneyin", "rate_limited", { retryAfter: 600 }));
  const kisi = { id: user.id, name: uzaktanKisi(user.name) };
  if (istek.op === "iptal") return kayitli(db, istek, now, () => iptal(db, istek, branch, kisi, now));
  return kayitli(db, istek, now, () => subeFiyatiYaz(db, istek, branch, kisi, now));
}

// ---------------------------------------------------------------- Okuma

/** Ana şubede siteli kalemin satılıp satılmadığı sitenin kalemindedir; eski sitede (alan yok) yalnız ana şube */
/** Sitenin kalemi şubede satılıyor mu (Fiyatlar › Şube fiyatı ile ortak kural, src/lib/prices/branch.ts › siteSellsAt) */
const siteSatiyor = (item: SiteMenuItem, branchId: string) => siteSellsAt(item, branchId);

/**
 * Şubenin kalemleri (yazımın gördüğü kaynaklardan: siteli kalemde sitenin kopyası, sitesizde panelin satırları). Ana
 * şubede (Tuzla) siteli kalemin satırları yalnız anı gelmemiş Tuzla satırlarıdır (site #337): anı gelen satırı site
 * tabana işler, panel onu tabanın kendisi olarak alır; anı geçip henüz işlenmemiş satır sayılmaz (Hemen yazımı ve
 * görünüm bugünkü taban üzerinden kalır)
 */
export async function subeKalemleri(db: DB, branchId: string, ref?: KalemRef, now: Date = new Date()): Promise<KalemGirdisi[]> {
  const home = branchId === HOME_BRANCH_ID;
  const [snapshot, prices, state, saleItems] = await Promise.all([
    readSiteSnapshot(db),
    readBranchPrices(db),
    home ? readMenuSyncState(db) : null,
    db
      .select({ id: s.saleItems.id, name: s.saleItems.name, siteMenuId: s.saleItems.siteMenuId, menuRemovedAt: s.saleItems.menuRemovedAt })
      .from(s.saleItems)
      .where(isNull(s.saleItems.archivedAt)),
  ]);
  const bySite = new Map(saleItems.filter((i) => i.siteMenuId).map((i) => [i.siteMenuId!, i]));
  const out: KalemGirdisi[] = [];

  // Siteli kalemler: taban sitenin kalemi, satırlar sitenin (ana şubede satır yok: fiyat tabanın kendisi)
  const siteItems = snapshot.items.filter((i) => siteSatiyor(i, branchId) && (!ref || kalemTutar(ref, { saleItemId: bySite.get(i.id)?.id ?? null, siteMenuId: i.id })));
  const homeProducts = home && siteItems.length
    ? await db
        .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot })
        .from(s.products)
        .where(inArray(s.products.siteMenuId, siteItems.map((i) => i.id)))
    : [];
  for (const item of siteItems) {
    const base = { priceMinor: item.priceMinor, priceMinorL: item.priceMinorL > 0 ? item.priceMinorL : 0 };
    let engel: string | null = null;
    if (!home && OPTION_MENU_ITEM_IDS.includes(item.id)) engel = SECENEK_ENGELI;
    if (home && !slotRows(homeProducts.filter((p) => p.siteMenuId === item.id)).M) engel = SATIRSIZ_ENGELI;
    out.push({
      saleItemId: bySite.get(item.id)?.id ?? null,
      siteMenuId: item.id,
      ad: item.name,
      base,
      rows: home
        ? state?.writesHomeBranchPrice
          ? rowsOf(prices.rows, item.id, branchId).filter((r) => Date.parse(r.effectiveFrom) > now.getTime())
          : []
        : rowsOf(prices.rows, item.id, branchId),
      engel,
      // Tuzla'nın zamanlı fiyatı sitenin Tuzla satırıdır: site duyurmadıysa yalnız Hemen. Duyurduysa da `zamanli` eski kasa
      // için nedenini korur (notsuz zamanlı pencere açılmasın); yeni kasa `anaZamanli` ile açar
      zamanEngeli: home ? ANA_SUBE_ZAMAN_ENGELI : null,
      anaZamanli: home && !!state?.writesHomeBranchPrice,
    });
  }

  // Sitesiz (panel) kalemler: şubenin menüsünde, kaldırılmamış; taban panelin satırı, satırlar panelin
  if (ref && ref.siteMenuId) return out;
  const panelIds = saleItems.filter((i) => !i.siteMenuId && i.menuRemovedAt === null && (!ref || String(i.id) === ref.id)).map((i) => i.id);
  if (!panelIds.length) return out;
  const [members, products, rows] = await Promise.all([
    db
      .select({ saleItemId: s.saleItemBranches.saleItemId })
      .from(s.saleItemBranches)
      .where(and(eq(s.saleItemBranches.branchId, branchId), eq(s.saleItemBranches.onMenu, true), inArray(s.saleItemBranches.saleItemId, panelIds))),
    db
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price, saleItemId: s.products.saleItemId })
      .from(s.products)
      .where(inArray(s.products.saleItemId, panelIds)),
    db
      .select({
        saleItemId: s.saleItemBranchPrices.saleItemId,
        priceMinor: s.saleItemBranchPrices.priceMinor,
        priceMinorL: s.saleItemBranchPrices.priceMinorL,
        effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
        createdBy: s.saleItemBranchPrices.createdBy,
      })
      .from(s.saleItemBranchPrices)
      .where(and(eq(s.saleItemBranchPrices.branchId, branchId), inArray(s.saleItemBranchPrices.saleItemId, panelIds))),
  ]);
  const memberIds = new Set(members.map((m) => m.saleItemId));
  // Kasası menüyü siteden alan şube (kip `site`): kasanın menü ucu bu kipte kalem göndermez, sitesiz kalemin fiyatı kasaya
  // hiç ulaşmaz (src/server/asilpos/menu.ts › servePosMenu). Görünür ama yazılamaz
  const kasayaUlasmaz = memberIds.size > 0 && (await readMenuDurumu(db, branchId)).kaynak === "site";
  for (const it of saleItems) {
    if (!memberIds.has(it.id)) continue;
    const slots = slotRows(products.filter((p) => p.saleItemId === it.id));
    if (!slots.M) continue;
    out.push({
      saleItemId: it.id,
      siteMenuId: null,
      ad: it.name,
      base: { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 },
      rows: rows
        .filter((r) => r.saleItemId === it.id)
        .map((r) => ({ priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: r.effectiveFrom.toISOString(), createdBy: r.createdBy })),
      engel: kasayaUlasmaz ? KASAYA_ULASMAZ_ENGELI : null,
      zamanEngeli: null,
    });
  }
  return out;
}

/** Kasanın son raporu (menü ucunun sorgusundan: uyguladığı işaret ve kip); yoksa null */
async function kasaRaporu(db: Exec, branchId: string): Promise<{ uygulanan: string | null; kip: string | null; at: string | null } | null> {
  const rows = (await db.execute(sql`select value from integration_state where key = ${posMenuKasaKey(branchId)} limit 1`)) as unknown as { value: unknown }[];
  const v = rows[0]?.value;
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? x : null);
  return { uygulanan: str(o.uygulanan), kip: str(o.kip), at: str(o.at) };
}

async function isaretOf(db: Exec, branchId: string, now: Date): Promise<string> {
  const d = await readMenuDurumu(db, branchId, now);
  return menuIsaret(d.mark.n, d.p);
}

async function oku(db: DB, istek: UzaktanOku, branch: { id: string; name: string }, now: Date): Promise<UzaktanYaniti> {
  const [kalemler, isaret, kasa] = await Promise.all([subeKalemleri(db, branch.id, istek.item, now), isaretOf(db, branch.id, now), kasaRaporu(db, branch.id)]);
  const yarin = yarin0500(now);
  return {
    status: 200,
    body: {
      ok: true,
      v: 1,
      branch: branch.id,
      branchName: branch.name,
      home: branch.id === HOME_BRANCH_ID,
      now: now.toISOString(),
      isaret,
      kasa,
      yarin0500: yarin.iso,
      yarin0500Etiket: yarin.etiket,
      // Bu panelin bildiği `takipci` değerleri (PR-P1): Uzaktan iki seçenekli pencereyi yalnız bu alan varken gösterir; eski
      // panel alanı bilmez, `takipci`'yi düşürür
      takipci: [...UZAKTAN_TAKIPCI],
      // Bekleyen satırın iptali (`op: "iptal"`, Uzaktan dalga 2): Uzaktan iptal düğmesini yalnız bu alan varken gösterir
      iptal: true,
      items: kalemler.map((k) => kalemGorunumu(k, now)).sort((a, b) => a.ad.localeCompare(b.ad, "tr")),
    },
  };
}

// ---------------------------------------------------------------- Yazım

type IstekKaydi = { durum: "isleniyor"; ozet: string; at: string } | { durum: "tamam"; ozet: string; at: string; yanit: UzaktanYaniti };

/**
 * İstek kimliğini sahiplenir: yeni ise `yeni`; aynı gövdeyle tamamlanmışsa saklanan yanıt; işleniyorsa ya da başka gövdeyle
 * kullanılmışsa 409. İki dakikadan eski "işleniyor" (çöken istek) devralınır. 48 saatten eski kayıtlar bu sırada silinir
 */
async function istegiSahiplen(db: Exec, istek: UzaktanFiyat | UzaktanIptal, now: Date): Promise<{ yeni: true } | { yeni: false; yanit: UzaktanYaniti }> {
  const key = uzaktanIstekKey(istek.requestId);
  const ozet = govdeOzeti(istek);
  await db.execute(sql`delete from integration_state where key like 'uzaktan_fiyat:%' and updated_at < ${new Date(now.getTime() - UZAKTAN_ISTEK_SAKLAMA_MS).toISOString()}::timestamptz`);
  const kayit = JSON.stringify({ durum: "isleniyor", ozet, at: now.toISOString() });
  const eski = new Date(now.getTime() - UZAKTAN_ISTEK_ISLENIYOR_MS).toISOString();
  const rows = (await db.execute(sql`
    insert into integration_state (key, value) values (${key}, ${kayit}::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()
      where integration_state.value ->> 'durum' = 'isleniyor' and integration_state.value ->> 'ozet' = ${ozet} and (integration_state.value ->> 'at') < ${eski}
    returning key`)) as unknown as { key: string }[];
  if (rows.length) return { yeni: true };
  const cur = (await db.execute(sql`select value from integration_state where key = ${key}`)) as unknown as { value: IstekKaydi }[];
  const v = cur[0]?.value;
  if (!v) return istegiSahiplen(db, istek, now);
  if (v.ozet !== ozet) return { yeni: false, yanit: yanit(hata(409, "Bu istek kimliği başka bir değişiklikte kullanıldı", "duplicate")) };
  if (v.durum === "tamam") return { yeni: false, yanit: v.yanit };
  return { yeni: false, yanit: yanit(hata(409, "Bu değişiklik şu an yazılıyor; birkaç saniye sonra yeniden bakın", "in_progress")) };
}

async function istegiBitir(db: Exec, requestId: string, ozet: string | null, sonuc: UzaktanYaniti | null, now: Date): Promise<void> {
  const key = uzaktanIstekKey(requestId);
  if (!sonuc || !ozet) {
    await db.execute(sql`delete from integration_state where key = ${key} and value ->> 'durum' = 'isleniyor'`);
    return;
  }
  const value = JSON.stringify({ durum: "tamam", ozet, at: now.toISOString(), yanit: sonuc });
  await db.execute(sql`update integration_state set value = ${value}::jsonb, updated_at = now() where key = ${key}`);
}

/** Yazım çekirdeğinin hatası → yanıt: siteye ulaşılamadı 502, site kapalı 503, okumadan sonra değişti 409, kural 422 */
async function cekirdekHatasi(e: unknown, db: DB, branchId: string, ref: KalemRef, now: Date): Promise<UzaktanYaniti> {
  if (!(e instanceof UserError)) throw e;
  const guncel = async () => {
    const k = (await subeKalemleri(db, branchId, ref, now))[0];
    return k ? kalemGorunumu(k, now) : null;
  };
  if (e instanceof PriceChangedError || e.message === CHANGED_ERROR) return yanit(hata(409, "Fiyat panelde bu arada değişti; güncel fiyata bakıp yeniden deneyin", "stale", { item: await guncel() }));
  const f = pushFailureOf(e);
  if (f?.kind === "off") return yanit(hata(503, e.message, "not_configured"));
  // Sitede bu arada değişti (sitenin 409 `stale`'i; panel kopyasını yeniledi): güncel kalemle
  if (f?.kind === "http" && f.status === 409) return yanit(hata(409, e.message, "stale", { item: await guncel() }));
  if (f && (f.kind === "network" || f.kind === "timeout" || (f.kind === "http" && (f.status >= 500 || f.status === 401 || f.status === 403 || f.status === 429)))) {
    return yanit(hata(502, e.message, "site", { item: await guncel() }));
  }
  return yanit(hata(422, e.message, "rule"));
}

/** İstek kimliğiyle bir kez: yazım ya da iptal; başarılı yanıt 48 saat saklanır (aynı kimliğin yeniden denemesi onu alır) */
async function kayitli(db: DB, istek: UzaktanFiyat | UzaktanIptal, now: Date, isle: () => Promise<UzaktanYaniti>): Promise<UzaktanYaniti> {
  const sahip = await istegiSahiplen(db, istek, now);
  if (!sahip.yeni) return sahip.yanit;
  let sonuc: UzaktanYaniti | null = null;
  try {
    sonuc = await isle();
    return sonuc;
  } finally {
    // Yalnız başarılı yanıt saklanır: hata (site kapalı, çakışma) aynı kimlikle yeniden denenebilir
    const ok = sonuc && sonuc.status === 200 ? sonuc : null;
    await istegiBitir(db, istek.requestId, ok ? govdeOzeti(istek) : null, ok, now).catch((e: unknown) => console.error("[asilpos uzaktan-fiyat] istek kaydı yazılamadı:", e instanceof Error ? e.message : e));
  }
}

/** Fiyat yazımının çekirdeğe giren kısmı: Uzaktan'ın isteği ve panelin Menü sayfası (src/server/menu/menu-fiyati.ts) */
export type FiyatYazimi = Pick<UzaktanFiyat, "item" | "set" | "effectiveFrom" | "surum" | "takipci" | "tabanOnay"> & { actor: { role: string } };

/** Yazımın yeri, yalnız söz ve kaynak: İşlem geçmişindeki ad, sabitleme kaydının başı, fiyat geçmişindeki kaynak. Kural aynı */
export interface FiyatKanali {
  islem: string;
  sabitlemeOnu: string;
  kaynak: PriceSource;
}

const UZAKTAN_KANALI: FiyatKanali = { islem: "Uzaktan'dan fiyat", sabitlemeOnu: "Uzaktan'dan ", kaynak: "uzaktan" };

/**
 * Bir kalemin bir şubedeki fiyatı: Uzaktan'ın `fiyat` isteğinin ve panelin Menü sayfasının tek çekirdeği. Yetkiyi, şubeyi ve
 * para birimini çağıran denetler (burada yalnız tabanı izleyen şubenin kapsamı: kapsamDisiIzleyen)
 */
export async function subeFiyatiYaz(
  db: DB,
  istek: FiyatYazimi,
  branch: { id: string; name: string },
  kisi: { id: number; name: string },
  now: Date,
  kanal: FiyatKanali = UZAKTAN_KANALI,
): Promise<UzaktanYaniti> {
  const home = branch.id === HOME_BRANCH_ID;
  const k = (await subeKalemleri(db, branch.id, istek.item, now))[0];
  // Kasada açılmış (kaynağı boş) ürünün panelde karşılığı yok: fiyatı kasada değişir (kasanın `urun.duzenle`'si). Kasa bu ürünü
  // panele göndermez; gönderirse de burada hiçbir şey yazılmaz (Marina'daki ikiz ürünler: yerel TEA ↔ siteli Tea)
  if (!k) return yanit(hata(404, "Bu ürünün Asil yönetim panelinde bu şubede karşılığı yok (kasada açılmış ürün olabilir): fiyatı kasada değişir", "item_not_found"));
  const gorunum = kalemGorunumu(k, now);
  if (gorunum.surum !== istek.surum) return yanit(hata(409, "Fiyat panelde bu arada değişti; güncel fiyata bakıp yeniden deneyin", "stale", { item: gorunum }));
  if (k.engel) return yanit(hata(422, k.engel, "rule"));
  const sinir = fiyatHatasi(istek.set, gorunum.tekBoy);
  if (sinir) return yanit(hata(422, sinir, "rule"));
  const gec = gecerlilik(istek.effectiveFrom, now);
  if (!gec.ok) return yanit(hata(422, gec.error, "rule"));
  if (!gec.hemen && k.zamanEngeli && !k.anaZamanli) return yanit(hata(422, k.zamanEngeli, "home_timed"));

  const set = { ...(istek.set.priceMinor !== undefined ? { M: fromMinor(istek.set.priceMinor) } : {}), ...(istek.set.priceMinorL !== undefined ? { L: fromMinor(istek.set.priceMinorL) } : {}) };
  const t = Date.parse(gec.iso);
  const onceki = branchPriceAt(k.base, k.rows, t);
  const oncekiP = { priceMinor: onceki.priceMinor, priceMinorL: onceki.priceMinorL };
  let sonraki = oncekiP;
  let siteyeYazildi = false;
  let degisti = true;
  let sabitlenen: { id: string; ad: string }[] = [];

  try {
    if (!k.siteMenuId) {
      // Sitesiz kalem: panelin şube fiyatı satırı (her şubede, Tuzla dahil); özet menü kilidi altında yeniden denetlenir
      const w = await db.transaction(async (tx) => {
        await lockMenu(tx);
        const again = (await subeKalemleri(tx as unknown as DB, branch.id, istek.item, now))[0];
        if (!again || kalemGorunumu(again, now).surum !== istek.surum) throw new PriceChangedError("Fiyat bu arada değişti", 0);
        return writePanelBranchPrice(tx, { saleItemId: k.saleItemId!, branchId: branch.id, effectiveFrom: gec.iso, set, by: kisi.name, now });
      });
      if (w.kind === "none") degisti = false;
      else sonraki = { priceMinor: toMinor(w.after.M), priceMinorL: toMinor(w.after.L) };
    } else if (!home) {
      // Siteli kalem, ana şube dışı: önce site (görülen değer: şubenin o andaki fiyatı)
      const w = await writeBranchPrice(kisi, { siteMenuId: k.siteMenuId, branch: branch.id, effectiveFrom: gec.iso, set, expectFrom: { M: fromMinor(oncekiP.priceMinor), L: fromMinor(oncekiP.priceMinorL) } }, "fiyat değişmedi");
      if (w.kind === "none") degisti = false;
      else {
        sonraki = { priceMinor: toMinor(w.after.M), priceMinorL: toMinor(w.after.L) };
        siteyeYazildi = true;
      }
    } else if (!gec.hemen) {
      // Ana şube, siteli kalem, ileri an: sitenin Tuzla satırı (zamanEngeli yukarıda site duyurmadıysa reddetti)
      const r = await tabanZamanliYaz(db, istek, k, kisi, oncekiP, branch, gec.iso, kanal);
      if ("yanit" in r) return r.yanit;
      degisti = r.degisti;
      sonraki = r.sonraki;
      siteyeYazildi = r.site;
      sabitlenen = r.sabitlenen;
    } else {
      const r = await tabanYaz(db, istek, k, kisi, oncekiP, branch, kanal);
      if ("yanit" in r) return r.yanit;
      degisti = r.degisti;
      sonraki = r.sonraki;
      siteyeYazildi = r.site;
      sabitlenen = r.sabitlenen;
    }
  } catch (e) {
    return cekirdekHatasi(e, db, branch.id, istek.item, now);
  }

  const mesaj = fiyatOzeti({ sube: branch.name, ad: k.ad, hemen: gec.hemen, iso: gec.iso, onceki: oncekiP, sonraki }) + sabitlemeNotu(sabitlenen);
  if (degisti) await logActivity(kisi, kanal.islem, mesaj, { branchId: branch.id });
  const fresh = (await subeKalemleri(db, branch.id, istek.item, now))[0];
  return {
    status: 200,
    body: {
      ok: true,
      degisti,
      mesaj: degisti ? mesaj : `${branch.name} · ${k.ad}: şubenin o andaki fiyatı zaten bu`,
      onceki: oncekiP,
      sonraki,
      effectiveFrom: gec.iso,
      hemen: gec.hemen,
      siteyeYazildi,
      sabitlenen,
      isaret: await isaretOf(db, branch.id, new Date()),
      item: fresh ? kalemGorunumu(fresh, now) : null,
    },
  };
}

/** Tuzla'nın değişen boylarında tabanı izleyen şubeler (homeFollowers; Fiyatlar › Şube fiyatı ile ortak kural), panelin son kopyasından */
async function tabaniIzleyenler(
  db: DB,
  k: KalemGirdisi,
  slots: readonly SiteMenuSlot[],
  next: { priceMinor: number; priceMinorL: number },
  t: number,
): Promise<{ others: HomeOther[]; followers: HomeFollower[] }> {
  const [snapshot, prices, branches] = await Promise.all([readSiteSnapshot(db), readBranchPrices(db), listBranches(db)]);
  const item = snapshot.items.find((i) => i.id === k.siteMenuId);
  if (!item) return { others: [], followers: [] };
  // Boy boy: şubenin o boyda kendi fiyatı yoksa (L'si 0 olan satır L'de tabanı izler) ya da planlı bir satırla tabana
  // dönecekse taban o şubeyi de değiştirir
  const others = homeOthers(item, prices.rows, branches);
  return { others, followers: homeFollowers({ base: k.base, others, slots, at: t, next }) };
}

/**
 * Şubelerle sınırlı yönetici (docs/ROLLER.md): Tuzla'nın fiyatı (yazım, sabitleme, bekleyen satırın iptali) onun olmayan bir
 * şubeyi de etkiliyorsa yazılmaz, seçimi ve Uzaktan'daki rolü ne olursa olsun; etkilenen şube söylenmez. Kod `not_admin`,
 * kasanın ve Uzaktan'ın bildiği kod. Bütün şubeleri gören yöneticide null, bugünkü kural sürer
 */
async function kapsamDisiIzleyen(db: DB, kisi: { id: number }, izleyen: { followers: readonly { id: string }[] }, sube: { name: string }): Promise<UzaktanYaniti | null> {
  if (!izleyen.followers.length) return null;
  const [r] = await db
    .select({ hepsi: sql`${and(...izleyen.followers.map((f) => yoneticiKitlesi(f.id)))}`.mapWith(Boolean) })
    .from(s.users)
    .where(eq(s.users.id, kisi.id));
  if (r?.hepsi) return null;
  return yanit(hata(403, `${sube.name} fiyatı bu üründe bu yöneticinin şubeleri dışındaki bir şubeyi de etkiler; hiçbir şey değişmedi. Asıl yöneticiye başvurun`, "not_admin"));
}

const subeAdlari = (subeler: readonly { ad: string }[]) => subeler.map((b) => b.ad).join(", ");

/**
 * `sabitle`: tabanı izleyen her şube bugünkü fiyatında sabitlenir (Sabitleme'nin yolu, src/server/prices/pin.ts ›
 * pinBranchPrices: şubenin kendi satırı "Hemen", fiyat değişmez, Fiyatlar › Sabitleme'den geri alınabilir). Önce
 * sabitlemenin yeteceği denenir (satır eklenmiş gibi homeFollowers yeniden): planlı "tabana dön" satırı olan şube
 * sabitlemeyle korunmaz, o zaman hiçbir şey yazılmaz (409 `sabitlenemedi`). Bir şube sabitlenemezse taban yazılmaz
 * (site kapalı 502 `site`, öteki neden 409 `sabitlenemedi`); sabitlenmiş olanlar kalır (fiyatları değişmedi). Sonunda
 * izleyenler yeniden okunur: hâlâ biri varsa (bu arada değişti) taban yazılmaz
 */
async function takipcileriSabitle(
  db: DB,
  k: KalemGirdisi,
  kisi: { id: number; name: string },
  ana: { id: string; name: string },
  izleyen: { others: HomeOther[]; followers: HomeFollower[] },
  slots: readonly SiteMenuSlot[],
  next: { priceMinor: number; priceMinorL: number },
  kanal: FiyatKanali,
  /** Tuzla'nın yeni fiyatının anı (Hemen: şimdi; zamanlı yazımda ileri an): izleyenler o anda denetlenir */
  at: number = Date.now(),
): Promise<{ yanit: UzaktanYaniti } | { sabitlenen: { id: string; ad: string }[] }> {
  // Sabitleme satırı şimdi yazılır (bugünkü fiyat); yetip yetmediği Tuzla'nın değişeceği anda denetlenir
  const t = Date.now();
  const anIso = new Date(t).toISOString();
  const denetimAni = Math.max(at, t);
  const plan = izleyen.followers.map((f) => {
    const other = izleyen.others.find((o) => o.id === f.id);
    return { id: f.id, ad: f.name, row: other ? pinRow(k.base, other.rows, t) : null };
  });
  const sanki = izleyen.others.map((o) => {
    const p = plan.find((x) => x.id === o.id);
    return p?.row ? { ...o, rows: [...o.rows, { priceMinor: p.row.priceMinor, priceMinorL: p.row.priceMinorL, effectiveFrom: anIso }] } : o;
  });
  const korunmaz = homeFollowers({ base: k.base, others: sanki, slots, at: denetimAni, next }).map((b) => ({ id: b.id, ad: b.name }));
  if (korunmaz.length) {
    const adlar = subeAdlari(korunmaz);
    return {
      yanit: yanit(
        hata(409, `${adlar} şubesinde bu ürünün fiyatı ileride tabana dönecek (planlı satır): bugünkü fiyatında sabitlemek onu korumaz. ${ana.name} fiyatı değişmedi; önce ${adlar} şubesinin planlı fiyatını değiştirin`, "sabitlenemedi", {
          subeler: korunmaz,
        }),
      ),
    };
  }

  const sabitlenen: { id: string; ad: string }[] = [];
  for (const p of plan) {
    if (!p.row) continue;
    const r = await pinBranchPrices({ name: kisi.name }, p.id, { site: [{ id: k.siteMenuId!, M: fromMinor(p.row.priceMinor), L: fromMinor(p.row.priceMinorL) }], panel: [] });
    if (r.applied.length) {
      sabitlenen.push({ id: p.id, ad: p.ad });
      await logActivity(kisi, "Şube fiyatı sabitlendi", `${p.ad} · ${k.ad}: ${kanal.sabitlemeOnu}${ana.name} fiyatı değişmeden önce bugünkü fiyatı şubenin kendi fiyatı oldu (fiyat değişmedi)`, { branchId: p.id });
      continue;
    }
    if (r.failed.length) {
      const neden = r.failed.map((f) => f.reason).join("; ");
      const ek = { subeler: [{ id: p.id, ad: p.ad }], sabitlenen };
      const metin = `${p.ad} şubesinin bugünkü fiyatı sabitlenemedi (${neden}); ${ana.name} fiyatı değişmedi${sabitlenenHataEki(sabitlenen)}`;
      if (r.siteDown) return { yanit: yanit(hata(502, metin, "site", ek)) };
      return { yanit: yanit(hata(409, metin, "sabitlenemedi", ek)) };
    }
    // Atlandı (bu arada kendi fiyatı yazıldı ya da artık satılmıyor): aşağıdaki yeniden okuma karar verir
  }

  const kalan = (await tabaniIzleyenler(db, k, slots, next, Math.max(at, Date.now()))).followers.map((b) => ({ id: b.id, ad: b.name }));
  if (kalan.length) {
    const adlar = subeAdlari(kalan);
    return {
      yanit: yanit(hata(409, `${adlar} şubesinin fiyatı sabitlenemedi; ${ana.name} fiyatı değişmedi${sabitlenenHataEki(sabitlenen)}. Güncel fiyata bakıp yeniden deneyin`, "sabitlenemedi", { subeler: kalan, sabitlenen })),
    };
  }
  return { sabitlenen };
}

/**
 * Ana şubede siteli kalemin tabanı (Tuzla'nın fiyatı sitenin kalemidir): M sonra L, her biri önce siteye
 * (`writeSalePrice`, kaynak "Uzaktan'dan"). Değişen boyu kendi fiyatıyla tutmayan başka şube de etkilenecekse (bugün ya
 * da planlı "tabana dön" satırından sonra) istekteki davranış (takipciKipi): `sabitle` önce onları bugünkü fiyatında
 * sabitler (takipcileriSabitle), `birlikte` (ya da eski `tabanOnay`) onları da değiştirir (yalnız sahip; yönetici 403
 * `not_owner`), ikisi de yoksa 409 `taban_etkiler` (sessiz değişmesin). Sabitlemeden sonraki her hata yanıtında `sabitlenen`. Boyların panel satırları yazımdan önce denetlenir (sabitlemeden de önce); M yazılıp
 * L yazılamazsa yanıt bunu söyler (`kismi`, güncel kalem) ve İşlem geçmişine düşer
 */
async function tabanYaz(
  db: DB,
  istek: FiyatYazimi,
  k: KalemGirdisi,
  kisi: { id: number; name: string },
  onceki: { priceMinor: number; priceMinorL: number },
  sube: { id: string; name: string },
  kanal: FiyatKanali,
): Promise<{ yanit: UzaktanYaniti } | { degisti: boolean; sonraki: { priceMinor: number; priceMinorL: number }; site: boolean; sabitlenen: { id: string; ad: string }[] }> {
  const want = { M: istek.set.priceMinor ?? onceki.priceMinor, L: istek.set.priceMinorL ?? onceki.priceMinorL };
  const degisecek = (["M", "L"] as const).filter((slot) => (slot === "M" ? want.M !== onceki.priceMinor : onceki.priceMinorL > 0 && want.L !== onceki.priceMinorL));
  if (!degisecek.length) return { degisti: false, sonraki: onceki, site: false, sabitlenen: [] };
  const next = { priceMinor: want.M, priceMinorL: want.L };
  const kip = takipciKipi(istek);

  const izleyen = await tabaniIzleyenler(db, k, degisecek, next, Date.now());
  const kapali = await kapsamDisiIzleyen(db, kisi, izleyen, sube);
  if (kapali) return { yanit: kapali };
  if (izleyen.followers.length) {
    const etkilenen = izleyen.followers.map((b) => ({ id: b.id, ad: b.name }));
    const adlar = subeAdlari(etkilenen);
    if (kip === "sor") {
      return {
        yanit: yanit(
          hata(409, `${adlar} şubesinde bu ürünün kendi fiyatı yok: ana şubenin fiyatı değişirse ${adlar} şubesinde de değişir. Yine de değiştirilsin mi?`, "taban_etkiler", { subeler: etkilenen }),
        ),
      };
    }
    // Öteki şubeyi de değiştirmek yalnız sahibin: `takipci: "birlikte"` de eski `tabanOnay: true` de (bugün kurulu Uzaktan'ın
    // "Yine de değiştir"i). Uzaktan da denetler; panel ona güvenmez. Hiçbir şey yazılmaz
    if (kip === "birlikte" && istek.actor.role !== UZAKTAN_BIRLIKTE_ROLU) {
      return { yanit: yanit(hata(403, `${adlar} şubesinin fiyatını da birlikte değiştirmeyi yalnız sahip onaylayabilir; ${sube.name} fiyatı değişmedi`, "not_owner", { subeler: etkilenen })) };
    }
  }

  // Değişecek her boyun panel satırı yazımdan (ve sabitlemeden) önce (yarım yazım olmasın)
  const slots = slotRows(await db.select().from(s.products).where(eq(s.products.siteMenuId, k.siteMenuId!)));
  for (const slot of degisecek) {
    if (!slots[slot]) return { yanit: yanit(hata(422, slot === "L" ? "Bu ürünün L boyu panelde bağlı değil" : "Bu ürünün Asil yönetim panelinde satırı yok", "rule")) };
  }

  let sabitlenen: { id: string; ad: string }[] = [];
  if (kip === "sabitle" && izleyen.followers.length) {
    const r = await takipcileriSabitle(db, k, kisi, sube, izleyen, degisecek, next, kanal);
    if ("yanit" in r) return r;
    sabitlenen = r.sabitlenen;
  }

  const sonraki = { ...onceki };
  let site = false;
  const yazilan: ("M" | "L")[] = [];
  for (const slot of degisecek) {
    try {
      // Yeniden okunur: öteki boy az önce yazıldıysa satır güncel olsun (docs/FIYATLAR.md › Site ile birlikte). Görülen
      // değer panelin satırıdır (yazım onu koşullu günceller); istemcinin bayatlığını `surum` zaten yakaladı
      const [row] = await db.select().from(s.products).where(eq(s.products.id, slots[slot]!.id));
      if (!row) throw new UserError("Ürün bulunamadı");
      const w = await writeSalePrice(kisi, row, fromMinor(want[slot]), { source: kanal.kaynak, consequence: "fiyat değişmedi", expectFrom: row.price });
      if (slot === "M") sonraki.priceMinor = toMinor(w.price);
      else sonraki.priceMinorL = toMinor(w.price);
      site = site || w.site;
      yazilan.push(slot);
    } catch (e) {
      if (!yazilan.length && !sabitlenen.length) throw e;
      if (!yazilan.length) {
        // Sabitleme yazıldı, Tuzla'nın hiçbir boyu yazılamadı: sabitleme kalır (fiyatı değişmedi), yanıt bunu da söyler
        const r = e instanceof UserError ? await cekirdekHatasi(e, db, HOME_BRANCH_ID, istek.item, new Date()) : yanit(hata(500, "İşlem tamamlanamadı", "server_error"));
        if (!(e instanceof UserError)) console.error("[asilpos uzaktan-fiyat] taban yazılamadı:", e instanceof Error ? e.message : e);
        return { yanit: { status: r.status, body: { ...r.body, error: `${String(r.body.error)}${sabitlenenHataEki(sabitlenen)}`, sabitlenen } } };
      }
      // M yazıldı, L yazılamadı: yazılanı söyle ve kaydet
      const r = e instanceof UserError ? await cekirdekHatasi(e, db, HOME_BRANCH_ID, istek.item, new Date()) : yanit(hata(500, "İşlem tamamlanamadı", "server_error"));
      if (!(e instanceof UserError)) console.error("[asilpos uzaktan-fiyat] L yazılamadı:", e instanceof Error ? e.message : e);
      await logActivity(kisi, kanal.islem, `${fiyatOzeti({ sube: sube.name, ad: k.ad, hemen: true, iso: new Date().toISOString(), onceki, sonraki })} (yalnız M; L yazılamadı)${sabitlemeNotu(sabitlenen)}`, { branchId: sube.id });
      const fresh = (await subeKalemleri(db, sube.id, istek.item, new Date()))[0];
      return {
        yanit: {
          status: r.status,
          body: { ...r.body, error: `M fiyatı yazıldı, L yazılamadı: ${String(r.body.error)}${sabitlenenHataEki(sabitlenen)}`, kismi: { priceMinor: sonraki.priceMinor }, sabitlenen, item: fresh ? kalemGorunumu(fresh, new Date()) : null },
        },
      };
    }
  }
  return { degisti: true, sonraki, site, sabitlenen };
}

/** Değişen boylar: M ya da (iki boylu kalemde) L, `onceki`'den farklıysa */
function degisenBoylar(onceki: { priceMinor: number; priceMinorL: number }, want: { M: number; L: number }): ("M" | "L")[] {
  return (["M", "L"] as const).filter((slot) => (slot === "M" ? want.M !== onceki.priceMinor : onceki.priceMinorL > 0 && want.L !== onceki.priceMinorL));
}

/**
 * Ana şubede siteli kalemin zamanlı fiyatı (Uzaktan dalga 2): sitenin Tuzla satırı (`writeBranchPrice`, Fiyatlar › Şube
 * fiyatı'nın yolu; site `writes.homeBranchPrice` duyurmadıysa çekirdek reddeder). Öteki şubeler Hemen'deki kuralla, ama
 * Tuzla'nın değişeceği anda (`at`): tabanı o anda izleyen şube varken `sabitle` önce onu bugünkü fiyatında sabitler,
 * `birlikte` yalnız sahibin, seçim yoksa 409 `taban_etkiler`. Satır yazılamazsa sabitleme kalır (yanıtta `sabitlenen`).
 * Yalnız L değişse de satır M'yi o andaki değeriyle taşır (planBranchPrice)
 */
async function tabanZamanliYaz(
  db: DB,
  istek: FiyatYazimi,
  k: KalemGirdisi,
  kisi: { id: number; name: string },
  onceki: { priceMinor: number; priceMinorL: number },
  sube: { id: string; name: string },
  iso: string,
  kanal: FiyatKanali,
): Promise<{ yanit: UzaktanYaniti } | { degisti: boolean; sonraki: { priceMinor: number; priceMinorL: number }; site: boolean; sabitlenen: { id: string; ad: string }[] }> {
  const at = Date.parse(iso);
  const want = { M: istek.set.priceMinor ?? onceki.priceMinor, L: istek.set.priceMinorL ?? onceki.priceMinorL };
  const degisecek = degisenBoylar(onceki, want);
  if (!degisecek.length) return { degisti: false, sonraki: onceki, site: false, sabitlenen: [] };
  const next = { priceMinor: want.M, priceMinorL: want.L };
  const kip = takipciKipi(istek);
  const izleyen = await tabaniIzleyenler(db, k, degisecek, next, at);
  const kapali = await kapsamDisiIzleyen(db, kisi, izleyen, sube);
  if (kapali) return { yanit: kapali };
  if (izleyen.followers.length) {
    const etkilenen = izleyen.followers.map((b) => ({ id: b.id, ad: b.name }));
    const adlar = subeAdlari(etkilenen);
    if (kip === "sor") {
      return { yanit: yanit(hata(409, `${adlar} şubesinde bu ürünün kendi fiyatı yok: ana şubenin fiyatı değişirse ${adlar} şubesinde de değişir. Yine de değiştirilsin mi?`, "taban_etkiler", { subeler: etkilenen })) };
    }
    if (kip === "birlikte" && istek.actor.role !== UZAKTAN_BIRLIKTE_ROLU) {
      return { yanit: yanit(hata(403, `${adlar} şubesinin fiyatını da birlikte değiştirmeyi yalnız sahip onaylayabilir; ${sube.name} fiyatı değişmedi`, "not_owner", { subeler: etkilenen })) };
    }
  }
  let sabitlenen: { id: string; ad: string }[] = [];
  if (kip === "sabitle" && izleyen.followers.length) {
    const r = await takipcileriSabitle(db, k, kisi, sube, izleyen, degisecek, next, kanal, at);
    if ("yanit" in r) return r;
    sabitlenen = r.sabitlenen;
  }
  const set = { ...(istek.set.priceMinor !== undefined ? { M: fromMinor(istek.set.priceMinor) } : {}), ...(istek.set.priceMinorL !== undefined ? { L: fromMinor(istek.set.priceMinorL) } : {}) };
  try {
    const w = await writeBranchPrice(kisi, { siteMenuId: k.siteMenuId!, branch: sube.id, effectiveFrom: iso, set, expectFrom: { M: fromMinor(onceki.priceMinor), L: fromMinor(onceki.priceMinorL) } }, "fiyat değişmedi");
    if (w.kind === "none") return { degisti: false, sonraki: onceki, site: false, sabitlenen };
    return { degisti: true, sonraki: { priceMinor: toMinor(w.after.M), priceMinorL: toMinor(w.after.L) }, site: true, sabitlenen };
  } catch (e) {
    if (!sabitlenen.length) throw e;
    // Sabitleme yazıldı, Tuzla'nın satırı yazılamadı: sabitleme kalır (fiyatı değişmedi), yanıt bunu da söyler
    const r = e instanceof UserError ? await cekirdekHatasi(e, db, HOME_BRANCH_ID, istek.item, new Date()) : yanit(hata(500, "İşlem tamamlanamadı", "server_error"));
    if (!(e instanceof UserError)) console.error("[asilpos uzaktan-fiyat] Tuzla satırı yazılamadı:", e instanceof Error ? e.message : e);
    return { yanit: { status: r.status, body: { ...r.body, error: `${String(r.body.error)}${sabitlenenHataEki(sabitlenen)}`, sabitlenen } } };
  }
}

/**
 * Ana şube dışında siteli kalemin satırı iptal edilince şube (bir boyda) tabanı izlemeye döner mi, ve o aralıkta ana
 * şubenin (Tuzla) bekleyen satırı tabanı değiştirecek mi: değiştirecekse iptal Tuzla'nın bekleyen fiyatını bu şubeye de
 * geçirir (sessizce değil: yalnız sahip). Aralık satırın anından şubenin bir sonraki kendi satırına dek; denetim satırın
 * anında ve Tuzla'nın bu aralıktaki her bekleyen satırının anında (homeFollowers). Geçerse ret metni, geçmezse null
 */
async function anaSubeGecerMi(
  db: DB,
  k: KalemGirdisi,
  branch: { id: string; name: string },
  satir: KalemGirdisi["rows"][number],
  t: number,
  now: Date,
): Promise<string | null> {
  const ana = (await subeKalemleri(db, HOME_BRANCH_ID, { siteMenuId: k.siteMenuId! }, now))[0];
  if (!ana || !ana.rows.length) return null;
  const kalan = k.rows.filter((r) => r !== satir);
  const son = Math.min(...k.rows.map((r) => Date.parse(r.effectiveFrom)).filter((x) => Number.isFinite(x) && x > t), Number.POSITIVE_INFINITY);
  const anlar = [t, ...ana.rows.map((r) => Date.parse(r.effectiveFrom)).filter((x) => Number.isFinite(x) && x > t && x < son)];
  for (const x of anlar) {
    const next = branchPriceAt(ana.base, ana.rows, x);
    const slots = degisenBoylar(k.base, { M: next.priceMinor, L: next.priceMinorL });
    const izleyen = homeFollowers({ base: k.base, others: [{ id: branch.id, name: branch.name, rows: [...kalan] }], slots, at: x, next: { priceMinor: next.priceMinor, priceMinorL: next.priceMinorL } });
    if (izleyen.length) {
      return `${branch.name} için bekleyen fiyat iptal edilince ${branch.name} bu üründe ana şubenin fiyatını izler; ana şubenin bekleyen fiyatı da ${branch.name} şubesine geçer. Bunu yalnız sahip iptal edebilir; hiçbir şey değişmedi`;
    }
  }
  return null;
}

/**
 * Bekleyen satırın iptali (Uzaktan dalga 2; `op: "iptal"`). Kalem ve `surum` okumadaki gibi olmalı (409 `stale`), satır
 * anı gelmemiş olmalı (409 `stale`, IPTAL_YOK). Ana şubede (Tuzla) siteli kalemin satırı tabanı izleyen başka şubenin o
 * andaki fiyatını da değiştirecekse (homeFollowers, satırın anında) iptal onların da fiyatını değiştirir: yalnız sahip
 * (403 `not_owner` + `subeler`; sahibin kuralı: başka şubeyi etkileyen değişiklik yalnız sahibin). Siteli kalemde önce
 * site (`cancelBranchPrice`), sitesizde panelin satırı menü kilidi altında (`cancelPanelBranchPrice`, özet yeniden
 * denetlenir). İşlem geçmişinde "Uzaktan'dan fiyat iptali"
 */
async function iptal(db: DB, istek: UzaktanIptal, branch: { id: string; name: string }, kisi: { id: number; name: string }, now: Date): Promise<UzaktanYaniti> {
  const home = branch.id === HOME_BRANCH_ID;
  const k = (await subeKalemleri(db, branch.id, istek.item, now))[0];
  if (!k) return yanit(hata(404, "Bu ürünün Asil yönetim panelinde bu şubede karşılığı yok (kasada açılmış ürün olabilir)", "item_not_found"));
  const gorunum = kalemGorunumu(k, now);
  if (gorunum.surum !== istek.surum) return yanit(hata(409, "Fiyat panelde bu arada değişti; güncel fiyata bakıp yeniden deneyin", "stale", { item: gorunum }));
  if (k.engel) return yanit(hata(422, k.engel, "rule"));
  const t = Date.parse(istek.effectiveFrom);
  const satir = k.rows.find((r) => Date.parse(r.effectiveFrom) === t);
  if (!satir || !(t > now.getTime())) return yanit(hata(409, IPTAL_YOK, "stale", { item: gorunum }));

  if (home && k.siteMenuId) {
    const ile = branchPriceAt(k.base, k.rows, t);
    const olmadan = branchPriceAt(k.base, k.rows.filter((r) => r !== satir), t);
    const boylar = degisenBoylar(olmadan, { M: ile.priceMinor, L: ile.priceMinorL });
    const izleyen = await tabaniIzleyenler(db, k, boylar, olmadan, t);
    const kapali = await kapsamDisiIzleyen(db, kisi, izleyen, branch);
    if (kapali) return kapali;
    if (izleyen.followers.length && istek.actor.role !== UZAKTAN_BIRLIKTE_ROLU) {
      const etkilenen = izleyen.followers.map((b) => ({ id: b.id, ad: b.name }));
      const adlar = subeAdlari(etkilenen);
      return yanit(hata(403, `${adlar} şubesinde bu ürünün kendi fiyatı yok: ${branch.name} için bekleyen fiyatın iptali ${adlar} şubesinin o andaki fiyatını da değiştirir. Bunu yalnız sahip iptal edebilir; hiçbir şey değişmedi`, "not_owner", { subeler: etkilenen }));
    }
  }
  if (!home && k.siteMenuId && istek.actor.role !== UZAKTAN_BIRLIKTE_ROLU) {
    const anaGecer = await anaSubeGecerMi(db, k, branch, satir, t, now);
    if (anaGecer) return yanit(hata(403, anaGecer, "not_owner", { subeler: [{ id: branch.id, ad: branch.name }] }));
  }

  try {
    if (!k.siteMenuId) {
      await db.transaction(async (tx) => {
        await lockMenu(tx);
        const again = (await subeKalemleri(tx as unknown as DB, branch.id, istek.item, now))[0];
        if (!again || kalemGorunumu(again, now).surum !== istek.surum) throw new PriceChangedError("Fiyat bu arada değişti", 0);
        await cancelPanelBranchPrice(tx, { saleItemId: k.saleItemId!, branchId: branch.id, effectiveFrom: satir.effectiveFrom, now });
      });
    } else {
      await cancelBranchPrice(kisi, { siteMenuId: k.siteMenuId, branch: branch.id, effectiveFrom: satir.effectiveFrom });
    }
  } catch (e) {
    return cekirdekHatasi(e, db, branch.id, istek.item, now);
  }

  const iso = new Date(t).toISOString();
  const mesaj = iptalOzeti({ sube: branch.name, ad: k.ad, iso, satir });
  await logActivity(kisi, "Uzaktan'dan fiyat iptali", mesaj, { branchId: branch.id });
  const fresh = (await subeKalemleri(db, branch.id, istek.item, new Date()))[0];
  return {
    status: 200,
    body: { ok: true, iptal: true, mesaj, effectiveFrom: iso, isaret: await isaretOf(db, branch.id, new Date()), item: fresh ? kalemGorunumu(fresh, new Date()) : null },
  };
}

export type { KalemGorunumu };
