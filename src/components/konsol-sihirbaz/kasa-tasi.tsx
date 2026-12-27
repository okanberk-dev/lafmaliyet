"use client";

import { Copy, MonitorDown, RefreshCw, Send, Unlink, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import type { InstallAction, ReleaseAction, SerbestBilgisi } from "@/components/sube-ekleme/sube-ekleme-client";
import { UzaktanAnahtariNotu } from "@/components/sube-islemleri/uzaktan-anahtari";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import { useWizard, WizardPanel } from "@/components/ui/wizard";
import { canliBaslik } from "@/lib/asilpos/kasa-acilis";
import { gunMetni, kasaDurumMetni, YENI_KURULUM_ONEKI, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { dayMonthYearTR } from "@/lib/asilpos/switch";
import { epostaGecerli } from "@/lib/branches";
import { adOnayiTutar, izinliAdim, tasimaKasaDurumu, type Birakma } from "@/lib/konsol-sihirbazlari";
import { isStepUpError } from "@/lib/step-up";
import { KONSOL_LISANS_YOLU, konsolSubeYolu } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import type { KurulumSonucu } from "@/server/actions/branches";

import { sihirbazMetin } from "./metin";
import { AdimBasi, BilgiListesi, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Kasayı yeni bilgisayara taşı (docs/ASILPOS.md › Kasa açılışı, › Kasayı serbest bırak): şube →
 * ne olacak → eski kasayı durdur → yeni bilgisayara kurulum bağlantısı → yeni bilgisayarda → bağlantı durumu. Var olan
 * eylemler: releaseBranchTill (asıl yönetici, konsol oturumu, şubenin adı ve kendi parolanız; requireStepUp) ve
 * sendBranchInstall (asıl yönetici; kurulu kasa varken sunucu onay ister, confirmReplace). Güvenli sıra: eski
 * bilgisayarda gün kapatılır, sonra eski kasa serbest bırakılır (anahtarı yenilenir, panele yazamaz), sonra yeni
 * kurulum bağlantısı gider; iki kasa aynı anda şubenin anahtarını taşımaz. Kasası kurulu olmayan şubede durdurma adımı
 * geçilir. Metinler okuyanın dilinde (metin.ts; docs/DIL.md).
 */

export interface KasaBaglantisi {
  online: boolean;
  lastSeen: number | null;
  surum: string | null;
}

export interface TasimaSubesi {
  id: string;
  name: string;
}

const ADIMLAR = ["sube", "ne", "eski", "yeni", "kurulum", "durum"] as const;

export function KasaTasiSihirbazi({
  subeler,
  durum,
  emails,
  serbest,
  baglanti,
  uzaktanHatasi,
  girisHesabi,
  releaseAction,
  installAction,
}: {
  subeler: TasimaSubesi[];
  durum: Record<string, KasaDurumu>;
  emails: Record<string, string | null>;
  serbest: Record<string, SerbestBilgisi>;
  /** Şubenin güncel kasası AsilPOS Uzaktan'a göre; Uzaktan'a ulaşılamadıysa boş */
  baglanti: Record<string, KasaBaglantisi>;
  /** Uzaktan'a ulaşılamadıysa nedeni, okuyanın dilinde */
  uzaktanHatasi: string | null;
  girisHesabi: string;
  releaseAction: ReleaseAction;
  installAction: InstallAction;
}) {
  const router = useRouter();
  const dil = useDil();
  const bicim = useBicim();
  const { ortak, tasi: m } = useMetin(sihirbazMetin);
  const adimlar = ADIMLAR.map((id) => ({ id, title: m.adim[id] }));
  const wizard = useWizard(adimlar);
  const [secili, setSecili] = useState<string | null>(subeler.length === 1 ? subeler[0]!.id : null);
  const [anlasildi, setAnlasildi] = useState(false);
  /** Bu oturumda serbest bırakılan kasa (şube, bırakmadan önceki kaydın anı, etkisi görüldü mü): src/lib/konsol-sihirbazlari.ts tasimaKasaDurumu */
  const [birakma, setBirakma] = useState<(Birakma & { subeId: string }) | null>(null);
  const [ad, setAd] = useState("");
  const [parola, setParola] = useState("");
  const [parolaHatasi, setParolaHatasi] = useState<string | null>(null);
  const [eposta, setEposta] = useState<string | null>(null);
  const [onay, setOnay] = useState<string | null>(null);
  const [sonuc, setSonuc] = useState<KurulumSonucu | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const sube = subeler.find((b) => b.id === secili) ?? null;
  const sunucu: KasaDurumu = (sube && durum[sube.id]) || { durum: "yok" };
  const bu = birakma && birakma.subeId === sube?.id ? birakma : null;
  const { gorunen: d, yeniKasa, etkiGoruldu } = tasimaKasaDurumu(sunucu, bu);
  // Yenilenen veri bırakmanın etkisini gösterdi: maske kalkar, bundan sonra kurulu görünen kasa yeni kasadır
  if (bu && etkiGoruldu && !bu.etkiGoruldu) setBirakma({ ...bu, etkiGoruldu: true });
  const birakildi = bu !== null;
  const kurulu = d.durum === "kurulu" && !yeniKasa;
  const bilgi = (sube && serbest[sube.id]) || { canli: false, anahtarOrtamda: false };
  const adres = eposta ?? (sube ? (emails[sube.id] ?? "") : "");
  const adresHatasi = !adres.trim() ? m.yeni.epostaYazin : !epostaGecerli(adres) ? m.yeni.epostaGecersiz : null;
  const izinli = izinliAdim([sube !== null, anlasildi, !kurulu, sonuc !== null || d.durum === "bekliyor" || yeniKasa, true]);

  function subeSec(id: string) {
    if (id === secili) return;
    setSecili(id);
    setAnlasildi(false);
    setAd("");
    setParola("");
    setParolaHatasi(null);
    setEposta(null);
    setSonuc(null);
  }

  function durdur() {
    if (!sube || !adOnayiTutar(ad, sube.name) || !parola) return;
    setParolaHatasi(null);
    const password = parola;
    basla(async () => {
      const r = await releaseAction({ id: sube.id, ad }, { password });
      if (!r.ok) {
        if (isStepUpError(r.error)) return void setParolaHatasi(r.error);
        return void toast.error(r.error);
      }
      setParola("");
      setBirakma({ subeId: sube.id, kuruldu: sunucu.durum === "kurulu" ? (sunucu.kuruldu ?? null) : null, etkiGoruldu: false });
      toast.success(m.eski.durduruldu(sube.name), { description: m.eski.simdiGonderin });
      router.refresh();
    });
  }

  function gonder(confirmReplace = false) {
    if (!sube || adresHatasi) return;
    basla(async () => {
      const r = await installAction({ id: sube.id, email: adres.trim(), ...(confirmReplace ? { confirmReplace: true } : {}) });
      if (!r.ok) {
        // Arada bu şubeye bir kasa bağlandı: sunucu onay ister (yeni kurulum eskisinin yerine geçer)
        if (!confirmReplace && r.error.startsWith(YENI_KURULUM_ONEKI)) return void setOnay(r.error.slice(YENI_KURULUM_ONEKI.length).trim());
        return void toast.error(r.error);
      }
      setOnay(null);
      setSonuc(r.data);
      toast.success(r.data.mailError ? m.yeni.hazir : m.yeni.gitti(r.data.email));
      router.refresh();
    });
  }

  const adim = wizard.step.id;
  const ileriNotu = adim === "sube" ? ortak.subeSecin : adim === "ne" || adim === "eski" || adim === "yeni" ? m.not[adim] : null;
  const b = sube ? baglanti[sube.id] : undefined;
  const durdurmaNotu = yeniKasa ? m.eski.yeniBaglandi : birakildi ? m.eski.birakildi : m.eski.kasaYok;

  return (
    <>
      <SihirbazCercevesi wizard={wizard} adimlar={adimlar} izinli={izinli} onIleri={wizard.next} kilitli={bekliyor} ileriNotu={ileriNotu}>
        <WizardPanel id="sube" title={m.adim.sube} active={adim === "sube"} className="space-y-4">
          <AdimBasi baslik={m.hangi.baslik} aciklama={m.hangi.aciklama} />
          {subeler.length ? (
            <SecimKartlari
              name="kt-sube"
              etiket={ortak.sube}
              secili={secili}
              onSec={subeSec}
              secenekler={subeler.map((s) => ({ id: s.id, baslik: s.name, alt: kasaDurumMetni(durum[s.id] ?? { durum: "yok" }, dil) }))}
            />
          ) : (
            <Notice tone="neutral" size="sm" title={m.subeYok.baslik} text={m.subeYok.metin} />
          )}
        </WizardPanel>

        <WizardPanel id="ne" title={m.adim.ne} active={adim === "ne"} className="space-y-4">
          <AdimBasi baslik={m.ne.baslik} aciklama={m.ne.aciklama} />
          {bilgi.canli && sube ? <Notice tone="bad" size="sm" title={canliBaslik(sube.name, dil)} text={m.ne.canli} /> : null}
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-ink-soft">
            <li>
              {m.ne.gunuKapatin} {d.durum === "kurulu" ? m.ne.sonGun(d.sonGun ? dayMonthYearTR(d.sonGun, dil) : null) : null}
            </li>
            <li>{m.ne.eskiDurur}</li>
            <li>{m.ne.yeniKurulur}</li>
            <li>{m.ne.kayitlar}</li>
          </ol>
          {bilgi.anahtarOrtamda ? (
            <Notice tone="warn" size="sm" title={m.ne.ortamdaBaslik} text={m.ne.ortamdaMetin} />
          ) : null}
          <Checkbox label={m.ne.anlasildi} checked={anlasildi} onChange={(e) => setAnlasildi(e.target.checked)} />
        </WizardPanel>

        <WizardPanel id="eski" title={m.adim.eski} active={adim === "eski"} className="space-y-4">
          <AdimBasi baslik={m.eski.baslik} aciklama={m.eski.aciklama} />
          {sube && kurulu ? (
            <div className="space-y-4 rounded-card bg-surface p-4 ring-1 ring-line">
              <p className="text-[13px] text-ink-mute">{kasaDurumMetni(d, dil)}</p>
              <Field label={m.eski.ad(sube.name)} htmlFor="kt-ad">
                <Input id="kt-ad" value={ad} autoComplete="off" onChange={(e) => setAd(e.target.value)} />
              </Field>
              <Field label={m.eski.parola} htmlFor="kt-parola" error={parolaHatasi}>
                <PasswordInput
                  id="kt-parola"
                  autoComplete="current-password"
                  value={parola}
                  onChange={(e) => setParola(e.target.value)}
                  aria-invalid={parolaHatasi ? true : undefined}
                  className="h-11 pointer-coarse:h-11"
                />
              </Field>
              <Button type="button" variant="danger" onClick={durdur} disabled={bekliyor || !adOnayiTutar(ad, sube.name) || !parola} className="max-sm:w-full">
                <Unlink className="size-4" aria-hidden="true" />
                {bekliyor ? m.eski.bekleyin : m.eski.durdur}
              </Button>
            </div>
          ) : (
            <Notice tone="good" size="sm" title={durdurmaNotu.baslik} text={durdurmaNotu.metin} />
          )}
        </WizardPanel>

        <WizardPanel id="yeni" title={m.adim.yeni} active={adim === "yeni"} className="space-y-4">
          <AdimBasi baslik={m.yeni.baslik} aciklama={m.yeni.aciklama} />
          {d.durum === "bekliyor" && !sonuc ? (
            <Notice tone="neutral" size="sm" title={m.yeni.bekleyen(gunMetni(d.sonGecerlilik, dil))} text={m.yeni.bekleyenMetin} />
          ) : null}
          <Field label={ortak.subeEpostasi} htmlFor="kt-eposta" error={adres.trim() ? adresHatasi : null} hint={m.yeni.epostaIpucu}>
            <Input id="kt-eposta" type="email" inputMode="email" autoComplete="off" value={adres} onChange={(e) => setEposta(e.target.value)} />
          </Field>
          <Button type="button" variant={sonuc ? "secondary" : "primary"} onClick={() => gonder()} disabled={bekliyor || !!adresHatasi} className="max-sm:w-full">
            <Send className="size-4" aria-hidden="true" />
            {bekliyor ? m.yeni.gonderiliyor : sonuc ? m.yeni.yenidenGonder : m.yeni.gonder}
          </Button>
          {sonuc ? <SonucKutusu sonuc={sonuc} /> : null}
        </WizardPanel>

        <WizardPanel id="kurulum" title={m.adim.kurulum} active={adim === "kurulum"} className="space-y-4">
          <AdimBasi baslik={m.kurulum.baslik} aciklama={m.kurulum.aciklama} />
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-ink-soft">
            <li>{m.kurulum.indir}</li>
            <li>{m.kurulum.calistir}</li>
            <li>{m.kurulum.geriYukle}</li>
            <li>{m.kurulum.giris(girisHesabi)}</li>
          </ol>
          <Notice tone="neutral" size="sm" title={m.kurulum.personelBaslik} text={m.kurulum.personelMetin} />
        </WizardPanel>

        <WizardPanel id="durum" title={m.adim.durum} active={adim === "durum"} className="space-y-4">
          <AdimBasi baslik={m.durum.baslik} aciklama={m.durum.aciklama} />
          {sube ? (
            <BilgiListesi
              satirlar={[
                [ortak.sube, sube.name],
                [m.durum.kasa, yeniKasa ? m.durum.yeniKasa(kasaDurumMetni(d, dil)) : kasaDurumMetni(d, dil)],
                [
                  m.durum.uzaktan,
                  b ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {b.online ? (
                        <Badge tone="green">
                          <Wifi className="size-3.5" aria-hidden="true" /> {ortak.cevrimici}
                        </Badge>
                      ) : (
                        <Badge tone="gray">
                          <WifiOff className="size-3.5" aria-hidden="true" /> {ortak.cevrimdisi}
                        </Badge>
                      )}
                      <span className="font-normal text-ink-mute">
                        {m.durum.surum(b.surum || null)}
                        {b.lastSeen ? ` · ${m.durum.sonGorulme(bicim.tarihSaat(new Date(b.lastSeen)))}` : ""}
                      </span>
                    </span>
                  ) : uzaktanHatasi ? (
                    m.durum.alinamadi(uzaktanHatasi)
                  ) : (
                    m.durum.kayitYok
                  ),
                ],
              ]}
            />
          ) : null}
          <p className="text-[13px] text-ink-mute">
            {m.durum.eskiKurulum.on}{" "}
            <Link href={KONSOL_LISANS_YOLU} className="font-medium text-accent-ink underline underline-offset-2">
              {konsolMetin(dil).sekme.lisans.ad}
            </Link>
            {m.durum.eskiKurulum.son}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => router.refresh()} className="max-sm:w-full">
              <RefreshCw className="size-4" aria-hidden="true" /> {ortak.durumuYenile}
            </Button>
            {sube ? (
              <ButtonLink href={konsolSubeYolu(sube.id)} variant="secondary" className="max-sm:w-full">
                <MonitorDown className="size-4" aria-hidden="true" /> {ortak.subeIslemleri}
              </ButtonLink>
            ) : null}
          </div>
        </WizardPanel>
      </SihirbazCercevesi>

      <ConfirmDialog
        open={onay !== null}
        onClose={() => setOnay(null)}
        onConfirm={() => gonder(true)}
        pending={bekliyor}
        title={m.pencere.baslik(sube?.name ?? ortak.sube)}
        description={onay ?? ""}
        confirmLabel={m.pencere.kur}
        tone="primary"
      />
    </>
  );
}

/** Gönderilen bağlantı: e-postanın gidip gitmediği, bağlantı ve son geçerliliği, kopyala */
function SonucKutusu({ sonuc }: { sonuc: KurulumSonucu }) {
  const dil = useDil();
  const m = useMetin(sihirbazMetin).tasi.sonuc;
  return (
    <div className="space-y-3">
      {sonuc.mailError ? (
        <Notice tone="warn" size="sm" title={m.gitmedi} text={m.neden(sonuc.mailError)} />
      ) : (
        <Notice tone="good" size="sm" title={m.gitti(sonuc.email)} text={m.gecerlilik(gunMetni(sonuc.expiresAt, dil))} />
      )}
      <UzaktanAnahtariNotu uzaktan={sonuc.uzaktan} ekran="kurulum" />
      <code className="block rounded-lg bg-sunken p-3 text-[12px] break-all text-ink">{sonuc.link}</code>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="max-sm:w-full"
        onClick={() => {
          void navigator.clipboard?.writeText(sonuc.link).then(
            () => toast.success(m.kopyalandi),
            () => toast.error(m.kopyalanamadi),
          );
        }}
      >
        <Copy className="size-4" aria-hidden="true" /> {m.kopyala}
      </Button>
    </div>
  );
}
