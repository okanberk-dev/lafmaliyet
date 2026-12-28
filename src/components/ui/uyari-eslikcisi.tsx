"use client";

import { usePathname } from "next/navigation";
import { isValidElement, useEffect, useRef, type ReactNode } from "react";
import { toast, useSonner, type ExternalToast, type ToastT } from "sonner";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import type { Dil } from "@/lib/dil";
import { uyariDogumu, type UyariDogumu } from "@/lib/uyari/baglam";
import { kodsuzCumle, sonucuKesin, uyariCevir, uyariOku } from "@/lib/uyari/cumle";
import type { UyariKodu } from "@/lib/uyari/uyari-metin";

import { KodluMetin } from "./kodlu-metin";
import { KopyaKutusu, KopyalaDugmesi } from "./uyari-kopyala";

const INTERNET_YOK: UyariKodu = "P-201";
/** Kendiliğinden kapanan uyarı çıktığından beri en az bu kadar okunur */
export const EN_AZ_OKUMA_MS = 4000;

/**
 * Açık kodlu uyarı: gösterilen metni (ekranın dilinde), çıktığı an ve yer, çıktığı sırada kişinin kaçıncı dokunuşunda olunduğu.
 * `kalici`: bir şey yapılmış olabilir (cümle öyle diyor ya da kod açıklamada, başlıkta işin yapılan adımı): kişi kapatır.
 * `yaz`: kartı çıktığı hâliyle yeniden yazar
 */
interface Kart {
  metin: string;
  kod: UyariKodu;
  dogum: UyariDogumu;
  dokunus: number;
  kalici: boolean;
  yaz: () => void;
}

/** Eşlikçinin aklında tuttuğu: açık kodlu uyarılar, görülen başarı bildirimleri, kişinin ekrana dokunma sayısı ve okuma saatleri */
interface Bellek {
  kartlar: Map<ToastT["id"], Kart>;
  basarilar: WeakSet<ToastT>;
  dokunus: number;
  saatler: Set<number>;
}

const bizim = (x: ReactNode | ToastT["action"]): boolean => isValidElement(x) && x.type === KopyalaDugmesi;
const kutusu = (x: unknown) => (isValidElement(x) && x.type === KopyaKutusu ? (x.props as Parameters<typeof KopyaKutusu>[0]) : null);
/** Yazı; eşlikçinin çizdiği cümle ve panoya alınamayan metnin kutusunun üstünde duran yazı da */
const metni = (x: ToastT["title"]): string | null => {
  const yazi = kutusu(x)?.ustunde ?? x;
  if (isValidElement(yazi) && yazi.type === KodluMetin) return (yazi.props as Parameters<typeof KodluMetin>[0]).metin;
  return typeof yazi === "string" ? yazi : null;
};

/** Bildirimin kodu taşıyan metni: başlığı ya da (başlık "Kaydedilemedi" gibi bir özetse) açıklaması. `yeni`: çağıran az önce yazdı */
function kodluYer(t: ToastT): { yer: "title" | "description"; metin: string; yeni: boolean } | null {
  for (const yer of ["title", "description"] as const) {
    const metin = metni(t[yer]);
    if (metin && uyariOku(metin)) return { yer, metin, yeni: typeof t[yer] === "string" };
  }
  return null;
}

/** Aynı id'li açık bildirimi türünü değiştirmeden günceller (sonner eski alanların üstüne yazar) */
function guncelle(t: ToastT, baslik: ToastT["title"], veri: ExternalToast) {
  const yaz = t.type === "error" || t.type === "warning" || t.type === "success" || t.type === "info" ? toast[t.type] : toast.message;
  yaz(baslik, { ...veri, id: t.id });
}

/** Panelin ve konsolun oturumlu sayfaları; giriş, davet ve müşterinin menüsü değil */
const oturumlu = (yol: string | null): boolean => /^\/(?:panel|yonetim(?!\/(?:giris|parola)))(?:\/|$)/.test(yol ?? "");

