import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";

import type { Dil } from "@/lib/dil";
import type { KapsamKisisi } from "@/lib/yonetici-kapsami";

/**
 * İsteğin tutucusu (docs/ROLLER.md › Şubelerle sınırlı yönetici; K20): oturum kapsamlı yöneticiyi bulunca kişiyi buraya
 * yazar, kapsamı süzen eşzamanlı yardımcılar (kıskaç) buradan okur. Kapsamsız hesapta yazılmaz ve aranmaz: bugünkü
 * davranış aynen.
 *
 * Tutucu önceden kurulur, oturum okuması kurmaz:
 * - sunucu eyleminde ve rota işleyicisinde `kisiDeposu` (`attempt` ve öbür eylem sarmalayıcıları `tutucuyla`, rotalar
 *   `kapsamliRota` ile sarılır);
 * - sayfa çiziminde React `cache` (çizimin bütün bileşenleri aynı nesneyi görür).
 *
 * İkisi de yoksa (sarılmamış eylem ya da rota) tutucu null'dur: kapsamlı yöneticinin oturumu açılmaz (`KapsamTutucusuYok`),
 * kapsam okunamadan "Tümü"ye düşülmez (kapalı kalır).
 *
 * "server-only" değildir: kıskaç (src/server/kapsam-kosulu.ts) betiklerin de yüklediği çekirdeklerde çalışır. İstemciye
 * giremez (node:async_hooks)
 */
export interface IstekTutucusu {
  /** Kapsamlı yönetici; dili seçtiyse ret metinleri için o da (src/server/branch-scope.ts › kapsamliKisi) */
  kisi?: KapsamKisisi & { locale?: Dil };
  /**
   * Bu istekte kapsamsız bir hesabın oturumu (ya da konsol oturumu) okundu. Şube kütüğünün süzgeci (src/server/branches.ts ›
   * listBranches) oturumu ikinci kez okumadan buna bakar
   */
  okundu?: true;
  /**
   * Yalnız sınırlı yöneticide, ilk okunan oturumla kurulur ve değişmez (src/server/auth/dal.ts): oturumu baştan okur, hesap hâlâ aynı
   * kişi ve aynı kapsam mı. Dakikaya yakın süren asistan akışı her araçtan önce sorar (src/server/ai/arac-kapisi.ts)
   */
  ayniKisi?: () => Promise<boolean>;
}

/** Eylemin ve rota işleyicisinin tutucusu */
export const kisiDeposu = new AsyncLocalStorage<IstekTutucusu>();

/** Sayfa çiziminin tutucusu: `cache` yalnız çizimde aynı nesneyi verir; eylemde ve rota işleyicisinde her çağrıda yenisini */
const cizimTutucusu = cache((): IstekTutucusu => ({}));

/** İsteğin tutucusu; kurulmamışsa null (eşzamanlı) */
export function istekTutucusu(): IstekTutucusu | null {
  const depo = kisiDeposu.getStore();
  if (depo) return depo;
  const cizim = cizimTutucusu();
  return cizim === cizimTutucusu() ? cizim : null;
}

/** `fn`'i tutucusu kurulmuş olarak çalıştırır; zaten kurulmuşsa (iç içe eylem) aynısını kullanır */
export function tutucuyla<T>(fn: () => T): T {
  return kisiDeposu.getStore() ? fn() : kisiDeposu.run({}, fn);
}

/** Oturum okuyan rota işleyicisinin sarmalayıcısı: gövde tutucusu kurulmuş olarak çalışır (imza aynen) */
export function kapsamliRota<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  return (...args: A) => tutucuyla(() => handler(...args));
}

/** Kapsamlı yöneticinin oturumu tutucusu kurulmamış bir bağlamda okundu: oturum verilmez, istek hata ile biter */
export class KapsamTutucusuYok extends Error {
  constructor() {
    super("Şubelerle sınırlı yöneticinin oturumu tutucusu kurulmamış bir bağlamda okundu (eylem ya da rota sarılmamış)");
    this.name = "KapsamTutucusuYok";
  }
}
