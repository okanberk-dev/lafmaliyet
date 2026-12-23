/**
 * Dondurulmuş açılışa eksik kalemleri ekleme (docs/STOK-DEFTERI.md §3 ve §10d "Açılışa eksik kalemleri ekle"): saf kurallar
 * ve metinler. Sunucu src/server/stok-defteri-muhur.ts addToLedgerOpening, veritabanı güvencesi migration 0137, testler
 * tests/stok-defteri-acilis-ekle.test.ts ve tests/stok-defteri-acilis-ekle-db.test.ts.
 *
 * Açılış ayının sayımı dondurulduktan sonra o aya "Listeye ekle" ile alınıp sayılan kalem defterde izlenmez (açılış donmuştur,
 * "Donan açılış değişmez"). Yönetici bu kalemleri, yalnız EKLEYEREK, açılışa geçirebilir: eklenecekler açılış ayının bugünkü
 * sayımında sayılmış (0 dahil) olup donmuş açılışın satırlarında olmayan kalemlerdir, satırları `openingFromSheet` ile (şube
 * kipi, dondurmanın aynı kuralı). Eski satırlar (miktar, katman, fiyat) ve izlenmeyenler bit bit aynı kalır; yeni satırlar sona
 * eklenir; açılışın değeri eklenenlerin değeri kadar artar. Hareketler her okunuşta kaynaktan hesaplandığı için eklenen kalemin
 * dönemin ilk gününden beri satışı, faturası, mal girişi, zayisi ve transferi kendiliğinden yürüyüşe girer.
 *
 * Yalnız önceli mühürlü OLMAYAN dönemde ("Sürekli stoğu başlat" ile açılan): önceki dönemin mührüyle açılan dönemin açılışı o
 * mührün özetine bağlıdır (sonraki açılış değeri, izlenmeyenler); mühürden sonra sayıma eklenen kalemi orada "Yeniden mühürle"
 * açılışa geçirir (src/lib/stok-defteri/muhur.ts resealChanges, izlenmeyen değişiklik).
 */
import type { StockSheet } from "@/lib/calc/engine";
import { nameKey } from "@/lib/count-item";
import { dayAblativeTR } from "@/lib/reminders";

import { openingFromSheet } from "./baslangic";
import type { LedgerOpening, OpeningLine } from "./turler";
import { monthLabel } from "@/lib/format";
import type { Dil } from "@/lib/dil";
import { miktarBirimi } from "@/lib/dil/birim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { bicim } from "@/lib/dil/bicim";
import { defterMetin } from "./defter-metin";

/** Eldeki stok bildirimindeki düğmenin ve onay penceresinin adı */
export const openingAddLabel = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.acilisaEkle;
export const OPENING_ADD_LABEL = openingAddLabel();
/** Dönem açık değil (mühürlendi, durduruldu ya da ekrandaki dönem değişti) */
export const openingAddNotOpenText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.acilisaEklemeYalnizSubenin;
export const OPENING_ADD_NOT_OPEN_TEXT = openingAddNotOpenText();
/** Açılış henüz dondurulmadı: sayıma eklenen kalem açılışa her okunuşta kendiliğinden girer */
export const openingAddNotFrozenText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.acilisHenuzKesinlesmediO;
export const OPENING_ADD_NOT_FROZEN_TEXT = openingAddNotFrozenText();
/** Dönem önceki dönemin mührüyle açıldı: açılışını yalnız yeniden mühür değiştirir */
export const openingAddSealedText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.buDonemOncekiDonemin;
export const OPENING_ADD_SEALED_TEXT = openingAddSealedText();
/** Eklenecek kalem yok */
export const openingAddNothingText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.acilisaEklenecekKalemYok;
export const OPENING_ADD_NOTHING_TEXT = openingAddNothingText();
/** Ekranın gösterdiği eklemeyle sunucunun hesabı farklı (arada sayım, fiyat ya da fatura değişti) */
export const openingAddScreenChangedText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.eklenecekKalemlerYaDa;
export const OPENING_ADD_SCREEN_CHANGED_TEXT = openingAddScreenChangedText();
/** Hesaptan sonra açılış ya da dönem değişti (başka sekmeden ekleme, mühür, durdurma; yarış, geçici) */
export const openingAddChangedText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.donemOkunurkenDegistiAcilis;
export const OPENING_ADD_CHANGED_TEXT = openingAddChangedText();
/** Veritabanı eklemeyi geri çevirdi ya da yazım düştü */
export const openingAddWriteFailedText = (dil: Dil = "tr") => defterMetin(dil).acilisEkle.acilisaEklemeYazilamadiAyrinti;
export const OPENING_ADD_WRITE_FAILED_TEXT = openingAddWriteFailedText();

