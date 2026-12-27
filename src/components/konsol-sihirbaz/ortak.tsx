"use client";

import { ArrowLeft, ArrowRight, Check, CircleCheck, CircleDashed, Clock3, Hand, Info, Lock, type LucideIcon } from "lucide-react";
import type { FormEvent, ReactNode } from "react";

import { useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { isNextSubmit, WizardLayout, type Wizard, type WizardStep } from "@/components/ui/wizard";
import type { GecisMaddesiDurumu } from "@/lib/konsol-sihirbazlari";
import { cn } from "@/lib/utils";
import { YONETIM_YOLU } from "@/lib/yonetim-host";

import { sihirbazMetin } from "./metin";

/*
 * Konsol sihirbazlarının ortak parçaları (sihirbazlar: bu klasör; kurallar src/lib/konsol-sihirbazlari.ts): çerçeve
 * (adım şeridi, adımın gövdesi, altta Geri / İleri), adım başlığı, şube seçim kartları ve kontrol listesinin satırı.
 * Görünüş şube açma sihirbazıyla aynı (src/components/sube-sihirbazi): hairline çerçeveli kart, mürekkep ana düğme,
 * turuncu yalnız "şimdi" (geçilen adım, sıradaki iş), durum hapları yumuşak zeminde simge ve metinle. Metinler okuyanın
 * dilinde (metin.ts; docs/DIL.md); dil sağlayıcısı olmayan sayfada Türkçe.
 */

/**
 * Sihirbazın çerçevesi: tek form (Enter "İleri"ye basar), adım şeridi, altta Geri (ilk adımda Vazgeç: Genel durum) ve
 * sağda İleri ya da son adımın düğmesi (`son`). `izinli`: gidilebilecek en ileri adım (izinliAdim); şeritte de ötesine
 * atlanmaz. `onIleri` adımın denetimini yapıp ilerler; son adımın gönderimi `onBitir`
 */
export function SihirbazCercevesi({
  wizard,
  adimlar,
  izinli,
  ozet,
  onIleri,
  onBitir,
  son,
  kilitli,
  ileriNotu,
  children,
}: {
  wizard: Wizard;
  adimlar: readonly WizardStep[];
  izinli: number;
  ozet?: ReactNode;
  onIleri: () => void;
  onBitir?: () => void;
  /** Son adımın sağdaki düğmesi; yoksa son adımda sağda düğme yok */
  son?: ReactNode;
  kilitli?: boolean;
  /** İleri kapalıyken nedeni (düğmenin yanında, tek cümle) */
  ileriNotu?: string | null;
  children: ReactNode;
}) {
  const m = useMetin(sihirbazMetin).ortak;
  const sinirli: Wizard = { ...wizard, go: (n) => wizard.go(Math.min(n, izinli)), next: () => wizard.go(Math.min(wizard.index + 1, izinli)) };
  const ileriKapali = kilitli || wizard.index >= izinli;

  function gonder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (kilitli) return;
    if (isNextSubmit(e)) {
      if (!ileriKapali) onIleri();
      return;
    }
    // Az önce adım değişti: çift dokunuşun ikincisi bitirmeye düşmesin
    if (wizard.settling()) return;
    onBitir?.();
  }

  return (
    <form onSubmit={gonder} noValidate aria-busy={kilitli || undefined} className="rounded-card bg-panel p-4 ring-1 ring-card-line sm:p-6">
      <WizardLayout wizard={sinirli} steps={adimlar} phoneCounter={adimlar.length > 3} summary={ozet}>
        {children}
      </WizardLayout>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        {wizard.first ? (
          <ButtonLink href={YONETIM_YOLU} variant="ghost" className="max-sm:h-11">
            {m.vazgec}
          </ButtonLink>
        ) : (
          <Button type="button" variant="ghost" onClick={wizard.back} disabled={kilitli} className="max-sm:h-11">
            <ArrowLeft className="size-4" aria-hidden="true" /> {m.geri}
          </Button>
        )}
        {wizard.last ? (
          son
        ) : (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 max-sm:flex-1">
            {ileriKapali && ileriNotu ? <p className="text-[13px] text-ink-mute max-sm:order-last max-sm:w-full max-sm:text-right">{ileriNotu}</p> : null}
            <Button type="submit" value="next" disabled={ileriKapali} className="max-sm:h-11 max-sm:flex-1">
              {m.ileri} <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}

/** Adımın başlığı ve tek cümlelik açıklaması (sonda nokta yok başlıkta) */
export function AdimBasi({ baslik, aciklama }: { baslik: string; aciklama?: ReactNode }) {
  return (
    <div>
      <h2 className="text-lg font-semibold tracking-tight text-pretty text-ink">{baslik}</h2>
      {aciklama ? <p className="mt-1 max-w-[62ch] text-sm leading-6 text-ink-mute">{aciklama}</p> : null}
    </div>
  );
}

export interface SecimSecenegi {
  id: string;
  baslik: string;
  /** Kartın altındaki kısa satır */
  alt?: ReactNode;
  rozet?: ReactNode;
  /** Seçilemiyorsa nedeni (kart görünür, radyo odak sırasında kalır ama seçilmez) */
  kapali?: string | null;
}

/**
 * Seçim kartları (radyo): şube ya da seçenek. Seçili kart mürekkep halkalı, köşede turuncu onay; seçilemeyen kart soluk
 * ve nedeni yazılı (aria-describedby). Telefonda tek sütun
 */
export function SecimKartlari({ name, secenekler, secili, onSec, etiket, sutun = 2 }: { name: string; secenekler: readonly SecimSecenegi[]; secili: string | null; onSec: (id: string) => void; etiket: string; sutun?: 1 | 2 }) {
  return (
    <fieldset>
      <legend className="sr-only">{etiket}</legend>
      <div className={cn("grid gap-3", sutun === 2 && "sm:grid-cols-2")}>
        {secenekler.map((s) => {
          const on = secili === s.id;
          const neden = s.kapali ? `${name}-${s.id}-neden` : undefined;
          return (
            <label
              key={s.id}
              className={cn(
                "relative flex min-h-11 flex-col gap-1 rounded-card bg-surface p-4 pr-10 ring-1 ring-line transition-shadow has-focus-visible:ring-2 has-focus-visible:ring-accent/60",
                on && "ring-2 ring-ink",
                s.kapali ? "cursor-not-allowed" : "cursor-pointer hover:ring-line-strong",
                on && !s.kapali && "hover:ring-ink",
              )}
            >
              <input
                type="radio"
                name={name}
                className="sr-only"
                checked={on}
                aria-disabled={s.kapali ? true : undefined}
                aria-describedby={neden}
                onChange={() => {
                  if (!s.kapali) onSec(s.id);
                }}
              />
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cn("text-[15px] font-semibold tracking-tight", s.kapali ? "text-ink-mute" : "text-ink")}>{s.baslik}</span>
                {s.rozet}
              </span>
              {s.alt ? <span className="text-[13px] leading-5 text-ink-mute">{s.alt}</span> : null}
              {s.kapali ? (
                <span id={neden} className="text-[13px] leading-5 text-ink-soft">
                  {s.kapali}
                </span>
              ) : null}
              {on ? (
                <span aria-hidden="true" className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-accent text-on-accent">
                  <Check size={12} strokeWidth={3} />
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const DURUM: Record<GecisMaddesiDurumu, { simge: LucideIcon; kuyu: string; rozet: "green" | "orange" | "blue" | "gray" | "amber" }> = {
  tamam: { simge: CircleCheck, kuyu: "bg-good-soft text-good-ink", rozet: "green" },
  sirada: { simge: ArrowRight, kuyu: "bg-accent-soft text-accent-ink", rozet: "orange" },
  bekliyor: { simge: Clock3, kuyu: "bg-info-soft text-info", rozet: "blue" },
  kapali: { simge: Lock, kuyu: "bg-sunken text-ink-mute", rozet: "gray" },
  "istege-bagli": { simge: CircleDashed, kuyu: "bg-sunken text-ink-mute", rozet: "gray" },
  elle: { simge: Hand, kuyu: "bg-warn-soft text-warn-ink", rozet: "amber" },
  bilgi: { simge: Info, kuyu: "bg-info-soft text-info", rozet: "blue" },
};

/** Kontrol listesinin satırı: durum simgesi ve hapı (renk tek başına anlam taşımaz), başlık, tek cümle, altında eylem */
export function KontrolSatiri({ durum, baslik, metin, children }: { durum: GecisMaddesiDurumu; baslik: string; metin: ReactNode; children?: ReactNode }) {
  const d = DURUM[durum];
  const m = useMetin(sihirbazMetin).ortak;
  return (
    <li className="flex gap-3 rounded-card bg-surface px-4 py-3.5 ring-1 ring-line">
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", d.kuyu)}>
        <d.simge className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-ink">{baslik}</span>
            <Badge tone={d.rozet}>{m.durum[durum]}</Badge>
          </p>
          <p className="mt-0.5 text-[13px] leading-5 text-ink-mute">{metin}</p>
        </div>
        {children}
      </div>
    </li>
  );
}

/** Kısa bilgi listesi (ad: değer), gözden geçirme ve bağlantı durumu için. İki sütun kutunun genişliğine göre (dar yan özette alt alta) */
export function BilgiListesi({ satirlar }: { satirlar: readonly [string, ReactNode][] }) {
  return (
    <dl className="@container divide-y divide-line rounded-card bg-surface px-4 text-[13px] ring-1 ring-line">
      {satirlar.map(([k, v]) => (
        <div key={k} className="grid gap-x-4 gap-y-0.5 py-2.5 @md:grid-cols-[11rem_1fr]">
          <dt className="text-ink-mute">{k}</dt>
          <dd className="min-w-0 font-medium wrap-anywhere text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
