// Raporların ekrandaki rakamlarından dosyanın tabloları (docs/RAPORLAR.md › Dışa aktarma). Girdi ekranın yükleyicisinin
// döndürdüğü verinin kendisidir: burada ikinci hesap yoktur. Ekranın "—" yazdığı yerde hücre boş, söz yazdığı yerde ("ciro
// yok", "gelmiyor") o sözdür; notlar ekranın notlarıdır (src/app/panel/raporlar/ortak.ts). Saf.

import { magazaKacakNotu, magazaKacakOzeti, type KacakOzetSatiri } from "@/app/panel/raporlar/kacak/magaza-notlari";
import { kayipMetin } from "@/app/panel/raporlar/kayip/kayip-metin";
import { asilposGelmeyenler, donemBasligi, eksikUcretNotu, iscilikFarkNotu, iscilikSatirNotu, kacakNotlari, kayipNotlari, kayipSubeAdi, zayiBolumuVar } from "@/app/panel/raporlar/ortak";
import { raporlarMetin } from "@/app/panel/raporlar/raporlar-metin";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi } from "@/lib/dil/birim";
import { cozHata } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { dayLabel, LABOR_METHOD, LABOR_METHOD_NO_WAGES, weekLabel } from "@/lib/iscilik";
import { iscilikMetin } from "@/lib/iscilik-metin";
import type { LeakReport } from "@/lib/kacak";
import { kayipOlcusu, MIN_DAYS, type LossMetric } from "@/lib/kayip-onleme";
import type { MagazaKacakRaporu } from "@/lib/perakende/kacak";
import { kacakMetin } from "@/lib/perakende/kacak-metin";
import { ALT_BIRIM, skuGosterimi } from "@/lib/perakende/katalog";
import { raporDosyaMetin } from "@/lib/rapor-dosya-metin";
import type { IscilikGorunumu } from "@/lib/rapor-suzgec";
import { karsilastirmaSatiri, type CompareFormat } from "@/lib/sube-karsilastirma";
import type { LaborReport } from "@/server/data/iscilik";
import type { LossData } from "@/server/data/kayip-onleme";
import type { BranchCompareData } from "@/server/data/sube-karsilastirma";

import type { HucreTuru, RaporDosyasi, RaporHucresi, RaporTablosu } from "./kitap";

const dolu = (x: (string | null | undefined | false)[]): string[] => x.filter((s): s is string => !!s);
const notu = (n: { baslik: string; metin: string } | null) => n && `${n.baslik}: ${n.metin}`;

/** `toplamdaYok`: "Tümü"nün dışında kalan şubelerin satırı (yoksa null); her raporda başlığın altında */
export function karsilastirmaDosyasi(data: BranchCompareData, toplamdaYok: string | null, dil: Dil): RaporDosyasi {
  const soz = raporlarMetin(dil);
  const d = raporDosyaMetin(dil);
  const tur: Record<CompareFormat, HucreTuru> = { tl: "para", pct: "oran", int: "miktar" };
  return {
    baslik: soz.subeKarsilastirma,
    ustSatirlar: dolu([toplamdaYok, data.months.includes(data.current) && soz.suruyorRakamlariBuguneKadar(bicim(dil).monthLabel(data.current)), d.bosHucre]),
    sayfalar: [
      {
        ad: d.sayfa.aylar,
        tablolar: data.periods.map((p) => ({
          baslik: donemBasligi(p, data, dil),
          aciklama: p.key === "toplam" ? soz.ayinToplamiOranlarToplamlarin(data.months.length) : undefined,
          sutunlar: [{ ad: soz.satir, tur: "metin" }, ...data.branches.map((b) => ({ ad: b.name, tur: "para" as const }))],
          satirlar: p.rows.map((r) => ({ hucreler: [karsilastirmaSatiri(r.def.key, dil).ad, ...r.cells.map((c) => c.value)], tur: tur[r.def.format] })),
        })),
      },
    ],
  };
}

