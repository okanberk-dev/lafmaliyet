import type { Metadata } from "next";
import { LockKeyhole } from "lucide-react";
import { Suspense } from "react";

import { Card } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { sortBranches } from "@/lib/branches";
import { kapsamMetni } from "@/lib/yonetici-kapsami";
import { requireUser } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";

export const metadata: Metadata = { title: "Ekran kapalı" };

/**
 * Şubelerle sınırlı yöneticinin kapalı ekranı (docs/ROLLER.md › Şubelerle sınırlı yönetici; R8): sınıfsız ya da ona kapalı
 * sınıflı bir sayfa ya da eylem buraya yönlendirir (src/server/auth/dal.ts › kapsamDisi). Metin hesabın şubelerinin adlarını
 * söyler; başka şubenin adı geçmez. Kapsamsız hesap da açabilir (eski bir bağlantı): şube satırı boş kalır
 */
export default function KapsamDisiPage() {
  // Oturum ve şube adları akışla gelir (bütün panel sayfaları gibi): kabuk önceden hazırlanır
  return (
    <Suspense
      fallback={
        <div aria-busy="true" aria-label="Yükleniyor">
          <Skeleton className="h-72 rounded-card" />
        </div>
      }
    >
      <KapsamDisi />
    </Suspense>
  );
}

async function KapsamDisi() {
  const user = await requireUser("kendi");
  const S = user.subeKapsami ?? [];
  const adlar = S.length ? sortBranches((await listBranches()).filter((b) => S.includes(b.id))).map((b) => b.name) : [];
  return (
    <Card>
      <EmptyState
        icon={<LockKeyhole aria-hidden="true" />}
        title={kapsamMetni("tr", "EKRAN_BASLIK")}
        description={adlar.length ? kapsamMetni("tr", "EKRAN_GOVDE", adlar) : undefined}
        action={
          <ButtonLink href="/panel" variant="secondary" size="lg">
            {kapsamMetni("tr", "EKRAN_DUGME")}
          </ButtonLink>
        }
      />
    </Card>
  );
}
