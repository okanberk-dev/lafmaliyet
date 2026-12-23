import { BriefcaseBusiness, CalendarCheck, Info } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { IconTile, toneFor } from "@/components/ui/icon-tile";
import { PageSkeleton } from "@/components/ui/misc";
import type { BranchRow } from "@/lib/branches";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { hasModpos, modposNames } from "@/lib/modpos/kapsam";
import { magazaYardimMetinleri } from "@/lib/perakende/yardim-metin";
import { ekranTipteAcik, type SubeTipi, ulkeOf, VARSAYILAN_ULKE } from "@/lib/sube-tipi";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { type CurrentUser, requireUser } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { istekDili, magazaDili } from "@/server/dil";
import { kisininKapsamParasi, kisininKapsamTipi } from "@/server/ekran-tipi";

import { yardimSekmeBasligi } from "../baslik";
import { buildFaq } from "../faq-build";
import { HelpFaq, HelpFaqFallback } from "../faq-search";
import { forKasa, KASA_HELP_UNKNOWN, type KasaHelp } from "../kasa-metni";
import { MagazaYardim, magazadaAcik, yardimMagazasi } from "../magaza-yardim";
import { RoutineSteps } from "../routine-steps";
import { staffHelpFor, staffPathText } from "./content";
import { mudurIsleri, yardimDilde } from "./dilde";
import { magazaKasaSorulari, magazaMudurIsleri } from "./magaza-kasa";
import { ManagerHelpList } from "./mudur";
import { personelYardimMetin } from "./personel-yardim-metin";

export const generateMetadata = (): Promise<Metadata> => yardimSekmeBasligi("personel");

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
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/**
 * Okuyanın şubesi ve Yardım'ını okuduğu mağaza (kafede null). Başlık ile içerik buradan okur: ikisi hep aynı dildedir.
 * `secili`: şubesine kilitli kişinin şubesi, şubelerle sınırlı yöneticinin seçimi ("Tümü"de şubelerinin hepsi mağazaysa
 * ilk açık mağaza); bütün şubeleri gören yöneticide yalnız seçili şube mağazaysa personelinki
 */
async function okuyaninYeri(me: CurrentUser) {
  const branches = await listBranches().catch(() => null);
  const sinirli = kapsamliMi(me);
  const secili = me.branchId ?? (sinirli ? await currentBranchScope() : null);
  // yönetici-kapsamı: muaf kapsamı currentBranchScope verir; yalnız mağazanın Yardım'ı mı seçilir, veri okunmaz
  const kapsam = secili ?? (me.role === "admin" ? await currentBranchScope() : null);
  const magaza = yardimMagazasi(kapsam, kapsam && branches ? kisininKapsamTipi(kapsam, branches) : null, branches);
  return { branches, sinirli, secili, magaza };
}

/**
 * Başlık içeriğin dilinde (kafede kişinin, mağazada mağaza ekranlarının): içerik okunurken de görünür. Mağazada kendi dil
 * köküyle çizilir: dili sayfanınkinden farklıysa ekran okuyucu da o dilde okur
 */
async function DilliSayfa() {
  const { magaza } = await okuyaninYeri(await requireUser("sube"));
  const dil = await (magaza ? magazaDili(magaza) : istekDili());
  const m = personelYardimMetin(dil);
  const baslik = <PageHeader path="/panel/yardim/personel" role="staff" title={m.baslik} description={m.aciklama} dil={dil} />;
  return (
    <>
      {magaza ? <DilKoku dil={dil}>{baslik}</DilKoku> : baslik}
      <Suspense fallback={<PageSkeleton rows={6} />}>
        <StaffHelpContent />
      </Suspense>
    </>
  );
}

