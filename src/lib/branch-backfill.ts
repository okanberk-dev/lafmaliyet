/**
 * Açılış öncesi kayıtları ilk şubeye toplu atama (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Açılış öncesi kayıtlar).
 *
 * Neden: panel eskiden "Tümü" seçiliyken (ve tek şube varken) yeni gideri, sabit gideri, yatırımı ve hatırlatıcıyı
 * kendiliğinden "İşletme geneli" yazıyordu. İkinci şube açılınca o geçmiş kayıtların hepsi şubesiz kaldı: şube seçiliyken
 * her şubenin listesinde bilgi olarak görünüyorlar, kimin olduğu belli değil. Sahibin kararı: ikinci şube açılmadan önce
 * girilen şubesiz kayıtlar ilk açılan şubenin. Araç bu kayıtları kayıt kayıt listeler, kullanıcı ortak kalacakları
 * işaretten çıkarır, geri kalanı tek işlemde hedef şubeye yazılır (işlem geçmişine eski → yeni şube; toplu kimlikle
 * Geri al). Hiçbir şubeye özel ad yok: dışarıya satılan işletmede ikinci şube açılınca da aynı çalışır.
 *
 * Saf kurallar burada (tests/sube-toplu-atama.test.ts); okuma ve yazma src/server/branch-backfill.ts.
 */

import { acilisOncesiHataMetin, acilisOncesiMetin } from "./branch-backfill-metin";
import { anaParaSubesi, type BranchRow } from "./branches";
import type { Dil } from "./dil";
import { ortakBicim } from "./dil/ortak-bicim";
import { paraBirimiAdi } from "./yabanci-rapor";

/** Aracın dokunduğu kayıt türleri (fatura yok: faturanın şubesi kendi aracıyla, Faturalar › Şube ata) */
export type BackfillKind = "sabit" | "yatirim" | "harcama" | "hatirlatici";

export const BACKFILL_KINDS: readonly { kind: BackfillKind; label: string }[] = (["sabit", "yatirim", "harcama", "hatirlatici"] as const).map((kind) => ({ kind, label: acilisOncesiMetin.tr.tur[kind] }));

/** Türün adı; işlem geçmişine Türkçesi yazılır */
export const backfillKindLabel = (kind: BackfillKind, dil: Dil = "tr"): string => acilisOncesiMetin(dil).tur[kind] ?? kind;

/** Toplu atamanın saklandığı durum anahtarının öneki (integration_state; Geri al buradan okur) */
export const BACKFILL_KEY_PREFIX = "sube.toplu-atama:";

type BackfillBranch = Pick<BranchRow, "id" | "name" | "kind" | "active" | "openedOn" | "sortOrder" | "currency">;

export type BackfillReference =
  | {
      ok: true;
      /** İlk açılan fiziksel şube (hedefin varsayılanı) */
      first: BackfillBranch;
      /** Sonradan açılan şube: açılış günü kesim günüdür */
      later: BackfillBranch;
      /** Kesim günü (YYYY-MM-DD): bu günden önceki şubesiz kayıtlar aday */
      cutoff: string;
      /** Hedef olabilecek şubeler: etkin fiziksel şubeler, ilk açılan önce */
      targets: BackfillBranch[];
    }
  | { ok: false; reason: string };

/**
 * Aracın dayanağı: birden çok etkin fiziksel şube varken en erken açılan şube (açılış günü boş: başından beri) ve ondan
 * sonra açılan şubenin açılış günü. Açılış günü yazılı değilse kesim günü bilinmez: araç tahmin etmez, nedenini söyler.
 */
export function backfillReference(branches: readonly BackfillBranch[], dil: Dil = "tr"): BackfillReference {
  const m = acilisOncesiHataMetin(dil);
  const physical = branches
    .filter((b) => b.kind === "fiziksel" && b.active)
    .sort((a, b) => (a.openedOn ?? "").localeCompare(b.openedOn ?? "") || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "tr"));
  if (physical.length < 2) return { ok: false, reason: m.tekSube };
  const first = physical[0];
  const later = physical.slice(1).find((b) => b.openedOn && b.openedOn > (first.openedOn ?? ""));
  if (!later?.openedOn) return { ok: false, reason: m.acilisGunuYok };
  return { ok: true, first, later, cutoff: later.openedOn, targets: physical };
}

/**
 * Hedef şube ana para biriminde değil (P10c): aday kayıtlar işletme geneli, yani Türk lirası tutarlardır; yabancı para
 * birimli şubeye atanırsa o şube seçiliyken kendi para birimiyle sayılırdı (para dönüşümü yok). Uygula reddeder
 */
export function backfillForeignTargetText(name: string, birim: string | null | undefined, dil: Dil = "tr"): string {
  return acilisOncesiMetin(dil).yabanciHedef(name, paraBirimiAdi(birim, dil));
}

/**
 * Önizlemenin hedef listesi ve varsayılan hedefi (P10c artığı): yalnız ana para birimli şubeler (Uygula yabancı hedefi
 * backfillForeignTargetText ile reddeder; listede görünmesin). Varsayılan ilk açılan şube; o yabancıysa listenin ilki,
 * liste boşsa null. Yabancı para birimli şube yokken liste ve varsayılan bugünkü gibi (`targets`, `first`)
 */
