/**
 * Bulgunun bölümü ortak kayıttır (süzgeç, başlık, indirilen dosyanın sütunu): hazır bölüm Türkçe saklanır, ekranda
 * okuyanın dilinde gösterilir. Kişinin yazdığı bölüm adı olduğu gibi kalır (docs/DIL.md).
 */

import { tutarlilikMetin } from "./tutarlilik-metin";

type Soz = Pick<ReturnType<typeof tutarlilikMetin>, "genelBolum">;

/** Hiç bölüm yokken yeni bulgunun kayıttaki bölümü */
export const GENEL_BOLUM = tutarlilikMetin.tr.genelBolum;

/** Yeni bulgunun açıldığı bölüm: süzgeçteki, yoksa listedeki ilk bölüm, o da yoksa hazır bölüm */
export const yeniBulguBolumu = (secili: string | undefined, bolumler: readonly string[]): string => secili ?? bolumler[0] ?? GENEL_BOLUM;

/** Kayıttaki bölümün ekrandaki adı */
export const bolumYazisi = (bolum: string, soz: Soz): string => (bolum === GENEL_BOLUM ? soz.genelBolum : bolum);

/** Kutuya yazılan adın kayıttaki hâli */
export const bolumKaydi = (yazi: string, soz: Soz): string => (yazi.trim() === soz.genelBolum ? GENEL_BOLUM : yazi);
