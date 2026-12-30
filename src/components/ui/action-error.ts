"use client";

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { useCallback, useTransition } from "react";
import { toast } from "sonner";

import { sayfaDili } from "@/components/dil/dil-saglayici";
import { reportClientError } from "@/lib/client-error-report";
import type { Dil } from "@/lib/dil";
import { istekCumlesi, kodlu, type IstekTuru } from "@/lib/uyari/cumle";
import { agHatasi, cevrimdisi, istekHatasi, type TarayiciHatasi } from "@/lib/uyari/siniflandir";
import { kapaliSinifi } from "@/lib/veritabani-kapali";
import type { ActionResult } from "@/server/actions/util";

import { kitMetin } from "./kit-metin";

/**
 * Sunucu eylemi yanıt yerine hata atarsa (ağ kesildi, sunucuya ulaşılamadı ya da panel yeniden yayınlandı ve sayfa
 * eski): sayfa hata ekranına düşmez, formda yazılanlar yerinde kalır, bildirim çıkar. Eylemlerin kendi hataları
 * (attempt → { ok: false }) bundan geçmez; onlar zaten yanıt olarak gelir. Yönlendirme gibi Next'in kendi hataları
 * geri atılır. Kontrol listesi formu (src/app/panel/kontrol/[id]/run-form.tsx) aynı metinleri kullanır.
 *
 * Metinler uyarı kodlarından (docs/UYARILAR.md; src/lib/uyari/cumle.ts). "Kaydedilmedi" yalnız iki durumda yazılır: cihaz
 * istek gitmeden çevrimdışıydı (P-201) ya da sunucu eylemi tanımadı (P-204). Yanıt gelmediyse (P-202) kayıt yapılmış
 * olabilir; "kaydedilemedi" denirse kişi aynı kaydı ikinci kez girer.
 */
const yanitsiz = (tur: IstekTuru) => istekCumlesi({ kod: "P-202", kayit: null, kapali: null }, tur, "tr");
export const STALE_TEXT = istekCumlesi({ kod: "P-204", kayit: null, kapali: null }, "kayit", "tr");
/** Formun kendi satırında (kayıt değil: giriş, parola onayı) ve kayıt olmayan okumalarda (yenile) */
export const UNREACHABLE_TEXT = yanitsiz("oku");
/** Gönderen eylemlerde (deneme bildirimi, kasa e-postası, erişim e-postası): ortada kaydedilemeyen bir şey yok */
export const SEND_OFFLINE_TEXT = yanitsiz("gonder");
/**
 * Yeni kayıt açan ya da ekleyen eylemlerde (tekrarı ikinci bir kayıt yazar): istek sunucuya ulaşıp kaydedildikten
 * sonra yanıt yolda kaybolmuş olabilir. "Kaydedilemedi" denip form açık kalırsa ikinci dokunuş aynı kaydı iki kez yazar.
 */
const belkiKaydedildi = (dil: Dil) => kodlu(kitMetin(dil).eylem.belkiKaydedildi, "P-202", null, dil);
export const MAYBE_SAVED_TEXT = belkiKaydedildi("tr");

/**
 * Bildirimin seçenekleri. `id`: art arda dokunuşlar üst üste yığılmaz. `maybeSaved`: eylem yeni kayıt açar ya da
 * ekler (yeni satır, ekleme kipinde içe aktarma); bağlantı koparsa MAYBE_SAVED_TEXT ve "Yenile" çıkar. `offline`: kayıt
 * olmayan eylemin türü, yukarıdaki sabitle söylenir (gönderen: SEND_OFFLINE_TEXT, okuyan: UNREACHABLE_TEXT). `once`: işin
 * önceki adımında yapılan (adim); bildirimin başlığı olur, düşen adımın cümlesi altına yazılır.
 */
export type ActionToastOptions = { id?: string | number; maybeSaved?: boolean; offline?: string; once?: string | null };

const optionsOf = (o?: string | number | ActionToastOptions): ActionToastOptions => (typeof o === "object" ? o : { id: o });
const turu = (offline: string | undefined): IstekTuru => (offline === SEND_OFFLINE_TEXT ? "gonder" : offline === UNREACHABLE_TEXT ? "oku" : "kayit");

/** Tarayıcının ağ hatası (src/lib/uyari/siniflandir.ts) */
export const isNetworkError = agHatasi;

