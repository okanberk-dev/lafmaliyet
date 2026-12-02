import { cleanSiteName, SITE_ITEM_NAME_MAX, siteNameKey } from "./create";
import { pushActor, pushFailureMessage, type PushFailure } from "./push";
import type { SiteMenuItem } from "./schema";

/**
 * laffogato.net'teki kalemin adını panelden değiştirmek (saf kısım; docs/SITE-MENU.md › Sitedeki ad; sitenin
 * docs/PANEL-MENU.md › "Kalemin adı"). Sahip (29 Kasım 2026): ModPOS'taki (İngilizce) adlar sitede ve uygulamada da
 * olsun; kasa (AsilPOS) adı siteden aldığı için üçü uyumlu olur. Boy adın parçası değildir ("Iced Americano"; M ve L
 * kalemin boyudur). Ad yalnız sitenin `writes.name` duyurusundan sonra gönderilir; gövde
 * `{"id","name","actor","expect":{"name"}}`: site, panelin gördüğü ad sitede değiştiyse yazmaz (409 `stale`).
 *
 * `MODPOS_NAME_LIST`: sahibin onayına sunulan eşleme listesi (ModPOS arşivi `urun-eslesme.csv`, sitenin 22 Eylül
 * Türkçeleştirme göçlerindeki eski adlar kalem kimliğiyle ve sitenin 29 Kasım menüsü; tam liste ve kaynakları
 * `lafmaliyet-ekler/urun-adlari/urun-adlari.csv`). Yalnız değişecek kalemler; ModPOS'ta da Türkçe olan adlar listede
 * yok (aynen kalır). Hiçbiri kendiliğinden uygulanmaz: Site menüsü › "ModPOS adları" önizlemesinde satır satır seçilir
 * ve düzeltilir. Düşük güvenli satır önizlemede seçili gelmez.
 */

/** Önerinin güveni: high = kalem kimlikle ya da ad ve fiyatla belli; medium = kalem belli, yazım seçimi; low = yalnız fiyat tutuyor */
export type NameConfidence = "high" | "medium" | "low";

export interface ModposName {
  id: string;
  /** Listenin hazırlandığı gün (29 Kasım 2026) sitedeki ad */
  current: string;
  /** ModPOS'taki yazım (büyük harf, boysuz) */
  modpos: string;
  /** Önerilen yazım: kelimelerin ilk harfi büyük; Türkçe adlar ve markalar olduğu gibi */
  proposed: string;
  confidence: NameConfidence;
  note?: string;
}