/**
 * Kodlu bildirimin eşlikçisi: Toaster'ın yanında bir kez çizilir, `toast.error(sonuc.error)` yazan yüzlerce yere dokunmadan
 * metninin sonunda kod olan her bildirimi (docs/UYARILAR.md) süresinden bağımsız açık tutar ve "Kopyala" ekler. Eylem yuvası
 * doluysa ("Yenile") Kopyala ikinci yuvaya girer. Aynı uyarı yinelenirse yalnız sonuncusu kalır (kendi kimliğini taşıyan
 * `kalici` kartlar ayrı kayıtlarındır, birbirinin yinelenmesi sayılmaz); aynı id sonradan kodsuz bir metin alırsa
 * ("Kaydedildi") bildirim sıradan süresine döner. İstek göndermez.
 *
 * Uyarı kişi kapatınca kapanır. "Yapılmış olabilir" diyen ya da yarıda kalan işi anlatan uyarıyı (`kalici`) başka işin başarısı,
 * sayfanın değişmesi ve internetin gelmesi kapatmaz: kişi görmeden giderse aynı kaydı ikinci kez girer. Onu yalnız kişi ya da
 * aynı kimlikle çıkan yeni sonuç (aynı kaydın başarısı) kaldırır; aynı kaydın hiç gitmeyen ya da kesin düşen yeni denemesi
 * ("Kaydedilmedi") kaldırmaz, kart eski hâline yazılır (cumle.ts › yeniDeneme). "Kaydedilmedi" diyen ya da yalnız okuyan işin uyarısı ise
 * kendiliğinden kapanır, çıktığından beri en az EN_AZ_OKUMA_MS durduktan sonra:
 * - internet gelince "internet yok" (P-201);
 * - kişi uyarıdan sonra ekrana dokunduysa ve ardından bir iş başarılı olduysa ya da sayfa değiştiyse. Dokunulmadıysa kapanmaz:
 *   aynı işin başka adımının başarısı ya da panelin kendi yönlendirmesi, okunmamış uyarıyı silmesin.
 * Çıkışta (panelin dışındaki sayfada) her bildirim kapanır: ortak cihazda sıradaki kişi öncekinin uyarısını görmez.
 */
export function UyariEslikcisi() {
  const { toasts } = useSonner();
  const dil = useSayfaDili();
  const yol = usePathname();
  const oncekiYol = useRef(yol);
  const bellek = useRef<Bellek>({ kartlar: new Map(), basarilar: new WeakSet(), dokunus: 0, saatler: new Set() });

  useEffect(() => {
    const b = bellek.current;
    // Uyarıyı okumak, kopyalamak ya da yığını açmak onu eskitmez
    const dokundu = (e: Event) => {
      const hedef = e.target as { closest?: (s: string) => unknown } | null;
      if (!hedef?.closest?.("[data-toast-host]")) b.dokunus += 1;
    };
    const internetVar = () => {
      for (const [id, k] of b.kartlar) if (k.kod === INTERNET_YOK) okununcaKapat(b, id, k);
    };
    document.addEventListener("pointerdown", dokundu, true);
    document.addEventListener("keydown", dokundu, true);
    // Tarayıcının geri düğmesi sayfaya dokunuş göndermez
    window.addEventListener("popstate", dokundu);
    window.addEventListener("online", internetVar);
    return () => {
      document.removeEventListener("pointerdown", dokundu, true);
      document.removeEventListener("keydown", dokundu, true);
      window.removeEventListener("popstate", dokundu);
      window.removeEventListener("online", internetVar);
      b.saatler.forEach((s) => window.clearTimeout(s));
      b.saatler.clear();
    };
  }, []);

  useEffect(() => {
    esle(toasts, bellek.current, dil);
  }, [toasts, dil]);

  useEffect(() => {
    if (oncekiYol.current === yol) return;
    const cikildi = oturumlu(oncekiYol.current) && !oturumlu(yol);
    oncekiYol.current = yol;
    if (cikildi) toast.dismiss();
    else eskileriKapat(bellek.current);
  }, [yol]);

  return null;
}

/** Kişinin son dokunuşundan önce çıkmış uyarılar kapanır (sonucu belirsiz olanlar kalır) */
function eskileriKapat(b: Bellek): void {
  for (const [id, k] of b.kartlar) if (k.dokunus < b.dokunus) okununcaKapat(b, id, k);
}

