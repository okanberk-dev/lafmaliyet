"use client";

import { ArrowLeft, ArrowRight, Building2, Check, Coffee, Globe2, Handshake, Lamp, Pencil, Shirt, ShoppingBasket, Store, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { PersonelDili } from "@/components/dil/personel-dili";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { KurulumSonucDialog } from "@/components/sube-ekleme/sube-ekleme-client";
import { OzellikAdi, OzellikGrubuBolumu } from "@/components/sube-sihirbazi/ozellik-gruplari";
import { sihirbazMetin } from "@/components/sube-sihirbazi/sihirbaz-metin";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, NumberInput, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleRow } from "@/components/ui/toggle-row";
import { isNextSubmit, useWizard, WizardLayout, WizardPanel, WizardSummary } from "@/components/ui/wizard";
import { ILK_PERSONEL_ROLLERI, type IlkPersonelRolu } from "@/lib/asilpos/kasa-acilis";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { featureLabel, featureListFor, isBranchFeature, type BranchFeatureInfo } from "@/lib/branch-features";
import { BRANCH_ID_MAX, BRANCH_NAME_MAX, suggestBranchId, type BranchRow } from "@/lib/branches";
import { subeListeMetin } from "@/lib/sube-liste-metin";
import {
  adimHatalari,
  ALAN,
  BOS_TASLAK,
  doluPersonel,
  ilkHata,
  kimlikGerekli,
  oranCevir,
  ozellikDegis,
  ozellikSirada,
  paraBirimiAdi,
  personelEtiketi,
  retTurkcesi,
  sihirbazAdimlari,
  sihirbazGirdisi,
  sunucuHatasiAlani,
  taslakTipi,
  tipKarti,
  tipKartlari,
  tipSec,
  ulkeSec,
  varsayilanOzellikler,
  zorunluSayac,
  type AdimKimligi,
  type AlanAdi,
  type Hatalar,
  type SubeGirdisi,
  type Taslak,
  type TipKarti,
  type TipSecimi,
} from "@/lib/sube-sihirbazi";
import {
  ozellikGruplari,
  SAHIPLIK_ADI,
  subeAcilabilir,
  SUBE_DILI_ADI,
  SUBE_DILLERI,
  ULKE_KODLARI,
  ulkeOf,
  type SubeDili,
} from "@/lib/sube-tipi";
import { subeTipiMetin } from "@/lib/sube-tipi-metin";
import { cn } from "@/lib/utils";
import { subeninYoneticileriMetin } from "@/lib/yonetici-kapsami-metin";
import { KONSOL_SUBELER_YOLU } from "@/lib/yonetim-host";
import type { KurulumSonucu } from "@/server/actions/branches";
import type { ActionResult } from "@/server/actions/util";

/*
 * Şube açma sihirbazı (KP-42; docs/SUBE.md › Şube ekleme): Yönetim konsolu › Şubeler ve kasalar › Yeni şube
 * (/yonetim/yeni-sube). Yedi adım, her adımda tek karar; sağda canlı özet (telefonda formun altında katlı). Taslak yalnız
 * istemcide (sunucu taslağı yok): adımlar tek formun parçaları, geri gidince yazılanlar kalır. Son adımda tek
 * createBranch (bugünkü kısa formun eylemi; şube, özellikler, kimlik, ilk personel ve kurulum e-postası); sonuç bugünkü
 * kurulum sonucu penceresiyle. Kurallar saf dosyada (src/lib/sube-sihirbazi.ts), sunucu aynısını denetler.
 *
 * Metin ve POS oranının yazımı okuyanın dilinde (docs/DIL.md); gönderilen girdi ve yeni şubenin varsayılanları dile bağlı
 * değil. `hatalar` Türkçe durur, çizerken çevrilir: dil form açıkken değişse de doğru kalır.
 */

export type SihirbazCreateAction = (input: SubeGirdisi) => Promise<ActionResult<{ id: string; kurulum: KurulumSonucu | null }>>;

