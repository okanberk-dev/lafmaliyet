import "server-only";

// yönetici-kapsamı: kapali dosya: kartlarının hiçbiri şubelerle sınırlı yöneticiye açık değil (arac-kapsami.ts › SINIRLI_ARACLAR)

import { z } from "zod";

import { KartReddi } from "@/lib/assistant/ask";
import type { OpCardLine } from "@/lib/assistant/ops";
import type { OpName } from "@/lib/assistant/op-specs";
import { stokKartMetin } from "@/lib/assistant/stok-kart-metin";
import { ALL_BRANCHES } from "@/lib/branches";
import { currentMonthTR } from "@/lib/calc/engine";
import type { Dil } from "@/lib/dil";
import { isCountable } from "@/lib/ingredient-usage";
import { cleanName, foldName, ToolInputError } from "@/lib/mcp/answers/common";
import { displayUnit, esikMetni, STOCK_ESTIMATE_PATH } from "@/lib/stock-estimate";
import { ekranTipteAcik, tipKapaliMetni, tipliEkran } from "@/lib/sube-tipi";
import { activeProductsUsing } from "@/server/data/ingredient-usage";
import { getDb } from "@/server/db";
import { switchDayOf } from "@/server/pos/tills";

import { ayHali, ayKapandi, hammaddeBul, kapaliAy, latestDay, NO_CHANGE, plainText, yazi, zYm } from "./onizleme-ortak";
import { physicalBranch, pickByName } from "./resolve";
import { alimSatiri, bulgular, bulguOku, esikOku, tutarlilikSatiri, zBulgu, zEsik, type Bulgu } from "./stok-okuma";
import type { OpPreview, PreviewCtx } from "./types";

/*
 * Kritik eşik, "Alım yok (0)" ve bulgu kartlarının önizlemesi (T25; SALT OKUR; docs/ASISTAN-ISLEMLER.md § 2.7). Faturanın
 * şubesi öteki fatura kartlarının yanında, preview.ts'tedir.
 */

const buAy = (ctx: PreviewCtx) => currentMonthTR(ctx.now);
const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- Kritik stok eşiği

/** `deger`: Tahmini stok'un kutusuna yazılacağı gibi, sayım biriminde ("2,5"); `qty`: malzemenin kendi biriminde; `kat`: ikisinin oranı */
const esikArgs = z.object({ branchId: z.string().min(1).max(24), ingredientId: z.number().int().positive(), name: z.string(), deger: z.string().max(40), qty: z.number(), kat: z.number().positive() });