/** En az okuma süresi dolunca hâlâ aynı uyarı duruyorsa kapatır; "internet yok" uyarısını yalnız internet varsa */
function okununcaKapat(b: Bellek, id: ToastT["id"], k: Kart): void {
  if (k.kalici) return;
  const kalan = Math.max(0, EN_AZ_OKUMA_MS - (Date.now() - (k.dogum.an as Date).getTime()));
  const saat = window.setTimeout(() => {
    b.saatler.delete(saat);
    if (b.kartlar.get(id) === k && (k.kod !== INTERNET_YOK || navigator.onLine !== false)) toast.dismiss(id);
  }, kalan);
  b.saatler.add(saat);
}

function esle(toasts: readonly ToastT[], b: Bellek, dil: Dil): void {
  const { kartlar } = b;
  const acik = new Set(toasts.map((t) => t.id));
  for (const id of kartlar.keys()) if (!acik.has(id)) kartlar.delete(id);
  // Yeni bildirim listenin başındadır: aynı cümlenin öncekileri kapanır (kart yığını düğmeleri örtmesin)
  const gorulen = new Set<string>();
  let basardi = false;
  for (const t of toasts) {
    const k = kodluYer(t);
    if (!k) {
      if (t.type === "success" && !b.basarilar.has(t)) {
        b.basarilar.add(t);
        basardi = true;
      }
      // Aynı id artık kodsuz bir metin taşıyor: süresizlik, Kopyala ve kutusu ona kalmasın
      if (kartlar.delete(t.id) && t.type !== "loading") {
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
    const eski = kartlar.get(t.id);
    const kalici = k.yer === "description" || !sonucuKesin(metin);
    if (eski?.kalici && k.yeni && !kalici) {
      eski.yaz();
      continue;
    }
    // Kod açıklamadaysa başlık işin adıdır ("Fiş kaydedilemedi"): başka işin aynı nedenle düşmesi yinelenme değildir
    const cumle = `${k.yer === "description" ? (metni(t.title) ?? "") : ""}\n${kodsuzCumle(metin)}`;
    // Çağıranın kimliği yazıdır, sonner'ın verdiği sayı: kimlikli belirsiz kart kendi kaydınındır, tek karta inmez
    if (!kalici || typeof t.id === "number") {
      if (gorulen.has(cumle)) {
        toast.dismiss(t.id);
        continue;
      }
      gorulen.add(cumle);
    }
    if (eski?.metin === metin && !k.yeni) continue;
    const { kod, kayit } = uyariOku(metin)!;
    const dogum = eski && !k.yeni ? eski.dogum : uyariDogumu();
    const kodluMetin = <KodluMetin metin={metin} />;
    const baslik = k.yer === "title" ? kodluMetin : t.title;
    const aciklama = k.yer === "description" ? kodluMetin : typeof t.description === "function" ? t.description() : t.description;
    const dugme = (
      <KopyalaDugmesi
        key={metin}
        kod={kod}
        kayit={kayit}
        dogum={dogum}
        gorunum="bildirim"
        kutu={(yazi) => guncelle(t, baslik, { description: <KopyaKutusu metin={yazi} ustunde={aciklama} /> })}
      />
    );
    const yuva = t.action && !bizim(t.action) ? { action: t.action, cancel: dugme } : { action: dugme, cancel: bizim(t.cancel) ? undefined : t.cancel };
    const yaz = () => guncelle(t, baslik, { duration: Infinity, description: k.yer === "description" ? kodluMetin : t.description, ...yuva });
    // Ekranın dili değiştiyse aynı uyarı (kaydın kendisi: okuma saati işliyor olabilir), aynı doğum
    const kart: Kart = eski && !k.yeni ? Object.assign(eski, { metin, yaz }) : { metin, kod, dogum, dokunus: b.dokunus, kalici, yaz };
    kartlar.set(t.id, kart);
    if (kod === INTERNET_YOK && navigator.onLine !== false) okununcaKapat(b, t.id, kart);
    yaz();
  }
  if (basardi) eskileriKapat(b);
}