export const MODPOS_NAME_LIST: readonly ModposName[] = [
  { id: "mnu-0002", current: "Çilekli Matcha", modpos: "STRAWBERRY MATCHA", proposed: "Strawberry Matcha", confidence: "high" },
  { id: "mnu-0096", current: "L'Affogato Fıstıklı", modpos: "L'AFFOGATO PISTACHIO", proposed: "L'Affogato Pistachio", confidence: "high" },
  { id: "mnu-0012", current: "İspanyol Latte", modpos: "SPANISH LATTE", proposed: "Spanish Latte", confidence: "high" },
  { id: "mnu-0014", current: "Beyaz Çikolatalı Mocha", modpos: "WHITE CHOCOLATE MOCHA", proposed: "White Chocolate Mocha", confidence: "high", note: "Eski kasada önce WHITE CHOC. MOCHA (boylu), son menüde WHITE CHOCOLATE MOCHA" },
  { id: "mnu-0015", current: "Karamel Latte", modpos: "CARAMEL LATTE", proposed: "Caramel Latte", confidence: "high" },
  { id: "mnu-0016", current: "Tuzlu Karamel Latte", modpos: "SALTED CARAMEL LATTE", proposed: "Salted Caramel Latte", confidence: "high" },
  { id: "mnu-0018", current: "Balkabağı Latte", modpos: "PUMPKIN SPICE LATTE", proposed: "Pumpkin Spice Latte", confidence: "high" },
  { id: "mnu-0021", current: "Buzlu Chai", modpos: "ICED CHAI TEA LATTE", proposed: "Iced Chai Tea Latte", confidence: "medium", note: "Sitenin eski adı Chai Tea; eski kasada yalnız boylu ICED CHAI TEA LATTE (az satılmış). Fiyat eski kasada yok" },
  { id: "mnu-0022", current: "Buzlu Americano", modpos: "ICED AMERICANO", proposed: "Iced Americano", confidence: "high", note: "Eski kasada ICED AMERICANO MEDIUM / LARGE ayrı ürünlerdi; boy adda değil" },
  { id: "mnu-0023", current: "Buzlu Caffè Latte", modpos: "ICED LATTE", proposed: "Iced Latte", confidence: "medium", note: "Eski kasanın son menüsünde ICED LATTE; eskiden ICED CAFFÈ LATTE (sitenin eski adı da Iced Caffè Latte). Hangisi istenirse" },
  { id: "mnu-0024", current: "Buzlu Caffè Mocha", modpos: "ICED MOCHA", proposed: "Iced Mocha", confidence: "medium", note: "Eski kasanın son menüsünde ICED MOCHA; eskiden ICED CAFFÈ MOCHA (sitenin eski adı da Iced Caffè Mocha)" },
  { id: "mnu-0025", current: "Buzlu Beyaz Çikolatalı Mocha", modpos: "ICED WHITE CH. MOCHA", proposed: "Iced White Chocolate Mocha", confidence: "medium", note: "Eski kasa kısaltması (CH.) White Chocolate Mocha ile uyumlu olsun diye açıldı; istenirse Iced White Ch. Mocha" },
  { id: "mnu-0026", current: "Buzlu Tuzlu Karamel Latte", modpos: "ICED SALTED CARAMEL LATTE", proposed: "Iced Salted Caramel Latte", confidence: "high" },
  { id: "mnu-0027", current: "Buzlu Toffeenut Latte", modpos: "ICED TOFFEENUT LATTE", proposed: "Iced Toffeenut Latte", confidence: "high" },
  { id: "mnu-0028", current: "Buzlu Balkabağı Latte", modpos: "ICED PUMPKIN SPICE LATTE", proposed: "Iced Pumpkin Spice Latte", confidence: "high" },
  { id: "mnu-0029", current: "Buzlu İspanyol Latte", modpos: "ICED SPANISH LATTE", proposed: "Iced Spanish Latte", confidence: "high" },
  { id: "mnu-0097", current: "Karamel Biscoff Latte", modpos: "CARAMEL BISCOFF LATTE", proposed: "Caramel Biscoff Latte", confidence: "high" },
  { id: "mnu-0032", current: "Sürpriz İçecek", modpos: "SURPRISE DRINK", proposed: "Surprise Drink", confidence: "high" },
  { id: "mnu-0093", current: "L'Af Çikolata", modpos: "L'AF CHOCOLATE", proposed: "L'Af Chocolate", confidence: "high" },
  { id: "mnu-0094", current: "L'Af Muz", modpos: "L'AF BANANA", proposed: "L'Af Banana", confidence: "high" },
  { id: "mnu-0095", current: "Brezilya Limonatası", modpos: "BRAZILIAN LEMONADE", proposed: "Brazilian Lemonade", confidence: "high", note: "Eski kasada eskiden Brezilya Limonatası Large da vardı; son menüde BRAZILIAN LEMONADE" },
  { id: "mnu-0037", current: "Chai Latte", modpos: "CHAI TEA LATTE", proposed: "Chai Tea Latte", confidence: "high" },
  { id: "mnu-0038", current: "Sıcak Çikolata", modpos: "HOT CHOCOLATE", proposed: "Hot Chocolate", confidence: "high" },
  { id: "mnu-0039", current: "Beyaz Sıcak Çikolata", modpos: "WHITE HOT CHOCOLATE", proposed: "White Hot Chocolate", confidence: "high" },
  { id: "mnu-0040", current: "Karamelli Sıcak Çikolata", modpos: "CARAMEL HOT CHOCOLATE", proposed: "Caramel Hot Chocolate", confidence: "high" },
  { id: "mnu-0042", current: "Çay", modpos: "TEA", proposed: "Tea", confidence: "high", note: "Eski kasada MEDIUM TEA / LARGE TEA ayrı ürünlerdi; boy adda değil" },
  { id: "mnu-0046", current: "Karamel Frappe", modpos: "CARAMEL FRAPPE", proposed: "Caramel Frappe", confidence: "high" },
  { id: "mnu-0047", current: "Yaban Mersini", modpos: "BLUEBERRY SMOOTHIE", proposed: "Blueberry Smoothie", confidence: "high", note: "Sitenin eski adı Blueberry; eski kasanın son adı BLUEBERRY SMOOTHIE (Frozen'daki aynı meyveden ayrılsın)" },
  { id: "mnu-0048", current: "Mango", modpos: "MANGO SMOOTHIE", proposed: "Mango Smoothie", confidence: "high" },
  { id: "mnu-0049", current: "Elma", modpos: "APPLE SMOOTHIE", proposed: "Apple Smoothie", confidence: "high", note: "Sitenin eski adı Apple" },
  { id: "mnu-0083", current: "Çilek", modpos: "STRAWBERRY SMOOTHIE", proposed: "Strawberry Smoothie", confidence: "high" },
  { id: "mnu-0084", current: "Frambuaz", modpos: "RASPBERRY SMOOTHIE", proposed: "Raspberry Smoothie", confidence: "high" },
  { id: "mnu-0085", current: "Muz", modpos: "BANANA SMOOTHIE", proposed: "Banana Smoothie", confidence: "high" },
  { id: "mnu-0086", current: "Böğürtlen", modpos: "BLACKBERRY SMOOTHIE", proposed: "Blackberry Smoothie", confidence: "high" },
  { id: "mnu-0051", current: "Çilek", modpos: "STRAWBERRY FROZEN", proposed: "Strawberry Frozen", confidence: "high", note: "Sitenin eski adı Strawberry" },
  { id: "mnu-0052", current: "Frambuaz", modpos: "RASPBERRY FROZEN", proposed: "Raspberry Frozen", confidence: "high", note: "Sitenin eski adı Raspberry" },
  { id: "mnu-0053", current: "Çarkıfelek", modpos: "PASSIONFRUIT FROZEN", proposed: "Passionfruit Frozen", confidence: "high", note: "Sitenin eski adı Passionfruit" },
  { id: "mnu-0054", current: "Ananas", modpos: "PINEAPPLE FROZEN", proposed: "Pineapple Frozen", confidence: "high", note: "Sitenin eski adı Pineapple" },
  { id: "mnu-0087", current: "Böğürtlen", modpos: "BLACKBERRY FROZEN", proposed: "Blackberry Frozen", confidence: "high" },
  { id: "mnu-0088", current: "Elma", modpos: "APPLE FROZEN", proposed: "Apple Frozen", confidence: "high" },
  { id: "mnu-0089", current: "Mango", modpos: "MANGO FROZEN", proposed: "Mango Frozen", confidence: "high" },
  { id: "mnu-0090", current: "Yaban Mersini", modpos: "BLUEBERRY FROZEN", proposed: "Blueberry Frozen", confidence: "high" },
  { id: "mnu-0091", current: "Karışık Orman Meyveleri", modpos: "MIXED BERRY FROZEN", proposed: "Mixed Berry Frozen", confidence: "high" },
  { id: "mnu-0055", current: "Limonlu Soğuk Çay", modpos: "LEMON TEA", proposed: "Lemon Tea", confidence: "high" },
  { id: "mnu-0056", current: "Şeftalili Soğuk Çay", modpos: "PEACH TEA", proposed: "Peach Tea", confidence: "high" },
  { id: "mnu-0057", current: "Donostia (L'Af Özel)", modpos: "Donostia", proposed: "Donostia (L'Af Special)", confidence: "medium", note: "Eski kasada yalnız Donostia (menüden kalkmış); sitenin eski adı Donostia (L'Af Special). İstenirse Donostia" },
  { id: "mnu-0061", current: "L'Af Kahve", modpos: "LAFFO COFFEE", proposed: "L'Af Coffee", confidence: "high", note: "Eski kasada LAFFO COFFEE; L'Af yazımı sitenin öbür L'Af kalemleriyle aynı" },
  { id: "mnu-0071", current: "Cookie Aşkı (Dondurmalı)", modpos: "COOKIE PIE", proposed: "Cookie Pie", confidence: "low", note: "Yalnız fiyat tutuyor; aynı ürün olduğu belli değil. Öneri: Türkçe kalsın, eminsen Cookie Pie" },
  { id: "mnu-0076", current: "Çıtır Granola Bar (Kenya)", modpos: "CRUNCHY GRANOLA BAR", proposed: "Crunchy Granola Bar (Kenya)", confidence: "high" },
  { id: "mnu-0080", current: "Şurup", modpos: "SYRUP", proposed: "Syrup", confidence: "high", note: "Kasada ek (şurup) olarak da kullanılır; eşleşme kimlikle, ad değişince bozulmaz" },
  { id: "mnu-0081", current: "Ekstra Shot", modpos: "EXTRA SHOT", proposed: "Extra Shot", confidence: "high", note: "Kasada ek olarak da kullanılır; eşleşme kimlikle" },
];

