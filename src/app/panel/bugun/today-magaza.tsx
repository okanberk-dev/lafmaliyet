import "server-only";

import { CircleCheck, ClipboardCheck, PackageMinus, PackagePlus, PackageSearch, ScanBarcode, Store, TrendingDown, UsersRound } from "lucide-react";

import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { PastelTone } from "@/components/ui/icon-tile";
import { branchFeatures } from "@/lib/branch-features";
import { magazaDiliCoz } from "@/lib/dil";
import { MAGAZA_SAYIM_YOLU, magazaEkraniAcik } from "@/lib/perakende/magaza-ekranlari";
import { magazaGunuMetinleri, magazaGunuSatirlari, type MagazaGunu, type MagazaGunuSatiri } from "@/lib/perakende/magaza-gunu";
import { anMetni, saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { magazadaSubesiz } from "@/lib/perakende/magaza-yetkileri";
import { can } from "@/lib/roles";
import type { SubeDili } from "@/lib/sube-tipi";
import { VARDIYA_PATH } from "@/lib/vardiya";
import type { CurrentUser } from "@/server/auth/dal";
import { selectedBranchRow } from "@/server/branch-scope";
import { safe } from "@/server/data/today-safe";
import { magazaEksiOku } from "@/server/perakende/magaza-eksi";
import { magazaGunu } from "@/server/perakende/stok-belgesi";

/** Bugün'ün mağaza kartının verisi ve dili (kişinin seçimi, yoksa şubenin dili; mağaza ekranlarının kuralı) */
export interface MagazaKarti {
  gun: MagazaGunu;
  dil: SubeDili;
  /** Mağazanın ülkesi: kasanın özetinin anı mağazanın saatiyle yazılır */
  ulke?: string | null;
}

/**
 * Mağaza kartının verisi (KP-56; docs/BUGUN.md › Mağaza şubesinde): yalnız tek mağaza seçiliyken, stok açıkken
 * (src/lib/perakende/magaza-ekranlari.ts › magazaEkraniAcik, menünün kuralı) ve kişi sayabiliyorken (`stok.say`). Şubesiz
 * kişide, "Tümü"de, kafede ve stoğu kapalı mağazada mağaza tablolarına sorgu gitmez: null, kart çizilmez. Okunamazsa da null
 * (Bugün'ün öteki kaynakları gibi: sayfa açılır)
 */
export async function loadMagazaKarti(user: CurrentUser): Promise<MagazaKarti | null> {
  if (!can(user.role, "stok.say") || magazadaSubesiz(user)) return null;
  const sube = await selectedBranchRow();
  if (!sube || !magazaEkraniAcik(branchFeatures(sube), sube)) return null;
  const [gun, eksi] = await Promise.all([
    safe(magazaGunu({ id: user.id, name: user.name, role: user.role, branchId: user.branchId ?? null }, sube.id)),
    can(user.role, "stok.onay") ? safe(magazaEksiOku(sube.id, branchFeatures(sube))) : null,
  ]);
  return gun ? { gun: eksi ? { ...gun, eksi } : gun, dil: magazaDiliCoz(user, sube.locale), ulke: sube.country } : null;
}

/** Satırın ikonu ve karo rengi (ActivityItem: 0 yeşil, 1 turuncu, 2 mavi, 3 kırmızı, 4 mor) */
function look(s: MagazaGunuSatiri): { icon: React.ReactNode; tone: PastelTone } {
  switch (s.key) {
    case "sayim":
      return { icon: <ScanBarcode />, tone: 2 };
    case "onay":
      return { icon: <ClipboardCheck />, tone: 1 };
    case "mal-kabul":
      return { icon: <PackagePlus />, tone: 4 };
    case "cikis":
      return { icon: <PackageMinus />, tone: 1 };
    case "eksi":
      return { icon: <TrendingDown />, tone: 3 };
    case "az-kalan":
      return { icon: <PackageSearch />, tone: 1 };
    case "bos":
      return { icon: <CircleCheck />, tone: 0 };
  }
}

/**
 * Bugün · mağaza kartı ("Bugün mağazada"): perakende şubede "Bugün kafede"nin yerinde. Süren sayım ve taslak mal kabul;
 * yetkiliye onay bekleyen sayım ve tamamlanmayı bekleyen stok çıkışı, Mağaza'da eksiye düşen ve az kalan ürünler; sonda bugünün vardiyası. Yalnız sayı ve bağlantı: para,
 * beklenen ve fark yok; yabancı para birimli mağazada da çizilir. Kart şubenin dilinde (`lang`; noktanın ekran okuyucu
 * etiketi de); başlıktaki düğme Sayımlar'a
 */
export function TodayStore({ kart, vardiya }: { kart: MagazaKarti; vardiya: string | null }) {
  const m = magazaGunuMetinleri(kart.dil);
  const satirlar = magazaGunuSatirlari(kart.gun, kart.dil, (iso) => anMetni(iso, kart.dil === "en" ? "en-GB" : "tr-TR", saatDilimiOf(kart.ulke)));
  return (
    <Card lang={kart.dil} data-bugun-magaza>
      <CardHeader
        icon={<Store />}
        title={m.baslik}
        actions={
          <ButtonLink href={MAGAZA_SAYIM_YOLU} variant="secondary" size="sm" className="pointer-coarse:h-11">
            {m.sayimDugmesi}
          </ButtonLink>
        }
      />
      <CardContent className="px-3 sm:px-5">
        <ActivityList>
          {satirlar.map((s) => {
            const { icon, tone } = look(s);
            return <ActivityItem key={s.key} icon={icon} tone={tone} title={s.metin} href={s.href} dot={s.ton === "onay" ? "info" : undefined} dotLabel={m.onemli} wrap />;
          })}
          {/* Bugünün vardiyası (docs/VARDIYA.md): kafede "Bugün kafede" kartındaydı */}
          {vardiya ? <ActivityItem key="vardiya" icon={<UsersRound />} tone={2} title={vardiya} href={VARDIYA_PATH} wrap /> : null}
        </ActivityList>
      </CardContent>
    </Card>
  );
}
