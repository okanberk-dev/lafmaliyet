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