export function backfillHedefleri<T extends Pick<BranchRow, "id" | "currency">>(targets: readonly T[], first: T): { hedefler: T[]; varsayilan: T | null } {
  const hedefler = targets.filter((b) => anaParaSubesi(b));
  return { hedefler, varsayilan: hedefler.find((b) => b.id === first.id) ?? hedefler[0] ?? null };
}

/** Hedef olabilecek (ana para birimli) şube kalmadı: işletme geneli kayıtlar Türk lirası */
export const BACKFILL_NO_TARGET = acilisOncesiHataMetin.tr.hedefKalmadi;

/** "YYYY-MM-DD" kesim gününden önce mi */
export const dayBefore = (day: string, cutoff: string): boolean => day < cutoff;

/**
 * Sabit giderin "başladığı ay" kesimden önce mi: ayın ilk günü kesim gününden önceyse. Başlangıç ayı boşsa kalem
 * başından beri vardır (kesimden önce sayılır)
 */
export function fixedStartedBefore(startMonth: string | null, cutoff: string): boolean {
  if (!startMonth) return true;
  return dayBefore(`${startMonth}-01`, cutoff);
}

/**
 * Sabit giderde "açılış ayında başladı" notu: başlangıç ayı kesim gününün ayıysa kalemin gerçek günü bilinmez (açılıştan
 * önce mi sonra mı girildi), araç tahmin etmez: kayıt listelenir ama işaretsiz gelir, karar kullanıcının
 */
export function fixedReview(startMonth: string | null, cutoff: string): string | null {
  return startMonth !== null && startMonth === cutoff.slice(0, 7) ? REVIEW_OPENING_MONTH : null;
}

/**
 * Yatırımda inceleme notu: tarihsiz, tarihi okunamayan (serbest metin: "Aralık 2026") ve yalnız ay yazılıp o ay açılış
 * ayı olan yatırım listelenir ama işaretsiz gelir; tam tarihli yatırım ve açılış ayından önceki ay işaretli gelir
 */
export function investmentReview(date: string | null | undefined, cutoff: string): string | null {
  if (!date || !date.trim()) return REVIEW_UNDATED;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (/^\d{4}-\d{2}$/.test(date)) return date === cutoff.slice(0, 7) ? REVIEW_OPENING_MONTH : null;
  return REVIEW_UNREADABLE;
}

export const REVIEW_OPENING_MONTH = acilisOncesiMetin.tr.inceleme.acilisAyi;
export const REVIEW_UNDATED = acilisOncesiMetin.tr.inceleme.tarihsiz;
export const REVIEW_UNREADABLE = acilisOncesiMetin.tr.inceleme.okunamayan;

/**
 * Yatırımın günü: tam tarih ya da ay ("2026-07" → ayın ilk günü). Tarihsiz ya da çözülemeyen yatırım null: tarihi yok,
 * araç onu "tarihsiz" diye işaretleyip listeler (karar kullanıcının)
 */
export function investmentDay(date: string | null | undefined): string | null {
  if (!date) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  if (/^\d{4}-\d{2}$/.test(date)) return `${date}-01`;
  return null;
}

/** Hatırlatıcının "başladığı gün": ilk ödeme günü ile kaydın açıldığı günün erkeni */
export const reminderStartDay = (anchorDate: string, createdDay: string): string => (anchorDate < createdDay ? anchorDate : createdDay);

/** Listedeki bir kayıt: ekranda gösterilen satır */
export interface BackfillItem {
  kind: BackfillKind;
  id: number;
  title: string;
  /** Tutar ve dönem ("12.000 ₺ · aylık") */
  detail: string;
  /** Neden aday ("Başlangıç Ekim 2026", "24.10.2026", "Tarihsiz") */
  when: string;
  /** Doluysa atlanır ve nedeni (kapalı dönem); işaret kutusu çıkmaz */
  skip: string | null;
  /** Doluysa kayıt listelenir ama işaretsiz gelir (açılıştan önce mi sonra mı belli değil); kullanıcı isterse işaretler */
  review: string | null;
}

/** Ekranda işaretli gelen kayıtlar: atlanmayan ve incelemesi gerekmeyen */
export const preselected = (i: Pick<BackfillItem, "skip" | "review">): boolean => !i.skip && !i.review;

/** Seçilen kayıt (istemciden gelir; sunucu yeniden doğrular) */
export interface BackfillPick {
  kind: BackfillKind;
  id: number;
}

/** Toplu atamanın saklı kaydı (Geri al bunu okur) */
export interface BackfillBatch {
  at: string;
  by: string;
  target: string;
  targetName: string;
  records: { kind: BackfillKind; id: number; title: string }[];
  /** Geri alındıysa an; bir toplu atama bir kez geri alınır */
  undoneAt?: string;
}

export const backfillBatchKey = (id: string): string => `${BACKFILL_KEY_PREFIX}${id}`;

/** Toplu kimlik: işlem geçmişinde ve Geri al düğmesinde kısa hâli (ilk sekiz harf) */
export const backfillShortId = (id: string): string => id.replace(/-/g, "").slice(0, 8);

/** "Başlangıç Ekim 2026" / "Başından beri" */
export const fixedWhenText = (startMonth: string | null, dil: Dil = "tr"): string => {
  const m = acilisOncesiMetin(dil);
  return startMonth ? m.baslangic(ortakBicim(dil).monthLabel(startMonth)) : m.bastanBeri;
};
