"use client";

import { KUYRUK_ONEKI, kisininBekleyeni, telefondakiKuyruklar } from "@/lib/perakende/sayim-kuyruk";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";

import { varsaTara } from "./sayim-depo";

/**
 * Çıkışta mağaza sayımının uyarısı (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Kuyruk): kişinin bu telefonda
 * gönderilmeyi bekleyen sayım okutması varsa çıkıştan önce sorulur (kuyruk silinmez; o hesapla yeniden girilip sayım açılınca
 * gider). Bekleyen yoksa (kafe hesapları, kuyruğu boş mağaza) soru yok, çıkış bugünkü gibi. Depo okunamazsa ya da 1,5 sn içinde
 * yanıt vermezse çıkış engellenmez. Profil menüsü bunu tembel yükler (kafe paketine girmez)
 */
export async function sayimCikisOnayi(kisi: number): Promise<boolean> {
  try {
    const kayitlar = await Promise.race([varsaTara(KUYRUK_ONEKI), new Promise<null>((r) => setTimeout(() => r(null), 1_500))]);
    if (!kayitlar) return true;
    const { n, dil } = kisininBekleyeni(telefondakiKuyruklar(kayitlar), kisi);
    if (!n) return true;
    return window.confirm(sayimMetinleri(dil).cikisUyarisi(n));
  } catch {
    return true;
  }
}
