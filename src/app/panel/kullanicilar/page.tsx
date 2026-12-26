import { and, asc, gt, isNull, lt } from "drizzle-orm";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { Yukleniyor } from "@/components/dil/yukleniyor";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton, Skeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { adminTwoFactorRequired } from "@/lib/admin-security";
import { isAnaAdmin, isAnaAdminEmail } from "@/lib/asil-yonetici";
import { silinenAdi, silinmis, tillBranches, tumuMu } from "@/lib/branches";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { subesizKalamaz } from "@/lib/perakende/magaza-yetkileri";
import { isTuruOf } from "@/lib/sube-tipi";
import { hesapKapsami, KAPSAM_METINLERI, kapsamliMi } from "@/lib/yonetici-kapsami";
import { yoneticiMetin } from "@/lib/yonetici-metin";
import { KONSOL_YONETICILER_YOLU, panelden } from "@/lib/yonetim-host";
import { eskiKasaliHesaplar } from "@/server/asilpos/kisi-dilleri";
import { requireAdmin } from "@/server/auth/dal";
import { appUrl, isPendingInvite, MAX_TOKEN_ATTEMPTS } from "@/server/auth/tokens";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadUserRows } from "@/server/data/users";
import { getDb, schema as s } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { kisininKapsamTipi } from "@/server/ekran-tipi";
import { isEmailConfigured } from "@/server/notify/resend";

import { kullanicilarMetin } from "./kullanicilar-metin";
import { RolesCard, UsersEditor } from "./users-client";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kullanicilarMetin(dil).sayfa.baslik);

export default function UsersPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const m = kullanicilarMetin(dil);
  return (
    <>
      <PageHeader title={m.sayfa.baslik} path="/panel/kullanicilar" description={m.sayfa.aciklama} more={m.sayfa.ayrinti(yoneticiMetin(dil).ikiAdim.kural)} dil={dil} />
      <Suspense
        fallback={
          <Yukleniyor className="space-y-4 lg:space-y-6">
            <Skeleton className="h-[360px] rounded-card" />
            <Skeleton className="h-[420px] rounded-card" />
          </Yukleniyor>
        }
      >
        <UsersContent />
      </Suspense>
    </>
  );
}

