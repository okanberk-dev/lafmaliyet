"use client";

import { ArrowLeft, ArrowRight, Building2, Check, Coffee, Globe2, Handshake, Lamp, Pencil, Shirt, ShoppingBasket, Store, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { PersonelDili } from "@/components/dil/personel-dili";
import { KurulumSonucDialog } from "@/components/sube-ekleme/sube-ekleme-client";
import { OzellikAdi, OzellikGrubuBolumu } from "@/components/sube-sihirbazi/ozellik-gruplari";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, NumberInput, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleRow } from "@/components/ui/toggle-row";
import { isNextSubmit, useWizard, WizardLayout, WizardPanel, WizardSummary, type WizardStep } from "@/components/ui/wizard";
import { ILK_PERSONEL_ROLLERI, type IlkPersonelRolu } from "@/lib/asilpos/kasa-acilis";
import type { Dil } from "@/lib/dil";
import { featureListFor, type BranchFeatureInfo } from "@/lib/branch-features";
import { BRANCH_ID_MAX, BRANCH_NAME_MAX, BRANCH_POS_SOURCE_LABEL, suggestBranchId, type BranchRow } from "@/lib/branches";
import {
  adimHatalari,
  ALAN,
  BOS_TASLAK,
  doluPersonel,
  ilkHata,
  kimlikGerekli,
  ozellikDegis,
  ozellikSirada,
  PARA_BIRIMI_ADI,
  personelEtiketi,
  SIHIRBAZ_ADIMLARI,
  sihirbazGirdisi,
  sunucuHatasiAlani,
  taslakTipi,
  TIP_KARTLARI,
  tipKarti,
  tipSec,
  ulkeSec,
  varsayilanOzellikler,
  zorunluSayac,
  type AdimKimligi,
  type AlanAdi,
  type Hatalar,
  type SubeGirdisi,
  type Taslak,
  type TipSecimi,
} from "@/lib/sube-sihirbazi";
import {
  ozellikBilgisi,
  ozellikGruplari,
  SAHIPLIK_ADI,
  subeAcilabilir,
  SUBE_DILI_ADI,
  SUBE_DILLERI,
  ULKE_KODLARI,
  ULKE_YAKINDA_NEDENI,
  ulkeOf,
  YAKINDA,
  type Sahiplik,
  type SubeDili,
  type Ulke,
} from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { KONSOL_SUBELER_YOLU } from "@/lib/yonetim-host";
import type { KurulumSonucu } from "@/server/actions/branches";
import type { ActionResult } from "@/server/actions/util";

/*
 * Şube açma sihirbazı (KP-42; docs/SUBE.md › Şube ekleme): Yönetim konsolu › Şubeler ve kasalar › Yeni şube
 * (/yonetim/yeni-sube). Yedi adım, her adımda tek karar; sağda canlı özet (telefonda formun altında katlı). Taslak yalnız
 * istemcide (sunucu taslağı yok): adımlar tek formun parçaları, geri gidince yazılanlar kalır. Son adımda tek
 * createBranch (bugünkü kısa formun eylemi; şube, özellikler, kimlik, ilk personel ve kurulum e-postası); sonuç bugünkü
 * kurulum sonucu penceresiyle. Kurallar saf dosyada (src/lib/sube-sihirbazi.ts), sunucu aynısını denetler.
 */

export type SihirbazCreateAction = (input: SubeGirdisi) => Promise<ActionResult<{ id: string; kurulum: KurulumSonucu | null }>>;

const ADIMLAR: readonly WizardStep[] = SIHIRBAZ_ADIMLARI;

const TIP_SIMGESI: Record<TipSecimi, LucideIcon> = { kafe: Coffee, ev_yasam: Lamp, market: ShoppingBasket, giyim: Shirt };
const ULKE_NOTU: Record<Ulke, string> = { TR: "Fiyatlar KDV dahil; kuruş gösterilir.", KE: "Fiyatlar KDV dahil; kuruş gösterilmez." };
const SAHIPLIK_ACIKLAMA: Record<Sahiplik, string> = {
  kendi: "Şubeyi siz işletirsiniz.",
  franchise: "Şubeyi başka biri işletir; kayıtları bu panelde durur.",
};

