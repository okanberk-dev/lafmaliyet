/**
 * Şubenin ve şube seçiminin para biçimi (P5; docs/PARA-BICIMI.md). Saf: veritabanına ve Next'e bağlı değil; sunucu
 * (src/server/para.ts seciliPara), istemci (src/components/panel/para-kapsami.tsx) ve şubeden çıktı üreten işler (e-posta,
 * MCP, dışa aktarım) aynı kuralı buradan alır.
 *
 * Kural: "Tümü" ana para biriminin (Türk lirası) toplamıdır, onun biçimi ana para biriminindir. Tek şube seçiliyken şubenin
 * para birimi; para birimi okunmamış şube satırı (eski okuyucu, tohum, online kanal) ana para birimi sayılır
 * (src/lib/branches.ts anaParaSubesi ile aynı). Kütükte olmayan şube ya da tanınmayan para birimi "bilinmiyor"dur: her tutar
 * "—" (fail-closed; Türk lirası varsayılmaz).
 */

import { type BranchRow, type BranchScope, tumuMu } from "./branches";
import type { Dil } from "./dil";
import { zMetin } from "./dil/hata";
import { ortakBicim } from "./dil/ortak-bicim";
import { paraBicimi, type ParaBicimi } from "./format";
import { paraMetin } from "./para-metin";
import { ANA_PARA_BIRIMI } from "./sube-tipi";

/** Ana para biriminin biçimi ("Tümü", firma kipi, işletme geneli kayıt) */
export const ANA_PARA_BICIMI: ParaBicimi = paraBicimi(ANA_PARA_BIRIMI);

/** Aynısı kişinin dilinde (Türkçesi `ANA_PARA_BICIMI`); çevrilmiş ekran bunu kullanır */
export const anaParaBicimi = (dil: Dil): ParaBicimi => ortakBicim(dil).paraBicimi(ANA_PARA_BIRIMI);

/** Şubenin para birimi kodu (para birimi okunmamış satır ana para birimi) */
export function subeParaBirimi(sube: Pick<BranchRow, "currency">): string {
  return sube.currency || ANA_PARA_BIRIMI;
}

/**
 * Şubenin biçimi: e-posta, MCP, dışa aktarım gibi işledikleri şubeyi bilen çıktılar için. `null` işletme geneli (şubesiz)
 * ya da "Tümü" demektir: ana para birimi. Tanınmayan para birimli şubede her tutar "—"
 */
export function subeParasi(sube: Pick<BranchRow, "currency"> | null): ParaBicimi {
  return sube ? paraBicimi(subeParaBirimi(sube)) : ANA_PARA_BICIMI;
}

/**
 * Kaydın şubesinin biçimi (kasa raporu e-postası, işlem geçmişi, kaydın metni): şube kimliği bilinen kayıt için. Şube
 * kütükte yoksa hata: tutar sessizce Türk lirasıyla yazılmaz
 */
export function subeninParasi(branches: readonly Pick<BranchRow, "id" | "currency">[], branchId: string): ParaBicimi {
  const sube = branches.find((b) => b.id === branchId);
  if (!sube) throw new Error(`Kaydın şubesi kütükte yok (${branchId}); tutarın para birimi bilinmiyor`);
  return subeParasi(sube);
}

/**
 * Satırın şubesinin biçimi, kütükten (zil satırı, Onaylar'ın kartı): şube kütükte yoksa her tutar "—". Satır düşmez, Türk
 * lirası da varsayılmaz
 */
export function kutukParasi(branches: readonly Pick<BranchRow, "id" | "currency">[], branchId: string): ParaBicimi {
  const sube = branches.find((b) => b.id === branchId);
  return sube ? subeParasi(sube) : paraBicimi(null);
}

/**
 * Seçimin para birimi kodu: "Tümü"de ana para birimi, tek şubede şubeninki; kütükte olmayan şubede null (bilinmiyor). Kütük
 * yalnız tek şube seçiliyken okunur
 */
export function kapsamParaBirimiKodu(scope: BranchScope, branches: readonly Pick<BranchRow, "id" | "currency">[]): string | null {
  // Kapsamlı yöneticinin kümesi hep ana para birimindedir (yabancı para birimli şube yalnız tek başına kapsam olur; K8)
  if (tumuMu(scope)) return ANA_PARA_BIRIMI;
  const b = branches.find((x) => x.id === scope);
  return b ? subeParaBirimi(b) : null;
}

/** Seçimin biçimi (`kapsamParaBirimiKodu`); kütükte olmayan şubede her tutar "—" */
export function kapsamParasi(scope: BranchScope, branches: readonly Pick<BranchRow, "id" | "currency">[]): ParaBicimi {
  return paraBicimi(kapsamParaBirimiKodu(scope, branches));
}

/**
 * Sunucunun istemci sağlayıcısına verdiği değer (src/components/panel/para-kapsami.tsx): yalnız para biriminin kodu
 * (işlev sunucudan istemciye geçmez; biçimleyiciyi istemci `paraBicimi(birim)` ile kurar). `birim: null` bilinmiyor
 * demektir (okunamadı): tutar "—"
 */
export interface ParaDurumu {
  birim: string | null;
}

/**
 * Tutar para biriminin kesrini aşıyor mu: kesirsiz para biriminde (KES) küsuratlı tutar. Kasa formu alanın yanında,
 * sunucu kasa raporunda ve kasadan çıkanda reddeder (sessizce yuvarlanmaz). Türk lirasında hep false: doğrulaması
 * değişmez (kuruşa yuvarlanır)
 */
export function kesirAsar(v: number, para: Pick<ParaBicimi, "kesir">): boolean {
  return para.kesir === 0 && !Number.isInteger(v);
}

/** Kesirsiz para biriminde küsuratlı tutarın ret metni */
export const KESIRSIZ_TUTAR = zMetin(paraMetin, (m) => m.kesirsizTutar);
