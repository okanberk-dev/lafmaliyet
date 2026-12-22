import { BriefcaseBusiness, CalendarCheck, Info } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { IconTile, toneFor } from "@/components/ui/icon-tile";
import { PageSkeleton } from "@/components/ui/misc";
import type { BranchRow } from "@/lib/branches";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { hasModpos, modposNames } from "@/lib/modpos/kapsam";
import { ekranTipteAcik, type SubeTipi, ulkeOf, VARSAYILAN_ULKE } from "@/lib/sube-tipi";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireUser } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { kisininKapsamParasi, kisininKapsamTipi } from "@/server/ekran-tipi";

import { buildFaq } from "../faq-build";
import { HelpFaq, HelpFaqFallback } from "../faq-search";
import { forKasa, KASA_HELP_UNKNOWN, type KasaHelp } from "../kasa-metni";
import { RoutineSteps } from "../routine-steps";
import { staffHelpFor, staffPathText } from "./content";
import { ManagerHelpList } from "./mudur";

export const metadata: Metadata = { title: "Yardım" };

/**
 * Okuyanın kasası (src/app/panel/yardim/kasa-metni.tsx): şubesine kilitli kişide kendi şubesinin kasası (Marina'nın
 * personeli ModPOS yönergesi görmez), şubesiz hesapta firma geneli (açık şubelerden biri ModPOS'taysa). Kütük okunamazsa
 * metin bugünkü gibi
 */
function kasaOf(branches: BranchRow[] | null, own: BranchRow | undefined): KasaHelp {
  if (!branches) return KASA_HELP_UNKNOWN;
  if (own) return { modpos: hasModpos(own), names: hasModpos(own) ? [own.name] : [] };
  const names = modposNames(branches);
  return { modpos: names.length > 0, names };
}

/**
 * Ekran okuyanın şubesinde açık mı: menüyle aynı kural (iş türü ve para birimi; Kenya mağazasında bar ekranı, zayi ve
 * sayım yok). Kasa anlatımı Türkiye'nin cihazlarını anlatır (yazarkasa, Pavo, Z raporu, KDV): Kasa raporu Kenya'da açık
 * (P8a) ama anlatımı ülkeye göre ayrı iş; o güne dek Türkiye dışında kasa adımı ve soruları çıkmaz. Şubesiz hesapta ya da
 * şube okunamazsa her ekran açık (bugünkü gibi). Şubelerle sınırlı yöneticide (docs/ROLLER.md) seçili şubesinin, "Tümü"de
 * şubelerinin ortak tipi: kafesi yoksa kafenin adımları çıkmaz
 */
function ekranAcik(tip: SubeTipi | null | undefined, para: string | null | undefined): (href: string) => boolean {
  if (!tip) return () => true;
  const turkiye = ulkeOf(tip.country).kod === VARSAYILAN_ULKE;
  return (href) => ekranTipteAcik(href, tip) && ekranParadaAcik(href.split(/[?#]/)[0], para, tip) && (turkiye || !href.startsWith("/panel/kasa"));
}

/**
 * Personelin Yardım'ı (plan docs/planlar/personel-yetki.md §2.10): yalnız personelin ekranları, içerik content.tsx'te.
 * Müdür de bunu açar; ona en üstte "Müdür olarak" kartı eklenir (mudur.tsx).
 * Yöneticinin Yardım'ının süzülmüş bir kopyası değildir; yönetici bölümleri bu sayfanın verisine hiç girmez. Menüde
 * (ağacın en altında) ve profil menüsünde; yönetici de açabilir (Yardım başlığındaki "Personelin Yardım'ı"). İçerik bir
 * Suspense çocuğunda, oturum okunduktan sonra çizilir: pasif ya da çıkış yapmış hesap içeriği göremez.
 */
export default function StaffHelpPage() {
  return (
    <>
      <PageHeader path="/panel/yardim/personel" role="staff" title="Yardım" description="Ekranlarınızda ne yapılır, adım adım" />
      <Suspense fallback={<PageSkeleton rows={6} />}>
        <StaffHelpContent />
      </Suspense>
    </>
  );
}

async function StaffHelpContent() {
  const me = await requireUser("sube");
  const branches = await listBranches().catch(() => null);
  const sinirli = kapsamliMi(me);
  const secili = me.branchId ?? (sinirli ? await currentBranchScope() : null);
  const own = secili ? branches?.find((b) => b.id === secili) : undefined;
  const kasa = kasaOf(branches, own);
  const acik = sinirli && secili && branches ? ekranAcik(kisininKapsamTipi(secili, branches), kisininKapsamParasi(secili, branches)) : ekranAcik(own, own?.currency);
  const { routine, groups } = staffHelpFor(acik);
  const faq = buildFaq(
    groups.map((g) => ({ ...g, items: g.items.map((f) => ({ ...f, a: forKasa(f.a, kasa) })) })),
    staffPathText,
  );
  return (
    <div className="space-y-4">
      {/* Müdür (docs/ROLLER.md): personelin her ekranına ek olarak yaptıkları; personelin içeriği aynı kalır */}
      {me.role === "manager" ? (
        <Card>
          <CardHeader icon={<BriefcaseBusiness />} title="Müdür olarak" description="Personelin ekranlarına ek olarak şubenizde yaptıklarınız." />
          <ManagerHelpList />
        </Card>
      ) : null}
      {/* Şubelerle sınırlı yönetici: şubesinin müdürünün yaptıklarını da bilir; yöneticinin Yardım'ı işletme geneli onunsa açık */}
      {sinirli ? (
        <Card>
          <CardHeader icon={<BriefcaseBusiness />} title="Müdür ne yapar?" description="Müdürün personelin ekranlarına ek olarak yaptıkları; yönetici olarak hepsi sizde de var." />
          <ManagerHelpList acik={acik} />
        </Card>
      ) : null}
      <Card>
        <CardHeader icon={<CalendarCheck />} title="Ne zaman ne yapılır?" description="Bir günün sırası; her adım ilgili ekranı açar." />
        <CardContent>
          <RoutineSteps
            steps={routine.map((r) => ({
              title: r.title,
              href: r.href,
              body: forKasa(r.body, kasa),
              icon: (
                <IconTile size="sm" tone={toneFor(r.href)}>
                  <r.icon />
                </IconTile>
              ),
            }))}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader icon={<Info />} title="Nasıl yapılır?" description="Ekranlarınızdaki işler ve yöneticinin onayına gidenler" />
        <CardContent>
          <Suspense fallback={<HelpFaqFallback groups={faq} />}>
            <HelpFaq groups={faq} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
