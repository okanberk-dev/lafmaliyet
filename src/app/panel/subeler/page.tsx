import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import type { Dil } from "@/lib/dil";
import { subeListeMetin } from "@/lib/sube-liste-metin";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { konsolSubeYolu, panelden, YONETIM_YOLU } from "@/lib/yonetim-host";
import { updateBranch } from "@/server/actions/branches";
import { requireAdmin } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { BranchesAdmin } from "./branches-admin";
import { subelerVerisi } from "./veri";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => subeListeMetin(dil).sayfa.baslik);

/**
 * Şubeler ve kanallar (docs/SUBE.md): fiziksel şubeler (Tuzla, Marina) ile laffogato.net'in online kanalı tek
 * listede. Yalnız yönetici. Menü, reçete ve hammadde ortaktır; burada yalnız şubenin kimliği, adı, kasa kaynağı,
 * e-postası ve açık / kapalı durumu tutulur; şubeye göre değişen ayarlar her şubenin "Ayarlar"ında (/panel/subeler/[id]).
 * Şube açmak, kapatmak, silmek, türü, kasa programı ve kasa kurmak yalnız asıl yöneticinin işi ve yalnız Yönetim
 * konsolunda (docs/planlar/yonetim-konsolu.md › K-C): burada salt okunur, yerlerinde "Bu iş Yönetim konsolunda yapılır"
 */
export default function BranchesPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Liste okunurken başlık kişinin dilinde görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <Suspense
      fallback={
        <>
          <BranchesHeader dil={dil} />
          <PageSkeleton rows={3} />
        </>
      }
    >
      <BranchesContent dil={dil} />
    </Suspense>
  );
}

/** Başlık; `sinirli`: şubelerle sınırlı yönetici (yalnız kendi şubeleri, öbür şubelerin adı yazılmaz) */
function BranchesHeader({ dil, sinirli = false }: { dil: Dil; sinirli?: boolean }) {
  const m = subeListeMetin(dil).sayfa;
  return <PageHeader path="/panel/subeler" title={m.baslik} description={sinirli ? m.sinirliAciklama : m.aciklama} more={sinirli ? m.sinirliAyrinti : m.ayrinti} dil={dil} />;
}

async function BranchesContent({ dil }: { dil: Dil }) {
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): liste yalnız kendi şubeleri (subelerVerisi)
  const me = await requireAdmin("sube");
  const { rows, settingsText, parasutText, emails } = await subelerVerisi(dil);
  return (
    <>
      <BranchesHeader dil={dil} sinirli={kapsamliMi(me)} />
      <BranchesAdmin
        rows={rows}
        settingsText={settingsText}
        parasutText={parasutText}
        emails={emails}
        updateAction={updateBranch}
        // Yönetim konsoluna bağlantılar yalnız asıl yöneticiye (sunucuda; adres yonetim-host.ts kurucusundan). Eylemler
        // asıl yöneticinin işini yalnız konsol oturumuyla kabul eder (requireAnaAdmin)
        konsol={isAnaAdmin(me) ? { subeler: panelden(YONETIM_YOLU), sube: Object.fromEntries(rows.map((b) => [b.id, panelden(konsolSubeYolu(b.id))])) } : null}
      />
    </>
  );
}