/** Açılışın izlenmeyenlerinde aynı adla duran kalem: değeri açılışta, eklenirse iki kez sayılır */
export interface OpeningAdditionSkipped {
  ingredientId: number;
  name: string;
  /** Donmuş açılışta su ve buz olarak mı, "Listede olmayanlar"da mı duruyor */
  reason: "su" | "listede-yok";
}

/** Eklenecekler: satırlar (sayım sırasıyla), değerleri, sayılmamış ve atlanan kalemler, ekranla sunucunun karşılaştırdığı anahtar */
export interface OpeningAddition {
  lines: OpeningLine[];
  value: number;
  /** Açılış ayının sayım listesinde olup sayılmamış (boş) ve açılışta olmayan kalemler: alınmaz, sayılınca eklenebilir */
  uncounted: { ingredientId: number; name: string }[];
  /** Açılışta izlenmeyenler arasında (su ve buz ya da Listede olmayanlar) aynı adla duran kalemler: alınmaz */
  skipped: OpeningAdditionSkipped[];
  /** Eklenecek satırların kimliği, miktarı ve değeri (onay penceresinin gösterdiği; sunucu yazmadan önce karşılaştırır) */
  key: string;
}

/**
 * Donmuş açılışa eklenecek kalemler: açılış ayının bugünkü sayım tablosunda (şube kipi) sayılmış (0 dahil) olup açılışın
 * satırlarında olmayan malzemeler, `openingFromSheet` satırlarıyla (katmanlar dönemin ilk gününde). Bugün su ve buz olan kalem
 * satır değildir, alınmaz. Donmuş açılışın izlenmeyenlerinde aynı adla (sayımın ad anahtarıyla, `nameKey`) duran kalem de
 * alınmaz, `skipped`'te söylenir: "Listede olmayanlar"da sayılıp sonra listeye alınan kalemin (Stok sayımı'nın "aynı kalemse
 * miktarı yeni satıra yazın" yolu) ya da sonradan su olmaktan çıkan kalemin değeri açılışta zaten var; izlenmeyenler
 * değişmediği için eklenirse iki kez sayılır. O kalem bir sonraki sayımla deftere girer. Sayılmamış (boş) kalem alınmaz,
 * `uncounted`'ta söylenir.
 */
export function openingAddition(frozen: LedgerOpening, sheet: StockSheet): OpeningAddition {
  const have = new Set(frozen.lines.map((l) => l.ingredientId));
  const extraOf = new Map(frozen.extras.map((e) => [nameKey(e.name), e.reason] as const));
  const fresh = openingFromSheet(sheet, frozen.startsOn);
  const skip = new Map<number, OpeningAdditionSkipped>();
  const uncounted: OpeningAddition["uncounted"] = [];
  for (const g of sheet.groups) {
    for (const l of g.lines) {
      const i = l.ingredient;
      if (i.priceSource === "water" || have.has(i.id)) continue;
      const reason = extraOf.get(nameKey(i.name));
      if (reason) skip.set(i.id, { ingredientId: i.id, name: i.name, reason });
      else if (l.qty === null) uncounted.push({ ingredientId: i.id, name: i.name });
    }
  }
  const lines = fresh.lines.filter((l) => !have.has(l.ingredientId) && !skip.has(l.ingredientId));
  const value = lines.reduce((a, l) => a + l.value, 0);
  return { lines, value, uncounted, skipped: [...skip.values()], key: JSON.stringify([sheet.month, lines.map((l) => [l.ingredientId, l.qty, l.value])]) };
}

/** Katmanlarla satırın tutup tutmadığına bakarken kayan nokta payı (toplama sırası farkı) */
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 + 1e-9 * Math.abs(b);

/**
 * Eklenecek satırın tutarlılığı (null: tutarlı). Veritabanı (migration 0137, stok_acilis_ekleme_denetle) aynı kuralı denetler;
 * sunucu yazmadan önce bakar ki ret sade bir iletiyle dönsün. Miktar ve değer eksi olamaz, katmanların miktarı ve maliyeti
 * eksi olamaz, katmanların toplam miktarı satırın miktarı, toplam maliyeti satırın değeri (FIFO'da tutar katmanların toplamı,
 * son fiyatta tek katman miktar × birim maliyet; sayılan 0 ise katman yok, değer 0)
 */
