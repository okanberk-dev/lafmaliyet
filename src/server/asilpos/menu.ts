import "server-only";

import { createHash } from "node:crypto";

import { eq, inArray, sql } from "drizzle-orm";

import { ASILPOS_VERSION } from "@/lib/asilpos/day";
import { checkAsilposRequest, wrongBranchBody } from "@/lib/asilpos/request";
import { POS_MENU_GROUP } from "@/lib/branch-settings/groups";
import { anaPlanDurumu, anaPlanSubesi, type PlanFiyati, type PlanKalemi } from "@/lib/menu/ana-sube-plani";
import {
  etagTutuyor,
  menuEtag,
  menuIsaret,
  menuKaynagiOku,
  parsePosMenuQuery,
  POS_MENU_RATE,
  POS_MENU_RETRY_AFTER_S,
  posMenuContent,
  posMenuKasaKey,
  posMenuPage,
  posMenuStateKey,
  priceEpoch,
  readPosMenuMark,
  type MenuKaynagi,
  type PosMenuContent,
  type PosMenuMark,
  yeniSubeMenuKaynagi,
} from "@/lib/menu/pos-menu";
import { posMenuImageBase, siteGorselAdresi } from "@/lib/menu/urun-gorseli";
import type { BranchMenu } from "@/lib/menu/sale-items";
import { HOME_BRANCH_ID } from "@/lib/prices/branch";
import { isTuruOf } from "@/lib/sube-tipi";
import { createLimiter } from "@/server/auth/rate-limit";
import { lockGroup, putBranchSetting, resolveBranchSetting } from "@/server/branch-settings";
import { getDb, schema as s, type DB } from "@/server/db";
import { loadBranchMenu, touchBranchMenu } from "@/server/menu/sale-items";
import { perakendeKasaMenusu } from "@/server/perakende/kasa-menu";
import { siteUrl } from "@/server/site-link";

/**
 * Kasanın menü ucu `GET /api/panel/pos/menu`'nün çekirdeği (docs/ASILPOS.md › Kasanın menü ucu; tasarım
 * docs/planlar/kasa-menu-panelden.md §3, §5.1). Makine ucu: yalnız şubenin kasa anahtarıyla imzalı istek, oturumla
 * açılmaz. Şube anahtardan tanınır; sorgudaki `sube` yalnız denetimdir.
 *
 * - **Kip** (`kaynak`): şubenin ayarı (branch_settings › `pos.menu`), varsayılan `site`. `site` kipinde yanıtın
 *   `items`'ı ve `categories`'i boştur: kasa hiçbir ürünü yazmaz, kaldırmaz; yalnız kipi öğrenir (o kipteki kasa zaten
 *   istek atmaz).
 * - **İşaret** `"<n>.<p>"`: `n` şubenin yazım sayacı (touchBranchMenu), `p` şubenin geçmiş son fiyat anı (saniye).
 *   `ETag` aynı değerdir; `If-None-Match` tutuyorsa 304.
 * - **Kendini onarma:** her istekte içeriğin özeti saklananla karşılaştırılır. Sayaç ve fiyat anı aynıyken özet
 *   farklıysa bir yazım yolu işareti unutmuştur: sayaç o anda artar, günlüğe uyarı düşer. Yazım özeti boşaltır, fiyat anı
 *   geçince özet yenilenir: ikisi de uyarı değildir. Sayaç içerikten ÖNCE okunur: yanıtın içeriği taşıdığı işaretten
 *   eski olamaz (yarışta kasa en kötü aynı içeriği bir kez daha çeker).
 * - **Ana şubenin planı** (T20; src/lib/menu/ana-sube-plani.ts): kip `panel` iken bağlı kalemin Tuzla'da planlanmış ama
 *   sitenin tabana henüz işlemediği fiyatı sitenin son kopyasından okunur; anı gelince site ulaşılamasa da yanıtta yeni
 *   fiyat gider, `p` ve `nextPriceAt` da onu sayar. Öbür kiplerde, mağazada ve lirayla satmayan şubede hiç okunmaz.
 * - Maliyet, reçete, kâr ve Tükendi gitmez (maliyet ayrı uçta: `GET /api/panel/pos/urunler`).
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Exec = Pick<DB, "execute">;

/** Şubenin menü durumu: kip, sayaç ve fiyat anları */
export interface MenuDurumu {
  kaynak: MenuKaynagi;
  mark: PosMenuMark;
  /** Şubenin geçmiş son fiyat anı, saniye (hiç yoksa 0) */
  p: number;
  /** Şubenin sıradaki fiyat anı (ISO); yoksa null */
  nextPriceAt: string | null;
  /** Ana şubenin anı gelmiş, tabana işlenmemiş planı olan kalemler: kimlik → şu anki fiyat; öyle kalem yoksa alan yok */
  ev?: ReadonlyMap<string, PlanFiyati>;
}

