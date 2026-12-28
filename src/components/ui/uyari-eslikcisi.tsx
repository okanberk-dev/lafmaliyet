"use client";

import { isValidElement, useEffect, useRef, type ReactNode } from "react";
import { toast, useSonner, type ExternalToast, type ToastT } from "sonner";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import type { Dil } from "@/lib/dil";
import { kodsuzCumle, uyariCevir, uyariOku } from "@/lib/uyari/cumle";

import { KodluMetin } from "./kodlu-metin";
import { KopyaKutusu, KopyalaDugmesi } from "./uyari-kopyala";

/** İşlenen bildirimler: id → gösterilen kodlu metin (ekranın dilinde) */
type Islenen = Map<ToastT["id"], string>;

const bizim = (x: ReactNode | ToastT["action"]): boolean => isValidElement(x) && x.type === KopyalaDugmesi;
const kutusu = (x: unknown) => (isValidElement(x) && x.type === KopyaKutusu ? (x.props as Parameters<typeof KopyaKutusu>[0]) : null);
/** Yazı; eşlikçinin çizdiği cümle ve panoya alınamayan metnin kutusunun üstünde duran yazı da */
const metni = (x: ToastT["title"]): string | null => {
  const yazi = kutusu(x)?.ustunde ?? x;
  if (isValidElement(yazi) && yazi.type === KodluMetin) return (yazi.props as Parameters<typeof KodluMetin>[0]).metin;
  return typeof yazi === "string" ? yazi : null;
};

/** Bildirimin kodu taşıyan metni: başlığı ya da (başlık "Kaydedilemedi" gibi bir özetse) açıklaması */
function kodluYer(t: ToastT): { yer: "title" | "description"; metin: string } | null {
  for (const yer of ["title", "description"] as const) {
    const metin = metni(t[yer]);
    if (metin && uyariOku(metin)) return { yer, metin };
  }
  return null;
}

/** Aynı id'li açık bildirimi türünü değiştirmeden günceller (sonner eski alanların üstüne yazar) */
function guncelle(t: ToastT, baslik: ToastT["title"], veri: ExternalToast) {
  const yaz = t.type === "error" || t.type === "warning" || t.type === "success" || t.type === "info" ? toast[t.type] : toast.message;
  yaz(baslik, { ...veri, id: t.id });
}

/**
 * Kodlu bildirimin eşlikçisi: Toaster'ın yanında bir kez çizilir, `toast.error(sonuc.error)` yazan yüzlerce yere dokunmadan
 * metninin sonunda kod olan her bildirimi (docs/UYARILAR.md) kapatılana kadar tutar ve "Kopyala" ekler. Eylem yuvası doluysa
 * ("Yenile") Kopyala ikinci yuvaya girer. Aynı uyarı yinelenirse yalnız sonuncusu kalır; aynı id sonradan kodsuz bir metin
 * alırsa ("Kaydedildi") bildirim sıradan süresine döner. İstek göndermez.
 */
export function UyariEslikcisi() {
  const { toasts } = useSonner();
  const dil = useSayfaDili();
  const islenen = useRef<Islenen>(new Map());

  useEffect(() => {
    esle(toasts, islenen.current, dil);
  }, [toasts, dil]);

  return null;
}

function esle(toasts: readonly ToastT[], islenen: Islenen, dil: Dil): void {
  const acik = new Set(toasts.map((t) => t.id));
  for (const id of islenen.keys()) if (!acik.has(id)) islenen.delete(id);
  // Yeni bildirim listenin başındadır: aynı cümlenin öncekileri kapanır (kart yığını düğmeleri örtmesin)
  const gorulen = new Set<string>();
  for (const t of toasts) {
    const k = kodluYer(t);
    if (!k) {
      // Aynı id artık kodsuz bir metin taşıyor: süresizlik, Kopyala ve kutusu ona kalmasın
      if (islenen.delete(t.id) && t.type !== "loading") {
        guncelle(t, t.title, {
          duration: t.duration === Infinity ? undefined : t.duration,
          ...(bizim(t.action) ? { action: undefined } : {}),
          ...(bizim(t.cancel) ? { cancel: undefined } : {}),
          ...(kutusu(t.description) ? { description: undefined } : {}),
        });
      }
      continue;
    }
    const metin = uyariCevir(k.metin, dil);
    // Kod açıklamadaysa başlık işin adıdır ("Fiş kaydedilemedi"): başka işin aynı nedenle düşmesi yinelenme değildir
    const cumle = `${k.yer === "description" ? (metni(t.title) ?? "") : ""}\n${kodsuzCumle(metin)}`;
    if (gorulen.has(cumle)) {
      toast.dismiss(t.id);
      continue;
    }
    gorulen.add(cumle);
    if (islenen.get(t.id) === metin && k.metin === metin) continue;
    islenen.set(t.id, metin);
    const { kod, kayit } = uyariOku(metin)!;
    const kodluMetin = <KodluMetin metin={metin} />;
    const baslik = k.yer === "title" ? kodluMetin : t.title;
    const aciklama = k.yer === "description" ? kodluMetin : typeof t.description === "function" ? t.description() : t.description;
    const dugme = (
      <KopyalaDugmesi
        key={metin}
        kod={kod}
        kayit={kayit}
        an={new Date()}
        gorunum="bildirim"
        kutu={(yazi) => guncelle(t, baslik, { description: <KopyaKutusu metin={yazi} ustunde={aciklama} /> })}
      />
    );
    const yuva = t.action && !bizim(t.action) ? { cancel: dugme } : { action: dugme, ...(bizim(t.cancel) ? { cancel: undefined } : {}) };
    guncelle(t, baslik, { duration: Infinity, ...(k.yer === "description" ? { description: kodluMetin } : {}), ...yuva });
  }
}
