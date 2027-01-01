import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { z } from "zod";

import { yalin } from "@/lib/assistant/ad-gecer";
import { KartReddi, option, question, QuestionError } from "@/lib/assistant/ask";

import { gunlukKartMetin } from "@/lib/assistant/gunluk-kart-metin";
import type { OpCardLine } from "@/lib/assistant/ops";
import type { OpInput, OpName } from "@/lib/assistant/op-specs";
import { redMetin } from "@/lib/assistant/red-metin";
import { featureInScope } from "@/lib/branch-features";
import { ALL_BRANCHES, KARAOKE_ELSEWHERE, type BranchRow, type BranchScope } from "@/lib/branches";
import {
  checklistDay,
  inRange,
  itemTypeLabel,
  maddeIpucu,
  MAX_ITEMS,
  MAX_PHOTO_ITEMS,
  ortakListeSubesi,
  PHOTO_PRIVACY_HINT,
  rangeText,
  slotLocked,
  slotLockedText,
  valueText,
  weekdaysText,
  windowError,
  type ChecklistItemType,
} from "@/lib/checklists";
import { listeMetin } from "@/lib/checklists-metin";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { durationLabel, phase, sessionEnd, timeRange, trClock, type KaraokeSessionDTO } from "@/lib/karaoke/session";
import { cleanName, foldName, ToolInputError } from "@/lib/mcp/answers/common";
import { ekranTipteAcik, tipKapaliMetni, tipliEkran } from "@/lib/sube-tipi";
import { todayTR } from "@/lib/reminders";
import { hatirlaticiSiniri } from "@/lib/hatirlatici-ortak-metin";
import { completeTarget, dueInstant, MAX_ACTIVE, postponeTarget, userRepeatLabel, userRepeats, userSounds, whenLabel } from "@/lib/user-reminders";
import { karaokeBranchId } from "@/server/branches";
import { MAX_EXTRA_MINUTES } from "@/server/karaoke/extend";

import {
  acikListe,
  bolumSirasi,
  gunMaddesi,
  gunMaddesiOku,
  hatirlaticilarim,
  hatirlaticimOku,
  karaokeCakismasi,
  kontrolListeleri,
  listeOku,
  maddeOku,
  seansAraligi,
  seansOku,
  surenSeanslar,
  tasinmisSira,
  yeniYanit,
  zGunMaddesi,
  zHatirlaticim,
  zListe,
  zListeKaydi,
  zMadde,
  zSeans,
  type Hatirlaticim,
  type Liste,
  type ListeKaydi,
  type Madde,
  type Yanit,
  type YanitIsi,
} from "./gunluk-okuma";
import { degisiklikYok, latestDay, NO_CHANGE, plainText, yazi } from "./onizleme-ortak";
import { isletmeGeneliMi, paraKartiKapisi, physicalBranch, pickByName, secenekMetinleri } from "./resolve";
import type { OpPreview, PreviewCtx } from "./types";

/*
 * Kontrol listesi, karaoke ve kişisel hatırlatıcı kartlarının önizlemesi (T25; SALT OKUR; docs/ASISTAN-ISLEMLER.md § 2.8).
 * Karaokede misafirin adı karta ve modele gitmez: oturum saat aralığıyla söylenir. Kişisel hatırlatıcı yalnız kartı
 * isteyenin kendi kaydıdır.
 */

/** Ölçüm ve aralık kartta yuvarlanmaz: 5,004 "5" görünüp aralık dışı sayılmasın */
const TAM = 10;
const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const zId = z.number().int().positive();

/** Alan satırı: yeni kayıtta yalnız yenisi, düzenlemede yalnız değişen alan eski → yeni */
const alan = (label: string, eski: string | null | undefined, yeni: string, ek: Partial<OpCardLine> = {}): OpCardLine[] =>
  eski === undefined ? [{ label, to: yeni, ...ek }] : eski === yeni ? [] : [{ label, from: eski ?? "", to: yeni, ...ek }];

// ---------------------------------------------------------------- Kontrol listeleri: seçim

type Sablon = Awaited<ReturnType<typeof kontrolListeleri>>[number];

const listeBul = (rows: readonly Sablon[], ad: string, dil: Dil) =>
  pickByName(
    rows,
    ad,
    (t) => t.name,
    "Kontrol listesi",
    // dil-sabit: model okur
    `Listeler: ${rows.slice(0, 20).map((t) => cleanName(t.name, 60)).join(", ") || "yok"}.`,
    { field: "liste", text: gunlukKartMetin(dil).yanit.hangiListe },
    dil,
  );

const maddeBul = <T extends { label: string; section: string | null }>(rows: readonly T[], ad: string, dil: Dil) =>
  pickByName(
    rows,
    ad,
    (i) => i.label,
    "Madde",
    // dil-sabit: model okur
    `Listenin maddeleri: ${rows.slice(0, 25).map((i) => cleanName(i.label, 60)).join(", ") || "yok"}.`,
    { field: "madde", text: gunlukKartMetin(dil).yanit.hangiMadde, detail: (i) => i.section },
    dil,
  );

const subeAdi = (branchId: string | null, branches: readonly BranchRow[], dil: Dil) => (branchId === null ? gunlukKartMetin(dil).butunSubeler : (branches.find((b) => b.id === branchId)?.name ?? branchId));
const listeSubesi = (branchId: string | null): BranchScope => branchId ?? ALL_BRANCHES;

// ---------------------------------------------------------------- Maddeyi yanıtla

const yanitArgs = z.object({
  templateId: zId,
  day: z.string(),
  branchId: z.string().min(1).max(24),
  itemId: zId,
  label: z.string(),
  op: z.enum(["ok", "issue", "value", "text"]),
  value: z.number().nullable(),
  /** Sorunun ya da ölçümün notu; kısa not maddesinde yanıtın kendisi */
  text: z.string().nullable(),
});
type YanitArgs = z.output<typeof yanitArgs>;