async function UsersContent() {
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): yalnız kendi şubelerinin müdür ve personeli (loadUserRows)
  const me = await requireAdmin("sube");
  const kapsamli = kapsamliMi(me);
  const dil = await istekDili();
  const m = kullanicilarMetin(dil);
  const { tarihSaat, num } = ortakBicim(dil);
  const db = getDb();
  const now = new Date();
  // Şube seçiliyken o şubenin ve şubesiz hesaplar (şube ayrımı doğrulaması); öbür şubelerinki sayı olarak
  const scope = await currentBranchScope();
  const [{ rows, elsewhere }, links, all, deviceLocks] = await Promise.all([
    loadUserRows(scope),
    // Kullanılmamış, süresi geçmemiş, deneme sınırına takılmamış bağlantılar (kişi başına en çok bir tane: yenisi
    // eskisinin süresini bitirir)
    db
      .select({ userId: s.userTokens.userId, kind: s.userTokens.kind, until: s.userTokens.expiresAt })
      .from(s.userTokens)
      .where(and(isNull(s.userTokens.usedAt), gt(s.userTokens.expiresAt, now), lt(s.userTokens.attempts, MAX_TOKEN_ATTEMPTS)))
      .orderBy(asc(s.userTokens.expiresAt)),
    listBranches(),
    // Bilinen bir cihazın süren kilidi (o tarayıcıdan 10 hatalı deneme): hesap kilidi değil ama kişi o cihazdan giremez,
    // Kilidi aç onu da siler (YO-03)
    db
      .selectDistinct({ userId: s.loginDeviceLocks.userId })
      .from(s.loginDeviceLocks)
      .where(gt(s.loginDeviceLocks.lockedUntil, now)),
  ]);
  // Personelin bağlanabileceği şubeler: etkin fiziksel şubeler (kişinin pasif şubesi rozette adıyla görünsün diye o da)
  const branchIds = new Set(rows.map((u) => u.branchId).filter(Boolean));
  // Mağaza ve yurt dışı şubesi işaretli (KP-56 kural a): personeli şubesiz kalamaz, alanın ipucu bunu söyler
  const branches = all
    .filter((b) => b.kind === "fiziksel" && (b.active || branchIds.has(b.id)))
    // Silinenler'deki şube yalnız ona bağlı kalmış hesabın seçili değeri olarak, adıyla belli (`silinen`: öbür hesapların
    // seçicisinde yok; yeni bağlama için seçenek değildir)
    // Mağazanın tipi rol açıklaması için gider (kişinin şubesi formda değişince açıklama da değişir)
    .map((b) => ({
      id: b.id,
      name: silinenAdi(b, dil),
      ...(silinmis(b) ? { silinen: true as const } : {}),
      ...(subesizKalamaz(b) ? { subesizKalamaz: true as const } : {}),
      ...(isTuruOf(b.businessType) === "kafe" ? {} : { magaza: { businessType: b.businessType, sector: b.sector, country: b.country } }),
    }));
  // Kasası hesabın dilini henüz uygulamayan personel: dil alanının altına yazılır (okunamazsa yazılmaz)
  const eskiKasa = await eskiKasaliHesaplar(rows.map((u) => u.id)).catch(() => new Set<number>());
  const live = new Map(links.map((l) => [l.userId, { kind: l.kind, until: tarihSaat(l.until) }]));
  const deviceLocked = new Set(deviceLocks.map((l) => l.userId));
  // Yönetici ve müdür hesaplarında iki adımlı zorunlu mu (docs/DEPLOY.md › 6a; varsayılan hayır, ADMIN_2FA_REQUIRED=1 açar)
  const twoFactor = adminTwoFactorRequired();
  // Birden çok kasa açıkken şubesi seçilmemiş etkin personel (şube kapsamı C P2-10): bütün şubeleri görür, kasa ve sayım
  // formu "Tümü"de şubeyi sorar, akşam zili her kasa için ayrı satır verir
  // yönetici-kapsamı: sube satırlar kişinin listesinden (loadUserRows)
  const unbound = tillBranches(all).length > 1 ? rows.filter((u) => u.role === "staff" && u.active && !u.branchId) : [];
  const scopeName = tumuMu(scope) ? null : (all.find((b) => b.id === scope)?.name ?? null);
  return (
    <div className="space-y-4 lg:space-y-6">
      {kapsamli ? (
        <Notice
          tone="neutral"
          size="sm"
          title={KAPSAM_METINLERI[dil].KULLANICILAR_NOTU}
          text={elsewhere && scopeName ? m.sayfa.oburSubelerim(scopeName, num(elsewhere)) : undefined}
          action={elsewhere ? <NoticeLink href="/panel/kullanicilar?sube=hepsi">{m.sayfa.butunHesaplar}</NoticeLink> : undefined}
        />
      ) : scopeName ? (
        <Notice
          tone="neutral"
          size="sm"
          title={m.sayfa.seciliSube(scopeName)}
          text={elsewhere ? m.sayfa.herSubedeOburleri(num(elsewhere)) : m.sayfa.herSubede}
          action={elsewhere ? <NoticeLink href="/panel/kullanicilar?sube=hepsi">{m.sayfa.butunHesaplar}</NoticeLink> : undefined}
        />
      ) : null}
      {unbound.length ? (
        <Notice
          tone="neutral"
          size="sm"
          title={m.sayfa.subesiz(
            num(unbound.length),
            `${unbound
              .slice(0, 3)
              .map((u) => u.name)
              .join(", ")}${unbound.length > 3 ? " …" : ""}`,
          )}
          text={m.sayfa.subesizNot}
        />
      ) : null}
      <UsersEditor
        meId={me.id}
        emailConfigured={isEmailConfigured()}
        loginUrl={`${appUrl()}/giris`}
        branches={branches}
        // Şubesiz personel bütün kafe şubelerinde çalışır: hepsini görmeyen yönetici kişinin şubesini seçer (sunucu da reddeder)
        subeZorunlu={kapsamli && !me.anaIsletme}
        twoFactorRequired={twoFactor}
        // Yönetici satırları herkese salt okunur (docs/ROLLER.md › Yönetici hesapları); asıl yöneticiye konsolun
        // Yöneticiler sekmesine bağlantı (YONETIM_URL tanımlıysa konsolun adresi; src/lib/yonetim-host.ts › panelden)
        konsolUrl={isAnaAdmin(me) ? panelden(KONSOL_YONETICILER_YOLU) : null}
        users={rows.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          branchId: u.branchId,
          active: u.active,
          lastLoginAt: u.lastLoginAt ? tarihSaat(u.lastLoginAt) : null,
          twoFactor: u.totpEnabled,
          locked: u.lockedUntil && u.lockedUntil > now ? "account" : deviceLocked.has(u.id) ? "device" : null,
          invite: isPendingInvite(u.passwordHash) ? (live.has(u.id) ? "pending" : "expired") : "none",
          liveLink: live.get(u.id) ?? null,
          anaAdmin: isAnaAdminEmail(u.email),
          // Yöneticinin gördüğü şubeler, salt okunur (konsolda değişir)
          dil: u.locale,
          ...(eskiKasa.has(u.id) ? { eskiKasa: true as const } : {}),
          kapsam: hesapKapsami({ role: u.role, branchScoped: u.branchScoped, asil: isAnaAdminEmail(u.email) }, u.subeKimlikleri, all),
        }))}
      />
      <RolesCard twoFactorRequired={twoFactor} sube={kisininKapsamTipi(scope, all)} />
    </div>
  );
}
