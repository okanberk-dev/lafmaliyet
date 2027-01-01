import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { asc, count, eq } from "drizzle-orm";
import { cache } from "react";

import { type BranchFeature, featureAudience, featureInScope, karaokeBranchOf } from "@/lib/branch-features";
import { type BranchRow, type BranchScope, sortBranches } from "@/lib/branches";
import { kapsamliMi, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import { istekTutucusu } from "./auth/istek-tutucusu";
import { getDb, schema as s, type DB } from "./db";
import { okumayiYinele } from "./db/retry";
import { reachableUsers } from "./notify/reachable";

/** Şube profilinin sütunları (KP-2; src/lib/sube-tipi.ts): ülke, para birimi, iş türü, sektör, dil, sahiplik */
export const PROFIL_SUTUNLARI = {
  country: s.branches.country,
  currency: s.branches.currency,
  businessType: s.branches.businessType,
  sector: s.branches.sector,
  locale: s.branches.locale,
  ownership: s.branches.ownership,
} as const;

/**
 * Kasaya giden profilin sütunları (src/lib/asilpos/profil.ts kasaProfili): profil ve damgası (`profileChangedAt`). Yalnız
 * sunucuda okunan tek şubede (getBranch, kurulum kodu, kasa açılışı); listBranches'e girmez
 */
export const KASA_PROFILI_SUTUNLARI = { ...PROFIL_SUTUNLARI, profileChangedAt: s.branches.profileChangedAt } as const;

/**
 * Kütüğün tek okuması (listBranches'in sunucu çizimindeki belleği; anahtar bağlantı). Her sayfanın ilk okumasıdır; bağlantı
 * hatasında beklemeden sonra bir kez daha okunur (`okumayiYinele`): düşen okuma çizimin belleğinde kalır, seçimi "Tümü"ye
 * indirir ve tutarları "—" yapardı
 */
const branchesOnce = cache((db: DB): Promise<BranchRow[]> =>
  okumayiYinele(() => kutukSatirlari(db), {
    onRetry: (code) => console.warn(`[db] şube kütüğü okunamadı (${code}); kısa bir beklemeden sonra yeniden okunuyor`),
  }),
);

async function kutukSatirlari(db: DB): Promise<BranchRow[]> {
  const rows = await db
    .select({
      id: s.branches.id,
      name: s.branches.name,
      kind: s.branches.kind,
      posSource: s.branches.posSource,
      active: s.branches.active,
      openedOn: s.branches.openedOn,
      sortOrder: s.branches.sortOrder,
      posRate: s.branches.posRate,
      features: s.branches.features,
      ...PROFIL_SUTUNLARI,
      deletedAt: s.branches.deletedAt,
    })
    .from(s.branches)
    .orderBy(asc(s.branches.sortOrder), asc(s.branches.name));
  return sortBranches(rows.map(silinmeAlani));
}

/**
 * Silinenler'in alanı yalnız silinen şubede durur (BranchRow.deletedAt): silinen yokken kütüğün satırları (ve istemciye
 * giden listeler) bugünküyle aynı. Silinen şube kütükte kalır: kapalıdır, adı eski kayıtlarda okunur, para birimi "Tümü"nün
 * süzgecine girer (docs/SUBE.md › Şube işlemleri › Silme)
 */
function silinmeAlani<T extends { deletedAt: Date | null }>(row: T): Omit<T, "deletedAt"> & { deletedAt?: Date } {
  const { deletedAt, ...rest } = row;
  return deletedAt ? { ...rest, deletedAt } : rest;
}

/**
 * Şube ve kanal kütüğünün okunması (docs/SUBE.md). Kurallar saf dosyada (src/lib/branches.ts); burada yalnız
 * veritabanı var. Liste her istekte okunur: üç-dört satırdır, istekler arası önbelleğe alınmaz ki yeni açılan şube her
 * ekranda hemen görünsün. Bir sunucu bileşeni çiziminde bir kez okunur (React cache; Genel bakış'ta yirmiden fazla
 * okuma birdi); eylemde, uçta ve betikte her çağrı yeniden okur (şubeyi açan eylem kendi yazdığını görür). Her çağırana
 * kendi kopyası gider (özellik dizisi dahil): biri listeyi, satırı ya da özelliklerini değiştirse öbürü etkilenmez.
 *
 * Şubelerle sınırlı yöneticinin isteğinde yalnız onun şubeleri (docs/ROLLER.md › Şubelerle sınırlı yönetici): şube başına
 * satır kuran ekranlar başka şubenin adını göstermez. Süzgeç yalnız listeleme içindir, yetki kararı oturumun kapsamından
 * verilir. Kütüğün tamamı gereken yer (oturum, konsol, izin listesinin tümleyeni) `listBranchesTam` okur
 */
export async function listBranches(db: DB = getDb()): Promise<BranchRow[]> {
  const pay = paylasilanKutuk.getStore();
  const okuma = pay && db === getDb() ? paylasilanOkuma(pay, db) : branchesOnce(db);
  const kisi = await suzulecekKisi();
  const rows = kisi ? (await okuma).filter((b) => kisi.subeKapsami!.includes(b.id)) : await okuma;
  return rows.map((b) => ({ ...b, features: b.features && [...b.features] }));
}

/**
 * Süzülmemiş kütük (docs/ROLLER.md › Şubelerle sınırlı yönetici): her çağrının üstünde `// yönetici-kapsamı: tam-kutuk <neden>`
 * durur (tests/yonetici-kapsami-kaynak.test.ts, T6). Dönen satırlar kapsamlı yöneticinin ekranına ve yanıtına konmaz
 */
export async function listBranchesTam(db: DB = getDb()): Promise<BranchRow[]> {
  return (await branchesOnce(db)).map((b) => ({ ...b, features: b.features && [...b.features] }));
}

/**
 * Kütüğü süzecek kişi: isteğin tutucusundaki kapsamlı yönetici; yoksa null (süzülmez). Tutucusu kurulmamış bağlamda (betik,
 * arka plan işi, makine ucu) süzülmez: orada kapsamlı yöneticinin oturumu zaten açılmaz (`KapsamTutucusuYok`). Oturum bu
 * istekte henüz okunmadıysa (sayfa kütüğü kapıdan önce okudu) önce o okunur; okuma hata verirse süzülmemiş liste dönmez
 */
async function suzulecekKisi(): Promise<KapsamKisisi | null> {
  const tutucu = istekTutucusu();
  if (!tutucu) return null;
  if (tutucu.kisi) return tutucu.kisi;
  if (tutucu.okundu) return null;
  const { requestUser } = await import("./auth/istek-kullanicisi");
  const user = await requestUser();
  return user && kapsamliMi(user) ? user : null;
}

/** `tekKutukle`'nin paylaşılan okuması (yalnız uygulamanın veritabanı; işlem ya da başka veritabanı her zamanki gibi okur) */
type PaylasilanKutuk = Map<DB, Promise<BranchRow[]>>;
const paylasilanKutuk = new AsyncLocalStorage<PaylasilanKutuk>();

function paylasilanOkuma(pay: PaylasilanKutuk, db: DB): Promise<BranchRow[]> {
  let okuma = pay.get(db);
  if (!okuma) {
    const yeni = branchesOnce(db);
    okuma = yeni;
    pay.set(db, yeni);
    // Okunamadıysa paylaşılmaz: sonraki çağıran yeniden dener (currentBranches'in belleği gibi)
    yeni.catch(() => {
      if (pay.get(db) === yeni) pay.delete(db);
    });
  }
  return okuma;
}

/**
 * Yalnız okuyan bir işin (zil: src/server/actions/notifications.ts loadPanelNotifications) bütün `listBranches()`
 * çağrıları kütüğü BİR KEZ okur (PN16). React `cache` sunucu eyleminde çalışmaz, `currentBranches` yalnız seçimin ve para
 * yardımcılarının okumasını paylaşır; zilin bölümleri (kasa, işler, faturalar, komisyon, model…) kütüğü ayrıca okuyordu.
 * Kütüğü yazan iş bunun içinde çalıştırılmaz (yazdığını görmezdi)
 */
export function tekKutukle<T>(fn: () => Promise<T>): Promise<T> {
  return paylasilanKutuk.getStore() ? fn() : paylasilanKutuk.run(new Map(), fn);
}

/** `tekKutukle` içinde mi (kütüğü kendi sorgusuyla okuyan yardımcılar, ör. şube ayarlarının çözümü, paylaşılan okumayı alır) */
export function kutukPaylasiliyor(): boolean {
  return paylasilanKutuk.getStore() !== undefined;
}

export async function getBranch(db: DB, id: string): Promise<BranchRow | null> {
  const [row] = await db
    .select({
      id: s.branches.id,
      name: s.branches.name,
      kind: s.branches.kind,
      posSource: s.branches.posSource,
      active: s.branches.active,
      openedOn: s.branches.openedOn,
      sortOrder: s.branches.sortOrder,
      posRate: s.branches.posRate,
      features: s.branches.features,
      ...KASA_PROFILI_SUTUNLARI,
      // Franchise sahibinin iletişimi yalnız sunucuda okunan tek şubede (listBranches istemci bileşenlerine de gider)
      ownerName: s.branches.ownerName,
      ownerEmail: s.branches.ownerEmail,
      deletedAt: s.branches.deletedAt,
    })
    .from(s.branches)
    .where(eq(s.branches.id, id))
    .limit(1);
  return row ? silinmeAlani(row) : null;
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * Karaoke odasının şubesi (şube özelliği; src/lib/branch-features.ts › karaokeBranchOf): karaokesi açık etkin şube,
 * yoksa null (karaoke hiçbir şubede gösterilmez). İşlemin içinden de okunur (kapalı günün kanıtı)
 */
export async function karaokeBranchId(db: DB | Tx = getDb()): Promise<string | null> {
  const rows = await db
    .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, sortOrder: s.branches.sortOrder, name: s.branches.name, features: s.branches.features })
    .from(s.branches);
  return karaokeBranchOf(sortBranches(rows));
}

