// Senaryo simülatörü kartlarının dökümü (karta dokununca açılan pencere). Saf fonksiyonlar: kaydırıcılar değiştikçe
// tarayıcıda yeniden kurulur, pencere kartın o anki rakamını gösterir. Kartlar da rakamlarını buradaki hesaplardan
// alır (zarar etmemek için gereken zam / satış, hedef kâr için günlük ciro); kart ile döküm ayrışmaz.
// `dil` yalnız yazıyı seçer: satırlar, sıra, tutarlar ve bağlantılar iki dilde aynıdır.
// Testleri tests/analiz-dokum.test.ts, tests/dil-analiz.test.ts.

import { byName, withRemainder, type BreakdownGroup, type BreakdownRow } from "@/lib/breakdown";
import { fixedMonthly, type Model } from "@/lib/calc/engine";
import { breakEvenOf, dashboard, expensePlanSub, listDaysText, listShareFactor, type applyScenario, type ScenarioBase } from "@/lib/calc/insights";
import type { FixedExpense } from "@/lib/calc/types";
import { basabasMetin } from "@/lib/basabas-metin";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";

import { analizMetin } from "./analiz-metin";

/** Senaryonun bir yanı (şu an ya da senaryo): `applyScenario`ın sonucu */
export type ScenarioSide = ReturnType<typeof applyScenario>["base"];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Tutar farkı: +1.200 ₺, -800 ₺ */
export const signedTl = (v: number, dil: Dil = "tr") => `${v > 0 ? "+" : ""}${bicim(dil).tl(v)}`;
/** Alt satırın parçaları "·" ile; boş parça düşer */
const join = (...xs: (string | undefined)[]) => xs.filter(Boolean).join(" · ") || undefined;
/** Yazılı değerli bilgi satırı (tutarı 0 olsa da görünür) */
const info = (key: string, label: string, amount: number | null, display: string, sub?: string, tone?: BreakdownRow["tone"]): BreakdownRow => ({
  key,
  label,
  amount: amount !== null && Number.isFinite(amount) ? amount : 0,
  display,
  ...(sub ? { sub } : {}),
  ...(tone ? { tone } : {}),
});

/* ───────────────────────── Sabit giderlerin kalemleri (sunucu) ───────────────────────── */

/** Dönemi ayın olmayan kalemin aylığa çevrilişi (Sabit giderler sayfasıyla aynı) */
function periodText(fe: Pick<FixedExpense, "period" | "amount">, acikGun: number, dil: Dil): string | undefined {
  const soz = analizMetin(dil);
  const { money, num } = bicim(dil);
  if (fe.period === "gunluk") return soz.gunlukAcikGun(money(fe.amount), num(acikGun));
  if (fe.period === "haftalik") return soz.haftalik(money(fe.amount));
  if (fe.period === "yillik") return soz.yillik(money(fe.amount));
  return undefined;
}

const pnlHref = (month: string) => `/panel/gelir-gider?yil=${month.slice(0, 4)}&ay=${month}`;

/**
 * Senaryonun "sabit giderler"i (net kâr kartı) kalem kalem, Genel bakış'ın aynı ay için düştüğü tutarla
 * (fixedCostsForMonth; liste kasa raporlarından kısaysa o döneme düşen payı): personel, sabit gider kalemleri, aylık
 * harcamalar ve bu aya özel Gelir-gider satırları. Toplam `scenarioBase(model, month).fixed` (fark olursa "Diğer").
 * Sunucuda kurulur, senaryo kartlarına hazır gelir.
 */
