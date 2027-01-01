/**
 * Şube görünümü (şube ayrımı D, 27 Kasım 2026; docs/SUBE.md › Şube ayrımı). Sahibin isteği: "ladmin'de bir şube seçince
 * sadece o şubeye ait bilgiler çıksın, diğerleri çıkmasın"; bugün bilerek firma geneli olan ekranlar (Nakit planı,
 * Tutarlılık, Mutabakat, tedarikçi bakiyeleri, stok değeri, Ödemeler) için "kullanıcının ayarlarından duruma göre
 * değiştirilebilir yap, isteyen istediği gibi ayarlasın".
 *
 * **Vergi şubeye bölünmez** (sahibin kararı, 27 Kasım 2026: "Vergi ile ilgili olan kısımları tamamen çıkar, o bölüm
 * olmadan ilerleyelim; hem sistemi bölmez, yanlış hesaplama riskini de azaltmış oluruz"): Vergi'nin alanı yok; Vergi
 * bölümü aynı gün tümden kaldırıldı (vergiyi muhasebeci yürütüyor). 14 Aralık 2026'da sade Vergi ekranı geri geldi; o da
 * firma geneli (`vergi.firma`, aşağıda). Nakit planının şube kipinde vergi hatırlatıcıları ve SGK yok
 * (src/lib/cash-plan-branch.ts). Eski sürümün yazdığı `vergi` anahtarı okurken düşer (`parseBranchView`).
 *
 * **Mutabakat'ın alanı yok** (28 Kasım 2026, sahibin isteği: Mutabakat bölümü kaldırıldı): eski sürümün yazdığı
 * `mutabakat` anahtarı da okurken düşer; veritabanındaki tercih silinmez.
 *
 * Saf: kurallar burada; okuma `src/server/branch-scope.ts` (`currentBranchView`, `areaScope`), yazma
 * `src/server/actions/branch-view.ts` (`saveBranchView`), ekran Hesabım › Şube görünümü ve ekranların çipi
 * (`src/components/panel/branch-view-chip.tsx`).
 *
 * - **Alan** (`VIEW_AREAS`): ekran ekran iki kip, "sube" (yalnız seçili şube) ve "firma" (firmanın tamamı). İki alanın
 *   seçenek adı başka: Şubeleri yan yana ("Yalnız seçili şube | Yan yana"), İşletme geneli giderler ("Yalnız not |
 *   Tutarla göster"); saklanan değer yine "sube" / "firma".
 * - **Tercih** kişinin hesabında (`users.branch_view`, jsonb nesne: `{"nakit":"firma"}`); eksik anahtar rolün varsayılanı.
 * - **Kilitli hesap** (müdür, şubesi seçilmiş personel) hep "sube": tercih okunmaz, yazılamaz. Müdürün kilidi ayrıca
 *   okumanın kendisinde (`currentBranchScope`), son savunma odur.
 * - **"Tümü"** seçiliyken kip anlamsız: okuma zaten firmanın tamamı, çip çizilmez.
 */

import { ALL_BRANCHES, type BranchScope, kapsamIcerir, tumuMu } from "./branches";
import { bugunOrtakMetin } from "./bugun-ortak-metin";
import type { Role } from "./constants";
import type { Dil } from "./dil";
import { zMetin } from "./dil/hata";
import { accusativeTR } from "./format";
import { giderHata } from "./giderler-hata-metin";
import { gorunumCipEkMetin } from "./gorunum-cip-ek-metin";
import { gorunumCipMetin } from "./gorunum-cip-metin";
import { iscilikMetin } from "./iscilik-metin";
import { can, canOpen } from "./roles";


