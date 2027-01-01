import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { adKosulu } from "@/lib/assistant/ad-gecer";
import { KartReddi } from "@/lib/assistant/ask";
import { giderKartMetin } from "@/lib/assistant/gider-kart-metin";
import type { OpCardLine } from "@/lib/assistant/ops";
import type { OpName } from "@/lib/assistant/op-specs";
import { redMetin } from "@/lib/assistant/red-metin";
import { ALL_BRANCHES, tumuDisindakiSubeIdleri, tumuMu } from "@/lib/branches";
import { currentMonthTR, shiftMonth } from "@/lib/calc/engine";
import { personelKalemi } from "@/lib/calc/gider-artisi";
import { ayniKalemler, foldName } from "@/lib/cash-plan";
import { CHANNEL_KEYS, channelDef } from "@/lib/commission/channels";
import type { Dil } from "@/lib/dil";
import { cleanName, ToolInputError } from "@/lib/mcp/answers/common";
import { kurus } from "@/lib/money";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { addDays, todayTR } from "@/lib/reminders";
import { ayniGiderKaydi, giderTutari, zGiderKaydi, type GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { loadAreaCashPlan } from "@/server/data/cash-plan";
import { hatirlaticiEtkileri } from "@/server/data/fixed-follow";
import { getDb, schema as s } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";
import { isEmailConfigured } from "@/server/notify/resend";

import {
  ayNotuOku,
  bakiyeHali,
  elleHucreler,
  etkilenenKapaliAylar,
  giderOku,
  giderSonrasi,
  hakedisOku,
  hucreOku,
  kasaEpostasi,
  tahminDisi,
  tahminKayitlari,
  yatirimOku,
  yatirimVar,
  zHakedis,
  zYatirim,
} from "./gider-okuma";
import { giderinHatirlaticilari } from "./odemeler";
import { degisiklikYok, hatirlaticiSubesi, kapaliAy, latestDay, NO_CHANGE, plainText, today, yazi, zYm } from "./onizleme-ortak";
import { expenseBranch, paraKartiKapisi, physicalBranch, pickByName, secenekMetinleri } from "./resolve";
import type { OpPreview, PreviewCtx } from "./types";

/*
 * Nakit planı, ay kayıtları, sabit gider, yatırım ve kasa e-postası kartlarının önizlemesi (T25 2. bölüm; SALT OKUR;
 * docs/ASISTAN-ISLEMLER.md § 2.6). Kurallar preview.ts'inkilerle aynı; o dosya büyüdüğü için ailenin kendi dosyası.
 */

const db = () => getDb();
/** Ekranların "bu ay"ı (Türkiye saatiyle takvim ayı; eylemler de onu okur) */
const buAy = (ctx: PreviewCtx) => currentMonthTR(ctx.now);
const dolu = <T>(v: T | null | undefined): v is T => v !== null && v !== undefined;

// ---------------------------------------------------------------- Nakit planı

/** `day`: kartın yazdığı gün */
const bakiyeArgs = z.object({ amount: z.number(), day: z.string().optional() });
const bakiyeBefore = z.object({ balance: z.number().nullable(), balanceDate: z.string().nullable(), balanceBy: z.string().nullable() });

const cashBalance: OpPreview<"nakit_bakiye", z.output<typeof bakiyeArgs>, z.output<typeof bakiyeBefore>> = {
  args: bakiyeArgs,
  before: bakiyeBefore,
  async preview(input, ctx) {
    const { m, dil, tl, dayText } = yazi(ctx.dil);
    const { nakit, etiket: et, yok } = giderKartMetin(dil);
    const amount = kurus(input.tutar);
    const once = await bakiyeHali();
    const gun = latestDay(ctx);
    if (once.balance === amount && once.balanceDate === gun) throw NO_CHANGE(`Nakit planının bakiyesi bugün zaten ${tl(amount, 2)}`);
    const vardi = once.balance !== null;
    return {
      card: {
        title: nakit.bakiyeBaslik(tl(amount, 2)),
        subject: et.bakiye,
        branch: m.isletmeGeneli,
        day: dayText(gun),
        lines: [
          { label: et.bakiye, from: vardi ? tl(once.balance!, 2) : yok, to: tl(amount, 2) },
          { label: et.bakiyeGunu, from: once.balanceDate ? dayText(once.balanceDate) : yok, to: dayText(gun) },
        ],
        effects: ["nakit"],
        undo: vardi ? nakit.bakiyeGeri : nakit.bakiyeElle,
        undoable: vardi,
        warnings: [nakit.bakiyeUyari],
      },
      args: { amount, day: gun },
      before: once,
      branch: ALL_BRANCHES,
    };
  },
  async stale(args, before, dil = "tr") {
    const { nakit } = giderKartMetin(dil);
    // Eylem bakiyeyi onaylandığı günle yazar: gece yarısını geçen kart gösterdiğinden başka günü yazardı
    if (args.day !== todayTR()) return nakit.gunDegisti;
    const now = await bakiyeHali();
    return now.balance === before.balance && now.balanceDate === before.balanceDate && now.balanceBy === before.balanceBy ? null : nakit.degisti;
  },
};

const tahminArgs = z.object({ key: z.string(), excluded: z.array(z.string()).max(200), katilsin: z.boolean() });
const tahminBefore = z.object({ excluded: z.array(z.string()).max(200) });

const cashEstimate: OpPreview<"nakit_tahmin_kalemi", z.output<typeof tahminArgs>, z.output<typeof tahminBefore>> = {
  args: tahminArgs,
  before: tahminBefore,
  async preview(input, ctx) {
    const { m, dil, tl, dayText } = yazi(ctx.dil);
    const { nakit, etiket: et } = giderKartMetin(dil);
    // Ekranın "Tahmine katılanlar" listesi: işletme genelinin planı. Türkçe adlarıyla aranır, kartın dilindekiyle gösterilir
    const tr = await loadAreaCashPlan(ALL_BRANCHES);
    const plan = dil === "tr" ? tr : await loadAreaCashPlan(ALL_BRANCHES, { model: tr.model, dil });
    const adi = new Map(plan.view.plan.estimates.map((x) => [x.key, x.title]));
    const satirlar = tr.view.plan.estimates;
    const kayitlar = await tahminKayitlari();
    /** Kalemin şubesi: aynı adlı kalemleri seçenekte ve kartta ayırır; tutar yazılmaz (seçenek modele de gider) */
    const subesi = (key: string, d: Dil) => {
      const k = kayitlar.get(key);
      return k ? (k.aylik ? giderKartMetin(d).nakit.aylikHarcama : hatirlaticiSubesi(k, ctx, d)) : null;
    };
    // dil-sabit: model okur
    const ipucu = `Plandaki tahminler: ${satirlar.map((x) => cleanName(x.title, 40)).slice(0, 20).join(", ")}.`;
    const detail = (r: { key: string }, d: Dil) => subesi(r.key, d);
    const gosterilen = (r: { key: string; title: string }, d: Dil) => (d === "tr" ? r.title : (adi.get(r.key) ?? r.title));
    const x = pickByName(satirlar, input.kalem, (r) => r.title, "Tahmin kalemi", ipucu, { field: "kalem", text: nakit.hangisi, detail, gosterilen }, dil);
    const ad = cleanName(adi.get(x.key) ?? x.title, 60);
    if (x.status === "covered") throw new KartReddi(nakit.karsiligiVar(ad));
    if (x.status === "yearly") throw new KartReddi(nakit.yillik(ad));
    const { excluded } = tr.view.state;
    const katilir = !excluded.includes(x.key);
    if (katilir === input.katilsin) throw degisiklikYok(redMetin(dil).nakitZaten(ad, katilir), dil);
    // Maaş, SGK, personelin sabit gideri ve aylık harcama kategorisinin (personelKalemi) tahmini modele gitmez
    const kisisel = x.key === "salary" || x.key === "sgk" || kayitlar.get(x.key)?.personel === true;
    const sube = satirlar.some((r) => r.key !== x.key && foldName(r.title) === foldName(x.title)) ? subesi(x.key, dil) : null;
    const durum = (v: boolean) => (v ? nakit.katilir : nakit.katilmaz);
    return {
      card: {
        title: nakit.kalemBaslik(ad, input.katilsin),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          ...(sube ? [{ label: et.kaleminSubesi, to: sube }] : []),
          { label: et.tahmin, from: durum(katilir), to: durum(input.katilsin) },
          { label: et.aylikTahmin, to: tl(x.monthly, 2), ...(kisisel ? { personal: true as const } : {}) },
        ],
        effects: ["nakit"],
        undo: nakit.kalemGeri,
        undoable: true,
        warnings: [nakit.kalemUyari],
      },
      args: { key: x.key, excluded: input.katilsin ? excluded.filter((k) => k !== x.key) : [...excluded, x.key], katilsin: input.katilsin },
      before: { excluded },
      branch: ALL_BRANCHES,
      kayitSubesi: kayitlar.get(x.key)?.branchId ?? null,
      ...adKosulu(ad, plan.view.plan.estimates.map((r) => r.title)),
      secenek: secenekMetinleri(satirlar, x, (r) => gosterilen(r, dil), detail),
      soz: { tur: input.katilsin ? "evet" : "hayir" },
      yon: input.katilsin,
    };
  },
  stale: async (_args, before, dil = "tr") => (ayniKalemler(await tahminDisi(), before.excluded) ? null : giderKartMetin(dil).nakit.degisti),
};