/** Modelin verdiği alanlar maddenin türüne uymalı; eksik değer kullanıcıya sorulur, uydurulmaz. dil-sabit: hataları model okur */
function yanitIsi(type: ChecklistItemType, input: OpInput<"kontrol_maddesi_yanitla">, madde: { label: string; min: number | null; max: number | null; unit: string | null }, dil: Dil): YanitIsi {
  const { yanit } = gunlukKartMetin(dil);
  const [text, ad] = [plainText(input.aciklama), cleanName(madde.label, 120)];
  if (type === "photo") throw new KartReddi(yanit.foto(ad));
  if (type === "number") {
    if (input.durum) throw new ToolInputError(`${ad} ölçüm maddesi: durum değil deger verilir. Değeri kullanıcıya sor, uydurma.`);
    if (input.deger === undefined) throw new ToolInputError(`${ad} ölçüm maddesi: deger gerekli. Değeri kullanıcıya sor, uydurma.`);
    if (!text && !inRange(madde, input.deger)) throw new KartReddi(yanit.notGerekir(ad, rangeText(madde, dil, TAM)));
    return { op: "value", value: input.deger, text };
  }
  if (input.deger !== undefined) throw new ToolInputError(`${ad} ölçüm maddesi değil: deger verilmez.`);
  if (type === "text") {
    if (input.durum) throw new ToolInputError(`${ad} kısa not maddesi: durum değil aciklama verilir.`);
    if (!text) throw new ToolInputError(`${ad} kısa not maddesi: aciklama (yazılacak not) gerekli. Kullanıcıya sor, uydurma.`);
    return { op: "text", value: null, text };
  }
  if (!input.durum) throw new ToolInputError(`${ad} için durum (tamam ya da sorun) gerekli. Kullanıcı söylemediyse sor, varsayma.`);
  if (input.durum === "sorun" && !text) throw new KartReddi(yanit.sorunNotu(ad));
  if (input.durum === "tamam" && text) throw new ToolInputError(`Tamam yanıtında not tutulmaz: aciklama verme; sorun varsa durum sorun olur.`);
  return { op: input.durum === "tamam" ? "ok" : "issue", value: null, text };
}

