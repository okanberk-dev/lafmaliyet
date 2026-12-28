import Link from "next/link";
import { Fragment } from "react";

import { tasimaAdresi, type BolumPayi } from "@/lib/perakende/depo-bolumu";
import { bolumPayiAdi, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import type { MagazaDagilimi } from "@/lib/perakende/magaza-bolumleri";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { MAGAZA_BOLUMLER_ARASI_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Deponun miktarının bölümlere dağılımı (docs/MAGAZA-STOK.md › Depo bölümleri): "Raf A1 8, Bölümsüz 4". Eksi Bölümsüz kırmızıdır
 * ve gizlenmez: payların toplamı her zaman deponun miktarıdır. Saf, durum yok
 */

export function BolumPaylari({ paylar, dil, yerel }: { paylar: readonly BolumPayi[]; dil: SubeDili; yerel: string }) {
  const m = depoBolumuMetinleri(dil);
  return (
    <span data-bolum-paylari="">
      {paylar.map((p, i) => (
        <Fragment key={p.id ?? "yok"}>
          {i ? ", " : ""}
          <span className={cn(p.miktar < 0 && "font-medium text-bad")} data-bolum={p.id ?? "yok"} data-miktar={p.miktar}>
            {bolumPayiAdi(p, m)} {miktarMetni(p.miktar, yerel)}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * Mağaza'nın bölümleri son sayımıyla: "Koridor 1: 5, Kasa arkası: 3 (sayımda 5, sonra 2 adet çıktı)" (docs/MAGAZA-STOK.md › Mağaza'nın
 * bölümleri)
 */
export function MagazaPaylari({ d, dil, yerel }: { d: MagazaDagilimi; dil: SubeDili; yerel: string }) {
  const m = magazaBolumleriMetinleri(dil);
  return (
    <span data-magaza-paylari="">
      {d.bolumler.map((p, i) => (
        <Fragment key={p.id}>
          {i ? ", " : ""}
          <span data-bolum={p.id} data-miktar={p.miktar}>
            {p.ad}: {miktarMetni(p.miktar, yerel)}
            {p.sayimda === undefined ? null : ` (${m.sonraCikti(p.sayimda, p.sayimda - p.miktar)})`}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** Mağaza'nın miktarında hiçbir bölüme yazılamayan kısım, tek cümle; eksi sayı gösterilmez */
export function MagazaAcikNotu({ d, dil }: { d: MagazaDagilimi; dil: SubeDili }) {
  if (!d.acik) return null;
  const m = magazaBolumleriMetinleri(dil);
  return (
    <span className="block text-xs text-ink-soft" data-magaza-acik={d.acik}>
      {d.acik < 0 ? m.bilinmeyen(-d.acik) : m.sayilmadi(d.acik)}
    </span>
  );
}

/**
 * Bölümsüz eksiyse tek satır açıklama ve çözümü. `yer` verilince cümle, ürünü ve eksik adedi dolu olarak bölümler arası taşımayı
 * açan bağlantıdır (kişi yalnız hangi bölümden alındığını seçer); düğmenin içindeki satırda bağlantı olmaz, yalnız cümle
 */
export function EksiBolumsuzNotu({ paylar, dil, yer }: { paylar: readonly BolumPayi[]; dil: SubeDili; yer?: { depo: number; urun: number } }) {
  const eksik = paylar.find((p) => p.id === null && p.miktar < 0);
  if (!eksik) return null;
  const metin = depoBolumuMetinleri(dil).eksi;
  return yer ? (
    <Link
      href={tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { ...yer, hedef: null, adet: Math.ceil(-eksik.miktar) })}
      className="flex min-h-11 items-center text-xs text-bad underline"
      data-bolumsuz-eksi=""
    >
      {metin}
    </Link>
  ) : (
    <span className="block text-xs text-bad" data-bolumsuz-eksi="">
      {metin}
    </span>
  );
}

/** Ürünün bölümlü depodaki stoğunu başka bölüme almak: en çok bulunduğu yerden başlar; arşivdeki deponun (`arsiv`) Bölümsüz'ünden taşınmaz */
export function BolumTasiBaglantisi({ paylar, dil, yer, depoAdi, arsiv }: { paylar: readonly BolumPayi[]; dil: SubeDili; yer: { depo: number; urun: number }; depoAdi: string; arsiv?: boolean }) {
  const kaynak = paylar.reduce<BolumPayi | null>((m, p) => (p.miktar > (m?.miktar ?? 0) && !(arsiv && p.id === null) ? p : m), null);
  if (!kaynak) return null;
  return (
    <Link
      href={tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { ...yer, kaynak: kaynak.id })}
      className="inline-flex min-h-11 items-center text-sm text-ink-soft underline hover:text-ink"
      data-bolumler-arasi-ac={yer.depo}
    >
      {depoAdi}: {depoBolumuMetinleri(dil).tasima.ac}
    </Link>
  );
}
