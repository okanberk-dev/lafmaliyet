import { DilKoku } from "@/components/dil/dil-koku";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { anaParaSubesi, tillBranches } from "@/lib/branches";
import { GECIS_GUNU_METNI, magazaSatisMetinleri } from "@/lib/perakende/satislar-metin";
import { konsolSubeYolu, panelden } from "@/lib/yonetim-host";
import { requireAdmin } from "@/server/auth/dal";
import { branchScope } from "@/server/branch-scope";
import { istekDili } from "@/server/dil";
import { loadSwitchDays } from "@/server/pos/tills";

/**
 * Ayarlar'ın kapalı olduğu (para birimi Türk lirası olmayan) şubede geçiş günü girilmemişse yolu: gün yalnız Yönetim
 * konsolunda girilir. Asıl yöneticiye şubenin konsol sayfasının düğmesi, öbür yöneticiye kimden isteyeceği
 * (docs/ASILPOS.md › Geçiş günü)
 */
export async function GecisGunuYolu() {
  const me = await requireAdmin("sube");
  const { scope, branches } = await branchScope();
  const sube = tillBranches(branches).find((b) => b.id === scope);
  if (!sube || anaParaSubesi(sube) || (await loadSwitchDays())[sube.id]) return null;
  const dil = await istekDili();
  const m = GECIS_GUNU_METNI(dil);
  return (
    <DilKoku dil={dil}>
      <Notice
        id="asilpos"
        tone="warn"
        className="mb-4"
        title={isAnaAdmin(me) ? magazaSatisMetinleri(dil).gecisYok : m.istenir}
        text={isAnaAdmin(me) ? m.konsolda : undefined}
        action={
          isAnaAdmin(me) ? (
            <ButtonLink href={panelden(konsolSubeYolu(sube.id))} variant="secondary" size="sm">
              {magazaSatisMetinleri(dil).gecisGir}
            </ButtonLink>
          ) : undefined
        }
      />
    </DilKoku>
  );
}