export function SubeSihirbazi({ rows, girisHesabi, createAction }: { rows: BranchRow[]; girisHesabi: string; createAction: SihirbazCreateAction }) {
  const router = useRouter();
  const wizard = useWizard(ADIMLAR);
  const [t, setT] = useState<Taslak>(BOS_TASLAK);
  const [hatalar, setHatalar] = useState<Hatalar>({});
  const [sonuc, setSonuc] = useState<{ id: string; kurulum: KurulumSonucu } | null>(null);
  const [acildi, setAcildi] = useState(false);
  const [bekliyor, basla] = useActionTransition();
  // Çift gönderim: ilk istek bitmeden ikincisi gitmez (geçişin bekleme bayrağı bir çizim geç gelir)
  const gonderiyor = useRef(false);
  const kilitli = bekliyor || acildi;

  const adim = wizard.step.id as AdimKimligi;
  const tip = taslakTipi(t);
  const kart = tipKarti(t.tip);
  const ulke = ulkeOf(t.ulke);
  const perakende = tip.businessType !== "kafe";
  const zorunlu = zorunluSayac(t);
  const ekip = doluPersonel(t);

  function guncelle(patch: Partial<Taslak> | ((o: Taslak) => Taslak)) {
    setT((o) => (typeof patch === "function" ? patch(o) : { ...o, ...patch }));
  }

  /** Alan değişince yalnız o alanın hatası kalkar (öteki alanların hatası yerinde) */
  function alan(a: AlanAdi, patch: Partial<Taslak>) {
    guncelle(patch);
    setHatalar((x) => {
      if (!x[a]) return x;
      const out = { ...x };
      delete out[a];
      return out;
    });
  }

  /** Adımın hatalarını gösterir; varsa ilk alana gider */
  function denetle(a: AdimKimligi): boolean {
    const h = adimHatalari(a, t, rows);
    setHatalar((x) => ({ ...temizle(x, a), ...h }));
    const ilk = (Object.keys(h) as AlanAdi[])[0];
    if (ilk) wizard.reveal(ALAN[ilk]);
    return !ilk;
  }

  function gonder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (kilitli) return;
    if (isNextSubmit(e)) {
      if (denetle(adim)) wizard.next();
      return;
    }
    // Az önce adım değişti: çift dokunuşun ikincisi bitirmeye düştü (gözden geçirmeyi görmeden şube açılmasın)
    if (wizard.settling()) return;
    const ilk = ilkHata(t, rows);
    if (ilk) {
      setHatalar(adimHatalari(ilk.adim, t, rows));
      wizard.reveal(ALAN[ilk.alan]);
      return;
    }
    if (gonderiyor.current) return;
    gonderiyor.current = true;
    const girdi = sihirbazGirdisi(t);
    basla(
      async () => {
        try {
          const r = await createAction(girdi);
          if (!r.ok) {
            const alan = sunucuHatasiAlani(r.error);
            if (alan) {
              setHatalar((x) => ({ ...x, [alan]: r.error }));
              wizard.reveal(ALAN[alan]);
            }
            toast.error(r.error);
            return;
          }
          setAcildi(true);
          toast.success(`${girdi.name} açıldı`);
          if (r.data.kurulum) setSonuc({ id: r.data.id, kurulum: r.data.kurulum });
          else router.push(KONSOL_SUBELER_YOLU);
        } finally {
          gonderiyor.current = false;
        }
      },
      { maybeSaved: true },
    );
  }

  const ozellikSayisi = t.ozellikler.length;
  const ozet = [
    { label: "Tip", value: kart ? (kart.ust ? `${kart.ust} › ${kart.ad}` : kart.ad) : "" },
    { label: "Ülke", value: ulke.ad.tr },
    { label: "Para birimi", value: ulke.paraBirimi },
    { label: "Dil", value: SUBE_DILI_ADI[t.dil].tr },
    { label: "Şube adı", value: t.name.trim() },
    { label: "Kimlik", value: t.id.trim() },
    { label: "Özellikler", value: kart ? `${ozellikSayisi} açık` : "" },
    { label: "Sahiplik", value: SAHIPLIK_ADI[t.sahiplik].tr },
    { label: "İlk personel", value: ekip.length ? `${ekip.length} kişi` : "Kasa sorar" },
  ];

  return (
    <>
      <form onSubmit={gonder} noValidate aria-busy={bekliyor || undefined} className="rounded-card bg-panel p-4 ring-1 ring-card-line sm:p-6">
        <WizardLayout wizard={wizard} steps={ADIMLAR} phoneCounter summary={
            <div className="sm:sticky sm:top-6">
              <WizardSummary rows={ozet} filled={zorunlu.dolu} total={zorunlu.toplam} />
            </div>
          }>
          <WizardPanel id="tip" title="Tip" active={adim === "tip"} className="space-y-4">
            <AdimBasi baslik="Ne tür bir şube açıyorsunuz?" aciklama="Tip, şubenin özelliklerini ve kasanın ekranlarını belirler. İlk satıştan sonra değişmez." />
            <fieldset>
              <legend className="sr-only">Şubenin tipi</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {TIP_KARTLARI.map((k, i) => (
                  <TipSecimKarti
                    key={k.id}
                    id={i === 0 ? ALAN.tip : undefined}
                    secili={t.tip === k.id}
                    kart={k}
                    onSec={() => {
                      guncelle((o) => tipSec(o, k.id));
                      setHatalar((x) => temizle(x, "tip"));
                    }}
                  />
                ))}
              </div>
            </fieldset>
            <HataSatiri hata={hatalar.tip} />
          </WizardPanel>

          <WizardPanel id="ulke" title="Ülke ve dil" active={adim === "ulke"} className="space-y-5">
            <AdimBasi baslik="Şube hangi ülkede?" aciklama="Para birimi ülkeden gelir. Kasadan çıkan fiş şubenin dilinde basılır; kasa ekranının dili cihazda ayrıca seçilir." />
            <fieldset>
              <legend className="mb-2 text-[13px] font-medium text-ink-soft">Ülke</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {ULKE_KODLARI.map((u) => {
                  // Para birimi açılabilir listede olmayan ülke görünür ama seçilemez (src/lib/sube-tipi.ts subeAcilabilir)
                  const acik = subeAcilabilir(u);
                  return (
                    <SecimKarti
                      key={u}
                      name="ss-ulke"
                      secili={t.ulke === u}
                      onSec={() => {
                        guncelle((o) => ulkeSec(o, u));
                        setHatalar((x) => temizle(x, "ulke"));
                      }}
                      simge={<Globe2 />}
                      baslik={ulkeOf(u).ad.tr}
                      aciklama={acik ? `${PARA_BIRIMI_ADI[ulkeOf(u).paraBirimi]}. ${ULKE_NOTU[u]}` : `${PARA_BIRIMI_ADI[ulkeOf(u).paraBirimi]}.`}
                      yakinda={acik ? undefined : { id: `ss-ulke-${u.toLowerCase()}-neden`, neden: ULKE_YAKINDA_NEDENI }}
                    />
                  );
                })}
              </div>
            </fieldset>
            <HataSatiri id={ALAN.ulke} hata={hatalar.ulke} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-ink-soft">Para birimi</span>
                <p className="flex min-h-10 items-center rounded-full bg-sunken px-4 text-sm text-ink" aria-live="polite">
                  {PARA_BIRIMI_ADI[ulke.paraBirimi]}
                </p>
                <span className="text-xs text-ink-mute">Ülkeden gelir; değiştirilmez.</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <span id="ss-dil-etiket" className="text-[13px] font-medium text-ink-soft">
                  Şubenin dili
                </span>
                <Segmented<SubeDili>
                  label="Şubenin dili"
                  stretch
                  value={t.dil}
                  onChange={(dil) => guncelle({ dil })}
                  options={SUBE_DILLERI.map((d) => ({ value: d, label: SUBE_DILI_ADI[d].tr }))}
                />
                <span className="text-xs text-ink-mute">Varsayılanı ülkeden: {SUBE_DILI_ADI[ulke.varsayilanDil].tr}.</span>
              </div>
            </div>
          </WizardPanel>

          <WizardPanel id="kimlik" title="Kimlik" active={adim === "kimlik"} className="space-y-5">
            <AdimBasi baslik="Şubenin adı ve fişi" aciklama="Kimlik adreste ve kayıtlarda geçer, sonradan değişmez. Fişin başında işletme adı ve fiş başlığı yazar." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Şube adı" htmlFor={ALAN.ad} error={hatalar.ad}>
                <Input
                  id={ALAN.ad}
                  value={t.name}
                  maxLength={BRANCH_NAME_MAX}
                  autoComplete="off"
                  aria-invalid={hatalar.ad ? true : undefined}
                  onChange={(e) => {
                    const name = e.target.value;
                    guncelle((o) => ({ ...o, name, id: !o.id || o.id === suggestBranchId(o.name) ? suggestBranchId(name) : o.id }));
                    setHatalar((x) => ({ ...x, ad: undefined, kimlik: undefined }));
                  }}
                />
              </Field>
              <Field label="Kimlik" htmlFor={ALAN.kimlik} error={hatalar.kimlik} hint="Küçük harf, rakam ve tire.">
                <Input
                  id={ALAN.kimlik}
                  value={t.id}
                  maxLength={BRANCH_ID_MAX}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoComplete="off"
                  aria-invalid={hatalar.kimlik ? true : undefined}
                  onChange={(e) => alan("kimlik", { id: e.target.value })}
                />
              </Field>
              <Field label="Açılış günü" htmlFor={ALAN.acilis} hint="Boş bırakılabilir.">
                <Input id={ALAN.acilis} type="date" value={t.openedOn} onChange={(e) => guncelle({ openedOn: e.target.value })} />
              </Field>
            </div>
            <fieldset className="space-y-4 rounded-card p-4 ring-1 ring-line">
              <legend className="px-1 text-sm font-medium text-ink">Fiş{kimlikGerekli(t) ? "" : " (isteğe bağlı)"}</legend>
              <p className="text-[13px] text-ink-soft">
                {kimlikGerekli(t)
                  ? "Bu şubede işletme adı ve fiş başlığı zorunlu: kasa fişe bunları basar."
                  : "Boş kalırsa kasa fişi bugünkü başlıkla basar. Sonradan Şube ayarları'ndan da yazılır."}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="İşletme adı" htmlFor={ALAN.isletme} error={hatalar.isletme}>
                  <Input id={ALAN.isletme} value={t.isletme} maxLength={60} autoComplete="organization" aria-invalid={hatalar.isletme ? true : undefined} onChange={(e) => alan("isletme", { isletme: e.target.value })} />
                </Field>
                <Field label="Adres" htmlFor={ALAN.adres} error={hatalar.adres}>
                  <Input id={ALAN.adres} value={t.adres} maxLength={200} autoComplete="off" onChange={(e) => alan("adres", { adres: e.target.value })} />
                </Field>
                <Field label="Fiş başlığı" htmlFor={ALAN.fisUst} error={hatalar.fisUst} hint="Fişin en üstünde; birkaç satır olabilir." className="sm:col-span-2">
                  <Textarea id={ALAN.fisUst} rows={2} value={t.fisUst} maxLength={300} aria-invalid={hatalar.fisUst ? true : undefined} onChange={(e) => alan("fisUst", { fisUst: e.target.value })} />
                </Field>
              </div>
            </fieldset>
          </WizardPanel>

          <WizardPanel id="ozellik" title="Özellikler" active={adim === "ozellik"} className="space-y-4">
            <AdimBasi
              baslik="Bu şubede neler açık olsun?"
              aciklama={kart ? `${kart.ad} şubesinin özellikleri; önerilenler açık geldi. Sonradan Şube ayarları'ndan da açılıp kapanır.` : "Önce şubenin tipini seçin."}
            />
            {kart ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-ink-mute" aria-live="polite">
                    {ozellikSayisi} özellik açık
                  </p>
                  <Button type="button" size="sm" variant="ghost" onClick={() => guncelle({ ozellikler: varsayilanOzellikler(t.tip, t.ulke) })}>
                    Önerilenlere dön
                  </Button>
                </div>
                <OzellikSecimi
                  liste={featureListFor(tip)}
                  secili={t.ozellikler}
                  onDegis={(id, on) => {
                    guncelle((o) => ozellikDegis(o, id, on));
                    setHatalar((x) => temizle(x, "ozellik"));
                  }}
                />
              </>
            ) : null}
            <HataSatiri id={ALAN.ozellik} hata={hatalar.ozellik} />
          </WizardPanel>

          <WizardPanel id="sahiplik" title="Sahiplik" active={adim === "sahiplik"} className="space-y-5">
            <AdimBasi baslik="Şubeyi kim işletiyor?" aciklama="Raporlar ve kasalar ikisinde de aynı çalışır; sahiplik yalnız kayıtta durur." />
            <fieldset>
              <legend className="sr-only">Sahiplik</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["kendi", "franchise"] as const).map((s) => (
                  <SecimKarti
                    key={s}
                    name="ss-sahiplik"
                    secili={t.sahiplik === s}
                    onSec={() => {
                      guncelle({ sahiplik: s });
                      setHatalar((x) => temizle(x, "sahiplik"));
                    }}
                    simge={s === "kendi" ? <Building2 /> : <Handshake />}
                    baslik={SAHIPLIK_ADI[s].tr}
                    aciklama={SAHIPLIK_ACIKLAMA[s]}
                  />
                ))}
              </div>
            </fieldset>
            {t.sahiplik === "franchise" ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Sahibin adı" htmlFor={ALAN.sahipAdi} error={hatalar.sahipAdi}>
                    <Input id={ALAN.sahipAdi} value={t.sahipAdi} maxLength={120} autoComplete="off" aria-invalid={hatalar.sahipAdi ? true : undefined} onChange={(e) => alan("sahipAdi", { sahipAdi: e.target.value })} />
                  </Field>
                  <Field label="Sahibin e-postası" htmlFor={ALAN.sahipEposta} error={hatalar.sahipEposta} hint="Boş bırakılabilir.">
                    <Input
                      id={ALAN.sahipEposta}
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      value={t.sahipEposta}
                      aria-invalid={hatalar.sahipEposta ? true : undefined}
                      onChange={(e) => alan("sahipEposta", { sahipEposta: e.target.value })}
                    />
                  </Field>
                </div>
                <Notice tone="neutral" size="sm" title="Sahibe davet gönderilmez" text="Panelde hesabı açılmaz; adı ve e-postası yalnız şubenin kaydında durur." />
              </div>
            ) : null}
          </WizardPanel>

          <WizardPanel id="kasa" title="Kasa ve personel" active={adim === "kasa"} className="space-y-5">
            <AdimBasi baslik="Kasa ve ilk personel" aciklama="E-posta yazılırsa kasa kurulum bağlantısı oraya gider. İlk personel boş kalırsa kasa PIN'leri kendisi sorar." />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-ink-soft">Kasa programı</span>
                <p className="flex min-h-10 items-center rounded-full bg-sunken px-4 text-sm text-ink">{BRANCH_POS_SOURCE_LABEL.asilpos}</p>
                <span className="text-xs text-ink-mute">Yeni şube AsilPOS ile açılır.</span>
              </div>
              <Field label="Banka POS oranı (%)" htmlFor={ALAN.oran} error={hatalar.oran} hint="Bankanın kart satışından kestiği oran; sonradan değişir.">
                <NumberInput id={ALAN.oran} value={t.posRate} aria-invalid={hatalar.oran ? true : undefined} onChange={(e) => alan("oran", { posRate: e.target.value })} />
              </Field>
              <Field
                label="Şubenin e-postası"
                htmlFor={ALAN.eposta}
                error={hatalar.eposta}
                hint="Şubenin panel hesabı bu adresle açılır, kurulum bağlantısı buraya gider. Boş bırakılabilir."
                className="sm:col-span-2"
              >
                <Input id={ALAN.eposta} type="email" inputMode="email" autoComplete="off" value={t.email} aria-invalid={hatalar.eposta ? true : undefined} onChange={(e) => alan("eposta", { email: e.target.value })} />
              </Field>
            </div>
            <fieldset className="space-y-3 rounded-card p-4 ring-1 ring-line">
              <legend className="px-1 text-sm font-medium text-ink">İlk personel (isteğe bağlı)</legend>
              <p className="text-[13px] text-ink-soft">
                Kasa bu şubeye bağlanınca hesaplar bu ad ve PIN&apos;lerle açılır. PIN&apos;ler panelde şifreli durur ve kasa aldığını onaylayınca silinir.
              </p>
              {ILK_PERSONEL_ROLLERI.map(({ rol }, i) => (
                <PersonelSatiri
                  key={rol}
                  rol={rol}
                  etiket={personelEtiketi(t.tip, rol)}
                  ilkId={i === 0 ? ALAN.personel : undefined}
                  satir={t.personel.find((p) => p.rol === rol) ?? { rol, ad: "", pin: "" }}
                  onChange={(patch) => {
                    guncelle((o) => ({ ...o, personel: o.personel.map((p) => (p.rol === rol ? { ...p, ...patch } : p)) }));
                    setHatalar((x) => ({ ...x, personel: undefined }));
                  }}
                />
              ))}
              <HataSatiri hata={hatalar.personel} />
            </fieldset>
          </WizardPanel>

          <WizardPanel id="ozet" title="Gözden geçir" active={adim === "ozet"} className="space-y-4">
            <AdimBasi baslik="Her şey doğru mu?" aciklama="Şube açılınca hemen listede görünür. Kimlik, ülke ve tip ilk satıştan sonra değişmez." />
            <OzetBolumu baslik="Tip ve ülke" onDuzenle={() => wizard.go(0)} satirlar={[
              ["Tip", kart ? (kart.ust ? `${kart.ust} › ${kart.ad}` : kart.ad) : "Seçilmedi"],
              ["Ülke", ulke.ad.tr],
              ["Para birimi", PARA_BIRIMI_ADI[ulke.paraBirimi]],
              ["Dil", SUBE_DILI_ADI[t.dil].tr],
            ]} />
            <OzetBolumu baslik="Kimlik" onDuzenle={() => wizard.go(2)} satirlar={[
              ["Şube adı", t.name.trim() || "Yazılmadı"],
              ["Kimlik", t.id.trim() || "Yazılmadı"],
              ["Açılış günü", t.openedOn || "Boş"],
              ["İşletme adı", t.isletme.trim() || "Boş"],
              ["Fiş başlığı", t.fisUst.trim() || "Boş"],
              ["Adres", t.adres.trim() || "Boş"],
            ]} />
            <OzetBolumu baslik="Özellikler" onDuzenle={() => wizard.go(3)} satirlar={[
              ["Açık", t.ozellikler.length ? t.ozellikler.map((id) => ozellikBilgisi(id)?.ad.tr ?? id).join(", ") : "Hiçbiri"],
            ]} />
            <OzetBolumu baslik="Sahiplik" onDuzenle={() => wizard.go(4)} satirlar={[
              ["Sahiplik", SAHIPLIK_ADI[t.sahiplik].tr],
              ...(t.sahiplik === "franchise" ? ([["Sahibin adı", t.sahipAdi.trim() || "Yazılmadı"], ["Sahibin e-postası", t.sahipEposta.trim() || "Boş"]] as [string, string][]) : []),
            ]} />
            <OzetBolumu baslik="Kasa ve personel" onDuzenle={() => wizard.go(5)} satirlar={[
              ["Kasa programı", BRANCH_POS_SOURCE_LABEL.asilpos],
              ["Banka POS oranı", `%${t.posRate.trim() || "?"}`],
              ["Şubenin e-postası", t.email.trim() || "Boş: kurulum bağlantısı sonra gönderilir"],
              ["İlk personel", ekip.length ? ekip.map((p) => `${personelEtiketi(t.tip, p.rol)}: ${p.ad}`).join(", ") : "Kasa PIN'leri kendisi sorar"],
            ]} />
            {perakende || t.ulke !== "TR" ? (
              <Notice tone="neutral" size="sm" title="Kasa bu şubenin profiliyle kurulur" text="Ülke, para birimi, dil ve özellikler kasaya kurulumda gider." />
            ) : null}
            <Notice
              tone="neutral"
              size="sm"
              title="Yeni şubeyi bütün şubeleri gören yöneticiler hemen görür"
              text={`Şubelerle sınırlı yöneticiler görmez; gerekirse şubenin sayfasındaki 'Şubenin yöneticileri' bölümünden ekleyin.${
                ulke.paraBirimi === "TRY" ? " Türk lirası şubelerinin hepsini gören sınırlı yöneticilerin işletme geneli ekranları, bu şube onlara eklenene kadar kapanır." : ""
              }`}
            />
          </WizardPanel>
        </WizardLayout>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {wizard.first ? (
            <ButtonLink href={KONSOL_SUBELER_YOLU} variant="ghost" className="max-sm:h-11">
              Vazgeç
            </ButtonLink>
          ) : (
            <Button type="button" variant="ghost" onClick={wizard.back} disabled={kilitli} className="max-sm:h-11">
              <ArrowLeft className="size-4" aria-hidden="true" /> Geri
            </Button>
          )}
          {/* İleri formun varsayılan düğmesi: Enter bir sonraki adıma geçer. Bitirme yalnız son adımda */}
          {wizard.last ? (
            <Button type="submit" value="finish" disabled={kilitli} className="max-sm:h-11 max-sm:flex-1">
              <Store className="size-4" aria-hidden="true" />
              {bekliyor ? "Açılıyor…" : t.email.trim() ? "Şubeyi aç ve kurulum gönder" : "Şubeyi aç"}
            </Button>
          ) : (
            <Button type="submit" value="next" disabled={kilitli} className="max-sm:h-11 max-sm:flex-1">
              İleri <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </form>

      {sonuc ? (
        <KurulumSonucDialog
          sonuc={sonuc.kurulum}
          girisHesabi={girisHesabi}
          onClose={() => {
            setSonuc(null);
            router.push(KONSOL_SUBELER_YOLU);
          }}
        />
      ) : null}
    </>
  );
}

