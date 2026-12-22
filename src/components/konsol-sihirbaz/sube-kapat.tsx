"use client";

import { CircleCheck, Power } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel, type WizardStep } from "@/components/ui/wizard";
import type { KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import type { BranchRow } from "@/lib/branches";
import { adOnayiTutar, izinliAdim, kapatmaDurumu } from "@/lib/konsol-sihirbazlari";
import { kapananSubeUyarisi } from "@/lib/yonetici-kapsami";
import { konsolSubeYolu, YONETIM_YOLU } from "@/lib/yonetim-host";
import type { ActionResult } from "@/server/actions/util";

import { AdimBasi, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Şubeyi kapat (docs/SUBE.md): şube → ne olacak (kasa, site ve online sipariş, müdür ve personel,
 * kayıtlar; eldeki veriden, src/lib/konsol-sihirbazlari.ts kapatmaDurumu) → adını yazarak onay. Var olan eylem:
 * updateBranch({ id, active: false }) (asıl yönetici, konsol oturumu: requireAnaAdmin("subeKapatma"); son açık şube,
 * sabit kayıt ve ayar bağı sunucuda yeniden denetlenir; bekleyen kurulum bağlantıları iptal olur). Kapatma geri alınır:
 * Şube işlemleri'nde "Şubeyi yeniden aç".
 */

export type KapatmaAction = (input: { id: string; active: boolean }) => Promise<ActionResult<unknown>>;

const ADIMLAR: readonly WizardStep[] = [
  { id: "sube", title: "Şube" },
  { id: "sonuc", title: "Ne olacak" },
  { id: "onay", title: "Onay" },
];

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
  ayarBagi: Record<string, string | null>;
  updateAction: KapatmaAction;
}) {
  const router = useRouter();
  const wizard = useWizard(ADIMLAR);
  const acik = subeler.filter((b) => b.active);
  const [secili, setSecili] = useState<string | null>(null);
  const [ad, setAd] = useState("");
  const [bitti, setBitti] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const sube = subeler.find((b) => b.id === secili) ?? null;
  const yoneticiUyarisi = sube ? kapananSubeUyarisi(girisYapamayacaklar[sube.id] ?? []) : null;
  const d = sube
    ? kapatmaDurumu({
        sube,
        digerleri: subeler.filter((b) => b.id !== sube.id),
        kasa: sube.kind === "fiziksel" ? (durum[sube.id] ?? { durum: "yok" }) : null,
        canli: canli[sube.id] ?? false,
        hesaplar,
        ayarBagi: ayarBagi[sube.id] ?? null,
      })
    : null;
  const izinli = izinliAdim([sube !== null && !d?.engel, true]);

  function kapat() {
    if (!sube || d?.engel || !adOnayiTutar(ad, sube.name)) return;
    basla(async () => {
      const r = await updateAction({ id: sube.id, active: false });
      if (!r.ok) return void toast.error(r.error);
      setBitti(sube.name);
      toast.success(`${sube.name} kapatıldı`);
      router.refresh();
    });
  }

  if (bitti) {
    return (
      <div className="rounded-card bg-panel p-6 ring-1 ring-card-line">
        <CircleCheck className="size-6 text-good" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold tracking-tight text-ink">{bitti} kapatıldı</h2>
        <p className="mt-1 max-w-[62ch] text-sm leading-6 text-ink-mute">Kayıtları duruyor. Yeniden açmak için Şube işlemleri&apos;nde &ldquo;Şubeyi yeniden aç&rdquo;.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <ButtonLink href={YONETIM_YOLU} variant="primary" className="max-sm:w-full">
            Genel durum
          </ButtonLink>
          {secili ? (
            <ButtonLink href={konsolSubeYolu(secili)} variant="secondary" className="max-sm:w-full">
              Şube işlemleri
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
      adimlar={ADIMLAR}
      izinli={izinli}
      onIleri={wizard.next}
      onBitir={kapat}
      kilitli={bekliyor}
      ileriNotu={adim === "sube" ? (d?.engel ?? "Bir şube seçin") : null}
      son={
        <Button type="submit" variant="danger" disabled={bekliyor || !tutar || !!d?.engel} className="max-sm:h-11 max-sm:flex-1">
          <Power className="size-4" aria-hidden="true" />
          {bekliyor ? "Kapatılıyor…" : "Şubeyi kapat"}
        </Button>
      }
    >
      <WizardPanel id="sube" title="Şube" active={adim === "sube"} className="space-y-4">
        <AdimBasi baslik="Hangi şube kapanacak?" aciklama="Kapatılamayan şubenin nedeni kartın altında yazar." />
        {acik.length ? (
          <SecimKartlari
            name="sk-sube"
            etiket="Şube"
            secili={secili}
            onSec={(id) => {
              setSecili(id);
              setAd("");
            }}
            secenekler={acik.map((b) => {
              const e = kapatmaDurumu({
                sube: b,
                digerleri: subeler.filter((x) => x.id !== b.id),
                kasa: null,
                canli: false,
                hesaplar: [],
                ayarBagi: ayarBagi[b.id] ?? null,
              }).engel;
              return { id: b.id, baslik: b.name, alt: b.kind === "fiziksel" ? "Fiziksel şube" : "Online kanal", kapali: e };
            })}
          />
        ) : (
          <Notice tone="neutral" size="sm" title="Açık şube yok" text="Kapatılacak bir şube kalmadı; Genel durum'a dönün." />
        )}
      </WizardPanel>

      <WizardPanel id="sonuc" title="Ne olacak" active={adim === "sonuc"} className="space-y-3">
        <AdimBasi baslik={sube ? `${sube.name} kapanınca` : "Kapanınca"} aciklama="Bugünkü kayıtlardan çıkan sonuçlar. Okuyup ileri geçin." />
        {d?.sonuclar.map((s) => <Notice key={s.tur} tone={s.ton} size="sm" title={s.baslik} text={s.metin} />)}
        {yoneticiUyarisi ? <Notice tone="warn" size="sm" title={yoneticiUyarisi} /> : null}
      </WizardPanel>

      <WizardPanel id="onay" title="Onay" active={adim === "onay"} className="space-y-4">
        <AdimBasi baslik="Adını yazarak onaylayın" aciklama="Kapatma geri alınır: şube Şube işlemleri'nden yeniden açılır." />
        {sube ? (
          <Field label={`Şubenin adı: ${sube.name}`} htmlFor="sk-ad" hint={ad && !tutar ? "Ad şubenin adıyla aynı değil" : undefined}>
            <Input id="sk-ad" value={ad} autoComplete="off" onChange={(e) => setAd(e.target.value)} />
          </Field>
        ) : null}
        {sube && canli[sube.id] ? <Notice tone="bad" size="sm" title="Kasa bugün çalışıyor olabilir" text="Kasada günü kapattıktan sonra kapatın." /> : null}
      </WizardPanel>
    </SihirbazCercevesi>
  );
}
