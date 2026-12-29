"use client";

import { ArrowRightLeft, ExternalLink, RefreshCw, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import type { InstallAction } from "@/components/sube-ekleme/sube-ekleme-client";
import { AsilposSwitchDayForm } from "@/components/sube-islemleri/gecis-gunu";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel } from "@/components/ui/wizard";
import type { GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
import type { IlkPersonelDurumu } from "@/lib/asilpos/kasa-acilis";
import { gunMetni, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { epostaGecerli, type BranchKind, type BranchPosSource } from "@/lib/branches";
import { gecisKontrolListesi, izinliAdim, type GecisMaddesi } from "@/lib/konsol-sihirbazlari";
import type { MenuKaynagi } from "@/lib/menu/pos-menu";
import { konsolSubeYolu } from "@/lib/yonetim-host";
import type { ActionResult } from "@/server/actions/util";

import { sihirbazMetin } from "./metin";
import { AdimBasi, KontrolSatiri, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Şubeyi AsilPOS'a geçir (docs/SUBE.md › AsilPOS'a geçiş günü; docs/ASILPOS.md › Şube kurulumu):
 * kontrol listesi, güvenli sırayla (src/lib/konsol-sihirbazlari.ts gecisKontrolListesi): kasa kurulur ve deneme gün sonu
 * gelir → kasa programı AsilPOS olur → geçiş günü seçilir → menünün kaynağı (elle, Asil yönetim panelinde) ve eski
 * kasanın günleri (kendiliğinden). Var olan eylemler: sendBranchInstall (asıl yönetici), updateBranch({ posSource })
 * (requireAnaAdmin("kasaProgrami"); geri alınmaz, sunucu branchChangeError ile yeniden denetler) ve Şube işlemleri'nin
 * geçiş günü formu (saveAsilposSwitchDay: requireAnaAdmin("gecisGunu")). Menünün kaynağı konsolda değiştirilmez: o eylem
 * panelin yönetici kapısında, sihirbaz nerede yapılacağını söyler. Metinler okuyanın dilinde (metin.ts; docs/DIL.md).
 */

export type ProgramAction = (input: { id: string; posSource: BranchPosSource }) => Promise<ActionResult<unknown>>;

export interface GecisSubesi {
  id: string;
  name: string;
  active: boolean;
  kind: BranchKind;
  posSource: BranchPosSource;
  site: boolean;
  kasa: KasaDurumu;
  personel: IlkPersonelDurumu;
  email: string | null;
  canli: boolean;
  /** Geçiş günü formunun verisi (Şube işlemleri'yle aynı); kasa programı AsilPOS ve anahtar varken */
  gecis: { effects: string[]; value: string | null; today: string; min: string; max: string; linked: boolean; stok?: GecisStokDurumu } | null;
  /** Kasa anahtarının sorununun kodu; yoksa null */
  anahtarSorunu: string | null;
  menuKaynagi: MenuKaynagi;
}

const ADIMLAR = ["sube", "kosul", "program", "gun", "menu", "ozet"] as const;

/**
 * Gömülü geçiş günü formunun tarih alanında Enter sihirbazın formunu göndermesin (örtük gönderim İleri'ye basardı).
 * Yalnız alanlarda: düğmelerde Enter kendi işini yapar (onay penceresi portalda, olay buraya da kabarır)
 */
function enterIleriGitmesin(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
}

export function AsilposGecisSihirbazi({
  subeler,
  panelSubeAdresi,
  updateAction,
  installAction,
}: {
  subeler: GecisSubesi[];
  /** Asil yönetim paneli › Şubeler › şube adresinin kökü (sonuna şube kimliği eklenir) */
  panelSubeAdresi: string;
  updateAction: ProgramAction;
  installAction: InstallAction;
}) {
  const router = useRouter();
  const dil = useDil();
  const { ortak, gecir: m } = useMetin(sihirbazMetin);
  const adimlar = ADIMLAR.map((id) => ({ id, title: m.adim[id] }));
  const wizard = useWizard(adimlar);
  const [secili, setSecili] = useState<string | null>(subeler.length === 1 ? subeler[0]!.id : null);
  const [soru, setSoru] = useState(false);
  const [eposta, setEposta] = useState<string | null>(null);
  const [gonderildi, setGonderildi] = useState<string | null>(null);
  /** Geçiş günü formunda kaydedilmemiş değişiklik: kaydedilene ya da vazgeçilene dek ilerlenmez */
  const [gunTaslagi, setGunTaslagi] = useState(false);
  const [bekliyor, basla] = useActionTransition();

  const sube = subeler.find((b) => b.id === secili) ?? null;
  const liste = sube ? gecisKontrolListesi({ ...sube, sube, gecisGunu: sube.gecis?.value ?? null, gecisFormu: sube.gecis !== null }, dil) : null;
  const madde = (id: GecisMaddesi["id"]) => liste?.maddeler.find((x) => x.id === id) ?? null;
  const durum = (id: GecisMaddesi["id"]) => madde(id)?.durum;
  const izinli = izinliAdim([
    sube !== null && !liste?.engel,
    durum("kasa") === "tamam" && durum("gunsonu") === "tamam",
    durum("program") === "tamam",
    (durum("gecisGunu") === "tamam" || !sube?.gecis) && !gunTaslagi,
    true,
  ]);
  const adim = wizard.step.id;
  const adres = eposta ?? sube?.email ?? "";

  function kurulumGonder() {
    if (!sube || !epostaGecerli(adres)) return;
    basla(async () => {
      const r = await installAction({ id: sube.id, email: adres.trim() });
      if (!r.ok) return void toast.error(r.error);
      setGonderildi(r.data.mailError ? m.kosul.gitmedi(r.data.link) : m.kosul.gitti(r.data.email, gunMetni(r.data.expiresAt, dil)));
      toast.success(m.kosul.hazir);
      router.refresh();
    });
  }

  function programiDegistir() {
    if (!sube) return;
    basla(async () => {
      const r = await updateAction({ id: sube.id, posSource: "asilpos" });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      toast.success(m.program.degisti(sube.name));
      router.refresh();
    });
  }

  const satir = (id: GecisMaddesi["id"], ek?: ReactNode) => {
    const x = madde(id);
    return x ? (
      <KontrolSatiri key={x.id} durum={x.durum} baslik={x.baslik} metin={x.metin}>
        {ek}
      </KontrolSatiri>
    ) : null;
  };

  const ileriNotu =
    adim === "sube"
      ? (liste?.engel ?? ortak.subeSecin)
      : adim === "kosul"
        ? m.not.kosul
        : adim === "program"
          ? m.not.program
          : adim === "gun"
            ? gunTaslagi
              ? m.not.gunTaslagi
              : m.not.gun
            : null;

  return (
    <>
      <SihirbazCercevesi wizard={wizard} adimlar={adimlar} izinli={izinli} onIleri={wizard.next} kilitli={bekliyor} ileriNotu={ileriNotu}>
        <WizardPanel id="sube" title={m.adim.sube} active={adim === "sube"} className="space-y-4">
          <AdimBasi baslik={m.hangi.baslik} aciklama={m.hangi.aciklama} />
          {subeler.length ? (
            <SecimKartlari
              name="ag-sube"
              etiket={ortak.sube}
              secili={secili}
              onSec={(id) => {
                setSecili(id);
                setEposta(null);
                setGonderildi(null);
                setGunTaslagi(false);
              }}
              secenekler={subeler.map((b) => {
                const l = gecisKontrolListesi({ ...b, sube: b, gecisGunu: b.gecis?.value ?? null, gecisFormu: b.gecis !== null }, dil);
                return {
                  id: b.id,
                  baslik: b.name,
                  alt: l.tamam ? m.sube.gecti : b.posSource === "asilpos" ? m.sube.gunBekliyor : m.sube.eskiKasada,
                  kapali: l.engel,
                };
              })}
            />
          ) : (
            <Notice tone="neutral" size="sm" title={m.subeYok.baslik} text={m.subeYok.metin} />
          )}
        </WizardPanel>

        <WizardPanel id="kosul" title={m.adim.kosul} active={adim === "kosul"} className="space-y-3">
          <AdimBasi baslik={m.adim.kosul} aciklama={m.kosul.aciklama} />
          {satir(
            "kasa",
            sube && sube.kasa.durum !== "kurulu" ? (
              <div className="mt-3 space-y-3">
                <Field label={ortak.subeEpostasi} htmlFor="ag-eposta" hint={m.kosul.epostaIpucu}>
                  <Input id="ag-eposta" type="email" inputMode="email" autoComplete="off" value={adres} onChange={(e) => setEposta(e.target.value)} />
                </Field>
                <Button type="button" size="sm" variant="secondary" onClick={kurulumGonder} disabled={bekliyor || !epostaGecerli(adres)} className="max-sm:h-auto max-sm:min-h-11 max-sm:w-full max-sm:py-2 max-sm:whitespace-normal">
                  <Send className="size-3.5" aria-hidden="true" />
                  {sube.kasa.durum === "bekliyor" ? m.kosul.yeniGonder : m.kosul.gonder}
                </Button>
                {gonderildi ? <p className="text-[13px] break-all text-ink-mute">{gonderildi}</p> : null}
              </div>
            ) : null,
          )}
          {satir(
            "gunsonu",
            durum("gunsonu") === "bekliyor" ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => router.refresh()} className="mt-2 max-sm:w-full">
                <RefreshCw className="size-3.5" aria-hidden="true" /> {ortak.durumuYenile}
              </Button>
            ) : null,
          )}
          {satir(
            "personel",
            sube ? (
              <ButtonLink href={konsolSubeYolu(sube.id)} size="sm" variant="ghost" className="mt-2 max-sm:h-auto max-sm:min-h-11 max-sm:w-full max-sm:py-2 max-sm:whitespace-normal">
                {m.kosul.ilkPersonel}
              </ButtonLink>
            ) : null,
          )}
        </WizardPanel>

        <WizardPanel id="program" title={m.adim.program} active={adim === "program"} className="space-y-3">
          <AdimBasi baslik={m.program.baslik} aciklama={m.program.aciklama} />
          {satir(
            "program",
            sube && durum("program") === "sirada" ? (
              <Button type="button" onClick={() => setSoru(true)} disabled={bekliyor} className="mt-3 max-sm:w-full">
                <ArrowRightLeft className="size-4" aria-hidden="true" /> {m.program.yap}
              </Button>
            ) : null,
          )}
          {sube?.canli && durum("program") !== "tamam" ? <Notice tone="warn" size="sm" title={ortak.calisiyorOlabilir} text={m.program.gunKapaliyken} /> : null}
        </WizardPanel>

        <WizardPanel id="gun" title={m.adim.gun} active={adim === "gun"} className="space-y-3">
          <AdimBasi baslik={m.gun.baslik} aciklama={m.gun.aciklama} />
          {satir("gecisGunu")}
          {sube?.gecis ? (
            <div className="rounded-card bg-surface p-4 ring-1 ring-line" onKeyDown={enterIleriGitmesin}>
              <AsilposSwitchDayForm
                key={sube.id}
                onDirty={setGunTaslagi}
                branchId={sube.id}
                effects={sube.gecis.effects}
                value={sube.gecis.value}
                today={sube.gecis.today}
                min={sube.gecis.min}
                max={sube.gecis.max}
                linked={sube.gecis.linked}
                stok={sube.gecis.stok}
              />
            </div>
          ) : sube && durum("program") === "tamam" ? (
            <Notice tone="warn" size="sm" title={m.gun.anahtarYok} text={m.gun.anahtarYokMetin} />
          ) : null}
        </WizardPanel>

        <WizardPanel id="menu" title={m.adim.menu} active={adim === "menu"} className="space-y-3">
          <AdimBasi baslik={m.adim.menu} aciklama={m.menu.aciklama} />
          {satir(
            "menu",
            sube ? (
              <a
                href={`${panelSubeAdresi}/${encodeURIComponent(sube.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink underline underline-offset-2"
              >
                {m.menu.ac} <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : null,
          )}
          {satir("modpos")}
        </WizardPanel>

        <WizardPanel id="ozet" title={m.adim.ozet} active={adim === "ozet"} className="space-y-3">
          <AdimBasi baslik={liste?.tamam ? m.ozet.gecti(sube?.name ?? ortak.sube) : m.ozet.liste} aciklama={m.ozet.aciklama} />
          {liste?.maddeler.map((x) => <KontrolSatiri key={x.id} durum={x.durum} baslik={x.baslik} metin={x.metin} />)}
          {sube ? (
            <ButtonLink href={konsolSubeYolu(sube.id)} variant="secondary" className="max-sm:w-full">
              {ortak.subeIslemleri}
            </ButtonLink>
          ) : null}
        </WizardPanel>
      </SihirbazCercevesi>

      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={programiDegistir}
        pending={bekliyor}
        tone="primary"
        confirmLabel={m.pencere.yap}
        title={m.pencere.baslik(sube?.name ?? ortak.sube)}
        description={m.pencere.metin}
      />
    </>
  );
}
