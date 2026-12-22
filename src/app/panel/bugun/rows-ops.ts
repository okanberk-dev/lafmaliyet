// Bugün ekranının operasyon satırları (saf; logic.ts'in satır listeleri ADMIN_ROWS / STAFF_ROWS bunları çağırır,
// docs/BUGUN.md). Operasyon grubunun dosyası (plan docs/planlar/personel-yetki.md §4.3): kasadaki fiyatlar (§2.2),
// dünün kontrol listeleri (§2.5) ve "Bugün kafede"nin Tükendi satırı (§2.1). Personelin onaylanmış mal siparişi
// taslağı satırı (§2.4) 26 Eki 2026'da mal siparişiyle birlikte kaldırıldı.
// Olguları src/server/data/today-ops.ts toplar (iki rolde); personelin olgusunda tutar ve maliyet yok.
// Testler: tests/bugun.test.ts.

import { isStarted } from "@/lib/checklists";
import { num } from "@/lib/format";
import { posMarksText, staleForText, tillPosCounts } from "@/lib/prices/pos";
import { soldOutLineText, type SoldOutFact } from "@/lib/site-menu/sold-out";

import { clip, type CafeLine, type DayFacts, type DayRow } from "./logic";

/** Operasyonun Bugün olguları (DayFacts.ops); alanları maddeleriyle gelir, hepsi isteğe bağlı */
export interface OpsDayFacts {
  /**
   * Siparişler ekranının Tükenenler kartıyla kapatılıp hâlâ geçerli kaydı olan ürünler (§2.1): adlar ve kayıtlar (kalem, kim,
   * ne zaman; `staff` personelin kapattığı), en eskisi önce. Fiyat yok
   */
  soldOut?: { names: string[]; items: SoldOutFact[] } | null;
  /**
   * Yönetici (§2.2): personelin son 48 saatte kasada işaretledikleri, kişi ve gün başına (en yeni önce; `at` o günün
   * son işareti, ISO). Geri alınanlar sayılmaz. Personelin olgusunda yok
   */
  posMarks?: { by: string; count: number; at: string }[] | null;
}

/**
 * Kasada (ModPOS) elle değiştirilecek fiyatlar (§2.2; zil ile aynı metin). Personel: Kasadaki fiyatlar listesine
 * ("Listeyi aç"). Yönetici: Fiyatlar › Kasaya işle'ye; son 48 saatte personel kasada işaretlediyse açıklamanın sonuna
 * "Ayşe dün 3 fiyatı kasada işaretledi." eklenir, bekleyen fiyat kalmadıysa satır Tamamlananlar'a düşer ve Son
 * işaretlenenler kartına götürür (işaret onaysızdır; yönetici oradan geri alır). AsilPOS gününde (geçiş gününden
 * itibaren; denetim E-39) sayıda yalnız siteye bağlı olmayan ve fiyatı AsilPOS başladıktan sonra değişen ürünler var:
 * siteye bağlınınkini AsilPOS siteden alır, satır çoğu gün hiç çıkmaz; çıkarsa yalnız yöneticide: AsilPOS'ta ürün fiyatını
 * yalnız menüyü yöneten (patron, müdür) değiştirir, kasiyer değiştiremez. Personelde satır yok. "Tümü"de birden çok
 * kasa açıkken sayı kasaların toplamıdır, ardından kasa başına: "Kasada değişecek 4 fiyat (Tuzla 3, Marina 1)".
 */
export const posRow: DayRow = (f) => {
  const p = f.pos;
  const pending = p && p.count > 0 ? p : null;
  const asilpos = p?.kasa === "AsilPOS";
  const oldest = pending?.oldest ? ` En eskisi ${staleForText(pending.oldest, f.now)} bekliyor.` : "";
  // "Tümü"de birden çok kasa açıkken kasa başına sayı: " (Tuzla 3, Marina 1)" (şube kapsamı A3)
  const counts = tillPosCounts(pending?.byBranch);
  const per = counts ? ` (${counts})` : "";
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  if (f.role !== "admin") {
    if (!pending || asilpos) return null;
    return {
      key: "modpos",
      title: "Kasadaki fiyatlar",
      status: "todo",
      badge: `${num(pending.count)} fiyat`,
      detail: `Eski kasada değişecek ${num(pending.count)} fiyat${per}; değiştirdikçe işaretleyin.${oldest}`,
      href: "/panel/kasa/fiyatlar",
      action: "Listeyi aç",
    };
  }
  const marks = posMarksText(f.ops?.posMarks ?? [], f.now);
  if (!pending) {
    if (!marks) return null;
    return { key: "modpos", title: "Kasadaki fiyatlar", status: "done", detail: marks, href: "/panel/urunler/fiyatlar?sekme=kasa#son-isaretlenenler", action: "Son işaretlenenler" };
  }
  return {
    key: "modpos",
    title: "Kasadaki fiyatlar",
    status: "todo",
    badge: `${num(pending.count)} fiyat`,
    detail: asilpos
      ? `Kasada değişecek ${num(pending.count)} fiyat${per} (siteye bağlı olmayan ürünler): AsilPOS'ta yerel ürünse orada elle değiştirip Fiyatlar › Kasaya işle'de işaretleyin; AsilPOS ürünü siteden alıyorsa Ürünler › Site menüsü'nde bağlayın.${oldest}${marks ? ` ${marks}` : ""}`
      : `Kasada değişecek ${num(pending.count)} fiyat${per}: eski kasada elle değiştirip Fiyatlar › Kasaya işle'de işaretleyin.${oldest}${marks ? ` ${marks}` : ""}`,
    href: "/panel/urunler/fiyatlar?sekme=kasa",
    action: "Kasaya işle",
  };
};

