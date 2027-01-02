import "server-only";

// yönetici-kapsamı: kapali dosya: kartlarının hiçbiri şubelerle sınırlı yöneticiye açık değil (arac-kapsami.ts › SINIRLI_ARACLAR)

import { z } from "zod";

import { KartReddi, option, question, QuestionError } from "@/lib/assistant/ask";
import { tumuSozu } from "@/lib/assistant/gorunum";
import { gorunumKartMetin } from "@/lib/assistant/gorunum-kart-metin";
import type { OpName } from "@/lib/assistant/op-specs";
import { kisininSozu } from "@/lib/assistant/sorma-sinifi";
import { ALL_BRANCHES, type BranchRow, type BranchScope } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { gelirGiderKural } from "@/lib/gelir-gider-kural-metin";
import { karaokeOrtakMetin } from "@/lib/karaoke/karaoke-ortak-metin";
import { cleanName, foldName } from "@/lib/mcp/answers/common";
import { branchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { siteLinkSecret } from "@/server/site-link";
import { loadSiteSales, SITE_SALES_FIRST_MONTH } from "@/server/site-sales/sync";

import { ayKapandi, kapaliAy, latestDay, monthOf, NO_CHANGE, yazi, zYm } from "./onizleme-ortak";
import { isletmeGeneliMi, pickByName } from "./resolve";
import type { OpPreview, PreviewCtx } from "./types";

/*
 * Panelin şube görünümü ve "Siteden yenile" kartlarının önizlemesi (SALT OKUR; docs/ASISTAN-ISLEMLER.md § 2.9). İkisi de bir
 * ekran düğmesinin eylemidir: şube seçicisi (çerez) ve Gelir-gider'deki "Siteden yenile".
 */

// ---------------------------------------------------------------- Panelin şube görünümü

const gorunumArgs = z.object({ scope: z.string().min(1).max(40) });

/** Görünümün kartta ve iletide adı */
export const gorunumAdi = (scope: BranchScope, branches: readonly BranchRow[], dil: Dil): string => branches.find((b) => b.id === scope)?.name ?? gorunumKartMetin(dil).gorunum.butunSubeler;

/** Görünüm hâlâ seçilebiliyor mu: eylem kapanmış şubeyi sessizce "Tümü"ye düşürürdü. Seçilemiyorsa nedeni */
export async function gorunumKapali(scope: BranchScope, dil: Dil): Promise<string | null> {
  if (scope === ALL_BRANCHES) return null;
  const branches = await listBranches();
  return branches.some((b) => b.id === scope && b.active) ? null : gorunumKartMetin(dil).gorunum.subeKapali(gorunumAdi(scope, branches, dil));
}

/** Gösterilecek görünüm: şube seçicisindeki etkin şubelerden biri ya da hepsi; söylenmediyse seçenekler sorulur */
function hedefGorunum(raw: string | undefined, acik: readonly BranchRow[], ctx: PreviewCtx, dil: Dil): BranchScope {
  const { hangisi, butunSubeler } = gorunumKartMetin(dil).gorunum;
  if (!raw) {
    const secenekler = [...acik.filter((b) => b.id !== ctx.scope).map((b) => b.name), ...(ctx.scope === ALL_BRANCHES ? [] : [butunSubeler])];
    throw new QuestionError("Panelde hangi şube gösterilecek? Kullanıcıya sor; kendin seçme.", question("sube", hangisi, secenekler.map((x) => option(x))));
  }
  const q = foldName(raw);
  if (isletmeGeneliMi(raw) || [gorunumKartMetin.tr, gorunumKartMetin.en].some((m) => foldName(m.gorunum.butunSubeler) === q)) return ALL_BRANCHES;
  if (!acik.some((b) => foldName(b.name).includes(q))) throw new KartReddi(yazi(dil).m.red.subeYok(cleanName(raw, 40), acik.map((b) => b.name).join(", ")));
  return pickByName(acik, raw, (b) => b.name, "Şube", "", { field: "sube", text: hangisi }, dil).id;
}

const branchView: OpPreview<"sube_gorunumu", z.output<typeof gorunumArgs>, z.output<typeof gorunumArgs>> = {
  args: gorunumArgs,
  before: gorunumArgs,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { gorunum: t } = gorunumKartMetin(dil);
    const acik = ctx.branches.filter((b) => b.active);
    if (acik.length < 2) throw new KartReddi(t.tekSube);
    const hedef = hedefGorunum(input.sube, acik, ctx, dil);
    const ad = gorunumAdi(hedef, ctx.branches, dil);
    if (hedef === ctx.scope) throw NO_CHANGE(`Panel zaten ${ad} görünümünde`);
    const subeler = acik.filter((b) => b.id !== hedef).map((b) => b.name);
    return {
      card: {
        title: t.baslik(ad),
        subject: ad,
        branch: "",
        day: "",
        lines: [{ label: t.etiket, from: gorunumAdi(ctx.scope, ctx.branches, dil), to: ad }],
        effects: [],
        undo: t.geri,
        undoable: true,
        warnings: [],
        gorunum: { once: ctx.scope, sonra: hedef },
      },
      args: { scope: hedef },
      before: { scope: ctx.scope },
      branch: null,
      // Bütün şubelerde kişinin söylediği ad aranır ("bütün şubelere geç", "show all branches"); öteki şubelerin adı karışmamalı
      adlar: [hedef === ALL_BRANCHES ? tumuSozu(kisininSozu(ctx.turns).soz ?? "") : ad],
      karisan: subeler,
    };
  },
  async stale(args, before, dil = "tr") {
    const { scope } = await branchScope();
    if (scope !== before.scope && scope !== args.scope) return gorunumKartMetin(dil).gorunum.degisti;
    return gorunumKapali(args.scope, dil);
  },
};

