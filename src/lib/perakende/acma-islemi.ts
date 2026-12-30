/** Belge açma isteğinin işlem numarası ve hangi bilgilerle gittiği */
export interface AcmaIslemi {
  no: string;
  bilgi: string;
}

/**
 * Formun açma isteğine vereceği işlem numarası (docs/MAGAZA-STOK.md › Açma isteğinin numarası): yanıtı gelmemiş istek
 * (`bekleyen`) aynı bilgilerle yineleniyorsa onun numarası (belge açılmışsa sunucu onu döndürür), değilse yenisi. Yanıt gelince
 * çağıran numarayı bırakır: aynı bilgilerle açılan sonraki belge yeni belgedir
 */
export function acmaIslemi(bekleyen: AcmaIslemi | null, bilgi: unknown, uret: () => string = () => crypto.randomUUID()): AcmaIslemi {
  const metin = JSON.stringify(bilgi);
  return bekleyen?.bilgi === metin ? bekleyen : { no: uret(), bilgi: metin };
}

/** Yanıtı gelmeyen istek telefonda bu kadar saklanır */
export const ACMA_SAKLA_MS = 24 * 3_600_000;

/**
 * Yanıtı gelmeyen açma isteği telefonda (şube, kişi ve tür başına en son bir tanesi): formdan çıkan ya da sayfayı yenileyen
 * kişi aynı bilgilerle yineleyince ilk belgesini bulur. Telefonun deposu kapalıysa istek yalnız açık formda durur
 */
export function bekleyenAcma(anahtar: string, depo: () => Pick<Storage, "getItem" | "setItem" | "removeItem"> = () => localStorage, simdi: () => number = Date.now) {
  const oku = (): AcmaIslemi | null => {
    try {
      const v = JSON.parse(depo().getItem(anahtar) ?? "null") as (AcmaIslemi & { an: number }) | null;
      if (!v) return null;
      const yas = simdi() - v.an;
      if (typeof v.no === "string" && typeof v.bilgi === "string" && yas >= 0 && yas <= ACMA_SAKLA_MS) return { no: v.no, bilgi: v.bilgi };
      depo().removeItem(anahtar);
    } catch {
      // Kapalı depo ya da bozuk kayıt: saklanan yok
    }
    return null;
  };
  return {
    oku,
    yaz(istek: AcmaIslemi): void {
      try {
        depo().setItem(anahtar, JSON.stringify({ ...istek, an: simdi() }));
      } catch {}
    },
    /** Yanıt geldi; başka sekmenin bu arada sakladığı istek kalır */
    sil(no: string): void {
      try {
        if (oku()?.no === no) depo().removeItem(anahtar);
      } catch {}
    },
  };
}
