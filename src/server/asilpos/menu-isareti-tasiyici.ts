import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { after } from "next/server";

import { signedRequest } from "@/lib/karaoke/signature";
import {
  isaretHedefleri,
  SITE_ISARET_YOLU,
  siteIsaretGovdesi,
  TASIYICI_ARALIK_MS,
  TASIYICI_BEKLEME_SINIRI_MS,
  TASIYICI_BIRLESTIRME_MS,
  TASIYICI_ZAMAN_ASIMI_MS,
  tasiyiciSatiri,
  UZAKTAN_ISARET_YOLU,
  uzaktanIsaretGovdesi,
  uzaktanPanelAnahtari,
  type HedefSonucu,
} from "@/lib/menu/isaret-tasiyici";
import { uzaktanKoku } from "@/lib/yonetim-host";
import type { BranchRow } from "@/lib/branches";
import { siteLinkSecret, siteUrl } from "@/server/site-link";

/**
 * Menü işaretinin taşıyıcıları (P4; tasarım docs/planlar/kasa-menu-panelden.md §3.5 A ve B; kurallar
 * src/lib/menu/isaret-tasiyici.ts; belge docs/ASILPOS.md › Kasanın menü ucu › İşaretin taşıyıcıları).
 *
 * `touchBranchMenu` (src/server/menu/sale-items.ts) şubenin sayacını yazımın işleminde artırınca `menuIsaretiniTasi`yı
 * çağırır. Burada yalnız **yanıttan sonra** (Next `after`) iş kurulur; yazım hiçbir şey beklemez ve bu dosyadaki hiçbir
 * hata yazıma ulaşmaz. Turda şubenin o anki (işlenmiş) işareti okunur ve açık hedeflere imzalı POST gider: siteye bağlı
 * şubede site (A), anahtar tanımlıysa AsilPOS Uzaktan (B). Hata, 404, 503 ve zaman aşımı (5 sn) yutulur; tur günlüğe tek
 * satır yazar (şube, işaret, iki hedefin durumu; anahtar ve adres yazılmaz).
 *
 * **Birleştirme ve sınır** (sunucu örneği başına, şube başına): ilk tur 1 sn bekler (aynı yazımın ya da aynı anda gelen
 * yazımların dokunuşları birleşir), iki tur arası en az 10 sn. Bir tur sürerken gelen yazım bir sonraki turu ister; tur o
 * anki işareti okuduğu için art arda değişikliğin sonuncusu da en geç ~10 sn sonra taşınır. Hedefe son başarıyla giden
 * işaret yeniden gönderilmez. Tuzla ve Marina'nın durumu ayrıdır.
 *
 * **Bekleme:** her yazımın `after`'ı yalnız kendi dokunuşunu taşıyan turu bekler (tur başına bir söz), bütün döngüyü
 * değil; en çok `TASIYICI_BEKLEME_SINIRI_MS`. Uzun bir art arda yazım serisinde de hiçbir çağrının ömrü rotanın 30/60 sn
 * sınırına uzamaz; döngü, sonraki turu bekleyen yazımın çağrısında sürer.
 *
 * **İşlemden sonra:** `after` içinde koşan bir işlem (sitenin çekmesi: `syncSiteMenu`) dokunuştan sonra da sürebilir;
 * iç içe `after` hemen başlar ve tur işlenmemiş işareti okuyabilirdi. Böyle işlemler `isaretleriIslemdenSonraTasi` ile
 * sarılır: işlemin içindeki dokunuşlar biriktirilir, işlem bitince bir kez kurulur.
 *
 * İstek kapsamı dışında (betik, test) `after` hata verir: hiçbir şey yapılmaz, kasa değişikliği bağlantı sorusundan
 * (tetik C, ≤ 10 dk) öğrenir. İki hedef de kapalıysa `after` bile çağrılmaz.
 */

type Env = Readonly<Record<string, string | undefined>>;
type IsaretSubesi = Pick<BranchRow, "id" | "kind" | "active"> & { features?: readonly string[] | null };

export interface TasiyiciDeps {
  env: Env;
  fetchImpl: typeof fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Şubenin işlenmiş işareti `"<n>.<p>"` */
  readIsaret: (branchId: string) => Promise<string>;
  loadBranch: (branchId: string) => Promise<IsaretSubesi | null>;
  log: (uyari: boolean, satir: string) => void;
  /** Yanıttan sonraya bırakır (Next `after`); testte sahte */
  zamanla?: (is: () => Promise<void>) => void;
  /** Bir çağrının en uzun beklemesi (testte kısa); yoksa `TASIYICI_BEKLEME_SINIRI_MS` */
  beklemeSiniriMs?: number;
}