export const VIEW_MODES = ["sube", "firma"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

/** Alanların sırası: Hesabım'daki kartın satır sırası */
export const VIEW_AREA_KEYS = ["odemeler", "nakit", "tutarlilik", "tedarikciler", "stok_degeri", "komisyon", "karsilastirma", "ortak_gider"] as const;
export type ViewArea = (typeof VIEW_AREA_KEYS)[number];

/** Kişinin tercihi: yalnız seçtiği alanlar (eksik alan rolün varsayılanı) */
export type BranchViewPrefs = Partial<Record<ViewArea, ViewMode>>;

export interface ViewAreaDef {
  /** Kartın satırı ve çipin adı */
  label: string;
  /** Kartta satırın altındaki tek satır: kipler ne gösterir */
  help: string;
  /** Segmentli seçimin seçenek adları */
  modes: Record<ViewMode, string>;
  /** Şube kipinde de firmanın kalan (çipte ve kartta ayrı satır); yoksa null */
  firmOnly: string | null;
  /** Varsayılan kip: yönetici (müdür ve personelde de bu, ama onlar kilitli) */
  defaults: { admin: ViewMode };
  /** Alanın ekranları (çipin çizildiği sayfalar). Rol bunlardan birini açabiliyorsa Hesabım'daki kartında satırı çıkar */
  screens: readonly string[];
}

const SUBE_FIRMA = { sube: "Yalnız şube", firma: "Firma geneli" } as const;

export const VIEW_AREAS: Record<ViewArea, ViewAreaDef> = {
  odemeler: {
    label: "Ödemeler ve faturalar",
    help: "Yalnız şube: şubenin ödemeleri ve şubeye seçilmiş faturaları; Bugün, zil, Genel bakış ve e-posta da. İşletme geneli ödemeler ve faturalar İşletme geneli kayıtlar alanına göre (varsayılan: yalnız not).",
    modes: SUBE_FIRMA,
    firmOnly: gorunumCipEkMetin.tr.odemelerFirmanin,
    defaults: { admin: "sube" },
    screens: ["/panel/hatirlaticilar"],
  },
  nakit: {
    label: "Nakit planı",
    help: "Yalnız şube: şubenin nakit akışı (satış tahmini, kasa devri, ödemeleri, faturaları, maaşları, sabit giderleri); işletme geneli ödemeler İşletme geneli kayıtlar alanına göre (varsayılan: tek satır not, tutar ve ad yok). Vergi ve SGK ödemeleri firma geneli: Tümü'de görünür.",
    modes: SUBE_FIRMA,
    firmOnly: gorunumCipEkMetin.tr.nakitFirmanin,
    defaults: { admin: "sube" },
    screens: ["/panel/hatirlaticilar/nakit"],
  },
  tutarlilik: {
    label: "Tutarlılık",
    help: "Yalnız şube: şubenin satışı ve Z'si, reçete kullanımı, sayımı ve zayisi; alım yalnız şubeye seçilmiş faturalardan.",
    modes: SUBE_FIRMA,
    firmOnly: gorunumCipEkMetin.tr.tutarlilikFirmanin,
    defaults: { admin: "sube" },
    screens: ["/panel/tutarlilik"],
  },
  tedarikciler: {
    label: "Tedarikçi bakiyeleri",
    help: "Yalnız şube: şubenin faturaları, onlara yapılan ödemeler ve şubenin kasasından ödemeler; işletme geneli faturalar ve faturasız borç İşletme geneli kayıtlar alanına göre (varsayılan: yalnız sayı).",
    modes: SUBE_FIRMA,
    firmOnly: null,
    defaults: { admin: "sube" },
    screens: ["/panel/tedarikciler", "/panel/tedarikciler/[cari]"],
  },
  stok_degeri: {
    label: "Stok değeri (FIFO)",
    help: "Yalnız şube: şubeye seçilmiş faturalardaki partilerle (işletme geneli faturalar İşletme geneli kayıtlar alanına göre); sayım tutarı, Ayarlar önizlemesi ve dışa aktarımın Stok sayfası.",
    modes: SUBE_FIRMA,
    firmOnly: null,
    defaults: { admin: "sube" },
    screens: ["/panel/sayim"],
  },
  komisyon: {
    label: "Komisyon ve hakediş",
    help: "Yalnız şube: şubenin payı ana görünüm; firmanın raporu İşletme geneli kayıtlar alanına göre (varsayılan: yalnız not); Bugün'ün Hakedişler satırı da.",
    modes: SUBE_FIRMA,
    firmOnly: null,
    defaults: { admin: "sube" },
    screens: ["/panel/komisyonlar"],
  },
  karsilastirma: {
    label: "Şubeleri yan yana",
    help: "Şube karşılaştırma, İşçilik / ciro ve Bugün'ün Şubelerde gün kartı: yalnız seçili şube ya da bütün şubeler yan yana.",
    modes: { sube: "Yalnız seçili şube", firma: "Yan yana" },
    firmOnly: null,
    defaults: { admin: "sube" },
    screens: ["/panel/raporlar", "/panel/raporlar/iscilik"],
  },
  ortak_gider: {
    label: "İşletme geneli kayıtlar",
    help: "Yalnız not: işletme geneli kayıtlar (şubesi boş ödeme, fatura, harcama, sabit gider ve yatırım) bu şubenin listesine, toplamına ve sayısına girmez, Ödemeler, Faturalar, Tedarikçiler, Nakit planı, Gelir-gider ve Genel bakış'ta tek satır not olur (Tümü'de görünür; tutar ve ad yazılmaz). Tutarla göster: işletme geneli kayıtlar şubenin ekranında kendi satırında, İşletme geneli payı (bilgi) satırı ve tutarlarıyla. Şubenin kârı iki kipte aynı.",
    modes: { sube: "Yalnız not", firma: "Tutarla göster" },
    firmOnly: null,
    defaults: { admin: "sube" },
    screens: ["/panel/gelir-gider", "/panel/harcamalar", "/panel/giderler", "/panel/faturalar"],
  },
};

export function isViewArea(v: unknown): v is ViewArea {
  return typeof v === "string" && (VIEW_AREA_KEYS as readonly string[]).includes(v);
}

export function isViewMode(v: unknown): v is ViewMode {
  return v === "sube" || v === "firma";
}

/**
 * Veritabanındaki tercihin (users.branch_view) okunması: bilinmeyen anahtar ve değer düşer, nesne değilse boş. Eski bir
 * sürümün yazdığı ya da elle bozulmuş değer ekranı düşürmez, varsayılana döner
 */
export function parseBranchView(raw: unknown): BranchViewPrefs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: BranchViewPrefs = {};
  for (const area of VIEW_AREA_KEYS) {
    if (!Object.hasOwn(raw, area)) continue;
    const v = (raw as Record<string, unknown>)[area];
    if (isViewMode(v)) out[area] = v;
  }
  return out;
}

