import { eq } from "drizzle-orm";
import { ArrowLeft, Layers } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { DilSaglayici } from "@/components/dil/dil-saglayici";
import { PageHeader } from "@/components/panel/page-header";
import { AsilposBranchCard, AsilposOldSecretCard } from "@/components/sube-islemleri/kasa-anahtari";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { BRANCH_FEATURES, type BranchFeature, branchFeatures, featureBranches, featureListFor, hasFeature } from "@/lib/branch-features";
import { BLIND_COUNT_GROUP, BRANCH_IDENTITY_GROUP, CALENDAR_GROUP, COMMISSION_GROUP, ASILPOS_GROUP, OZET_TABANI_GROUP, SHARED_FOR_NOW, SHIFT_PRESET_GROUP, STOCK_LEDGER_GROUP, STORE_VAT_GROUP, TILL_DEVICE_GROUP } from "@/lib/branch-settings/groups";
import { ayarGrubuAdi } from "@/lib/branch-settings/metin";
import { businessDate } from "@/lib/cash-report";
import { anaParaSubesi, BRANCH_ID_PATTERN, tillBranches } from "@/lib/branches";
import { effectiveSettings } from "@/lib/commission/report";
import { blindCountSettingOn } from "@/lib/kor-sayim";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import type { Dil } from "@/lib/dil";
import { LEGACY_POS_BRANCH_ID } from "@/lib/pos/tills";
import { konsolSubeYolu, panelden } from "@/lib/yonetim-host";
import { ozetTabaniKartiAcik, stokTabaniAcik } from "@/lib/ozet-para";
import { subeParasi } from "@/lib/para";
import { kdvGorunumu } from "@/lib/perakende/vergi";
import { ayarKartiTipteAcik, isTuruOf, type TipliAyarKarti } from "@/lib/sube-tipi";
import { shiftPresetsOf } from "@/lib/vardiya";
import { VARSAYILAN_OZET_TABANI } from "@/lib/weekly/core";
import { isletmeDuzeyi } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { resolveBranchSetting } from "@/server/branch-settings";
import { branchSettingView } from "@/server/branch-settings-view";
import { listBranches } from "@/server/branches";
import { cashSettingsCardData } from "@/server/cash/settings-card";
import { posKeyState } from "@/server/asilpos/branch";
import { readKasaSurumu } from "@/server/asilpos/kasa-surum";
import { menuGecisGorunumu } from "@/server/asilpos/menu-rapor";
import { paketServisGorunumu } from "@/server/asilpos/paket-servis";
import { getDb, schema as dbs } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { loadPosTillIds } from "@/server/pos/tills";
import { isEmailConfigured } from "@/server/notify/resend";
import { invoiceSourceOf } from "@/server/parasut/accounts";
import { parasutLinkCardData } from "@/server/parasut/link-card";

import { CashSettingsCard } from "../../kasa/cash-settings";
import { ChannelSettingsCard } from "../../komisyonlar/channel-settings";
import { ayarMetin } from "./ayar-metin";
import { BlindCountCard } from "./blind-count-card";
import { StockKipCard } from "./stock-kip-card";
import { StockInvoiceCard } from "./stock-invoice-card";
import { CalendarCard } from "./calendar-card";
import { MagazaKdvCard } from "./magaza-kdv-card";
import { BranchHoursSection } from "./hours-section";
import { BranchIdentityCard } from "./kimlik-card";
import { BranchFeaturesCard } from "./features-card";
import { SubeKasaDurumu } from "./kasa-durumu";
import { MenuKaynagiCard } from "./menu-kaynagi-card";
import { MuhasebeBaglantisiCard } from "./muhasebe-baglantisi-card";
import { OzetTabaniCard } from "./ozet-tabani-card";
import { PaketServisCard } from "./paket-servis-card";
import { ParasutLinkCard } from "./parasut-card";
import { ShiftPresetsCard } from "./shift-presets-card";
import { TillDeviceCard } from "./till-device-card";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => ayarMetin(dil).sayfa.baslik);

