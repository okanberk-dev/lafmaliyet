/*
 * Kişinin söyledikleri, hangi basışta söylediğiyle (saf; docs/ASISTAN-SES.md › Sesle iş yapma). "Söz" ajandan değil buradan
 * gider: tarayıcının döküm olayı ve yazılan ileti. Zaman çağırandan gelir (testte sahte).
 *
 * Mikrofonu kapatmak dökümü kesmez: metin çoğu zaman düğme bırakıldıktan SONRA, kimi zaman yeni basış başlamışken gelir. Bu yüzden
 * döküm geldiği ana değil basışına yazılır; kararsız kalınca ESKİ basışa yazılır (yeni sorunun yanıtı sayılmasın). Yeni basış da
 * bitmişse eskisi büyük olasılıkla sessizdi: söz yeninindir. Dökümü beklenen basış birden çoksa söz ilki başlarken söylenmiş sayılır.
 */

/** Bu kadar kısa sürede söz söylenip dökümü gelemez: yeni basışın ilk anındaki döküm öncekinindir */
export const EN_KISA_SOZ_MS = 600;
/** Bundan kısa basışa söz sığmaz: yanlışlıkla dokunuştur, deftere girmez (sonraki sözün dökümünü kapmasın) */
export const DOKUNUS_MS = 300;
/** Dökümü gelmemiş basış, bırakıldıktan bu kadar süre sonrasına dek bekler */
export const GEC_DOKUM_MS = 3_000;
/** Bırakınca gelen dökümün ardından devamı beklenen süre */
export const OTURMA_MS = 600;
/** Döküm yalnız düğme basılıyken geldiyse bırakınca devamı bu kadar beklenir; hiç gelmediyse de araç bu kadar bekler */
export const SON_DOKUM_BEKLE_MS = 2_500;
/** Bundan geç gelen döküm söz sayılmaz */
export const DOKUM_EN_GEC_MS = 15_000;
/** Bir isteğin yanında bağlam olarak giden önceki söz sayısı */
const ONCEKI_EN_COK = 3;
/** Defterde tutulan söz sayısı */
const DEFTER_EN_COK = 40;

export interface Soz {
  /** Basışın kimliği; yazılan iletide de artar */
  no: number;
  /** Sözün en erken başlayabileceği an: dökümü hangi basışın olduğu belli değilse ilkinin başı */
  basladi: number;
  /** Düğmenin bırakıldığı an; basılıyken null */
  bitti: number | null;
  /** Basışın bütün dökümü, sırayla birleşik; gelmediyse boş */
  metin: string;
  sonDokum: number | null;
  yazili: boolean;
}

export interface SozDefteri {
  /** Düğmeye basıldı; basışın kimliği */
  bas(t: number): number;
  /** Düğme bırakıldı: basışın kimliği; basılı değilse ya da söz sığmayacak kadar kısaysa null */
  birak(t: number): number | null;
  /** Ses dökümü geldi: yazıldığı söz; hiçbir basışa ait değilse null */
  dokum(metin: string, t: number): Soz | null;
  /** Yazılan ileti: kendi başına hazır söz */
  yaz(metin: string, t: number): number;
  son(): Soz | null;
  soz(no: number): Soz | null;
  /** Düğme bırakıldı, dökümü geldi ve devamı beklenmiyor */
  hazir(no: number, t: number): boolean;
  /** `t`den sonra biten (ya da hâlâ süren), `once` numaralı sözden önceki sözlerin metni; dökümü gelmeyen yok */
  arada(t: number, once: number): string[];
  /** Önceki sözler (bağlam): hiçbir işi kendiliğinden yaptırmaz */
  onceki(no: number): string[];
  /** Sözü tüketir; daha önce tüketildiyse false */
  kullan(no: number): boolean;
  kullanildi(no: number): boolean;
}

export function sozDefteri(): SozDefteri {
  let sozler: Soz[] = [];
  let sayac = 0;
  const kullanilan = new Set<number>();
  const ekle = (s: Omit<Soz, "no">): number => {
    sozler = [...sozler, { no: ++sayac, ...s }].slice(-DEFTER_EN_COK);
    return sayac;
  };
  const soz = (no: number) => sozler.find((s) => s.no === no) ?? null;

  /**
   * Dökümün basışı: önceki basış hâlâ bekliyorsa ya da yenisi daha söz sığmayacak kadar yeniyse öncekinin. Bekleyenlerin hangisinde
   * söylendiği belli değildir: söz ilkinin başı kadar eskidir
   */
  const sahibi = (t: number): Soz | null => {
    const basislar = sozler.filter((s) => !s.yazili);
    const son = basislar.at(-1);
    if (!son) return null;
    const onceki = basislar.at(-2);
    const bekleyen = basislar.slice(0, -1).filter((s) => s.metin === "" && s.bitti !== null && t - s.bitti <= GEC_DOKUM_MS);
    const yeni = t - son.basladi < EN_KISA_SOZ_MS;
    const oncekinin = yeni || (son.bitti === null && onceki !== undefined && bekleyen.includes(onceki));
    const sahip = oncekinin ? onceki : son;
    if (sahip) sahip.basladi = Math.min(sahip.basladi, ...bekleyen.map((s) => s.basladi));
    return sahip && (sahip.bitti === null || t - sahip.bitti <= DOKUM_EN_GEC_MS) ? sahip : null;
  };

  return {
    bas: (t) => ekle({ basladi: t, bitti: null, metin: "", sonDokum: null, yazili: false }),
    birak(t) {
      const s = sozler.findLast((x) => !x.yazili);
      if (!s || s.bitti !== null) return null;
      if (t - s.basladi < DOKUNUS_MS && !s.metin) {
        sozler = sozler.filter((x) => x !== s);
        return null;
      }
      s.bitti = t;
      return s.no;
    },
    dokum(metin, t) {
      const s = sahibi(t);
      if (!s || !metin.trim()) return null;
      s.metin = s.metin ? `${s.metin} ${metin.trim()}` : metin.trim();
      s.sonDokum = t;
      return s;
    },
    yaz: (metin, t) => ekle({ basladi: t, bitti: t, metin: metin.trim(), sonDokum: t, yazili: true }),
    son: () => sozler.at(-1) ?? null,
    soz,
    hazir(no, t) {
      const s = soz(no);
      if (!s || s.bitti === null || s.sonDokum === null || !s.metin) return false;
      if (s.yazili) return true;
      return (s.sonDokum >= s.bitti && t - s.sonDokum >= OTURMA_MS) || t - s.bitti >= SON_DOKUM_BEKLE_MS;
    },
    arada: (t, once) => sozler.filter((s) => s.no < once && s.metin && (s.bitti === null || s.bitti > t)).map((s) => s.metin),
    onceki: (no) =>
      sozler
        .filter((s) => s.no < no && s.metin)
        .slice(-ONCEKI_EN_COK)
        .map((s) => s.metin),
    kullan(no) {
      if (kullanilan.has(no)) return false;
      kullanilan.add(no);
      return true;
    },
    kullanildi: (no) => kullanilan.has(no),
  };
}
