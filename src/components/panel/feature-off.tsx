import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { BRANCH_PARAM } from "@/lib/branches";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { ekranTipteAcik, type SubeDili, type SubeTipi } from "@/lib/sube-tipi";

/**
 * Seçili şubede kullanılmayan özelliğin ekranı (şube özellikleri, src/lib/branch-features.ts; docs/SUBE.md › Şube
 * özellikleri): "Karaoke bu şubede kullanılmıyor" ve özelliğin açık olduğu şubeler. Şubesine kilitli olmayan kişi
 * (yönetici, şubesiz personel) o şubeyi tek dokunuşla seçer: düğme sayfanın adresini `?sube=` ile açar, seçici çereze
 * benimsetir (branch-picker.tsx). Kilitli personele düğme yok. Hiçbir şubede açık değilse yöneticiye Şubeler'in yolu.
 * Ekran o şubenin tipinde kapalıysa (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR: yabancı kafe şubesinde kayıtlı yemek
 * kartı, perakende şubede kafe ekranı) ya da şubenin para biriminde kapalıysa (P3; src/lib/ekran-para.ts: biçimleyiciye
 * geçmemiş ekran Türk lirası olmayan şubede) şube listede yok: hiçbir düğme kapalı ekrana götürmez.
 * Sunucu bileşeni; düğmeler bağlantıdır (44 px).
 */
export function FeatureOff({
  title,
  path,
  on,
  locked,
  admin,
  emptyText,
  dil = "tr",
}: {
  /** "Karaoke bu şubede kullanılmıyor" */
  title: string;
  /** Sayfanın adresi (düğme `?sube=` ile bunu açar) */
  path: string;
  /** Özelliğin açık olduğu etkin şubeler; profili (ülke, iş türü, para birimi) varsa ekranın tipte ya da para biriminde kapalı olduğu şube düşer */
  on: readonly ({ id: string; name: string; currency?: string | null } & SubeTipi)[];
  /** Şubesine kilitli personel: başka şubeyi seçemez */
  locked: boolean;
  admin: boolean;
  /** Hiçbir şubede açık değilken açıklama (şube tipine bağlı ekran, KP-10: "Kafe şubelerinde kullanılır."); yoksa özelliğin metni */
  emptyText?: string;
  /**
   * Açık şubeler cümlesinin dili (KP-49 artığı): tipte kapalı ekranın kartı şubenin dilinde (tip-kapisi.tsx; başlığı ve
   * `emptyText`'i çağıran verir). Verilmezse Türkçe (özellik kartları bugünkü gibi)
   */
  dil?: SubeDili;
}) {
  const acik = on.filter((b) => ekranTipteAcik(path, b) && ekranParadaAcik(path, b.currency, b));
  const names = acik.map((b) => b.name).join(", ");
  const description = acik.length
    ? dil === "en"
      ? `Open in ${names}.${locked ? "" : ` Choose ${acik.length > 1 ? "one of those branches" : "that branch"} to see it here.`}`
      : `${names} ${acik.length > 1 ? "şubelerinde" : "şubesinde"} açık.${locked ? "" : " O şubeyi seçince burada görünür."}`
    : emptyText
      ? emptyText
      : admin
        ? "Hiçbir şubede açık değil. Şubeler › Şube ayarları › Özellikler'den açılır."
        : "Hiçbir şubede açık değil.";
  const action =
    !locked && acik.length ? (
      <>
        {acik.map((b) => (
          <ButtonLink key={b.id} href={`${path}?${BRANCH_PARAM}=${encodeURIComponent(b.id)}`} variant="secondary" className="min-h-11">
            {b.name}
          </ButtonLink>
        ))}
      </>
    ) : !acik.length && admin && !emptyText ? (
      <ButtonLink href="/panel/subeler" variant="secondary" className="min-h-11">
        Şubeler
      </ButtonLink>
    ) : undefined;
  return <EmptyState title={title} description={description} action={action} />;
}
