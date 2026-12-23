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

/** Sayfanın önceden çizilen Türkçe başlığı: okuyanı bilmez; ardından `IngilizceBaslik` gelirse yerini ona bırakır */
export const ORTAK_BASLIK = "[&:has(~[data-yardim-basligi])]:hidden";

/** Mağazanın Yardım'ı İngilizceyken başlığı; Türkçede çizilmez (ortak başlık durur) */
export async function IngilizceBaslik({ kime, magaza }: { kime: "personel" | "yonetici"; magaza: BranchRow }) {
  const dil = await yardimDili(magaza);
  if (dil === "tr") return null;
  const m = magazaYardimMetinleri(dil).sayfa;
  return (
    <div data-yardim-basligi="" lang={dil}>
      {kime === "personel" ? (
        <PageHeader path="/panel/yardim/personel" role="staff" title={m.baslik} description={m.aciklama} dil={dil} />
      ) : (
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
      )}
    </div>
  );
}