const TIP_SIMGESI: Record<TipSecimi, LucideIcon> = { kafe: Coffee, ev_yasam: Lamp, market: ShoppingBasket, giyim: Shirt };

export function SubeSihirbazi({ rows, girisHesabi, createAction }: { rows: BranchRow[]; girisHesabi: string; createAction: SihirbazCreateAction }) {
  const router = useRouter();
  const dil = useDil();
  const m = useMetin(sihirbazMetin);
  const adimlar = sihirbazAdimlari(dil);
  const wizard = useWizard(adimlar);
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
  const kart = tipKarti(t.tip, dil);
  const ulke = ulkeOf(t.ulke);
  const perakende = tip.businessType !== "kafe";
  const zorunlu = zorunluSayac(t);
  const ekip = doluPersonel(t);

  // Form açıkken dil değişirse kutudaki oran aynı sayı kalır
  useYazimDili(dil, (yazildigi) => setT((o) => ({ ...o, posRate: oranCevir(o.posRate, yazildigi, dil) })));

  /** Alanın hatası okuyanın dilinde */
  const hata = (a: AlanAdi): string | undefined => {
    const metin = hatalar[a];
    return metin && cozHata(metin, dil);
  };

  const adimAdi = (id: AdimKimligi) => adimlar.find((a) => a.id === id)!.title;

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
    const h = adimHatalari(a, t, rows, dil);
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
    const ilk = ilkHata(t, rows, dil);
    if (ilk) {
      setHatalar(adimHatalari(ilk.adim, t, rows, dil));
      wizard.reveal(ALAN[ilk.alan]);
      return;
    }
    if (gonderiyor.current) return;
    gonderiyor.current = true;
    const girdi = sihirbazGirdisi(t, dil);
    basla(
      async () => {
        try {
          const r = await createAction(girdi);
          if (!r.ok) {
            const ret = retTurkcesi(r.error);
            const alan = sunucuHatasiAlani(ret);
            if (alan) {
              setHatalar((x) => ({ ...x, [alan]: ret }));
              wizard.reveal(ALAN[alan]);
            }
            toast.error(cozHata(r.error, dil));
            return;
          }
          setAcildi(true);
          toast.success(m.acildi(girdi.name));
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
  const tipAdi = kart ? (kart.ust ? `${kart.ust} › ${kart.ad}` : kart.ad) : "";
  const kasaProgrami = subeListeMetin(dil).kasa.asilpos;
  const ozet = [
    { label: m.alan.tip, value: tipAdi },
    { label: m.alan.ulke, value: ulke.ad[dil] },
    { label: m.alan.paraBirimi, value: ulke.paraBirimi },
    { label: m.alan.dil, value: SUBE_DILI_ADI[t.dil][dil] },
    { label: m.alan.ad, value: t.name.trim() },
    { label: m.alan.kimlik, value: t.id.trim() },
    { label: adimAdi("ozellik"), value: kart ? m.ozet.ozellikler(ozellikSayisi) : "" },
    { label: m.alan.sahiplik, value: SAHIPLIK_ADI[t.sahiplik][dil] },
    { label: m.alan.ilkPersonel, value: ekip.length ? m.ozet.kisi(ekip.length) : m.ozet.kasaSorar },
  ];

  return (
    <>
      <form onSubmit={gonder} noValidate aria-busy={bekliyor || undefined} className="rounded-card bg-panel p-4 ring-1 ring-card-line sm:p-6">
        <WizardLayout wizard={wizard} steps={adimlar} phoneCounter summary={
            <div className="sm:sticky sm:top-6">
              <WizardSummary rows={ozet} filled={zorunlu.dolu} total={zorunlu.toplam} />
            </div>
          }>
          <WizardPanel id="tip" title={adimAdi("tip")} active={adim === "tip"} className="space-y-4">
            <AdimBasi baslik={m.tip.baslik} aciklama={m.tip.aciklama} />
            <fieldset>
              <legend className="sr-only">{m.tip.liste}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {tipKartlari(dil).map((k, i) => (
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
            <HataSatiri hata={hata("tip")} />
          </WizardPanel>

          <WizardPanel id="ulke" title={adimAdi("ulke")} active={adim === "ulke"} className="space-y-5">
            <AdimBasi baslik={m.ulke.baslik} aciklama={m.ulke.aciklama} />
            <fieldset>
              <legend className="mb-2 text-[13px] font-medium text-ink-soft">{m.alan.ulke}</legend>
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
                      baslik={ulkeOf(u).ad[dil]}
                      aciklama={acik ? `${paraBirimiAdi(ulkeOf(u).paraBirimi, dil)}. ${m.ulke.not[u]}` : `${paraBirimiAdi(ulkeOf(u).paraBirimi, dil)}.`}
                      yakinda={acik ? undefined : { id: `ss-ulke-${u.toLowerCase()}-neden`, neden: subeTipiMetin(dil).ulkeYakinda }}
                    />
                  );
                })}
              </div>
            </fieldset>
            <HataSatiri id={ALAN.ulke} hata={hata("ulke")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-ink-soft">{m.alan.paraBirimi}</span>
                <p className="flex min-h-10 items-center rounded-full bg-sunken px-4 text-sm text-ink" aria-live="polite">
                  {paraBirimiAdi(ulke.paraBirimi, dil)}
                </p>
                <span className="text-xs text-ink-mute">{m.ulke.paraNotu}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <span id="ss-dil-etiket" className="text-[13px] font-medium text-ink-soft">
                  {m.alan.subeDili}
                </span>
                <Segmented<SubeDili>
                  label={m.alan.subeDili}
                  stretch
                  value={t.dil}
                  onChange={(d) => guncelle({ dil: d })}
                  options={SUBE_DILLERI.map((d) => ({ value: d, label: SUBE_DILI_ADI[d][dil] }))}
                />
                <span className="text-xs text-ink-mute">{m.ulke.dilNotu(SUBE_DILI_ADI[ulke.varsayilanDil][dil])}</span>
              </div>
            </div>
          </WizardPanel>

          <WizardPanel id="kimlik" title={adimAdi("kimlik")} active={adim === "kimlik"} className="space-y-5">
            <AdimBasi baslik={m.kimlik.baslik} aciklama={m.kimlik.aciklama} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={m.alan.ad} htmlFor={ALAN.ad} error={hata("ad")}>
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
              <Field label={m.alan.kimlik} htmlFor={ALAN.kimlik} error={hata("kimlik")} hint={m.kimlik.kimlikIpucu}>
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
              <Field label={m.alan.acilis} htmlFor={ALAN.acilis} hint={m.bosBirakilabilir}>
                <Input id={ALAN.acilis} type="date" value={t.openedOn} onChange={(e) => guncelle({ openedOn: e.target.value })} />
              </Field>
            </div>
            <fieldset className="space-y-4 rounded-card p-4 ring-1 ring-line">
              <legend className="px-1 text-sm font-medium text-ink">{kimlikGerekli(t) ? m.kimlik.fis : m.kimlik.fisSecimli}</legend>
              <p className="text-[13px] text-ink-soft">
                {kimlikGerekli(t) ? m.kimlik.fisZorunluNotu : m.kimlik.fisNotu}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={m.alan.isletme} htmlFor={ALAN.isletme} error={hata("isletme")}>
                  <Input id={ALAN.isletme} value={t.isletme} maxLength={60} autoComplete="organization" aria-invalid={hatalar.isletme ? true : undefined} onChange={(e) => alan("isletme", { isletme: e.target.value })} />
                </Field>
                <Field label={m.alan.adres} htmlFor={ALAN.adres} error={hata("adres")}>
                  <Input id={ALAN.adres} value={t.adres} maxLength={200} autoComplete="off" onChange={(e) => alan("adres", { adres: e.target.value })} />
                </Field>
                <Field label={m.alan.fisUst} htmlFor={ALAN.fisUst} error={hata("fisUst")} hint={m.kimlik.fisUstIpucu} className="sm:col-span-2">
                  <Textarea id={ALAN.fisUst} rows={2} value={t.fisUst} maxLength={300} aria-invalid={hatalar.fisUst ? true : undefined} onChange={(e) => alan("fisUst", { fisUst: e.target.value })} />
                </Field>
              </div>
            </fieldset>
          </WizardPanel>

          <WizardPanel id="ozellik" title={adimAdi("ozellik")} active={adim === "ozellik"} className="space-y-4">
            <AdimBasi baslik={m.ozellik.baslik} aciklama={kart ? m.ozellik.aciklama(kart.ad) : m.ozellik.tipsiz} />
            {kart ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-ink-mute" aria-live="polite">
                    {m.ozellik.sayi(ozellikSayisi)}
                  </p>
                  <Button type="button" size="sm" variant="ghost" onClick={() => guncelle({ ozellikler: varsayilanOzellikler(t.tip, t.ulke) })}>
                    {m.ozellik.onerilenler}
                  </Button>
                </div>
                <OzellikSecimi
                  liste={featureListFor(tip, dil)}
                  secili={t.ozellikler}
                  onDegis={(id, on) => {
                    guncelle((o) => ozellikDegis(o, id, on));
                    setHatalar((x) => temizle(x, "ozellik"));
                  }}
                />
              </>
            ) : null}
            <HataSatiri id={ALAN.ozellik} hata={hata("ozellik")} />
          </WizardPanel>

          <WizardPanel id="sahiplik" title={adimAdi("sahiplik")} active={adim === "sahiplik"} className="space-y-5">
            <AdimBasi baslik={m.sahiplik.baslik} aciklama={m.sahiplik.aciklama} />
            <fieldset>
              <legend className="sr-only">{m.alan.sahiplik}</legend>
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
                    baslik={SAHIPLIK_ADI[s][dil]}
                    aciklama={m.sahiplik.secim[s]}
                  />
                ))}
              </div>
            </fieldset>
            {t.sahiplik === "franchise" ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={m.alan.sahipAdi} htmlFor={ALAN.sahipAdi} error={hata("sahipAdi")}>
                    <Input id={ALAN.sahipAdi} value={t.sahipAdi} maxLength={120} autoComplete="off" aria-invalid={hatalar.sahipAdi ? true : undefined} onChange={(e) => alan("sahipAdi", { sahipAdi: e.target.value })} />
                  </Field>
                  <Field label={m.alan.sahipEposta} htmlFor={ALAN.sahipEposta} error={hata("sahipEposta")} hint={m.bosBirakilabilir}>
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
                <Notice tone="neutral" size="sm" title={m.sahiplik.davetYok} text={m.sahiplik.davetYokMetni} />
              </div>
            ) : null}
          </WizardPanel>

          <WizardPanel id="kasa" title={adimAdi("kasa")} active={adim === "kasa"} className="space-y-5">
            <AdimBasi baslik={m.kasa.baslik} aciklama={m.kasa.aciklama} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-ink-soft">{m.alan.kasaProgrami}</span>
                <p className="flex min-h-10 items-center rounded-full bg-sunken px-4 text-sm text-ink">{kasaProgrami}</p>
                <span className="text-xs text-ink-mute">{m.kasa.programNotu}</span>
              </div>
              <Field label={m.kasa.oran} htmlFor={ALAN.oran} error={hata("oran")} hint={m.kasa.oranIpucu}>
                <NumberInput id={ALAN.oran} value={t.posRate} aria-invalid={hatalar.oran ? true : undefined} onChange={(e) => alan("oran", { posRate: e.target.value })} />
              </Field>
              <Field label={m.alan.eposta} htmlFor={ALAN.eposta} error={hata("eposta")} hint={m.kasa.epostaIpucu} className="sm:col-span-2">
                <Input id={ALAN.eposta} type="email" inputMode="email" autoComplete="off" value={t.email} aria-invalid={hatalar.eposta ? true : undefined} onChange={(e) => alan("eposta", { email: e.target.value })} />
              </Field>
            </div>
            <fieldset className="space-y-3 rounded-card p-4 ring-1 ring-line">
              <legend className="px-1 text-sm font-medium text-ink">{m.kasa.personel}</legend>
              <p className="text-[13px] text-ink-soft">{m.kasa.personelNotu}</p>
              {ILK_PERSONEL_ROLLERI.map(({ rol }, i) => (
                <PersonelSatiri
                  key={rol}
                  rol={rol}
                  etiket={personelEtiketi(t.tip, rol, dil)}
                  ilkId={i === 0 ? ALAN.personel : undefined}
                  satir={t.personel.find((p) => p.rol === rol) ?? { rol, ad: "", pin: "" }}
                  onChange={(patch) => {
                    guncelle((o) => ({ ...o, personel: o.personel.map((p) => (p.rol === rol ? { ...p, ...patch } : p)) }));
                    setHatalar((x) => ({ ...x, personel: undefined }));
                  }}
                />
              ))}
              <HataSatiri hata={hata("personel")} />
            </fieldset>
          </WizardPanel>

          <WizardPanel id="ozet" title={adimAdi("ozet")} active={adim === "ozet"} className="space-y-4">
            <AdimBasi baslik={m.ozet.baslik} aciklama={m.ozet.aciklama} />
            <OzetBolumu baslik={m.ozet.tipVeUlke} onDuzenle={() => wizard.go(0)} satirlar={[
              [m.alan.tip, tipAdi || m.tip.seciliDegil],
              [m.alan.ulke, ulke.ad[dil]],
              [m.alan.paraBirimi, paraBirimiAdi(ulke.paraBirimi, dil)],
              [m.alan.dil, SUBE_DILI_ADI[t.dil][dil]],
            ]} />
            <OzetBolumu baslik={adimAdi("kimlik")} onDuzenle={() => wizard.go(2)} satirlar={[
              [m.alan.ad, t.name.trim() || m.yazilmadi],
              [m.alan.kimlik, t.id.trim() || m.yazilmadi],
              [m.alan.acilis, t.openedOn || m.bos],
              [m.alan.isletme, t.isletme.trim() || m.bos],
              [m.alan.fisUst, t.fisUst.trim() || m.bos],
              [m.alan.adres, t.adres.trim() || m.bos],
            ]} />
            <OzetBolumu baslik={adimAdi("ozellik")} onDuzenle={() => wizard.go(3)} satirlar={[
              [m.acik, t.ozellikler.length ? t.ozellikler.map((id) => (isBranchFeature(id) ? featureLabel(id, dil) : id)).join(", ") : m.ozellik.hicbiri],
            ]} />
            <OzetBolumu baslik={m.alan.sahiplik} onDuzenle={() => wizard.go(4)} satirlar={[
              [m.alan.sahiplik, SAHIPLIK_ADI[t.sahiplik][dil]],
              ...(t.sahiplik === "franchise" ? ([[m.alan.sahipAdi, t.sahipAdi.trim() || m.yazilmadi], [m.alan.sahipEposta, t.sahipEposta.trim() || m.bos]] as [string, string][]) : []),
            ]} />
            <OzetBolumu baslik={adimAdi("kasa")} onDuzenle={() => wizard.go(5)} satirlar={[
              [m.alan.kasaProgrami, kasaProgrami],
              [m.ozet.oran, m.ozet.yuzde(t.posRate.trim() || "?")],
              [m.alan.eposta, t.email.trim() || m.ozet.epostaBos],
              [m.alan.ilkPersonel, ekip.length ? ekip.map((p) => `${personelEtiketi(t.tip, p.rol, dil)}: ${p.ad}`).join(", ") : m.ozet.kasaPinSorar],
            ]} />
            {perakende || t.ulke !== "TR" ? <Notice tone="neutral" size="sm" title={m.ozet.profil} text={m.ozet.profilMetni} /> : null}
            <Notice
              tone="neutral"
              size="sm"
              title={m.ozet.yoneticiler}
              text={`${m.ozet.yoneticilerMetni(subeninYoneticileriMetin(dil).BASLIK)}${ulke.paraBirimi === "TRY" ? ` ${m.ozet.yoneticilerLira}` : ""}`}
            />
          </WizardPanel>
        </WizardLayout>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {wizard.first ? (
            <ButtonLink href={KONSOL_SUBELER_YOLU} variant="ghost" className="max-sm:h-11">
              {m.vazgec}
            </ButtonLink>
          ) : (
            <Button type="button" variant="ghost" onClick={wizard.back} disabled={kilitli} className="max-sm:h-11">
              <ArrowLeft className="size-4" aria-hidden="true" /> {m.geri}
            </Button>
          )}
          {/* İleri formun varsayılan düğmesi: Enter bir sonraki adıma geçer. Bitirme yalnız son adımda */}
          {wizard.last ? (
            <Button type="submit" value="finish" disabled={kilitli} className="max-sm:h-11 max-sm:flex-1">
              <Store className="size-4" aria-hidden="true" />
              {bekliyor ? m.aciliyor : t.email.trim() ? m.acVeKur : m.ac}
            </Button>
          ) : (
            <Button type="submit" value="next" disabled={kilitli} className="max-sm:h-11 max-sm:flex-1">
              {m.ileri} <ArrowRight className="size-4" aria-hidden="true" />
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
  const m = useMetin(sihirbazMetin);
  const gruplar = ozellikGruplari(liste);
  const satir = (f: BranchFeatureInfo) => {
    const sirada = ozellikSirada(f.id);
    return (
      <ToggleRow
        key={f.id}
        title={gruplar ? <OzellikAdi ad={f.label} calisiyor={!sirada} /> : f.label}
        description={f.description}
        checked={secili.includes(f.id)}
        onChange={(on) => onDegis(f.id, on)}
        label={sirada ? m.ozellik.siradaki(f.label) : f.label}
        onText={m.acik}
        offText={m.kapali}
      />
    );
  };
  if (!gruplar) return <div className="grid gap-2 lg:grid-cols-2">{liste.map(satir)}</div>;
  return (
    <>
      <p className="max-w-[68ch] text-[13px] leading-5 text-ink-mute">
        <span className="font-medium text-ink">{m.ozellik.siradakiler.once}</span> {m.ozellik.siradakiler.sonra}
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
  const dil = useDil();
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
          {rozet ?? (yakinda ? <Badge tone="gray">{subeTipiMetin(dil).yakinda}</Badge> : null)}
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

function TipSecimKarti({ id, kart, secili, onSec }: { id?: string; kart: TipKarti; secili: boolean; onSec: () => void }) {
  const dil = useDil();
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
      rozet={kart.acik ? null : <Badge tone="gray">{subeTipiMetin(dil).yakinda}</Badge>}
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
  const m = useMetin(sihirbazMetin).kasa;
  const adId = ilkId ?? `ss-${rol}-ad`;
  return (
    <div className="grid gap-3 sm:grid-cols-[6rem_1fr_9rem_9rem] sm:items-end">
      <p className="text-sm font-medium text-ink sm:pb-2">{etiket}</p>
      <Field label={m.kisininAdi(etiket)} htmlFor={adId}>
        <Input id={adId} value={satir.ad} maxLength={40} autoComplete="off" onChange={(e) => onChange({ ad: e.target.value })} />
      </Field>
      <Field label={m.kisininPini(etiket)} htmlFor={`ss-${rol}-pin`}>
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
  const m = useMetin(sihirbazMetin);
  return (
    <section className="rounded-card bg-panel px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{baslik}</h3>
        <Button type="button" size="sm" variant="ghost" onClick={onDuzenle} aria-label={m.duzenleEtiket(baslik)}>
          <Pencil className="size-3.5" aria-hidden="true" /> {m.duzenle}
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