const varsayilanDeps = (): TasiyiciDeps => ({
  env: process.env,
  fetchImpl: (...a) => fetch(...a),
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  // Dinamik içe aktarma: menu.ts ve branches.ts sale-items.ts'i içe aktarıyor (döngü olmasın)
  readIsaret: async (branchId) => {
    const [{ readMenuDurumu }, { menuIsaret }, { getDb }] = await Promise.all([import("@/server/asilpos/menu"), import("@/lib/menu/pos-menu"), import("@/server/db")]);
    const d = await readMenuDurumu(getDb(), branchId);
    return menuIsaret(d.mark.n, d.p);
  },
  loadBranch: async (branchId) => {
    const [{ getBranch }, { getDb }] = await Promise.all([import("@/server/branches"), import("@/server/db")]);
    return getBranch(getDb(), branchId);
  },
  log: (uyari, satir) => (uyari ? console.warn(satir) : console.info(satir)),
});

/** En az bir hedefin anahtarı var mı (yoksa hiçbir iş kurulmaz) */
export function tasiyiciAcik(env: Env = process.env): boolean {
  return siteLinkSecret(env) !== null || uzaktanPanelAnahtari(env) !== null;
}

/** Bir turun sözü: o turdan önce gelen dokunuşların çağrıları bunu bekler */
interface TurSozu {
  soz: Promise<void>;
  coz: () => void;
}

function yeniSoz(): TurSozu {
  let coz = () => {};
  const soz = new Promise<void>((r) => (coz = r));
  return { soz, coz };
}

interface SubeDurumu {
  /** Son turun bittiği an */
  son: number;
  /** Henüz okunmamış dokunuşları taşıyacak tur (son turdan sonra yeni yazım geldi); yoksa null */
  sonraki: TurSozu | null;
  /** Süren döngü; yoksa null */
  bekleyen: Promise<void> | null;
  /** Döngünün son canlılık anı (askıda kalmış döngüyü tanımak için) */
  nabiz: number;
  /** Süren döngünün sırası (yalnız kendi döngüsü `bekleyen`i boşaltır) */
  dongu: number;
  /** Hedefe son başarıyla giden işaret */
  giden: { site: string | null; uzaktan: string | null };
}

const durumlar = new Map<string, SubeDurumu>();
/** Bu kadar süre ses vermeyen döngü ölü sayılır (örnek durduruldu) ve yenisi kurulur */
const ASKIDA_MS = TASIYICI_ARALIK_MS + 2 * TASIYICI_ZAMAN_ASIMI_MS + 60_000;

/** Testler için: bütün şubelerin bellekteki durumunu siler */
export function tasiyiciDurumunuSifirla(): void {
  durumlar.clear();
}

/** `isaretleriIslemdenSonraTasi`nın biriktirdiği dokunuşlar */
interface Biriktirici {
  ids: Set<string>;
  deps: TasiyiciDeps | null;
}
const biriktirici = new AsyncLocalStorage<Biriktirici>();

/**
 * `fn` (bir işlem) bitene dek içindeki dokunuşları biriktirir, bitince (işlem işlenmiş ya da geri alınmış) bir kez kurar:
 * tur işlenmemiş işareti okumaz. `after` içinde koşan işlemler (sitenin çekmesi) bununla sarılır. İç içe çağrıda dıştaki
 * biriktirir
 */
export async function isaretleriIslemdenSonraTasi<T>(fn: () => Promise<T>): Promise<T> {
  if (biriktirici.getStore()) return fn();
  const b: Biriktirici = { ids: new Set(), deps: null };
  try {
    return await biriktirici.run(b, fn);
  } finally {
    if (b.ids.size) menuIsaretiniTasi([...b.ids], b.deps ?? undefined);
  }
}

/**
 * Yazımın işleminden çağrılır (touchBranchMenu): şubelerin işaretini yanıttan sonra taşır. Hiçbir zaman hata
 * fırlatmaz ve beklemez
 */
export function menuIsaretiniTasi(branchIds: readonly string[], deps: TasiyiciDeps = varsayilanDeps()): void {
  try {
    const ids = [...new Set(branchIds)].sort();
    if (!ids.length || !tasiyiciAcik(deps.env)) return;
    const b = biriktirici.getStore();
    if (b) {
      for (const id of ids) b.ids.add(id);
      b.deps ??= deps;
      return;
    }
    (deps.zamanla ?? after)(async () => {
      await Promise.all(ids.map((id) => isaretiTasi(id, deps)));
    });
  } catch {
    // İstek kapsamı dışında (betik, test): yedek yol (bağlantı sorusu) yeter
  }
}

/**
 * Şubenin işaretini birleştirerek taşır; süren döngü varsa ona katılır. Yalnız bu dokunuşu taşıyacak turu bekler
 * (en çok bekleme sınırı kadar). Hata fırlatmaz
 */