// ---------------------------------------------------------------- Ay kayıtları

const hakedisArgs = zHakedis.extend({ channel: z.enum(CHANNEL_KEYS), month: zYm });

const channelMonth: OpPreview<"hakedis_ay_kaydi", z.output<typeof hakedisArgs>, z.output<typeof zHakedis>> = {
  args: hakedisArgs,
  before: zHakedis,
  async preview(input, ctx) {
    const { m, dil, tl, dayText, monthLabel } = yazi(ctx.dil);
    const { hakedis, etiket: et, yok } = giderKartMetin(dil);
    if (input.ay > buAy(ctx)) throw new KartReddi(hakedis.gelecek);
    const aciklama = plainText(input.aciklama);
    if (!dolu(input.tutar) && !input.gun && !dolu(input.satis) && !aciklama) throw new ToolInputError("Yazılacak bir şey yok: gelen tutar ve gün, ekstre satışı ya da not gerekir. Kullanıcıya sor.");
    const once = await hakedisOku(input.kanal, input.ay);
    let received = once.received;
    if (dolu(input.tutar) || input.gun) {
      const amount = input.tutar ?? once.received?.amount;
      const on = input.gun ?? once.received?.on;
      if (!dolu(amount) || !on) throw new ToolInputError(`Hakedişin ${dolu(amount) ? "geldiği gün" : "tutarı"} eksik. Kullanıcıya sor, kendin yazma.`);
      const [ilk, son] = [`${input.ay}-01`, addDays(latestDay(ctx), 1)];
      if (on < ilk || on > son) throw new KartReddi(hakedis.gunAralik(dayText(ilk), dayText(son)));
      received = { on, amount: kurus(amount) };
    }
    const sonra = { received, sales: dolu(input.satis) ? kurus(input.satis) : once.sales, note: aciklama ?? once.note };
    const kanal = channelDef(input.kanal).label;
    const ay = monthLabel(input.ay);
    if (JSON.stringify(zHakedis.parse(sonra)) === JSON.stringify(once)) throw NO_CHANGE(`${kanal} ${ay} kaydı zaten böyle`);
    const satir = (label: string, a: string | null, b: string | null, yalnizKart?: true): OpCardLine[] => (b === null ? [] : [{ label, ...(a === b ? {} : { from: a ?? yok }), to: b, ...(yalnizKart ? { yalnizKart } : {}) }]);
    const para = (v: number | null | undefined) => (dolu(v) ? tl(v, 2) : null);
    const gun = (v: string | undefined) => (v ? dayText(v) : null);
    const vardi = once.received !== null || once.sales !== null || once.note !== null;
    return {
      card: {
        title: hakedis.baslik(kanal, ay),
        subject: kanal,
        branch: m.isletmeGeneli,
        day: ay,
        lines: [
          { label: et.kanal, to: kanal },
          { label: et.ay, to: ay },
          ...satir(et.gelenGun, gun(once.received?.on), gun(sonra.received?.on)),
          ...satir(et.gelen, para(once.received?.amount), para(sonra.received?.amount)),
          ...satir(et.ekstre, para(once.sales), para(sonra.sales)),
          ...satir(et.not, once.note && cleanName(once.note, 200), sonra.note && cleanName(sonra.note, 200), true),
        ],
        effects: [],
        undo: vardi ? hakedis.geri : hakedis.geriElle,
        undoable: vardi,
        warnings: [hakedis.uyari],
      },
      args: { channel: input.kanal, month: input.ay, ...sonra },
      before: once,
      branch: ALL_BRANCHES,
    };
  },
  stale: async (args, before, dil = "tr") => (JSON.stringify(await hakedisOku(args.channel, args.month)) === JSON.stringify(zHakedis.parse(before)) ? null : giderKartMetin(dil).hakedis.degisti),
};