const stockThreshold: OpPreview<"kritik_stok_esigi", z.output<typeof esikArgs>, z.output<typeof zEsik>> = {
  args: esikArgs,
  before: zEsik,
  async preview(input, ctx) {
    const { e, dil, dayText } = yazi(ctx.dil);
    const { esik, etiket: et, yok } = stokKartMetin(dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:kritik_stok_esigi", dil);
    // Ekranın iki kapısı: mağazada Tahmini stok yok; kasası AsilPOS'a geçmemiş şubenin tahmini de eşiği de görünmez
    if (!ekranTipteAcik(STOCK_ESTIMATE_PATH, b)) throw new KartReddi(tipKapaliMetni(tipliEkran(STOCK_ESTIMATE_PATH)!, dil).baslik);
    if (!(await switchDayOf(b.id))) throw new KartReddi(esik.tahminYok(b.name));
    const ing = await hammaddeBul(input.hammadde, dil);
    const ad = cleanName(ing.name, 80);
    const kullanan = ing.active || !ing.countUnit ? null : await activeProductsUsing(getDb(), [ing.id]);
    if (!isCountable(ing, Boolean(kullanan?.has(ing.id)))) throw new ToolInputError(`${ad} sayım listesinde değil (pasif ya da “Sayılmaz”): Tahmini stok'ta görünmez, eşiği yazılmaz. Kart açılmadı.`);
    const once = await esikOku(b.id, ing.id);
    if (!once) throw new ToolInputError(`${ad} bulunamadı. Kart açılmadı.`);
    const birim = displayUnit(ing);
    const qty = input.esik * birim.factor;
    const yaz = (v: number | null) => (v === null ? yok : esikMetni(v, birim, dil));
    if (once.qty !== null && Math.abs(once.qty - qty) < 1e-9) throw NO_CHANGE(`${ad} kritik eşiği ${b.name} şubesinde zaten ${esikMetni(qty, birim)}`);
    return {
      card: {
        title: esik.baslik(b.name, ad, yaz(qty)),
        subject: ad,
        branch: b.name,
        day: dayText(latestDay(ctx)),
        lines: [
          { label: e.sube, to: b.name },
          { label: e.malzeme, to: ad },
          { label: et.esik, from: yaz(once.qty), to: yaz(qty) },
        ],
        effects: [],
        undo: once.qty === null ? esik.geriElle : esik.geri,
        undoable: once.qty !== null,
        warnings: [esik.uyari],
      },
      args: { branchId: b.id, ingredientId: ing.id, name: ad, deger: String(input.esik).replace(".", ","), qty, kat: birim.factor },
      before: once,
      branch: b.id,
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await esikOku(args.branchId, args.ingredientId), before) ? null : stokKartMetin(dil).esik.degisti),
};

// ---------------------------------------------------------------- Alım yok (0)

const alimArgs = z.object({ month: zYm, ingredientId: z.number().int().positive() });
const alimBefore = ayHali.extend({ artti: z.boolean() });

const noPurchase: OpPreview<"alim_yok_isaretle", z.output<typeof alimArgs>, z.output<typeof alimBefore>> = {
  args: alimArgs,
  before: alimBefore,
  async preview(input, ctx) {
    const { m, e, dil, miktar, monthLabel } = yazi(ctx.dil);
    const { alim, etiket: et } = stokKartMetin(dil);
    if (input.ay > buAy(ctx)) throw new KartReddi(alim.gelecek);
    const ing = await hammaddeBul(input.hammadde, dil);
    const [ad, ay] = [cleanName(ing.name, 80), monthLabel(input.ay)];
    const yazili = await alimSatiri(input.ay, ing.id);
    if (yazili) throw new KartReddi(alim.yazili(ad, ay, miktar(yazili.qty, ing.unit)));
    // Tutarlılık'ın "Alım yok (0)" düğmesiyle aynı koşul: iki ay da sayılmış, alımı girilmemiş, bekleyen faturası yok
    const satir = await tutarlilikSatiri(input.ay, ing.id);
    if (satir?.stock === "held" || satir?.stock === "rejected") throw new KartReddi(alim.bekleyen(ad, ay));
    if (satir?.stock !== "needsPurchase") throw new KartReddi(alim.sayilmamis(ad, ay));
    const artti = (satir.stockDrop ?? 0) < 0;
    const kapali = (await kapaliAy(input.ay, dil)) !== null;
    return {
      card: {
        title: alim.baslik(ad, ay),
        subject: ad,
        branch: m.isletmeGeneli,
        day: ay,
        lines: [
          { label: e.ay, to: ay },
          { label: e.malzeme, to: ad },
          { label: et.alinan, from: alim.girilmemis, to: miktar(0, ing.unit) },
        ],
        effects: ["stok"],
        undo: alim.geri,
        undoable: true,
        warnings: [...(kapali ? [m.ay.kapali(ay)] : []), ...(artti ? [alim.artti] : []), alim.uyari],
      },
      args: { month: input.ay, ingredientId: ing.id },
      before: { artti, kapali },
      branch: ALL_BRANCHES,
      kapaliAy: kapali,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = (await alimSatiri(args.month, args.ingredientId)) ? null : await tutarlilikSatiri(args.month, args.ingredientId);
    return now?.stock === "needsPurchase" && (now.stockDrop ?? 0) < 0 === before.artti ? ayKapandi(args.month, before, dil) : stokKartMetin(dil).alim.degisti;
  },
};

// ---------------------------------------------------------------- Tutarlılık › Bulgular

const GENEL = stokKartMetin.tr.bulgu.genelBolum;
/** Hazır bölüm Türkçe saklanır, okuyanın dilinde gösterilir (src/app/panel/tutarlilik/bulgu-bolumu.ts ile aynı kural) */
const bolumAdi = (bolum: string, dil: Dil) => (bolum === GENEL ? stokKartMetin(dil).bulgu.genelBolum : cleanName(bolum, 80));

type BulguSatiri = Awaited<ReturnType<typeof bulgular>>[number];
const bulguBul = (rows: readonly BulguSatiri[], ad: string, dil: Dil) =>
  pickByName(
    rows,
    ad,
    (r) => r.title,
    "Bulgu",
    // dil-sabit: model okur
    `Bulgular: ${rows.filter((r) => !r.resolved).slice(0, 12).map((r) => cleanName(r.title, 60)).join(", ") || "açık bulgu yok"}.`,
    { field: "bulgu", text: stokKartMetin(dil).bulgu.hangisi, detail: (r, d) => `${bolumAdi(r.section, d)} · ${stokKartMetin(d).bulgu.durum(r.resolved)}` },
    dil,
  );

const bulguArgs = zBulgu.pick({ section: true, title: true, detail: true }).extend({ id: z.number().int().positive().nullable() });
const bulguBefore = z.object({ kayit: zBulgu.nullable() });

const findingSave: OpPreview<"bulgu_yaz", z.output<typeof bulguArgs>, z.output<typeof bulguBefore>> = {
  args: bulguArgs,
  before: bulguBefore,
  async preview(input, ctx) {
    const { m, dil, dayText } = yazi(ctx.dil);
    const { bulgu, etiket: et, yok } = stokKartMetin(dil);
    const rows = await bulgular();
    const eski = input.bulgu ? bulguBul(rows, input.bulgu, dil) : null;
    const kayit: Bulgu | null = eski && zBulgu.parse(eski);
    const title = plainText(input.baslik) ?? kayit?.title;
    if (!title) throw new ToolInputError("Yeni bulgunun başlığı eksik. Kullanıcıya sor, kendin yazma.");
    // Var olan bölüm adıyla yazılır; hazır bölümün İngilizcesi de Türkçe saklanır
    const istenen = plainText(input.bolum);
    const section = !istenen
      ? (kayit?.section ?? GENEL)
      : foldName(istenen) === foldName(bulgu.genelBolum)
        ? GENEL
        : (rows.find((r) => foldName(r.section) === foldName(istenen))?.section ?? istenen);
    const detail = plainText(input.ayrinti) ?? kayit?.detail ?? null;
    if (kayit && kayit.section === section && kayit.title === title && kayit.detail === detail) throw NO_CHANGE("Bulgu zaten böyle");
    if (!kayit && rows.some((r) => !r.resolved && foldName(r.title) === foldName(title) && foldName(r.section) === foldName(section))) throw NO_CHANGE("Bu bölümde aynı başlıkla açık bir bulgu zaten var");
    const satir = (label: string, a: string | null | undefined, b: string): OpCardLine => ({ label, ...(!kayit || a === b ? {} : { from: a ?? yok }), to: b });
    const ayrinti = (v: string | null | undefined) => (v ? cleanName(v, 1000) : null);
    return {
      card: {
        title: kayit ? bulgu.baslik(cleanName(title, 80)) : bulgu.yeniBaslik(cleanName(title, 80)),
        subject: cleanName(title, 80),
        branch: m.isletmeGeneli,
        day: dayText(latestDay(ctx)),
        lines: [
          satir(et.bolum, kayit && bolumAdi(kayit.section, dil), bolumAdi(section, dil)),
          satir(et.baslik, kayit && cleanName(kayit.title, 200), cleanName(title, 200)),
          // Kayıtlı ayrıntı serbest metindir, asistana gitmez
          ...(detail ? [{ ...satir(et.ayrinti, ayrinti(kayit?.detail), ayrinti(detail)!), ...(kayit?.detail ? { yalnizKart: true as const } : {}) }] : []),
        ],
        effects: [],
        undo: kayit ? bulgu.geri : bulgu.geriYeni,
        undoable: true,
        warnings: [bulgu.uyari],
      },
      args: { id: eski?.id ?? null, section, title, detail },
      before: { kayit },
      branch: ALL_BRANCHES,
    };
  },
  async stale(args, before, dil = "tr") {
    const { bulgu } = stokKartMetin(dil);
    if (args.id !== null) return ayni(await bulguOku(args.id), before.kayit) ? null : bulgu.degisti;
    const acik = (await bulgular()).some((r) => !r.resolved && foldName(r.title) === foldName(args.title) && foldName(r.section) === foldName(args.section));
    return acik ? bulgu.eklendi : null;
  },
};

const durumArgs = z.object({ id: z.number().int().positive(), cozuldu: z.boolean() });

const findingResolve: OpPreview<"bulgu_cozuldu", z.output<typeof durumArgs>, Bulgu> = {
  args: durumArgs,
  before: zBulgu,
  async preview(input, ctx) {
    const { m, dil, dayText } = yazi(ctx.dil);
    const { bulgu, etiket: et } = stokKartMetin(dil);
    const rows = await bulgular();
    // Aynı ad hem açık hem çözülmüş olabilir: önce durumu değişecek olanlarda aranır
    const uygun = rows.filter((r) => r.resolved !== input.cozuldu);
    const r = bulguBul(uygun.some((x) => foldName(x.title).includes(foldName(input.bulgu))) ? uygun : rows, input.bulgu, dil);
    // dil-sabit: model okur
    if (r.resolved === input.cozuldu) throw NO_CHANGE(`“${cleanName(r.title, 80)}” zaten ${input.cozuldu ? "çözüldü" : "açık"}`);
    const ad = cleanName(r.title, 80);
    return {
      card: {
        title: bulgu.durumBaslik(ad, input.cozuldu),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(latestDay(ctx)),
        lines: [
          { label: et.bolum, to: bolumAdi(r.section, dil) },
          { label: et.baslik, to: cleanName(r.title, 200) },
          { label: et.durum, from: bulgu.durum(r.resolved), to: bulgu.durum(input.cozuldu) },
        ],
        effects: [],
        undo: bulgu.geriDurum,
        undoable: true,
        warnings: [bulgu.uyari],
      },
      args: { id: r.id, cozuldu: input.cozuldu },
      soz: { tur: input.cozuldu ? "evet" : "hayir" },
      before: zBulgu.parse(r),
      branch: ALL_BRANCHES,
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await bulguOku(args.id), before) ? null : stokKartMetin(dil).bulgu.degisti),
};

/** Ailenin önizlemeleri; preview.ts kendi listesine katar */
export const STOK_VE_TUTARLILIK = {
  kritik_stok_esigi: stockThreshold as OpPreview<"kritik_stok_esigi", unknown, unknown>,
  alim_yok_isaretle: noPurchase as OpPreview<"alim_yok_isaretle", unknown, unknown>,
  bulgu_yaz: findingSave as OpPreview<"bulgu_yaz", unknown, unknown>,
  bulgu_cozuldu: findingResolve as OpPreview<"bulgu_cozuldu", unknown, unknown>,
} satisfies { [N in OpName]?: OpPreview<N, unknown, unknown> };
