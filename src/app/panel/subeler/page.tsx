import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { konsolSubeYolu, panelden, YONETIM_YOLU } from "@/lib/yonetim-host";
import { updateBranch } from "@/server/actions/branches";
import { requireAdmin } from "@/server/auth/dal";

import { BranchesAdmin } from "./branches-admin";
import { subelerVerisi } from "./veri";

export const metadata: Metadata = { title: "Şubeler" };

/**
 * Şubeler ve kanallar (docs/SUBE.md): fiziksel şubeler (Tuzla, Marina) ile laffogato.net'in online kanalı tek
 * listede. Yalnız yönetici. Menü, reçete ve hammadde ortaktır; burada yalnız şubenin kimliği, adı, kasa kaynağı,
 * e-postası ve açık / kapalı durumu tutulur; şubeye göre değişen ayarlar her şubenin "Ayarlar"ında (/panel/subeler/[id]).
 * Şube açmak, kapatmak, silmek, türü, kasa programı ve kasa kurmak yalnız asıl yöneticinin işi ve yalnız Yönetim
 * konsolunda (docs/planlar/yonetim-konsolu.md › K-C): burada salt okunur, yerlerinde "Bu iş Yönetim konsolunda yapılır"
 */
export default function BranchesPage() {
  return (
    <Suspense
      fallback={
        <>
          <BranchesHeader />
          <PageSkeleton rows={3} />
        </>
      }
    >
      <BranchesContent />
    </Suspense>
  );
}

/** Başlık; `sinirli`: şubelerle sınırlı yönetici (yalnız kendi şubeleri, öbür şubelerin adı yazılmaz) */
function BranchesHeader({ sinirli = false }: { sinirli?: boolean }) {
  if (sinirli) {
    return (
      <PageHeader
        path="/panel/subeler"
        title="Şubeler"
        description="Hesabınızın şubeleri. Ad, açılış günü, POS oranı ve e-posta burada düzenlenir."
        more="Şubeye göre değişen ayarlar satırdaki Ayarlar düğmesinde. Şube açmak, kapatmak ve kasa kurmak Yönetim konsolunda, asıl yöneticinin işi."
      />
    );
  }
  return (
    <PageHeader
      path="/panel/subeler"
      title="Şubeler"
      description="Fiziksel şubeler ve laffogato.net'in online kanalı. Ciro, kasa ve giderler bu listeye göre ayrılır."
      more="Menü, reçete, hammadde ve tedarikçiler bütün şubelerde ortak; şubeye göre değişen satış fiyatı ve Satışta / Tükendi durumu. Tuzla ve laffogato.net silinemez, kapatılamaz. Şube açmak, kapatmak ve kasa kurmak Yönetim konsolunda; burada ad, açılış günü, POS oranı ve e-posta düzenlenir."
    />
  );
}

async function BranchesContent() {
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): liste yalnız kendi şubeleri (subelerVerisi)
  const me = await requireAdmin("sube");
  const { rows, settingsText, parasutText, emails } = await subelerVerisi();
  return (
    <>
      <BranchesHeader sinirli={kapsamliMi(me)} />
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