/** Adımın hatalarını siler (adım yeniden denetlenince ya da alan değişince) */
function temizle(h: Hatalar, adim: AdimKimligi): Hatalar {
  const alanlar: Record<AdimKimligi, AlanAdi[]> = {
    tip: ["tip"],
    ulke: ["ulke"],
    kimlik: ["ad", "kimlik", "isletme", "fisUst", "adres"],
    ozellik: ["ozellik"],
    sahiplik: ["sahipAdi", "sahipEposta"],
    kasa: ["oran", "eposta", "personel"],
    ozet: [],
  };
  const out = { ...h };
  for (const a of alanlar[adim]) delete out[a];
  return out;
}

/**
 * Özellikler adımının anahtarları. Perakendede konu grupları (katalogdaki OZELLIK_GRUPLARI; Şube ayarları › Özellikler
 * kartı da aynı grupları kullanır); bugün çalışan özellik kendi grubunda "Bugün çalışıyor" rozetiyle durur. Neden ayrı
 * bölüm değil: tek başlık düzeyi kalır, özellik kasaya geldiğinde yer değiştirmez (yalnız rozeti gelir), tek satırlık
 * "Bugün çalışanlar" bölümü olmaz. Kafede bugünkü düz liste (hepsi bugün çalışıyor)
 */