export function additionLineIssue(l: OpeningLine, dil: Dil = "tr"): string | null {
  const m = defterMetin(dil);
  const ok = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
  if (!Number.isInteger(l.ingredientId) || l.ingredientId <= 0) return m.acilisEkle.malzemesiYok(l.name);
  if (!ok(l.qty) || !ok(l.value)) return m.acilisEkle.miktariYaDaDegeri(l.name);
  if (!Array.isArray(l.layers) || !l.layers.every((x) => ok(x.qty) && ok(x.unitCost))) return m.acilisEkle.katmanlariGecersiz(l.name);
  const qty = l.layers.reduce((a, x) => a + x.qty, 0);
  const value = l.layers.reduce((a, x) => a + x.qty * x.unitCost, 0);
  if (!near(qty, l.qty) || !near(value, l.value)) return m.acilisEkle.katmanlariMiktariYaDa(l.name);
  return null;
}

/**
 * Eklenmiş açılış: eski satırlar ve izlenmeyenler aynen (aynı sırayla), yeni satırlar sonda, değer eskisi + eklenenler. Öbür
 * alanlar (ay, ilk gün, tamlık) aynı. Girdiyi değiştirmez. Veritabanı (migration 0137) aynı kuralı denetler
 */
export function withAddition(frozen: LedgerOpening, add: Pick<OpeningAddition, "lines" | "value">): LedgerOpening {
  return { ...frozen, lines: [...frozen.lines, ...add.lines], value: frozen.value + add.value };
}

/** Eldeki stok'un yönetici sayfasının "Açılışa ekle" durumu (açık, donmuş, önceli mühürlü olmayan dönemde) */
export interface LedgerOpeningAdditionState {
  periodId: number;
  /** Açılış ayı (YYYY-MM) ve dönemin ilk günü */
  month: string;
  startsOn: string;
  /** Bugünkü (donmuş) açılış değeri */
  openingValue: number;
  /** Eklenecekler: miktar malzemenin kendi biriminde, çarpan sayım birimine çevirir */
  lines: { ingredientId: number; name: string; countUnit: string; factor: number; qty: number; value: number }[];
  value: number;
  uncounted: { ingredientId: number; name: string }[];
  skipped: OpeningAdditionSkipped[];
  /** Açılış dondurulurken sayımda boş kalem var mıydı (açılışın tamlık bayrağı; ekleme değiştirmez) */
  frozenComplete: boolean;
  key: string;
}

export function openingAdditionState(periodId: number, frozen: LedgerOpening, add: OpeningAddition): LedgerOpeningAdditionState {
  return {
    periodId,
    month: frozen.month,
    startsOn: frozen.startsOn,
    openingValue: frozen.value,
    lines: add.lines.map((l) => ({ ingredientId: l.ingredientId, name: l.name, countUnit: l.countUnit, factor: l.factor, qty: l.qty, value: l.value })),
    value: add.value,
    uncounted: add.uncounted,
    skipped: add.skipped,
    frozenComplete: frozen.complete,
    key: add.key,
  };
}

/**
 * Eldeki stok'un "sayımı artık tam değil" uyarısı: açılış dondurulurken sayımda boş kalem vardıysa. Ekleme yapılabilen
 * dönemde (yönetici sayfası) uyarı bugüne bakar: açılış ayının sayımında açılışta olmayan ve sayılmamış kalem kalmadıysa
 * (sonradan sayılanlar açılışa eklenebilir ya da eklendi) uyarı yok
 */
export function openingIncomplete(opening: Pick<LedgerOpening, "complete">, addition: Pick<LedgerOpeningAdditionState, "uncounted"> | null): boolean {
  if (opening.complete) return false;
  return addition ? addition.uncounted.length > 0 : true;
}

/**
 * Açılışa eklemenin yapılamama nedeni (null: yapılabilir). Sırası: dönem açık değil, önceki dönemin mührüyle açıldı (Yeniden
 * mühürle yolu), açılış henüz dondurulmadı (kalem kendiliğinden girer)
 */