export function scenarioFixedItems(model: Model, month: string, dil: Dil = "tr"): BreakdownRow[] {
  const soz = analizMetin(dil);
  const { num } = bicim(dil);
  const d = dashboard(model, month, undefined, dil);
  const f = d.theoretical?.fixedBreakdown ?? d.fixedMonth;
  const k = listShareFactor(f);
  const share = f.listShare ? soz.payi(listDaysText(f.listShare, dil)) : "";
  const p = model.personnelFor(month);
  const personnel = f.lines.filter((l) => l.key.startsWith("personnel:"));
  const rows: BreakdownRow[] = [];
  if (personnel.length) {
    rows.push({
      key: "personel",
      label: soz.personelMaasSgk,
      sub: soz.kisi(num(p.rows.length), share),
      amount: sum(personnel.map((l) => l.value)) * k,
      href: "/panel/personel",
    });
  }
  for (const l of f.lines) {
    if (l.key.startsWith("personnel:") || !(Math.abs(l.value) >= 0.005)) continue;
    const href = l.key.startsWith("expense:") ? `/panel/harcamalar?ay=${month}` : l.key.startsWith("fixed:") ? "/panel/giderler" : pnlHref(month);
    const sub = l.key.startsWith("expense:") ? soz.aylikHarcamalar : l.overridden ? soz.gelirGiderDeDuzeltildi : undefined;
    rows.push({ key: l.key, label: l.label, ...(sub || share ? { sub: `${sub ?? ""}${share}`.replace(/^ · /, "") } : {}), amount: l.value * k, href });
  }
  for (const r of f.manualRows) rows.push({ key: r.key, label: r.label, sub: soz.gelirGiderBuAya(share), amount: r.amount * k, href: pnlHref(month) });
  const out = withRemainder(rows, f.total, soz.diger, "fixed:other");
  if (dil === "tr") return out;
  // Eşit tutarlı kalemlerin sırası okunan ada bağlı kalmasın: çevrilen ad, Türkçesinin sırasını taşır
  const adlar = new Map(scenarioFixedItems(model, month, "tr").map((r) => [r.key, r.label]));
  return out.map((r) => {
    const ad = adlar.get(r.key);
    return ad === undefined || ad === r.label ? r : { ...r, sortLabel: ad };
  });
}

/**
 * Başabaşın sabit gideri kalem kalem (breakEvenOf): o ay çalışan personel, o ay geçerli sabit gider kalemleri (standart
 * ay tutarı) ve her ay girilen harcamalar. Toplam `scenarioBase(model, month).breakEvenFixed` (fark olursa "Diğer").
 */
export function scenarioBreakEvenItems(model: Model, month: string, dil: Dil = "tr"): BreakdownRow[] {
  const soz = analizMetin(dil);
  const { num, tl } = bicim(dil);
  const st = model.settings;
  const p = model.personnelFor(month);
  const be = breakEvenOf(model, month);
  const rows: BreakdownRow[] = [
    {
      key: "personel",
      label: soz.personelIsverenMaliyeti,
      sub: soz.kisiNetMaaslar(num(p.rows.length), tl(p.net)),
      amount: p.total,
      href: "/panel/personel",
    },
    // Şube seçiliyken işletme geneli kalemler başabaşa girmez (model.fixedOwnInMonth)
    ...model.fixedOwnInMonth(month).map((fe) => {
      const sub = periodText(fe, st.acikGun, dil);
      return { key: `fixed:${fe.id}`, label: fe.name, ...(sub ? { sub } : {}), amount: fixedMonthly(fe, st), href: "/panel/giderler" };
    }),
    ...be.expenses.map((x) => ({
      key: `expense:${x.cat.id}`,
      label: kayitliKategori(x.cat.name, dil),
      sub: soz.aylikHarcamalar2(expensePlanSub(x, dil)),
      amount: x.amount,
      href: `/panel/harcamalar?ay=${x.from}`,
    })),
  ];
  return withRemainder(rows, be.fixed, soz.diger, "fixed:other");
}

/* ───────────────────────── Kartların rakamları ───────────────────────── */

/**
 * "Zarar etmemek için" kartı: diğer her şey sabitken tek başına gereken ortalama zam ya da satış artışı (şu anki
 * ay). Zam malzemeyi ve sabit gideri değiştirmez, net satış, komisyon ve indirim fiyatla büyür; satış artışında
 * yalnızca sabit gider aynı kalır.
 */
