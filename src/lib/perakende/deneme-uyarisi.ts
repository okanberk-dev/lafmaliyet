/**
 * Deneme sürerken stok ekranının uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı): kasa denemede mi ve hangi uyarı yazılır.
 * Yeni alan yok: kanıt panelin zaten sakladığı bildirimlerdir (stok özeti, belgelerin sonucu ve uygulaması, bağlantı
 * sorusundaki seviye).
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil. Okuyan src/server/perakende/deneme-uyarisi.ts; metinler
 * ./deneme-uyarisi-metin.ts; tests/deneme-uyarisi.test.ts sınar.
 */

import { devirSeviyesinde } from "./stok-kasa";

/**
 * `bekle`: denemeyi bitirmeden stoğu koruyan kasa sürümü beklenir. `kalir`: kasa o sürümde ve hâlâ denemede; deneme bitince
 * sayımlar ve belgeler kalır, yalnız deneme satışları silinir
 */
export type DenemeUyarisi = "bekle" | "kalir";

/** Denemede uygulanmış belgenin notu. `yolda`: kasa gerçek kullanımda, belgenin gerçek stok olduğu bildirimi henüz gelmedi */
export type DenemeNotu = DenemeUyarisi | "yolda";

export interface DenemeKaniti {
  /** Şubenin mağaza stoğu var mı (perakende ve `stok` özelliği açık) */
  stokVar: boolean;
  /** Kasanın deneme kipinde ve gerçek kullanımda yaptığı son bildirimin anı (yoksa null) */
  sonDeneme: Date | null;
  sonGercek: Date | null;
  /** Kasanın son bildirdiği stok sözleşmesi seviyesi (bilinmiyorsa null) */
  seviye: number | null;
}

/** Kasanın son bildirimi deneme kipinden mi: gerçek kullanımın sonraki ilk bildirimi denemeyi kapatır */
export function kasaDenemede(k: Pick<DenemeKaniti, "sonDeneme" | "sonGercek">): boolean {
  return k.sonDeneme !== null && (k.sonGercek === null || k.sonDeneme.getTime() > k.sonGercek.getTime());
}

/** Kasanın bir bildirimi (stok özeti ya da belge): bildiren kasanın stok kimliği (belge serbest bırakıldıysa null), kipi, anı */
export interface KasaBildirimi {
  kasa: string | null;
  deneme: boolean;
  an: Date | null;
}

/**
 * Şubenin bildirimlerinden kanıt (docs/MAGAZA-STOK.md › Deneme sürerken uyarı › Hangi kasa). `kayit` şubenin kasa kaydıdır:
 * kasanın bağlanırken gönderdiği kimlik ve bağlandığı an. Kasa stok kimliğini ayrıca, ilk belge çekiminde sabitler; ikisi farklı
 * olabilir, eşleşmemeleri bildirimin başka kasadan geldiğini göstermez.
 *
 * Kayıttaki kimlikle bildirim varsa yalnız onlar (ve kimliği bırakılmış belgeler) sayılır, yoksa hepsi. Kayıttan sonra gelen
 * deneme bildirimini yalnız aynı kasanın gerçek bildirimi kapatır (şubede ikinci bir kasa çalışabilir); kayıttan öncekini ya da
 * kayıt yokken geleni herhangi birininki kapatır (kasa değişmiş olabilir)
 */
export function bildirimKaniti(bildirimler: readonly KasaBildirimi[], kayit: { kimlik: string | null; at: string } | null): Pick<DenemeKaniti, "sonDeneme" | "sonGercek"> {
  const kimlik = kayit?.kimlik;
  const sayilan = kimlik && bildirimler.some((r) => r.kasa === kimlik) ? bildirimler.filter((r) => r.kasa === kimlik || r.kasa === null) : bildirimler;
  const son = (deneme: boolean, kasa?: string) =>
    sayilan.reduce<Date | null>((en, r) => (r.deneme === deneme && (kasa === undefined || r.kasa === kasa) && r.an && (!en || r.an > en) ? r.an : en), null);
  const baglandi = kayit ? Date.parse(kayit.at) : NaN;
  for (const kasa of new Set(sayilan.map((r) => r.kasa))) {
    if (kasa === null) continue;
    const kanit = { sonDeneme: son(true, kasa), sonGercek: son(false, kasa) };
    if (kasaDenemede(kanit) && kanit.sonDeneme!.getTime() > baglandi) return kanit;
  }
  return { sonDeneme: son(true), sonGercek: son(false) };
}

/** Ekrana yazılacak uyarı; gerekmiyorsa null. Bilinmeyen seviye stoğu korumayan sürüm sayılır */
export function denemeUyarisiOf(k: DenemeKaniti): DenemeUyarisi | null {
  if (!k.stokVar || !kasaDenemede(k)) return null;
  return devirSeviyesinde(k.seviye) ? "kalir" : "bekle";
}