const answerItem: OpPreview<"kontrol_maddesi_yanitla", YanitArgs, z.output<typeof zGunMaddesi>> = {
  args: yanitArgs,
  before: zGunMaddesi,
  async preview(input, ctx) {
    const { e, dil, dayText } = yazi(ctx.dil);
    const { etiket: et, yanit, yok } = gunlukKartMetin(dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:kontrol_maddesi_yanitla", dil);
    // Ekranın listeleri: şubenin kendi listeleri ve kafede bütün şubelerin listeleri; müdürde yalnız personelin doldurduğu
    // (öteki hiç yokmuş gibi: adı, maddesi ve yanıtı sorunun seçeneklerine ve iletiye de girmez)
    const aday = (await kontrolListeleri()).filter((t) => t.active && (ctx.role !== "manager" || t.staffAllowed) && (t.branchId === b.id || (t.branchId === null && ortakListeSubesi(b))));
    const secili = input.liste ? [listeBul(aday, input.liste, dil)] : aday;
    const hepsi = (await Promise.all(aday.map(async (t) => ({ t, v: (await acikListe(t.id, ctx.now, b.id))! })))).filter((x) => x.v);
    const acik = hepsi.filter((x) => secili.includes(x.t));
    if (input.liste && acik[0]?.v.refusal) throw new KartReddi(cozHata(acik[0].v.refusal, dil));
    const maddeleri = (listeler: typeof hepsi) =>
      listeler.filter((x) => !x.v.refusal).flatMap(({ t, v }) => v.items.map((item) => ({ t, v, item, label: item.label, section: [cleanName(v.name, 60), item.section].filter(Boolean).join(" · ") })));
    const rows = maddeleri(acik);
    const madde = maddeBul(rows, input.madde, dil);
    const { t, v, item } = madde;
    const { day } = v;
    const once = gunMaddesi(v, item);
    const is = yanitIsi(item.type, input, item, dil);
    if (slotLocked(day, item.section, ctx.now)) throw new KartReddi(slotLockedText(item.section, dil));
    const yeni = yeniYanit(is, item);
    const [liste, ad, aralik] = [cleanName(v.name, 60), cleanName(item.label, 120), rangeText(item, dil, TAM)];
    if (ayni(once.yanit, yeni)) throw degisiklikYok(redMetin(dil).isaretliZaten(liste, ad), dil);
    const goster = (y: Yanit): string =>
      y.value !== null ? (y.status === "issue" ? yanit.aralikDisi(valueText(item, y.value, dil, TAM)) : valueText(item, y.value, dil, TAM)) : y.textValue !== null ? cleanName(y.textValue, 300) : y.status === "issue" ? yanit.sorun : yanit.tamam;
    // Sorun kaydı silinmez (HACCP): ilk yanıtı sorun olan madde "yanıtlanmamış"a dönemez
    const geriAlinir = once.yanit !== null || yeni.status === "ok";
    // Eski not ve kısa not başkasının yazdığı serbest metindir, asistana gitmez
    const gizli = { yalnizKart: true as const };
    return {
      card: {
        title: yanit.baslik(liste, ad, cleanName(goster(yeni), 60)),
        subject: ad,
        branch: b.name,
        day: dayText(day),
        lines: [
          { label: e.sube, to: b.name },
          { label: et.liste, to: liste },
          { label: et.madde, to: ad },
          ...(aralik ? [{ label: et.aralik, to: aralik }] : []),
          { label: et.yanit, from: once.yanit ? goster(once.yanit) : yanit.yanitsiz, to: goster(yeni), ...(once.yanit?.textValue ? gizli : {}) },
          ...(yeni.note || once.yanit?.note ? [{ label: e.not, from: once.yanit?.note ? cleanName(once.yanit.note, 300) : yok, to: yeni.note ? cleanName(yeni.note, 300) : yok, ...(once.yanit?.note ? gizli : {}) }] : []),
        ],
        effects: [],
        undo: !geriAlinir ? yanit.geriElle : once.yanit ? yanit.geriEski : yanit.geriKaldir,
        undoable: geriAlinir,
        warnings: [...(day === checklistDay(ctx.now) ? [] : [yanit.dunku]), yanit.uyari],
      },
      args: { templateId: t.id, day, branchId: b.id, itemId: item.id, label: ad, ...is },
      before: once,
      branch: b.id,
      kayitSubesi: b.id,
      ...maddeninAdi(maddeleri(hepsi), rows, madde),
      // Yalnız bugünün listesinde ilk "Tamam" söyleyince yapılır; sorunu hiç yazılmamış madde
      durum: is.op !== "ok" || once.yanit !== null || once.sorunlu || day !== checklistDay(ctx.now),
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await gunMaddesiOku(args.templateId, args.day, args.branchId, args.itemId), before) ? null : gunlukKartMetin(dil).yanit.degisti),
};

type MaddeSatiri = { label: string; section: string | null; v: { name: string } };
/** Sözde aranacak adlar (types.ts Plan): aynı madde birden çok açık listedeyse listenin adı da söylenmeli */
function maddeninAdi<T extends MaddeSatiri>(hepsi: readonly T[], sorulan: readonly T[], x: T) {
  const ayniAd = hepsi.filter((r) => yalin(r.label) === yalin(x.label));
  const iki = ayniAd.length > 1;
  const ayniListede = (r: T) => yalin(r.v.name) === yalin(x.v.name);
  return {
    adlar: iki ? [x.label, x.v.name] : [x.label],
    karisan: [...new Set([...hepsi.filter((r) => !ayniAd.includes(r)).map((r) => r.label), ...(iki ? hepsi.filter((r) => !ayniListede(r)).map((r) => r.v.name) : [])])],
    belirsiz: ayniAd.filter(ayniListede).length > 1,
    secenek: [hepsi, sorulan].flatMap((rows) => secenekMetinleri(rows, rows.find((r) => r === x || (r.label === x.label && r.section === x.section))!, (r) => r.label, (r) => r.section)),
  };
}

// ---------------------------------------------------------------- Listeyi aç, düzenle, aç / kapat

/** Listenin şubesi: söylenen şube, "bütün şubeler", yoksa seçili şube; "Tümü"de sorulur */
function listeninSubesi(raw: string | undefined, ctx: PreviewCtx, dil: Dil): string | null {
  const hepsi = [gunlukKartMetin.tr.butunSubeler, gunlukKartMetin.en.butunSubeler].map(foldName);
  if (raw && (isletmeGeneliMi(raw) || hepsi.includes(foldName(raw)))) return null;
  if (raw || ctx.scope !== ALL_BRANCHES) return physicalBranch(raw, ctx.scope, ctx.branches, "islem:kontrol_listesi_ac", dil).id;
  const subeler = ctx.branches.filter((b) => b.kind === "fiziksel" && b.active);
  const { m } = yazi(dil);
  throw new QuestionError(
    "Bu liste hangi şubenin? Kullanıcıya sor; kendin seçme.",
    question("sube", m.soru.subenin, [...subeler.map((b) => option(b.name)), option(gunlukKartMetin(dil).butunSubeler)]),
  );
}

function listeSatirlari(yeni: Liste, eski: Liste | undefined, ctx: PreviewCtx, dil: Dil): OpCardLine[] {
  const { yesNo, e } = yazi(dil);
  const { etiket: et, yok } = gunlukKartMetin(dil);
  const f = (x: (l: Liste) => string) => [eski && x(eski), x(yeni)] as const;
  const saat = (l: Liste) => `${l.opensAt} – ${l.dueAt}`;
  return [
    ...alan(et.ad, ...f((l) => cleanName(l.name, 60))),
    ...alan(e.sube, ...f((l) => subeAdi(l.branchId, ctx.branches, dil))),
    ...alan(et.saatler, ...f(saat)),
    ...alan(et.gunler, ...f((l) => weekdaysText(l.weekdays, dil))),
    ...alan(et.personel, ...f((l) => yesNo(l.staffAllowed))),
    ...(yeni.description || eski?.description ? alan(et.aciklama, ...f((l) => (l.description ? cleanName(l.description, 300) : yok))) : []),
  ];
}

/** Ekranın iki denetimi kart açılmadan: saat aralığı ve aynı adlı liste */
function listeDenetle(l: Liste, rows: readonly Sablon[], id: number | null, dil: Dil): void {
  const aralik = windowError(l.opensAt, l.dueAt);
  if (aralik) throw new KartReddi(cozHata(aralik, dil));
  if (rows.some((t) => t.id !== id && foldName(t.name) === foldName(l.name))) throw new KartReddi(gunlukKartMetin(dil).liste.adVar(cleanName(l.name, 60)));
}

const listeKarti = (ctx: PreviewCtx, dil: Dil, branchId: string | null, ad: string) => {
  const { dayText } = yazi(dil);
  return { subject: ad, branch: subeAdi(branchId, ctx.branches, dil), day: dayText(latestDay(ctx)), effects: [] };
};
/** Ortak liste mağazada ve yurt dışı şubesinde görünmez (ekrandaki açıklama); kart "Bütün şubeler" derken bunu da söyler */
const ortakUyarisi = (branchId: string | null, ctx: PreviewCtx, dil: Dil): string[] =>
  branchId === null && ctx.branches.some((b) => b.kind === "fiziksel" && b.active && !ortakListeSubesi(b)) ? [gunlukKartMetin(dil).liste.ortakYok] : [];
const gunler = (v: readonly number[]) => [...new Set(v)].sort((a, b) => a - b);

const checklistNew: OpPreview<"kontrol_listesi_ac", Liste, Record<string, never>> = {
  args: zListe,
  before: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { liste } = gunlukKartMetin(dil);
    const yeni: Liste = {
      name: plainText(input.ad) ?? input.ad,
      description: plainText(input.aciklama),
      opensAt: input.acilis,
      dueAt: input.bitis,
      // Formun açılıştaki seçimleri: her gün, personel doldurabilir
      weekdays: gunler(input.gunler ?? [1, 2, 3, 4, 5, 6, 7]),
      staffAllowed: input.personel ?? true,
      active: true,
      branchId: listeninSubesi(input.sube, ctx, dil),
    };
    listeDenetle(yeni, await kontrolListeleri(), null, dil);
    const ad = cleanName(yeni.name, 60);
    return {
      card: { title: liste.yeniBaslik(ad), ...listeKarti(ctx, dil, yeni.branchId, ad), lines: listeSatirlari(yeni, undefined, ctx, dil), undo: liste.geriYeni, undoable: true, warnings: [liste.yeniUyari, ...ortakUyarisi(yeni.branchId, ctx, dil)] },
      args: yeni,
      before: {},
      branch: listeSubesi(yeni.branchId),
    };
  },
  stale: async (args, _before, dil = "tr") => ((await kontrolListeleri()).some((t) => foldName(t.name) === foldName(args.name)) ? gunlukKartMetin(dil).liste.adVar(cleanName(args.name, 60)) : null),
};

const listeArgs = zListe.extend({ id: zId });

