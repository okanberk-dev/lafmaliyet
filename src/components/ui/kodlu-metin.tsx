/** Ayraçlı kod ("(P-900, kayıt 483920)") ya da yalın kod; yakalama öbeği `split`e kodları da verir (tek sıradakiler) */
const KOD = /(\([PK]-\d{3}[^()]*\)|[PK]-\d{3})/;

/**
 * Uyarı kodu geçen metin (docs/UYARILAR.md): "(P-204)" ya da "(P-900, kayıt 483920)" satır sonunda bölünmez, kod ekrandan
 * okunurken ve fotoğrafta tek parça kalır. Yalnız çizim: metnin kendisi değişmez. Kodsuz metin olduğu gibi yazılır.
 */
export function KodluMetin({ metin }: { metin: string }) {
  return metin.split(KOD).map((parca, i) =>
    i % 2 ? (
      <span key={i} className="whitespace-nowrap">
        {parca}
      </span>
    ) : (
      parca
    ),
  );
}
