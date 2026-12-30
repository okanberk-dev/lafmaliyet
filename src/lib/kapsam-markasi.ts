import { isKume, kumeIdleri, tumuMu, type BranchScope } from "./branches";
import { epostaMarkasiOf, kapsaminMarkasi, type EpostaMarkasi } from "./eposta-marka";

/**
 * Seçili kapsamın markası (kural src/lib/eposta-marka.ts): tek şubede o şubenin, "Tümü"de (işletme geneli) kafelerin,
 * şubelerle sınırlı yöneticinin kümesinde yalnız şubelerinin hepsi mağaza ya da yurt dışıysa panelin adı. Metni bir kapsamı
 * anlatan yerler için: muhasebe paketi, ürün eşleştirme ve fiş okuma istemi. Saf (tests/isletme-adi-metinlerde.test.ts)
 */
export function kapsamMarkasi(scope: BranchScope, branches: Parameters<typeof epostaMarkasiOf>[0]): EpostaMarkasi {
  if (isKume(scope)) return kapsaminMarkasi(branches, kumeIdleri(scope));
  return epostaMarkasiOf(branches, tumuMu(scope) ? null : scope);
}
