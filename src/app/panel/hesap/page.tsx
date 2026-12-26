import { eq } from "drizzle-orm";
import { Download, KeyRound, Languages, MonitorDown, PlugZap, Store, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import { AsilDots, AsilPosMatrix } from "@/components/brand";
import { DilKoku } from "@/components/dil/dil-koku";
import { DIL_ADI, dilMetin } from "@/components/dil/dil-metin";
import { HesapDili } from "@/components/dil/dil-secimi";
import { Yukleniyor } from "@/components/dil/yukleniyor";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ACCENT_CARD, Skeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { isAnaAdminEmail } from "@/lib/asil-yonetici";
import { twoFactorRequiredFor } from "@/lib/admin-security";
import { cn } from "@/lib/utils";
import {
  branchViewCardState,
  type BranchViewPrefs,
  defaultView,
  viewAreasFor,
} from "@/lib/branch-view";
import { authMetin } from "@/lib/auth-metin";
import { istekDiliCoz, type Dil } from "@/lib/dil";
import { turkceYerKaldi } from "@/lib/dil/ev-ekranlari";
import { hesapMarkasiOf } from "@/lib/eposta-marka";
import { gorunumMetin } from "@/lib/gorunum-metin";
import { rolMetin } from "@/lib/rol-metin";
import { installForAccount, uzaktanAnahtariBekliyor } from "@/server/asilpos/kurulum";
import { sortBranches } from "@/lib/branches";
import { kapsamliMi, kapsamMetni } from "@/lib/yonetici-kapsami";
import { type CurrentUser, requireUser } from "@/server/auth/dal";
import { staffBranchLock, userBranchView } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { sayfaIsYeri } from "@/server/ekran-tipi";
import { loadMyConnections } from "@/server/mcp/connections";

import { BranchViewCard, type BranchViewRow } from "./branch-view-card";
import { ConnectionsCard } from "./connections";
import { InstallAppCard } from "./install-app";
import { AccountAvatar, PasswordForm, ProfileForm } from "./password-form";
import { oturumNotuOf } from "./session-note";
import { SessionsCard } from "./sessions";
import { TwoFactorCard } from "./two-factor";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => hesapMetin(dil).baslik);

export default function AccountPage() {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <Suspense fallback={<AccountSkeleton />}>
        <DilKoku>
          <Baslik />
          <Account />
        </DilKoku>
      </Suspense>
    </div>
  );
}

async function Baslik() {
  const dil = await istekDili();
  const m = hesapMetin(dil);
  return <PageHeader title={m.baslik} path="/panel/hesap" description={m.aciklama} dil={dil} />;
}

function AccountSkeleton() {
  return (
    <Yukleniyor className="space-y-4 lg:space-y-6">
      <Skeleton className="h-[72px] rounded-card" />
      <Skeleton className="h-[320px] rounded-card" />
      <Skeleton className="h-[280px] rounded-card" />
    </Yukleniyor>
  );
}

/**
 * Hesabım › Şube görünümü kartının verisi (docs/SUBE.md › Şube ayrımı; kural `branchViewCardState`): tek şube açıkken
 * ve para ekranı olmayan rolde yok, şubesine kilitli hesapta tek satır, öteki hesapta rolün ekranlarının satırları
 */
async function loadBranchView(user: CurrentUser, dil: Dil): Promise<{ kind: "kilitli"; line: string } | { kind: "kart"; rows: BranchViewRow[]; prefs: BranchViewPrefs } | null> {
  const g = gorunumMetin(dil);
  // Şubelerle sınırlı yönetici: tek satır, gördüğü şubelerin adları (docs/ROLLER.md › Şubelerle sınırlı yönetici)
  if (kapsamliMi(user)) {
    const S = user.subeKapsami ?? [];
    const adlar = sortBranches((await listBranches()).filter((b) => S.includes(b.id))).map((b) => b.name);
    return { kind: "kilitli", line: kapsamMetni(dil, "HESABIM", adlar) };
  }
  const [branches, lock, prefs] = await Promise.all([listBranches(), staffBranchLock(), userBranchView()]);
  const locked = lock !== null || user.role === "manager";
  const state = branchViewCardState({ role: user.role, locked, activeBranches: branches.filter((b) => b.active).length });
  if (state === "yok") return null;
  if (state === "kilitli") {
    const name = branches.find((b) => b.id === (lock ?? user.branchId))?.name;
    return name ? { kind: "kilitli", line: g.kilitli(name) } : null;
  }
  const rows = viewAreasFor(user.role).map((area): BranchViewRow => {
    const { label, help, modes, firmOnly } = g.alan[area];
    return { area, label, help, modes, firmOnly, fallback: defaultView(area) };
  });
  return { kind: "kart", rows, prefs };
}

