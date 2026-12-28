import { baglantiSinifi } from "@/server/db/kapali";

/** İki deneme arası: uyanan ya da yeniden başlayan veritabanına biraz süre */
export const BIR_DAHA_ARA_MS = 3_000;

/**
 * Sabah işlerinin bir adımını çalıştırır; veritabanı bağlantısı yüzünden düşerse, süre kaldıysa kısa bir aradan sonra bir kez
 * daha dener (sürücünün kendi yeniden denemesi, db/retry.ts, birkaç saniyelik kapanmayı aşamaz). Adımlar ikinci kez çalışınca
 * aynı şeyi ikinci kez göndermez (docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa). Sıradan hatada yeniden denenmez; `hepsi`
 * yalnız okuyan adım için (hesapların listesi): hangi hata olursa olsun. `sonAn`: ikinci deneme en geç bu anda başlar. İkinci
 * hata çağırana fırlar.
 */
export async function birDaha<T>(is: () => Promise<T>, o: { sonAn: number; ara?: number; hepsi?: boolean }): Promise<T> {
  try {
    return await is();
  } catch (e) {
    const ara = o.ara ?? BIR_DAHA_ARA_MS;
    const sinif = baglantiSinifi(e);
    if ((sinif === null && !o.hepsi) || Date.now() + ara > o.sonAn) throw e;
    console.warn(`[cron] adım düştü (${sinif ?? (e as Error).name}), bir kez daha deneniyor`);
    await new Promise((r) => setTimeout(r, ara));
    return is();
  }
}
