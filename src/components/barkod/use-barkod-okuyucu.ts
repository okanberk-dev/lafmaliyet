"use client";

import { useEffect, useRef } from "react";

import { OkutmaAlgilayici, type AlgilayiciKarari } from "@/lib/barkod/algilayici";
import { OkutmaIsleyici, type Okutma, type OkutmaHatasi } from "@/lib/barkod/okutma";

import { sonucuBildir } from "./geri-bildirim";
import { anligaDon, odagaYaz, odaktakiAnlik, type KutuAnligi } from "./kutu-deger";

/*
 * Sayfa düzeyinde barkod okuyucu dinleyicisi (KP-47a; docs/BARKOD.md › Okutma nasıl tanınır): klavye gibi çalışan
 * okuyucunun (USB, Bluetooth, ZEBRA TC21 DataWedge "Send characters as events") tuşlarını pencerede, yakalama aşamasında
 * dinler. Okuyucu patlaması algılanınca olaylar yutulur ve odaktaki kutuya yazılmaz; okutma kesinleşince kutu patlamanın
 * başındaki değerine ve seçimine döner (ilk karakterler okuyucu olduğu anlaşılmadan düşmüş olabilir). İnsan yazımı olduğu
 * gibi kutuya düşer. Okutma biçim ve sağlama hanesiyle çözülür, aynı kodun kısa sürede tekrarı susturulur
 * (src/lib/barkod). Okununca kısa bip, okunamayınca pes iki ton ve titreşim (kapatılabilir).
 *
 * Yalnız perakende şubede etkin olur (src/lib/barkod/etkin.ts okuyucuEtkin); `etkin` false iken hiçbir dinleyici kurulmaz.
 * DataWedge'in dize biçimi tuş olayı göndermez (metin odaktaki kutuya tek seferde girer): onu okutma kutusu karşılar
 * (okutma-kutusu.tsx).
 */

export interface BarkodOkuyucuSecenekleri {
  /** Dinleyici kurulsun mu (okuyucuEtkin(şube)); false iken hiçbir şey dinlenmez */
  etkin: boolean;
  onOkut: (okutma: Okutma) => void;
  /** Okunamadı (EAN/UPC sağlama hanesi tutmadı ya da metin barkod olamaz) */
  onHata?: (hata: OkutmaHatasi) => void;
  /** Aynı kodun art arda okutulması susturulsun mu (varsayılan true; sayımda bilinçli tekrar için false) */
  tekrarSustur?: boolean;
  /** Ses (varsayılan true) */
  ses?: boolean;
  /** Titreşim (varsayılan true) */
  titresim?: boolean;
}

export function useBarkodOkuyucu(secenekler: BarkodOkuyucuSecenekleri): void {
  const ref = useRef(secenekler);
  useEffect(() => {
    ref.current = secenekler;
  });
  const { etkin } = secenekler;

  useEffect(() => {
    if (!etkin) return;
    const algilayici = new OkutmaAlgilayici();
    const isleyici = new OkutmaIsleyici({ tekrarSustur: ref.current.tekrarSustur ?? true });
    /** Dizideki her karakterden hemen önce odaktaki kutunun hâli (sıra numarasıyla) */
    const anliklar = new Map<number, KutuAnligi | null>();
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;

    const uygula = (k: AlgilayiciKarari, zaman: number) => {
      if (k.okutma) {
        const a = anliklar.get(k.okutma.ilkSira);
        if (a) anligaDon(a);
        isleyici.tekrarSustur = ref.current.tekrarSustur ?? true;
        sonucuBildir(isleyici.isle(k.okutma.kod, "okuyucu", zaman), ref.current);
      }
      if (k.geriYaz) odagaYaz(k.geriYaz);
      // Artık dizide olmayan karakterlerin anlıkları atılır
      const ilk = algilayici.ilkSira;
      for (const sira of anliklar.keys()) if (ilk === null || sira < ilk) anliklar.delete(sira);
    };

    const sessizlikKur = () => {
      if (zamanlayici !== undefined) clearTimeout(zamanlayici);
      zamanlayici = undefined;
      const z = algilayici.sessizlikZamani;
      if (z === null) return;
      zamanlayici = setTimeout(
        () => {
          zamanlayici = undefined;
          const simdi = performance.now();
          uygula(algilayici.sessizlik(simdi), simdi);
          sessizlikKur();
        },
        Math.max(0, z - performance.now()) + 1,
      );
    };

    const tusa = (e: KeyboardEvent) => {
      const k = algilayici.tus({
        key: e.key,
        zaman: e.timeStamp,
        keyCode: e.keyCode,
        shift: e.shiftKey,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
        composing: e.isComposing,
        repeat: e.repeat,
      });
      if (k.yut) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      uygula(k, e.timeStamp);
      // Kutunun hâli, önceki okutma geri alındıktan ve yutulanlar yazıldıktan SONRA, bu karakter düşmeden önce saklanır
      if (k.sira !== undefined) anliklar.set(k.sira, odaktakiAnlik());
      sessizlikKur();
    };

    window.addEventListener("keydown", tusa, { capture: true });
    return () => {
      window.removeEventListener("keydown", tusa, { capture: true });
      if (zamanlayici !== undefined) clearTimeout(zamanlayici);
      algilayici.sifirla();
      anliklar.clear();
    };
  }, [etkin]);
}
