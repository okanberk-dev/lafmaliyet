/*
 * zayi_ikram aracının yanıtı (saf; tests/claude-isletme.test.ts). Zayi & ikram ekranının iki görünümü: ayın özeti (motorun
 * wasteSummary'si ve sayfanın kalem listesi, src/lib/zayi-ozet.ts) ve bir günün kayıtları (panelinkiler ve AsilPOS'un
 * satırları). Neden, not, iptal açıklaması ve kişiler (kaydeden, ödenmezin kişisi) burada hiç okunmaz.
 */

import { panelWasteCounts, type AsilposIkramLine } from "../../asilpos/ikram";
import { ESKI_KASA } from "../../asilpos/kasa-adi";
import { monthSource } from "../../asilpos/switch";
import type { Model } from "../../calc/engine";
import type { ParaBicimi } from "../../format";
import { tillDayKey } from "../../pos/tills";
import { yabanciParada } from "../../yabanci-rapor";
import { zayiKalemleri, type ZayiKaydi } from "../../zayi-ozet";
import { cleanName, monthLabel, num, panelUrl, r2 } from "./common";

interface ZayiContext {
  base: string;
  para: ParaBicimi;
  /** Kalemler maliyete değil kayıt sayısına göre seçilir (şubelerle sınırlı yönetici: maliyeti ona verilmez) */
  kayitSirasi?: boolean;
}

const ADSIZ = { zayi: "AsilPOS zayisi", ikram: "AsilPOS ikramı" };
const ZAYI_KAYNAK = "Panelin zayi ve ikram kayıtları; AsilPOS'a geçilen günden itibaren ürün ikramı ve kasada yazılan zayi AsilPOS'un gün sonundan";
const NEDEN_YOK = "Kaydın nedeni ve kimin girdiği burada yok: Zayi & ikram ekranında.";
/** Ayın kasası, kasanın ödenmez tutarı için: geçiş ayında iki kasa birden */
const KASA = { modpos: ESKI_KASA, gecis: `${ESKI_KASA} ve AsilPOS`, asilpos: "AsilPOS" } as const;

const uyariAlani = (uyarilar: string[]) => (uyarilar.length ? { uyarilar } : {});

/** Zayi & ikram'ın ay özeti ("Tümü"de seçimin tamamı); `entries` ayın bütün panel kayıtları */
export function zayiAyi(model: Model, entries: readonly ZayiKaydi[], args: { ay: string; limit: number }, ctx: ZayiContext) {
  const yabanci = yabanciParada(ctx.para.birim);
  const sum = model.wasteSummary(args.ay);
  const maliyetli = zayiKalemleri(model, entries, args.ay, { yabanci, adsiz: ADSIZ });
  const kalemler = ctx.kayitSirasi ? [...maliyetli].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr")) : maliyetli;
  const gosterilen = kalemler.slice(0, args.limit);
  const uyarilar: string[] = [];
  if (kalemler.length > gosterilen.length) uyarilar.push(`${num(kalemler.length - gosterilen.length)} kalem daha var (${yabanci || ctx.kayitSirasi ? "en çok kaydı olan" : "en pahalı"} ${num(gosterilen.length)} kalem gösterildi); toplamlar hepsinin.`);
  if (sum.notCounted) uyarilar.push(`AsilPOS'un gün sonu gelen günlerde panele girilmiş ${num(sum.notCounted)} ürün ikramı sayılmadı (AsilPOS'unki sayılır).`);
  if (yabanci) uyarilar.push("Malzeme maliyeti Türk lirası reçetelerle hesaplandığı için bu şubede verilmez; kalemler kayıt sayısıyla sıralı.");
  const off = model.monthInfo.get(args.ay)?.offRevenue ?? 0;
  return {
    ay: args.ay,
    ayAdi: monthLabel(args.ay),
    paraBirimi: ctx.para.kod,
    zayi: { kayit: sum.zayi.count, asilpostan: sum.zayi.asilpos, ...(yabanci ? {} : { malzemeMaliyeti: r2(sum.zayi.cost) }) },
    ikram: { kayit: sum.ikram.count, asilpostan: sum.ikram.asilpos, ...(yabanci ? {} : { malzemeMaliyeti: r2(sum.ikram.cost), menuDegeri: r2(sum.ikram.menuValue) }) },
    kasaninOdenmezTutari: { tutar: off ? r2(off) : null, kasa: KASA[monthSource(args.ay, model.ds.settings.asilposGecisGunu ?? null)] },
    sayilmayanUrunIkrami: sum.notCounted,
    kalemler: gosterilen.map((k) => ({
      tur: k.kind,
      ad: cleanName(k.name),
      miktar: r2(k.qty),
      birim: k.unit,
      kayit: k.count,
      ...(yabanci ? {} : { malzemeMaliyeti: r2(k.cost) }),
      ...(k.asilpos ? { asilpostan: true } : {}),
    })),
    kaynak: `${ZAYI_KAYNAK}. Malzeme maliyeti KDV hariç ve bugünkü fiyatlarla, menü değeri KDV dahil. Gelir-gider'e ayrıca gider yazılmaz (sayım farkının içindedir). ${NEDEN_YOK}`,
    panelAdresi: panelUrl(ctx.base, `/panel/zayi?ay=${args.ay}`),
    ...uyariAlani(uyarilar),
  };
}