/**
 * Atılan eylem hatasının türü, bildirim çıkarmadan kendi yerinde gösterenler için (zil, okuma pencereleri): panel
 * güncellendi (sayfa yenilenmeli) ya da istek düştü (yeniden denenebilir). Next'in kendi hataları geri atılır.
 */
export function actionFailure(e: unknown): "stale" | "failed" {
  unstable_rethrow(e);
  return unstable_isUnrecognizedActionError(e) ? "stale" : "failed";
}

/**
 * Hatanın nedeni; tanınmayan hata tarayıcının günlüğüne de yazılır. Sunucuda oluştuysa kaydı oradadır; bu ekranda oluştuysa
 * (P-901) hata kaydına gönderilir ve numarası bildirimde yazar (sayfa başına sınırlı, aynı hata bir kez: client-error-report)
 */
function nedeni(e: unknown, gitmedi: boolean): TarayiciHatasi {
  const h = istekHatasi(e, { gitmedi });
  if (h.kod === "P-900" || h.kod === "P-901") console.error(e);
  return h.kod === "P-901" ? { ...h, kayit: reportClientError("rejection", e, "P-901") } : h;
}

/**
 * Atılan eylem hatasının metni, bildirim yerine formun kendi hata satırında gösterenler için (parola penceresi, giriş
 * formları). `tur`: "kayit" ise yapılmış olabileceği de yazılır. Next'in kendi hataları (yönlendirme) geri atılır.
 */
export function actionErrorText(e: unknown, tur: IstekTuru = "oku", gitmedi = false): string {
  unstable_rethrow(e);
  return istekCumlesi(nedeni(e, gitmedi), tur, sayfaDili());
}

/**
 * Eylemi geçişsiz çağıranlar için (düğmenin kendi `busy` durumu, pencere, iyimser satır): eylem atarsa (ağ kesildi,
 * panel güncellendi) bildirim çıkar ve `undefined` döner; çağıran düğmeyi bırakır, pencere ve yazılanlar yerinde kalır,
 * iyimser değişikliği geri alır. Eylemin kendi hatası (`{ ok: false }`) yanıt olarak gelir, bundan geçmez. Next'in
 * kendi hataları (yönlendirme) geri atılır.
 */
export async function tryAction<T>(fn: () => Promise<T>, options?: string | number | ActionToastOptions): Promise<T | undefined> {
  const oncesinde = cevrimdisi();
  try {
    return await fn();
  } catch (e) {
    toastUnreachable(e, options, oncesinde && cevrimdisi());
    return undefined;
  }
}

/**
 * Hatasını bildirim yerine kendi satırında gösteren ekranlar için: eylem atarsa (ağ kesildi, panel güncellendi) o da eylemin
 * ret yanıtı gibi döner, metni nedenini ve kodu söyler (actionErrorText). Yanıtı gelmeyen kayıt "yapılmış olabilir" der.
 */
export async function eylemSonucu<T extends { ok: boolean }>(fn: () => Promise<T>, tur: IstekTuru): Promise<T | { ok: false; error: string }> {
  const oncesinde = cevrimdisi();
  try {
    return await fn();
  } catch (e) {
    return { ok: false, error: actionErrorText(e, tur, oncesinde && cevrimdisi()) };
  }
}

/**
 * Birkaç eylemden oluşan işin bir adımı (borcu geri al: önce ödeme, sonra borç): eylemin kendi hatası da atılan hata da
 * bildirim olur, sonuç gelmezse `undefined` döner ve iş orada durur. `once`: bu adımdan önce ne yapıldı ("Ödeme silindi, borç
 * silinirken sorun çıktı"); verilmezse yalnız son adımın "Kaydedilmedi"si okunur ve kişi hiçbir şey yapılmadı sanır.
 */
export async function adim<T>(fn: () => Promise<ActionResult<T>>, once?: string | null): Promise<{ data: T } | undefined> {
  const r = await tryAction(fn, { once });
  if (!r) return undefined;
  if (r.ok) return { data: r.data };
  adimHatasi(r.error, once);
  return undefined;
}

/** Adımın kendi hata metni (`adim` kendisi gösterir; eylemin "olmadı" anlamına gelen yanıtı için ayrıca çağrılır) */
export function adimHatasi(hata: string, once?: string | null): void {
  const [error, ek] = once ? [once, { description: hata }] : [hata, undefined];
  toast.error(error, ek);
}