const hucreArgs = z.object({ month: zYm, rowKey: z.string().regex(/^manual:[a-z_]+$/), amount: z.number().min(0), note: z.string().max(500).nullable() });
const hucreBefore = z.object({ amount: z.number().nullable(), note: z.string().nullable() });

const pnlCell: OpPreview<"gelir_gider_hucresi", z.output<typeof hucreArgs>, z.output<typeof hucreBefore>> = {
  args: hucreArgs,
  before: hucreBefore,
  async preview(input, ctx) {
    const { m, dil, tl, monthLabel } = yazi(ctx.dil);
    const t = giderKartMetin(dil);
    if (input.ay > buAy(ctx)) throw new KartReddi(t.hucre.gelecek);
    const kapali = await kapaliAy(input.ay, dil);
    if (kapali) throw new KartReddi(t.kapali(kapali));
    const rowKey = `manual:${input.satir}`;
    const once = await hucreOku(input.ay, rowKey);
    const amount = kurus(input.tutar);
    const note = plainText(input.aciklama) ?? once.note;
    const ad = t.hucre.satir[input.satir];
    const ay = monthLabel(input.ay);
    if (once.amount === amount && once.note === note) throw NO_CHANGE(`Gelir-gider ${ay} ${ad} zaten ${tl(amount, 2)}`);
    // Prim ve mesai kişiye bağlıdır: tutarı modele gitmez
    const kisisel = input.satir === "personel_extra" ? { personal: true as const } : {};
    const vardi = once.amount !== null;
    return {
      card: {
        title: t.hucre.baslik(ad, ay),
        subject: ad,
        branch: m.isletmeGeneli,
        day: ay,
        lines: [
          { label: t.etiket.satir, to: ad },
          { label: t.etiket.ay, to: ay },
          { label: t.etiket.tutarHaric, from: vardi ? tl(once.amount!, 2) : t.bos, to: tl(amount, 2), ...kisisel },
          ...(note ? [{ label: t.etiket.not, ...(note === once.note ? {} : { from: once.note ? cleanName(once.note, 500) : t.yok }), to: cleanName(note, 500), yalnizKart: true } as OpCardLine] : []),
        ],
        effects: ["gelirGider"],
        money: kisisel.personal ? [] : [{ label: t.hucre.para(ay), delta: kurus(amount - (once.amount ?? 0)), month: input.ay }],
        undo: vardi ? t.hucre.geri : t.hucre.geriElle,
        undoable: vardi,
        warnings: [...(input.ay < buAy(ctx) ? [t.hucre.gecmis(ay)] : []), t.hucre.uyari],
      },
      args: { month: input.ay, rowKey, amount, note },
      before: once,
      branch: ALL_BRANCHES,
    };
  },
  async stale(args, before, dil = "tr") {
    const t = giderKartMetin(dil);
    const kapali = await kapaliAy(args.month, dil);
    if (kapali) return t.kapali(kapali);
    const now = await hucreOku(args.month, args.rowKey);
    return now.amount === before.amount && now.note === before.note ? null : t.hucre.degisti;
  },
};

/** Ay notunun en çok uzunluğu (eylemin sınırı) */
const AY_NOTU_EN_COK = 1000;
const ayNotuArgs = z.object({ month: zYm, branchId: z.string().min(1).max(24), note: z.string().min(1).max(AY_NOTU_EN_COK) });
const ayNotuBefore = z.object({ note: z.string().nullable() });

