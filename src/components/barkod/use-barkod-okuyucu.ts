"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { kutudaMetinOkutmasi, metinSonekiMi, OkutmaAlgilayici, tekSeferdeMetinMi, type AlgilayiciKarari, type OlayAni } from "@/lib/barkod/algilayici";
import { OkutmaIsleyici, type Okutma, type OkutmaHatasi } from "@/lib/barkod/okutma";

import { sonucuBildir, type Bekletilen, type KameraOkutDonusu } from "./geri-bildirim";
import { anligaDon, anlikOf, kutuyaYaz, odaktakiAnlik, type KutuAnligi } from "./kutu-deger";
import { okuyucuyuAl, pencereOkuyor, pencereOkuyucusunuDinle } from "./pencere-okuyucusu";

/*
 * Sayfa düzeyinde barkod okuyucu dinleyicisi (KP-47a; docs/BARKOD.md › Okutma nasıl tanınır): klavye gibi çalışan
 * okuyucunun (USB, Bluetooth, ZEBRA TC21 DataWedge "Send characters as events") tuşlarını pencerede, yakalama aşamasında
 * dinler. Okuyucu patlaması algılanınca olaylar yutulur ve odaktaki kutuya yazılmaz; okutma kesinleşince kutu patlamanın
 * başındaki değerine ve seçimine döner (ilk karakterler okuyucu olduğu anlaşılmadan düşmüş olabilir). İnsan yazımı olduğu
 * gibi kutuya düşer. Okutma biçim ve sağlama hanesiyle çözülür, aynı kodun kısa sürede tekrarı susturulur
 * (src/lib/barkod). Ses ve titreşim ekranın yanıtıyla: kabulde kısa bip, okunamayınca, bulunamayınca ve katalogda yoksa pes iki
 * ton (kapatılabilir; geri-bildirim.ts › sonucuBildir).
 *
 * Yalnız perakende şubede etkin olur (src/lib/barkod/etkin.ts okuyucuEtkin); `etkin` false iken hiçbir dinleyici kurulmaz.
 * DataWedge'in dize biçimi tuş olayı göndermez (metin odaktaki kutuya tek seferde girer): onu okutma kutusu karşılar
 * (okutma-kutusu.tsx). Okutma kutusu dışında bir kutu odaktayken dize biçiminde gelen barkod o kutuya yazılmaz: kanca onu
 * okutma sayar, ardından gelen Enter ya da Tab son eki yutulur (form gönderilmez). Sayı kutusunda (adet: type=number,
 * inputmode numeric / decimal) tek seferde gelen en az 6 karakterlik her metin barkoddur; öbür yazı kutularında yalnız 8,
 * 12 ya da 13 haneli sayı (harfli ya da başka uzunlukta kod sözcük önerisinden ayrılamaz, kutuya yazılır). Telefon,
 * e-posta, tarih gibi kutular (type, inputmode, autocomplete) ve `data-barkod-yok` işaretli kutular (fatura no, belge no)
 * bu kuralın dışındadır (kutudaMetinOkutmasi, barkodDisiKutu): ekran klavyesinin pano önerisiyle ya da sesle gelen numara
 * kutuya yazılır.
 *
 * Sessizlik zamanlayıcısı işlenme saatiyle kurulur (son karakterin işlendiği an + SESSIZLIK_MS + SESSIZLIK_PAYI_MS); kopma
 * tuş damgalarıyla. Android'de tuş damgasından 10-30 ms sonra işlenir: zamanlayıcı damgaya kurulsaydı 100 ms'den kısa
 * takılmada kodu bölerdi; pay, takılmadan sonra gecikme birkaç ms büyüyünce de kodu bölmez.
 *
 * Mağazanın okutma belgesinde betikler inmeden okutulanlar (src/lib/perakende/erken-okutma.ts) dinleyici kurulunca aynı
 * algılayıcıdan sırayla geçer: sayfa bir okutmanın ortasında hazır olsa da kod bölünmez.
 */

declare global {
  interface Window {
    /** Betikler inmeden gelen tuş ve metin olayları; bir kez alınır */
    __erkenOkutma?: () => (KeyboardEvent | InputEvent)[];
  }
}