/**
 * Kip, sayaç, fiyat anları ve (kip `panel` ise) ana şubenin planı TEK sorguda: ayrı okunsaydı eski sayaç çekmeden sonraki
 * kopyayla karşılaşır, geri düşen an eski işareti yeniden üretirdi. Bağlantı sorusu da bunu okur: yanıta küçük bir okuma
 * eklenir. Planın hesabı src/lib/menu/ana-sube-plani.ts › anaPlanDurumu'nda (kural orada)
 */
export async function readMenuDurumu(db: Exec, branchId: string, now: Date = new Date()): Promise<MenuDurumu> {
  const at = now.toISOString();
  const rows = (await db.execute(sql`
    with k as (select value ->> 'kaynak' as kaynak from branch_settings where branch_id = ${branchId} and grp = ${POS_MENU_GROUP.id} and same_as is null)
    select
      (select kaynak from k) as kaynak,
      (select value from integration_state where key = ${posMenuStateKey(branchId)}) as mark,
      (select extract(epoch from max(effective_from))::float8 from sale_item_branch_prices where branch_id = ${branchId} and effective_from <= ${at}::timestamptz) as last_s,
      (select extract(epoch from min(effective_from))::float8 from sale_item_branch_prices where branch_id = ${branchId} and effective_from > ${at}::timestamptz) as next_s,
      case when (select kaynak from k) = 'panel' then (
        select jsonb_build_object('businessType', br.business_type, 'currency', br.currency, 'kalemler', (
          select jsonb_agg(jsonb_build_object('id', i.id, 'site', h.site, 'rows', h.rows,
            'urunler', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'size', p.size, 'siteMenuId', p.site_menu_id, 'siteMenuSlot', p.site_menu_slot, 'price', p.price))
                        from products p where p.sale_item_id = i.id),
            'kendi', (select coalesce(jsonb_agg(jsonb_build_object('priceMinor', x.price_minor, 'priceMinorL', x.price_minor_l, 'effectiveFrom', x.effective_from)), '[]'::jsonb)
                      from sale_item_branch_prices x where x.sale_item_id = i.id and x.branch_id = ${branchId} and x.source = 'site')))
          from (
            select e ->> 'id' as site, jsonb_agg(e) as rows
            from integration_state st
              cross join lateral jsonb_array_elements(case when jsonb_typeof(st.value -> 'rows') = 'array' then st.value -> 'rows' else '[]'::jsonb end) e
            where st.key = 'menu_site_branch_prices' and st.value -> 'home' = 'true'::jsonb and e ->> 'branch' = ${HOME_BRANCH_ID} and e ->> 'appliedAt' is null and e ->> 'priceMinor' is not null
            group by 1) h
          join sale_items i on i.site_menu_id = h.site and i.archived_at is null
          join sale_item_branches b on b.sale_item_id = i.id and b.branch_id = ${branchId}))
        from branches br where br.id = ${branchId}) end as plan`)) as unknown as {
    kaynak: string | null;
    mark: unknown;
    last_s: number | null;
    next_s: number | null;
    plan: { businessType: string | null; currency: string | null; kalemler: PlanKalemi[] | null } | null;
  }[];
  const r = rows[0];
  const last = typeof r?.last_s === "number" ? new Date(r.last_s * 1000) : null;
  const next = typeof r?.next_s === "number" ? new Date(r.next_s * 1000) : null;
  const plan = r?.plan?.kalemler && anaPlanSubesi({ ...r.plan, kaynak: r.kaynak }) ? anaPlanDurumu(r.plan.kalemler, now.getTime()) : null;
  const sonraki = plan && plan.sonraki !== null && (!next || plan.sonraki < next.getTime()) ? new Date(plan.sonraki) : next;
  return {
    kaynak: menuKaynagiOku(r?.kaynak),
    mark: readPosMenuMark(r?.mark),
    p: Math.max(priceEpoch(last), plan?.p ?? 0),
    nextPriceAt: sonraki ? sonraki.toISOString() : null,
    ...(plan?.ev.size ? { ev: plan.ev } : {}),
  };
}