/** Ayın notu. Dolu notun yerine yazılmaz, yenisi sonuna eklenir; kişi "yerine yaz" dediyse (`yerine`) değişir */
const monthNote: OpPreview<"ay_notu", z.output<typeof ayNotuArgs>, z.output<typeof ayNotuBefore>> = {
  args: ayNotuArgs,
  before: ayNotuBefore,
  async preview(input, ctx) {
    const { e, dil, monthLabel } = yazi(ctx.dil);
    const t = giderKartMetin(dil);
    if (input.ay > buAy(ctx)) throw new KartReddi(t.ayNotu.gelecek);
    const kapali = await kapaliAy(input.ay, dil);
    if (kapali) throw new KartReddi(t.kapali(kapali));
    const sube = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:ay_notu", dil);
    const yeni = plainText(input.aciklama);
    if (!yeni) throw new ToolInputError("Not boş.");
    const once = await ayNotuOku(input.ay, sube.id);
    // Model eski notu da yazdıysa iki kez yazılmaz
    const note = !once || input.yerine || foldName(yeni).includes(foldName(once)) ? yeni : foldName(once).includes(foldName(yeni)) ? once : `${once} · ${yeni}`;
    if (note.length > AY_NOTU_EN_COK) throw new ToolInputError(`Not eskisiyle birlikte ${AY_NOTU_EN_COK} karakteri geçiyor; kısaltın ya da kullanıcı isterse yerine yazın (yerine: true). Kart açılmadı.`);
    const ay = monthLabel(input.ay);
    if (once === note) throw NO_CHANGE(`${sube.name} ${ay} notu zaten bu`);
    return {
      card: {
        title: t.ayNotu.baslik(sube.name, ay),
        subject: ay,
        branch: sube.name,
        day: ay,
        lines: [
          { label: e.sube, to: sube.name },
          { label: t.etiket.ay, to: ay },
          { label: t.etiket.not, from: once ? cleanName(once, AY_NOTU_EN_COK) : t.yok, to: note, yalnizKart: true },
        ],
        effects: [],
        undo: once ? t.ayNotu.geri : t.ayNotu.geriBosalt,
        undoable: true,
        warnings: [...(!once ? [] : input.yerine ? [t.ayNotu.yerine] : [t.ayNotu.eklenir]), t.ayNotu.uyari],
      },
      args: { month: input.ay, branchId: sube.id, note },
      before: { note: once },
      branch: sube.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const t = giderKartMetin(dil);
    const kapali = await kapaliAy(args.month, dil);
    if (kapali) return t.kapali(kapali);
    return (await ayNotuOku(args.month, args.branchId)) === before.note ? null : t.ayNotu.degisti;
  },
};

// ---------------------------------------------------------------- Sabit gider ve yatırım

/**
 * Var olan kaydın adayları: seçili şubenin ve işletme genelinin Türk lirası kayıtları, "Tümü"de hepsi; şube söylendiyse
 * yalnız o şubeninkiler (kaydın şubesi kartla değişmez). Şubelerle sınırlı yöneticide yalnız onun gördüğü kayıtlar
 * (`satirGorunur`: tablo süzülmeden okunur)
 */
function kapsamdakiler<T extends { branchId: string | null }>(rows: readonly T[], sube: string | undefined, cikti: "islem:sabit_gider_kaydet" | "islem:sabit_gider_bitir" | "islem:yatirim_kaydi", ctx: PreviewCtx): T[] {
  const yabanci = new Set(tumuDisindakiSubeIdleri(ctx.branches));
  // yönetici-kapsamı: sube şubesiz kayıt satirGorunur ile (yalnız işletme geneli onunsa)
  const lira = rows.filter((r) => satirGorunur(r.branchId) && (r.branchId === null || !yabanci.has(r.branchId)));
  if (sube) {
    const { branchId } = expenseBranch(sube, ctx.scope, ctx.branches, cikti, ctx.dil);
    return lira.filter((r) => r.branchId === branchId);
  }
  // yönetici-kapsamı: sube satırlar yukarıda kişinin gördüklerine indi
  return tumuMu(ctx.scope) ? lira : lira.filter((r) => r.branchId === null || r.branchId === ctx.scope);
}

async function giderSec(ad: string, sube: string | undefined, cikti: "islem:sabit_gider_kaydet" | "islem:sabit_gider_bitir", ctx: PreviewCtx, bitenler: boolean): Promise<{ id: number; kayit: GiderKaydi }> {
  const dil = ctx.dil ?? "tr";
  const f = s.fixedExpenses;
  // para-kapsamı: adıyla tek kalem aranır, tutar okunmaz; yabancı para birimli şubenin kalemi kapsamdakiler'de düşer
  const rows = await db().select({ id: f.id, name: f.name, branchId: f.branchId, endMonth: f.endMonth }).from(f).orderBy(asc(f.id));
  const adaylar = kapsamdakiler(rows, sube, cikti, ctx).filter((r) => bitenler || r.endMonth === null || r.endMonth >= buAy(ctx));
  const hit = pickByName(adaylar, ad, (r) => r.name, "Sabit gider", "Sabit giderler'deki adıyla yazın; yeni gider açılacaksa kayit yerine ad verilir.", {
    field: "kayit",
    text: giderKartMetin(dil).gider.hangisi,
    // Tutarı yazılmaz (personelin kaleminin tutarı modele gitmez)
    detail: (r, d) => giderKartMetin(d).gider.secenek(hatirlaticiSubesi(r, ctx, d), r.endMonth ? yazi(d).monthLabel(r.endMonth) : null),
  }, dil);
  paraKartiKapisi(cikti, hit.branchId, ctx.branches);
  return { id: hit.id, kayit: (await giderOku(hit.id))! };
}

/** Aynı şubede (ya da işletme genelinde) aynı adla, bitmemiş başka bir sabit gider var mı */
async function ayniAdliGider(ad: string, branchId: string | null, haric: number | null, ay: string): Promise<boolean> {
  const f = s.fixedExpenses;
  // para-kapsamı: yalnız ad ve şube okunur
  const rows = await db().select({ id: f.id, name: f.name, branchId: f.branchId, endMonth: f.endMonth }).from(f);
  return rows.some((r) => r.id !== haric && r.branchId === branchId && foldName(r.name) === foldName(ad) && (r.endMonth === null || r.endMonth >= ay));
}

const giderArgs = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().min(2).max(120),
  section: z.enum(["personel", "faturalar", "kira", "genel"]),
  period: z.enum(["aylik", "gunluk", "haftalik", "yillik"]),
  amount: z.number().min(0),
  note: z.string().max(1000).nullable(),
  month: zYm,
  branchId: z.string().nullable(),
});
/** `kayit`: düzenlemede kartın gördüğü kayıt, yenide null */
const giderBefore = z.object({ kayit: zGiderKaydi.nullable() });

