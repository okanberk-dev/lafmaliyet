import { UsersRound } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import type { BranchRow } from "@/lib/branches";
import { magazaYardimMetinleri } from "@/lib/perakende/yardim-metin";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik, magazaDili } from "@/server/dil";

import { yardimMagazasi } from "./magaza-yardim";

/** Yardım'ın dili: mağazanınki ekranın dilinde (kişinin, seçmemişse şubenin), kafeninki Türkçe (docs/DIL.md) */
const yardimDili = async (magaza: BranchRow | null) => (magaza ? magazaDili(magaza) : "tr");

/** İki Yardım sayfasının sekme başlığı */
export async function yardimSekmeBasligi(): Promise<Metadata> {
  const secili = await selectedBranchRow().catch(() => null);
  const magaza = yardimMagazasi(secili?.id ?? null, secili, secili ? [secili] : null);
  const { baslik } = magazaYardimMetinleri(await yardimDili(magaza)).sayfa;
  return magaza ? hazirBaslik(baslik) : { title: baslik };
}

/** İki Yardım sayfasının başlığı: içeriğin diliyle aynı, bu yüzden okuyan bilinince çizilir */
export async function YardimBasligi({ kime, magaza }: { kime: "personel" | "yonetici"; magaza: BranchRow | null }) {
  const dil = await yardimDili(magaza);
  const m = magazaYardimMetinleri(dil).sayfa;
  if (kime === "personel") return <PageHeader path="/panel/yardim/personel" role="staff" title={m.baslik} description={m.aciklama} dil={dil} />;
  return (
    <PageHeader
      title={m.baslik}
      path="/panel/yardim"
      description={m.yoneticiAciklama}
      dil={dil}
      actions={
        <ButtonLink href="/panel/yardim/personel" variant="secondary">
          <UsersRound size={16} aria-hidden="true" /> {m.personelinki}
        </ButtonLink>
      }
    />
  );
}
