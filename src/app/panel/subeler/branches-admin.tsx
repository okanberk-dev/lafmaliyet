"use client";

import { Building2, Globe, Settings2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { KonsolNotu } from "@/components/panel/konsol-notu";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import {
  BRANCH_NAME_MAX,
  DEFAULT_POS_RATE,
  FIXED_BRANCH_IDS,
  posRateError,
  type BranchKind,
  type BranchPosSource,
  type BranchRow,
} from "@/lib/branches";
import { featureLabel, hasFeature, offFeatureLabels } from "@/lib/branch-features";
import type { Dil } from "@/lib/dil";
import { ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { subeListeMetin } from "@/lib/sube-liste-metin";
import { ulkeOf } from "@/lib/sube-tipi";
import { shortDateTR } from "@/lib/takvim";
import type { ActionResult } from "@/server/actions/util";

/** Kapalı özelliklerin çip metni (yoksa null; `offFeatureLabels`) */
function offFeatures(b: BranchRow, dil: Dil): string | null {
  const off = offFeatureLabels(b, dil);
  return off.length ? off.join(", ") : null;
}

/*
 * Şubeler ve kanallar (/panel/subeler; docs/SUBE.md). Liste + satıra dokununca "Düzenle" penceresi. Kurallar saf
 * dosyadan (src/lib/branches.ts) okunur, böylece pencere sunucuyla aynı şeyi söyler: kimlik bir daha değişmez, online
 * kanalın kasası olmaz. Burada her yönetici şubenin adını, açılış gününü, banka POS oranını ve e-postasını düzenler.
 * Şube açmak, kapatmak, silmek, türü ve kasa programı Yönetim konsolunda (docs/planlar/yonetim-konsolu.md › K-C): pencere
 * bunları salt okunur gösterir ve hiç göndermez (updateBranch verilmeyen alanın eskisini korur); yerlerinde "Bu iş
 * Yönetim konsolunda yapılır", asıl yöneticiye konsolun ilgili sayfasına bağlantıyla (sunucu da reddeder, requireAnaAdmin).
 * Metin ve sayılar okuyanın dilinde (docs/DIL.md); gönderilen değer dile bağlı değil.
 */

/**
 * `posRate`: ekranın dilinde yüzde metni ("2", "1,5" / "1.5"); kaydederken 0,02 gibi orana çevrilir. `country`: şubenin ülkesi (branches.country;
 * yalnız metin için, gönderilmez)
 */
type Taslak = { id: string; name: string; kind: BranchKind; posSource: BranchPosSource; openedOn: string; active: boolean; posRate: string; email: string; country?: string };

/**
 * Banka POS oranının ipucu şubenin ülkesinden: Türkiye'de bugünkü cümle (yemek kartı Türkiye'ye özel; Gelir-gider ve
 * Satışlar'daki komisyon hesabı); ülkesi TR olmayan şubede sihirbazın nötr cümlesi
 */
export function posOraniIpucu(country: string | null | undefined, dil: Dil = "tr"): string {
  const m = subeListeMetin(dil).pencere;
  return ulkeOf(country).kod === "TR" ? m.oranIpucuTR : m.oranIpucu;
}

/** Oran → yüzde metni: 0,02 → "2", 0,015 → "1,5" (İngilizcede "1.5") */
const oranMetni = (rate: number | undefined, dil: Dil) => ortakBicim(dil).num((rate ?? DEFAULT_POS_RATE) * 100, 2);
/** Yüzde metni → oran (okunamazsa ya da iki türlü okunuyorsa NaN: hata gösterilir) */
const oranOf = (text: string, dil: Dil) => {
  const v = sayiYa(ortakBicim(dil).sayiOku(text.replace(/%/g, "")));
  return v === null ? Number.NaN : Math.round(v * 100) / 10_000;
};

/**
 * Pencerenin gönderdiği alanlar: tür, kasa programı ve açık / kapalı hiç gitmez (Yönetim konsolunda değişir; sunucuda
 * eskisi kalır). Silme de konsolda
 */
export interface BranchActions {
  updateAction: (input: {
    id: string;
    name?: string;
    openedOn?: string | null;
    posRate?: number;
    /** Şubenin e-postası (fiziksel; boş metin siler, verilmezse eskisi kalır) */
    email?: string;
  }) => Promise<ActionResult<{ id: string }>>;
}

/**
 * Yönetim konsoluna bağlantılar (yalnız sayfayı açan asıl yöneticiye; sunucu src/lib/yonetim-host.ts › panelden ile
 * kurar): Şubeler ve kasalar ve her şubenin Şube işlemleri sayfası. Öteki yöneticiye null: yalnız cümle
 */
export interface KonsolBaglantilari {
  subeler: string;
  sube: Record<string, string>;
}

/**
 * `settingsText`, `parasutText`: fiziksel şubenin şube ayarlarının durumu ("Kendi ayarı", "Tuzla ile aynı"; kasa raporu
 * alıcıları ve Paraşüt hesabı);
 * satırda çip ve "Ayarlar" bağlantısı (docs/SUBE.md › Şube başına ayarlar)
 */
export function BranchesAdmin({
  rows,
  settingsText = {},
  parasutText = {},
  emails = {},
  updateAction,
  konsol = null,
}: {
  rows: BranchRow[];
  settingsText?: Record<string, string>;
  parasutText?: Record<string, string>;
  /** Şubelerin kayıtlı e-postası (düzenleme penceresi buradan dolar) */
  emails?: Record<string, string | null>;
  /** Yönetim konsoluna bağlantılar (yalnız asıl yöneticiye) */
  konsol?: KonsolBaglantilari | null;
} & BranchActions) {
  const dil = useDil();
  const metin = useMetin(subeListeMetin);
  const m = metin.liste;
  const [acik, setAcik] = useState<Taslak | null>(null);
  const [bekliyor, basla] = useActionTransition();

  function duzenle(b: BranchRow) {
    setAcik({ id: b.id, name: b.name, kind: b.kind, posSource: b.posSource, openedOn: b.openedOn ?? "", active: b.active, posRate: oranMetni(b.posRate, dil), email: emails[b.id] ?? "", country: b.country });
  }

  /** Açık / kapalı, tür ve kasa programı gitmez: Yönetim konsolunda değişir, sunucuda eskisi kalır */
  function kaydet(t: Taslak) {
    // Online kanalın kasası yok: POS oranı ve e-posta yalnız fiziksel şubede gider
    const fiziksel = t.kind === "fiziksel";
    const gonder = {
      id: t.id,
      name: t.name.trim(),
      openedOn: t.openedOn || null,
      ...(fiziksel ? { email: t.email.trim() } : {}),
      // POS oranı yalnız değiştiyse gider: sunucu onu bu aydan itibaren sürüm olarak yazar, başka bir alan değişirken
      // sütundaki (eski kalmış olabilecek) oran yeniden yazılmasın
      ...(fiziksel && t.posRate !== oranMetni(rows.find((b) => b.id === t.id)?.posRate, dil) ? { posRate: oranOf(t.posRate, dil) } : {}),
    };
    basla(async () => {
      const sonuc = await updateAction(gonder);
      if (!sonuc.ok) {
        toast.error(sonuc.error);
        return;
      }
      toast.success(m.guncellendi);
      setAcik(null);
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          icon={<Building2 />}
          title={m.baslik}
          description={m.aciklama}
          meta={<KonsolNotu href={konsol?.subeler ?? null} konu={m.acmakVeKurmak} />}
        />
        {rows.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {rows.map((b) => (
              <li key={b.id} className="flex items-center gap-2 pr-3 hover:bg-sunken">
                <button type="button" onClick={() => duzenle(b)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-3 pl-5 text-left text-sm">
                  <span className="shrink-0 text-ink-mute">{b.kind === "online" ? <Globe className="size-4" /> : <Building2 className="size-4" />}</span>
                  {/* İngilizcede Ayarlar düğmesi daha geniş: ad telefonda simgesinin yanında kalsın */}
                  <span className={`min-w-0 flex-1 ${dil === "en" ? "basis-32" : "basis-40"} font-medium text-ink`}>{b.name}</span>
                  <Badge tone={b.kind === "online" ? "blue" : "gray"}>{metin.tur[b.kind]}</Badge>
                  <span className="text-[13px] text-ink-soft">{metin.kasa[b.posSource]}</span>
                  {b.kind === "fiziksel" ? <span className="text-[13px] text-ink-mute tabular">{m.pos(oranMetni(b.posRate, dil))}</span> : null}
                  {b.openedOn ? <span className="text-[13px] text-ink-mute tabular">{m.acildi(shortDateTR(b.openedOn, dil))}</span> : null}
                  {b.active ? null : <Badge tone="amber">{m.kapali}</Badge>}
                  <code className="text-[12px] text-ink-mute">{b.id}</code>
                  {settingsText[b.id] ? <Badge tone="gray">{m.alicilar(settingsText[b.id])}</Badge> : null}
                  {parasutText[b.id] ? <Badge tone="gray">{m.parasut(parasutText[b.id])}</Badge> : null}
                  {/* Şube özellikleri (docs/SUBE.md › Şube özellikleri): karaoke tek şubede; kapalı özellikler ayrı çipte */}
                  {hasFeature(b, "karaoke") ? <Badge tone="violet">{featureLabel("karaoke", dil)}</Badge> : null}
                  {/* Uzun liste (çok özelliği kapalı mağaza) satıra sığmazsa alt satıra geçer: 1280 px'te de taşmaz */}
                  {offFeatures(b, dil) ? (
                    <Badge tone="gray" className="max-w-full whitespace-normal">
                      {m.kullanilmiyor(offFeatures(b, dil)!)}
                    </Badge>
                  ) : null}
                </button>
                {b.kind === "fiziksel" ? (
                  <ButtonLink href={`/panel/subeler/${encodeURIComponent(b.id)}`} variant="secondary" size="sm" className="shrink-0" aria-label={m.ayarlarEtiketi(b.name)}>
                    <Settings2 className="size-4" aria-hidden="true" /> {m.ayarlar}
                  </ButtonLink>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={m.bos} action={<KonsolNotu href={konsol?.subeler ?? null} konu={m.acmak} />} />
        )}
      </Card>

      {acik ? (
        <BranchDialog taslak={acik} konsolUrl={konsol?.sube[acik.id] ?? null} bekliyor={bekliyor} onClose={() => setAcik(null)} onSave={kaydet} />
      ) : null}
    </div>
  );
}

function BranchDialog({
  taslak,
  konsolUrl,
  bekliyor,
  onClose,
  onSave,
}: {
  taslak: Taslak;
  /** Şubenin Yönetim konsolundaki Şube işlemleri sayfası (yalnız asıl yöneticiye; öteki yöneticiye null) */
  konsolUrl: string | null;
  bekliyor: boolean;
  onClose: () => void;
  onSave: (t: Taslak) => void;
}) {
  const dil = useDil();
  const metin = useMetin(subeListeMetin);
  const m = metin.pencere;
  const [t, setT] = useState(taslak);
  // Pencere açıkken dil değişirse kutudaki oran aynı sayı kalır
  useYazimDili(dil, (yazildigi) =>
    setT((o) => {
      const oran = oranOf(o.posRate, yazildigi);
      return Number.isNaN(oran) ? o : { ...o, posRate: oranMetni(oran, dil) };
    }),
  );
  const sabit = FIXED_BRANCH_IDS.includes(t.id);
  const adHata = t.name.trim() ? null : m.adGerekli;
  const oranHata = t.kind === "fiziksel" ? posRateError(oranOf(t.posRate, dil), dil) : null;
  const epostaHata = t.kind === "fiziksel" && t.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email.trim()) ? m.epostaGecersiz : null;
  const hata = adHata ?? oranHata ?? epostaHata;

  return (
    <Dialog
      open
      onClose={onClose}
      title={t.name || taslak.name}
      description={m.kimlik(t.id)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={bekliyor}>
            {m.vazgec}
          </Button>
          <Button onClick={() => onSave(t)} disabled={bekliyor || !!hata}>
            {m.kaydet}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={m.ad} htmlFor="sube-ad" error={adHata}>
          <Input id="sube-ad" value={t.name} maxLength={BRANCH_NAME_MAX} autoFocus onChange={(e) => setT((o) => ({ ...o, name: e.target.value }))} />
        </Field>
        {t.kind === "fiziksel" ? (
          <Field
            label={m.oran}
            htmlFor="sube-pos-orani"
            error={oranHata}
            hint={posOraniIpucu(t.country, dil)}
          >
            <NumberInput id="sube-pos-orani" value={t.posRate} onChange={(e) => setT((o) => ({ ...o, posRate: e.target.value }))} />
          </Field>
        ) : null}
        <Field label={m.acilis} htmlFor="sube-acilis" hint={m.acilisIpucu}>
          <Input id="sube-acilis" type="date" value={t.openedOn} onChange={(e) => setT((o) => ({ ...o, openedOn: e.target.value }))} />
        </Field>
        {t.kind === "fiziksel" ? (
          <Field
            label={m.eposta}
            htmlFor="sube-eposta"
            error={epostaHata}
            hint={m.epostaIpucu}
          >
            <Input id="sube-eposta" type="email" inputMode="email" autoComplete="off" value={t.email} onChange={(e) => setT((o) => ({ ...o, email: e.target.value }))} />
          </Field>
        ) : null}
        {/* Salt okunur: tür, kasa programı ve açık / kapalı Yönetim konsolunda değişir (pencere bunları göndermez) */}
        <div className="space-y-2 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-ink-mute">{m.tur}</dt>
            <dd className="text-ink">{metin.tur[t.kind]}</dd>
            <dt className="text-ink-mute">{m.kasaProgrami}</dt>
            <dd className="text-ink">{metin.kasa[t.posSource]}</dd>
            <dt className="text-ink-mute">{m.durum}</dt>
            <dd className="text-ink">{t.active ? m.acik : m.kapali}</dd>
          </dl>
          <KonsolNotu href={konsolUrl} konu={sabit ? m.turVeKasa : m.kapatmak} />
        </div>
      </div>
    </Dialog>
  );
}
