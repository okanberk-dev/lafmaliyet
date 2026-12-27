"use client";

import { CircleCheck, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { generatePassword, type AccessInfo } from "@/app/panel/kullanicilar/access";
import { AccessSheet } from "@/app/panel/kullanicilar/access-sheet";
import { erisimMetin } from "@/app/panel/kullanicilar/erisim-metin";
import { kullanicilarMetin } from "@/app/panel/kullanicilar/kullanicilar-metin";
import { PasswordField } from "@/app/panel/kullanicilar/password-field";
import { stepUpText } from "@/app/panel/kullanicilar/step-up-text";
import { yoneticilerMetin } from "@/app/yonetim/(konsol)/yoneticiler/yoneticiler-metin";
import { DilAlani } from "@/components/dil/dil-alani";
import { DIL_ADI, dilMetin } from "@/components/dil/dil-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel, type WizardStep } from "@/components/ui/wizard";
import { KapsamAlani } from "@/components/yonetici-kapsami/kapsam-alani";
import type { Dil } from "@/lib/dil";
import { izinliAdim, yoneticiTaslakHatalari, type YoneticiHatalari, type YoneticiTaslagi } from "@/lib/konsol-sihirbazlari";
import { rolMetin } from "@/lib/rol-metin";
import { isStepUpError } from "@/lib/step-up";
import { BOS_KAPSAM_TASLAGI, kapsamSecimiAdi, taslakSecimi, yalnizSubeleri, type KapsamTaslagi, type KutukSatiri } from "@/lib/yonetici-kapsami";
import { kapsamAlaniMetin } from "@/lib/yonetici-kapsami-metin";
import { KONSOL_YONETICILER_YOLU, YONETIM_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import type { createUser, saveUser } from "@/server/actions/settings";

import { AdimBasi, BilgiListesi, SecimKartlari, SihirbazCercevesi } from "./ortak";
import { yoneticiEkleMetin } from "./yonetici-ekle-metin";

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

const ADIMLAR = ["kisi", "rol", "giris", "ozet"] as const;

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
  // Ekranı okuyanın dili; yeni yöneticinin dili `dil`
  const okuyanin = useDil();
  const m = useMetin(yoneticiEkleMetin);
  const y = useMetin(yoneticilerMetin);
  const k = useMetin(kullanicilarMetin);
  const roller = useMetin(rolMetin);
  const diller = useMetin(dilMetin);
  const { sekme } = useMetin(konsolMetin);
  const gorduguSubeler = useMetin(kapsamAlaniMetin).ETIKET;
  const kendiParolaniz = useMetin(erisimMetin).onay.kendiParolaniz;
  const adimlar: readonly WizardStep[] = ADIMLAR.map((id) => ({ id, title: m.adim[id] }));
  const wizard = useWizard(adimlar);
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
  const hatalar = (adim: "kisi" | "giris") => yoneticiTaslakHatalari(adim, t, { adayVar: aday !== null, adayPasif: aday?.active === false }, okuyanin);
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
    toast.success(t.kaynak === "var" ? y.bildirim.yoneticiYapildi(ad) : m.eklendi(ad));
    return null;
  }

  const onayla = (password: string) => new Promise<string | null>((resolve, reject) => basla(async () => gonder(password).then(resolve, reject)));

  const ingilizceKapsam = kapsam?.tur === "secili" && kapsam.subeler.length > 0 && kapsam.subeler.every((id) => ingilizceSubeler.includes(id));
  const kapsamAdi = kapsam ? kapsamSecimiAdi(kapsam, kapsamSubeleri, okuyanin) : m.ozet.secilmedi;
  const subeleri = kapsam?.tur === "secili" ? yalnizSubeleri(kapsam, kapsamSubeleri, okuyanin) : null;
  const soruMetni =
    t.kaynak === "var" && aday
      ? {
          title: y.onay.ver.baslik(aday.name),
          description: `${m.soru.ver(aday.name, roller[aday.role], subeleri)} ${kendiParolaniz}`,
          confirmLabel: y.onay.ver.dugme,
        }
      : {
          ...stepUpText({ kind: "create", name: t.ad, mode: t.giris === "parola" ? "password" : "invite" }, okuyanin),
          description: `${m.soru.ekle(subeleri)} ${kendiParolaniz}`,
        };

  if (bitti) {
    return (
      <>
        <div className="rounded-card bg-panel p-6 ring-1 ring-card-line">
          <CircleCheck className="size-6 text-good" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold tracking-tight text-ink">{m.bitti.baslik(bitti)}</h2>
          <p className="mt-1 max-w-[62ch] text-sm leading-6 text-ink-mute">
            {t.kaynak === "var" ? m.bitti.varOlan : t.giris === "parola" ? m.bitti.parola : m.bitti.davet}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink href={KONSOL_YONETICILER_YOLU} variant="primary" className="max-sm:w-full">
              {sekme.yoneticiler.ad}
            </ButtonLink>
            <ButtonLink href={YONETIM_YOLU} variant="secondary" className="max-sm:w-full">
              {sekme.genel.ad}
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
        adimlar={adimlar}
        izinli={izinli}
        onIleri={wizard.next}
        ileriNotu={adim === "kisi" ? (t.kaynak === "var" ? m.not.varOlan : m.not.yeni) : adim === "rol" ? m.not.rol : adim === "giris" ? m.not.giris : null}
        onBitir={() => setSoru(true)}
        kilitli={bekliyor}
        son={
          <Button type="submit" disabled={bekliyor} className="max-sm:h-11 max-sm:flex-1">
            <UserPlus className="size-4" aria-hidden="true" />
            {t.kaynak === "var" ? y.onay.ver.dugme : t.giris === "parola" ? y.ekle.dugme : k.yeni.ekleBaglanti}
          </Button>
        }
        ozet={
          ad ? (
            <BilgiListesi
              satirlar={[
                [m.adim.kisi, ad],
                [m.rol.rol, roller.admin],
              ]}
            />
          ) : null
        }
      >
        <WizardPanel id="kisi" title={m.adim.kisi} active={adim === "kisi"} className="space-y-4">
          <AdimBasi baslik={m.kisi.baslik} aciklama={m.kisi.aciklama} />
          <SecimKartlari
            name="ye-kaynak"
            etiket={m.kisi.hesap}
            secili={t.kaynak}
            onSec={(id) => degis({ kaynak: id as YoneticiTaslagi["kaynak"] })}
            secenekler={[
              { id: "yeni", baslik: m.kisi.yeni, alt: m.kisi.yeniAlt },
              { id: "var", baslik: m.kisi.varOlan, alt: m.kisi.varOlanAlt, kapali: adaylar.length ? null : m.kisi.adayYok },
            ]}
          />
          {t.kaynak === "yeni" ? (
            <Field label={k.form.ad} htmlFor="ye-ad">
              <Input id="ye-ad" value={t.ad} autoComplete="off" maxLength={80} onChange={(e) => degis({ ad: e.target.value })} />
            </Field>
          ) : null}
          <Field label={k.form.girisEpostasi} htmlFor="ye-eposta" error={hata.eposta} hint={aday ? `${y.ver.aday(aday.name, roller[aday.role], aday.active)}${aday.branchId ? ` · ${subeAdi[aday.branchId] ?? aday.branchId}` : ""}` : undefined}>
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
                  {y.ver.aday(a.name, roller[a.role], a.active)}
                </option>
              ))}
            </datalist>
          ) : null}
        </WizardPanel>

        <WizardPanel id="rol" title={m.adim.rol} active={adim === "rol"} className="space-y-4">
          <AdimBasi baslik={m.adim.rol} aciklama={m.rol.aciklama} />
          <BilgiListesi
            satirlar={[
              [m.rol.rol, roller.admin],
              [m.rol.gorur, m.rol.gorduguSey],
            ]}
          />
          <KapsamAlani deger={kapsamT} subeler={kapsamSubeleri} onDegis={setKapsamT} />
          <DilAlani deger={dil} onDegis={(v) => setDilSecimi({ aday: aday?.id ?? null, dil: v })} not={`${diller.konsolNot}${ingilizceKapsam ? ` ${diller.konsolIngilizce}` : ""}`} />
          <p className="text-[13px] text-ink-mute">
            {m.rol.tekSube.on}{" "}
            <a href={kullanicilarAdresi} className="font-medium text-ink underline underline-offset-2">
              {m.rol.tekSube.baglanti}
            </a>
            {m.rol.tekSube.son}
          </p>
          {aday?.role === "manager" ? <Notice tone="neutral" size="sm" title={m.rol.subeBagi.baslik} text={m.rol.subeBagi.metin(aday.name)} /> : null}
        </WizardPanel>

        <WizardPanel id="giris" title={m.adim.giris} active={adim === "giris"} className="space-y-4">
          <AdimBasi baslik={m.giris.baslik} aciklama={t.kaynak === "var" ? m.giris.varOlan : m.giris.yeni} />
          {t.kaynak === "yeni" ? (
            <>
              <SecimKartlari
                name="ye-giris"
                etiket={m.adim.giris}
                secili={t.giris}
                onSec={(id) => degis({ giris: id as YoneticiTaslagi["giris"] })}
                secenekler={[
                  { id: "parola", baslik: k.yeni.parolaBen, alt: m.giris.parolaAlt },
                  { id: "davet", baslik: k.yeni.davetBaglantisi, alt: emailConfigured ? m.giris.davetEposta : m.giris.davetKopya },
                ]}
              />
              {t.giris === "parola" ? <PasswordField id="ye-parola" label={k.form.parola} error={hata.parola} value={t.parola} email={eposta} initiallyVisible onChange={(v) => degis({ parola: v })} /> : null}
            </>
          ) : (
            <Notice tone="neutral" size="sm" title={m.giris.degismez.baslik} text={m.giris.degismez.metin} />
          )}
        </WizardPanel>

        <WizardPanel id="ozet" title={m.adim.ozet} active={adim === "ozet"} className="space-y-4">
          <AdimBasi baslik={m.ozet.baslik} aciklama={m.ozet.aciklama} />
          <BilgiListesi
            satirlar={[
              [m.adim.kisi, ad || m.ozet.yazilmadi],
              [k.form.girisEpostasi, eposta || m.ozet.yazilmadi],
              [m.kisi.hesap, t.kaynak === "var" && aday ? m.ozet.varOlan(roller[aday.role], aday.active) : m.kisi.yeni],
              [m.rol.rol, roller.admin],
              [gorduguSubeler, kapsamAdi],
              [diller.dil, dil ? DIL_ADI[dil] : diller.varsayilanKisa],
              [m.adim.giris, t.kaynak === "var" ? m.ozet.bugunku : t.giris === "parola" ? m.ozet.sizin : m.ozet.davetle],
            ]}
          />
          <p className="text-[13px] text-ink-mute">{ikiAdimZorunlu ? m.ozet.ikiAdimZorunlu : m.ozet.ikiAdim}</p>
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