/** `suren`: ay bitmedi. Müdürün verisinde işçiliğin tutarı ve günler yoktur (loadLaborReport): sütun da yazılmaz */
export function iscilikDosyasi(data: LaborReport, gorunum: IscilikGorunumu, suren: boolean, toplamdaYok: string | null, dil: Dil): RaporDosyasi {
  const soz = iscilikMetin(dil);
  const d = raporDosyaMetin(dil);
  const { monthLabel } = bicim(dil);
  const gun = gorunum === "gun" && data.wages;
  const liste = data.total ? [...data.branches, { ...data.total, name: soz.subelerinToplami }] : data.branches;
  const tutarlar = [{ ad: soz.ciroKdvHaric, tur: "para" as const }, ...(data.wages ? [{ ad: soz.iscilik, tur: "para" as const }] : []), { ad: soz.iscilikCiro, tur: "oran" as const }];
  // Tutarı görmeyende ciro ve oran ekrandaki yuvarlamayla yazılır (tam lira, binde bir): dosya ekrandan ayrıntılı olmaz
  const hucreler = (r: { revenue: number | null; labor: number | null; ratio: number | null }, ciroYok: string): RaporHucresi[] =>
    data.wages
      ? [r.revenue ?? ciroYok, r.labor, r.ratio]
      : [r.revenue === null ? ciroYok : Math.round(r.revenue), r.ratio === null ? null : Math.round(r.ratio * 1000) / 1000];
  return {
    baslik: soz.iscilikCiro,
    ustSatirlar: dolu([toplamdaYok, soz.yontem(cozHata(data.wages ? LABOR_METHOD : LABOR_METHOD_NO_WAGES, dil)), notu(eksikUcretNotu(data, dil)), d.bosHucre]),
    sayfalar: [
      {
        ad: d.sayfa.ay,
        tablolar: [
          {
            baslik: `${monthLabel(data.month)}${suren ? soz.buguneKadar : ""}`,
            aciklama: data.wages ? soz.gelirGiderInAyi : soz.ayinCirosuBilinenGunleri,
            sutunlar: [{ ad: soz.sube, tur: "metin" }, ...tutarlar],
            satirlar: liste.map((b) => ({ hucreler: [b.name, ...hucreler(b.month, soz.ciroYok)] })),
          },
        ],
      },
      {
        ad: gun ? d.sayfa.gunler : d.sayfa.haftalar,
        tablolar: liste.map((b): RaporTablosu => {
          const rows = gun ? b.days : b.weeks;
          return {
            baslik: b.name,
            aciklama: gun ? soz.gunGun(monthLabel(data.month)) : soz.pazartesidenPazaraIlkVe,
            sutunlar: [{ ad: gun ? soz.gun : soz.hafta, tur: "metin" }, ...tutarlar, { ad: soz.not, tur: "metin" }],
            satirlar: rows.map((r) => ({ hucreler: [gun ? dayLabel(r.from, dil) : weekLabel(r.from, r.to, dil), ...hucreler(r, soz.veriYok), iscilikSatirNotu(r, dil)] })),
            toplam: gun && rows.length && b.daysLabor !== null ? [soz.gunlerinToplami, rows.reduce((a, r) => a + (r.revenue ?? 0), 0), b.daysLabor, null, null] : undefined,
            notlar: dolu([iscilikFarkNotu(b, dil)]),
          };
        }),
      },
    ],
  };
}