export function breakEvenNeeds(base: ScenarioBase) {
  /** Zamla büyüyen gelir: net satış − POS komisyonu − indirimler */
  const priceBase = base.net - base.commission - base.discountsNet;
  /** Satışla değişmeyen, satışın karşılaması gereken sabit gider: sabit giderler − laffogato.net online brüt kârı */
  const fixedNet = base.fixed - base.online;
  /** Zamla değişmeyen, karşılanması gereken gider: malzeme + sabit giderler − online brüt kâr */
  const cover = base.material + fixedNet;
  /** Satıştan kalan katkı: net satış − malzeme − POS komisyonu − indirimler */
  const contribution = base.net - base.material - base.commission - base.discountsNet;
  return {
    priceBase,
    fixedNet,
    cover,
    contribution,
    price: priceBase > 0 ? cover / priceBase - 1 : null,
    volume: contribution > 0 ? fixedNet / contribution - 1 : null,
  };
}

/**
 * Hedef aylık kârı karşılayan günlük ciro, KDV dahil: (başabaşın sabit gideri − online brüt kâr + hedef) ÷ brüt kâr
 * oranı ÷ açık gün (hedef 0 iken başabaş, Genel bakış'la aynı kural); brüt kâr oranı eksiyse yok
 */
export function targetDaily(side: Pick<ScenarioSide, "grossRatio" | "toCover">, target: number, acikGun: number): number | null {
  return side.grossRatio > 0 ? (side.toCover + target) / side.grossRatio / acikGun : null;
}

/* ───────────────────────── Dökümler ───────────────────────── */

interface Sides {
  /** Şu anki ay */
  b: ScenarioSide;
  /** Senaryo (kaydırıcılarla) */
  s: ScenarioSide;
  /** Senaryoda bir değişiklik var mı: varsa kalemlerin altında şu anki değer de yazılır */
  dirty: boolean;
  /** Aylık sabit gider değişimi (₺) */
  extraFixed: number;
}

/** Brüt kâr oranı satırı: brüt kâr ÷ ciro (KDV dahil) */
function ratioRow({ b, s, dirty }: Sides, dil: Dil): BreakdownRow {
  const soz = analizMetin(dil);
  const { pct, tl } = bicim(dil);
  const ok = s.grossRatio > 0;
  return info(
    "ratio",
    soz.brutKarOrani,
    s.grossRatio,
    pct(s.grossRatio, 1),
    join(
      soz.brutKarCiroKdv(tl(s.gross), tl(s.revenue)),
      dirty ? soz.suAnIc(pct(b.grossRatio, 1)) : undefined,
      ok ? undefined : soz.sifirYaDaEksi,
    ),
    ok ? undefined : "bad",
  );
}

/**
 * Başabaşın sabit gider satırları: standart aylık sabit gider + her ay girilen harcamalar (senaryodaki değişim varsa
 * şu anki tutar ve değişim alt satırda), varsa online brüt kâr ve kasanın karşılayacağı kalan
 */
function fixedRows({ b, s, extraFixed }: Sides, dil: Dil): BreakdownRow[] {
  const soz = analizMetin(dil);
  const { tl } = bicim(dil);
  const rows = [
    info(
      "fixed",
      soz.aylikSabitGiderler,
      s.breakEvenFixed,
      tl(s.breakEvenFixed),
      extraFixed ? soz.suAnSenaryoda(tl(b.breakEvenFixed), signedTl(extraFixed, dil)) : soz.personelDahilStandartAy,
    ),
  ];
  if (s.onlineCover) {
    rows.push(info("online", soz.laffogatoNetOnlineBrut, s.onlineCover, tl(s.onlineCover), soz.sonKapanmisOnlineAy));
    rows.push(info("cover", soz.kasaninKarsilayacagi, s.toCover, tl(s.toCover), soz.sabitGiderlerOnlineBrut));
  }
  return rows;
}

function daysRow(acikGun: number, dil: Dil): BreakdownRow {
  const soz = analizMetin(dil);
  return info("days", soz.aydaAcikGun, acikGun, soz.gun(bicim(dil).num(acikGun)), soz.subeAyarlariNdakiAcik);
}

/**
 * Aylık net kâr / zarar: brüt kâr (net satış − malzeme − komisyon), indirimler ve sabit giderler kalem kalem. Satırlar
 * kartın rakamını tutar (gelir artı, giderler eksi; verilen sırayla).
 */