/** Alanın varsayılan kipi (yöneticinin; müdür ve personel de bunu alır, onlar zaten kilitli ya da para ekranı görmez) */
export function defaultView(area: ViewArea): ViewMode {
  return VIEW_AREAS[area].defaults.admin;
}

/**
 * Alanın geçerli kipi. Kilitli hesap (müdür, şubesi seçilmiş personel) hep "sube"; bütün şubeleri göremeyen rolün
 * (şubesiz personel) tercihi okunmaz, varsayılan geçer; öteki hesapta tercih, yoksa rolün varsayılanı. "Tümü"
 * seçiliyken sonuç anlamsızdır (okuma zaten firmanın tamamı; `viewScope`)
 */
export function effectiveView(area: ViewArea, role: Role, locked: boolean, prefs: BranchViewPrefs): ViewMode {
  if (locked) return "sube";
  // yönetici-kapsamı: sube seçim zaten kıskaçtan geçer; kip yalnız görünüm
  if (!can(role, "sube.tumu")) return defaultView(area);
  return prefs[area] ?? defaultView(area);
}

/**
 * Okumanın kapsamı: firma kipinde "Tümü", şube kipinde seçim (src/server/branch-scope.ts › areaScope). Seçim yabancı para
 * birimli şubeyse (`yabanci`; P4) kip yok sayılır: "Tümü" ana para biriminin toplamıdır, şilin görünümü ona dönmez
 */
export function viewScope(scope: BranchScope, mode: ViewMode, yabanci = false): BranchScope {
  return mode === "firma" && !yabanci ? ALL_BRANCHES : scope;
}

/**
 * Hesabım'daki kartta rolün satırları: bütün şubeleri gören rolde (yönetici), açabildiği ekranları olan alanlar. Öteki
 * roller boş
 */
export function viewAreasFor(role: Role): ViewArea[] {
  // yönetici-kapsamı: sube seçim zaten kıskaçtan geçer; kip yalnız görünüm
  if (!can(role, "sube.tumu")) return [];
  return VIEW_AREA_KEYS.filter((a) => VIEW_AREAS[a].screens.some((p) => canOpen(role, p)));
}

/**
 * Hesabım › Şube görünümü kartının hâli: tek şube açıkken ya da para ekranı olmayan rolde yok (seçici de çizilmez),
 * şubesine kilitli hesapta tek satır, öteki hesapta kart
 */
export function branchViewCardState(o: { role: Role; locked: boolean; activeBranches: number }): "yok" | "kilitli" | "kart" {
  if (o.activeBranches < 2) return "yok";
  if (o.locked) return "kilitli";
  return viewAreasFor(o.role).length ? "kart" : "yok";
}

/** Kilitli hesabın tek satırı (Hesabım) */
export function lockedViewLine(branchName: string): string {
  return `Hesabınız ${branchName} şubesine bağlı: her ekran yalnız ${accusativeTR(branchName)} gösterir.`;
}

/**
 * Ekranın çipi çizilir mi: tek şube seçili, birden çok şube açık, rol bütün şubeleri görür, hesap kilitli değil; seçili
 * şube yabancı para birimli değil (`yabanci`; P4: o şubede firma kipi yok, "Firma geneline geç" düğmesi çizilmez)
 */
export function showViewChip(o: { scope: BranchScope; activeBranches: number; role: Role; locked: boolean; yabanci?: boolean }): boolean {
  // yönetici-kapsamı: sube çipi çizen sınırlı yöneticide çizmez (branch-view-chip.tsx)
  return !tumuMu(o.scope) && o.activeBranches >= 2 && can(o.role, "sube.tumu") && !o.locked && !o.yabanci;
}

export interface ViewChipText {
  /** "Marina görünümü" ya da "Firma geneli · Marina seçili" */
  title: string;
  /** Düğme: öbür kipe geçer */
  switchLabel: string;
  switchTo: ViewMode;
  /** Şube kipinde de firmanın kalan (yalnız şube kipinde); yoksa null */
  firmOnly: string | null;
}