/** Panel veritabanına ulaşamadığı için düşen form eyleminin hata kodu (src/lib/veritabani-kapali.ts) */
export interface KapaliDurum {
  kapali?: string;
}

/**
 * useActionState'in eylemi atarsa (ağ kesildi, panel güncellendi) React hatayı en yakın hata sınırına atar ve sayfa
 * hata ekranına düşer. Bu sarmalayıcıyla form önceki durumunda kalır, hata formun kendi `error` satırında görünür
 * (yönlendirme gibi Next'in kendi hataları geri atılır). Bileşenin dışında, modül düzeyinde bir kez sarılır.
 *
 * React eylemden sonra denetimsiz formu boşaltır; alanları `defaultValue={state.x}` ile dolan form için `recover`
 * gönderilen değerleri duruma geri koyar (giriş formu: yazılan e-posta). Yoksa atılan eylemde yazılanlar silinir.
 *
 * Eylem veritabanına ulaşamadıysa satır nedeni söyler, hatanın kodu `kapali`da durur (giriş formlarının kutusu bununla
 * çizilir: src/app/giris/auth-ui.tsx › AuthError); kod eyleme geri gönderilmez, sonraki sonuçta kalmaz.
 */
export function catchingFormAction<S extends { error?: string }, P>(
  action: (state: S, payload: P) => Promise<S>,
  recover?: (payload: P) => Partial<S>,
): (state: S & KapaliDurum, payload: P) => Promise<S & KapaliDurum> {
  return async (state, payload) => {
    const onceki = { ...state };
    delete onceki.kapali;
    const oncesinde = cevrimdisi();
    try {
      return await action(onceki, payload);
    } catch (e) {
      const kod = (e as { digest?: unknown } | null)?.digest;
      const sinif = kapaliSinifi(kod);
      if (sinif) {
        const m = kitMetin(sayfaDili()).hata.kapali;
        return { ...onceki, ...recover?.(payload), error: `${m.baslik}. ${m.neden[sinif]} ${m.veri}`, kapali: String(kod) };
      }
      return { ...onceki, ...recover?.(payload), error: actionErrorText(e, "oku", oncesinde && cevrimdisi()) };
    }
  };
}

/**
 * Atılan eylem hatasının bildirimi; seçenekler ActionToastOptions'ta (yalnız `id` de verilebilir). `gitmedi`: cihaz eylem
 * çağrılmadan önce de, düştüğünde de çevrimdışıydı (tryAction, useActionTransition bakar); doğrudan çağıran bilemez
 */
export function toastUnreachable(e: unknown, options?: string | number | ActionToastOptions, gitmedi = false): void {
  unstable_rethrow(e);
  const { id, maybeSaved, offline, once } = optionsOf(options);
  const dil = sayfaDili();
  const kit = kitMetin(dil);
  const reload = { label: kit.yenile, onClick: () => window.location.reload() };
  const h = nedeni(e, gitmedi);
  if (h.kod === "P-202" && maybeSaved) {
    toast.warning(belkiKaydedildi(dil), { id, action: reload });
    return;
  }
  const cumle = istekCumlesi(h, turu(offline), dil);
  const [error, ek] = once ? [once, { description: cumle }] : [cumle, {}];
  toast.error(error, { id, ...ek, ...(h.kod === "P-204" ? { duration: 30_000, action: reload } : {}) });
}

/**
 * useTransition gibi; geçişin içindeki eylem atarsa hata sayfayı düşürmez (toastUnreachable). Atılan noktadan sonraki
 * satırlar çalışmadığı için formu boşaltan kod da çalışmaz: yazılanlar ekranda kalır, yeniden denenir. Yeni kayıt
 * açan geçiş `{ maybeSaved: true }` verir (ActionToastOptions).
 */
export function useActionTransition(): [boolean, (fn: () => unknown, options?: ActionToastOptions) => void] {
  const [pending, start] = useTransition();
  const run = useCallback(
    (fn: () => unknown, options?: ActionToastOptions) =>
      start(async () => {
        const oncesinde = cevrimdisi();
        try {
          await fn();
        } catch (e) {
          toastUnreachable(e, options, oncesinde && cevrimdisi());
        }
      }),
    [start],
  );
  return [pending, run];
}
