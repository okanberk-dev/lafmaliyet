"use client";

import { CircleCheck, Power } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel } from "@/components/ui/wizard";
import type { KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import type { BranchRow } from "@/lib/branches";
import { adOnayiTutar, izinliAdim, kapatmaDurumu } from "@/lib/konsol-sihirbazlari";
import { kapananSubeUyarisi } from "@/lib/yonetici-kapsami";
import { konsolSubeYolu, YONETIM_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import type { ActionResult } from "@/server/actions/util";

import { sihirbazMetin } from "./metin";
import { AdimBasi, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Şubeyi kapat (docs/SUBE.md): şube → ne olacak (kasa, site ve online sipariş, müdür ve personel,
 * kayıtlar; eldeki veriden, src/lib/konsol-sihirbazlari.ts kapatmaDurumu) → adını yazarak onay. Var olan eylem:
 * updateBranch({ id, active: false }) (asıl yönetici, konsol oturumu: requireAnaAdmin("subeKapatma"); son açık şube,
 * sabit kayıt ve ayar bağı sunucuda yeniden denetlenir; bekleyen kurulum bağlantıları iptal olur). Kapatma geri alınır:
 * Şube işlemleri'nde "Şubeyi yeniden aç". Metinler okuyanın dilinde (metin.ts; docs/DIL.md).
 */

export type KapatmaAction = (input: { id: string; active: boolean }) => Promise<ActionResult<unknown>>;

const ADIMLAR = ["sube", "sonuc", "onay"] as const;

export function SubeKapatSihirbazi({
  subeler,
  durum,
  canli,
  hesaplar,
  girisYapamayacaklar,
  ayarBagi,
  updateAction,
}: {
  /** Bütün şubeler (açık olanlar seçilir; son açık şube kuralı için hepsi) */
  subeler: BranchRow[];
  durum: Record<string, KasaDurumu>;
  canli: Record<string, boolean>;
  hesaplar: { role: string; active: boolean; branchId: string | null }[];
  /** Şube kapanınca açık şubesi kalmayan (şubelerle sınırlı) yöneticilerin adları, şubeye göre */
  girisYapamayacaklar: Record<string, string[]>;
  /** Kapatmayı engelleyen ayar bağı (branchSettingsCloseError), okuyanın dilinde */
  ayarBagi: Record<string, string | null>;
  updateAction: KapatmaAction;
}) {
  const router = useRouter();
  const dil = useDil();
  const { ortak, kapat: m } = useMetin(sihirbazMetin);
  const adimlar = ADIMLAR.map((id) => ({ id, title: m.adim[id] }));
  const wizard = useWizard(adimlar);
  const acik = subeler.filter((b) => b.active);
  const [secili, setSecili] = useState<string | null>(null);
  const [ad, setAd] = useState("");
  const [bitti, setBitti] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const sube = subeler.find((b) => b.id === secili) ?? null;
  const yoneticiUyarisi = sube ? kapananSubeUyarisi(girisYapamayacaklar[sube.id] ?? [], dil) : null;
  const d = sube
    ? kapatmaDurumu(
        {
          sube,
          digerleri: subeler.filter((b) => b.id !== sube.id),
          kasa: sube.kind === "fiziksel" ? (durum[sube.id] ?? { durum: "yok" }) : null,
          canli: canli[sube.id] ?? false,
          hesaplar,
          ayarBagi: ayarBagi[sube.id] ?? null,
        },
        dil,
      )
    : null;
  const izinli = izinliAdim([sube !== null && !d?.engel, true]);

  function kapat() {
    if (!sube || d?.engel || !adOnayiTutar(ad, sube.name)) return;
    basla(async () => {
      const r = await updateAction({ id: sube.id, active: false });
      if (!r.ok) return void toast.error(r.error);
      setBitti(sube.name);
      toast.success(m.kapatildi(sube.name));
      router.refresh();
    });
  }

  if (bitti) {
    return (
      <div className="rounded-card bg-panel p-6 ring-1 ring-card-line">
        <CircleCheck className="size-6 text-good" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold tracking-tight text-ink">{m.kapatildi(bitti)}</h2>
        <p className="mt-1 max-w-[62ch] text-sm leading-6 text-ink-mute">{m.kapandiMetin}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <ButtonLink href={YONETIM_YOLU} variant="primary" className="max-sm:w-full">
            {konsolMetin(dil).sekme.genel.ad}
          </ButtonLink>
          {secili ? (
            <ButtonLink href={konsolSubeYolu(secili)} variant="secondary" className="max-sm:w-full">
              {ortak.subeIslemleri}
            </ButtonLink>
          ) : null}
        </div>
      </div>
    );
  }

  const adim = wizard.step.id;
  const tutar = sube ? adOnayiTutar(ad, sube.name) : false;

  return (
    <SihirbazCercevesi
      wizard={wizard}
      adimlar={adimlar}
      izinli={izinli}
      onIleri={wizard.next}
      onBitir={kapat}
      kilitli={bekliyor}
      ileriNotu={adim === "sube" ? (d?.engel ?? ortak.subeSecin) : null}
      son={
        <Button type="submit" variant="danger" disabled={bekliyor || !tutar || !!d?.engel} className="max-sm:h-11 max-sm:flex-1">
          <Power className="size-4" aria-hidden="true" />
          {bekliyor ? m.kapatiliyor : m.kapat}
        </Button>
      }
    >
      <WizardPanel id="sube" title={m.adim.sube} active={adim === "sube"} className="space-y-4">
        <AdimBasi baslik={m.hangi.baslik} aciklama={m.hangi.aciklama} />
        {acik.length ? (
          <SecimKartlari
            name="sk-sube"
            etiket={ortak.sube}
            secili={secili}
            onSec={(id) => {
              setSecili(id);
              setAd("");
            }}
            secenekler={acik.map((b) => {
              const e = kapatmaDurumu(
                {
                  sube: b,
                  digerleri: subeler.filter((x) => x.id !== b.id),
                  kasa: null,
                  canli: false,
                  hesaplar: [],
                  ayarBagi: ayarBagi[b.id] ?? null,
                },
                dil,
              ).engel;
              return { id: b.id, baslik: b.name, alt: m.tur[b.kind], kapali: e };
            })}
          />
        ) : (
          <Notice tone="neutral" size="sm" title={m.acikYok.baslik} text={m.acikYok.metin} />
        )}
      </WizardPanel>

      <WizardPanel id="sonuc" title={m.adim.sonuc} active={adim === "sonuc"} className="space-y-3">
        <AdimBasi baslik={m.sonuc.baslik(sube?.name ?? null)} aciklama={m.sonuc.aciklama} />
        {d?.sonuclar.map((s) => <Notice key={s.tur} tone={s.ton} size="sm" title={s.baslik} text={s.metin} />)}
        {yoneticiUyarisi ? <Notice tone="warn" size="sm" title={yoneticiUyarisi} /> : null}
      </WizardPanel>

      <WizardPanel id="onay" title={m.adim.onay} active={adim === "onay"} className="space-y-4">
        <AdimBasi baslik={m.onay.baslik} aciklama={m.onay.aciklama} />
        {sube ? (
          <Field label={m.onay.ad(sube.name)} htmlFor="sk-ad" hint={ad && !tutar ? m.onay.adTutmuyor : undefined}>
            <Input id="sk-ad" value={ad} autoComplete="off" onChange={(e) => setAd(e.target.value)} />
          </Field>
        ) : null}
        {sube && canli[sube.id] ? <Notice tone="bad" size="sm" title={ortak.calisiyorOlabilir} text={m.onay.onceGun} /> : null}
      </WizardPanel>
    </SihirbazCercevesi>
  );
}
