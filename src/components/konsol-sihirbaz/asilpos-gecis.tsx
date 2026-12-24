"use client";

import { ArrowRightLeft, ExternalLink, RefreshCw, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";

import type { InstallAction } from "@/components/sube-ekleme/sube-ekleme-client";
import { AsilposSwitchDayForm } from "@/components/sube-islemleri/gecis-gunu";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel, type WizardStep } from "@/components/ui/wizard";
import type { IlkPersonelDurumu } from "@/lib/asilpos/kasa-acilis";
import { gunMetni, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { epostaGecerli, type BranchKind, type BranchPosSource } from "@/lib/branches";
import { gecisKontrolListesi, izinliAdim, type GecisMaddesi } from "@/lib/konsol-sihirbazlari";
import type { MenuKaynagi } from "@/lib/menu/pos-menu";
import { konsolSubeYolu } from "@/lib/yonetim-host";
import type { ActionResult } from "@/server/actions/util";

import { AdimBasi, KontrolSatiri, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Şubeyi AsilPOS'a geçir (docs/SUBE.md › AsilPOS'a geçiş günü; docs/ASILPOS.md › Şube kurulumu):
 * kontrol listesi, güvenli sırayla (src/lib/konsol-sihirbazlari.ts gecisKontrolListesi): kasa kurulur ve deneme gün sonu
 * gelir → kasa programı AsilPOS olur → geçiş günü seçilir → menünün kaynağı (elle, Asil yönetim panelinde) ve eski
 * kasanın günleri (kendiliğinden). Var olan eylemler: sendBranchInstall (asıl yönetici), updateBranch({ posSource })
 * (requireAnaAdmin("kasaProgrami"); geri alınmaz, sunucu branchChangeError ile yeniden denetler) ve Şube işlemleri'nin
 * geçiş günü formu (saveAsilposSwitchDay: requireAnaAdmin("gecisGunu")). Menünün kaynağı konsolda değiştirilmez: o eylem
 * panelin yönetici kapısında, sihirbaz nerede yapılacağını söyler.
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
  gecis: { effects: string[]; kaldirma: string | null; value: string | null; today: string; min: string; max: string; linked: boolean } | null;
  anahtarSorunu: string | null;
  menuKaynagi: MenuKaynagi;
}