/** Aylık karşılığı takvimden bağımsız dönemler; günlük ve haftalık giderin aylığı açık güne bağlıdır, kartta hesaplanmaz */
const aylik = (x: { period: string; amount: number }): number | null => (x.period === "aylik" ? x.amount : x.period === "yillik" ? x.amount / 12 : null);

const fixedExpense: OpPreview<"sabit_gider_kaydet", z.output<typeof giderArgs>, z.output<typeof giderBefore>> = {
  args: giderArgs,
  before: giderBefore,
  async preview(input, ctx) {
    const { dil, e, tl, monthLabel } = yazi(ctx.dil);
    const t = giderKartMetin(dil);
    const cur = buAy(ctx);
    if (input.ay && input.ay < cur) throw new ToolInputError("Geçmiş aydan itibaren tutar kartla değişmez; Sabit giderler'den düzeltilir (/panel/giderler). Kart açılmadı.");
    const aciklama = plainText(input.aciklama);
    const secili = input.kayit ? await giderSec(input.kayit, input.sube, "islem:sabit_gider_kaydet", ctx, false) : null;
    const once = secili?.kayit ?? null;
    if (!once) {
      // dil-sabit: model okur
      const eksik = [!input.ad && "adı", !input.bolum && "bölümü", !input.donem && "dönemi", !dolu(input.tutar) && "tutarı (KDV hariç)"].filter(Boolean);
      if (eksik.length) throw new ToolInputError(`Yeni sabit giderin ${eksik.join(", ")} eksik. Kullanıcıya sor, kendin seçme. Var olan gider değişecekse adını kayit ile ver.`);
    }
    const ay = [input.ay ?? cur, once?.startMonth ?? cur].sort()[1];
    if (once?.endMonth && once.endMonth < ay) throw new KartReddi(t.gider.bitti(cleanName(once.name, 60), monthLabel(once.endMonth)));
    const simdi = once && giderTutari(once, ay);
    if (simdi && input.donem && input.donem !== simdi.period && !dolu(input.tutar)) throw new ToolInputError("Dönem değişince tutar da gerekir: yeni dönemin tutarını (KDV hariç) kullanıcıya sor.");
    const sonra = {
      name: plainText(input.ad) ?? once!.name,
      section: input.bolum ?? once!.section,
      period: input.donem ?? simdi!.period,
      amount: dolu(input.tutar) ? kurus(input.tutar) : simdi!.amount,
      note: aciklama ?? once?.note ?? null,
    };
    const eb = once ? { branchId: once.branchId, scope: once.branchId ?? ALL_BRANCHES, label: hatirlaticiSubesi(once, ctx, dil) } : expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:sabit_gider_kaydet", dil);
    const ad = cleanName(sonra.name, 60);
    const tutarDegisti = !simdi || simdi.amount !== sonra.amount || simdi.period !== sonra.period;
    if (once && !tutarDegisti && once.name === sonra.name && once.section === sonra.section && once.note === sonra.note) throw NO_CHANGE(`${ad} zaten böyle`);
    if (once && once.section !== sonra.section) {
      if (once.section === "kira") throw new KartReddi(t.gider.kiradan);
      const kapali = await etkilenenKapaliAylar(once);
      if (kapali.length) throw new KartReddi(t.gider.kapaliAy(kapali.map((x) => monthLabel(x)).join(", ")));
    }
    if ((!once || foldName(once.name) !== foldName(sonra.name)) && (await ayniAdliGider(sonra.name, eb.branchId, secili?.id ?? null, cur))) {
      throw new ToolInputError(`“${ad}” adlı bir sabit gider bu şubede zaten var; ikincisi açılmaz. Onu değiştirmek için kayit ile ver.`);
    }
    // Personelin kaleminin tutarı kişiye bağlı olabilir: yalnız kartta. Grubunu kart değiştirmez
    const gizli = personelKalemi({ ...once, section: sonra.section }) || (once !== null && personelKalemi(once));
    const kisisel = gizli ? { personal: true as const } : {};
    // Elle yazılmış Gelir-gider hücresi giderin önüne geçer: o ayın gideri tutarla değişmez
    const elle = secili && tutarDegisti ? await elleHucreler(secili.id, ay) : { buAy: false, sonraki: 0 };
    const yeni = once && (await giderSonrasi(once, sonra, ay));
    // Ödemeler'deki hatırlatıcıları (Türk lirası, işletme geneli ekran): onayın yazacağıyla aynı işlevden
    const etki = secili && yeni ? await hatirlaticiEtkileri(db(), secili.id, secili.kayit, secili.kayit.surumler, yeni, yeni.surumler, tumuDisindakiSubeIdleri(ctx.branches)) : null;
    const degisen = etki?.updated ?? [];
    const sonrakiler = (tutarDegisti && etki?.later) || [];
    const elleYazili = (tutarDegisti && etki?.manual) || [];
    const adlanan = etki?.adlanan ?? [];
    const komsulu = etki?.komsulu ?? [];
    const cokHatirlatici = new Set([...degisen, ...sonrakiler, ...elleYazili, ...adlanan, ...komsulu].map((x) => x.id)).size > 1;
    const hatirlaticiAdi = (x: { title: string; branchId: string | null }) => `${cleanName(x.title, 60)}${cokHatirlatici ? ` · ${hatirlaticiSubesi(x, ctx, dil)}` : ""}`;
    const satir = (label: string, a: string | null, b: string, ek: Partial<OpCardLine> = {}): OpCardLine => ({ label, ...(once && a !== b ? { from: a ?? t.yok } : {}), to: b, ...ek });
    const lines: OpCardLine[] = [
      satir(t.etiket.ad, once && cleanName(once.name, 120), cleanName(sonra.name, 120)),
      satir(t.etiket.bolum, once && t.gider.bolumler[once.section], t.gider.bolumler[sonra.section]),
      satir(t.etiket.tutarHaric, simdi && tl(simdi.amount, 2), tl(sonra.amount, 2), kisisel),
      satir(t.etiket.donem, simdi && t.gider.donemler[simdi.period], t.gider.donemler[sonra.period]),
      { label: t.etiket.gecerli, to: t.gider.itibaren(monthLabel(ay)) },
      { label: e.sube, to: eb.label },
      ...(sonra.note ? [satir(t.etiket.not, once?.note ? cleanName(once.note, 1000) : null, cleanName(sonra.note, 1000), { yalnizKart: true })] : []),
      ...adlanan.map((x): OpCardLine => ({ label: t.etiket.hatirlatici, from: hatirlaticiAdi(x), to: cleanName(x.yeniAd, 60) })),
      ...degisen.map((x): OpCardLine => ({ label: t.etiket.hatirlatici, from: t.gider.hatirlaticiSatiri(hatirlaticiAdi(x), tl(x.from, 2)), to: x.to === null ? t.gider.tutarsiz : tl(x.to, 2), ...kisisel })),
    ];
    const planli = once?.surumler.filter((v) => v.fromMonth > ay).map((v) => v.fromMonth)[0];
    const [eskiAylik, yeniAylik] = [simdi ? aylik(simdi) : 0, aylik(sonra)];
    const warnings = [
      ...(planli && tutarDegisti ? [t.gider.planli(monthLabel(planli))] : []),
      // Tutarı ileriki aydan değişecek hatırlatıcı: ekranın kaydındaki cümle (uyarılar modele gitmez)
      ...sonrakiler.map((x) => ayDegeriMetin(dil).hatirlaticiSonra(hatirlaticiAdi(x), monthLabel(x.month), tl(x.amount, 2))),
      ...elleYazili.map((x) => t.gider.elleTutar(hatirlaticiAdi(x))),
      ...komsulu.map((x) => ayDegeriMetin(dil).hatirlaticiKomsusu(x.tasindi, hatirlaticiAdi(x), cleanName(x.title, 60), cleanName(x.yeniAd, 60))),
      ...(elle.buAy ? [t.gider.elleHucre(monthLabel(ay))] : []),
      ...(elle.sonraki ? [t.bitir.elle(elle.sonraki)] : []),
      ...(once ? [t.gider.oncekiAylar] : [t.gider.kdv]),
      ...(once && (once.name !== sonra.name || once.section !== sonra.section || once.note !== sonra.note) ? [t.gider.butunAylar] : []),
      ...(sonra.section === "kira" && once?.section !== "kira" ? [t.gider.kira] : []),
    ];
    return {
      card: {
        title: once ? t.gider.baslik(cleanName(once.name, 60)) : t.gider.yeniBaslik(ad),
        subject: ad,
        branch: eb.label,
        day: monthLabel(ay),
        lines,
        effects: ["gelirGider", "nakit"],
        money: !gizli && tutarDegisti && !elle.buAy && eskiAylik !== null && yeniAylik !== null ? [{ label: t.gider.para, delta: kurus(yeniAylik - eskiAylik), month: ay }] : [],
        undo: once ? t.gider.geri : t.gider.geriElle,
        undoable: once !== null,
        warnings,
      },
      args: { id: secili?.id ?? null, ...sonra, month: ay, branchId: eb.branchId },
      before: { kayit: once },
      branch: eb.scope,
      // Tutarı ya da adı gideriyle değişecek hatırlatıcı planın başka adımında değişmez
      ...(degisen.length + adlanan.length ? { keys: [...new Set([...degisen, ...adlanan].map((x) => `hatirlatici:${x.id}`))] } : {}),
    };
  },
  async stale(args, before, dil = "tr") {
    const { gider } = giderKartMetin(dil);
    if (args.id === null) return (await ayniAdliGider(args.name, args.branchId, null, currentMonthTR())) ? gider.arada : null;
    // Ay döndüyse kart geçmiş aydan itibaren yazardı
    if (args.month < currentMonthTR()) return gider.degisti;
    const now = await giderOku(args.id);
    if (!now || !before.kayit || !ayniGiderKaydi(now, before.kayit)) return gider.degisti;
    if (now.section === args.section) return null;
    const kapali = await etkilenenKapaliAylar(now);
    return kapali.length ? gider.kapaliAy(kapali.map((x) => yazi(dil).monthLabel(x)).join(", ")) : null;
  },
};