export const CONFIDENCE_TEXT: Record<NameConfidence, string> = { high: "Kesin", medium: "Yazımı seç", low: "Emin değil" };

/** Önizlemenin bir satırı: sitedeki şimdiki ad, ModPOS yazımı ve önerilen yeni ad */
export interface RenameRow {
  id: string;
  categoryLabel: string;
  current: string;
  modpos: string;
  proposed: string;
  confidence: NameConfidence;
  note: string | null;
  /** Önizlemede seçili gelsin mi (düşük güvenli satır seçili gelmez) */
  selected: boolean;
}

/**
 * Önizleme satırları: listenin kalemleri sitenin son listesinde (kopya) olanlar ve adı önerilenden farklı olanlar;
 * sitenin sırasıyla. Listede olup sitede bulunmayan kalemler `missing`'de; adı zaten önerilen olanlar `done`'da (sayısı).
 * Listenin hazırlandığından bu yana sitede adı başka biçimde değişmiş kalem yine önerilir (`current` sitenin şimdiki
 * adı); not bunu söyler.
 */
export function planRenames(items: readonly Pick<SiteMenuItem, "id" | "name" | "categoryLabel">[], list: readonly ModposName[] = MODPOS_NAME_LIST): { rows: RenameRow[]; done: number; missing: string[] } {
  const byId = new Map(list.map((p) => [p.id, p]));
  const rows: RenameRow[] = [];
  let done = 0;
  const seen = new Set<string>();
  for (const item of items) {
    const p = byId.get(item.id);
    if (!p) continue;
    seen.add(item.id);
    if (item.name === p.proposed) {
      done++;
      continue;
    }
    const moved = item.name !== p.current;
    rows.push({
      id: item.id,
      categoryLabel: item.categoryLabel,
      current: item.name,
      modpos: p.modpos,
      proposed: p.proposed,
      confidence: p.confidence,
      note: [moved ? `Liste hazırlanırken sitede "${p.current}" idi.` : null, p.note ?? null].filter(Boolean).join(" ") || null,
      selected: p.confidence !== "low",
    });
  }
  return { rows, done, missing: list.filter((p) => !seen.has(p.id)).map((p) => p.id) };
}