const ADIMLAR: readonly WizardStep[] = [
  { id: "sube", title: "Şube" },
  { id: "kosul", title: "Ön koşullar" },
  { id: "program", title: "Kasa programı" },
  { id: "gun", title: "Geçiş günü" },
  { id: "menu", title: "Menü ve eski kasa" },
  { id: "ozet", title: "Özet" },
];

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
  const wizard = useWizard(ADIMLAR);
  const [secili, setSecili] = useState<string | null>(subeler.length === 1 ? subeler[0]!.id : null);
  const [soru, setSoru] = useState(false);
  const [eposta, setEposta] = useState<string | null>(null);
  const [gonderildi, setGonderildi] = useState<string | null>(null);
  /** Geçiş günü formunda kaydedilmemiş değişiklik: kaydedilene ya da vazgeçilene dek ilerlenmez */
  const [gunTaslagi, setGunTaslagi] = useState(false);
  const [bekliyor, basla] = useActionTransition();

  const sube = subeler.find((b) => b.id === secili) ?? null;
  const liste = sube ? gecisKontrolListesi({ ...sube, sube, gecisGunu: sube.gecis?.value ?? null, gecisFormu: sube.gecis !== null }) : null;
  const madde = (id: GecisMaddesi["id"]) => liste?.maddeler.find((m) => m.id === id) ?? null;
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
      setGonderildi(r.data.mailError ? `E-posta gitmedi; bağlantıyı kopyalayıp iletin: ${r.data.link}` : `Bağlantı ${r.data.email} adresine gitti, son geçerlilik ${gunMetni(r.data.expiresAt)}.`);
      toast.success("Kurulum bağlantısı hazır");
      router.refresh();
    });
  }

  function programiDegistir() {
    if (!sube) return;
    basla(async () => {
      const r = await updateAction({ id: sube.id, posSource: "asilpos" });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      toast.success(`${sube.name}: kasa programı AsilPOS`);
      router.refresh();
    });
  }

  const satir = (id: GecisMaddesi["id"], ek?: ReactNode) => {
    const m = madde(id);
    return m ? (
      <KontrolSatiri key={m.id} durum={m.durum} baslik={m.baslik} metin={m.metin}>
        {ek}
      </KontrolSatiri>
    ) : null;
  };

  const ileriNotu =
    adim === "sube"
      ? (liste?.engel ?? "Bir şube seçin")
      : adim === "kosul"
        ? "Kasa kurulup deneme gün sonu gelince ilerlenir"
        : adim === "program"
          ? "Önce kasa programını AsilPOS yapın"
          : adim === "gun"
            ? gunTaslagi
              ? "Önce geçiş gününü kaydedin ya da vazgeçin"
              : "Önce geçiş gününü kaydedin"
            : null;

  return (
    <>
      <SihirbazCercevesi wizard={wizard} adimlar={ADIMLAR} izinli={izinli} onIleri={wizard.next} kilitli={bekliyor} ileriNotu={ileriNotu}>
        <WizardPanel id="sube" title="Şube" active={adim === "sube"} className="space-y-4">
          <AdimBasi baslik="Hangi şube AsilPOS'a geçecek?" aciklama="Yalnız fiziksel şubeler. Her adım bir öncekinin bitmesini bekler." />
          {subeler.length ? (
            <SecimKartlari
              name="ag-sube"
              etiket="Şube"
              secili={secili}
              onSec={(id) => {
                setSecili(id);
                setEposta(null);
                setGonderildi(null);
                setGunTaslagi(false);
              }}
              secenekler={subeler.map((b) => {
                const l = gecisKontrolListesi({ ...b, sube: b, gecisGunu: b.gecis?.value ?? null, gecisFormu: b.gecis !== null });
                return {
                  id: b.id,
                  baslik: b.name,
                  alt: l.tamam ? "AsilPOS'a geçti" : b.posSource === "asilpos" ? "Kasa programı AsilPOS, geçiş günü bekliyor" : "Eski kasada",
                  kapali: l.engel,
                };
              })}
            />
          ) : (
            <Notice tone="neutral" size="sm" title="Fiziksel şube yok" text="Önce Şubeler ve kasalar'da bir şube açın." />
          )}
        </WizardPanel>

        <WizardPanel id="kosul" title="Ön koşullar" active={adim === "kosul"} className="space-y-3">
          <AdimBasi baslik="Ön koşullar" aciklama="Kasa kurulmadan ve kasadan bir deneme gün sonu gelmeden kasa programı değişmez." />
          {satir(
            "kasa",
            sube && sube.kasa.durum !== "kurulu" ? (
              <div className="mt-3 space-y-3">
                <Field label="Şubenin e-postası" htmlFor="ag-eposta" hint="Kurulum bağlantısı buraya gider.">
                  <Input id="ag-eposta" type="email" inputMode="email" autoComplete="off" value={adres} onChange={(e) => setEposta(e.target.value)} />
                </Field>
                <Button type="button" size="sm" variant="secondary" onClick={kurulumGonder} disabled={bekliyor || !epostaGecerli(adres)} className="max-sm:w-full">
                  <Send className="size-3.5" aria-hidden="true" />
                  {sube.kasa.durum === "bekliyor" ? "Yeni bağlantı gönder" : "Kurulum bağlantısı gönder"}
                </Button>
                {gonderildi ? <p className="text-[13px] break-all text-ink-mute">{gonderildi}</p> : null}
              </div>
            ) : null,
          )}
          {satir(
            "gunsonu",
            durum("gunsonu") === "bekliyor" ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => router.refresh()} className="mt-2 max-sm:w-full">
                <RefreshCw className="size-3.5" aria-hidden="true" /> Durumu yenile
              </Button>
            ) : null,
          )}
          {satir(
            "personel",
            sube ? (
              <ButtonLink href={konsolSubeYolu(sube.id)} size="sm" variant="ghost" className="mt-2 max-sm:w-full">
                Şube işlemleri&apos;nde ilk personel
              </ButtonLink>
            ) : null,
          )}
        </WizardPanel>

        <WizardPanel id="program" title="Kasa programı" active={adim === "program"} className="space-y-3">
          <AdimBasi baslik="Kasa programını AsilPOS yapın" aciklama="Bu adım geri alınmaz: eski kasa yeniden seçilemez." />
          {satir(
            "program",
            sube && durum("program") === "sirada" ? (
              <Button type="button" onClick={() => setSoru(true)} disabled={bekliyor} className="mt-3 max-sm:w-full">
                <ArrowRightLeft className="size-4" aria-hidden="true" /> Kasa programını AsilPOS yap
              </Button>
            ) : null,
          )}
          {sube?.canli && durum("program") !== "tamam" ? <Notice tone="warn" size="sm" title="Kasa bugün çalışıyor olabilir" text="Kasa programını gün kapalıyken değiştirin." /> : null}
        </WizardPanel>

        <WizardPanel id="gun" title="Geçiş günü" active={adim === "gun"} className="space-y-3">
          <AdimBasi baslik="Geçiş gününü seçin" aciklama="O günden itibaren şubenin gün sonu AsilPOS'tan sayılır; önceki günler deneme kalır." />
          {satir("gecisGunu")}
          {sube?.gecis ? (
            <div className="rounded-card bg-surface p-4 ring-1 ring-line" onKeyDown={enterIleriGitmesin}>
              <AsilposSwitchDayForm
                key={sube.id}
                onDirty={setGunTaslagi}
                branchId={sube.id}
                effects={sube.gecis.effects}
                kaldirma={sube.gecis.kaldirma}
                value={sube.gecis.value}
                today={sube.gecis.today}
                min={sube.gecis.min}
                max={sube.gecis.max}
                linked={sube.gecis.linked}
              />
            </div>
          ) : sube && durum("program") === "tamam" ? (
            <Notice tone="warn" size="sm" title="Kasa anahtarı yok" text="Geçiş günü kasa bağlanınca seçilir. Kasa anahtarına Şube işlemleri'nde bakın." />
          ) : null}
        </WizardPanel>

        <WizardPanel id="menu" title="Menü ve eski kasa" active={adim === "menu"} className="space-y-3">
          <AdimBasi baslik="Menü ve eski kasa" aciklama="Biri elle, öbürü kendiliğinden. İkisi de geçiş gününü beklemez." />
          {satir(
            "menu",
            sube ? (
              <a
                href={`${panelSubeAdresi}/${encodeURIComponent(sube.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink underline underline-offset-2"
              >
                Asil yönetim panelinde aç <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : null,
          )}
          {satir("modpos")}
        </WizardPanel>

        <WizardPanel id="ozet" title="Özet" active={adim === "ozet"} className="space-y-3">
          <AdimBasi baslik={liste?.tamam ? `${sube?.name ?? "Şube"} AsilPOS'a geçti` : "Kontrol listesi"} aciklama="Bütün maddeler bir arada. Eksik madde Şube işlemleri'nden de tamamlanır." />
          {liste?.maddeler.map((m) => <KontrolSatiri key={m.id} durum={m.durum} baslik={m.baslik} metin={m.metin} />)}
          {sube ? (
            <ButtonLink href={konsolSubeYolu(sube.id)} variant="secondary" className="max-sm:w-full">
              Şube işlemleri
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
        confirmLabel="AsilPOS yap"
        title={`${sube?.name ?? "Şube"}: kasa programı AsilPOS olsun mu?`}
        description="Geri alınmaz: eski kasa bu şube için yeniden seçilemez. Geçiş gününe dek gelen günler deneme sayılır."
      />
    </>
  );
}
