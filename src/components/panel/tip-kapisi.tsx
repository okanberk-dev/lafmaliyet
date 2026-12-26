import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { kapsamParaBirimi, kapsamSubeTipi } from "@/lib/branch-features";
import { ekranParadaAcik, paraKapaliNedeni } from "@/lib/ekran-para";
import { ekranParaMetin } from "@/lib/ekran-para-metin";
import { hesapMarkasiOf } from "@/lib/eposta-marka";
import { ekranTipteAcik, isTuruOf, tipKapaliMetni, tipliEkran, type SubeDili } from "@/lib/sube-tipi";
import { requireUser } from "@/server/auth/dal";
import { branchScope, gorunurKutuk, type BranchScopeState } from "@/server/branch-scope";
import { istekDili, magazaDili } from "@/server/dil";
import { ekranAcikSubeler, ekranAdi } from "@/server/ekran-tipi";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";

import { FeatureOff } from "./feature-off";
import { kafesizBaslik, PageHeader } from "./page-header";

/** Seçili şubenin kendi dili; kişi dil seçmemişse kartın dili */
function seciliSubeninDili(view: BranchScopeState): SubeDili {
  const dil: SubeDili = view.branches.find((b) => b.id === view.scope)?.locale === "en" ? "en" : "tr";
  return dil;
}

/**
 * Şube tipine bağlı ekranın kapısı (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde ekran kapalıysa
 * "Hammaddeler bu şubede kullanılmıyor" kartı (açık olduğu şubelerin düğmeleriyle; FeatureOff; şubenin dilinde,
 * tipKapaliMetni), değilse null. Sayfa
 * başlığını kendisi çizer, kartı onun altına koyar. Düğmeler kişinin görebildiği şubelerin (`gorunurKutuk`). "Tümü"de ve kafe Türkiye şubesinde her zaman null.
 *
 * Aynı kapı ekranın para birimi boyutuna da bakar (P3; src/lib/ekran-para.ts): tipte açık ama şubenin para biriminde
 * kapalı ekranda (Türk lirası olmayan şubede biçimleyiciye geçmemiş ya da işletme geneli ekran) "Bu ekran bu şubenin
 * para biriminde henüz gösterilmiyor" kartı; düğmeler yalnız ekranın gerçekten açık olduğu şubelere götürür. İki boyut
 * birlikte kapalıysa tipin kartı gelir. `path` sayfanın gerçek adresidir (düğmeler `?sube=` ile onu açar)
 */
export async function tipKapisi(path: string, opts: { admin: boolean }): Promise<ReactNode | null> {
  const e = tipliEkran(path);
  const view = await branchScope();
  // Şubelerle sınırlı yönetici: "Tümü"sünde ve online kanalında koşul kendi şubelerinden (kafesi yoksa kafe ekranı kapalı)
  const sinirli = kapsamliKisiOf() !== null;
  if (e && !ekranTipteAcik(path, kapsamSubeTipi(view.scope, view.branches, sinirli))) {
    // Kart kişinin seçtiği dilde, seçmemişse şubenin dilinde (KP-49 artığı; mağaza ekranlarının kapısı gibi, src/app/panel/magaza/sayim/kapi.tsx). Tipte kapalı
    // yalnız tek şube seçiliyken olur; Türkçe şubede metin bugünkü gibi
    const dil = await magazaDili({ locale: seciliSubeninDili(view) });
    const m = tipKapaliMetni(e, dil);
    return (
      <Card>
        <FeatureOff title={m.baslik} path={path} on={ekranAcikSubeler(path, await gorunurKutuk(view.branches))} locked={view.locked} admin={opts.admin} emptyText={m.neden} dil={dil} />
      </Card>
    );
  }
  // Tip para biriminin sınıfına da girer (KP-56): Bugün yabancı para birimli mağazada parasız içerikle açık
  if (ekranParadaAcik(path, kapsamParaBirimi(view.scope, view.branches, sinirli), kapsamSubeTipi(view.scope, view.branches, sinirli))) return null;
  // Panelin ekranı: kart kişinin dilinde (seçmemişse Türkçe; sayfanın başlığı da öyle)
  const dil = await istekDili();
  return (
    <Card>
      <FeatureOff title={ekranParaMetin(dil).baslik} path={path} on={ekranAcikSubeler(path, await gorunurKutuk(view.branches))} locked={view.locked} admin={opts.admin} emptyText={paraKapaliNedeni(path, dil)} dil={dil} />
    </Card>
  );
}

