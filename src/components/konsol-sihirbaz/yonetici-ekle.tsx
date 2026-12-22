"use client";

import { CircleCheck, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { generatePassword, type AccessInfo } from "@/app/panel/kullanicilar/access";
import { AccessSheet } from "@/app/panel/kullanicilar/access-sheet";
import { PasswordField } from "@/app/panel/kullanicilar/password-field";
import { STEP_UP_CLOSING, stepUpText } from "@/app/panel/kullanicilar/step-up-text";
import { DilAlani } from "@/components/dil/dil-alani";
import { DIL_ADI, dilMetin } from "@/components/dil/dil-metin";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel, type WizardStep } from "@/components/ui/wizard";
import { KapsamAlani } from "@/components/yonetici-kapsami/kapsam-alani";
import { ROLES } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { izinliAdim, yoneticiTaslakHatalari, type YoneticiHatalari, type YoneticiTaslagi } from "@/lib/konsol-sihirbazlari";
import { isStepUpError } from "@/lib/step-up";
import { BOS_KAPSAM_TASLAGI, kapsamSecimiAdi, taslakSecimi, yalnizSubeleri, type KapsamTaslagi, type KutukSatiri } from "@/lib/yonetici-kapsami";
import { KONSOL_YONETICILER_YOLU, YONETIM_YOLU } from "@/lib/yonetim-host";
import type { createUser, saveUser } from "@/server/actions/settings";

import { AdimBasi, BilgiListesi, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Yönetici ekle (docs/ROLLER.md › Yönetici hesapları; Yöneticiler sekmesinin "Yönetici ekle" ve
 * "Yöneticilik ver"inin adım adım hâli): kişi → rol ve kapsam → giriş → gözden geçir. Var olan eylemler: createUser (yeni
 * hesap; asıl yönetici, requireAnaAdmin("yoneticiAcma") ve parola onayı) ve saveUser (var olan müdür ya da personel
 * hesabına yöneticilik; asıl yönetici ve parola onayı). Konsol yalnız yönetici hesaplarını yönetir: müdür ve personel
 * Asil yönetim paneli › Kullanıcılar'da açılır. Gördüğü şubeler ikinci adımda seçilir (başta seçili
 * değildir; docs/ROLLER.md › Şubelerle sınırlı yönetici). İki adımlı doğrulama bu sihirbazda açılmaz ve zorlanmaz; özette
 * yalnız bilgi olarak geçer.
 */

export type CreateAction = typeof createUser;
export type SaveAction = typeof saveUser;

export interface YoneticiAdayi {
  id: number;
  name: string;
  email: string;
  role: "manager" | "staff";
  active: boolean;
  branchId: string | null;
  /** Kendi dil seçimi; seçmediyse null */
  locale: Dil | null;
}

const ADIMLAR: readonly WizardStep[] = [
  { id: "kisi", title: "Kişi" },
  { id: "rol", title: "Rol ve kapsam" },
  { id: "giris", title: "Giriş" },
  { id: "ozet", title: "Gözden geçir" },
];