const checklistEdit: OpPreview<"kontrol_listesi_duzenle", z.output<typeof listeArgs>, ListeKaydi> = {
  args: listeArgs,
  before: zListeKaydi,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { liste } = gunlukKartMetin(dil);
    const rows = await kontrolListeleri();
    const t = listeBul(rows, input.liste, dil);
    const eski = zListe.parse(t);
    const yeni: Liste = {
      name: plainText(input.ad) ?? eski.name,
      description: plainText(input.aciklama) ?? eski.description,
      opensAt: input.acilis ?? eski.opensAt,
      dueAt: input.bitis ?? eski.dueAt,
      weekdays: input.gunler ? gunler(input.gunler) : eski.weekdays,
      staffAllowed: input.personel ?? eski.staffAllowed,
      active: eski.active,
      branchId: input.sube ? listeninSubesi(input.sube, ctx, dil) : eski.branchId,
    };
    if (ayni(eski, yeni)) throw NO_CHANGE(`${cleanName(eski.name, 60)} listesi zaten böyle`);
    listeDenetle(yeni, rows, t.id, dil);
    const ad = cleanName(eski.name, 60);
    return {
      card: { title: liste.baslik(ad), ...listeKarti(ctx, dil, yeni.branchId, ad), lines: listeSatirlari(yeni, eski, ctx, dil), undo: liste.geri, undoable: true, warnings: [liste.uyari, ...(eski.branchId === null ? [] : ortakUyarisi(yeni.branchId, ctx, dil))] },
      args: { id: t.id, ...yeni },
      before: zListeKaydi.parse(t),
      branch: listeSubesi(yeni.branchId),
      // Listenin eski şubesi
      kayitSubesi: listeSubesi(eski.branchId),
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await listeOku(args.id), before) ? null : gunlukKartMetin(dil).liste.degisti),
};

const etkinArgs = z.object({ id: zId, etkin: z.boolean() });

const checklistActive: OpPreview<"kontrol_listesi_etkinlik", z.output<typeof etkinArgs>, ListeKaydi> = {
  args: etkinArgs,
  before: zListeKaydi,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { liste, etiket: et } = gunlukKartMetin(dil);
    const t = listeBul(await kontrolListeleri(), input.liste, dil);
    const ad = cleanName(t.name, 60);
    if (t.active === input.etkin) throw NO_CHANGE(`${ad} listesi zaten ${input.etkin ? "açık" : "kapalı"}`);
    return {
      card: {
        title: liste.durumBaslik(ad, input.etkin),
        ...listeKarti(ctx, dil, t.branchId, ad),
        lines: [
          { label: et.liste, to: ad },
          { label: et.durum, from: liste.durum(t.active), to: liste.durum(input.etkin) },
        ],
        undo: liste.geriDurum,
        undoable: true,
        warnings: [input.etkin ? liste.acUyari : liste.kapatUyari],
      },
      args: { id: t.id, etkin: input.etkin },
      soz: { tur: input.etkin ? "evet" : "hayir" },
      before: zListeKaydi.parse(t),
      branch: listeSubesi(t.branchId),
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await listeOku(args.id), before) ? null : gunlukKartMetin(dil).liste.degisti),
};

// ---------------------------------------------------------------- Maddeler

const TURLER = { tamam: "check", olcum: "number", yazi: "text", fotograf: "photo" } as const satisfies Record<string, ChecklistItemType>;

const maddeArgs = zMadde.omit({ active: true }).extend({ templateId: zId, id: zId.nullable() });
const maddeBefore = z.object({ kayit: zMadde.nullable() });

const checklistItemSave: OpPreview<"kontrol_maddesi_kaydet", z.output<typeof maddeArgs>, z.output<typeof maddeBefore>> = {
  args: maddeArgs,
  before: maddeBefore,
  async preview(input, ctx) {
    const { dil, yesNo } = yazi(ctx.dil);
    const { madde, etiket: et, yok } = gunlukKartMetin(dil);
    const t = listeBul(await kontrolListeleri(), input.liste, dil);
    const satir = input.madde ? maddeBul(t.items, input.madde, dil) : null;
    const eski: Madde | null = satir && zMadde.parse(satir);
    const label = plainText(input.ad) ?? eski?.label;
    if (!label) throw new ToolInputError("Yeni maddenin adı (ad) eksik. Kullanıcıya sor, kendin yazma.");
    const type = input.tur ? TURLER[input.tur] : (eski?.type ?? "check");
    const olcum = <T,>(yeni: T | undefined, once: T | null | undefined): T | null => (type === "number" ? (yeni ?? once ?? null) : null);
    if (type !== "number" && (input.birim !== undefined || input.enAz !== undefined || input.enCok !== undefined)) throw new ToolInputError("birim, enAz ve enCok yalnız ölçüm maddesinde (tur olcum).");
    // Fotoğraflı maddede ekranın mahremiyet cümlesi hazır gelir; tür değişince o cümle kalkar
    const ipucu = plainText(input.ipucu) ?? eski?.hint ?? null;
    const hint = type === "photo" ? (ipucu ?? PHOTO_PRIVACY_HINT) : ipucu === PHOTO_PRIVACY_HINT ? null : ipucu;
    const yeni: Madde = {
      label,
      type,
      section: plainText(input.bolum) ?? eski?.section ?? null,
      hint,
      required: input.zorunlu ?? eski?.required ?? true,
      unit: olcum(plainText(input.birim) ?? undefined, eski?.unit),
      min: olcum(input.enAz, eski?.min),
      max: olcum(input.enCok, eski?.max),
      active: true,
    };
    if (yeni.min !== null && yeni.max !== null && yeni.min > yeni.max) throw new KartReddi(listeMetin(dil).enAzEnCoktan);
    const [liste, ad] = [cleanName(t.name, 60), cleanName(label, 120)];
    if (eski && ayni(eski, yeni)) throw NO_CHANGE(`${liste} · ${ad} zaten böyle`);
    if (!eski && ayniMadde(t.items, yeni)) throw NO_CHANGE(`${liste} listesinde bu bölümde ${ad} maddesi zaten var`);
    if (!eski && t.items.length + 1 > MAX_ITEMS) throw new KartReddi(listeMetin(dil).birListedeEnCok(MAX_ITEMS));
    if (type === "photo" && t.items.filter((i) => i.type === "photo" && i.id !== satir?.id).length + 1 > MAX_PHOTO_ITEMS) throw new KartReddi(listeMetin(dil).birListedeEnCokFotografli(MAX_PHOTO_ITEMS));
    const f = (x: (i: Madde) => string) => [eski ? x(eski) : undefined, x(yeni)] as const;
    const varsa = (label_: string, x: (i: Madde) => string | null) => (x(yeni) || (eski && x(eski)) ? alan(label_, ...f((i) => x(i) || yok)) : []);
    return {
      card: {
        title: eski ? madde.baslik(liste, cleanName(eski.label, 120)) : madde.yeniBaslik(liste, ad),
        ...listeKarti(ctx, dil, t.branchId, ad),
        lines: [
          { label: et.liste, to: liste },
          ...(eski && eski.label === label ? [{ label: et.madde, to: ad }] : alan(et.madde, ...f((i) => cleanName(i.label, 120)))),
          ...alan(et.bolum, ...f((i) => (i.section ? cleanName(i.section, 40) : madde.bolumsuz))),
          ...alan(et.tur, ...f((i) => itemTypeLabel(i.type, dil))),
          ...alan(et.zorunlu, ...f((i) => yesNo(i.required))),
          ...varsa(et.aralik, (i) => rangeText(i, dil, TAM)),
          ...varsa(et.birim, (i) => i.unit && cleanName(i.unit, 10)),
          ...varsa(et.ipucu, (i) => i.hint && cleanName(maddeIpucu(i.hint, dil), 200)),
        ],
        undo: eski ? madde.geri : madde.geriElle,
        undoable: eski !== null,
        warnings: [madde.uyari],
      },
      args: { templateId: t.id, id: satir?.id ?? null, label, type, section: yeni.section, hint, required: yeni.required, unit: yeni.unit, min: yeni.min, max: yeni.max },
      before: { kayit: eski },
      branch: listeSubesi(t.branchId),
    };
  },
  async stale(args, before, dil = "tr") {
    const { madde } = gunlukKartMetin(dil);
    if (args.id !== null) return ayni(await maddeOku(args.id), before.kayit) ? null : madde.degisti;
    const t = (await kontrolListeleri()).find((x) => x.id === args.templateId);
    return !t ? gunlukKartMetin(dil).liste.degisti : ayniMadde(t.items, args) ? madde.eklendi : null;
  },
};