/**
 * Dünün kontrol listeleri (`liste-dun`). Yönetici: tamamlanmayan ya da sorunlu (düzeltilmiş ölçüm dahil) liste varsa
 * sorunlu satır; dünün kasa raporu da yoksa (kasa kullanılmaya başladıysa) kafe kapalı olabilir, açıklama bunu söyler.
 * Personel (dalga 10 §2.5): yapılacak satır (sorun değil), yalnız açık sorunlar ve başlamış listelerin eksik maddeleri;
 * hiç açılmamış liste yalnız dünün kasa raporu varken (kafe açıktı) yazılır. İkisi de son günlerin geçmişine götürür
 * ("Geçmişe bak"; personelde son 7 gün). Dün onaylı kapalıysa (§2.9) ve liste açılmadıysa satır yok; kapalı bildirimi
 * beklerken açıklamanın sonunda not, yöneticiyi Onaylar'a götürür.
 */
export const checklistYesterday: DayRow = (f, c) => {
  const y = f.checklistsYesterday;
  if (!y) return null;
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  const admin = f.role === "admin";
  // Dün kafe kapalıydı (dalga 10 §2.9; kasa grubunun olgusu): onaylıysa açılmamış listeler eksik sayılmaz
  const closed = f.closed?.yesterday ?? null;
  if (closed?.state === "approved" && !y.lists.some((l) => l.run)) return null;
  const cashMissing = f.cash !== null && f.cash.yesterday === null && f.cash.firstDate !== null && f.cash.firstDate <= c.yesterday;
  // Personel: açılmamış liste yalnız kafe açıkken (dünün raporu var) yazılır; düzeltilmiş sorun yazılmaz
  const cashThere = f.cash !== null && f.cash.yesterday !== null;
  const missing = y.lists.filter((l) => !l.run?.complete && (admin || isStarted(l) || cashThere));
  const problems = y.lists.flatMap((l) => l.run?.issues ?? []).filter((x) => admin || x.open);
  if (!missing.length && !problems.length) return null;
  const parts = [
    ...missing.map((l) => (isStarted(l) && l.run ? `${l.name}: ${num(l.run.required - l.run.done)} madde yapılmadı` : `${l.name}: hiç açılmadı`)),
    ...problems.map((x) => x.text),
  ];
  const pending = closed?.state === "pending";
  const note = pending ? " · Personel kapalıydık dedi (onay bekliyor)" : admin && cashMissing ? " · Kasa raporu da yok; kafe kapalıysa önemsemeyin." : "";
  return {
    key: "liste-dun",
    title: "Dünkü kontrol listeleri",
    status: admin ? "warn" : "todo",
    badge: missing.length ? `${num(missing.length)} eksik` : `${num(problems.length)} sorun`,
    detail: `${clip(parts.join(" · "), 160)}${note}`,
    ...(pending && admin
      ? { href: closed.requestId ? `/panel/onaylar#istek-${closed.requestId}` : "/panel/onaylar", action: "Onaya bak" }
      : { href: `/panel/kontrol/gecmis?gun=${y.day}`, action: "Geçmişe bak" }),
  };
};

/**
 * "Bugün kafede"nin Tükendi satırı (iki rol; §2.1): "Tükendi: Tiramisu, Cheesecake", Siparişler ekranının
 * Tükenenler kartına götürür. Personelin kaydı 16 saatten eskiyse uyarı rengi: "Tiramisu 2 gündür tükendi: geldiyse satışa açın"
 * (src/lib/site-menu/sold-out.ts › soldOutLineText). Olgu yoksa satır yok.
 */
export function soldOutLine(f: DayFacts): CafeLine | null {
  const line = soldOutLineText(f.ops?.soldOut?.items ?? [], f.now);
  return line ? { key: "tukendi", ...line, href: "/panel/siparisler#tukenenler" } : null;
}