function OzellikSecimi({ liste, secili, onDegis }: { liste: readonly BranchFeatureInfo[]; secili: readonly string[]; onDegis: (id: string, on: boolean) => void }) {
  const gruplar = ozellikGruplari(liste);
  const satir = (f: BranchFeatureInfo) => {
    const sirada = ozellikSirada(f.id);
    return (
      <ToggleRow
        key={f.id}
        title={gruplar ? <OzellikAdi ad={f.label} calisiyor={!sirada} /> : f.label}
        description={ozellikBilgisi(f.id)?.aciklama ?? f.description}
        checked={secili.includes(f.id)}
        onChange={(on) => onDegis(f.id, on)}
        label={sirada ? `${f.label} (kasaya eklenince açılır)` : f.label}
        onText="Açık"
        offText="Kapalı"
      />
    );
  };
  if (!gruplar) return <div className="grid gap-2 lg:grid-cols-2">{liste.map(satir)}</div>;
  return (
    <>
      <p className="max-w-[68ch] text-[13px] leading-5 text-ink-mute">
        <span className="font-medium text-ink">Kasaya eklenince açılır:</span> seçim şimdi saklanır, özellik kasaya geldiği gün bu şubede
        kendiliğinden açılır. &ldquo;Bugün çalışıyor&rdquo; yazanlar hemen çalışır.
      </p>
      <div className="space-y-5">
        {gruplar.map(({ grup, ozellikler }) => (
          <OzellikGrubuBolumu
            key={grup.id}
            grup={grup}
            idOnEki="ss-grup"
            acik={ozellikler.filter((f) => secili.includes(f.id)).length}
            listClassName="grid gap-2 lg:grid-cols-2"
          >
            {ozellikler.map(satir)}
          </OzellikGrubuBolumu>
        ))}
      </div>
    </>
  );
}