/** Aynı bölümde aynı adlı etkin madde */
const ayniMadde = (items: readonly { label: string; section: string | null }[], x: { label: string; section: string | null }) =>
  items.some((i) => foldName(i.label) === foldName(x.label) && foldName(i.section ?? "") === foldName(x.section ?? ""));

const tasiArgs = z.object({ id: zId, templateId: zId, yukari: z.boolean() });
const tasiBefore = z.object({ madde: zMadde, sira: z.array(zId) });

const checklistItemMove: OpPreview<"kontrol_maddesi_tasi", z.output<typeof tasiArgs>, z.output<typeof tasiBefore>> = {
  args: tasiArgs,
  before: tasiBefore,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { madde, etiket: et } = gunlukKartMetin(dil);
    const t = listeBul(await kontrolListeleri(), input.liste, dil);
    const i = maddeBul(t.items, input.madde, dil);
    const [liste, ad, yukari] = [cleanName(t.name, 60), cleanName(i.label, 120), input.yon === "yukari"];
    const sira = (await bolumSirasi(i.id)) ?? [];
    const at = sira.indexOf(i.id);
    if (ayni(sira, tasinmisSira(sira, i.id, yukari))) throw new KartReddi(madde.ucta(ad, yukari));
    return {
      card: {
        title: madde.tasiBaslik(liste, ad, yukari),
        ...listeKarti(ctx, dil, t.branchId, ad),
        lines: [
          { label: et.liste, to: liste },
          { label: et.bolum, to: i.section ? cleanName(i.section, 40) : madde.bolumsuz },
          { label: et.madde, to: ad },
          { label: et.sira, from: String(at + 1), to: String(yukari ? at : at + 2) },
        ],
        undo: madde.geriTasi,
        undoable: true,
        warnings: [madde.uyari],
      },
      args: { id: i.id, templateId: t.id, yukari },
      before: { madde: zMadde.parse(i), sira },
      branch: listeSubesi(t.branchId),
    };
  },
  async stale(args, before, dil = "tr") {
    const now = { madde: await maddeOku(args.id), sira: await bolumSirasi(args.id) };
    return ayni(now, before) ? null : gunlukKartMetin(dil).madde.degisti;
  },
};

const geriEkleArgs = z.object({ id: zId });

const checklistItemBack: OpPreview<"kontrol_maddesi_geri_ekle", z.output<typeof geriEkleArgs>, Madde> = {
  args: geriEkleArgs,
  before: zMadde,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { madde, etiket: et } = gunlukKartMetin(dil);
    const t = listeBul(await kontrolListeleri(), input.liste, dil);
    if (!t.archived.some((i) => foldName(i.label).includes(foldName(input.madde))) && t.items.some((i) => foldName(i.label) === foldName(input.madde))) throw NO_CHANGE(`${cleanName(input.madde, 120)} maddesi listede zaten var`);
    const i = maddeBul(t.archived, input.madde, dil);
    const [liste, ad] = [cleanName(t.name, 60), cleanName(i.label, 120)];
    if (t.items.length + 1 > MAX_ITEMS) throw new KartReddi(listeMetin(dil).birListedeEnCok(MAX_ITEMS));
    if (i.type === "photo" && t.items.filter((x) => x.type === "photo").length + 1 > MAX_PHOTO_ITEMS) throw new KartReddi(listeMetin(dil).birListedeEnCokFotografli(MAX_PHOTO_ITEMS));
    return {
      card: {
        title: madde.ekleBaslik(liste, ad),
        ...listeKarti(ctx, dil, t.branchId, ad),
        lines: [
          { label: et.liste, to: liste },
          { label: et.bolum, to: i.section ? cleanName(i.section, 40) : madde.bolumsuz },
          { label: et.madde, to: ad },
          { label: et.sira, from: madde.kaldirilmis, to: madde.sonda },
        ],
        undo: madde.geriElle,
        undoable: false,
        warnings: [madde.uyari],
      },
      args: { id: i.id },
      before: zMadde.parse(i),
      branch: listeSubesi(t.branchId),
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await maddeOku(args.id), before) ? null : gunlukKartMetin(dil).madde.degisti),
};

// ---------------------------------------------------------------- Karaoke

