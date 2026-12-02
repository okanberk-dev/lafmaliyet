import "server-only";

import { after } from "next/server";

import { signedRequest } from "@/lib/karaoke/signature";
import {
  isaretHedefleri,
  SITE_ISARET_YOLU,
  siteIsaretGovdesi,
  TASIYICI_ARALIK_MS,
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

interface SubeDurumu {
  /** Son turun bittiği an */
  son: number;
  /** Son turdan sonra yeni yazım geldi */
  kirli: boolean;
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

/**
 * Yazımın işleminden çağrılır (touchBranchMenu): şubelerin işaretini yanıttan sonra taşır. Hiçbir zaman hata
 * fırlatmaz ve beklemez
 */
export function menuIsaretiniTasi(branchIds: readonly string[], deps: TasiyiciDeps = varsayilanDeps()): void {
  try {
    const ids = [...new Set(branchIds)].sort();
    if (!ids.length || !tasiyiciAcik(deps.env)) return;
    after(async () => {
      await Promise.all(ids.map((id) => isaretiTasi(id, deps)));
    });
  } catch {
    // İstek kapsamı dışında (betik, test): yedek yol (bağlantı sorusu) yeter
  }
}

/** Şubenin işaretini birleştirerek taşır; süren döngü varsa ona katılır. Hata fırlatmaz */
export function isaretiTasi(branchId: string, deps: TasiyiciDeps = varsayilanDeps()): Promise<void> {
  let st = durumlar.get(branchId);
  if (!st) {
    st = { son: 0, kirli: false, bekleyen: null, nabiz: 0, dongu: 0, giden: { site: null, uzaktan: null } };
    durumlar.set(branchId, st);
  }
  st.kirli = true;
  if (st.bekleyen && deps.now() - st.nabiz < ASKIDA_MS) return st.bekleyen;
  st.nabiz = deps.now();
  st.dongu += 1;
  const p = surdur(branchId, st, st.dongu, deps);
  st.bekleyen = p;
  return p;
}

async function surdur(branchId: string, st: SubeDurumu, dongu: number, deps: TasiyiciDeps): Promise<void> {
  try {
    while (st.kirli) {
      await deps.sleep(Math.max(TASIYICI_BIRLESTIRME_MS, st.son + TASIYICI_ARALIK_MS - deps.now()));
      // Beklerken gelen yazımlar bu turun okuduğu işarette; tur sürerken gelen bir sonraki turu ister
      st.kirli = false;
      st.nabiz = deps.now();
      await tur(branchId, st, deps);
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