export function openingAdditionIssue(c: { open: boolean; frozen: boolean; sealedBefore: boolean }, dil: Dil = "tr"): string | null {
  if (!c.open) return openingAddNotOpenText(dil);
  if (c.sealedBefore) return openingAddSealedText(dil);
  if (!c.frozen) return openingAddNotFrozenText(dil);
  return null;
}

/** "Kış çayı 0,2 KG (120,00 ₺)": sayım biriminde miktar ve değer */
function itemText(l: LedgerOpeningAdditionState["lines"][number], dil: Dil = "tr"): string {
  const { num, tl } = bicim(dil);
  return `${l.name} ${miktarBirimi(num(l.factor ? l.qty / l.factor : l.qty, 3), l.countUnit, dil)} (${tl(l.value, 2)})`;
}

/** İlk `max` metin, kalanı sayıyla ("…, X ve 2 kalem daha") */
function listOf(items: readonly string[], max: number, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  const { num } = ortakBicim(dil);
  const head = items.slice(0, max).join(", ");
  return items.length > max ? m.acilisEkle.veKalemDaha(head, num(items.length - max)) : head;
}

/** "Peçete kolisi (Listede olmayanlar'da)", "Buz (su ve buz olarak)" */
const skippedText = (s: OpeningAdditionSkipped, dil: Dil = "tr") => {
  const m = defterMetin(dil);
  return `${s.name} (${s.reason === "su" ? m.acilisEkle.suVeBuzOlarak : m.acilisEkle.listedeOlmayanlar})`;
};

/** Atlananların cümlesi: değeri açılışta, eklenirse iki kez sayılır */
function skippedSentence(xs: readonly OpeningAdditionSkipped[], dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return m.acilisEkle.acilistaIzlenmeyenlerArasindaAyni(listOf(xs.map((x) => skippedText(x, dil)), 8, dil));
}

/**
 * Onay penceresi: hangi kalemler, miktarları, kaç TL, eski satırlar değişmez, sayılmayanlar ve atlananlar alınmaz, geri alınamaz.
 * Eklenecek kalemlerin hepsi yazılır (kısaltılmaz): yönetici basmadan önce her birini açılışın Listede olmayanlar'ıyla karşılaştırır
 */
export function openingAdditionConfirmText(a: { branch: string; state: LedgerOpeningAdditionState }, dil: Dil = "tr"): { title: string; lines: string[] } {
  const m = defterMetin(dil);
  const { monthLabel, num, tl } = bicim(dil);
  const { branch, state } = a;
  const month = monthLabel(state.month);
  const n = state.lines.length;
  return {
    title: m.acilisEkle.acilisinaKalemEklensinMi(branch, month, num(n)),
    lines: [
      m.acilisEkle.sayimindaSayilmisAmaAcilista(month, num(n), state.lines.map((l) => itemText(l, dil)).join(", ")),
      state.value > 0
        ? m.acilisEkle.acilisDegeriArtar(tl(state.value, 2), tl(state.openingValue, 2), tl(state.openingValue + state.value, 2))
        : m.acilisEkle.icinAcilisDegeriDegismez(state.lines.every((l) => l.qty === 0) ? m.acilisEkle.kalemler0Sayildigi : m.acilisEkle.eklenenKalemlerinDegeri0, tl(state.openingValue, 2)),
      m.acilisEkle.acilistakiEskiSatirlarMiktar,
      m.acilisEkle.eklenenKalemlerinBeriSatis(dayAblativeTR(state.startsOn, dil)),
      ...(state.uncounted.length
        ? [m.acilisEkle.sayilmamisBosKalemAlinmaz(num(state.uncounted.length), listOf(state.uncounted.map((u) => u.name), 8, dil))]
        : []),
      ...(state.skipped.length ? [skippedSentence(state.skipped, dil)] : []),
      m.acilisEkle.eklemeOncekiAcilislaBirlikte,
    ],
  };
}

/** İşlem geçmişinin ve bildirimin satırı */
export function openingAdditionDoneText(a: { count: number; previousValue: number; value: number }, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  const { num, tl } = bicim(dil);
  return m.acilisEkle.kalemAcilisaEklendiAcilis(num(a.count), tl(a.previousValue, 2), tl(a.value, 2));
}

/** İşlem geçmişinin ayrıntısı: şube, ay, eklenen kalemler (en çok 20 ad) ve değer */
export function openingAdditionLogText(a: { branch: string; month: string; names: readonly string[]; previousValue: number; value: number }): string {
  return `${a.branch} · ${monthLabel(a.month)} açılışı: ${listOf(a.names, 20)}. ${openingAdditionDoneText({ count: a.names.length, previousValue: a.previousValue, value: a.value })}`;
}

