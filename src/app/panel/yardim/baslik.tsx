import { UsersRound } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import type { BranchRow } from "@/lib/branches";
import { magazaYardimMetinleri } from "@/lib/perakende/yardim-metin";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik, istekDili, magazaDili } from "@/server/dil";

import { yardimMagazasi } from "./magaza-yardim";

/** Yöneticinin Yardım'ının dili: mağazanınki ekranın dilinde (kişinin, seçmemişse şubenin), kafeninki Türkçe (docs/DIL.md) */
const yardimDili = async (magaza: BranchRow | null) => (magaza ? magazaDili(magaza) : "tr");

/** İki Yardım sayfasının sekme başlığı; personelinki kafede de kişinin dilinde */
export async function yardimSekmeBasligi(kime: "personel" | "yonetici" = "yonetici"): Promise<Metadata> {
  const secili = await selectedBranchRow().catch(() => null);
  const magaza = yardimMagazasi(secili?.id ?? null, secili, secili ? [secili] : null);
  const { baslik } = magazaYardimMetinleri(await (kime === "personel" && !magaza ? istekDili() : yardimDili(magaza))).sayfa;
  return magaza || kime === "personel" ? hazirBaslik(baslik) : { title: baslik };
}

/** Yöneticinin Yardım'ının başlığı, içeriğin dilinde: mağazanınki ekranın, kafeninki Türkçe */
export async function YoneticiYardimBasligi({ magaza }: { magaza: BranchRow | null }) {
  const dil = await yardimDili(magaza);
  const m = magazaYardimMetinleri(dil).sayfa;
  const baslik = (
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
  return dil === "tr" ? baslik : <div lang={dil}>{baslik}</div>;
}