/** Ekranın kapıları: karaoke seçili kapsamda açık mı, şubenin tipi ve para birimi */
async function karaokeSubesi(ctx: PreviewCtx, dil: Dil): Promise<BranchRow> {
  const id = await karaokeBranchId();
  const b = ctx.branches.find((x) => x.id === id);
  if (!b || !featureInScope("karaoke", ctx.scope, ctx.branches)) throw new KartReddi(cozHata(KARAOKE_ELSEWHERE, dil));
  if (!ekranTipteAcik("/panel/karaoke", b)) throw new KartReddi(tipKapaliMetni(tipliEkran("/panel/karaoke")!, dil).baslik);
  paraKartiKapisi("islem:karaoke_sayaci_baslat", b.id, ctx.branches);
  return b;
}

/** Süren tek oturum ya da söylenen saatte başlayan; birden çoksa sorulur. Seçenek saat aralığıdır, misafirin adı yazılmaz */
async function seansBul(saat: string | undefined, ctx: PreviewCtx, dil: Dil): Promise<KaraokeSessionDTO> {
  const { karaoke } = gunlukKartMetin(dil);
  const rows = await surenSeanslar(ctx.now);
  if (!rows.length) throw new KartReddi(karaoke.surenYok);
  const basi = (x: KaraokeSessionDTO) => trClock(Date.parse(x.startsAt)).time;
  const uyan = saat ? rows.filter((x) => basi(x) === saat) : rows;
  if (uyan.length === 1) return uyan[0];
  // dil-sabit: model okur
  throw new QuestionError(
    `${saat ? "Bu saatte başlayan tek oturum yok" : "Birden çok oturum sürüyor"}: ${rows.map(seansAraligi).join(", ")}. Hangisi olduğunu kullanıcıya sor; saat alanına başlangıç saatini yaz.`,
    question("saat", karaoke.hangisi, rows.map((x) => option(seansAraligi(x), basi(x)))),
  );
}

const karaokeKarti = (b: BranchRow, ctx: PreviewCtx, dil: Dil, subject: string) => ({ subject, branch: b.name, day: yazi(dil).dayText(latestDay(ctx)), effects: [] });

const baslatArgs = z.object({ dakika: z.number().int(), kisi: z.number().int().nullable(), etiket: z.string().nullable() });

const karaokeStart: OpPreview<"karaoke_sayaci_baslat", z.output<typeof baslatArgs>, Record<string, never>> = {
  args: baslatArgs,
  before: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { karaoke, etiket: et } = gunlukKartMetin(dil);
    const b = await karaokeSubesi(ctx, dil);
    const dolu = await odaDolu(ctx.now, input.sure, dil);
    if (dolu) throw new KartReddi(dolu);
    const [sure, etiket] = [durationLabel(input.sure, dil), plainText(input.etiket)];
    return {
      card: {
        title: karaoke.baslatBaslik(sure),
        ...karaokeKarti(b, ctx, dil, sure),
        lines: [{ label: et.sure, to: sure }, ...(input.kisi ? [{ label: et.kisi, to: karaoke.kisi(input.kisi) }] : []), { label: et.etiketi, to: etiket ? cleanName(etiket, 60) : karaoke.etiketsiz }],
        undo: karaoke.geriBaslat,
        undoable: true,
        warnings: [karaoke.baslatUyari],
      },
      args: { dakika: input.sure, kisi: input.kisi ?? null, etiket },
      before: {},
      branch: b.id,
    };
  },
  stale: async (args, _before, dil = "tr") => odaDolu(new Date(), args.dakika, dil),
};

/** Oda şimdi ya da verilecek sürede dolu mu: süren oturum ya da sitedeki rezervasyon (kartın `force`u yok); boşsa null */
async function odaDolu(now: Date, dakika: number, dil: Dil): Promise<string | null> {
  const { karaoke } = gunlukKartMetin(dil);
  const suren = (await surenSeanslar(now)).find((x) => phase(x, now.getTime()) === "active");
  if (suren) return karaoke.suren(seansAraligi(suren));
  const cakisma = await karaokeCakismasi(now.getTime(), now.getTime() + dakika * 60_000);
  return cakisma && karaoke.cakisma(cakisma);
}

const uzatArgs = z.object({ id: zId, dakika: z.number().int() });

const karaokeExtend: OpPreview<"karaoke_uzat", z.output<typeof uzatArgs>, z.output<typeof zSeans>> = {
  args: uzatArgs,
  before: zSeans,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { karaoke, etiket: et } = gunlukKartMetin(dil);
    const b = await karaokeSubesi(ctx, dil);
    const x = await seansBul(input.saat, ctx, dil);
    if (x.extraMinutes + input.sure > MAX_EXTRA_MINUTES) throw new KartReddi(karaoke.sinir);
    const [bitis, sure] = [sessionEnd(x), durationLabel(input.sure, dil)];
    const yeni = bitis + input.sure * 60_000;
    const cakisma = await karaokeCakismasi(bitis, yeni, x.id);
    if (cakisma) throw new KartReddi(karaoke.cakisma(cakisma));
    return {
      card: {
        title: karaoke.uzatBaslik(sure),
        ...karaokeKarti(b, ctx, dil, seansAraligi(x)),
        lines: [
          { label: et.oturum, to: seansAraligi(x) },
          { label: et.bitis, from: trClock(bitis).time, to: trClock(yeni).time },
        ],
        undo: karaoke.geriElleUzat,
        undoable: false,
        // Ekran da uzatır: süre dolmuş oturumun yeni bitişi hâlâ geride olabilir
        warnings: [...(yeni <= ctx.now.getTime() ? [karaoke.uzatGecti(trClock(yeni).time)] : []), karaoke.uzatUyari],
      },
      args: { id: x.id, dakika: input.sure },
      before: (await seansOku(x.id))!,
      branch: b.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const { karaoke } = gunlukKartMetin(dil);
    if (!ayni(await seansOku(args.id), before)) return karaoke.degisti;
    const bitis = sessionEnd(before);
    const cakisma = await karaokeCakismasi(bitis, bitis + args.dakika * 60_000, args.id);
    return cakisma && karaoke.cakisma(cakisma);
  },
};

const bitirArgs = z.object({ id: zId });