/**
 * Perakende şubede kapalı ekranın başlığı: kartla aynı dilde ve adda ("Reçete defteri" / "Reçete defteri bu şubede
 * kullanılmıyor"). Sayfanın kendi başlığı kafenin ekranını anlatır ve panelin dilindedir: açıklaması, düğmeleri ve menü
 * satırı mağazada çizilmez. Ekran açıksa ya da şube kafeyse null (docs/DIL.md › Mağazanın sözü)
 */
async function magazaKapaliBasligi(path: string): Promise<ReactNode | null> {
  const view = await branchScope();
  const sinirli = kapsamliKisiOf() !== null;
  const tip = kapsamSubeTipi(view.scope, view.branches, sinirli);
  if (!tip || isTuruOf(tip.businessType) === "kafe") return null;
  const tipte = !ekranTipteAcik(path, tip);
  if (!tipte && ekranParadaAcik(path, kapsamParaBirimi(view.scope, view.branches, sinirli), tip)) return null;
  // Dil kartınki (tipKapisi): tipte kapalıda şubenin, para biriminde kapalıda kişinin
  const dil = tipte ? await magazaDili({ locale: seciliSubeninDili(view) }) : await istekDili();
  return <PageHeader title={ekranAdi(path, dil)} dil={dil} />;
}

/** Kapalı ekranın sayfası: `baslik` (mağazada yerine kartla aynı ad ve dil) ve altında `kart` (tipKapisi) */
export async function KapaliEkran({ path, baslik, kart }: { path: string; baslik: ReactNode; kart: ReactNode }) {
  return (
    <>
      {(await magazaKapaliBasligi(path)) ?? baslik}
      {kart}
    </>
  );
}

/** Kapının üstünde çizilen başlık (kapı yalnız içeriği sarıyorsa): mağazada kapalı ekranda KapaliEkran'ınkiyle aynı */
export async function EkranBasligi({ path, children }: { path: string; children: ReactNode }) {
  return (await magazaKapaliBasligi(path)) ?? children;
}

/**
 * Sayfanın kapısı, sarmalayıcı biçimi (P3): tipKapisi kapalı derse `baslik` (sayfa başlığı; zaten sayfanın üstünde
 * çiziliyorsa verilmez) ve kart, açık derse `children`. Kapalıyken `children` hiç çizilmez (sunucu bileşenleri ve veri
 * okumaları çalışmaz). Birden çok Suspense bölümü olan sayfada bölümlerin hepsini sarar. Sayfanın Suspense'i içinde
 * durur (seçili şubeyi çerezden okur). Tuzla, Marina ve "Tümü"de `children`ı olduğu gibi verir. Mağazaya ya da
 * yurt dışı şubesine bağlı hesapta başlığın kafeyi anan açıklaması çizilmez (docs/DIL.md › Panelin adı). `ek`: başlık ile
 * kart arasında kalan not (başlığı sayfanın üstünde çizilen ekranda yalnız not)
 */
export async function EkranKapisi({ path, baslik, ek, children }: { path: string; baslik?: ReactNode; ek?: ReactNode; children: ReactNode }) {
  // Ekranın kendi kapısı sayfadadır (sınıfıyla); burada yalnız şubenin tipi ve para birimi sorulur
  const user = await requireUser("sube");
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi(path, { admin: user.role === "admin" });
  if (!kapali) return children;
  const kart = (
    <>
      {ek}
      {kapali}
    </>
  );
  if (!baslik) return kart;
  const asil = hesapMarkasiOf((await branchScope()).branches, user) === "asil";
  return <KapaliEkran path={path} baslik={asil ? kafesizBaslik(baslik) : baslik} kart={kart} />;
}