/** Seçili kapsamda özellik açık mı (tek şubede o şubede, "Tümü"de herhangi birinde; `featureInScope`) */
export async function featureHere(feature: BranchFeature, scope: BranchScope, db: DB = getDb()): Promise<boolean> {
  return featureInScope(feature, scope, await listBranches(db));
}

/**
 * Özelliğin bildirim kitlesinin kullanıcı kimlikleri (Web Push `userIds`; `featureAudience`): yönetici, şubesiz personel
 * ve özelliğin açık olduğu şubenin personeli. Özellik hiçbir şubede açık değilse boş (bildirim gitmez)
 */
export async function featureAudienceIds(feature: BranchFeature, db: DB = getDb()): Promise<number[]> {
  // Şubesi kapalı müdür kitleye girmez (kitle kuralı şubesi kapalı hesabı şubesiz sayar: personelde doğru, müdürde değil)
  const [branches, users] = await Promise.all([listBranches(db), reachableUsers(db)]);
  return featureAudience(users, branches, feature).map((u) => u.id);
}

/**
 * Şubeye yazılmış kayıt sayısı: silmeden önce sorulur (src/lib/branches.ts branchDeleteError).
 *
 * Şube sütunu taşıyan her tablo sayılır (migration 0056). Giderin şubesi boş olabilir ("işletme geneli", sahibin
 * kararı): boş satır hiçbir şubeye sayılmaz, zaten `eq` onu dışarıda bırakır. Tek sorguda toplanır ki şube listesi
 * ekranı tablo başına bir gidiş dönüş yapmasın.
 */