/**
 * Ekranın çipinin metni (alanın kipine ve seçili şubenin adına göre). `dil`: çevrilmiş ekran verir (docs/DIL.md); kasa
 * ve stok gibi firmaya ait notu olmayan alanlarda `firmOnly` boştur
 */
export function viewChipText(area: ViewArea, mode: ViewMode, branchName: string, dil: Dil = "tr"): ViewChipText {
  const m = gorunumCipMetin(dil);
  const ek = gorunumCipEkMetin(dil);
  const only = m.yalniz(dil === "en" ? branchName : accusativeTR(branchName));
  if (area === "karsilastirma") {
    return mode === "sube"
      ? { title: m.subeGorunumu(branchName), switchLabel: ek.yanYanaGoster, switchTo: "firma", firmOnly: null }
      : { title: ek.yanYana(branchName), switchLabel: only, switchTo: "sube", firmOnly: null };
  }
  if (area === "ortak_gider") {
    return mode === "sube"
      ? { title: ek.ortakYalnizNot(branchName), switchLabel: ek.tutarlaGoster, switchTo: "firma", firmOnly: null }
      : { title: ek.ortakTutarla(branchName), switchLabel: ek.yalnizNot, switchTo: "sube", firmOnly: null };
  }
  return mode === "sube"
    ? { title: m.subeGorunumu(branchName), switchLabel: m.firmayaGec, switchTo: "firma", firmOnly: area === "odemeler" ? ek.odemelerFirmanin : area === "nakit" ? ek.nakitFirmanin : area === "tutarlilik" ? ek.tutarlilikFirmanin : VIEW_AREAS[area].firmOnly }
    : { title: m.firmaGeneli(branchName), switchLabel: only, switchTo: "sube", firmOnly: null };
}

/**
 * Bağlantının ve panel asistanının `kapsam` satırı (şube ayrımı parça 4): şube seçiliyken alanların kipi de yazılır
 * ("Marina · ödemeler ve faturalar: Yalnız şube · nakit planı: Firma geneli"); "Tümü"de yalnız "Tümü"
 */
export function areaKapsam(label: string, scope: BranchScope, parts: readonly { area: ViewArea; mode: ViewMode }[]): string {
  if (tumuMu(scope) || !parts.length) return label;
  return [label, ...parts.map((p) => `${VIEW_AREAS[p.area].label.toLocaleLowerCase("tr")}: ${VIEW_AREAS[p.area].modes[p.mode]}`)].join(" · ");
}

/** Okunan kapsamdan alanın kipi: "Tümü" okunduysa firma, tek şube okunduysa şube */
export const modeOfScope = (read: BranchScope): ViewMode => (tumuMu(read) ? "firma" : "sube");

// ---------------------------------------------------------------- Parça 6: Şubeleri yan yana, İşletme geneli giderler

/**
 * Şubeleri yan yana koyan raporların şubeleri (Şubeleri yan yana alanı, şube ayrımı parça 6): Şube karşılaştırma, İşçilik
 * / ciro ve Bugün'ün "Şubelerde gün" kartı. `read` alanın kapsamı (`areaScope("karsilastirma")`): "Yan yana" kipinde ve
 * "Tümü"de bütün şubeler, "Yalnız seçili şube" kipinde yalnız seçili şube (online kanal seçiliyse boş: kanalın kasası yok)
 */
export function compareBranchesIn<T extends { id: string }>(branches: readonly T[], read: BranchScope): T[] {
  return branches.filter((b) => kapsamIcerir(read, b.id));
}

/**
 * Şubeleri yan yana raporunun boş hâli: online kanal seçiliyken (kanalın kasası yok; "Yalnız seçili şube" kipinde rapor
 * boş kalır) kanalın metni, öteki hâlde "Açık şube yok"
 */
export function compareEmptyText(scope: BranchScope, known: readonly { id: string; name: string; kind: string }[], dil: Dil = "tr"): { title: string; description: string } {
  const m = iscilikMetin(dil);
  const b = tumuMu(scope) ? null : known.find((x) => x.id === scope);
  if (b && b.kind !== "fiziksel") {
    return { title: m.kanalSecili(b.name), description: m.kanalAciklama };
  }
  return { title: m.acikSubeYok, description: m.acikSubeAciklama };
}

/**
 * İşletme geneli giderler alanının "Yalnız not" kipindeki metni (şube ayrımı parça 6): şube seçiliyken işletme geneli
 * giderlerin tutarı yazılmaz, yalnız bu not. "Tutarla göster" kipinde bugünkü "İşletme geneli payı (bilgi)" satırı
 */
export const SHARED_COSTS_NOTE = zMetin(giderHata, (m) => m.isletmeGeneliGiderNotu);

/**
 * İşletme geneli giderlerin tutarı gizli mi: tek şube seçili ve alan "Yalnız not" kipinde. "Tümü"de gizlenecek bir şey
 * yok (işletme geneli giderler bölümlerinde bir kez sayılır)
 */