/**
 * Şube ayarları (/panel/subeler/[id]; docs/SUBE.md › Şube başına ayarlar), yalnız yönetici. Şubeye göre değişebilen
 * ayarlar tek sütunda, grup başına bir kart; "aynı" sunulan grupta "Diğer şubeyle aynı" seçimi. Şube adresten gelir:
 * panelin şube seçicisini değiştirmez, seçici ile form ayrışmaz. Kasa sayfasındaki kartla aynı bileşen. Metin okuyanın
 * dilinde (docs/DIL.md); henüz çevrilmemiş kartlar İngilizce sayfada Türkçe kalır ve Türkçe diye işaretlenir (TurkceKart).
 */
export default function BranchSettingsPage({ params }: PageProps<"/panel/subeler/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <DilKoku>
        <DilliSayfa params={params} />
      </DilKoku>
    </Suspense>
  );
}

/** Şube ve ayarları okunurken başlık kişinin dilinde görünür */
async function DilliSayfa({ params }: { params: PageProps<"/panel/subeler/[id]">["params"] }) {
  const dil = await istekDili();
  const m = ayarMetin(dil).sayfa;
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/subeler" title={m.baslik} description={m.yukleniyor} dil={dil} />
          <PageSkeleton rows={4} />
        </>
      }
    >
      <BranchSettingsContent params={params} />
    </Suspense>
  );
}

/**
 * Metni henüz Türkçe olan kart (docs/DIL.md › Kapsam): Türkçe sayfada olduğu gibi, İngilizce sayfada kendi kutusunda `lang="tr"`
 * (sağlayıcının `contents` kutusu sütunun aralığını almaz)
 */
function TurkceKart({ dil, children }: { dil: Dil; children: ReactNode }) {
  if (dil === "tr") return children;
  return (
    <div lang="tr">
      <DilSaglayici dil="tr" istek={dil}>
        {children}
      </DilSaglayici>
    </div>
  );
}