function AdimBasi({ baslik, aciklama }: { baslik: string; aciklama: string }) {
  return (
    <div>
      <h2 className="text-lg font-semibold tracking-tight text-pretty text-ink">{baslik}</h2>
      <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">{aciklama}</p>
    </div>
  );
}

function HataSatiri({ hata, id }: { hata?: string; id?: string }) {
  if (!hata && !id) return null;
  return (
    <p id={id} tabIndex={id ? -1 : undefined} className={cn("text-[13px] text-bad outline-none", !hata && "sr-only")}>
      {hata}
    </p>
  );
}

/**
 * Seçim kartı (radyo): simge, başlık, tek cümle; seçili kart mürekkep halkalı. `yakinda` verilen kart (kapalı ülke)
 * "Yakında" rozetli ve tek satır nedenli; radyo odak sırasında kalır (aria-disabled, neden aria-describedby ile okunur)
 * ama seçilmez. `disabled` (yakında tip kartları) radyoyu odak sırasından çıkarır
 */
function SecimKarti({
  name,
  id,
  secili,
  onSec,
  simge,
  baslik,
  ust,
  aciklama,
  disabled,
  yakinda,
  rozet,
  children,
}: {
  name: string;
  id?: string;
  secili: boolean;
  onSec: () => void;
  simge: ReactNode;
  baslik: string;
  ust?: string;
  aciklama: string;
  disabled?: boolean;
  /** Görünür ama seçilemez (kapalı ülke): nedenin kimliği ve metni */
  yakinda?: { id: string; neden: string };
  rozet?: ReactNode;
  children?: ReactNode;
}) {
  const kapali = disabled || !!yakinda;
  return (
    <label
      className={cn(
        "relative flex min-h-11 gap-3 rounded-card bg-surface p-4 ring-1 ring-line transition-shadow has-focus-visible:ring-2 has-focus-visible:ring-accent/60",
        secili && "ring-2 ring-ink",
        kapali ? "cursor-not-allowed" : "cursor-pointer hover:ring-line-strong",
        secili && !kapali && "hover:ring-ink",
      )}
    >
      <input
        id={id}
        type="radio"
        name={name}
        className="sr-only"
        checked={secili}
        disabled={disabled}
        aria-disabled={yakinda ? true : undefined}
        aria-describedby={yakinda?.id}
        onChange={() => {
          if (!yakinda) onSec();
        }}
      />
      <span
        aria-hidden="true"
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full [&>svg]:size-5 [&>svg]:stroke-[1.75]",
          secili ? "bg-ink text-on-solid" : "bg-sunken text-ink",
          kapali && "text-ink-quiet",
        )}
      >
        {simge}
      </span>
      <span className="min-w-0 flex-1">
        {ust ? <span className="block text-[12px] leading-4 text-ink-mute">{ust}</span> : null}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("text-[15px] font-semibold tracking-tight", kapali ? "text-ink-mute" : "text-ink")}>{baslik}</span>
          {rozet ?? (yakinda ? <Badge tone="gray">{YAKINDA.tr}</Badge> : null)}
        </span>
        <span className="mt-1 block text-[13px] leading-5 text-ink-mute">{aciklama}</span>
        {yakinda ? (
          <span id={yakinda.id} className="mt-1 block text-[13px] leading-5 text-ink-soft">
            {yakinda.neden}
          </span>
        ) : null}
        {children}
      </span>
      {secili ? (
        <span aria-hidden="true" className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-accent text-on-accent">
          <Check size={12} strokeWidth={3} />
        </span>
      ) : null}
    </label>
  );
}