export function YoneticiEkleSihirbazi({
  adaylar,
  kapsamSubeleri,
  ingilizceSubeler = [],
  subeAdi,
  emailConfigured,
  ikiAdimZorunlu,
  kullanicilarAdresi,
  createAction,
  saveAction,
}: {
  adaylar: YoneticiAdayi[];
  /** "Gördüğü şubeler" seçiminin şubeleri (silinmemiş hepsi) */
  kapsamSubeleri: KutukSatiri[];
  /** Dili İngilizce şubeler: yalnız onları görecek yöneticinin dil alanı "Varsayılan"ın ne olacağını yazar */
  ingilizceSubeler?: readonly string[];
  subeAdi: Record<string, string>;
  emailConfigured: boolean;
  /** Yönetici rolünde iki adımlı doğrulama ayarla zorunlu mu (yalnız bilgi) */
  ikiAdimZorunlu: boolean;
  /** Asil yönetim paneli › Kullanıcılar adresi (müdür ve personel orada açılır) */
  kullanicilarAdresi: string;
  createAction: CreateAction;
  saveAction: SaveAction;
}) {
  const wizard = useWizard(ADIMLAR);
  const [t, setT] = useState<YoneticiTaslagi>(() => ({ kaynak: "yeni", ad: "", eposta: "", giris: "parola", parola: generatePassword() }));
  const [kapsamT, setKapsamT] = useState<KapsamTaslagi>(BOS_KAPSAM_TASLAGI);
  const { secim: kapsam } = taslakSecimi(kapsamT, kapsamSubeleri);
  const [dilSecimi, setDilSecimi] = useState<{ aday: number | null; dil: Dil | null } | null>(null);
  const [soru, setSoru] = useState(false);
  const [giris, setGiris] = useState<AccessInfo | null>(null);
  const [bitti, setBitti] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const eposta = t.eposta.trim().toLowerCase();
  const aday = t.kaynak === "var" ? (adaylar.find((a) => a.email.toLowerCase() === eposta) ?? null) : null;
  /** Dil alanı var olan hesabın kendi diliyle başlar; seçim yalnız yapıldığı kişinindir (aday değişince geçmez) */
  const kayitliDil = aday?.locale ?? null;
  const dil = dilSecimi && dilSecimi.aday === (aday?.id ?? null) ? dilSecimi.dil : kayitliDil;
  const hatalar = (adim: "kisi" | "giris") => yoneticiTaslakHatalari(adim, t, { adayVar: aday !== null, adayPasif: aday?.active === false });
  const kisiH = hatalar("kisi");
  const girisH = hatalar("giris");
  const kisiTamam = Object.keys(kisiH).length === 0;
  const girisTamam = Object.keys(girisH).length === 0;
  /** Alanın hatası yazmaya başlayınca görünür (boş alan hata değil, İleri'nin yanındaki not söyler) */
  const hata: YoneticiHatalari = { eposta: t.eposta.trim() ? kisiH.eposta : undefined, parola: girisH.parola };
  const izinli = izinliAdim([kisiTamam, kapsam !== null, girisTamam]);
  const adim = wizard.step.id;
  const ad = t.kaynak === "var" ? (aday?.name ?? "") : t.ad.trim();

  function degis(p: Partial<YoneticiTaslagi>) {
    setT((x) => ({ ...x, ...p }));
  }


  /** Parola penceresinin sonucu: parolayla ilgili hata pencerede kalır, öteki hata bildirim olur */
  async function gonder(password: string): Promise<string | null> {
    if (!kapsam) return null;
    let r: { ok: true } | { ok: false; error: string };
    if (t.kaynak === "var" && aday) {
      const seen = { name: aday.name, email: aday.email, role: aday.role, active: aday.active, branchId: aday.branchId };
      const girdi = { id: aday.id, name: aday.name, email: aday.email, role: "admin" as const, active: aday.active, branchId: null, kapsam, seen, ...(dil === kayitliDil ? {} : { locale: dil }) };
      r = await saveAction(girdi, { password });
    } else {
      const payload =
        t.giris === "parola"
          ? ({ mode: "password", name: t.ad.trim(), email: eposta, role: "admin", active: true, password: t.parola, branchId: null, kapsam, ...(dil ? { locale: dil } : {}) } as const)
          : ({ mode: "invite", name: t.ad.trim(), email: eposta, role: "admin", active: true, branchId: null, kapsam, ...(dil ? { locale: dil } : {}) } as const);
      const c = await createAction(payload, { password });
      if (c.ok) setGiris(t.giris === "parola" ? { ...c.data, password: t.parola, reason: "new" } : { ...c.data, reason: "new" });
      r = c;
    }
    if (!r.ok) {
      if (isStepUpError(r.error)) return r.error;
      setSoru(false);
      toast.error(r.error);
      return null;
    }
    setSoru(false);
    setBitti(ad);
    toast.success(t.kaynak === "var" ? `${ad} yönetici yapıldı` : `${ad} yönetici olarak eklendi`);
    return null;
  }

  const onayla = (password: string) => new Promise<string | null>((resolve, reject) => basla(async () => gonder(password).then(resolve, reject)));

  const ikiAdimMetni = ikiAdimZorunlu
    ? "İki adımlı doğrulama: bu panelde yöneticiler için açık; ilk girişte kurması istenir."
    : "İki adımlı doğrulama isteğe bağlı: yönetici isterse kendi hesabından açar.";

  const ingilizceKapsam = kapsam?.tur === "secili" && kapsam.subeler.length > 0 && kapsam.subeler.every((id) => ingilizceSubeler.includes(id));
  const kapsamAdi = kapsam ? kapsamSecimiAdi(kapsam, kapsamSubeleri) : "Seçilmedi";
  const gorecegi = kapsam?.tur === "secili" ? `${yalnizSubeleri(kapsam, kapsamSubeleri)} görür; gördüğü şubelerde` : "bütün şubelerde";
  const soruMetni =
    t.kaynak === "var" && aday
      ? {
          title: `${aday.name} yönetici yapılsın mı?`,
          description: `${aday.name} (${ROLES[aday.role]}) yönetici olacak: ${gorecegi} maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür. Açık oturumları kapanır. Onaylamak için kendi parolanızı girin.`,
          confirmLabel: "Yönetici yap",
        }
      : {
          ...stepUpText({ kind: "create", name: t.ad, mode: t.giris === "parola" ? "password" : "invite" }),
          description: `Yönetici ${gorecegi} maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür ve değiştirir. ${STEP_UP_CLOSING}`,
        };

  if (bitti) {
    return (
      <>
        <div className="rounded-card bg-panel p-6 ring-1 ring-card-line">
          <CircleCheck className="size-6 text-good" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold tracking-tight text-ink">{bitti} artık yönetici</h2>
          <p className="mt-1 max-w-[62ch] text-sm leading-6 text-ink-mute">
            {t.kaynak === "var"
              ? "Açık oturumları kapandı; bir sonraki girişinde yönetici olarak girer."
              : t.giris === "parola"
                ? "Giriş bilgilerini kendisine iletin. Parola yeniden gösterilmez; gerekirse Yöneticiler'den giriş bağlantısı oluşturun."
                : "Davet bağlantısını kendisine iletin; parolasını bağlantıyla kendisi belirler."}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink href={KONSOL_YONETICILER_YOLU} variant="primary" className="max-sm:w-full">
              Yöneticiler
            </ButtonLink>
            <ButtonLink href={YONETIM_YOLU} variant="secondary" className="max-sm:w-full">
              Genel durum
            </ButtonLink>
          </div>
        </div>
        {giris ? <AccessSheet info={giris} emailConfigured={emailConfigured} onClose={() => setGiris(null)} /> : null}
      </>
    );
  }

  return (
    <>
      <SihirbazCercevesi
        wizard={wizard}
        adimlar={ADIMLAR}
        izinli={izinli}
        onIleri={wizard.next}
        ileriNotu={adim === "kisi" ? (t.kaynak === "var" ? "Müdür ya da personel hesabının e-postasını yazın" : "Adı ve geçerli bir e-posta yazın") : adim === "rol" ? "Gördüğü şubeleri seçin" : adim === "giris" ? "Parolayı kurallara uygun yazın" : null}
        onBitir={() => setSoru(true)}
        kilitli={bekliyor}
        son={
          <Button type="submit" disabled={bekliyor} className="max-sm:h-11 max-sm:flex-1">
            <UserPlus className="size-4" aria-hidden="true" />
            {t.kaynak === "var" ? "Yönetici yap" : t.giris === "parola" ? "Yöneticiyi ekle" : "Ekle ve bağlantı oluştur"}
          </Button>
        }
        ozet={
          ad ? (
            <BilgiListesi
              satirlar={[
                ["Kişi", ad],
                ["Rol", "Yönetici"],
              ]}
            />
          ) : null
        }
      >
        <WizardPanel id="kisi" title="Kişi" active={adim === "kisi"} className="space-y-4">
          <AdimBasi baslik="Kim yönetici olacak?" aciklama="Yeni bir hesap açın ya da var olan müdür veya personel hesabına yöneticilik verin." />
          <SecimKartlari
            name="ye-kaynak"
            etiket="Hesap"
            secili={t.kaynak}
            onSec={(id) => degis({ kaynak: id as YoneticiTaslagi["kaynak"] })}
            secenekler={[
              { id: "yeni", baslik: "Yeni hesap", alt: "Panelde hesabı olmayan biri" },
              { id: "var", baslik: "Var olan hesap", alt: "Müdür ya da personel hesabı olan biri", kapali: adaylar.length ? null : "Müdür ya da personel hesabı yok" },
            ]}
          />
          {t.kaynak === "yeni" ? (
            <Field label="Ad" htmlFor="ye-ad">
              <Input id="ye-ad" value={t.ad} autoComplete="off" maxLength={80} onChange={(e) => degis({ ad: e.target.value })} />
            </Field>
          ) : null}
          <Field label="Giriş e-postası" htmlFor="ye-eposta" error={hata.eposta} hint={aday ? `${aday.name} · ${ROLES[aday.role]}${aday.active ? "" : " · pasif"}${aday.branchId ? ` · ${subeAdi[aday.branchId] ?? aday.branchId}` : ""}` : undefined}>
            <Input
              id="ye-eposta"
              type="email"
              inputMode="email"
              autoComplete="off"
              list={t.kaynak === "var" ? "ye-adaylar" : undefined}
              value={t.eposta}
              onChange={(e) => degis({ eposta: e.target.value })}
              aria-invalid={hata.eposta ? true : undefined}
            />
          </Field>
          {t.kaynak === "var" ? (
            <datalist id="ye-adaylar">
              {adaylar.map((a) => (
                <option key={a.id} value={a.email}>
                  {a.name} · {ROLES[a.role]}
                  {a.active ? "" : " · pasif"}
                </option>
              ))}
            </datalist>
          ) : null}
        </WizardPanel>

        <WizardPanel id="rol" title="Rol ve kapsam" active={adim === "rol"} className="space-y-4">
          <AdimBasi baslik="Rol ve kapsam" aciklama="Yönetim konsolu yalnız yönetici hesaplarını açar." />
          <BilgiListesi
            satirlar={[
              ["Rol", "Yönetici"],
              ["Görür", "Gördüğü şubelerde maliyet, kâr, ayarlar ve kullanıcılar dahil her şey"],
            ]}
          />
          <KapsamAlani deger={kapsamT} subeler={kapsamSubeleri} onDegis={setKapsamT} />
          <DilAlani deger={dil} onDegis={(v) => setDilSecimi({ aday: aday?.id ?? null, dil: v })} not={`${dilMetin.tr.konsolNot}${ingilizceKapsam ? ` ${dilMetin.tr.konsolIngilizce}` : ""}`} />
          <p className="text-[13px] text-ink-mute">
            Tek şubeye bağlı müdür ya da personel mi açacaksınız?{" "}
            <a href={kullanicilarAdresi} className="font-medium text-ink underline underline-offset-2">
              Asil yönetim paneli › Kullanıcılar
            </a>
            &apos;da açın.
          </p>
          {aday?.role === "manager" ? <Notice tone="neutral" size="sm" title="Şube bağı kalkar" text={`${aday.name} artık müdürü olduğu şubeye bağlı olmaz; gördüğü şubeler yukarıdaki seçimdir.`} /> : null}
        </WizardPanel>

        <WizardPanel id="giris" title="Giriş" active={adim === "giris"} className="space-y-4">
          <AdimBasi baslik="Nasıl giriş yapacak?" aciklama={t.kaynak === "var" ? "Var olan hesap bugünkü parolasıyla girmeye devam eder." : "Parolayı siz belirleyin ya da kendisinin belirleyeceği bir davet bağlantısı oluşturun."} />
          {t.kaynak === "yeni" ? (
            <>
              <SecimKartlari
                name="ye-giris"
                etiket="Giriş"
                secili={t.giris}
                onSec={(id) => degis({ giris: id as YoneticiTaslagi["giris"] })}
                secenekler={[
                  { id: "parola", baslik: "Parolayı ben belirleyeyim", alt: "Giriş bilgilerini kendiniz iletirsiniz" },
                  { id: "davet", baslik: "Davet bağlantısı", alt: emailConfigured ? "Bağlantı e-postayla gider; parolayı kendisi belirler" : "Bağlantıyı kopyalayıp kendiniz iletirsiniz" },
                ]}
              />
              {t.giris === "parola" ? <PasswordField id="ye-parola" label="Parola" error={hata.parola} value={t.parola} email={eposta} initiallyVisible onChange={(v) => degis({ parola: v })} /> : null}
            </>
          ) : (
            <Notice tone="neutral" size="sm" title="Parolası değişmez" text="Yönetici yapılınca açık oturumları kapanır; bir sonraki girişinde yönetici olarak girer." />
          )}
        </WizardPanel>

        <WizardPanel id="ozet" title="Gözden geçir" active={adim === "ozet"} className="space-y-4">
          <AdimBasi baslik="Gözden geçirin" aciklama="Göndermek için kendi parolanız sorulur." />
          <BilgiListesi
            satirlar={[
              ["Kişi", ad || "Yazılmadı"],
              ["Giriş e-postası", eposta || "Yazılmadı"],
              ["Hesap", t.kaynak === "var" && aday ? `Var olan hesap (${ROLES[aday.role]}${aday.active ? "" : ", pasif"})` : "Yeni hesap"],
              ["Rol", "Yönetici"],
              ["Gördüğü şubeler", kapsamAdi],
              ["Dil", dil ? DIL_ADI[dil] : dilMetin.tr.varsayilanKisa],
              ["Giriş", t.kaynak === "var" ? "Bugünkü parolasıyla" : t.giris === "parola" ? "Sizin belirlediğiniz parolayla" : "Davet bağlantısıyla"],
            ]}
          />
          <p className="text-[13px] text-ink-mute">{ikiAdimMetni}</p>
        </WizardPanel>
      </SihirbazCercevesi>

      {soru ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(false)}
          onConfirm={onayla}
          title={soruMetni.title}
          description={soruMetni.description}
          confirmLabel={soruMetni.confirmLabel}
        />
      ) : null}
    </>
  );
}