/** Anı gelmiş ama tabana işlenmemiş planın fiyatı içeriğe (yalnız fiyat; `rev` ve `updatedAt` kalır: kalem değişmedi) */
export function planliIcerik(content: PosMenuContent, ev: MenuDurumu["ev"]): PosMenuContent {
  if (!ev) return content;
  return { ...content, items: content.items.map((i) => (ev.has(i.id) ? { ...i, ...ev.get(i.id)! } : i)) };
}

/**
 * Bağlantı yanıtının (`GET /api/panel/pos/baglanti`) `menu` alanı: şubenin işareti ve kipi. Kasa menü değişikliğini
 * ve kip değişikliğini en geç bu 10 dakikalık sorudan öğrenir (tasarım §3.5 C). Bağlantı özetine (`surum`) girmez.
 * Yardımcı alandır: okunamazsa null döner (alan gitmez; alan yokken kasa kipini değiştirmez, tasarım §3.4), bağlantı
 * yanıtının gerisi bundan etkilenmez
 */
export async function baglantiMenu(db: Exec, branchId: string, now: Date = new Date()): Promise<{ isaret: string; kaynak: MenuKaynagi } | null> {
  try {
    const d = await readMenuDurumu(db, branchId, now);
    return { isaret: menuIsaret(d.mark.n, d.p), kaynak: d.kaynak };
  } catch (e) {
    console.error("[asilpos baglanti] menü işareti okunamadı:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Şubenin kipini yazar ve **aynı işlemde** şubenin menü işaretini oynatır (tasarım §2.2: kipi değiştiren yazım şubenin
 * sayacını artırır). Kip aynıysa hiçbir şey yazılmaz. Yalnız iki yerden çağrılır (tests/kasa-menu-ucu.test.ts kaynağı
 * tarar): Şube ayarları'ndaki kip eylemi (`setMenuKaynagi`; P3 `karma`, P6 `panel`) ve şube ekleme (`createBranch`,
 * aşağıdaki `yeniSubeKipiniYaz` ile; DS-1 yeni sitesiz şube). Yetki ve işlem geçmişi çağıranındır
 */
export async function writeMenuKaynagi(tx: Tx, branchId: string, kaynak: MenuKaynagi, by: string, now: Date = new Date()): Promise<{ changed: boolean }> {
  await lockGroup(tx, POS_MENU_GROUP.id);
  const before = (await resolveBranchSetting(POS_MENU_GROUP, branchId, tx)).value.kaynak;
  if (before === kaynak) return { changed: false };
  await putBranchSetting(tx, POS_MENU_GROUP, branchId, { kaynak }, by);
  await touchBranchMenu(tx, [branchId], now);
  return { changed: true };
}

/**
 * Yeni şubenin ilk kipi (DS-1; docs/planlar/disariya-satis.md §2 aşama 1): sitesiz fiziksel şube menünün kaynağı `panel`
 * ile doğar (yeniSubeMenuKaynagi). Şube ekleme eyleminin işleminin içinden, şube satırı yazıldıktan sonra çağrılır; yazım
 * kip eyleminin tek yazım işlevinden geçer (writeMenuKaynagi: grubun kilidi, ayar ve şubenin menü işareti). Siteli şube
 * ve online kanal için hiçbir şey yazmaz (null). Döner: yazılan kip
 */
export async function yeniSubeKipiniYaz(tx: Tx, branch: { id: string; kind: string; site: boolean }, by: string): Promise<MenuKaynagi | null> {
  const kip = yeniSubeMenuKaynagi(branch);
  if (!kip) return null;
  await writeMenuKaynagi(tx, branch.id, kip, by);
  return kip;
}

/** Anahtarın şubesi mağaza mı (iş türü perakende); yalnız `r` biçimli `after`'ın denetimi okur */
async function magazaSubesiMi(db: DB, branchId: string): Promise<boolean> {
  const [sube] = await db.select({ businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, branchId));
  return !!sube && isTuruOf(sube.businessType) === "perakende";
}

/**
 * Şubenin içeriği: kalemler ve kategoriler (saf kural src/lib/menu/pos-menu.ts › posMenuContent). Sitenin kategorisi ve
 * sırası sitenin son listesinin kopyasından (integration_state › `menu_site_items` ve `menu_sync.siteCategories`;
 * src/server/site-menu/sync.ts yazar). Listeye giremeyen kalem (satırsız) günlüğe düşer.
 *
 * **Mağaza şubesi** (iş türü perakende; KP-22): içerik yalnız şubenin perakende kataloğundan gelir
 * (src/server/perakende/kasa-menu.ts), kafenin satış kalemi karışmaz. Kafe şubesinde o dosyaya inilmez ve perakende tablosu
 * okunmaz: iş türü şubenin satırından okunur, kafe dalı bugünkü okumanın aynısıdır
 */
export async function loadPosMenuContent(db: DB, branchId: string, now: Date): Promise<PosMenuContent> {
  return (await loadPosMenu(db, branchId, now)).content;
}

/** Kasaya giden içerik; içeriğin kurulduğu kalemler ve listeye giremeyenler (panelin Menü sayfası; docs/ASILPOS.md › Menü sayfası) */
export interface PosMenuOkumasi {
  content: PosMenuContent;
  kalemler: BranchMenu["items"];
  atlanan: BranchMenu["skipped"];
}

export async function loadPosMenu(db: DB, branchId: string, now: Date): Promise<PosMenuOkumasi> {
  const [sube] = await db.select({ businessType: s.branches.businessType, country: s.branches.country, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, branchId));
  if (sube && isTuruOf(sube.businessType) === "perakende") return { content: await perakendeKasaMenusu(db, { id: branchId, country: sube.country, locale: sube.locale }), kalemler: [], atlanan: [] };
  const menu = await loadBranchMenu(branchId, now, db);
  // Kendi fiyatı olmayan kalem (yabancı para birimli şube; P9) beklenen bir durumdur, günlüğe düşmez
  const bozuk = menu.skipped.filter((x) => x.reason !== "no_branch_price");
  if (bozuk.length) console.warn(`[asilpos menu] sube=${branchId} listeye giremeyen kalem: ${bozuk.map((x) => `${x.id}:${x.reason}`).slice(0, 20).join(",")}`);
  if (!menu.items.length) return { content: { categories: [], items: [] }, kalemler: [], atlanan: menu.skipped };
  const [categories, state] = await Promise.all([
    db.select({ id: s.categories.id, name: s.categories.name, sortOrder: s.categories.sortOrder }).from(s.categories),
    db
      .select({ key: s.integrationState.key, value: s.integrationState.value })
      .from(s.integrationState)
      .where(inArray(s.integrationState.key, ["menu_site_items", "menu_sync"])),
  ]);
  const value = (key: string) => (state.find((r) => r.key === key)?.value ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const siteItems = new Map<string, { categoryKey: string; categoryLabel: string; sortOrder: number; image: string | null }>();
  const rawItems = value("menu_site_items").items;
  const site = siteUrl();
  for (const it of Array.isArray(rawItems) ? (rawItems as Record<string, unknown>[]) : []) {
    if (!it || typeof it.id !== "string") continue;
    siteItems.set(it.id, {
      categoryKey: text(it.categoryKey),
      categoryLabel: text(it.categoryLabel),
      sortOrder: typeof it.sortOrder === "number" && Number.isInteger(it.sortOrder) ? it.sortOrder : 0,
      // Görselin tam adresi, yalnız sitenin kökünde (src/lib/menu/urun-gorseli.ts)
      image: siteGorselAdresi(typeof it.image === "string" ? it.image : null, site),
    });
  }
  const rawCats = value("menu_sync").siteCategories;
  const siteCategories = (Array.isArray(rawCats) ? (rawCats as Record<string, unknown>[]) : []).flatMap((c) => (c && typeof c.key === "string" ? [{ key: c.key, label: text(c.label) }] : []));
  return { content: posMenuContent({ items: menu.items, categories, siteItems, siteCategories }), kalemler: menu.items, atlanan: menu.skipped };
}

/** İçeriğin özeti: kip, kategoriler ve bütün kalemler (sayfa değil). `now`, işaret ve fiyat anı girmez */
export function posMenuDigest(kaynak: MenuKaynagi, content: PosMenuContent): string {
  return createHash("sha256").update(JSON.stringify([kaynak, content.categories, content.items])).digest("hex").slice(0, 32);
}

/**
 * Özeti (ve gerekiyorsa artmış sayacı) saklar; yalnız okunan sayaç ve özet hâlâ aynıysa (arada bir yazım işareti
 * oynattıysa dokunulmaz: o yazımın boşalttığı özet eski içeriğin özetiyle dolmasın). Yazıldı mı döner
 */
async function storeDigest(db: Exec, branchId: string, read: PosMenuMark, next: { n: number; digest: string; p: number }, now: Date): Promise<boolean> {
  const rows = (await db.execute(sql`
    insert into integration_state (key, value)
    values (${posMenuStateKey(branchId)}, jsonb_build_object('n', ${next.n}::int, 'at', ${read.at}::text, 'digest', ${next.digest}::text, 'p', ${next.p}::bigint))
    on conflict (key) do update
      set value = integration_state.value || jsonb_build_object('n', ${next.n}::int, 'digest', ${next.digest}::text, 'p', ${next.p}::bigint${
        next.n !== read.n ? sql`, 'at', ${now.toISOString()}::text` : sql``
      }),
          updated_at = now()
      where case when jsonb_typeof(integration_state.value -> 'n') = 'number' then (integration_state.value ->> 'n')::numeric::int else 0 end = ${read.n}::int
        and coalesce(integration_state.value ->> 'digest', '') = ${read.digest ?? ""}
    returning 1 as ok`)) as unknown as unknown[];
  return rows.length > 0;
}

/**
 * Kendini onarma (tasarım §3.3): okunan sayaç ve özetle içeriğin özetini uzlaştırır, yanıtın taşıyacağı sayacı döner.
 * - özet ve fiyat anı aynı: hiçbir şey yazılmaz;
 * - saklanan özet yok (ilk yanıt ya da bir yazım boşalttı) ya da fiyat anı geçti: özet saklanır, sayaç aynı;
 * - sayaç ve fiyat anı aynıyken özet farklı: bir yazım yolu işareti unutmuş. Sayaç artar, uyarı düşer.
 */
export async function reconcileMenuMark(db: Exec, branchId: string, durum: MenuDurumu, digest: string, now: Date): Promise<number> {
  const { mark, p } = durum;
  if (mark.digest === digest && mark.p === p) return mark.n;
  const missed = mark.digest !== null && mark.digest !== digest && mark.p === p;
  const n = missed ? mark.n + 1 : mark.n;
  const stored = await storeDigest(db, branchId, mark, { n, digest, p }, now);
  if (missed && stored) console.warn(`[asilpos menu] sube=${branchId} içerik işaret oynamadan değişmiş: sayaç ${mark.n} → ${n} (bir yazım yolu touchBranchMenu çağırmıyor)`);
  return stored ? n : mark.n;
}

/** Şube başına dakikada 12 istek (sunucu örneği başına sayılır; src/server/auth/rate-limit.ts) */
export const posMenuLimiter = createLimiter(POS_MENU_RATE);

/** Kasanın sorguda bildirdiği: son uyguladığı işaret ve kip (yoksa null) */
export interface MenuRaporu {
  uygulanan: string | null;
  kip: MenuKaynagi | null;
  /**
   * Bu yanıtla kasaya verilen (ya da 304 ile onaylanan) listenin işareti; liste sayfalıysa son sayfada. `uygulanan` bir
   * adım geriden gelir: kasa onu istekte söyler, aldığı listeyi yanıttan sonra uygular ve işareti değişmedikçe yeniden
   * sormaz. "Kasa menünün son hâlini aldı mı" bununla bilinir (src/lib/menu/gecis-raporu.ts › kasaListesiGuncel)
   */
  verilen?: string;
}

export interface PosMenuResult {
  status: number;
  /** 304'te gövde yok */
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
  /** İmzası tutan istekte anahtarın şubesi ve kasanın raporu (yanıttan sonra yazılır); yoksa null */
  rapor: { branchId: string; rapor: MenuRaporu } | null;
}

const fail = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): PosMenuResult => ({ status, body, headers, rapor: null });

/**
 * İmza, sorgu, şube ve hız denetimi; sonra yanıt (tasarım §3.4). Sıra: anahtar yok 503, imza 401, bilinmeyen sorgu ya da
 * bozuk `after` 400 `{ error: "invalid", field }` (mağaza olmayan şubede `r` biçimli `after` da; KP-22), sorgudaki şube
 * anahtarın şubesi değilse 409 `{ error: "wrong_branch", sube, expected }`, şube başına dakikada 12'den çok istek 429
 * `{ error: "rate_limited" }` + `Retry-After`. Hız sınırı imzadan sonra sayılır: imzasız istek şubenin hakkını tüketemez.
 * 200: `{ version, now, sube, kaynak, isaret, nextPriceAt, complete, imageBase, categories, items }` (+ `nextAfter`, liste
 * tamamlanmadıysa); 304: gövdesiz. İkisi de `ETag` taşır
 */
export async function servePosMenu(
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; ifNoneMatch?: string | null; now?: Date },
  deps: { db?: DB; limiter?: { hit(key: string, now?: number): boolean }; load?: (db: DB, branchId: string, now: Date) => Promise<PosMenuContent> } = {},
): Promise<PosMenuResult> {
  const now = input.now ?? new Date();
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0, now: now.getTime() });
  if (!check.ok) return fail(check.status, { error: check.error });
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return fail(401, { error: "unauthorized" });
  const branchId = input.branchId;
  const q = parsePosMenuQuery(input.url);
  if (!q.ok) return fail(400, { error: "invalid", field: q.field });
  // Mağaza kaleminin kimliği biçimindeki `after` (`r184`) yalnız mağaza şubesinde geçer: kafe şubesinde bugünkü gibi 400,
  // 409 ve 429'dan önce (hız hakkı tüketilmez, içerik okunmaz). Yalnız `r` biçiminde şubenin iş türü okunur
  if (typeof q.after === "string" && !(await magazaSubesiMi(deps.db ?? getDb(), branchId))) return fail(400, { error: "invalid", field: "after" });
  const wrong = wrongBranchBody(input.url, branchId);
  if (wrong) return fail(409, wrong);
  if (!(deps.limiter ?? posMenuLimiter).hit(branchId, now.getTime())) return fail(429, { error: "rate_limited" }, { "Retry-After": String(POS_MENU_RETRY_AFTER_S) });
  const db = deps.db ?? getDb();
  // Önce sayaç, sonra içerik (yanıtın içeriği işaretinden eski olmasın)
  const durum = await readMenuDurumu(db, branchId, now);
  const content: PosMenuContent = durum.kaynak === "site" ? { categories: [], items: [] } : planliIcerik(await (deps.load ?? loadPosMenuContent)(db, branchId, now), durum.ev);
  const n = await reconcileMenuMark(db, branchId, durum, posMenuDigest(durum.kaynak, content), now);
  const isaret = menuIsaret(n, durum.p);
  const headers = { ETag: menuEtag(isaret) };
  const rapor = (verilen: boolean) =>
    q.uygulanan !== null || q.kip !== null ? { branchId, rapor: { uygulanan: q.uygulanan, kip: q.kip, ...(verilen && durum.kaynak !== "site" ? { verilen: isaret } : {}) } } : null;
  const log = (status: number, kalem: number) =>
    console.info(`[asilpos menu] anahtar=${branchId} kaynak=${durum.kaynak} isaret=${isaret} durum=${status} kalem=${kalem} uygulanan=${q.uygulanan ?? "-"} kip=${q.kip ?? "-"}`);
  if (etagTutuyor(input.ifNoneMatch, isaret)) {
    log(304, 0);
    return { status: 304, body: null, headers, rapor: rapor(true) };
  }
  const page = posMenuPage(content.items, q.after);
  log(200, page.items.length);
  return {
    status: 200,
    headers,
    rapor: rapor(page.complete),
    body: {
      version: ASILPOS_VERSION,
      now: now.toISOString(),
      sube: branchId,
      kaynak: durum.kaynak,
      isaret,
      nextPriceAt: durum.nextPriceAt,
      complete: page.complete,
      ...(page.nextAfter !== null ? { nextAfter: page.nextAfter } : {}),
      // Görsellerin kabul edilen kökü (tasarım §6.3): görsel deposu gelene dek laffogato.net'in kökü; her `image` bu kökte
      // (src/lib/menu/urun-gorseli.ts). Kasa `image`'ı yalnız bu alan doluyken okur: eski panelin `null`'ı hiçbir görseli silmez
      imageBase: posMenuImageBase(siteUrl()),
      categories: content.categories,
      items: page.items,
    },
  };
}

/**
 * Kasanın raporunu şubenin satırına yazar (integration_state › `pos_menu_kasa:<şube>` = `{ uygulanan, kip, verilen?, at }`):
 * panel "kasa güncel mi"yi buradan söyleyecek (tasarım §11.4; ekranı P6). Yanıttan sonra çağrılır; hata yanıtı bozmaz
 */
export async function noteMenuRaporu(db: Exec, branchId: string, rapor: MenuRaporu, now: Date = new Date()): Promise<boolean> {
  try {
    const value = JSON.stringify({ uygulanan: rapor.uygulanan, kip: rapor.kip, ...(rapor.verilen ? { verilen: rapor.verilen } : {}), at: now.toISOString() });
    await db.execute(sql`
      insert into integration_state (key, value) values (${posMenuKasaKey(branchId)}, ${value}::jsonb)
      on conflict (key) do update set value = excluded.value, updated_at = now()`);
    return true;
  } catch (e) {
    console.error("[asilpos menu] kasa raporu yazılamadı:", e instanceof Error ? e.message : e);
    return false;
  }
}