function TipSecimKarti({ id, kart, secili, onSec }: { id?: string; kart: (typeof TIP_KARTLARI)[number]; secili: boolean; onSec: () => void }) {
  const Simge = TIP_SIMGESI[kart.id];
  return (
    <SecimKarti
      name="ss-tip"
      id={id}
      secili={secili}
      onSec={onSec}
      simge={<Simge />}
      ust={kart.ust}
      baslik={kart.ad}
      aciklama={kart.aciklama}
      disabled={!kart.acik}
      rozet={kart.acik ? null : <Badge tone="gray">Yakında</Badge>}
    >
      <ul className={cn("mt-3 grid gap-1.5 text-[13px]", kart.acik ? "text-ink-soft" : "text-ink-mute")}>
        {kart.oneCikanlar.map((o) => (
          <li key={o} className="flex items-center gap-2">
            <Check aria-hidden="true" className={cn("size-3.5 shrink-0", kart.acik ? "text-good" : "text-ink-quiet")} strokeWidth={2.5} />
            {o}
          </li>
        ))}
      </ul>
    </SecimKarti>
  );
}

function PersonelSatiri({
  rol,
  etiket,
  satir,
  ilkId,
  onChange,
}: {
  rol: IlkPersonelRolu;
  etiket: string;
  satir: { ad: string; pin: string; dil?: Dil };
  ilkId?: string;
  onChange: (patch: { ad?: string; pin?: string; dil?: Dil }) => void;
}) {
  const adId = ilkId ?? `ss-${rol}-ad`;
  return (
    <div className="grid gap-3 sm:grid-cols-[6rem_1fr_9rem_9rem] sm:items-end">
      <p className="text-sm font-medium text-ink sm:pb-2">{etiket}</p>
      <Field label={`${etiket}: ad`} htmlFor={adId}>
        <Input id={adId} value={satir.ad} maxLength={40} autoComplete="off" onChange={(e) => onChange({ ad: e.target.value })} />
      </Field>
      <Field label={`${etiket}: PIN`} htmlFor={`ss-${rol}-pin`}>
        <PasswordInput
          id={`ss-${rol}-pin`}
          autoComplete="new-password"
          inputMode="numeric"
          maxLength={6}
          value={satir.pin}
          onChange={(e) => onChange({ pin: e.target.value.replace(/\D/g, "") })}
        />
      </Field>
      <PersonelDili id={`ss-${rol}-dil`} kisi={etiket} deger={satir.dil} onDegis={(dil) => onChange({ dil })} />
    </div>
  );
}

function OzetBolumu({ baslik, satirlar, onDuzenle }: { baslik: string; satirlar: [string, string][]; onDuzenle: () => void }) {
  return (
    <section className="rounded-card bg-panel px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{baslik}</h3>
        <Button type="button" size="sm" variant="ghost" onClick={onDuzenle} aria-label={`${baslik}: düzenle`}>
          <Pencil className="size-3.5" aria-hidden="true" /> Düzenle
        </Button>
      </div>
      <dl className="mt-1 divide-y divide-line text-[13px]">
        {satirlar.map(([k, v]) => (
          <div key={k} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[10rem_1fr]">
            <dt className="text-ink-mute">{k}</dt>
            <dd className="min-w-0 break-words whitespace-pre-line text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