/** Kafenin Kaçak raporu: ekrandaki "Bütün kalemler" tablosu, dökümün sayıları ayrı sütunda (miktarlar sayım biriminde) */
export function kacakDosyasi(r: LeakReport, subeAdi: string, toplamdaYok: string | null, dil: Dil): RaporDosyasi {
  const soz = raporlarMetin(dil);
  const d = raporDosyaMetin(dil);
  const { monthLabel, num } = bicim(dil);
  return {
    baslik: soz.kacakRaporu,
    ustSatirlar: dolu([toplamdaYok, soz.sonuSayimiAyinSon(subeAdi, monthLabel(r.month)), notu(kacakNotlari(r, dil)), d.bosHucre]),
    sayfalar: [
      {
        ad: d.sayfa.ozet,
        tablolar: [
          {
            sutunlar: [{ ad: d.toplam, tur: "metin" }, { ad: soz.tl, tur: "para" }, { ad: d.aciklama, tur: "metin" }],
            satirlar: [
              { hucreler: [soz.kacakEksikCikan, sifir(-r.leakTotal), soz.kalem(num(r.lines.filter((l) => (l.value ?? 0) < 0).length))] },
              { hucreler: [soz.fazlaCikan, r.surplusTotal, soz.coguKezIsaretlenmemisFatura] },
              { hucreler: [soz.netFark, r.net, soz.kalemKarsilastirildi(num(r.lines.length))] },
            ],
          },
        ],
      },
      {
        ad: d.sayfa.kalemler,
        tablolar: [
          {
            baslik: soz.butunKalemler(num(r.lines.length)),
            sutunlar: [
              { ad: soz.kalem2, tur: "metin" },
              { ad: d.birim, tur: "metin" },
              { ad: d.baslangic, tur: "metin" },
              { ad: d.alis, tur: "miktar" },
              { ad: d.satis, tur: "miktar" },
              { ad: d.zayiIkram, tur: "miktar" },
              { ad: soz.tahmini, tur: "miktar" },
              { ad: soz.sayilan, tur: "miktar" },
              { ad: soz.fark, tur: "miktar" },
              { ad: soz.birimMaliyet, tur: "birimFiyat" },
              { ad: soz.tl, tur: "para" },
              { ad: soz.tahmineOrani, tur: "pay" },
            ],
            satirlar: r.lines.map((l) => ({
              hucreler: [
                l.name,
                birimAdi(l.unit, dil, 1),
                monthLabel(l.countMonth),
                ...[l.purchased, l.sold, l.wasted, l.expected, l.actual, l.diff].map((v) => sifir(v / l.factor)),
                l.unitCost === null ? soz.fiyatYok : l.unitCost * l.factor,
                l.value,
                l.share,
              ],
            })),
            bos: soz.buAySayilanMalzemelerin,
          },
        ],
      },
    ],
  };
}

/** Mağazanın Kaçak raporu: tutarlar alt birimde gelir, dosyaya şubenin para biriminde yazılır. Metinler mağaza ekranlarının dilinde */
export function magazaKacakDosyasi(r: MagazaKacakRaporu, subeAdi: string, dil: Dil): RaporDosyasi {
  const m = kacakMetin(dil);
  const d = raporDosyaMetin(dil);
  const b = ortakBicim(dil);
  const oz = magazaKacakOzeti(r, m, b);
  // Hesaplanamayan tutar boş hücredir (0 değil); adedi ve nedeni açıklamada
  const tutar = (v: number) => sifir(v / ALT_BIRIM);
  const ozetSatiri = (ad: string, x: KacakOzetSatiri) => ({ hucreler: [ad, x.deger === null ? null : tutar(x.deger), x.deger === null ? `${x.adetMetni}: ${x.alt}` : x.alt] });
  return {
    baslik: m.baslik,
    ustSatirlar: dolu([m.dayanak(subeAdi, b.monthLabel(r.ay), b.num(r.sayimSayisi)), notu(magazaKacakNotu(r, m, b)), d.bosHucre]),
    sayfalar: [
      {
        ad: d.sayfa.ozet,
        tablolar: [
          {
            sutunlar: [{ ad: d.toplam, tur: "metin" }, { ad: d.tutar, tur: "para" }, { ad: d.aciklama, tur: "metin" }],
            satirlar: [
              ozetSatiri(m.kacak, oz.kacak),
              ozetSatiri(m.fazla, oz.fazla),
              ozetSatiri(m.net, oz.net),
            ],
          },
        ],
      },
      {
        ad: d.sayfa.urunler,
        tablolar: [
          {
            baslik: m.hepsi(b.num(r.satirlar.length)),
            sutunlar: [
              { ad: m.sutun.urun, tur: "metin" },
              { ad: d.stokKodu, tur: "metin" },
              { ad: d.sayim, tur: "miktar" },
              { ad: d.malKabul, tur: "miktar" },
              { ad: d.satis, tur: "miktar" },
              { ad: d.stokCikisi, tur: "miktar" },
              { ad: m.sutun.beklenen, tur: "miktar" },
              { ad: m.sutun.sayilan, tur: "miktar" },
              { ad: m.sutun.fark, tur: "miktar" },
              { ad: m.sutun.maliyet, tur: "birimFiyat" },
              { ad: m.sutun.deger, tur: "para" },
              { ad: m.sutun.oran, tur: "pay" },
              { ad: d.not, tur: "metin" },
            ],
            satirlar: r.satirlar.map((l) => ({
              hucreler: [
                l.ad,
                l.sku ? skuGosterimi(l.sku) : null,
                l.sayim,
                l.hareket.malKabul,
                l.hareket.satis,
                l.hareket.cikis,
                l.beklenen,
                l.sayilan,
                l.fark,
                l.maliyet === null ? m.maliyetYok : tutar(l.maliyet),
                l.deger === null ? m.degerHesaplanamadi : tutar(l.deger),
                l.oran,
                l.sifirlandi ? m.sifirlandi : null,
              ],
            })),
            bos: m.satirYok.aciklama,
          },
        ],
      },
    ],
  };
}