export function sharedCostsHidden(branchSelected: boolean, mode: ViewMode): boolean {
  return branchSelected && mode === "sube";
}

/**
 * İşletme geneli kayıtların "Yalnız not" kipindeki tek satırı (şube ayrımı 2, 2 Aralık 2026): şube seçiliyken Ödemeler,
 * Faturalar, Tedarikçiler ve öbür ekranlarda işletme geneli kayıt listeye, toplama ve sayıya girmez; yerinde yalnız sayı
 * ("3 işletme geneli kayıt · Tümü'de"). Tutar ve ad yazılmaz
 */
export function sharedRecordsNote(n: number, dil: Dil = "tr"): string {
  return bugunOrtakMetin(dil).isletmeGeneli(n);
}

/**
 * İşletme geneli kayıtlar görünür mü: "Tümü"de her zaman; tek şube seçiliyken yalnız İşletme geneli kayıtlar alanı "Tutarla
 * göster" kipindeyse (varsayılan "Yalnız not"). Kip kişinin tercihi (`effectiveView("ortak_gider", …)`); saf kural, okuma
 * src/server/branch-scope.ts › sharedShownFor
 */
export function sharedRecordsShown(scopeIsAll: boolean, mode: ViewMode): boolean {
  return scopeIsAll || mode === "firma";
}

/**
 * Şube seçici altındaki işaret (şube ayrımı 3, 2 Aralık 2026): şube seçiliyken kişinin firma kipine aldığı alanların
 * ekranları ("3 ekran firma geneli · Hesabım"). Çipteki "Firma geneline geç" düğmesi tercihi hesaba kalıcı yazıyor; işaret
 * bunun görünür izi. Tek şube seçili değilse, tek şube açıkken, kilitli hesapta ve bütün şubeleri görmeyen rolde yok.
 * Ekran sayısı: firma kipindeki alanların rolün açabildiği (ayrıntı sayfaları hariç) ekranları, bir ekran bir kez
 */
export function companyWideScreens(o: { scope: BranchScope; activeBranches: number; role: Role; locked: boolean; prefs: BranchViewPrefs; yabanci?: boolean }): string[] {
  // Yabancı para birimli şube seçiliyken (`yabanci`; P4) firma kipi uygulanmaz (areaScope), işaret de yok
  // yönetici-kapsamı: sube yalnız görünüm sayısı
  if (tumuMu(o.scope) || o.activeBranches < 2 || o.locked || o.yabanci || !can(o.role, "sube.tumu")) return [];
  const paths = new Set<string>();
  for (const a of viewAreasFor(o.role)) {
    if (effectiveView(a, o.role, o.locked, o.prefs) !== "firma") continue;
    for (const p of VIEW_AREAS[a].screens) if (!p.includes("[") && canOpen(o.role, p)) paths.add(p);
  }
  return [...paths];
}

/** Seçicinin altındaki işaretin metni ("3 ekran firma geneli"); ekran yoksa null. Bağlantısı Hesabım'ın kartı (`BRANCH_VIEW_HREF`) */
export function companyWideMarkText(n: number): string | null {
  return n > 0 ? `${n} ekran firma geneli · Hesabım` : null;
}

/**
 * Sitenin şubesiz gönderdiği kayıtların rozeti (Tükendi, uygulama siparişleri, masa çağrıları; şube ayrımı parça 6): tek
 * şube seçili ve birden çok şube açıkken "Bütün şubeler" (site şubeyi göndermiyor, liste süzülemez); öteki hâlde yok.
 * `baskaSube`: kişinin görmediği, siteye bağlı açık şube var (şubelerle sınırlı yönetici); onun "Tümü"sü de eksiktir
 */
export function siteWideBadge(scope: BranchScope, activeBranches: number, dil: Dil = "tr", baskaSube = false): string | null {
  return (baskaSube || !tumuMu(scope)) && activeBranches >= 2 ? (dil === "en" ? "All branches" : "Bütün şubeler") : null;
}


/** Hesabım'daki kartın başlığı ve açıklaması */
export const BRANCH_VIEW_TITLE = "Şube görünümü";
export const BRANCH_VIEW_DESCRIPTION =
  "Soldan bir şube seçtiğinizde bu ekranlar yalnız o şubeyi mi, firmanın tamamını mı göstersin? Tercih yalnız sizin hesabınızda saklanır.";

/** Çipin Hesabım bağlantısı (kartın çapası) */
export const BRANCH_VIEW_HREF = "/panel/hesap#sube-gorunumu";
/** Bütün şubeleri göremeyen hesabın kaydı (eylem reddeder) */
export const BRANCH_VIEW_LOCKED = "Hesabınız şubenize bağlı";

/** Kartın toplu düğmeleri */
export type BulkView = "sube" | "firma" | "varsayilan";

