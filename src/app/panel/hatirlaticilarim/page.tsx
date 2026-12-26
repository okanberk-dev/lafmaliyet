import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { hatirlaticiMetin } from "@/app/panel/hatirlaticilarim/hatirlatici-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { PageSkeleton } from "@/components/ui/misc";
import type { Dil } from "@/lib/dil";
import { adminActor } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, selectedBranchRow } from "@/server/branch-scope";
import { loadMyReminders, assignablePeople } from "@/server/data/user-reminders";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { MyReminders } from "./my-reminders";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => hatirlaticiMetin(dil).baslik);

/** Başlık iki rolde: bağlam satırı rolün ağacından (yöneticide "Kafe", mağazada "Mağaza"; personelde üst düzey ekran, satır yok) */
function MyRemindersHeader({ role, dil, isTuru }: { role: "admin" | "staff"; dil: Dil; isTuru?: string | null }) {
  const m = hatirlaticiMetin(dil);
  return (
    <PageHeader
      title={m.baslik}
      path="/panel/hatirlaticilarim"
      role={role}
      dil={dil}
      isTuru={isTuru}
      description={
        // yönetici-kapsamı: muaf başlığın metni
        role === "admin"
          ? m.aciklamaYonetici
          : m.aciklama
      }
    />
  );
}

export default function MyRemindersPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa>
          <MyRemindersContent />
        </DilliSayfa>
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: liste okunurken de görünür */
async function DilliSayfa({ children }: { children: ReactNode }) {
  const dil = await istekDili();
  return (
    <Suspense
      fallback={
        <>
          <MyRemindersHeader role="staff" dil={dil} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      {children}
    </Suspense>
  );
}

async function MyRemindersContent() {
  const dil = await istekDili();
  const user = adminActor(await requireCan("kayit.yaz", "kendi"));
  const [{ open, done }, sube, people] = await Promise.all([
    loadMyReminders(user.id),
    selectedBranchRow(),
    // Yalnız yönetici başkasına hatırlatıcı kurabilir (src/server/actions/user-reminders.ts assignTarget). Kişiler seçili
    // şubenin ve şubesi olmayanlar (şube ayrımı; "Tümü"de herkes)
    // yönetici-kapsamı: sube kişiler onun listesinden (hesapSeciciKosulu)
    user.role === "admin" ? currentBranchScope().then((scope) => assignablePeople(user.id, scope)) : Promise.resolve([]),
  ]);
  return (
    <>
      <MyRemindersHeader role={user.role} dil={dil} isTuru={sube?.businessType} />
      <SayfaIsYeri>
        <MyReminders role={user.role} open={open} done={done} people={people} />
      </SayfaIsYeri>
    </>
  );
}