const OLCULER: LossMetric[] = ["cashDiff", "iptal", "ikram", "discount"];

/** `yabanci`: şube Türk lirasıyla çalışmaz; `magaza`: perakende. İkisinde de zayi ve ikramın malzeme maliyeti yazılmaz (ekrandaki gibi) */
export function kayipDosyasi(data: LossData, o: { para: ParaBicimi; yabanci: boolean; magaza: boolean; yabanciNot: { title: string; text: string } | null }, toplamdaYok: string | null, dil: Dil): RaporDosyasi {
  const soz = kayipMetin(dil);
  const d = raporDosyaMetin(dil);
  const { tarih } = ortakBicim(dil);
  const maliyetsiz = o.yabanci || o.magaza;
  const { cash, recount, waste, days } = data.summary;
  const not = kayipNotlari(data, o.para, maliyetsiz, dil);
  const gelmeyenler = asilposGelmeyenler(data, dil);
  const kisi = [{ ad: soz.kisi, tur: "metin" as const }, { ad: soz.sube, tur: "metin" as const }];
  const kim = (r: { person: { name: string }; branchId: string }) => [r.person.name, kayipSubeAdi(data, r.branchId)];
  const gelmeyen = new Map(days.branches.map((b) => [b.branchId, new Set(b.missingMetrics)]));
  return {
    baslik: soz.kayipOnleme,
    ustSatirlar: dolu([`${tarih(data.from)} – ${tarih(data.to)} · ${data.branches.map((b) => b.name).join(", ")}`, toplamdaYok, `${gelmeyenler.baslik}: ${gelmeyenler.metin}`, o.yabanciNot && `${o.yabanciNot.title}: ${o.yabanciNot.text}`, d.bosHucre]),
    sayfalar: [
      {
        ad: d.sayfa.kasaFarki,
        tablolar: [
          {
            baslik: soz.kasaFarkiKasayiSayana,
            aciklama: soz.kasaRaporununKasayiSayan(MIN_DAYS),
            sutunlar: [
              ...kisi,
              { ad: soz.rapor, tur: "miktar" },
              { ad: soz.toplamFark, tur: "para" },
              { ad: soz.ortalama, tur: "para" },
              { ad: soz.eksikGun, tur: "miktar" },
              { ad: soz.enBuyukEksik, tur: "para" },
              { ad: soz.sapma, tur: "para" },
              { ad: d.dikkat, tur: "metin" },
            ],
            satirlar: cash.rows.map((r) => ({ hucreler: [...kim(r), r.reports, r.total, r.mean, r.shortDays, r.worst < 0 ? r.worst : null, r.deviation ?? soz.azRapor, r.flag ? soz.dikkat : null] })),
            bos: soz.buDonemdeKisisiBelli,
            notlar: dolu([not.kasa]),
          },
        ],
      },
      ...(recount.branches.length
        ? [
            {
              ad: d.sayfa.korSayim,
              tablolar: [
                {
                  baslik: `${soz.korSayim}${soz.sayimiSonradanDegistireneGore}`,
                  aciklama: soz.korSayimAcikSubede,
                  sutunlar: [
                    ...kisi,
                    { ad: soz.korSayim, tur: "miktar" as const },
                    { ad: soz.degisiklik, tur: "miktar" as const },
                    { ad: soz.degistirdigiGun, tur: "miktar" as const },
                    { ad: soz.toplamDegisiklik, tur: "para" as const },
                    { ad: soz.enBuyuk, tur: "para" as const },
                  ],
                  satirlar: recount.rows.map((r) => ({ hucreler: [...kim(r), r.locks, r.changes, r.changeDays, r.changes ? r.net : null, r.changes ? r.largest : null] })),
                  notlar: [not.korSayim],
                },
              ],
            },
          ]
        : []),
      ...(zayiBolumuVar(data, o.magaza)
        ? [
            {
              ad: o.magaza ? d.sayfa.ikramHasar : d.sayfa.zayiIkram,
              tablolar: [
                {
                  baslik: o.magaza ? soz.ikramHasarKaydiGirene : soz.zayiIkramKaydiGirene,
                  aciklama: o.magaza ? soz.paneldeGirilenIkramHasar : maliyetsiz ? soz.paneldeGirilenZayiVe : soz.paneldeGirilenZayiVeIkram,
                  sutunlar: [
                    ...kisi,
                    { ad: soz.kayit, tur: "miktar" as const },
                    ...(maliyetsiz ? [] : [{ ad: soz.zayi, tur: "para" as const }, { ad: soz.ikram, tur: "para" as const }, { ad: soz.subedekiPayi, tur: "pay" as const }]),
                  ],
                  satirlar: waste.rows.map((r) => ({ hucreler: [...kim(r), r.entries, ...(maliyetsiz ? [] : [r.zayiCost, r.ikramCost, r.share])] })),
                  bos: soz.buDonemdePaneldeZayi,
                  notlar: dolu([not.zayi]),
                },
              ],
            },
          ]
        : []),
      {
        ad: d.sayfa.calistigiGunler,
        tablolar: [
          {
            baslik: soz.calistigiGunlereGoreKisiye,
            aciklama: soz.kisininCalistigiGunlerinGunluk(MIN_DAYS, d.dikkat),
            sutunlar: [
              ...kisi,
              { ad: soz.gun, tur: "miktar" },
              ...OLCULER.flatMap((m) => [{ ad: kayipOlcusu(m, dil), tur: "para" as const }, { ad: `${kayipOlcusu(m, dil)} · ${soz.sapma}`, tur: "para" as const }]),
              { ad: d.dikkat, tur: "metin" },
            ],
            satirlar: days.rows.map((r) => ({
              hucreler: [
                ...kim(r),
                r.workedDays,
                ...OLCULER.flatMap((m): RaporHucresi[] => {
                  if (gelmeyen.get(r.branchId)?.has(m)) return [soz.gelmiyor, null];
                  const x = r.metrics[m];
                  return x.worked === null ? [null, null] : [x.worked, x.deviation ?? soz.azGun];
                }),
                // Ekranın "▲" işareti
                OLCULER.filter((m) => !gelmeyen.get(r.branchId)?.has(m) && r.metrics[m].worked !== null && r.metrics[m].flag).map((m) => kayipOlcusu(m, dil)).join(", ") || null,
              ],
            })),
            bos: soz.buDonemdeCalisaniBilinen,
            notlar: dolu([not.gunler]),
          },
        ],
      },
    ],
  };
}

/** Eksi sıfır düz sıfır yazılır */
const sifir = (v: number) => (v === 0 ? 0 : v);