/** Eldeki stok bildiriminin başlığı: hareketi olan izlenmeyen kalem varsa eski başlık */
export function untrackedNoticeTitle(a: { untracked: readonly unknown[] }, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return a.untracked.length ? m.acilisEkle.baslangicSayimindaOlmayan : m.acilisEkle.acilisSayiminaSonradanEklenen;
}

/**
 * Eldeki stok bildirimi: hareketi olup izlenmeyen kalemler ve (yöneticiye) açılışa eklenebilecekler. Eklenecek ya da sayılmamış
 * kalem yoksa eski cümle ("bir sonraki sayımla deftere girer"); varsa hangileri eklenebilir, hangileri sayılınca eklenebilir;
 * açılış ayının listesinde hiç olmayan izlenmeyenler ayrıca söylenir. Sayılmamışlardan yalnız bu şubede hareketi olanlar
 * (izlenmeyenler) söylenir: sayım listesi şubelerin ortak listesi, bir şube için eklenip öbüründe hiç geçmeyen kalem (Tuzla'nın
 * kalemleri Marina'nın sayımında boş) o şubenin defterini ilgilendirmez
 */
export function untrackedNoticeText(a: { untracked: readonly { ingredientId: number; name: string }[]; addition: LedgerOpeningAdditionState | null }, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  const { num, monthLabel } = ortakBicim(dil);
  const moved = new Set(a.untracked.map((u) => u.ingredientId));
  const uncounted = a.addition ? a.addition.uncounted.filter((u) => moved.has(u.ingredientId)) : [];
  const add = a.addition && (a.addition.lines.length || uncounted.length || a.addition.skipped.length) ? a.addition : null;
  const names = (xs: readonly { name: string }[]) =>
    `${xs
      .slice(0, 5)
      .map((u) => u.name)
      .join(", ")}${xs.length > 5 ? m.acilisEkle.veMalzemeDaha(num(xs.length - 5)) : ""}`;
  if (!add) return a.untracked.length ? m.acilisEkle.satistaZayideYaDa(names(a.untracked)) : "";
  const month = monthLabel(add.month);
  const out: string[] = [];
  if (a.untracked.length) out.push(m.acilisEkle.satistaZayideYaDa2(names(a.untracked)));
  if (add.lines.length) out.push(m.acilisEkle.sayimindaSayilmisKalemAcilisa(month, num(add.lines.length), listOf(add.lines.map((l) => l.name), 8, dil)));
  if (uncounted.length) {
    const list = listOf(uncounted.map((u) => u.name), 8, dil);
    out.push(add.lines.length ? m.acilisEkle.sayilmamisKalemSayilinca(num(uncounted.length), list) : m.acilisEkle.sayimindaSayilmadiSayilincaAcilisa(month, list));
  }
  if (add.skipped.length) out.push(skippedSentence(add.skipped, dil));
  const known = new Set([...add.lines, ...add.uncounted, ...add.skipped].map((l) => l.ingredientId));
  const rest = a.untracked.filter((u) => !known.has(u.ingredientId));
  if (rest.length && rest.length < a.untracked.length) out.push(m.acilisEkle.sayimListesindeYokBir(names(rest), month));
  else if (rest.length) out.push(m.acilisEkle.bunlarSayimListesindeYok(month));
  return out.join(" ");
}

/** "Marina ve Tuzla", "A, B ve C" */
function joinAnd(xs: readonly string[], dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return xs.length < 2 ? (xs[0] ?? "") : m.acilisEkle.ve(xs.slice(0, -1).join(", "), xs[xs.length - 1]);
}

/**
 * Stok sayımı › Listeye ekle (yönetici): ay, bir ya da daha çok şubenin sürekli stokunun dondurulmuş açılış ayıysa (açık dönem,
 * önceli mühürlü değil) uyarı; kalem sayılınca Eldeki stok'taki "Açılışa ekle" ile deftere geçer
 */
export function frozenOpeningListNote(branches: readonly string[], dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return m.acilisEkle.buAySurekliStokun(joinAnd(branches, dil), branches.length > 1 ? m.acilisEkle.subelerinde : m.acilisEkle.subesinde, openingAddLabel(dil));
}