const karaokeEnd: OpPreview<"karaoke_bitir", z.output<typeof bitirArgs>, z.output<typeof zSeans>> = {
  args: bitirArgs,
  before: zSeans,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { karaoke, etiket: et } = gunlukKartMetin(dil);
    const b = await karaokeSubesi(ctx, dil);
    const x = await seansBul(input.saat, ctx, dil);
    const suruyor = phase(x, ctx.now.getTime()) === "active";
    return {
      card: {
        title: karaoke.bitirBaslik(seansAraligi(x)),
        ...karaokeKarti(b, ctx, dil, seansAraligi(x)),
        lines: [
          { label: et.oturum, to: seansAraligi(x) },
          { label: et.durum, from: suruyor ? karaoke.suruyor : karaoke.doldu, to: karaoke.bitti },
        ],
        // Süresi dolmuş oturumu ekran da yeniden açmaz (reopenRefusal)
        undo: suruyor ? karaoke.geriBitir : karaoke.geriElleBitir,
        undoable: suruyor,
        warnings: [],
      },
      args: { id: x.id },
      before: (await seansOku(x.id))!,
      branch: b.id,
    };
  },
  stale: async (args, before, dil = "tr") => (ayni(await seansOku(args.id), before) ? null : gunlukKartMetin(dil).karaoke.degisti),
};

// ---------------------------------------------------------------- Kişisel hatırlatıcılar

const TEKRAR = { yok: "none", gunluk: "daily", haftalik: "weekly", aylik: "monthly" } as const;
/** Kişisel kaydın şubesi yok; müdürün kartı kendi şubesine bağlı kalır (plan.ts › ownBranch) */
const kisiselSube = (ctx: PreviewCtx): BranchScope => (ctx.role === "manager" ? ctx.scope : ALL_BRANCHES);
const kisiselKart = (ctx: PreviewCtx, dil: Dil, ad: string) => ({ subject: ad, branch: gunlukKartMetin(dil).hatirlatici.kisisel, day: yazi(dil).dayText(latestDay(ctx)), effects: [] });
const zaman = (r: Pick<Hatirlaticim, "dueDate" | "dueTime">, dil: Dil) => `${yazi(dil).dayText(r.dueDate)}, ${r.dueTime ?? gunlukKartMetin(dil).hatirlatici.saatsiz}`;

type Hatirlaticisi = Awaited<ReturnType<typeof hatirlaticilarim>>[number];
const hatirlaticiBul = (rows: readonly Hatirlaticisi[], ad: string, now: Date, dil: Dil) =>
  pickByName(
    rows,
    ad,
    (r) => r.title,
    "Kişisel hatırlatıcı",
    // dil-sabit: model okur
    `Açık hatırlatıcıları: ${rows.filter((r) => r.active).slice(0, 12).map((r) => cleanName(r.title, 60)).join(", ") || "yok"}. Ödemeler'in hatırlatıcısıysa hatirlatici_odendi ya da hatirlatici_islemi.`,
    { field: "hatirlatici", text: gunlukKartMetin(dil).hatirlatici.hangisi, detail: (r, d) => whenLabel(r, now, d) },
    dil,
  );

const zYazi = zHatirlaticim.pick({ title: true, note: true, dueDate: true, dueTime: true, repeat: true, sound: true });
const hatirlaticiArgs = zYazi.extend({ id: zId.nullable(), userId: zId });
const hatirlaticiBefore = z.object({ kayit: zHatirlaticim.nullable() });

const reminderSave: OpPreview<"hatirlaticim_kaydet", z.output<typeof hatirlaticiArgs>, z.output<typeof hatirlaticiBefore>> = {
  args: hatirlaticiArgs,
  before: hatirlaticiBefore,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { hatirlatici: h, etiket: et, yok } = gunlukKartMetin(dil);
    const rows = await hatirlaticilarim(ctx.userId);
    const satir = input.hatirlatici ? hatirlaticiBul(rows, input.hatirlatici, ctx.now, dil) : null;
    const eski = satir && zHatirlaticim.parse(satir);
    const title = plainText(input.baslik) ?? eski?.title;
    const dueDate = input.tarih ?? eski?.dueDate;
    if (!title || !dueDate) throw new ToolInputError("Yeni hatırlatıcının baslik ve tarih alanları gerekli. Eksik olanı kullanıcıya sor.");
    if (input.tarih && input.tarih < latestDay(ctx)) throw new KartReddi(h.gecmis);
    const yeni = {
      title,
      note: plainText(input.aciklama) ?? eski?.note ?? null,
      dueDate,
      dueTime: input.saat === undefined ? (eski?.dueTime ?? null) : input.saat,
      repeat: input.tekrar ? TEKRAR[input.tekrar] : (eski?.repeat ?? ("none" as const)),
      sound: input.ses ?? eski?.sound ?? ("tek" as const),
    };
    if (eski?.active && ayni(zYazi.parse(eski), zYazi.parse(yeni))) throw degisiklikYok(redMetin(dil).hatirlaticiZaten, dil);
    if (!eski && rows.some((r) => ayniHatirlatici(r, yeni))) throw degisiklikYok(redMetin(dil).hatirlaticiVar, dil);
    if (!eski && rows.filter((r) => r.active).length >= MAX_ACTIVE) throw new KartReddi(cozHata(hatirlaticiSiniri(true, MAX_ACTIVE), dil));
    // Gün ya da tekrar değişince serinin günü de değişir (eylem: src/server/actions/user-reminders.ts); satır gününü de yazar
    const kaydedilen = { ...yeni, anchorDate: eski && eski.dueDate === dueDate && eski.repeat === yeni.repeat ? eski.anchorDate : dueDate };
    const f = (x: (r: typeof kaydedilen) => string) => [eski ? x(eski) : undefined, x(kaydedilen)] as const;
    const sesler = userSounds(dil);
    const ad = cleanName(title, 80);
    return {
      card: {
        title: eski ? h.baslik(cleanName(eski.title, 80)) : h.yeniBaslik(ad),
        ...kisiselKart(ctx, dil, ad),
        lines: [
          ...alan(et.baslik, ...f((r) => cleanName(r.title, 120))),
          ...alan(et.zaman, ...f((r) => zaman(r, dil))),
          ...alan(et.tekrar, ...f((r) => userRepeatLabel(r, dil) ?? userRepeats(dil)[0].label)),
          ...alan(et.ses, ...f((r) => sesler.find((x) => x.value === r.sound)!.label)),
          // Kayıtlı not kişinindir, asistana gitmez
          ...(yeni.note || eski?.note ? alan(et.kisiselNot, ...f((r) => (r.note ? cleanName(r.note, 500) : yok)), eski?.note ? { yalnizKart: true } : {}) : []),
        ],
        undo: eski ? h.geri : h.geriYeni,
        undoable: true,
        warnings: [...(eski && !eski.active ? [h.yenidenAcilir] : []), h.uyari],
      },
      args: { ...yeni, id: satir?.id ?? null, userId: ctx.userId },
      before: { kayit: eski },
      branch: kisiselSube(ctx),
      adlar: [title],
      degerler: { gun: dueDate, saat: yeni.dueTime, tekrar: yeni.repeat, metinler: yeni.note ? [yeni.note] : [] },
      // Yalnız yeni, olağan sesli ve zamanı geçmemiş hatırlatıcı söyleyince kurulur
      durum: eski !== null || yeni.sound !== "tek" || (dueInstant(yeni) ?? Infinity) <= ctx.now.getTime(),
    };
  },
  async stale(args, before, dil = "tr") {
    const { hatirlatici: h } = gunlukKartMetin(dil);
    // Kart gece yarısını geçtiyse
    if (args.dueDate < todayTR() && args.dueDate !== before.kayit?.dueDate) return h.gecmis;
    if (args.id !== null) return ayni(await hatirlaticimOku(args.id, args.userId), before.kayit) ? null : h.degisti;
    return (await hatirlaticilarim(args.userId)).some((r) => ayniHatirlatici(r, args)) ? h.eklendi : null;
  },
};