async function StaffHelpContent() {
  const me = await requireUser("sube");
  const { branches, sinirli, secili, magaza } = await okuyaninYeri(me);
  const own = secili ? branches?.find((b) => b.id === secili) : undefined;
  if (magaza) return <StaffShopHelp me={me} sube={magaza} sinirli={sinirli} />;
  const dil = await istekDili();
  const m = personelYardimMetin(dil);
  // Arama ve adım düğmelerinin İngilizcesi mağazanın Yardım'ınınkiyle aynı; Türkçesi bileşenlerin kendi varsayılanı
  const ortak = dil === "en" ? magazaYardimMetinleri(dil) : null;
  // Türkçesi kartın kendi varsayılanı
  const isler = dil === "en" ? mudurIsleri(dil) : undefined;
  const kasa = kasaOf(branches, own);
  const acik = sinirli && secili && branches ? ekranAcik(kisininKapsamTipi(secili, branches), kisininKapsamParasi(secili, branches)) : ekranAcik(own, own?.currency);
  const { routine, groups } = yardimDilde(staffHelpFor(acik), dil);
  const faq = buildFaq(
    groups.map((g) => ({ ...g, items: g.items.map((f) => ({ ...f, a: forKasa(f.a, kasa) })) })),
    staffPathText,
  );
  return (
    <div className="space-y-4">
      {/* Müdür (docs/ROLLER.md): personelin her ekranına ek olarak yaptıkları; personelin içeriği aynı kalır */}
      {me.role === "manager" ? (
        <Card>
          <CardHeader icon={<BriefcaseBusiness />} title={m.mudurOlarak} description={m.mudurOlarakAciklama} />
          <ManagerHelpList isler={isler} />
        </Card>
      ) : null}
      {/* Şubelerle sınırlı yönetici: şubesinin müdürünün yaptıklarını da bilir; yöneticinin Yardım'ı işletme geneli onunsa açık */}
      {sinirli ? (
        <Card>
          <CardHeader icon={<BriefcaseBusiness />} title={m.mudurNeYapar} description={m.mudurNeYaparAciklama} />
          <ManagerHelpList acik={acik} isler={isler} />
        </Card>
      ) : null}
      <Card>
        <CardHeader icon={<CalendarCheck />} title={m.neZaman} description={m.neZamanAciklama} />
        <CardContent>
          <RoutineSteps
            metin={ortak?.adimDugmesi}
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
        <CardHeader icon={<Info />} title={m.nasil} description={m.nasilAciklama} />
        <CardContent>
          <Suspense fallback={<HelpFaqFallback groups={faq} metin={ortak?.arama} />}>
            <HelpFaq groups={faq} metin={ortak?.arama} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Mağazada: mağazanın Yardım'ı. Türkiye mağazasında kasa raporunun soruları (yazarkasa, geç rapor, istekler) mağazanın
 * kendi metninde yok; onlar mağazanın sözcüğüyle (magaza-kasa.tsx) altına eklenir, müdürün ek kartı da. Bütün
 * şubeleri gören yönetici personelin gördüğünü okur
 */
async function StaffShopHelp({ me, sube, sinirli }: { me: CurrentUser; sube: BranchRow; sinirli: boolean }) {
  // yönetici-kapsamı: muaf sınırlı yönetici ayrı (sinirli); bütün şubeleri gören personelin sorularını okur
  const rol = me.role === "admin" && !sinirli ? "staff" : me.role;
  const kisi = sinirli ? me : null;
  const kasaAcik = ekranAcik(sube, sube.currency);
  const mudurKarti = rol !== "staff" && kasaAcik("/panel/kasa");
  const acik = magazadaAcik(rol, sube, kisi);
  const [dil, menuDili] = await Promise.all([magazaDili(sube), istekDili()]);
  const m = personelYardimMetin(dil);
  const kasaSorulari = magazaKasaSorulari(sube, kasaAcik, dil);
  return (
    <MagazaYardim rol={rol} sube={sube} kisi={kisi} dil={dil} menuDili={menuDili} ekGruplar={buildFaq(kasaSorulari, staffPathText)}>
      {mudurKarti ? (
        <Card>
          <CardHeader icon={<BriefcaseBusiness />} title={sinirli ? m.mudurNeYapar : m.mudurOlarak} description={m.magazaMudurAciklama} />
          <ManagerHelpList acik={acik} isler={magazaMudurIsleri(sube, dil)} />
        </Card>
      ) : null}
    </MagazaYardim>
  );
}
