/**
 * Hata kaydı satırının uyarı kodu ve arama (saf; Ayarlar › Hata kaydı, docs/HATA-KAYDI.md). Kod satırın `digest`'inden okunur,
 * ayrı sütun yok. Arama kutusuna ekrandaki kod, kayıt numarası ya da "Kopyala"nın metni yapıştırılabilir.
 */

import type { Dil } from "../dil";
import type { ErrorRow } from "../error-log";
import { kopyaMetni } from "./kopya";
import { digestOku, type KodVeKayit } from "./siniflandir";
import { uyariKoduMu, uyariMetin, type UyariKodu } from "./uyari-metin";

type Satir = Pick<ErrorRow, "source" | "digests" | "overflow">;

/** Satırın kodu ve son görülüşünün numarası; CSP ihlali ve "sınır doldu" satırı uyarı değildir */
export function satirKodu(r: Satir): KodVeKayit | null {
  if (r.source === "csp" || r.overflow) return null;
  for (const d of r.digests) {
    const o = digestOku(d);
    if (o) return o;
  }
  return { kod: r.source === "client" ? "P-901" : "P-900", kayit: null };
}

/** "P-900 · kayıt 483920, 114207": son görülüşlerin numaraları, kodu değişmedikçe kod bir kez; tanınmayan numara olduğu gibi */
export function satirKodYazisi(r: Satir, dil: Dil): string | null {
  const ilk = satirKodu(r);
  if (!ilk) return r.digests.join(", ") || null;
  const m = uyariMetin(dil).kopya;
  const parcalar: string[] = [];
  let kod: UyariKodu | null = null;
  for (const d of r.digests) {
    const o = digestOku(d);
    if (!o) parcalar.push(d);
    else {
      parcalar.push(!o.kayit ? o.kod : o.kod === kod ? o.kayit : `${o.kod} · ${m.kayit(o.kayit)}`);
      kod = o.kod;
    }
  }
  return parcalar.join(", ") || ilk.kod;
}

/** Satırın Kopyala'sı: hatanın ekranı ve son görüldüğü an; sürüm, şube ve cihaz o olayındır, burada bilinmez */
export function satirKopyasi(r: Satir & Pick<ErrorRow, "path" | "lastSeen">): (KodVeKayit & { metin: string }) | null {
  const k = satirKodu(r);
  return k && { ...k, metin: kopyaMetni({ ...k, ekran: r.path, an: r.lastSeen }) };
}

export interface HataAramasi {
  /** "P-900"; listede olmayan ya da kasanın kodu da olabilir (K-101) */
  kod: string | null;
  kayit: string | null;
}

/** Bölünerek yazılmış numara: "483 920" */
const bitisik = (no: string | undefined): string | undefined => no?.replaceAll(" ", "");

/** Aranan metinden kod ve kayıt numarası; ikisi de yoksa null. Telefonun uzattığı tire ("P–900") ve bölünmüş numara da okunur */
export function aramaOku(metin: unknown): HataAramasi | null {
  const s = (typeof metin === "string" ? metin : "")
    .slice(0, 600)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s/g, " ")
    .trim();
  if (!s) return null;
  // Hatanın kendi kodu ("kota-2871234567"); yalnız sayıysa hangi kodun numarası olduğu bilinmez
  const kendi = /^\d+$/.test(s) ? null : digestOku(s);
  const k = /(?:^|[^A-Za-z0-9])([PKU])(?: ?- ?| )?(\d{3})(?!\d)/i.exec(s);
  let kod = k ? `${k[1].toUpperCase()}-${k[2]}` : null;
  // Numara: "kayıt 483920", "record 483920", "P-900.483920", "kota-2871234567"; yoksa metin yalnız koddan ve numaradan oluşuyorsa
  const kayit =
    /(?:kay[ıi]t|record)(?: no\.?)?:? *(\d{4,12})/i.exec(s)?.[1] ??
    bitisik(/(?:kay[ıi]t|record)(?: no\.?)?:? *(\d(?: ?\d){3,11})(?!\d)/i.exec(s)?.[1]) ??
    kendi?.kayit ??
    bitisik(/^\D{0,2}(\d(?: ?\d){3,11})(?:@E\d+)?$/.exec(k ? s.replace(k[0], "").replace(/^[\s.,·:()-]+|[\s.,)]+$/g, "") : s)?.[1]) ??
    null;
  kod ??= kendi?.kod ?? null;
  // Yalnız "900" yazılırsa panelin kodu
  if (!kod && !kayit && /^\d{3}$/.test(s) && uyariKoduMu(`P-${s}`)) kod = `P-${s}`;
  return kod || kayit ? { kod, kayit } : null;
}

export const kayitVar = (r: Satir, kayit: string): boolean => r.digests.some((d) => digestOku(d)?.kayit === kayit);

export const kodVar = (r: Satir, kod: string): boolean => satirKodu(r)?.kod === kod || (satirKodu(r) !== null && r.digests.some((d) => digestOku(d)?.kod === kod));

/**
 * Aranan satırlar. Numara varsa önce o olay; satır yalnız son görülüşlerin numarasını tuttuğu için bulunmazsa aynı kodlu
 * satırlar (`yakin`): saatiyle ayırt edilir
 */
export function aramaSonucu<T extends Satir>(satirlar: readonly T[], a: HataAramasi): { satirlar: T[]; yakin: boolean } {
  if (a.kayit) {
    const tam = satirlar.filter((r) => kayitVar(r, a.kayit!));
    if (tam.length || !a.kod) return { satirlar: tam, yakin: false };
  }
  return { satirlar: satirlar.filter((r) => kodVar(r, a.kod!)), yakin: a.kayit !== null };
}
