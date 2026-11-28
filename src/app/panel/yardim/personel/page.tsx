import { BriefcaseBusiness, CalendarCheck, Info } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { IconTile, toneFor } from "@/components/ui/icon-tile";
import { PageSkeleton } from "@/components/ui/misc";
import { hasModpos, modposNames } from "@/lib/modpos/kapsam";
import { requireUser } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";

import { buildFaq } from "../faq-build";
import { HelpFaq, HelpFaqFallback } from "../faq-search";
import { forKasa, KASA_HELP_UNKNOWN, type KasaHelp } from "../kasa-metni";
import { RoutineSteps } from "../routine-steps";
import { STAFF_FAQ_GROUPS, STAFF_ROUTINE, staffPathText } from "./content";
import { ManagerHelpList } from "./mudur";

export const metadata: Metadata = { title: "Yardım" };

/**
 * Okuyanın kasası (src/app/panel/yardim/kasa-metni.tsx): şubesine kilitli kişide kendi şubesinin kasası (Marina'nın
 * personeli ModPOS yönergesi görmez), şubesiz hesapta firma geneli (açık şubelerden biri ModPOS'taysa). Kütük okunamazsa
 * metin bugünkü gibi
 */
async function kasaOf(branchId: string | null | undefined): Promise<KasaHelp> {
  const branches = await listBranches().catch(() => null);
  if (!branches) return KASA_HELP_UNKNOWN;
  const own = branchId ? branches.find((b) => b.id === branchId) : undefined;
  if (own) return { modpos: hasModpos(own), names: hasModpos(own) ? [own.name] : [] };
  const names = modposNames(branches);
  return { modpos: names.length > 0, names };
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
  const me = await requireUser();
  const kasa = await kasaOf(me.branchId);
  const faq = buildFaq(
    STAFF_FAQ_GROUPS.map((g) => ({ ...g, items: g.items.map((f) => ({ ...f, a: forKasa(f.a, kasa) })) })),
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
      <Card>
        <CardHeader icon={<CalendarCheck />} title="Ne zaman ne yapılır?" description="Bir günün sırası; her adım ilgili ekranı açar." />
        <CardContent>
          <RoutineSteps
            steps={STAFF_ROUTINE.map((r) => ({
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