export interface BarkodOkuyucuSecenekleri {
  /** Dinleyici kurulsun mu (okuyucuEtkin(şube)); false iken hiçbir şey dinlenmez */
  etkin: boolean;
  /** Ekran hazır olana kadar okunanların biriktiği sıra (geri-bildirim.ts › sonucuBildir) */
  bekletilen?: Bekletilen;
  /** Okutma geldi. Ekranın yanıtı sesi seçer (src/lib/barkod/yanit.ts); ürünü sunucuda arayan ekran söz döndürür */
  onOkut: (okutma: Okutma) => KameraOkutDonusu;
  /** Okunamadı (EAN/UPC sağlama hanesi tutmadı ya da metin barkod olamaz) */
  onHata?: (hata: OkutmaHatasi) => KameraOkutDonusu;
  /** Okunamayan kodu ekran katalogdan tanıyor mu: tanınan kod okutma sayılır (geri-bildirim.ts › taninanOkutma) */
  taniyor?: (kod: string) => boolean;
  /** Ekran şu an okutma yazmıyor: hata sesi çalar, `onOkut` nedenini yazar */
  almaz?: () => boolean;
  /** Aynı kodun art arda okutulması susturulsun mu (varsayılan true; sayımda bilinçli tekrar için false) */
  tekrarSustur?: boolean;
  /** Bu bir pencerenin okuyucusu: açıkken sayfanınki dinlemez (pencere-okuyucusu.ts) */
  pencere?: boolean;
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
  const { pencere = false } = secenekler;
  const alindi = useSyncExternalStore(pencereOkuyucusunuDinle, pencereOkuyor, () => false);
  const etkin = secenekler.etkin && (pencere || !alindi);
  const al = secenekler.etkin && pencere;
  useEffect(() => (al ? okuyucuyuAl() : undefined), [al]);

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
      // z işlenme saatindedir (son karakterin işlendiği an + SESSIZLIK_MS + pay), performance.now() ile aynı saat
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

    /** Okutma kutusu dışındaki kutuya dize biçiminde gelen son okutmanın anı: ardından işlenen ilk Enter/Tab son ektir */
    let sonMetin: OlayAni | null = null;
    /** İptal edilemeyen beforeinput: metin düştükten sonra input olayında geri alınır */
    let bekleyen: { anlik: KutuAnligi | null; data: string } | null = null;

    const metinOnce = (e: InputEvent) => {
      const el = e.target;
      if (!(el instanceof Element) || el.closest("[data-barkod-kutusu]")) return;
      // Sayı kutusu: en az 6 karakterlik her metin; öbür yazı kutusu: yalnız barkoda benzeyen sayı (sözcük önerisi,
      // yapıştırma okutma değildir); telefon, e-posta, tarih ve işaretli kutu: pano önerisiyle gelen numara kutuya yazılır
      const nitelik = (ad: string) => el.getAttribute(ad);
      const kutu = { tur: el instanceof HTMLInputElement ? el.type : null, kip: nitelik("inputmode"), tamamlama: nitelik("autocomplete"), isaretli: el.closest("[data-barkod-yok]") !== null };
      if (!kutudaMetinOkutmasi(e.inputType, e.data, kutu)) return;
      const data = e.data ?? "";
      sonMetin = { zaman: e.timeStamp, islenme: performance.now() };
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

    /** Tuş yutuldu mu */
    const tusa = (e: KeyboardEvent): boolean => {
      const islenme = performance.now();
      if (e.keyCode !== 229 && e.key !== "Unidentified" && e.key !== "Process") {
        const sonek = (e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
        const gec = sonek && metinSonekiMi(sonMetin, { zaman: e.timeStamp, islenme });
        sonMetin = null;
        if (gec) {
          // Dize biçimindeki okutmanın son eki: form gönderilmez, odak kaymaz
          e.preventDefault();
          e.stopImmediatePropagation();
          return true;
        }
      }
      const k = algilayici.tus({
        key: e.key,
        zaman: e.timeStamp,
        islenme,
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
      return k.yut;
    };

    // Betikler inmeden gelenler: okutma çıkmazsa kutuda durdurulan karakter yazılır, silme siler, Enter elle yazılanı gönderir
    for (const e of window.__erkenOkutma?.() ?? []) {
      const kutu = e.target instanceof Element ? e.target : null;
      const durduruldu = e.defaultPrevented;
      if (!(e instanceof InputEvent)) {
        if (tusa(e) || !durduruldu) continue;
        const a = anlikOf(kutu);
        if (e.key.length === 1) kutuyaYaz(kutu, e.key);
        else if (e.key === "Backspace" && a?.tur === "yazi") anligaDon({ ...a, deger: a.deger.slice(0, -1), bas: null, son: null });
        else if (e.key === "Enter") kutu?.dispatchEvent(new KeyboardEvent("keydown", e));
        continue;
      }
      if (!kutu?.closest("[data-barkod-kutusu]")) {
        metinOnce(e);
        metinSonra(e);
        continue;
      }
      const data = e.data ?? "";
      if (tekSeferdeMetinMi(e.inputType, data)) {
        const a = anlikOf(kutu);
        // İptal edilemeyen metin kutuya düşmüştür
        if (!durduruldu && a?.tur === "yazi") anligaDon({ ...a, deger: a.deger.replace(data, ""), bas: null, son: null });
        sonMetin = { zaman: e.timeStamp, islenme: performance.now() };
        okut(data, e.timeStamp);
      } else if (durduruldu) kutuyaYaz(kutu, data);
    }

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
