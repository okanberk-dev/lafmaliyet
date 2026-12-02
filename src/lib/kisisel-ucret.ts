/*
 * Asistanın sesli ve yazılı kanalının (ElevenLabs ajanı, src/server/asistan-ses; docs/ASISTAN-SES.md › Kişisel ücret)
 * DAR ÇIKTILARI. Sahibin kararı (EL1 planı §12 karar 3, 4 ve 6; plan §3.6): kişi başı ücret verisi ElevenLabs'e ve LLM'ine
 * gitmez; ödeme, tedarikçi ve ayrıntılı mali analiz Claude Panel asistanında ve ekranda kalır. İlk sürüm dar: odemeler ve
 * tedarikci_ozeti bu kanalda hiç yok (src/server/asistan-ses/matris.ts › PANELDE_KALAN); kalan araçlarda:
 *
 * - Bugün (sesGunOlgulari, sesOdemeSatiri): Ödemeler satırı yalnız sayı ("Bugün N ödeme var; ayrıntı panelde"; başlık,
 *   tutar ve vade yok); kasa raporu notu, kapalı gün bildiriminin ret notu, kontrol listesi sorunlarının yazılan metni ve
 *   kasadan çıkan paranın açıklaması ve tutarı yok.
 * - Ay özeti (sesAyOzeti): yalnız ciro, mal maliyeti (tutar ve oran), toplam gider, kâr ve marj; süren ayda tek sayı ay
 *   sonu kâr tahmini.
 * - Bekleyen işler (sesBekleyenIsler): kişinin hatırlatıcıları yalnız sayı ve saat (başlık yok); zil yalnız başlık başlık sayı.
 *
 * Bütün araç yanıtlarının ortak süzgeci (kullanıcının yazdığı serbest metin alanları ve kasa çıkışı tutarları) yanıt
 * biçimleyicide: src/server/asistan-ses/bicim.ts › sesVerisi. Yalnız bu kanal kullanır: Claude bağlantısı (MCP) ve panel
 * asistanı bu modülü çağırmaz, çıktıları aynen kalır. Saf; tests/asistan-kisisel-ucret.test.ts.
 */

import type { DayFacts, DayTask } from "../app/panel/bugun/logic";
import type { ChecklistLite } from "./checklists";
import { num } from "./format";
import type { MonthSummary } from "./mcp/answers/month";
import { pctNum } from "./mcp/answers/common";
import type { UpcomingItem } from "./reminders";

export const AY_OZETI_NOTU =
  "Bu kanalda yalnız ciro, mal maliyeti, toplam gider, kâr ve marj (süren ayda ay sonu kâr tahmini) verilir; gider kırılımı panelde Gelir-gider'de ve Panel asistanında.";

/** Kasadan faturalı alımların özeti yerine (açıklama ve tutar bu kanalda yok) */
export const KASA_CIKIS_OZETI = "ayrıntı panelde";

// ---------------------------------------------------------------- Bugün

type CashLite = NonNullable<NonNullable<DayFacts["cash"]>["today"]>;
type Closed = NonNullable<NonNullable<DayFacts["closed"]>["yesterday"]>;

const notsuzKasa = (r: CashLite | null): CashLite | null => (r ? { ...r, note: null } : r);
const notsuzKapali = <T extends Closed | null | undefined>(c: T): T => (c ? { ...c, note: null } : c);

/** Kontrol listesi sorunu: maddenin adı kalır, yazılan metin ve not düşer */
function adsizListe(l: ChecklistLite): ChecklistLite {
  if (!l.run) return l;
  return { ...l, run: { ...l.run, issues: l.run.issues.map((x) => ({ ...x, text: `${x.label}: ${x.open ? "sorun bildirildi" : "giderildi"}`, note: null })) } };
}

/**
 * Bugün'ün olguları bu kanalda: kasa raporlarının (tek kasa ve "Tümü"de şube kasaları) notu, kapalı gün bildiriminin ret
 * notu, kontrol listesi sorunlarının yazılan metni ve kasadan faturalı alımların özeti (açıklama ve tutar) düşer. Gerisi aynen
 */