export function profitGroups(o: Sides & { fixedItems: BreakdownRow[]; month: string }, dil: Dil = "tr"): BreakdownGroup[] {
  const soz = analizMetin(dil);
  const { pct, tl } = bicim(dil);
  const { b, s, dirty } = o;
  const was = (v: number) => (dirty ? soz.suAnIc(tl(v)) : undefined);
  // Sabit gider kalemleri şu anki ayın tutarıyla (senaryo onları değiştirmez), en büyüğü önce; değişim ayrı kalem
  const fixed = withRemainder(
    [...o.fixedItems].sort((x, y) => y.amount - x.amount || byName(x, y)).map((r) => ({ ...r, amount: -r.amount })),
    -b.fixed,
    soz.diger,
    "fixed:other",
  );
  // laffogato.net online brüt kârı: Genel bakış'taki net kârın parçası; kaydırıcılar değiştirmez
  const online: BreakdownRow[] = s.online
    ? [{ key: "online", label: soz.laffogatoNetOnlineBrut, sub: soz.receteyeGoreSenaryoDegistirmez, amount: s.online, href: pnlHref(o.month) }]
    : [];
  return [
    {
      key: "brut",
      label: soz.brutKar,
      rows: [
        {
          key: "net",
          label: soz.netSatisKdvHaric,
          sub: join(soz.ciroKdvDahil(tl(s.revenue)), was(b.net)),
          amount: s.net,
          href: `/panel/satislar?ay=${o.month}`,
        },
        { key: "material", label: soz.malzemeAmbalaj, sub: join(soz.recetelereGore, was(b.material)), amount: -s.material },
        { key: "commission", label: soz.posKomisyonu, ...(dirty ? { sub: was(b.commission) } : {}), amount: -s.commission },
      ],
    },
    ...(online.length ? [{ key: "online", label: soz.onlineSatis, rows: online }] : []),
    {
      key: "indirim",
      label: soz.indirimler,
      rows: [{ key: "discounts", label: soz.yoneticiIndirimleriKdvHaric, ...(dirty ? { sub: was(b.discountsNet) } : {}), amount: -s.discountsNet }],
    },
    {
      key: "sabit",
      label: soz.sabitGiderler,
      // Aylık değişimin tabanın dönemine düşen payı (yarım listede yarısı; applyScenario)
      rows: [
        ...fixed,
        ...(o.extraFixed
          ? [
              {
                key: "extra",
                label: soz.senaryoSabitGiderDegisimi,
                ...(b.period ? { sub: soz.aylikPayi(signedTl(o.extraFixed, dil), b.period, pct(b.fixedShare, 0)) } : {}),
                amount: -o.extraFixed * b.fixedShare,
              },
            ]
          : []),
      ],
    },
  ];
}

/** Olağan bir ayda günlük başabaş: sabit giderler ÷ brüt kâr oranı ÷ açık gün (girdiler ve ara sonuç) */
export function breakEvenGroups(o: Sides & { acikGun: number; breakEvenItems?: BreakdownRow[] }, dil: Dil = "tr"): BreakdownGroup[] {
  const soz = analizMetin(dil);
  const { tl } = bicim(dil);
  const { s } = o;
  const monthly = s.grossRatio > 0 ? s.toCover / s.grossRatio : null;
  // Sabit giderler kalem kalem (şu anki ay; senaryodaki değişim ayrı kalem): Genel bakış'taki başabaş dökümüyle aynı kalemler
  const items: BreakdownGroup[] = o.breakEvenItems?.length
    ? [
        {
          key: "sabit",
          label: soz.aylikSabitGiderler,
          rows: [...o.breakEvenItems, ...(o.extraFixed ? [{ key: "extra", label: soz.senaryoSabitGiderDegisimi, amount: o.extraFixed }] : [])],
        },
      ]
    : [];
  return [
    ...items,
    {
      key: "hesap",
      ...(items.length ? { label: soz.hesap, noSubtotal: true } : {}),
      rows: [
        ...fixedRows(o, dil),
        ratioRow(o, dil),
        info("monthly", basabasMetin(dil).olaganBirAydaBasabas, monthly, tl(monthly), monthly === null ? soz.brutKarOraniSifir : s.onlineCover ? soz.kasaninKarsilayacagiBrutKar : soz.sabitGiderlerBrutKar),
        daysRow(o.acikGun, dil),
      ],
    },
  ];
}