const bitirArgs = z.object({ id: z.number().int().positive(), month: zYm.nullable() });
const bitirBefore = z.object({ name: z.string(), startMonth: zYm.nullable(), endMonth: zYm.nullable() });

/** Bitişi değişince yeniden hesaba girecek geçmiş ve şimdiki aylar: "Ekim 2026" ya da "Ekim 2026 – Aralık 2026"; yoksa null */
function yenidenGiren(eskiSon: string | null, yeniSon: string | null, cur: string, ayAdi: (m: string) => string): string | null {
  if (!eskiSon) return null;
  const ilk = shiftMonth(eskiSon, 1);
  const son = yeniSon !== null && yeniSon < cur ? yeniSon : cur;
  return ilk > son ? null : ilk === son ? ayAdi(ilk) : `${ayAdi(ilk)} – ${ayAdi(son)}`;
}

const fixedExpenseEnd: OpPreview<"sabit_gider_bitir", z.output<typeof bitirArgs>, z.output<typeof bitirBefore>> = {
  args: bitirArgs,
  before: bitirBefore,
  async preview(input, ctx) {
    const { dil, e, monthLabel } = yazi(ctx.dil);
    const t = giderKartMetin(dil);
    const cur = buAy(ctx);
    const { id, kayit } = await giderSec(input.kayit, input.sube, "islem:sabit_gider_bitir", ctx, true);
    const ad = cleanName(kayit.name, 60);
    const son = input.ay;
    if (kayit.endMonth === son) throw NO_CHANGE(son ? `${ad} zaten ${monthLabel(son)} sonunda bitiyor` : `${ad} için bitiş ayı zaten yok`);
    const enErken = shiftMonth(cur, -1);
    if (son && son < enErken) throw new KartReddi(t.bitir.erken(monthLabel(enErken)));
    if (son && kayit.startMonth && son < kayit.startMonth) throw new KartReddi(t.bitir.baslangic(monthLabel(kayit.startMonth)));
    const kapali = await etkilenenKapaliAylar(kayit, { startMonth: kayit.startMonth, endMonth: son });
    if (kapali.length) throw new KartReddi(t.gider.kapaliAy(kapali.map((x) => monthLabel(x)).join(", ")));
    const [elle, { acik }] = await Promise.all([son ? elleHucreler(id, son).then((x) => x.sonraki) : 0, giderinHatirlaticilari(kayit.name, kayit.branchId)]);
    const yeniden = yenidenGiren(kayit.endMonth, son, cur, (x) => monthLabel(x));
    const sonAd = (x: string | null) => (x ? monthLabel(x) : t.suruyor);
    const sube = hatirlaticiSubesi(kayit, ctx, dil);
    return {
      card: {
        title: son ? t.bitir.baslik(ad, monthLabel(son)) : t.bitir.baslikKaldir(ad),
        subject: ad,
        branch: sube,
        day: monthLabel(son ?? cur),
        lines: [
          { label: t.etiket.ad, to: cleanName(kayit.name, 120) },
          { label: t.etiket.sonAy, from: sonAd(kayit.endMonth), to: sonAd(son) },
          { label: e.sube, to: sube },
        ],
        effects: ["gelirGider", "nakit"],
        undo: t.bitir.geri,
        undoable: true,
        warnings: [
          ...(yeniden ? [t.bitir.yeniden(yeniden)] : []),
          son ? t.bitir.uyari(monthLabel(shiftMonth(son, 1))) : t.bitir.surer,
          ...(elle ? [t.bitir.elle(elle)] : []),
          ...(son && acik ? [t.bitir.hatirlatici(cleanName(acik.ad, 60))] : []),
        ],
      },
      ...(son ? {} : { soz: { tur: "hayir" } }),
      args: { id, month: son },
      before: { name: kayit.name, startMonth: kayit.startMonth, endMonth: kayit.endMonth },
      branch: kayit.branchId ?? ALL_BRANCHES,
    };
  },
  async stale(args, before, dil = "tr") {
    const { gider } = giderKartMetin(dil);
    const now = await giderOku(args.id);
    if (!now || now.name !== before.name || now.startMonth !== before.startMonth || now.endMonth !== before.endMonth) return gider.degisti;
    const kapali = await etkilenenKapaliAylar(now, { startMonth: now.startMonth, endMonth: args.month });
    return kapali.length ? gider.kapaliAy(kapali.map((x) => yazi(dil).monthLabel(x)).join(", ")) : null;
  },
};