// ---------------------------------------------------------------- Site satışları

const siteArgs = z.object({ aylar: z.array(zYm).min(1).max(3) });
/** Ayların kart açılırkenki son okunuşu ve kapanmış olanlar */
const siteBefore = z.object({ okuma: z.record(z.string(), z.string().nullable()), kapali: z.array(zYm) });

/** Ayların siteden son okunduğu an; hiç okunmadıysa null */
export async function sonOkumalar(aylar: readonly string[]): Promise<Record<string, string | null>> {
  const kayitlar = new Map((await loadSiteSales()).map((r) => [r.month, r.pulledAt]));
  return Object.fromEntries(aylar.map((ay) => [ay, kayitlar.get(ay) ?? null]));
}

const siteSales: OpPreview<"site_satislarini_yenile", z.output<typeof siteArgs>, z.output<typeof siteBefore>> = {
  args: siteArgs,
  before: siteBefore,
  async preview(input, ctx) {
    const { dil, m, monthLabel, tarihSaat } = yazi(ctx.dil);
    const { site: t } = gorunumKartMetin(dil);
    // Yeniden eskiye; düğmenin sınırları (site-sales.ts) onayda yine denetlenir
    const aylar = [...new Set(input.aylar)].sort().reverse();
    if (aylar[0] > monthOf(latestDay(ctx))) throw new KartReddi(gelirGiderKural(dil).ileriAySatisi);
    if (aylar.at(-1)! < SITE_SALES_FIRST_MONTH) throw new KartReddi(gelirGiderKural(dil).onlineSatisOncesi(monthLabel(SITE_SALES_FIRST_MONTH)));
    if (!siteLinkSecret()) throw new KartReddi(karaokeOrtakMetin(dil).laffogatoNetBaglantisiKurulmamis);
    const okuma = await sonOkumalar(aylar);
    const kapali: string[] = [];
    for (const ay of aylar) if (await kapaliAy(ay, dil)) kapali.push(ay);
    const adlar = (list: readonly string[]) => list.map((ay) => monthLabel(ay)).join(", ");
    return {
      card: {
        title: t.baslik(adlar(aylar)),
        subject: t.konu,
        branch: m.isletmeGeneli,
        day: "",
        lines: aylar.map((ay) => ({ label: monthLabel(ay), from: okuma[ay] ? t.sonOkuma(tarihSaat(okuma[ay])) : t.okunmadi, to: t.okunacak })),
        effects: ["gelirGider", "stok"],
        undo: t.geri,
        undoable: false,
        warnings: [...(kapali.length ? [t.kapanmis(adlar(kapali))] : []), t.uyari],
      },
      args: { aylar },
      before: { okuma, kapali },
      branch: null,
      kapaliAy: kapali.length > 0,
    };
  },
  async stale(args, before, dil = "tr") {
    for (const ay of args.aylar) {
      const kapandi = await ayKapandi(ay, { kapali: before.kapali.includes(ay) }, dil);
      if (kapandi) return kapandi;
    }
    const simdi = await sonOkumalar(args.aylar);
    const yenilenen = args.aylar.filter((ay) => simdi[ay] !== before.okuma[ay]);
    return yenilenen.length ? gorunumKartMetin(dil).site.yenilendi(yenilenen.map((ay) => yazi(dil).monthLabel(ay)).join(", ")) : null;
  },
};

/** Ailenin önizlemeleri; preview.ts kendi listesine katar */
export const GORUNUM_VE_SITE = {
  sube_gorunumu: branchView as OpPreview<"sube_gorunumu", unknown, unknown>,
  site_satislarini_yenile: siteSales as OpPreview<"site_satislarini_yenile", unknown, unknown>,
} satisfies { [N in OpName]?: OpPreview<N, unknown, unknown> };
