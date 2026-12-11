"use client";

import { useEffect, useRef } from "react";

import { metinSonekiMi, OkutmaAlgilayici, tekSeferdeMetinMi, type AlgilayiciKarari } from "@/lib/barkod/algilayici";
import { OkutmaIsleyici, type Okutma, type OkutmaHatasi } from "@/lib/barkod/okutma";

import { sonucuBildir } from "./geri-bildirim";
import { anligaDon, anlikOf, kutuyaYaz, odaktakiAnlik, type KutuAnligi } from "./kutu-deger";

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
 * (okutma-kutusu.tsx). Okutma kutusu dışında bir kutu (ör. adet) odaktayken dize biçiminde gelen barkod (tek seferde 8, 12
 * ya da 13 haneli sayı) o kutuya yazılmaz: kanca onu okutma sayar, ardından gelen Enter ya da Tab son eki yutulur (form
 * gönderilmez). Harfli kod (Code 128) dize biçiminde yalnız okutma kutusunda tanınır.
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
      // Yutulanlar, geldiklerinde odakta olan kutuya geri yazılır (arada odak başka kutuya geçmiş olabilir)
      if (k.geriYaz) kutuyaYaz(k.geriYazSira !== undefined ? (anliklar.get(k.geriYazSira)?.el ?? null) : document.activeElement, k.geriYaz);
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

    /** Okutma kutusu dışındaki kutuya dize biçiminde gelen son okutmanın zamanı: ardından gelen Enter/Tab son ektir */
    let sonMetin: number | null = null;
    /** İptal edilemeyen beforeinput: metin düştükten sonra input olayında geri alınır */
    let bekleyen: { anlik: KutuAnligi | null; data: string } | null = null;

    const metinOnce = (e: InputEvent) => {
      const el = e.target;
      if (!(el instanceof Element) || el.closest("[data-barkod-kutusu]")) return;
      // Elle yazmaya açık kutu: yalnız barkoda benzeyen sayı (sözcük önerisi, yapıştırma okutma değildir)
      if (!tekSeferdeMetinMi(e.inputType, e.data, { siki: true })) return;
      const data = e.data ?? "";
      sonMetin = e.timeStamp;
      if (e.cancelable) {
        e.preventDefault();
        e.stopImmediatePropagation();
        okut(data, e.timeStamp);
      } else {
        bekleyen = { anlik: anlikOf(el), data };
      }
    };
    const metinSonra = (e: Event) => {
      if (!bekleyen) return;
      const b = bekleyen;
      bekleyen = null;
      if (b.anlik) anligaDon(b.anlik);
      okut(b.data, e.timeStamp);
    };
    const okut = (kod: string, zaman: number) => {
      isleyici.tekrarSustur = ref.current.tekrarSustur ?? true;
      sonucuBildir(isleyici.isle(kod, "metin", zaman), ref.current);
    };

    const tusa = (e: KeyboardEvent) => {
      if (e.keyCode !== 229 && e.key !== "Unidentified" && e.key !== "Process") {
        const sonek = (e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
        const gec = sonek && metinSonekiMi(sonMetin, e.timeStamp);
        sonMetin = null;
        if (gec) {
          // Dize biçimindeki okutmanın son eki: form gönderilmez, odak kaymaz
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
      }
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
    window.addEventListener("beforeinput", metinOnce, { capture: true });
    window.addEventListener("input", metinSonra, { capture: true });
    return () => {
      window.removeEventListener("keydown", tusa, { capture: true });
      window.removeEventListener("beforeinput", metinOnce, { capture: true });
      window.removeEventListener("input", metinSonra, { capture: true });
      if (zamanlayici !== undefined) clearTimeout(zamanlayici);
      algilayici.sifirla();
      anliklar.clear();
    };
  }, [etkin]);
}