export function sesGunOlgulari(f: DayFacts): DayFacts {
  const cash = f.cash
    ? {
        ...f.cash,
        today: notsuzKasa(f.cash.today),
        yesterday: notsuzKasa(f.cash.yesterday),
        ...(f.cash.tills ? { tills: f.cash.tills.map((t) => ({ ...t, today: notsuzKasa(t.today), yesterday: notsuzKasa(t.yesterday), closed: notsuzKapali(t.closed) })) } : {}),
      }
    : f.cash;
  const liste = (c: DayFacts["checklists"]) => (c ? { ...c, lists: c.lists.map(adsizListe) } : c);
  const cashOuts = f.invoices?.cashOuts;
  return {
    ...f,
    cash,
    ...(f.closed ? { closed: { ...f.closed, yesterday: notsuzKapali(f.closed.yesterday) } } : {}),
    ...(f.checklists !== undefined ? { checklists: liste(f.checklists) } : {}),
    ...(f.checklistsYesterday !== undefined ? { checklistsYesterday: liste(f.checklistsYesterday) } : {}),
    ...(f.invoices && cashOuts ? { invoices: { ...f.invoices, cashOuts: { ...cashOuts, summary: KASA_CIKIS_OZETI } } } : {}),
  };
}

/**
 * Bugün'ün Ödemeler satırı bu kanalda yalnız sayı: "Bugün 2 ödeme var, 1 ödeme gecikti; ayrıntı panelde." Başlık, tutar,
 * vade ve işletme geneli notu yok. Liste okunamadıysa ya da satır Ödemeler değilse aynen
 */
export function sesOdemeSatiri(t: DayTask, items: readonly Pick<UpcomingItem, "status">[] | null | undefined): DayTask {
  if (t.key !== "odeme" || !items) return t;
  const bugun = items.filter((i) => i.status === "today").length;
  const gecikti = items.filter((i) => i.status === "overdue").length;
  return { ...t, detail: `Bugün ${num(bugun)} ödeme var${gecikti ? `, ${num(gecikti)} ödeme gecikti` : ""}; ayrıntı panelde.` };
}

// ---------------------------------------------------------------- Ay özeti

export interface SesAyOzeti {
  ay: string;
  ayAdi: string;
  durum: MonthSummary["durum"];
  /** KDV hariç toplam ciro (kasa + online); POS cirosu girilmemişse null */
  ciroKdvHaric: number | null;
  malMaliyeti: number | null;
  malMaliyetiOraniYuzde: number | null;
  toplamGider: number | null;
  kar: number | null;
  karMarjiYuzde: number | null;
  /** Yalnız süren ay: ay sonu kâr tahmini (orta; 100 ₺'ye yuvarlı); erken ya da hesaplanamazsa null */
  aySonuTahminiKar?: number | null;
  not: string;
  panelAdresi: string;
}

/** Ay özeti bu kanalda: izinli alanlar dışında hiçbir şey (kırılım, hesap satırı, tahmin notu yok) */
export function sesAyOzeti(o: MonthSummary): SesAyOzeti {
  const g = o.gerceklesen;
  const ciro = g?.toplamCiroKdvHaric ?? null;
  return {
    ay: o.ay,
    ayAdi: o.ayAdi,
    durum: o.durum,
    ciroKdvHaric: ciro,
    malMaliyeti: g ? g.malMaliyeti : null,
    malMaliyetiOraniYuzde: g && ciro ? pctNum(g.malMaliyeti / ciro) : null,
    toplamGider: g ? g.toplamGider : null,
    kar: g?.kar ?? null,
    karMarjiYuzde: g?.karMarjiYuzde ?? null,
    ...(o.durum === "suruyor" ? { aySonuTahminiKar: o.tahmin?.aySonuKar?.orta ?? null } : {}),
    not: AY_OZETI_NOTU,
    panelAdresi: o.gelirGiderAdresi,
  };
}

// ---------------------------------------------------------------- Bekleyen işler

/** bekleyen_isler'in çıktısı (src/server/ai/assistant/read-tools.ts) */
interface BekleyenIsler {
  basliklar: { baslik: string; satirlar: readonly unknown[] }[];
  hatirlaticilarim: { gun: string; saat: string | null }[];
}

/** Bekleyen işler bu kanalda: zil başlık başlık sayı, kişinin hatırlatıcıları sayı ve saat (başlık yok) */
export function sesBekleyenIsler(out: BekleyenIsler, today: string) {
  const r = out.hatirlaticilarim;
  return {
    zil: out.basliklar.map((b) => ({ baslik: b.baslik, adet: b.satirlar.length })),
    hatirlaticilarim: {
      adet: r.length,
      gecikmis: r.filter((x) => x.gun < today).length,
      bugun: r.filter((x) => x.gun >= today).length,
      saatler: r.flatMap((x) => (x.saat ? [x.saat] : [])).sort(),
    },
  };
}