const yatirimArgs = zYatirim.extend({ id: z.number().int().positive().nullable(), name: z.string().min(2).max(160), note: z.string().max(1000).nullable() });
const yatirimBefore = z.object({ kayit: zYatirim.nullable() });

const investment: OpPreview<"yatirim_kaydi", z.output<typeof yatirimArgs>, z.output<typeof yatirimBefore>> = {
  args: yatirimArgs,
  before: yatirimBefore,
  async preview(input, ctx) {
    const { dil, e, tl, dayText } = yazi(ctx.dil);
    const t = giderKartMetin(dil);
    let id: number | null = null;
    // Ekran ay yazar (YYYY-AA), eski kayıtta serbest metin olabilir
    const gun = (v: string | null, d: Dil = dil) => (!v ? giderKartMetin(d).yatirim.tarihsiz : /^\d{4}-\d{2}-\d{2}$/.test(v) ? yazi(d).dayText(v) : /^\d{4}-\d{2}$/.test(v) ? yazi(d).monthLabel(v) : cleanName(v, 20));
    if (input.kayit) {
      const y = s.investments;
      // para-kapsamı: adıyla tek kayıt aranır, tutar okunmaz; yabancı para birimli şubenin kaydı kapsamdakiler'de düşer
      const rows = await db().select({ id: y.id, name: y.name, date: y.date, branchId: y.branchId }).from(y).orderBy(asc(y.id));
      const hit = pickByName(kapsamdakiler(rows, input.sube, "islem:yatirim_kaydi", ctx), input.kayit, (r) => r.name, "Yatırım", "Sabit giderler › Tek seferlik yatırımlar'daki adıyla yazın; yenisi için kayit yerine ad verilir.", {
        field: "kayit",
        text: t.yatirim.hangisi,
        detail: (r, d) => `${hatirlaticiSubesi(r, ctx, d)} · ${gun(r.date, d)}`,
      }, dil);
      paraKartiKapisi("islem:yatirim_kaydi", hit.branchId, ctx.branches);
      id = hit.id;
    } else {
      // dil-sabit: model okur
      const eksik = [!input.ad && "adı", !dolu(input.tutar) && "tutarı", !input.tarih && "tarihi"].filter(Boolean);
      if (eksik.length) throw new ToolInputError(`Yeni yatırımın ${eksik.join(", ")} eksik. Kullanıcıya sor, kendin seçme. Var olan kayıt değişecekse adını kayit ile ver.`);
    }
    if (input.tarih && input.tarih > latestDay(ctx).slice(0, input.tarih.length)) throw new KartReddi(t.yatirim.ileri);
    const once = id === null ? null : (await yatirimOku(id))!;
    const eb = once ? { branchId: once.branchId, scope: once.branchId ?? ALL_BRANCHES, label: hatirlaticiSubesi(once, ctx, dil) } : expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:yatirim_kaydi", dil);
    const sonra = { name: plainText(input.ad) ?? once!.name, amount: dolu(input.tutar) ? kurus(input.tutar) : once!.amount, date: input.tarih ?? once?.date ?? null, note: plainText(input.aciklama) ?? once?.note ?? null, branchId: eb.branchId };
    const ad = cleanName(sonra.name, 60);
    if (once && JSON.stringify(zYatirim.parse(sonra)) === JSON.stringify(once)) throw NO_CHANGE(`${ad} zaten böyle`);
    if (!once && (await yatirimVar(sonra))) throw new KartReddi(t.yatirim.var(ad));
    const satir = (label: string, a: string | null, b: string, ek: Partial<OpCardLine> = {}): OpCardLine => ({ label, ...(once && a !== b ? { from: a ?? t.yok } : {}), to: b, ...ek });
    return {
      card: {
        title: once ? t.yatirim.baslik(cleanName(once.name, 60)) : t.yatirim.yeniBaslik(ad),
        subject: ad,
        branch: eb.label,
        day: sonra.date ? gun(sonra.date) : dayText(today(ctx)),
        lines: [
          satir(t.etiket.ad, once && cleanName(once.name, 160), cleanName(sonra.name, 160)),
          satir(e.tutar, once && tl(once.amount, 2), tl(sonra.amount, 2)),
          satir(t.etiket.tarih, once && gun(once.date), gun(sonra.date)),
          { label: e.sube, to: eb.label },
          ...(sonra.note ? [satir(t.etiket.not, once?.note ? cleanName(once.note, 1000) : null, cleanName(sonra.note, 1000), { yalnizKart: true })] : []),
        ],
        effects: [],
        undo: once ? t.yatirim.geri : t.yatirim.geriElle,
        undoable: once !== null,
        warnings: [t.yatirim.uyari],
      },
      args: { id, ...sonra },
      before: { kayit: once },
      branch: eb.scope,
    };
  },
  async stale(args, before, dil = "tr") {
    const { yatirim } = giderKartMetin(dil);
    if (args.id === null) return (await yatirimVar(args)) ? yatirim.degisti : null;
    return JSON.stringify(await yatirimOku(args.id)) === JSON.stringify(before.kayit && zYatirim.parse(before.kayit)) ? null : yatirim.degisti;
  },
};