async function BranchSettingsContent({ params }: { params: PageProps<"/panel/subeler/[id]">["params"] }) {
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): kütük yalnız onun şubeleri, başka şubenin sayfası bulunamadı
  const me = await requireAdmin("sube");
  const dil = await istekDili();
  const m = ayarMetin(dil).sayfa;
  const { id } = await params;
  if (!BRANCH_ID_PATTERN.test(id)) notFound();
  const branches = await listBranches();
  // Silinenler'deki şubenin ayarları açılmaz (yalnız Yönetim konsolunda Silinenler durumu)
  const branch = branches.find((b) => b.id === id && !b.deletedAt);
  if (!branch) notFound();
  const others = tillBranches(branches).filter((b) => b.id !== id);
  const header = (
    <PageHeader
      path="/panel/subeler"
      title={m.baslik}
      dil={dil}
      description={m.aciklama(branch.name)}
      actions={
        <ButtonLink href="/panel/subeler" variant="ghost" size="sm">
          <ArrowLeft size={14} aria-hidden="true" /> {m.subeler}
        </ButtonLink>
      }
    />
  );
  if (branch.kind !== "fiziksel") {
    return (
      <>
        {header}
        <Notice tone="neutral" title={m.onlineBaslik(branch.name)} text={m.onlineMetin} />
      </>
    );
  }
  // Kasa bağlantısı (çok şube): kasası AsilPOS olan şubede ya da AsilPOS kurulumu yapılmış şubede (deneme günleri) AsilPOS
  // kartı (şubenin kendi geçiş günü ve anahtarı). Sunucu (saveAsilposSecret) aynı kurala bakar. ModPOS kartı canlı
  // bağlantıyla birlikte kaldırıldı (docs/planlar/modpos-kaldirma.md)
  // Kasa anahtarı Yönetim konsolunda değişir (K-C): asıl yöneticiye konsolun şube sayfasına bağlantı, öteki yöneticiye yalnız
  // cümle. Adres yonetim-host.ts kurucusundan (YONETIM_URL yoksa aynı adresteki /yonetim)
  const konsolUrl = isAnaAdmin(me) ? panelden(`${konsolSubeYolu(branch.id)}#asilpos`) : null;
  const [{ ids: tillIds }, [installed]] = await Promise.all([
    loadPosTillIds(),
    getDb().select({ id: dbs.asilposInstalls.id }).from(dbs.asilposInstalls).where(eq(dbs.asilposInstalls.branchId, branch.id)).limit(1),
  ]);
  const tillHere = tillIds.includes(branch.id);
  // Şubenin tipine bağlı kartlar (KP-10; src/lib/sube-tipi.ts TIPLI_AYAR_KARTLARI): yabancı şubede Paraşüt, paket servis
  // ve komisyon yok, banka POS kartında Türkiye'nin yazarkasaları yok; perakende şubede paket servis, komisyon ve hammadde
  // stoğunun iki kartı yok. Kafe Türkiye şubesinde (Tuzla, Marina) hepsi açık: sayfa bugünkü gibi
  const kartAcik = (kart: TipliAyarKarti) => ayarKartiTipteAcik(kart, branch);
  // Paraşüt hesabı ve komisyon bütün Türk lirası şubelerinin: şubelerle sınırlı yönetici hepsini görmüyorsa kart yok
  const isletmeGeneli = isletmeDuzeyi(me) === "admin";
  const asilposHere = tillHere || Boolean(installed);
  // Paket servis bağlantıları (Trendyol, Yemeksepeti, Getir) yalnız kasası AsilPOS olan şubede: değerler o kasaya gider. ModPOS'lu
  // şubede ve deneme kurulumunda kart yok (sunucu da reddeder)
  const paketServisHere = tillHere && branch.posSource === "asilpos" && kartAcik("paketServis");
  // Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026): yalnız mağaza şubesinde okunur ve çizilir; kafede okuma da kart da yok
  const magazaHere = isTuruOf(branch.businessType) === "perakende";
  // Haftalık özetin tabanı (PN09-taban): yalnız para birimi Türk lirası olmayan şubede (kendi haftalık özeti olan); Türk lirası
  // şubesinde okuma da kart da yok, Tuzla ve Marina'nın sayfası değişmez
  const ozetTabaniHere = ozetTabaniKartiAcik(branch);
  const [cash, parasut, commission, calendar, device, asilpos, secret, blindCount, shiftPresets, paketServis, stockLedger, invoiceSource, identity, kasaSurum, storeVat, ozetTabani] = await Promise.all([
    cashSettingsCardData(branch.id),
    parasutLinkCardData(branch.id),
    branchSettingView(COMMISSION_GROUP, branch.id),
    branchSettingView(CALENDAR_GROUP, branch.id),
    branchSettingView(TILL_DEVICE_GROUP, branch.id),
    // Öbür şubede yalnız eski anahtarın durumu (kasa kaynağı başka şubeye geçtiyse silinebilsin)
    branchSettingView(ASILPOS_GROUP, branch.id),
    asilposHere ? posKeyState(branch.id) : Promise.resolve(null),
    branchSettingView(BLIND_COUNT_GROUP, branch.id),
    branchSettingView(SHIFT_PRESET_GROUP, branch.id),
    paketServisHere ? paketServisGorunumu(branch.id) : Promise.resolve(null),
    branchSettingView(STOCK_LEDGER_GROUP, branch.id),
    // "Faturayla stok girişi" kartı yalnız şubeye fatura geliyorsa (faturasız, sitesiz işletmede görünmez)
    invoiceSourceOf(branch.id),
    // Kasanın fişindeki ad, adres, telefon ve fiş yazıları (TUT-1 PR-4): her fiziksel şubede aynı kart
    branchSettingView(BRANCH_IDENTITY_GROUP, branch.id),
    // Kasanın bildirdiği sürüm: 0.14.0'dan eski kasa kimliği almaz, kart bunu söyler
    asilposHere ? readKasaSurumu(branch.id) : Promise.resolve(null),
    magazaHere ? resolveBranchSetting(STORE_VAT_GROUP, branch.id) : Promise.resolve(null),
    ozetTabaniHere ? resolveBranchSetting(OZET_TABANI_GROUP, branch.id) : Promise.resolve(null),
  ]);
  // Menünün kaynağı (kip; docs/ASILPOS.md › Kasanın menü ucu, Kasanın geçiş raporu): AsilPOS kartının altında ayrı kart;
  // panelin istediği ve kasanın uyguladığı kip, kasanın son geçiş raporu, yöneticinin eylemleri (P3 karma, P6 panel)
  const menuGecis = asilposHere && secret ? await menuGecisGorunumu(branch.id, { site: hasFeature(branch, "site") }, undefined, undefined, dil) : null;
  // Tek şubelik özelliğin (karaoke) öbür şubedeki sahibi: kartta anahtar kapalı, "Marina şubesinde açık"
  const heldBy: Partial<Record<BranchFeature, string>> = {};
  for (const f of BRANCH_FEATURES.filter((x) => x.single)) {
    const holder = featureBranches(branches, f.id).find((b) => b.id !== branch.id);
    if (holder) heldBy[f.id] = holder.name;
  }
  return (
    <>
      {header}
      <div className="mx-auto max-w-2xl space-y-4">
        {others.length ? (
          <nav className="flex flex-wrap items-center gap-2" aria-label={m.oburleri}>
            <span className="text-sm text-ink-mute">{m.obur}</span>
            {others.map((b) => (
              <ButtonLink key={b.id} href={`/panel/subeler/${encodeURIComponent(b.id)}`} variant="secondary" size="sm">
                {b.name}
              </ButtonLink>
            ))}
          </nav>
        ) : null}
        {branch.active ? null : <Notice tone="warn" size="sm" title={m.kapali(branch.name)} text={m.kapaliMetin} />}
        <BranchFeaturesCard branchId={branch.id} branchName={branch.name} features={branchFeatures(branch)} heldBy={heldBy} list={featureListFor(branch, dil)} />
        <CashSettingsCard {...cash} emailConfigured={isEmailConfigured()} />
        {/* Paraşüt kartının açılmadığı şubede (ülkesi TR olmayan) aynı yuvada "bağlı değil, isteğe bağlı" bilgi kartı (KP-51 b).
            Aynı yuva: Türkiye şubesinin çizimi (React'in kimlikleri dahil) bayt bayt değişmez */}
        {kartAcik("parasut") ? (
          isletmeGeneli ? (
            <TurkceKart dil={dil}>
              <ParasutLinkCard data={parasut} />
            </TurkceKart>
          ) : null
        ) : (
          <MuhasebeBaglantisiCard branch={branch} dil={dil} />
        )}
        {asilposHere && secret ? (
          <TurkceKart dil={dil}>
            <AsilposBranchCard
              data={{
                branchId: branch.id,
                switchDay: asilpos.value.switchDay,
                stored: asilpos.secrets.secret ?? "none",
                source: secret.source,
                problem: secret.problem,
                envName: secret.envName,
                sourceModpos: branch.posSource !== "asilpos",
                till: tillHere,
                legacy: branch.id === LEGACY_POS_BRANCH_ID,
                ...(anaParaSubesi(branch) ? {} : { yabanci: { gecisUrl: isAnaAdmin(me) ? panelden(konsolSubeYolu(branch.id)) : null } }),
              }}
              // Burada salt okunur: döndürmek ve silmek Yönetim konsolunda (saveAsilposSecret yalnız konsol oturumunu kabul eder)
              konsolUrl={konsolUrl}
              // Ayarlar yalnız Türk lirası şubesinde açık: öbür şubenin kasa durumu, retleri ve günleri bu kartta
              durum={
                anaParaSubesi(branch) ? null : (
                  <DilKoku dil={dil}>
                    <SubeKasaDurumu branchId={branch.id} />
                  </DilKoku>
                )
              }
            />
          </TurkceKart>
        ) : (asilpos.secrets.secret ?? "none") !== "none" ? (
          <TurkceKart dil={dil}>
            <AsilposOldSecretCard branchId={branch.id} konsolUrl={konsolUrl} />
          </TurkceKart>
        ) : null}
        {menuGecis ? <MenuKaynagiCard view={menuGecis} branchName={branch.name} site={hasFeature(branch, "site")} /> : null}
        {paketServis ? (
          <TurkceKart dil={dil}>
            <PaketServisCard view={paketServis} />
          </TurkceKart>
        ) : null}
        <BranchIdentityCard branchId={branch.id} branchName={branch.name} value={identity.value} asilpos={asilposHere} kasaSurum={kasaSurum} />
        {/* Açılış saatleri (site ↔ panel; docs/SUBE.md › Açılış saatleri): yalnız siteye bağlı şubede, kendi Suspense'inde */}
        {hasFeature(branch, "site") ? (
          <Suspense fallback={null}>
            <BranchHoursSection branchId={branch.id} branchName={branch.name} />
          </Suspense>
        ) : null}
        {/* Banka POS her şubede; Türkiye'nin yazarkasa seçenekleri ve adı yalnız Türkiye şubesinde (KP-10) */}
        <TillDeviceCard view={device} asilpos={tillHere} yazarkasa={kartAcik("kasaCihazi")} />
        <BlindCountCard
          branchId={branch.id}
          branchName={branch.name}
          on={blindCountSettingOn(blindCount.value.enabled, tillHere)}
          isDefault={blindCount.value.enabled === null}
          asilpos={tillHere}
        />
        {invoiceSource.linked && kartAcik("faturaStok") ? <StockInvoiceCard branchId={branch.id} branchName={branch.name} changes={stockLedger.value.invoiceToStock} today={businessDate(new Date())} /> : null}
        {kartAcik("stokKipi") ? <StockKipCard branchId={branch.id} branchName={branch.name} kip={stockLedger.value.kip} invoicesLinked={invoiceSource.linked} /> : null}
        {storeVat ? <MagazaKdvCard branchId={branch.id} branchName={branch.name} vergi={kdvGorunumu(branch.country, dil, storeVat.value.varsayilan)} /> : null}
        {/* Yemek kartı ve platformlar bu şubede kullanılıyorsa (şube özelliği yemek_karti) ya da başka şube bu şubenin
            sürelerini kullanıyorsa (oradaki "X şubesinde düzenle" buraya gelir) */}
        {isletmeGeneli && kartAcik("komisyon") && (hasFeature(branch, "yemek_karti") || commission.link?.sharedWith.length) ? (
          <TurkceKart dil={dil}>
            <ChannelSettingsCard settings={effectiveSettings(commission.value.channels)} branchId={branch.id} link={commission.link} anchor="komisyon" />
          </TurkceKart>
        ) : null}
        <CalendarCard view={calendar} />
        {/* Sabahçı ve akşamcının saatleri (Vardiya ekranı); seçilmemişse bugünkü sabit saatler */}
        <ShiftPresetsCard
          branchId={branch.id}
          branchName={branch.name}
          presets={shiftPresetsOf(branch.id, shiftPresets.value.presets)}
          isDefault={shiftPresets.value.presets === null}
        />
        {/* Alanın yanındaki para birimi şubenin profilinden (simgesi; tanınmayan birimde kodu) */}
        {ozetTabani ? (
          <OzetTabaniCard
            branchId={branch.id}
            branchName={branch.name}
            birim={subeParasi(branch).simge || branch.currency || ""}
            value={ozetTabani.value}
            varsayilan={VARSAYILAN_OZET_TABANI}
            stokAcik={stokTabaniAcik(branch)}
          />
        ) : null}
        <Card>
          <CardHeader icon={<Layers />} title={m.ortakBaslik} description={m.ortakAciklama} />
          <ul className="flex flex-wrap gap-2 px-5 pb-5">
            {SHARED_FOR_NOW.map((g) => (
              <li key={g.id}>
                <Badge tone="gray">{ayarGrubuAdi(g, dil)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