/** Hedef kâr için günlük ciro: (sabit giderler + hedef kâr) ÷ brüt kâr oranı ÷ açık gün */
export function targetGroups(o: Sides & { acikGun: number; target: number; targetValid: boolean }, dil: Dil = "tr"): BreakdownGroup[] {
  const soz = analizMetin(dil);
  const { tl } = bicim(dil);
  const { s, target } = o;
  const need = s.toCover + target;
  const monthly = s.grossRatio > 0 ? need / s.grossRatio : null;
  return [
    {
      key: "hesap",
      rows: [
        ...fixedRows(o, dil),
        o.targetValid
          ? info("target", soz.hedefAylikKar, target, tl(target))
          : info("target", soz.hedefAylikKar, target, tl(target), soz.sayiOkunamadiSayildi, "warn"),
        info("need", soz.karsilanacakToplam, need, tl(need), s.onlineCover ? soz.kasaninKarsilayacagiHedefKar : soz.sabitGiderlerHedefKar),
        ratioRow(o, dil),
        info("monthly", soz.gerekenAylikCiro, monthly, tl(monthly), monthly === null ? soz.brutKarOraniSifir : soz.karsilanacakToplamBrutKar),
        daysRow(o.acikGun, dil),
      ],
    },
  ];
}

/**
 * Zarar etmemek için: şu anki ayın rakamları, gereken ortalama zamın ve satış artışının hesabı. Kaydırıcılardan
 * bağımsız (şu anki ay); toplam satırı yok, iki yol ayrı ayrı.
 */
export function breakEvenNeedGroups(b: ScenarioSide, dil: Dil = "tr"): BreakdownGroup[] {
  const soz = analizMetin(dil);
  const { pct, tl } = bicim(dil);
  const n = breakEvenNeeds(b);
  const amt = (key: string, label: string, v: number, sub?: string, tone?: BreakdownRow["tone"]) => info(key, label, v, tl(v), sub, tone);
  return [
    {
      key: "simdi",
      label: soz.suAnkiAyKdv,
      noSubtotal: true,
      rows: [
        amt("net", soz.netSatis, b.net),
        amt("material", soz.malzemeAmbalaj, b.material),
        amt("commission", soz.posKomisyonu, b.commission),
        amt("discounts", soz.yoneticiIndirimleri, b.discountsNet),
        amt("fixed", soz.sabitGiderler, b.fixed, soz.buAyinTutarlariGenel),
        ...(b.online ? [amt("online", soz.laffogatoNetOnlineBrut, b.online, soz.sabitGiderinBirKismini)] : []),
        amt("profit", soz.netKarZarar, b.profit, undefined, b.profit < 0 ? "bad" : "good"),
      ],
    },
    {
      key: "zam",
      label: soz.ortalamaZam,
      display: pct(n.price, 1),
      note:
        n.price === null
          ? soz.zamlaBuyuyenGelirSifir
          : soz.gerekenZamKarsilanacakGider +
            (n.price < 0 ? soz.eksiCiktiSuAn : ""),
      rows: [
        amt("priceBase", soz.zamlaBuyuyenGelir, n.priceBase, soz.netSatisPosKomisyonu),
        amt("cover", soz.karsilanacakGider, n.cover, b.online ? soz.malzemeSabitGiderlerOnline : soz.malzemeSabitGiderlerZamla),
      ],
    },
    {
      key: "satis",
      label: soz.yaDaSatisArtisi,
      display: pct(n.volume, 0),
      note:
        n.volume === null
          ? soz.satistanKalanKatkiSifir
          : soz.gerekenArtisSabitGiderler(b.online ? soz.onlineBrutKar : "") + (n.volume < 0 ? soz.eksiCiktiSatislarBu : ""),
      rows: [
        amt("contribution", soz.satistanKalanKatki, n.contribution, soz.netSatisMalzemePos),
        amt("fixed", b.online ? soz.sabitGiderlerOnlineBrut : soz.sabitGiderler, n.fixedNet, soz.satislaDegismez),
      ],
    },
  ];
}