/** Günün AsilPOS satırları (loadDayAsilposIkram'ın gerekenleri) */
interface GunAsilposu {
  received: boolean;
  offRevenue: number | null;
  lines: readonly (Pick<AsilposIkramLine, "kind" | "productId" | "isService" | "qty" | "menuValue" | "iptal"> & { name: string })[];
  unprepared: readonly { listValue: number }[] | null;
}

export interface ZayiKasasi {
  id: string;
  ad: string;
  /** null: gün o şubenin AsilPOS günü değil */
  asilpos: GunAsilposu | null;
  /** Z'nin ödenmez tutarı ile listenin karşılaştırması (asilposIkramCheck); fark yoksa ya da karşılaştırılamazsa null */
  denetim: string | null;
}

/** Bir günün zayi ve ikramı: panelin kayıtları ve şube şube AsilPOS'un satırları */
export function zayiGunu(entries: readonly ZayiKaydi[], butunKasalar: readonly ZayiKasasi[], args: { gun: string; tumu: boolean; limit: number; subeAdi?: (id: string) => string }, ctx: ZayiContext) {
  const kasalar = butunKasalar.map((k) => ({ ...k, ad: cleanName(k.ad, 60) }));
  const adOf = (id: string) => kasalar.find((k) => k.id === id)?.ad ?? args.subeAdi?.(id) ?? "kapalı şube";
  const sube = (ad: string) => (args.tumu ? { sube: ad } : {});
  const gelen = new Set(kasalar.filter((k) => k.asilpos?.received).map((k) => tillDayKey(k.id, args.gun)));
  const gosterilen = entries.slice(0, args.limit);
  const uyarilar: string[] = [];
  if (entries.length > gosterilen.length) uyarilar.push(`${num(entries.length - gosterilen.length)} kayıt daha var; Zayi & ikram ekranında hepsi görünür.`);
  if (entries.some((e) => !panelWasteCounts(e, gelen))) uyarilar.push("`sayilmaz` işaretli ürün ikramı sayılmaz: o gün AsilPOS'un ikramı sayılır.");
  // Ekranın gün görünümü "Tümü"de AsilPOS günü olan ilk kasanın satırlarını gösterir (KALANLAR.md): fark söylenir
  if (args.tumu && kasalar.filter((k) => k.asilpos).length > 1) uyarilar.push("Burada bütün şubelerin AsilPOS satırları var; Zayi & ikram ekranı Tümü seçiliyken yalnız bir kasanınkini gösterir, ötekiler için ekranda şube seçilir.");
  const asilpos = kasalar.flatMap((k) => {
    if (!k.asilpos) return [];
    const { received, offRevenue, lines, unprepared } = k.asilpos;
    if (!received) uyarilar.push(`${args.tumu ? `${k.ad}: ` : ""}AsilPOS'un gün sonu ${args.gun} için henüz gelmedi; ikram ve zayi satırları gün sonuyla gelir.`);
    const satirlar = lines.slice(0, args.limit);
    if (lines.length > satirlar.length) uyarilar.push(`${args.tumu ? `${k.ad}: ` : ""}AsilPOS'ta ${num(lines.length - satirlar.length)} satır daha var.`);
    return [
      {
        ...sube(k.ad),
        gunSonuGeldi: received,
        satirlar: satirlar.map((l) => ({
          tur: l.kind,
          ad: cleanName(l.name),
          adet: l.qty,
          menuDegeri: r2(l.menuValue),
          ...(l.iptal ? { iptalden: true } : {}),
          ...(l.productId === null && !l.isService ? { urunEslesmedi: true } : {}),
        })),
        ...(received && offRevenue !== null ? { odenmezToplami: r2(offRevenue) } : {}),
        ...(received && unprepared?.length ? { hazirlanmamisIptal: { adet: unprepared.length, listeDegeri: r2(unprepared.reduce((a, l) => a + l.listValue, 0)) } } : {}),
        ...(received && offRevenue !== null ? { zKarsilastirma: k.denetim ? k.denetim.replace(/\u00a0/g, " ") : "Z'deki ödenmez tutarı ile ikram listesi tutuyor." } : {}),
      },
    ];
  });
  return {
    gun: args.gun,
    paraBirimi: ctx.para.kod,
    kayitlar: gosterilen.map((e) => ({
      ...sube(cleanName(adOf(e.branchId), 60)),
      tur: e.kind,
      ad: cleanName(e.name),
      miktar: r2(e.qty),
      birim: e.unit,
      ...(panelWasteCounts(e, gelen) ? {} : { sayilmaz: true }),
    })),
    asilpos,
    kaynak: `${ZAYI_KAYNAK}. Menü değeri KDV dahil. ${NEDEN_YOK}`,
    panelAdresi: panelUrl(ctx.base, `/panel/zayi?gun=${args.gun}`),
    ...uyariAlani(uyarilar),
  };
}