/** Aynı başlık ve günle açık hatırlatıcı (yeni kaydın ikizi) */
const ayniHatirlatici = (r: Hatirlaticim, x: { title: string; dueDate: string }) => r.active && r.dueDate === x.dueDate && foldName(r.title) === foldName(x.title);

const zSira = z.object({ dueDate: z.string(), dueTime: z.string().nullable() });
const kisiselArgs = z.object({ id: zId, userId: zId, hedef: zSira.nullable() });

const reminderDone: OpPreview<"hatirlaticim_tamamla", z.output<typeof kisiselArgs>, Hatirlaticim> = {
  args: kisiselArgs,
  before: zHatirlaticim,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { hatirlatici: h, etiket: et } = gunlukKartMetin(dil);
    const r = hatirlaticiBul((await hatirlaticilarim(ctx.userId)).filter((x) => x.active), input.hatirlatici, ctx.now, dil);
    const ad = cleanName(r.title, 80);
    const hedef = completeTarget(r, latestDay(ctx));
    return {
      card: {
        title: h.tamamBaslik(ad),
        ...kisiselKart(ctx, dil, ad),
        lines: [
          { label: et.baslik, to: cleanName(r.title, 120) },
          { label: et.zaman, from: zaman(r, dil), to: hedef ? zaman(hedef, dil) : h.kapanir },
        ],
        undo: h.geri,
        undoable: true,
        warnings: [],
      },
      args: { id: r.id, userId: ctx.userId, hedef },
      before: zHatirlaticim.parse(r),
      branch: kisiselSube(ctx),
    };
  },
  stale: hatirlaticiBayat,
};

const reminderPostpone: OpPreview<"hatirlaticim_ertele", z.output<typeof kisiselArgs>, Hatirlaticim> = {
  args: kisiselArgs,
  before: zHatirlaticim,
  async preview(input, ctx) {
    const { dil } = yazi(ctx.dil);
    const { hatirlatici: h, etiket: et } = gunlukKartMetin(dil);
    const r = hatirlaticiBul((await hatirlaticilarim(ctx.userId)).filter((x) => x.active), input.hatirlatici, ctx.now, dil);
    // Ekranın "1 saat sonra" düğmesi yalnız saatli hatırlatıcıda
    if (input.kadar === "saat" && r.dueTime === null) throw new KartReddi(h.saatGerekir);
    const ad = cleanName(r.title, 80);
    const hedef = postponeTarget(r, input.kadar === "saat" ? "hour" : "day", ctx.now);
    return {
      card: {
        title: h.erteleBaslik(ad),
        ...kisiselKart(ctx, dil, ad),
        lines: [
          { label: et.baslik, to: cleanName(r.title, 120) },
          { label: et.zaman, from: zaman(r, dil), to: zaman(hedef, dil) },
        ],
        undo: h.geri,
        undoable: true,
        warnings: [],
      },
      args: { id: r.id, userId: ctx.userId, hedef },
      before: zHatirlaticim.parse(r),
      branch: kisiselSube(ctx),
    };
  },
  stale: hatirlaticiBayat,
};

async function hatirlaticiBayat(args: z.output<typeof kisiselArgs>, before: Hatirlaticim, dil: Dil = "tr"): Promise<string | null> {
  return ayni(await hatirlaticimOku(args.id, args.userId), before) ? null : gunlukKartMetin(dil).hatirlatici.degisti;
}

/** Ailenin önizlemeleri; preview.ts kendi listesine katar */
export const GUNLUK_ISLER = {
  kontrol_maddesi_yanitla: answerItem as OpPreview<"kontrol_maddesi_yanitla", unknown, unknown>,
  kontrol_listesi_ac: checklistNew as OpPreview<"kontrol_listesi_ac", unknown, unknown>,
  kontrol_listesi_duzenle: checklistEdit as OpPreview<"kontrol_listesi_duzenle", unknown, unknown>,
  kontrol_listesi_etkinlik: checklistActive as OpPreview<"kontrol_listesi_etkinlik", unknown, unknown>,
  kontrol_maddesi_kaydet: checklistItemSave as OpPreview<"kontrol_maddesi_kaydet", unknown, unknown>,
  kontrol_maddesi_tasi: checklistItemMove as OpPreview<"kontrol_maddesi_tasi", unknown, unknown>,
  kontrol_maddesi_geri_ekle: checklistItemBack as OpPreview<"kontrol_maddesi_geri_ekle", unknown, unknown>,
  karaoke_sayaci_baslat: karaokeStart as OpPreview<"karaoke_sayaci_baslat", unknown, unknown>,
  karaoke_uzat: karaokeExtend as OpPreview<"karaoke_uzat", unknown, unknown>,
  karaoke_bitir: karaokeEnd as OpPreview<"karaoke_bitir", unknown, unknown>,
  hatirlaticim_kaydet: reminderSave as OpPreview<"hatirlaticim_kaydet", unknown, unknown>,
  hatirlaticim_tamamla: reminderDone as OpPreview<"hatirlaticim_tamamla", unknown, unknown>,
  hatirlaticim_ertele: reminderPostpone as OpPreview<"hatirlaticim_ertele", unknown, unknown>,
} satisfies { [N in OpName]?: OpPreview<N, unknown, unknown> };