/**
 * Toplu düğmenin yazacağı tercih: "Hepsi yalnız şube" / "Hepsi firma geneli" rolün kartındaki bütün alanları yazar
 * (`users.branch_view || yama`); "Varsayılanlara dön" tercihi boşaltır (null)
 */
export function bulkViewPatch(kind: BulkView, role: Role): BranchViewPrefs | null {
  if (kind === "varsayilan") return null;
  return Object.fromEntries(viewAreasFor(role).map((a) => [a, kind])) as BranchViewPrefs;
}

// ---------------------------------------------------------------- Hep firma geneli kalanlar

/**
 * Hesabım'daki "Her zaman firma geneli" listesi (ayarı yok): neyin, neden şube seçiliyken de firmanın kaldığı. Kodun
 * kaydı aşağıda (`COMPANY_WIDE_READS`); bu liste kişiye anlatılan özetidir
 */
export const ALWAYS_COMPANY_WIDE: readonly { title: string; reason: string }[] = [
  { title: "Tam yedek", reason: "Geri yüklenebilir yedek bütün veritabanını ister (ortak tablolar ve aralarındaki bağlar)." },
  {
    title: "Vergi ve SGK: Vergi ekranı, Ödemeler'deki vergi hatırlatıcıları ve SGK, nakit planında",
    reason: "Vergi beyanı firmanın tek vergi numarasıyla; şubeye bölünmez (Vergi ekranı tahmindir, beyanı muhasebeci yürütür).",
  },
  { title: "Nakit açılış bakiyesi", reason: "Firmanın hesabı ve parasıdır." },
  { title: "Paraşüt eşitlemesi", reason: "Hesap başınadır; ortak hesap “hesap geneli” yazar." },
  { title: "Hammadde fiyatı, menü, reçete, tedarikçi kütüğü", reason: "Şubelerin ortak verisi." },
  { title: "Silme engelleri", reason: "Bütünlük denetimidir, hiçbir ekranda veri olarak görünmez." },
  { title: "Tükendi, uygulama siparişleri, masa çağrıları", reason: "Site şubeyi göndermiyor; site değişene kadar “Bütün şubeler” yazar." },
  {
    title: "Firmaya giden sabah ve haftalık e-postası",
    reason: "Alıcı firmanın kendisi; şubeye bağlı alıcı kendi şubesinin e-postasını alır. Muhasebe paketinin indirmesi seçili şubenin.",
  },
  { title: "Tutarlılık bulguları ve elle yazılan alım miktarları", reason: "Henüz şubeleri yok; şube seçiliyken yalnız sayısı yazılır (“N bulgu · Tümü'de”), liste Tümü'de." },
];

// ---------------------------------------------------------------- Kodun kaydı (tests/sube-ayrimi.test.ts)

/**
 * Şube seçiliyken de firmanın tamamını okuyan yerlerin türü:
 * - `yalniz-firma`: hep firmanın (nakit açılış bakiyesi, firmaya giden e-posta, tam yedek);
 * - `alan`: kişinin tercihine bağlı (`areaScope(alan)`);
 * - `butunluk`: silme engeli gibi denetim, veri olarak gösterilmez;
 * - `ortak-veri`: şubelerin ortak verisi ya da işletmenin günü;
 * - `sozlesme`: sitenin sözleşmesinde şube yok;
 * - `hesap`: Paraşüt hesabı başına;
 * - `gecici`: bilinen geçici istisna;
 * - `yazim`: okuma değil, kaydın hedefi işletme geneli.
 * Parça 1–5'in `bekliyor` kayıtları (sonraki parçanın kapatacağı okumalar) parça 6'da bitti (27 Kasım 2026).
 */
export type CompanyWideKind = "yalniz-firma" | "alan" | "butunluk" | "ortak-veri" | "sozlesme" | "hesap" | "gecici" | "yazim";

export interface CompanyWideRead {
  /** İşaretin kimliği: okumanın üstündeki `// şube-ayrımı: <id>` */
  id: string;
  /** "dosya#işlev" (birden çok yerse "; " ile) */
  where: string;
  kind: CompanyWideKind;
  /**
   * Şubelerle sınırlı yöneticide (docs/ROLLER.md): `sube` kümesine daralır (`currentBranchScope`), `isletme` yalnız bütün
   * Türk lirası şubeleri onunsa okunur, `kapali` hiç okunmaz (ekranı ya da eylemi ona kapalı)
   */
  kapsamli: "sube" | "isletme" | "kapali";
  /** `alan` kaydının alanı */
  area?: ViewArea;
  reason: string;
}

/** Okumanın üstündeki işaret: `// şube-ayrımı: <id>` */
export const READ_MARKER = "şube-ayrımı:";