/** Yeni adın kuralı (sitenin formununki): boşluklar sadeleşir, 1–120 karakter; bozuksa açıklama, değilse null */
export function nameProblem(name: string): string | null {
  const v = cleanSiteName(name);
  if (!v) return "Ad boş olamaz";
  if (v.length > SITE_ITEM_NAME_MAX) return `Ad en çok ${SITE_ITEM_NAME_MAX} karakter olabilir`;
  return null;
}

/**
 * Uygulanacak yeni adlar içinde ya da sitenin başka bir kaleminde aynı ad (sitenin kuralı: büyük / küçük harf ve
 * boşluk farkı gözetilmez; sitede i ailesi de). Gönderilmeden önce uyarı: kalem ve çakıştığı ad. Değişmeyen kalemlerin
 * adları da sayılır (sitede durdukları için).
 */
export function nameClashes(changes: readonly { id: string; name: string }[], items: readonly Pick<SiteMenuItem, "id" | "name">[]): { id: string; name: string; with: string }[] {
  const next = new Map(items.map((i) => [i.id, i.name]));
  for (const c of changes) next.set(c.id, cleanSiteName(c.name));
  const out: { id: string; name: string; with: string }[] = [];
  for (const c of changes) {
    const key = siteNameKey(c.name);
    const other = [...next].find(([id, name]) => id !== c.id && siteNameKey(name) === key);
    if (other) out.push({ id: c.id, name: cleanSiteName(c.name), with: other[0] });
  }
  return out;
}

