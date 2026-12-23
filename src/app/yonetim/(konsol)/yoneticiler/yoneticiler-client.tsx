"use client";

import { ExternalLink, KeyRound, LockOpen, LogOut, Pencil, Power, Send, ShieldCheck, ShieldOff, Store, Trash2, UserMinus, UserPlus, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { generatePassword, linkReason, type AccessInfo } from "@/app/panel/kullanicilar/access";
import { AccessSheet } from "@/app/panel/kullanicilar/access-sheet";
import { CloseGuardFooter } from "@/app/panel/kullanicilar/close-guard";
import { PasswordField } from "@/app/panel/kullanicilar/password-field";
import { STEP_UP_CLOSING, stepUpText, type StepUpText } from "@/app/panel/kullanicilar/step-up-text";
import type { UserRow } from "@/app/panel/kullanicilar/users-client";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Avatar } from "@/components/ui/icon-tile";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { ToggleRow } from "@/components/ui/toggle-row";
import { KapsamAlani } from "@/components/yonetici-kapsami/kapsam-alani";
import { KapsamRozetleri } from "@/components/yonetici-kapsami/rozetler";
import { twoFactorRequiredFor } from "@/lib/admin-security";
import { ASIL_ADRES_KAYNAGI_METNI, ASIL_EPOSTA_SABIT, ASIL_HER_SUBE, ASIL_YONETICI } from "@/lib/asil-yonetici";
import { ROLES, type Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import type { AssignableRole } from "@/lib/roles";
import { passwordProblem } from "@/lib/password-rules";
import { isStepUpError, type StepUpConfirm } from "@/lib/step-up";
import {
  BOS_KAPSAM_TASLAGI,
  BUTUN_SUBELER,
  KAPSAM_ALANI,
  kapanacakBaglanti,
  kapsamOnayi,
  kapsamParmakIzi,
  kapsamSecimiAdi,
  kapsamSecimiOf,
  kapsamTaslagi,
  taslakSecimi,
  yalnizSubeleri,
  type KapsamSecimi,
  type KapsamTaslagi,
  type KutukSatiri,
} from "@/lib/yonetici-kapsami";
import { createAccessLink } from "@/server/actions/invites";
import { createUser, deleteUser, resetUserTwoFactor, saveUser, setUserActive, signOutUserEverywhere, unlockUser } from "@/server/actions/settings";
import { yoneticiKapsaminiKaydet } from "@/server/actions/yonetici-kapsami";

/*
 * Yönetim konsolu › Yöneticiler (docs/ROLLER.md › Yönetici hesapları). Küçük bir liste: ladmin › Kullanıcılar'ın büyük
 * bileşeni taşınmaz, ondan yalnız ortak parçalar alınır ("Giriş bilgileri" penceresi, parola alanı, onay metinleri,
 * pencere koruması). Eylemler var olan sunucu eylemleridir; yönetici hesabına dokunan her iş parola onayıyla çalışır
 * (kural src/lib/step-up.ts; sunucu aynı kuralı ve asıl yönetici kapısını yeniden denetler). Asıl yöneticinin kendi
 * satırında yıkıcı işlem yok: kendi hesabı ladmin › Hesabım'da. Bir yöneticinin adı ve giriş e-postası da burada değişir
 * (ladmin'de yönetici satırları herkese salt okunur; K-C): ad değişikliği parola istemez, e-posta değişikliği ister.
 * Yöneticinin gördüğü şubeler (docs/ROLLER.md › Şubelerle sınırlı yönetici) eklerken ve yöneticilik verirken seçilir
 * (başta seçili değildir), sonra "Şubeleri değiştir"le değişir (yoneticiKapsaminiKaydet).
 */

type AltRol = Exclude<Role, "admin">;
/** Yöneticiliği alınan hesaba verilebilen rol (kaldırılan muhasebeci değil) */
type YeniAltRol = Exclude<AssignableRole, "admin">;

/** Yöneticiliği verilebilecek hesap: müdür, muhasebeci ya da personel ("Yöneticilik ver" e-postasıyla bulur) */
export interface AdayHesap {
  id: number;
  name: string;
  email: string;
  role: AltRol;
  active: boolean;
  branchId: string | null;
  /** Kendi dil seçimi (Yönetici ekle sihirbazı gösterir); seçmediyse null */
  locale: Dil | null;
}
/** Yöneticiliği alınan hesabın yeni rolü: müdür ya da personel (muhasebeci 4 Aralık 2026'da kaldırıldı) */
const ALT_ROLLER: readonly YeniAltRol[] = ["manager", "staff"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TAP = "h-11 pointer-coarse:h-11";

/** Parola isteyen işler: her biri yönetici hesabına dokunur */
type Soru =
  | { tur: "erisim"; u: UserRow; active: boolean }
  | { tur: "baglanti"; u: UserRow }
  | { tur: "ikiAdim"; u: UserRow }
  | { tur: "sil"; u: UserRow }
  /** Kilidi açmak ve oturumları kapatmak da parola ister (kilit kaba kuvvete karşı korur) */
  | { tur: "kilit"; u: UserRow }
  | { tur: "cikis"; u: UserRow }
  | { tur: "al"; u: UserRow; role: YeniAltRol; branchId: string | null }
  | { tur: "ver"; a: AdayHesap; kapsam: KapsamSecimi }
  /** Gördüğü şubeler değişiyor: `seen` pencerenin açıldığı andaki seçim */
  | { tur: "kapsam"; u: UserRow; kapsam: KapsamSecimi; once: KapsamSecimi }
  /** Giriş e-postası değişiyor (adı da değişebilir); yalnız ad değişikliği parola istemez, doğrudan kaydedilir */
  | { tur: "duzenle"; u: UserRow; name: string; email: string }
  | { tur: "ekle"; name: string; email: string; mode: "password" | "invite"; password: string; active: boolean; kapsam: KapsamSecimi };

const close = (...cumleler: string[]) => [...cumleler, STEP_UP_CLOSING].join(" ");

export function Yoneticiler({
  meId,
  yoneticiler,
  adaylar,
  subeler,
  kapsamSubeleri,
  bekleyenBaglantilar,
  asilAdres,
  emailConfigured,
  twoFactorRequired,
  hesabim,
}: {
  meId: number;
  yoneticiler: UserRow[];
  adaylar: AdayHesap[];
  subeler: { id: string; name: string }[];
  /** "Gördüğü şubeler" seçiminin şubeleri (silinmemiş hepsi) */
  kapsamSubeleri: KutukSatiri[];
  /** Yönetici olmayan hesapların bekleyen bağlantıları, şubesine göre sayı (daraltma onayı) */
  bekleyenBaglantilar: Record<string, number>;
  /** Asıl yöneticinin adresi nereden okunuyor */
  asilAdres: keyof typeof ASIL_ADRES_KAYNAGI_METNI;
  emailConfigured: boolean;
  twoFactorRequired: boolean;
  hesabim: string;
}) {
  const [secili, setSecili] = useState<number | null>(null);
  const [ekle, setEkle] = useState(false);
  const [ver, setVer] = useState(false);
  const [giris, setGiris] = useState<AccessInfo | null>(null);
  const [soru, setSoru] = useState<Soru | null>(null);
  const [subesiDegisen, setSubesiDegisen] = useState<number | null>(null);
  const [bekliyor, basla] = useActionTransition();
  // Sayfa yenilenince pencere kişinin güncel hâlini görsün
  const acik = secili === null ? null : (yoneticiler.find((u) => u.id === secili) ?? null);
  const kapsamAcik = subesiDegisen === null ? null : (yoneticiler.find((u) => u.id === subesiDegisen) ?? null);

  /** Parola penceresinin metni (onay metinleri ladmin › Kullanıcılar'la aynı) */
  function metin(q: Soru): StepUpText {
    switch (q.tur) {
      case "erisim":
        return stepUpText({ kind: "toggle", name: q.u.name, active: q.active, invite: q.u.invite });
      case "baglanti":
        return stepUpText({ kind: "link", user: q.u });
      case "ikiAdim":
        return stepUpText({ kind: "2fa", required: twoFactorRequiredFor("admin", twoFactorRequired) });
      case "sil":
        return stepUpText({ kind: "delete", name: q.u.name });
      case "kilit":
        return {
          title: `${q.u.name}: hesap kilidi açılsın mı?`,
          description: close("Hatalı denemelerle başlayan kilit ve cihazlardaki kilitler kalkar."),
          confirmLabel: "Kilidi aç",
          danger: false,
        };
      case "cikis":
        return {
          title: `${q.u.name}: bütün oturumları kapatılsın mı?`,
          description: close("Bütün cihazlarda çıkış yapar ve yeniden giriş yapması gerekir."),
          confirmLabel: "Oturumları kapat",
          danger: true,
        };
      case "ekle":
        return {
          ...stepUpText({ kind: "create", name: q.name, mode: q.mode }),
          description: close(
            q.kapsam.tur === "tum"
              ? `Yönetici maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür ve değiştirir. ${KAPSAM_ALANI.ETIKET}: ${BUTUN_SUBELER}.`
              : `Yönetici ${yalnizSubeleri(q.kapsam, kapsamSubeleri)} görür; gördüğü şubelerde her şeyi görür ve değiştirir.`,
          ),
        };
      case "al":
        return {
          title: `${q.u.name} yöneticilikten alınsın mı?`,
          description: close(`${q.u.name} artık yönetici olmayacak; rolü ${ROLES[q.role]} olur ve açık oturumları kapanır.`),
          confirmLabel: "Yöneticiliği al",
          danger: true,
        };
      case "duzenle":
        return stepUpText({ kind: "save", user: q.u, changes: ["email"], name: q.name, email: q.email });
      case "ver":
        return {
          title: `${q.a.name} yönetici yapılsın mı?`,
          description: close(
            q.kapsam.tur === "tum"
              ? `${q.a.name} (${ROLES[q.a.role]}) yönetici olacak: bütün şubelerde maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür. Açık oturumları kapanır.`
              : `${q.a.name} (${ROLES[q.a.role]}) yönetici olacak ve ${yalnizSubeleri(q.kapsam, kapsamSubeleri)} görecek; gördüğü şubelerde her şeyi görür. Açık oturumları kapanır.`,
          ),
          confirmLabel: "Yönetici yap",
          danger: false,
        };
      case "kapsam": {
        const o = kapsamOnayi(q.u.name, q.kapsam, kapsamSubeleri, kapanacakBaglanti(bekleyenBaglantilar, q.once, q.kapsam, kapsamSubeleri));
        return { title: o.baslik, description: close(o.govde), confirmLabel: o.dugme, danger: o.tehlike };
      }
    }
  }

  /**
   * Parolayla onaylanan işi çalıştırır. Parola hatası pencerede kalır (dönen metin alanın altında); başka hata pencereyi
   * kapatıp bildirim olarak görünür. Atılan eylem (ağ kesildi) ConfirmPasswordDialog'da yakalanır
   */
  async function onayla(q: Soru, confirm: StepUpConfirm): Promise<string | null> {
    let hata: string | null = null;
    switch (q.tur) {
      case "erisim": {
        const r = await setUserActive(q.u.id, q.active, confirm);
        if (r.ok) toast.success(q.active ? `${q.u.name} yeniden aktif` : `${q.u.name} pasif yapıldı`);
        else hata = r.error;
        break;
      }
      case "baglanti": {
        const r = await createAccessLink(q.u.id, confirm);
        if (r.ok) setGiris({ ...r.data, reason: linkReason(r.data.kind === "invite" ? "invite" : "reset", q.u.liveLink !== null) });
        else hata = r.error;
        break;
      }
      case "ikiAdim": {
        const r = await resetUserTwoFactor(q.u.id, confirm);
        if (r.ok) toast.success("İki adımlı doğrulama kapatıldı");
        else hata = r.error;
        break;
      }
      case "sil": {
        const r = await deleteUser(q.u.id, confirm);
        if (r.ok) toast.success(`${q.u.name} silindi`);
        else hata = r.error;
        break;
      }
      case "kilit": {
        const r = await unlockUser(q.u.id, confirm);
        if (r.ok) toast.success("Hesap kilidi açıldı");
        else hata = r.error;
        break;
      }
      case "cikis": {
        const r = await signOutUserEverywhere(q.u.id, confirm);
        if (r.ok) toast.success("Oturumları kapatıldı");
        else hata = r.error;
        break;
      }
      case "al": {
        const { u } = q;
        const seen = { name: u.name, email: u.email, role: u.role, active: u.active, branchId: null };
        const r = await saveUser({ id: u.id, name: u.name, email: u.email, role: q.role, active: u.active, branchId: q.branchId, seen }, confirm);
        if (r.ok) toast.success(`${u.name} artık ${ROLES[q.role]}`);
        else hata = r.error;
        break;
      }
      case "ver": {
        const { a } = q;
        const seen = { name: a.name, email: a.email, role: a.role, active: a.active, branchId: a.branchId };
        const r = await saveUser({ id: a.id, name: a.name, email: a.email, role: "admin", active: a.active, branchId: null, kapsam: q.kapsam, seen }, confirm);
        if (r.ok) toast.success(`${a.name} yönetici yapıldı`);
        else hata = r.error;
        break;
      }
      case "kapsam": {
        const r = await yoneticiKapsaminiKaydet(q.u.id, q.kapsam, kapsamParmakIzi(q.once), confirm);
        if (r.ok) toast.success(`Şubeler kaydedildi; ${q.u.name} yeniden giriş yapacak.`);
        else hata = r.error;
        break;
      }
      case "duzenle": {
        const r = await adEpostaKaydet(q, confirm);
        if (!r.ok) hata = r.error;
        break;
      }
      case "ekle": {
        const payload =
          q.mode === "password"
            ? ({ mode: "password", name: q.name, email: q.email, role: "admin", active: q.active, password: q.password, branchId: null, kapsam: q.kapsam } as const)
            : ({ mode: "invite", name: q.name, email: q.email, role: "admin", active: true, branchId: null, kapsam: q.kapsam } as const);
        const r = await createUser(payload, confirm);
        if (r.ok) setGiris(q.mode === "password" ? { ...r.data, password: q.password, reason: "new" } : { ...r.data, reason: "new" });
        else hata = r.error;
        break;
      }
    }
    if (hata && isStepUpError(hata)) return hata;
    if (hata) toast.error(hata);
    else {
      setSecili(null);
      if (q.tur === "ekle") setEkle(false);
      if (q.tur === "ver") setVer(false);
      if (q.tur === "kapsam") setSubesiDegisen(null);
    }
    setSoru(null);
    return null;
  }

  /** Adı ve giriş e-postası (sunucu: saveUser; rol, erişim ve şube aynı kalır, pencerenin açıldığı hâl `seen`) */
  async function adEpostaKaydet(q: { u: UserRow; name: string; email: string }, confirm?: StepUpConfirm) {
    const { u } = q;
    const seen = { name: u.name, email: u.email, role: u.role, active: u.active, branchId: null };
    const r = await saveUser({ id: u.id, name: q.name, email: q.email, role: "admin", active: u.active, branchId: null, seen }, confirm);
    if (r.ok) toast.success(q.email === u.email ? "Ad kaydedildi" : "Ad ve e-posta kaydedildi", r.data.notice ? { description: r.data.notice } : undefined);
    return r;
  }

  /** Pencerenin Kaydet'i: e-posta değiştiyse parola sorulur (hesap başkasına geçebilir), yalnız ad değiştiyse sorulmaz */
  function duzenle(q: { u: UserRow; name: string; email: string }) {
    if (q.email !== q.u.email) return setSoru({ tur: "duzenle", ...q });
    basla(async () => {
      const r = await adEpostaKaydet(q);
      if (!r.ok) return void toast.error(r.error);
      setSecili(null);
    });
  }

  const istek = soru ? metin(soru) : null;
  return (
    <Card id="yoneticiler">
      <CardHeader
        icon={<Users />}
        title="Yönetici hesapları"
        description="Yönetici, gördüğü şubelerde her şeyi görür ve değiştirir. Bütün şubeleri gören yönetici işletmenin tamamını görür. Her işlem kendi parolanızı ister."
        actions={
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            <Button onClick={() => setEkle(true)} className="max-sm:flex-1">
              <UserPlus size={16} /> Yönetici ekle
            </Button>
            <Button variant="secondary" onClick={() => setVer(true)} className="max-sm:flex-1">
              <KeyRound size={16} /> Yöneticilik ver
            </Button>
          </div>
        }
        actionsClassName="max-sm:w-full"
      />
      {yoneticiler.length ? (
        <ul className="flex flex-col gap-2 px-3 pb-3" aria-label="Yöneticiler">
          {yoneticiler.map((u) => {
            const ben = u.id === meId;
            return (
              <li key={u.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-panel px-4 py-3.5${u.active ? "" : " opacity-70"}`}>
                <Avatar name={u.name} />
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold break-words text-ink">
                    {u.name}
                    {ben ? <span className="ml-1.5 text-xs font-normal text-ink-mute">(siz)</span> : null}
                  </p>
                  <p className="text-[13px] wrap-anywhere text-ink-mute">{u.email}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    {u.anaAdmin ? <Badge tone="violet">{ASIL_YONETICI}</Badge> : null}
                    <KapsamRozetleri kapsam={u.kapsam} />
                    <Durum u={u} />
                    {u.invite === "none" ? <IkiAdim on={u.twoFactor} /> : null}
                    <span className="text-xs text-ink-mute tabular">{sonGiris(u)}</span>
                  </p>
                  {u.anaAdmin ? <p className="mt-1 text-xs text-ink-mute">{ASIL_HER_SUBE}</p> : null}
                </div>
                {ben ? (
                  <a href={hesabim} className={buttonClass("ghost", "sm", "max-sm:w-full")}>
                    Kendi hesabınız: Asil yönetim paneli › Hesabım <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ) : (
                  <Button variant="secondary" size="sm" className={`${TAP} max-sm:w-full sm:pointer-fine:h-9`} onClick={() => setSecili(u.id)} aria-label={`${u.name}: işlemler`}>
                    İşlemler
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={<Users />} title="Yönetici yok" description="Yönetici ekle ile ilk hesabı açın." />
      )}
      <p className="px-5 pb-4 text-xs leading-5 text-ink-mute">{ASIL_ADRES_KAYNAGI_METNI[asilAdres]}</p>
      {acik ? (
        <YoneticiPenceresi
          u={acik}
          subeler={subeler}
          kapsamSubeleri={kapsamSubeleri}
          onKapsam={() => {
            setSecili(null);
            setSubesiDegisen(acik.id);
          }}
          bekliyor={bekliyor}
          onClose={() => setSecili(null)}
          onSoru={setSoru}
          onDuzenle={duzenle}
          onKilit={() => setSoru({ tur: "kilit", u: acik })}
          onCikis={() => setSoru({ tur: "cikis", u: acik })}
        />
      ) : null}
      {kapsamAcik?.kapsam ? <KapsamPenceresi key={kapsamAcik.id} u={kapsamAcik} subeler={kapsamSubeleri} onClose={() => setSubesiDegisen(null)} onSoru={setSoru} /> : null}
      {ekle ? <YoneticiEkle subeler={kapsamSubeleri} onClose={() => setEkle(false)} onSoru={setSoru} /> : null}
      {ver ? <YoneticilikVer adaylar={adaylar} yoneticiler={yoneticiler} subeler={kapsamSubeleri} onClose={() => setVer(false)} onSoru={setSoru} /> : null}
      {giris ? <AccessSheet info={giris} emailConfigured={emailConfigured} onClose={() => setGiris(null)} /> : null}
      {soru && istek ? (
        <ConfirmPasswordDialog
          title={istek.title}
          description={istek.description}
          confirmLabel={istek.confirmLabel}
          danger={istek.danger}
          onClose={() => setSoru(null)}
          onConfirm={(password) => onayla(soru, { password })}
        />
      ) : null}
    </Card>
  );
}

function sonGiris(u: UserRow) {
  if (u.invite === "pending") return "Davet bekliyor";
  if (u.invite === "expired") return "Davet süresi doldu";
  return `Son giriş: ${u.lastLoginAt ?? "hiç girmedi"}`;
}

/** Hesabın durumu (kilitli, pasif, davet bekliyor, aktif); şubenin sayfası da aynısını gösterir */
export function Durum({ u }: { u: UserRow }) {
  if (u.locked)
    return (
      <Badge dot tone="red">
        {u.locked === "device" ? "Bir cihazda kilitli" : "Kilitli"}
      </Badge>
    );
  if (!u.active)
    return (
      <Badge dot tone="gray">
        Pasif
      </Badge>
    );
  if (u.invite !== "none")
    return (
      <Badge dot tone="amber">
        {u.invite === "pending" ? "Davet bekliyor" : "Davet süresi doldu"}
      </Badge>
    );
  return (
    <Badge dot tone="green">
      Aktif
    </Badge>
  );
}

function IkiAdim({ on }: { on: boolean }) {
  return on ? (
    <span className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-good-ink">
      <ShieldCheck size={15} aria-hidden /> İki adımlı açık
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[13px] whitespace-nowrap text-ink-mute">
      <ShieldOff size={15} aria-hidden /> İki adımlı kapalı
    </span>
  );
}

/** Bir yöneticinin işlemleri (asıl yöneticinin kendi satırında açılmaz) */
function YoneticiPenceresi({
  u,
  subeler,
  kapsamSubeleri,
  bekliyor,
  onClose,
  onSoru,
  onKapsam,
  onDuzenle,
  onKilit,
  onCikis,
}: {
  u: UserRow;
  subeler: { id: string; name: string }[];
  kapsamSubeleri: KutukSatiri[];
  bekliyor: boolean;
  onClose: () => void;
  onSoru: (q: Soru) => void;
  /** Şubeleri değiştir penceresini açar */
  onKapsam: () => void;
  onDuzenle: (q: { u: UserRow; name: string; email: string }) => void;
  onKilit: () => void;
  onCikis: () => void;
}) {
  const [rol, setRol] = useState<YeniAltRol | null>(null);
  const [sube, setSube] = useState("");
  const [ad, setAd] = useState(u.name);
  const [eposta, setEposta] = useState(u.email);
  const adTemiz = ad.trim();
  const epostaTemiz = eposta.trim().toLowerCase();
  const adEpostaHata = !adTemiz ? "Ad gerekli" : !EMAIL_RE.test(epostaTemiz) ? "Geçerli bir e-posta girin" : null;
  const adEpostaDegisti = adTemiz !== u.name || epostaTemiz !== u.email;

  function adEposta(e: FormEvent) {
    e.preventDefault();
    if (adEpostaHata) return void toast.error(adEpostaHata);
    if (adEpostaDegisti) onDuzenle({ u, name: adTemiz, email: epostaTemiz });
  }
  const davetli = u.invite !== "none";
  const btn = `${TAP} w-full justify-start sm:pointer-fine:h-9`;
  const subeGerekli = rol === "manager";

  function al(e: FormEvent) {
    e.preventDefault();
    if (!rol) return;
    if (subeGerekli && !sube) return void toast.error("Müdürün şubesini seçin");
    onSoru({ tur: "al", u, role: rol, branchId: sube || null });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={u.name}
      description={u.email}
      footerStart={
        <Button variant="ghost" className={`${TAP} text-bad hover:bg-bad-soft hover:text-bad sm:pointer-fine:h-9`} disabled={bekliyor} onClick={() => onSoru({ tur: "sil", u })}>
          <Trash2 size={15} /> Sil
        </Button>
      }
      footer={
        <Button variant="ghost" onClick={onClose} className="max-sm:h-11">
          Kapat
        </Button>
      }
    >
      <div className="space-y-4 pb-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Durum u={u} />
          {davetli ? null : <IkiAdim on={u.twoFactor} />}
          <span className="text-xs text-ink-mute tabular">{sonGiris(u)}</span>
        </p>
        {u.liveLink ? (
          <p className="text-xs leading-5 text-ink-mute">
            Geçerli bir {u.liveLink.kind === "invite" ? "davet" : "sıfırlama"} bağlantısı var (son geçerlilik {u.liveLink.until}); yenisi onu iptal eder.
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {u.active ? (
            <Button variant="secondary" className={btn} disabled={bekliyor} onClick={() => onSoru({ tur: "baglanti", u })}>
              <Send size={15} /> {davetli ? "Davet bağlantısını yenile" : "Giriş bağlantısı oluştur"}
            </Button>
          ) : null}
          {u.locked ? (
            <Button variant="secondary" className={btn} disabled={bekliyor} onClick={onKilit}>
              <LockOpen size={15} /> Kilidi aç
            </Button>
          ) : null}
          {u.twoFactor ? (
            <Button variant="secondary" className={btn} disabled={bekliyor} onClick={() => onSoru({ tur: "ikiAdim", u })}>
              <ShieldOff size={15} /> İki adımlıyı sıfırla
            </Button>
          ) : null}
          {davetli ? null : (
            <Button variant="secondary" className={btn} disabled={bekliyor} onClick={onCikis}>
              <LogOut size={15} /> Oturumlarını kapat
            </Button>
          )}
          <Button variant="secondary" className={btn} disabled={bekliyor} onClick={() => onSoru({ tur: "erisim", u, active: !u.active })}>
            <Power size={15} /> {u.active ? "Pasif yap (kapat)" : "Yeniden aktif yap (aç)"}
          </Button>
        </div>
        <section aria-label={KAPSAM_ALANI.ETIKET} className="space-y-3 rounded-card bg-panel p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-soft">
            <Store size={15} aria-hidden /> {KAPSAM_ALANI.ETIKET}
          </p>
          {u.kapsam ? (
            <>
              <p className="text-sm text-ink">{kapsamSecimiAdi(kapsamSecimiOf(u.kapsam), kapsamSubeleri)}</p>
              <Button variant="secondary" disabled={bekliyor} onClick={onKapsam} className="max-sm:h-11 max-sm:w-full">
                {KAPSAM_ALANI.DEGISTIR}
              </Button>
            </>
          ) : (
            <p className="text-[13px] text-ink-mute">{ASIL_HER_SUBE}</p>
          )}
        </section>
        <form onSubmit={adEposta} className="space-y-3 rounded-card bg-panel p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-soft">
            <Pencil size={15} aria-hidden /> Adı ve giriş e-postası
          </p>
          <Field label="Ad" htmlFor="yk-ad">
            <Input id="yk-ad" value={ad} maxLength={80} autoComplete="off" onChange={(e) => setAd(e.target.value)} />
          </Field>
          {/* Asıl yöneticinin adresi kilitli (yetki adrese bağlı; sunucu da reddeder): nedeni ve nasıl değiştiği altında */}
          <Field
            label="Giriş e-postası"
            htmlFor="yk-eposta"
            hint={u.anaAdmin ? ASIL_EPOSTA_SABIT : "E-posta değişince bekleyen davet ve sıfırlama bağlantıları iptal olur; kendi parolanızı ister."}
          >
            <Input
              id="yk-eposta"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={eposta}
              readOnly={Boolean(u.anaAdmin)}
              onChange={(e) => setEposta(e.target.value)}
              className={u.anaAdmin ? "bg-panel text-ink-mute" : undefined}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={!adEpostaDegisti || bekliyor} className="max-sm:w-full">
            Kaydet
          </Button>
        </form>
        <form onSubmit={al} className="space-y-3 rounded-card bg-panel p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-soft">
            <UserMinus size={15} aria-hidden /> Yöneticiliği al
          </p>
          <Field label="Yeni rolü" htmlFor="yk-rol">
            <Select id="yk-rol" value={rol ?? ""} onChange={(e) => setRol((e.target.value || null) as YeniAltRol | null)}>
              <option value="">Rol seçin</option>
              {ALT_ROLLER.map((r) => (
                <option key={r} value={r}>
                  {ROLES[r]}
                </option>
              ))}
            </Select>
          </Field>
          {rol === "manager" || rol === "staff" ? (
            <Field
              label="Şube"
              htmlFor="yk-sube"
              hint={subeGerekli ? "Müdür yalnız bu şubeyi görür ve yönetir. Zorunlu." : "Personel paneli bu şubede açar. Bütün şubeler: kişi şubeyi kendisi seçer."}
            >
              <Select id="yk-sube" value={sube} onChange={(e) => setSube(e.target.value)} required={subeGerekli}>
                <option value="">{subeGerekli ? "Şube seçin" : "Bütün şubeler"}</option>
                {subeler.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Button type="submit" variant="secondary" disabled={!rol || bekliyor} className="max-sm:w-full">
            Yöneticiliği al
          </Button>
        </form>
      </div>
    </Dialog>
  );
}

/** Şubeleri değiştir: bugünkü seçimle açılır; kaydederken onay ve kendi parolanız sorulur */
function KapsamPenceresi({ u, subeler, onClose, onSoru }: { u: UserRow; subeler: KutukSatiri[]; onClose: () => void; onSoru: (q: Soru) => void }) {
  // Pencerenin açıldığı andaki seçim: arada değiştiyse sunucu yazmaz
  const [once] = useState<KapsamSecimi>(() => kapsamSecimiOf(u.kapsam!));
  const [taslak, setTaslak] = useState<KapsamTaslagi>(() => kapsamTaslagi(u.kapsam));
  const { secim } = taslakSecimi(taslak, subeler);
  const degisti = secim !== null && kapsamParmakIzi(secim) !== kapsamParmakIzi(once);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${u.name}: ${KAPSAM_ALANI.ETIKET.toLocaleLowerCase("tr-TR")}`}
      description={u.email}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="max-sm:h-11">
            Vazgeç
          </Button>
          <Button disabled={!degisti} onClick={() => secim && onSoru({ tur: "kapsam", u, kapsam: secim, once })} className="max-sm:h-11 max-sm:flex-1">
            {KAPSAM_ALANI.KAYDET}
          </Button>
        </>
      }
    >
      <div className="pb-2">
        <KapsamAlani deger={taslak} subeler={subeler} onDegis={setTaslak} />
      </div>
    </Dialog>
  );
}

/**
 * Yönetici ekle: ladmin'deki "Kullanıcı ekle"nin akışı, rol yönetici (parolayı siz belirleyin ya da davet bağlantısı);
 * gördüğü şubeler seçilmeden gönderilmez
 */
function YoneticiEkle({ subeler, onClose, onSoru }: { subeler: KutukSatiri[]; onClose: () => void; onSoru: (q: Soru) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"password" | "invite">("password");
  const [password, setPassword] = useState(() => generatePassword());
  const [active, setActive] = useState(true);
  const [taslak, setTaslak] = useState<KapsamTaslagi>(BOS_KAPSAM_TASLAGI);
  const { secim } = taslakSecimi(taslak, subeler);
  const [hata, setHata] = useState<{ name?: string; email?: string; password?: string }>({});
  const [sor, setSor] = useState(false);
  const kirli = Boolean(name.trim() || email.trim());

  function gonder(e: FormEvent) {
    e.preventDefault();
    const h: typeof hata = {};
    if (!name.trim()) h.name = "Adı yazın";
    if (!EMAIL_RE.test(email.trim())) h.email = "Geçerli bir e-posta girin";
    if (mode === "password") h.password = passwordProblem(password, email) ?? undefined;
    setHata(h);
    if (h.name || h.email || h.password || !secim) return;
    onSoru({ tur: "ekle", name: name.trim(), email: email.trim().toLowerCase(), mode, password, active: mode === "password" ? active : true, kapsam: secim });
  }

  return (
    <Dialog
      open
      onClose={() => (kirli ? setSor(true) : onClose())}
      title="Yönetici ekle"
      description="Kişi, parola ya da davet bağlantısı. Eklerken kendi parolanız sorulur."
      footer={
        sor ? (
          <CloseGuardFooter
            title="Form kapatılsın mı?"
            description="Yazdığınız ad ve e-posta silinir; yönetici eklenmez."
            confirmLabel="Kapat ve sil"
            onStay={() => setSor(false)}
            onLeave={onClose}
          />
        ) : (
          <>
            <Button variant="ghost" onClick={() => (kirli ? setSor(true) : onClose())} className="max-sm:h-11">
              Vazgeç
            </Button>
            <Button type="submit" form="yonetici-ekle" disabled={!secim} className="max-sm:h-11 max-sm:flex-1">
              {mode === "password" ? "Yöneticiyi ekle" : "Ekle ve bağlantı oluştur"}
            </Button>
          </>
        )
      }
    >
      <form id="yonetici-ekle" onSubmit={gonder} noValidate className="space-y-4 pb-2">
        <Field label="Ad" htmlFor="ye-ad" error={hata.name}>
          <Input id="ye-ad" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={80} className={TAP} />
        </Field>
        <Field label="Giriş e-postası" htmlFor="ye-eposta" error={hata.email} hint={hata.email ? undefined : "Kişi Asil yönetim paneline bu adresle girer."}>
          <Input id="ye-eposta" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" className={TAP} />
        </Field>
        <KapsamAlani deger={taslak} subeler={subeler} onDegis={setTaslak} />
        <Segmented<"password" | "invite">
          value={mode}
          onChange={setMode}
          label="Parola"
          stretch
          options={[
            { value: "password", label: "Parolayı ben belirleyeyim" },
            { value: "invite", label: "Davet bağlantısı" },
          ]}
        />
        {mode === "password" ? (
          <>
            <PasswordField id="ye-parola" label="Parola" error={hata.password} value={password} email={email} initiallyVisible onChange={setPassword} />
            <ToggleRow title="Aktif (giriş yapabilir)" label="Aktif (giriş yapabilir)" checked={active} onChange={setActive} />
          </>
        ) : (
          <p className="rounded-card bg-panel px-3.5 py-3 text-[13px] leading-5 text-ink-soft">
            Eklediğinizde tek kullanımlık bağlantı oluşur (72 saat); kişi parolasını kendisi belirler. Bağlantıyı sonraki ekrandan iletirsiniz.
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** Var olan bir hesaba (müdür, personel) yöneticilik vermek: hesap e-postasıyla bulunur */
function YoneticilikVer({
  adaylar,
  yoneticiler,
  subeler,
  onClose,
  onSoru,
}: {
  adaylar: AdayHesap[];
  yoneticiler: UserRow[];
  subeler: KutukSatiri[];
  onClose: () => void;
  onSoru: (q: Soru) => void;
}) {
  const [email, setEmail] = useState("");
  const [taslak, setTaslak] = useState<KapsamTaslagi>(BOS_KAPSAM_TASLAGI);
  const { secim } = taslakSecimi(taslak, subeler);
  const aranan = email.trim().toLowerCase();
  const aday = aranan ? (adaylar.find((a) => a.email.toLowerCase() === aranan) ?? null) : null;
  const zaten = aranan ? yoneticiler.some((u) => u.email.toLowerCase() === aranan) : false;

  return (
    <Dialog
      open
      onClose={onClose}
      title="Yöneticilik ver"
      description="Hesabın giriş e-postasını yazın. Onaylarken kendi parolanız sorulur."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="max-sm:h-11">
            Vazgeç
          </Button>
          <Button disabled={!aday || !secim} onClick={() => aday && secim && onSoru({ tur: "ver", a: aday, kapsam: secim })} className="max-sm:h-11 max-sm:flex-1">
            Yönetici yap
          </Button>
        </>
      }
    >
      <div className="space-y-3 pb-2">
        <Field label="Giriş e-postası" htmlFor="yv-eposta">
          <Input
            id="yv-eposta"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            placeholder="ayse@laffogato.net"
            className={TAP}
          />
        </Field>
        <div aria-live="polite">
          {aday ? (
            <Notice
              tone="neutral"
              size="sm"
              title={`${aday.name} · ${ROLES[aday.role]}${aday.active ? "" : " · pasif"}`}
              text="Yönetici olunca bugünkü şube bağlantısı kalkar; gördüğü şubeleri aşağıda siz seçersiniz."
            />
          ) : zaten ? (
            <Notice tone="neutral" size="sm" title="Bu hesap zaten yönetici." />
          ) : aranan && EMAIL_RE.test(aranan) ? (
            <Notice tone="warn" size="sm" title="Bu e-postayla müdür ya da personel hesabı yok." text="Yeni bir hesap için Yönetici ekle'yi kullanın." />
          ) : null}
        </div>
        {aday ? <KapsamAlani deger={taslak} subeler={subeler} onDegis={setTaslak} /> : null}
      </div>
    </Dialog>
  );
}