export async function branchUsageCount(db: Pick<DB, "select" | "execute">, id: string): Promise<number> {
  const tables = [
    s.cashReports,
    s.posDayReports,
    s.posDailySales,
    // AsilPOS gün sonlarının sürüm geçmişi (docs/ASILPOS.md › Sürüm geçmişi)
    s.posDayRevisions,
    s.asilposDayEnds,
    s.modposCashSheets,
    // ModPOS geçmişinin içe aktarılan günleri (docs/ASILPOS.md › ModPOS geçmişini içe aktarma)
    s.modposImportDays,
    s.modposImports,
    s.months,
    s.salesLines,
    s.stockCounts,
    s.stockExtras,
    s.wasteEntries,
    s.cashOuts,
    // Kör sayımın sayım geçmişi (docs/KASA-RAPORU.md › Kör sayım)
    s.cashCounts,
    s.staff,
    s.expenseEntries,
    s.fixedExpenses,
    // Şubeye bağlı kontrol listesi, ödeme ve personel hesabı: şube silinirse yabancı anahtar düşerdi
    s.reminders,
    s.checklistTemplates,
    s.users,
    // Şubenin kapalı günü (denetim 13 Kasım KP-05)
    s.specialDays,
    // Tahmini stoğun kritik eşikleri (docs/STOK-TAHMINI.md)
    s.stockThresholds,
    // Vardiya planı (docs/VARDIYA.md)
    s.shifts,
    // Kasaya işle işaretleri (şube kapsamı A3). Kasada bekleyen fiyat (pos_stale) sayılmaz: durumdur, şubeyle silinir
    s.posMarks,
    // Faturanın şubesi (docs/SUBE.md › Faturanın şubesi) ve tedarikçinin varsayılan şubesi
    s.invoices,
    // Kontrol listesinin şubedeki günlük kaydı ve şubenin yatırımı (şube ayrımı, migration 0101). İşlem geçmişi ve
    // gönderim günlüğü sayılmaz: şube silinince şubeleri boşalır (ON DELETE SET NULL)
    s.checklistRuns,
    s.investments,
    // Sürekli stok defteri (docs/STOK-DEFTERI.md): defteri açılmış şube silinmez (dönemler ve mühürlü hareketler kalır)
    s.stockLedgerPeriods,
    s.stockLedgerMoves,
    s.stockLedgerReseals,
    s.stockLedgerOpeningAdditions,
    // ST1-5a: faturanın "Stoğa ekle" kabulü ve "Kalan kalemleri 0 say" izi (yabancı anahtar: şube silinmez)
    s.stockInvoiceAccepts,
    s.stockCountZeroFills,
    // ST1-4: elle mal girişi ve düzeltme (silinmez, iptal edilir)
    s.stockEntries,
    // Perakende kataloğu (KP-20; arşivlenmiş ürün dahil): kataloğu olan şube silinmez (yabancı anahtar da durdurur)
    s.perakendeUrunler,
    // Perakende içe aktarması (KP-21): taslağı olan mağaza şubesi silinmez (yabancı anahtar da durdurur). Ürün başına günlük
    // satırı ürüne ve aktarmaya bağlı olduğu için ayrıca sayılmaz
    s.perakendeIceAktarmalar,
    // Mağaza stok belgesi (KP-46a; iptal ve geri çekilmiş dahil): belgesi olan şube silinmez (okutma ve satırlar belgeye bağlı)
    s.magazaStokBelgeleri,
    // Mağazanın stok özeti (KP-46b; kasanın bakiyelerinin kopyası): özeti olan şube silinmez (yabancı anahtar da durdurur)
    s.magazaStokOzetleri,
    // Mağazanın iç depoları: deposu olan şube silinmez (yabancı anahtar da durdurur)
    s.magazaDepolari,
    // Depoların bölümleri ve bölüm defteri (yabancı anahtar da durdurur)
    s.magazaDepoBolumleri,
    s.magazaStokBolumHareketleri,
    // Ürünlerin son bilinen yerinin sonradan yazılan sözleri (yabancı anahtar da durdurur)
    s.magazaStokRafKayitlari,
    // Perakende ürün geçmişi (yabancı anahtar restrict): bugün yalnız ürünle birlikte oluşur, yine de ayrıca sayılır ki
    // ürünsüz kalan geçmiş satırı şubenin "hemen silinmesini" yabancı anahtar hatasına düşürmesin
    s.perakendeUrunGecmisi,
  ];
  const counts = await Promise.all(
    tables.map(async (table) => {
      const [row] = await db.select({ n: count() }).from(table).where(eq(table.branchId, id));
      return Number(row?.n ?? 0);
    }),
  );
  // Şubenin Paraşüt hesabından gelmiş faturalar (hesap şubenin kimliğiyle adlanır)
  const [acc] = await db.select({ n: count() }).from(s.invoices).where(eq(s.invoices.parasutAccount, id));
  // Varsayılan şubesi bu şube olan tedarikçi kartı (yabancı anahtar)
  const [card] = await db.select({ n: count() }).from(s.suppliers).where(eq(s.suppliers.defaultBranchId, id));
  return counts.reduce((a, b) => a + b, 0) + Number(acc?.n ?? 0) + Number(card?.n ?? 0);
}