/**
 * Şube seçimini bilerek aşan okumaların kaydı. Kaynak taraması (tests/sube-ayrimi.test.ts) her
 * `withBranchScope(ALL_BRANCHES`, `scope: ALL_BRANCHES`, kapsamsız `loadUpcoming()` / `unlinkedProducts(n)` /
 * `countUnlinkedProducts()` ve `areaScope(…)` çağrısının üstünde buradaki bir kimliğin işaretini ister; buradaki her
 * kimlik de en az bir yerde kullanılır (eskimiş kayıt kalmaz).
 */
export const COMPANY_WIDE_READS: readonly CompanyWideRead[] = [
  // Hep firma geneli
  {
    id: "eposta.firma",
    where:
      "src/server/notify/digest.ts#runReminderDigest; src/server/actions/reminders.ts#previewDigest; src/server/weekly/collect.ts#collectWeekly; src/server/data/commission.ts#loadCommissionDigest",
    kind: "yalniz-firma", kapsamli: "kapali",
    reason: "Sabah ve haftalık e-postası işletmenin tamamı için kurulur; şubeye bağlı alıcı kendi şubesinin grubunu alır",
  },
  {
    id: "vergi.firma",
    where: "src/server/data/vergi.ts#loadVergiEkrani",
    kind: "yalniz-firma", kapsamli: "isletme",
    reason: "Vergi şubeye bölünmez (sahibin kararı 27 Kasım 2026): Vergi ekranının KDV'si, kârı, geçici vergisi ve maaş vergileri seçimden bağımsız Tümü'yle (Türk lirası şubeler ve işletme geneli) okunur",
  },
  // Bütünlük ve ortak veri
  { id: "costs.dataMonths", where: "src/server/data/data-months.ts#dataMonths", kind: "butunluk", kapsamli: "sube", reason: "Personelin ve sabit giderin silme engeli bütün şubelerin aylarına bakar" },
  {
    id: "costs.kapaliAySurum3",
    where: "src/server/staff-legal-lock.ts#assertLegalClosedKept; src/server/staff-legal-lock.ts#assertPayrollSettingsKeepClosed",
    kind: "butunluk", kapsamli: "sube",
    reason: "Kapanmış hesap kuralı sürümü 3 ayının personel koruması (Maaşlar ve bordro ayarı): ayın sürümü, şubenin ilk satış ayı ve bordro ayarı işletme genelinden okunur",
  },
  {
    id: "icgoru.kisi-adlari",
    where: "src/server/data/icgoruler.ts#kisiAdlariOku; src/server/data/kisiye-bagli-hatirlatici.ts#kisiyeBagliHatirlaticilar",
    kind: "butunluk", kapsamli: "sube",
    reason: "İçgörülerin harcama artışında kişinin adını taşıyan kategori elenir, asistanın kartında ve okumalarında kişiye bağlı hatırlatıcının tutarı modele gitmez: bütün şubelerin personel ve hesap adları (hatırlatıcıda vardiyaya elle yazılanlar da) okunur, hiçbir metne girmez",
  },
  {
    id: "hatirlatici.gideri",
    where: "src/server/data/hatirlatici-giderleri.ts#eslesmeKayitlari",
    kind: "butunluk", kapsamli: "sube",
    reason: "Hatırlatıcının sabit gideri aynı adlı bütün hatırlatıcılara ve giderlere bakılarak bulunur (bir gider tek hatırlatıcının, şubesiz olan her şubeninkiyle eşleşir); gösterilen ve yazılan kayıt kişinin kapsamıyla süzülür",
  },
  { id: "dataset.companyMonths", where: "src/server/data/dataset.ts#loadDataset", kind: "ortak-veri", kapsamli: "sube", reason: "İşletmenin günü: işletme geneli giderler Tümü'nün açık günüyle oranlanır" },
  { id: "asistan.isletme-geneli", where: "src/server/assistant-ops/resolve.ts#expenseBranch", kind: "yazim", kapsamli: "kapali", reason: "Okuma değil: asistanın yazdığı gider ve hatırlatıcının işletme geneli hedefi" },
  {
    id: "asistan.ayar-etkisi",
    where: "src/server/assistant-ops/preview.ts#settingProfitDelta",
    kind: "yalniz-firma", kapsamli: "kapali",
    reason: "Asistanın ay bazlı ayar kartı (yalnız yönetici): ayar işletme geneli olduğu için ayın net kârına etkisi seçili şubeden bağımsız Tümü'yle (ana para birimindeki şubeler) hesaplanır",
  },
  {
    id: "asistan.alim-yok",
    where: "src/server/assistant-ops/stok-okuma.ts#tutarlilikSatiri",
    kind: "yalniz-firma", kapsamli: "kapali",
    reason: "Asistanın “alım yok” kartı (yalnız yönetici): elle yazılan alım miktarlarının şubesi yok, Tutarlılık'ın Tümü'deki satırı okunur",
  },
  // Alanlar (kişinin tercihi; areaScope): parça 4 Ödemeler, Nakit planı, Tedarikçiler, Komisyon
  {
    id: "alan.odemeler",
    where:
      "src/app/panel/hatirlaticilar/page.tsx#RemindersContent; src/app/panel/page.tsx#DashboardContent; src/server/data/today.ts#adminFacts; src/server/actions/notifications.ts#loadPanelNotifications; src/server/mcp/tools.ts#odemeler",
    kind: "alan", kapsamli: "sube",
    area: "odemeler",
    reason: "Ödemeler, Bugün, zil, Genel bakış ve bağlantının ödemeler aracı: firma kipinde bütün şubelerin ödemeleri ve faturaları",
  },
  {
    id: "alan.nakit",
    where: "src/app/panel/hatirlaticilar/nakit/page.tsx#CashPlanContent; src/app/panel/page.tsx#DashboardContent; src/server/mcp/tools.ts#odemeler; src/server/assistant-reads/index.ts#firmaninNakdi",
    kind: "alan", kapsamli: "isletme",
    area: "nakit",
    reason: "Nakit planı ekranı, Genel bakış'ın kartı, bağlantının nakit planı ve asistanın içgörülerindeki nakit uyarısı: firma kipinde firmanın planı",
  },
  {
    id: "alan.tedarikciler",
    where:
      "src/app/panel/tedarikciler/page.tsx#SuppliersContent; src/app/panel/tedarikciler/[cari]/page.tsx#SupplierContent; src/server/mcp/tools.ts#tedarikci_ozeti; src/app/api/export/route.ts#exportWorkbook",
    kind: "alan", kapsamli: "isletme",
    area: "tedarikciler",
    reason: "Tedarikçi bakiyeleri ve dışa aktarımın Cari hareketleri sayfası: firma kipinde tedarikçinin bütün faturaları ve carisi",
  },
  {
    id: "alan.komisyon",
    where: "src/server/data/commission.ts#loadCommissionReports; src/server/data/commission.ts#loadCommissionAlerts; src/server/data/commission.ts#loadOverduePayouts",
    kind: "alan", kapsamli: "isletme",
    area: "komisyon",
    reason: "Komisyon ekranı, zil ve Bugün'ün Hakedişler satırı: firma kipinde bütün kanalların hakedişi",
  },
  {
    id: "nakit.bakiye",
    where: "src/server/data/cash-plan.ts#loadAreaCashPlan",
    kind: "yalniz-firma", kapsamli: "isletme",
    reason: "Nakit açılış bakiyesi firmanın parası: şubenin akışında da firmanın planından okunur (bakiye ve İşletme geneli satırı)",
  },
  // Alanlar: parça 5 Tutarlılık, Stok değeri (Mutabakat'ın alanı bölümle kalktı, 28 Kasım 2026)
  {
    id: "alan.tutarlilik",
    where: "src/app/panel/tutarlilik/page.tsx#ConsistencyContent; src/app/api/export/route.ts#exportWorkbook",
    kind: "alan", kapsamli: "sube",
    area: "tutarlilik",
    reason: "Tutarlılık ve dışa aktarımın Tutarlılık sayfası: firma kipinde bütün şubelerin satışı, sayımı ve bütün faturaların alımı",
  },
  {
    id: "alan.stok_degeri",
    where:
      "src/server/data/dataset.ts#readDataset; src/app/panel/sayim/page.tsx#StockContent; src/app/panel/sayim/actions.ts#saveStaffStockExtras; src/app/panel/ayarlar/page.tsx#SettingsContent",
    kind: "alan", kapsamli: "sube",
    area: "stok_degeri",
    reason: "Stok değeri: firma kipinde FIFO havuzu bütün faturalar, devir işletme geneli, ek kalem fiyatı bütün şubelerin geçmişi",
  },
  {
    id: "komisyon.oran",
    where: "src/server/data/commission.ts#loadLightReport; src/server/data/commission.ts#loadCommissionReports",
    kind: "ortak-veri", kapsamli: "isletme",
    reason: "Komisyon oranı ve hakediş işletmenin: bütün faturalar ÷ bütün şubelerin satışı; şubenin payı ve hakediş satırları bununla",
  },
  // Alanlar: parça 6 Şubeleri yan yana (İşletme geneli giderler okumayı değiştirmez: kip veri kümesinin bayrağı,
  // sharedCostsHidden; şubenin kârı iki kipte aynı)
  {
    id: "alan.karsilastirma",
    where: "src/server/data/sube-karsilastirma.ts#loadBranchCompare; src/server/data/iscilik.ts#loadLaborReport; src/server/data/branch-day.ts#loadBranchDay",
    kind: "alan", kapsamli: "sube",
    area: "karsilastirma",
    reason: "Şube karşılaştırma, İşçilik / ciro ve Bugün'ün Şubelerde gün kartı: Yan yana kipinde bütün şubeler, Yalnız seçili şube kipinde seçim",
  },
];