async function Account() {
  const dil = await istekDili();
  const m = hesapMetin(dil);
  const a = authMetin(dil).hesap;
  const ASIL_EPOSTA_SABIT = a.asilEpostaSabit;
  const ALWAYS_COMPANY_WIDE = gorunumMetin(dil).herZaman;
  const g = gorunumMetin(dil);
  const sessionsNote = oturumNotuOf(dil);
  const d = dilMetin(dil);
  const k = authMetin(dil).kurulum;
  const kurulum = { bekliyor: k.bekliyor, kuruldu: k.kuruldu, "suresi-doldu": k.sureDoldu, iptal: k.iptal };
  // Kişinin kendi hesabı: şubelerle sınırlı yöneticiye de açık ("kendi")
  const user = await requireUser("kendi");
  // Seçim yokken kişinin göreceği dil; şubesi İngilizce olup ekranlarının kapısı kapalı kişiye ne zaman değişeceği de yazılır
  const varsayilan = istekDiliCoz({ ...user, locale: null });
  const varsayilanSonra = Boolean(user.evDili) && user.evDili !== varsayilan;
  // Bağlı uygulamalar (Claude bağlantısı) yalnız yöneticide; okunamazsa sayfanın geri kalanı yine açılır
  const [[security], connections] = await Promise.all([
    getDb().select({ totpEnabled: s.users.totpEnabled, recoveryCodes: s.users.recoveryCodes }).from(s.users).where(eq(s.users.id, user.id)).limit(1),
    // Claude bağlantısı şubelerle sınırlı yöneticiye kapalı (K12)
    // yönetici-kapsamı: kapali Claude bağlantısı
    user.role === "admin" && !kapsamliMi(user)
      ? loadMyConnections(user.id, dil).catch((e) => {
          console.error("Bağlı uygulamalar okunamadı", e);
          return null;
        })
      : null,
  ]);
  // AsilPOS kurulumu (docs/ASILPOS.md › Şube kurulumu): şubenin son bağlantısı yalnız şubenin kendi hesabına (bağlantının
  // gittiği adres, şubeye kilitli personel). Şubenin öbür personeli, müdür ve yönetici görmez: bağlantıdaki
  // kod kasanın eşitleme anahtarını verir (installForAccount)
  const install = await installForAccount(getDb(), user).catch(() => null);
  // Mağaza ve yurt dışı şubesi Uzaktan'a kendi anahtarıyla bağlanır: o tanımlanana dek uzaktan yönetim vaat edilmez
  const uzaktanBekliyor = install ? await uzaktanAnahtariBekliyor(getDb(), install.branchId).catch(() => false) : false;
  // Şube görünümü okunamazsa kart çizilmez; sayfanın geri kalanı açılır
  const branchView = await loadBranchView(user, dil).catch((e) => {
    console.error("Şube görünümü okunamadı", e);
    return null;
  });
  // Parola, iki adımlı ve oturumları kapatma Claude bağlantısını da kapatır: pencereler bunu söyler (YO-08)
  const claude = Boolean(connections?.rows.length);
  // Kurtarma kodları dosyasının markası (src/lib/eposta-marka.ts; kabukla ve e-postayla aynı kural)
  const marka = hesapMarkasiOf(await listBranches(), user);
  return (
    <div className="space-y-4 lg:space-y-6">
      <Card>
        {/* Profil kartı: AsilPOS'un gece paneli (iki temada gece; ACCENT_CARD), sağ üstten yayılan nokta matrisi ve turuncu
            ışık, köşede soluk "A" işareti; avatar, ad (asilpos.com'un yazısı), e-posta ve rol. Süsler ekran okuyucuya kapalı */}
        <div className={cn(ACCENT_CARD, "relative isolate overflow-hidden rounded-t-card px-5 pt-6 pb-5 sm:px-6 sm:py-7")}>
          <AsilDots tone="paper" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(90%_120%_at_100%_0%,rgb(255_90_31/0.22)_0%,transparent_60%)]" />
          {/* Nokta matrisinde yanan büyük "A" (telefonda küçük); sağdan ve üstten 8'in katı: zeminin noktalarına oturur */}
          <AsilPosMatrix cell={8} className="absolute top-4 right-4 -z-10 text-white/40 sm:hidden" />
          <AsilPosMatrix className="absolute top-2 right-6 -z-10 hidden text-white/40 sm:block" />
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
            <AccountAvatar name={user.name} />
            {/* Uzun ad ve e-posta telefonda kesilmez, alt satıra geçer */}
            <div className="min-w-0 max-w-full">
              <p className="font-asil text-2xl leading-8 tracking-[-0.02em] text-balance break-words text-ink">
                <span className="sr-only">{m.adSr} </span>
                {user.name}
              </p>
              <p className="text-sm break-all text-ink-mute">
                <span className="sr-only">{m.epostaSr} </span>
                {user.email}
              </p>
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs leading-4 font-medium text-ink ring-1 ring-white/15 ring-inset">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
                <span className="sr-only">{m.rolSr} </span>
                {rolMetin(dil)[user.role]}
              </p>
            </div>
          </div>
        </div>
        <CardHeader icon={<UserRound />} title={m.bilgi.baslik} description={m.bilgi.aciklama} />
        <CardContent>
          <ProfileForm name={user.name} email={user.email} emailLocked={isAnaAdminEmail(user.email) ? ASIL_EPOSTA_SABIT : null} />
        </CardContent>
      </Card>
      {install ? (
        <Card id="asilpos" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
          <CardHeader
            icon={<MonitorDown />}
            title={m.kurulum.baslik}
            description={m.kurulum.aciklama(uzaktanBekliyor ? m.kurulum.gunSonu : m.kurulum.uzaktan)}
          />
          <CardContent className="space-y-3 text-sm">
            <Badge tone={install.durum === "kuruldu" ? "green" : install.durum === "bekliyor" ? "blue" : "gray"}>{kurulum[install.durum]}</Badge>
            {uzaktanBekliyor ? <p className="text-ink-soft">{a.uzaktanBekleniyor}{m.kurulum.etkilenmez}</p> : null}
            {install.link ? (
              <>
                <p className="text-ink-soft">{m.kurulum.nasil}</p>
                <ButtonLink href={install.link} prefetch={false}>
                  <Download className="size-4" aria-hidden="true" /> {m.kurulum.indir}
                </ButtonLink>
              </>
            ) : (
              <p className="text-ink-soft">
                {install.durum === "kuruldu" ? m.kurulum.kuruldu : m.kurulum.gecersiz}
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}
      {/* Dil: herkesin kendi seçimi (docs/DIL.md); kimse seçmezse bugünkü kural */}
      <Card id="dil" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
        <CardHeader icon={<Languages />} title={d.dil} description={d.kart} />
        <CardContent className="space-y-3">
          <HesapDili deger={user.locale ?? null} />
          <p className="text-[13px] leading-5 text-ink-mute">
            {d.varsayilanNe(DIL_ADI[varsayilan])}
            {varsayilanSonra ? ` ${d.varsayilanSonra}` : ""}
          </p>
          {dil === "en" && turkceYerKaldi(user) ? <p className="text-[13px] leading-5 text-ink-mute">{d.kalanTurkce}</p> : null}
        </CardContent>
      </Card>
      {branchView ? (
        // Çipin "Hesabım › Şube görünümü" bağlantısı buraya getirir
        <Card id="sube-gorunumu" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
          {branchView.kind === "kart" ? (
            <BranchViewCard rows={branchView.rows} prefs={branchView.prefs} always={ALWAYS_COMPANY_WIDE} />
          ) : (
            <CardHeader icon={<Store />} title={g.baslik} description={branchView.line} />
          )}
        </Card>
      ) : null}
      <Card>
        <CardHeader
          icon={<KeyRound />}
          title={m.parola.baslik}
          // dil-sabit: cümlenin adı (session-note.ts)
          description={((await sayfaIsYeri()) === "kafe" ? m.parola.aciklama : m.parola.aciklamaMagaza)(sessionsNote(claude, "Değişince"))}
        />
        <CardContent>
          <PasswordForm email={user.email} />
        </CardContent>
      </Card>
      <Card>
        <TwoFactorCard enabled={Boolean(security?.totpEnabled)} recoveryLeft={security?.recoveryCodes?.length ?? 0} claude={claude} required={twoFactorRequiredFor(user.role)} marka={marka} />
      </Card>
      {/* Yeni cihaz uyarısı (zil, e-posta) buraya getirir */}
      <Card id="oturumlar" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
        <SessionsCard claude={claude} />
      </Card>
      {/* // yönetici-kapsamı: kapali Claude bağlantısı şubelerle sınırlı yöneticiye kapalı (K12): kartı da yok */}
      {user.role === "admin" && !kapsamliMi(user) ? (
        <Card id="bagli-uygulamalar" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
          {connections ? (
            <ConnectionsCard rows={connections.rows} calls={connections.calls} mcpUrl={connections.mcpUrl} />
          ) : (
            <>
              <CardHeader icon={<PlugZap />} title={m.bagli.baslik} />
              <CardContent>
                <Notice tone="bad" size="sm" title={m.bagli.okunamadi} />
              </CardContent>
            </>
          )}
        </Card>
      ) : null}
      {/* Telefona uygulama olarak ekleme: yalnız yönetici (personelin Hesap'ı aynı kalır, K19) */}
      {/* // yönetici-kapsamı: kendi telefona ekleme */}
      {user.role === "admin" ? (
        <Card id="uygulama" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
          <InstallAppCard />
        </Card>
      ) : null}
    </div>
  );
}