export function isaretiTasi(branchId: string, deps: TasiyiciDeps = varsayilanDeps()): Promise<void> {
  let st = durumlar.get(branchId);
  if (!st) {
    st = { son: 0, sonraki: null, bekleyen: null, nabiz: 0, dongu: 0, giden: { site: null, uzaktan: null } };
    durumlar.set(branchId, st);
  }
  st.sonraki ??= yeniSoz();
  const benimTurum = st.sonraki.soz;
  if (!st.bekleyen || deps.now() - st.nabiz >= ASKIDA_MS) {
    st.nabiz = deps.now();
    st.dongu += 1;
    st.bekleyen = surdur(branchId, st, st.dongu, deps);
  }
  return sinirla(benimTurum, deps.beklemeSiniriMs ?? TASIYICI_BEKLEME_SINIRI_MS);
}

/** Sözü en çok `ms` bekler (gerçek saat; tur sürer, yalnız çağrı bırakır) */
function sinirla(p: Promise<void>, ms: number): Promise<void> {
  let zaman: ReturnType<typeof setTimeout> | undefined;
  const sinir = new Promise<void>((r) => (zaman = setTimeout(r, ms)));
  return Promise.race([p, sinir]).finally(() => clearTimeout(zaman));
}

async function surdur(branchId: string, st: SubeDurumu, dongu: number, deps: TasiyiciDeps): Promise<void> {
  try {
    while (st.sonraki && st.dongu === dongu) {
      await deps.sleep(Math.max(TASIYICI_BIRLESTIRME_MS, st.son + TASIYICI_ARALIK_MS - deps.now()));
      // Beklerken gelen yazımlar bu turun okuduğu işarette; tur sürerken gelen bir sonraki turu ister
      const bu = st.sonraki;
      st.sonraki = null;
      st.nabiz = deps.now();
      try {
        await tur(branchId, st, deps);
      } finally {
        bu?.coz();
      }
      st.son = deps.now();
      st.nabiz = st.son;
    }
  } finally {
    // Döngünün son denetimiyle aynı adımda (araya bekleme girmez): o arada gelen yazım kaybolmaz
    if (st.dongu === dongu) st.bekleyen = null;
  }
}

async function tur(branchId: string, st: SubeDurumu, deps: TasiyiciDeps): Promise<void> {
  let isaret = "?";
  try {
    const site = siteLinkSecret(deps.env);
    const uzaktan = uzaktanPanelAnahtari(deps.env);
    if (!site && !uzaktan) return;
    const branch = await deps.loadBranch(branchId);
    if (!branch) return;
    const hedef = isaretHedefleri(branch, { siteAnahtari: site !== null, uzaktanAnahtari: uzaktan !== null });
    if (!hedef.site && !hedef.uzaktan) return;
    isaret = await deps.readIsaret(branchId);
    const okunan = isaret;
    const gonder = async (ad: "site" | "uzaktan", secret: string, url: URL, body: string): Promise<HedefSonucu> => {
      const sonuc = await imzaliPost(secret, url, body, deps);
      if (/^2\d\d$/.test(sonuc)) st.giden[ad] = okunan;
      return sonuc;
    };
    const [siteSonucu, uzaktanSonucu] = await Promise.all([
      hedef.site && site && st.giden.site !== isaret ? gonder("site", site, new URL(`${siteUrl(deps.env)}${SITE_ISARET_YOLU}`), siteIsaretGovdesi(branchId)) : Promise.resolve("-"),
      hedef.uzaktan && uzaktan && st.giden.uzaktan !== isaret
        ? gonder("uzaktan", uzaktan, new URL(`${uzaktanKoku(deps.env)}${UZAKTAN_ISARET_YOLU}`), uzaktanIsaretGovdesi(branchId, isaret))
        : Promise.resolve("-"),
    ]);
    if (siteSonucu === "-" && uzaktanSonucu === "-") return;
    const { uyari, satir } = tasiyiciSatiri({ sube: branchId, isaret, site: siteSonucu, uzaktan: uzaktanSonucu });
    deps.log(uyari, satir);
  } catch (e) {
    // Okuma hatası (veritabanı): tek satır, yalnız hatanın türü
    deps.log(true, `[asilpos menu-isareti] sube=${branchId} isaret=${isaret} hata=${e instanceof Error ? e.name : "bilinmiyor"}`);
  }
}

/** İmzalı POST; yanıtın durumu, "zaman_asimi" ya da "ag_hatasi". Yönlendirme izlenmez (imza yolu kapsar) */
async function imzaliPost(secret: string, url: URL, body: string, deps: TasiyiciDeps): Promise<HedefSonucu> {
  try {
    const req = signedRequest(secret, "POST", url, body, deps.now());
    const res = await deps.fetchImpl(url, { ...req, signal: AbortSignal.timeout(TASIYICI_ZAMAN_ASIMI_MS), cache: "no-store", redirect: "manual" });
    await res.body?.cancel().catch(() => undefined);
    return String(res.status);
  } catch (e) {
    const ad = e instanceof Error ? e.name : "";
    return ad === "TimeoutError" || ad === "AbortError" ? "zaman_asimi" : "ag_hatasi";
  }
}