// ---------------------------------------------------------------- Kasa raporunun e-postası

const epostaArgs = z.object({ id: z.number().int().positive() });
const epostaBefore = z.object({ status: z.literal("failed"), revision: z.number().int(), ozet: z.string() });

const cashReportEmail: OpPreview<"kasa_epostasini_yeniden_gonder", z.output<typeof epostaArgs>, z.output<typeof epostaBefore>> = {
  args: epostaArgs,
  before: epostaBefore,
  async preview(input, ctx) {
    const { e, dil, dayText } = yazi(ctx.dil);
    const { eposta: t, etiket: et } = giderKartMetin(dil);
    const sube = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:kasa_epostasini_yeniden_gonder", dil);
    const c = s.cashReports;
    const [r] = await db().select({ id: c.id }).from(c).where(and(eq(c.branchId, sube.id), eq(c.date, input.gun))).limit(1);
    const gun = dayText(input.gun);
    if (!r) throw new KartReddi(t.raporYok(sube.name, gun));
    const now = (await kasaEpostasi(r.id))!;
    // Ekrandaki "E-postayı yeniden gönder" de yalnız gönderilemeyen raporda çıkar
    if (now.status === "sent") throw new KartReddi(t.gitti);
    if (now.status !== "failed") throw new KartReddi(now.acik ? t.gonderilmemis : t.kapali);
    if (!now.acik) throw new KartReddi(t.kapali);
    if (!isEmailConfigured()) throw new KartReddi(t.kurulmamis);
    if (!now.sayi) throw new KartReddi(t.aliciYok);
    return {
      card: {
        title: t.baslik(sube.name, gun),
        subject: gun,
        branch: sube.name,
        day: gun,
        lines: [
          { label: et.kasaGunu, to: gun },
          { label: e.sube, to: sube.name },
          { label: et.alici, to: t.kisi(now.sayi) },
          { label: et.eposta, from: t.gitmedi, to: t.gidecek },
        ],
        effects: ["eposta"],
        undo: t.geri,
        undoable: false,
        warnings: [t.uyari],
      },
      args: { id: r.id },
      before: { status: now.status, revision: now.revision, ozet: now.ozet },
      branch: sube.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = await kasaEpostasi(args.id);
    return now && now.status === before.status && now.revision === before.revision && now.ozet === before.ozet ? null : giderKartMetin(dil).eposta.degisti;
  },
};

/** Ailenin önizlemeleri; preview.ts kendi listesine katar (para kapısı orada sarılır) */
export const NAKIT_VE_GIDER = {
  nakit_bakiye: cashBalance as OpPreview<"nakit_bakiye", unknown, unknown>,
  nakit_tahmin_kalemi: cashEstimate as OpPreview<"nakit_tahmin_kalemi", unknown, unknown>,
  hakedis_ay_kaydi: channelMonth as OpPreview<"hakedis_ay_kaydi", unknown, unknown>,
  gelir_gider_hucresi: pnlCell as OpPreview<"gelir_gider_hucresi", unknown, unknown>,
  ay_notu: monthNote as OpPreview<"ay_notu", unknown, unknown>,
  sabit_gider_kaydet: fixedExpense as OpPreview<"sabit_gider_kaydet", unknown, unknown>,
  sabit_gider_bitir: fixedExpenseEnd as OpPreview<"sabit_gider_bitir", unknown, unknown>,
  yatirim_kaydi: investment as OpPreview<"yatirim_kaydi", unknown, unknown>,
  kasa_epostasini_yeniden_gonder: cashReportEmail as OpPreview<"kasa_epostasini_yeniden_gonder", unknown, unknown>,
} satisfies { [N in OpName]?: OpPreview<N, unknown, unknown> };
