import { and, asc, gt, isNull, lt } from "drizzle-orm";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { Skeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { adminTwoFactorRequired, TWO_FACTOR_RULE_TEXT } from "@/lib/admin-security";
import { isAnaAdmin, isAnaAdminEmail } from "@/lib/asil-yonetici";
import { silinenAdi, silinmis, tillBranches, tumuMu } from "@/lib/branches";
import { dateTimeTR, num } from "@/lib/format";
import { subesizKalamaz } from "@/lib/perakende/magaza-yetkileri";
import { hesapKapsami, KAPSAM_METINLERI, kapsamliMi } from "@/lib/yonetici-kapsami";
import { KONSOL_YONETICILER_YOLU, panelden } from "@/lib/yonetim-host";
import { eskiKasaliHesaplar } from "@/server/asilpos/kisi-dilleri";
import { requireAdmin } from "@/server/auth/dal";
import { appUrl, isPendingInvite, MAX_TOKEN_ATTEMPTS } from "@/server/auth/tokens";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadUserRows } from "@/server/data/users";
import { getDb, schema as s } from "@/server/db";
import { isEmailConfigured } from "@/server/notify/resend";

import { RolesCard, UsersEditor } from "./users-client";

export const metadata: Metadata = { title: "Kullanıcılar & roller" };

export default function UsersPage() {
  return (
    <>
      <PageHeader
        title="Kullanıcılar & roller"
        path="/panel/kullanicilar"
        description="Panele kim girer, neyi görür: kullanıcı ekleyin ya da davet gönderin."
        more={`Parolayı siz verebilir ya da davet bağlantısı gönderebilirsiniz. ${TWO_FACTOR_RULE_TEXT}`}
      />
      <Suspense
        fallback={
          <div aria-busy="true" aria-label="Yükleniyor" className="space-y-4 lg:space-y-6">
            <Skeleton className="h-[360px] rounded-card" />
            <Skeleton className="h-[420px] rounded-card" />
          </div>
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
    .map((b) => ({ id: b.id, name: silinenAdi(b), ...(silinmis(b) ? { silinen: true as const } : {}), ...(subesizKalamaz(b) ? { subesizKalamaz: true as const } : {}) }));
  // Kasası hesabın dilini henüz uygulamayan personel: dil alanının altına yazılır (okunamazsa yazılmaz)
  const eskiKasa = await eskiKasaliHesaplar(rows.map((u) => u.id)).catch(() => new Set<number>());
  const live = new Map(links.map((l) => [l.userId, { kind: l.kind, until: dateTimeTR(l.until) }]));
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
          title={KAPSAM_METINLERI.tr.KULLANICILAR_NOTU}
          text={elsewhere ? `${scopeName} seçili: öbür şubelerinizin ${num(elsewhere)} hesabı burada yok; Tümü'de hepsi.` : undefined}
          action={elsewhere ? <NoticeLink href="/panel/kullanicilar?sube=hepsi">Bütün hesaplar</NoticeLink> : undefined}
        />
      ) : scopeName ? (
        <Notice
          tone="neutral"
          size="sm"
          title={`${scopeName} seçili: ${scopeName} şubesinin hesapları ve şubesiz hesaplar`}
          text={
            elsewhere
              ? `Yönetici ve şubesi seçilmemiş personel her şubede görünür. Öbür şubelerin ${num(elsewhere)} hesabı burada yok; Tümü'de hepsi.`
              : "Yönetici ve şubesi seçilmemiş personel her şubede görünür."
          }
          action={elsewhere ? <NoticeLink href="/panel/kullanicilar?sube=hepsi">Bütün hesaplar</NoticeLink> : undefined}
        />
      ) : null}
      {unbound.length ? (
        <Notice
          tone="neutral"
          size="sm"
          title={`${num(unbound.length)} personelin şubesi seçilmemiş: ${unbound
            .slice(0, 3)
            .map((u) => u.name)
            .join(", ")}${unbound.length > 3 ? " …" : ""}`}
          text="Bütün şubeleri görür, kasa ve sayımda şubeyi her seferinde seçer. Tek şubedeyse satırından şubesini seçin."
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
          lastLoginAt: u.lastLoginAt ? dateTimeTR(u.lastLoginAt) : null,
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
      <RolesCard twoFactorRequired={twoFactor} />
    </div>
  );
}
