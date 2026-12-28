"use client";

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { useCallback, useTransition } from "react";
import { toast } from "sonner";

import { sayfaDili } from "@/components/dil/dil-saglayici";
import { tasiniyorKoduMu, tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { kapaliSinifi } from "@/lib/veritabani-kapali";

import { kitMetin } from "./kit-metin";

/**
 * Sunucu eylemi yanıt yerine hata atarsa (ağ kesildi, sunucuya ulaşılamadı ya da panel yeniden yayınlandı ve sayfa
 * eski): sayfa hata ekranına düşmez, formda yazılanlar yerinde kalır, bildirim çıkar. Eylemlerin kendi hataları
 * (attempt → { ok: false }) bundan geçmez; onlar zaten yanıt olarak gelir. Yönlendirme gibi Next'in kendi hataları
 * geri atılır. Kontrol listesi formu (src/app/panel/kontrol/[id]/run-form.tsx) aynı metinleri kullanır.
 */
export const OFFLINE_TEXT = kitMetin.tr.eylem.kaydedilemedi;
export const STALE_TEXT = kitMetin.tr.eylem.guncellendi;
/** Formun kendi satırında (kayıt değil: giriş, parola onayı) ve kayıt olmayan okumalarda (yenile) */
export const UNREACHABLE_TEXT = kitMetin.tr.eylem.baglantiYok;
/** Gönderen eylemlerde (deneme bildirimi, kasa e-postası, erişim e-postası): ortada kaydedilemeyen bir şey yok */
export const SEND_OFFLINE_TEXT = kitMetin.tr.eylem.gonderilemedi;
/**
 * Yeni kayıt açan ya da ekleyen eylemlerde (tekrarı ikinci bir kayıt yazar): istek sunucuya ulaşıp kaydedildikten
 * sonra yanıt yolda kaybolmuş olabilir. "Kaydedilemedi" denip form açık kalırsa ikinci dokunuş aynı kaydı iki kez yazar.
 */
export const MAYBE_SAVED_TEXT = kitMetin.tr.eylem.belkiKaydedildi;

/**
 * Bildirimin seçenekleri. `id`: art arda dokunuşlar üst üste yığılmaz. `maybeSaved`: eylem yeni kayıt açar ya da
 * ekler (yeni satır, ekleme kipinde içe aktarma); bağlantı koparsa "Kaydedilemedi" yerine MAYBE_SAVED_TEXT ve "Yenile"
 * çıkar. `offline`: kayıt olmayan eylemin (gönder, yenile) bağlantı metni.
 */
export type ActionToastOptions = { id?: string | number; maybeSaved?: boolean; offline?: string };

const optionsOf = (o?: string | number | ActionToastOptions): ActionToastOptions => (typeof o === "object" ? o : { id: o });

/** Tarayıcının ağ hatası (Chrome "Failed to fetch", Firefox "NetworkError…", Safari "Load failed") */
export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError && /fetch|network|load failed/i.test(e.message);
}

/**
 * Atılan eylem hatasının türü, bildirim çıkarmadan kendi yerinde gösterenler için (zil, okuma pencereleri): panel
 * güncellendi (sayfa yenilenmeli) ya da istek düştü (yeniden denenebilir). Next'in kendi hataları geri atılır.
 */
export function actionFailure(e: unknown): "stale" | "failed" {
  unstable_rethrow(e);
  return unstable_isUnrecognizedActionError(e) ? "stale" : "failed";
}

/**
 * Atılan eylem hatasının metni, bildirim yerine formun kendi hata satırında gösterenler için (parola penceresi, giriş
 * formları). Next'in kendi hataları (yönlendirme) geri atılır.
 */
export function actionErrorText(e: unknown): string {
  unstable_rethrow(e);
  const m = kitMetin(sayfaDili()).eylem;
  const { guncellendi: STALE_TEXT } = m;
  if (unstable_isUnrecognizedActionError(e)) return STALE_TEXT;
  if (isNetworkError(e)) return m.baglantiYok;
  if (tasiniyorKoduMu(e)) return tasiniyorMetin(sayfaDili()).ileti;
  console.error(e);
  return m.tamamlanamadi;
}

/**
 * Eylemi geçişsiz çağıranlar için (düğmenin kendi `busy` durumu, pencere, iyimser satır): eylem atarsa (ağ kesildi,
 * panel güncellendi) bildirim çıkar ve `undefined` döner; çağıran düğmeyi bırakır, pencere ve yazılanlar yerinde kalır,
 * iyimser değişikliği geri alır. Eylemin kendi hatası (`{ ok: false }`) yanıt olarak gelir, bundan geçmez. Next'in
 * kendi hataları (yönlendirme) geri atılır.
 */
export async function tryAction<T>(fn: () => Promise<T>, options?: string | number | ActionToastOptions): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    toastUnreachable(e, options);
    return undefined;
  }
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
    try {
      return await action(onceki, payload);
    } catch (e) {
      const kod = (e as { digest?: unknown } | null)?.digest;
      const sinif = kapaliSinifi(kod);
      if (sinif) {
        const m = kitMetin(sayfaDili()).hata.kapali;
        return { ...onceki, ...recover?.(payload), error: `${m.baslik}. ${m.neden[sinif]} ${m.veri}`, kapali: String(kod) };
      }
      return { ...onceki, ...recover?.(payload), error: actionErrorText(e) };
    }
  };
}

/** Yukarıdaki sabitlerden biri (çağıran `offline` olarak verir) sayfanın dilinde; çağıranın kendi cümlesi olduğu gibi */
function eylemMetni(metin: string): string {
  const k = Object.entries(kitMetin.tr.eylem).find(([, v]) => v === metin)?.[0] as keyof typeof kitMetin.tr.eylem | undefined;
  return k ? kitMetin(sayfaDili()).eylem[k] : metin;
}

/** Atılan eylem hatasının bildirimi; seçenekler ActionToastOptions'ta (yalnız `id` de verilebilir) */
export function toastUnreachable(e: unknown, options?: string | number | ActionToastOptions): void {
  unstable_rethrow(e);
  const { id, maybeSaved, offline } = optionsOf(options);
  const kit = kitMetin(sayfaDili());
  const m = kit.eylem;
  const reload = { label: kit.yenile, onClick: () => window.location.reload() };
  if (unstable_isUnrecognizedActionError(e)) {
    // Eski eylem kimliği: istek eyleme ulaşmadı, hiçbir şey yazılmadı
    toast.error(m.guncellendi, { id, duration: 30_000, action: reload });
  } else if (isNetworkError(e) && maybeSaved) {
    toast.warning(m.belkiKaydedildi, { id, duration: 30_000, action: reload });
  } else if (isNetworkError(e)) {
    toast.error(offline ? eylemMetni(offline) : m.kaydedilemedi, { id });
  } else if (tasiniyorKoduMu(e)) {
    toast.error(tasiniyorMetin(sayfaDili()).ileti, { id });
  } else {
    console.error(e);
    toast.error(m.tamamlanamadi, { id });
  }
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
        try {
          await fn();
        } catch (e) {
          toastUnreachable(e, options);
        }
      }),
    [start],
  );
  return [pending, run];
}