export interface RenameBody {
  id: string;
  name: string;
  actor: string;
  expect?: { name: string };
}

/** Gövde, sözleşmedeki sırayla (id, name, actor, expect); `expect` panelin kopyasındaki ad (bilinmiyorsa yok) */
export function buildRenameBody(input: { id: string; name: string; actor: string | null | undefined; expectName: string | null }): RenameBody {
  const body: RenameBody = { id: input.id, name: cleanSiteName(input.name), actor: pushActor(input.actor) };
  if (input.expectName !== null) body.expect = { name: input.expectName };
  return body;
}

/** Ad yazılamayınca satırın metni: sitenin ad kodları (`duplicate_name`, `stale`, 403) ve öteki hatalar */
export function renameFailureMessage(failure: PushFailure, sameName?: string | null): string {
  if (failure.kind === "http" && failure.status === 409 && failure.error === "duplicate_name") {
    return `Sitede bu adı taşıyan başka bir kalem var${sameName ? ` (${sameName})` : ""}; ad değişmedi`;
  }
  if (failure.kind === "http" && failure.status === 409 && failure.error === "stale") {
    return "Bu kalemin adı sitede bu arada değişti; ad değişmedi. Önizlemeyi yenileyip yeniden dene";
  }
  if (failure.kind === "http" && failure.status === 403) return "Site panelin ad yazmasını reddetti (anahtar); ad değişmedi";
  if (failure.kind === "http" && failure.status === 400 && failure.field === "name") return "Site adı kabul etmedi (1–120 karakter); ad değişmedi";
  return pushFailureMessage(failure, "ad değişmedi");
}

export const SITE_RENAME_UNSUPPORTED = "Sitenin bu sürümü panelden ad değiştirmeyi desteklemiyor (laffogato.net güncellenince açılır).";

/** Bir toplu uygulamanın kaydı: geri almak için eski adlar saklanır (integration_state › `menu_site_renames`) */
export interface RenameBatch {
  /** Kimlik: uygulandığı an (ISO) */
  at: string;
  by: string;
  rows: { id: string; from: string; to: string }[];
  /** Bu uygulama başka bir uygulamanın geri alınmasıysa onun anı */
  undoOf?: string | null;
  /** Geri alındıysa geri alan uygulamanın anı */
  undoneAt?: string | null;
}

/** Saklanan son uygulama sayısı */
export const RENAME_BATCH_KEEP = 10;

/**
 * Geri alma planı: uygulamanın her satırı için sitede adı hâlâ uygulananla aynıysa eski ada döner (`expect` uygulanan
 * ad); adı sonradan başka biçimde değişmişse atlanır (başkasının değişikliği geri alınmaz).
 */
export function planUndo(batch: RenameBatch, items: readonly Pick<SiteMenuItem, "id" | "name">[]): { changes: { id: string; name: string; expectName: string }[]; skipped: { id: string; now: string | null }[] } {
  const byId = new Map(items.map((i) => [i.id, i.name]));
  const changes: { id: string; name: string; expectName: string }[] = [];
  const skipped: { id: string; now: string | null }[] = [];
  for (const r of batch.rows) {
    const now = byId.get(r.id) ?? null;
    if (now === r.to) changes.push({ id: r.id, name: r.from, expectName: r.to });
    else skipped.push({ id: r.id, now });
  }
  return { changes, skipped };
}
