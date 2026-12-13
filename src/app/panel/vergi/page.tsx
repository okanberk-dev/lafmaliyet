import { CalendarClock, CalendarDays, Check, Percent, Plus, Scale, Users } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { HashScroll } from "@/components/panel/hash-scroll";
import { PageHeader } from "@/components/panel/page-header";
import { tipKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { tl } from "@/lib/format";
import { todayTR } from "@/lib/reminders";
import type { KartKey, TakvimKarti, VergiKarti } from "@/lib/vergi/kartlar";
import { requireAdmin } from "@/server/auth/dal";
import { loadVergiEkrani } from "@/server/data/vergi";

import { SirketSecimi } from "./sirket-secimi";

export const metadata: Metadata = { title: "Vergi" };

const PATH = "/panel/vergi";
const TITLE = "Vergi";
const DESCRIPTION = "Geçen ayın KDV'si ve maaş vergileri, yılın kâr vergisi, geçici vergi ve önümüzdeki 60 günün vergi takvimi.";
const MORE =
  "Rakamlar paneldeki veriden tahmindir: kâr Gelir-gider'in kârı, KDV kasa cirosunun ve faturaların KDV'si, maaş vergileri personel bordrosu. Tutarlar 100 ₺'ye yuvarlanır; kesin rakam ve beyan muhasebecinizde. Panel Ödemeler'e kendiliğinden tutar yazmaz.";

const IKON: Record<KartKey, ReactNode> = { kdv: <Percent />, kar: <Scale />, gecici: <CalendarClock />, maas: <Users /> };

/**
 * Sade Vergi ekranı (14 Aralık 2026, sahibin isteği; docs/VERGI.md): sekmesiz, beş kart (KDV, yılın kâr vergisi, geçici
 * vergi, maaş vergileri ve SGK, vergi takvimi). Yalnız yönetici (sayfa requireAdmin; müdür ve personeli proxy ana ekranına
 * götürür). Firma geneli: veri seçili şubeden bağımsız Türk lirasıyla çalışan şubelerin toplamı; para birimi Türk lirası
 * olmayan ya da Türkiye dışındaki şube seçiliyken kapalı (tipKapisi: TIPLI_EKRANLAR ve EKRAN_PARA_SINIFI). Görünüm modeli
 * src/lib/vergi/kartlar.ts, veri src/server/data/vergi.ts
 */
export default function VergiPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path={PATH} title={TITLE} description={DESCRIPTION} more={MORE} />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <VergiContent />
    </Suspense>
  );
}

async function VergiContent() {
  await requireAdmin();
  const kapali = await tipKapisi("/panel/vergi", { admin: true });
  if (kapali) {
    return (
      <>
        <PageHeader path={PATH} title={TITLE} description={DESCRIPTION} />
        {kapali}
      </>
    );
  }
  const e = await loadVergiEkrani();
  return (
    <>
      <PageHeader path={PATH} title={TITLE} description={DESCRIPTION} more={MORE} meta={e.firmaNotu} />
      {/* ⌘K "KDV tahmini" (#kdv) ve "Geçici vergi" (#gecici) başka sayfadan gelince içerik akınca iner */}
      <HashScroll />
      <div className="space-y-4 lg:space-y-6" data-vergi-ekrani>
        {e.uyari ? <Notice tone="warn" size="sm" title="Yılın vergi değerleri eksik" text={e.uyari} /> : null}
        {e.sirket.tip ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-mute">
            <span>
              Şirket tipi: <span className="font-medium text-ink">{e.sirket.ad}</span>
            </span>
            <ButtonLink href="/panel/ayarlar#sirket" size="sm" variant="ghost">
              Değiştir
            </ButtonLink>
          </div>
        ) : (
          <SirketSecimi saved={e.sirket.ayar} today={todayTR()} />
        )}
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
          {e.kartlar.map((k) => (
            <Kart key={k.key} k={k} tahmin={e.tahminNotu} tipYok={!e.sirket.tip} />
          ))}
          <Takvim t={e.takvim} tahmin={e.tahminNotu} />
        </div>
      </div>
    </>
  );
}

/** Kartın altı: tahmin notu ve tek satırlık "Nasıl hesaplandı" (açılır; JavaScript'siz) */
function KartAlti({ tahmin, nasil }: { tahmin: string; nasil?: string }) {
  return (
    <div className="mt-auto space-y-1 border-t border-line px-5 py-3 text-[13px] text-ink-mute">
      <p>{tahmin}</p>
      {nasil ? (
        <details className="group/h">
          <summary className="inline-flex cursor-pointer list-none items-center font-medium text-ink-soft underline decoration-current/40 underline-offset-2 outline-none select-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            Nasıl hesaplandı
          </summary>
          <p className="mt-1 leading-5 text-ink-soft">{nasil}</p>
        </details>
      ) : null}
    </div>
  );
}

function Kart({ k, tahmin, tipYok }: { k: VergiKarti; tahmin: string; tipYok: boolean }) {
  const secin = tipYok && (k.key === "kar" || k.key === "gecici");
  return (
    <Card id={k.key} className="scroll-mt-20" data-vergi-karti={k.key}>
      <CardHeader icon={IKON[k.key]} title={k.baslik} description={k.donem} />
      <CardContent className="space-y-4">
        <div>
          <p className="text-[13px] text-ink-mute">{k.tutarEtiketi}</p>
          {k.tutar !== null ? (
            <p className="text-2xl leading-8 font-semibold tracking-tight text-ink tabular" data-tutar>
              {tl(k.tutar)}
            </p>
          ) : secin ? (
            <ButtonLink href="#sirket-sec" size="sm" variant="secondary" className="mt-1.5">
              {k.rakamsiz}
            </ButtonLink>
          ) : (
            <p className="mt-0.5 text-sm text-ink">{k.rakamsiz}</p>
          )}
        </div>
        {k.satirlar.length ? (
          <dl className="divide-y divide-line">
            {k.satirlar.map((s) => (
              <div key={s.etiket} className="py-2">
                <div className="flex items-baseline justify-between gap-4 text-sm">
                  <dt className="text-ink-mute">{s.etiket}</dt>
                  <dd className="text-right text-ink tabular">{s.tutar === null ? "–" : tl(s.tutar)}</dd>
                </div>
                {s.not ? <p className="mt-0.5 text-xs leading-5 text-ink-mute">{s.not}</p> : null}
              </div>
            ))}
          </dl>
        ) : null}
        {k.sonGunler.length ? (
          <div>
            <p className="text-[13px] font-medium text-ink-soft">Son gün</p>
            <ul className="mt-1 space-y-1 text-sm">
              {k.sonGunler.map((g) => (
                <li key={g.etiket} className="flex flex-wrap justify-between gap-x-4">
                  <span className="text-ink-mute">{g.etiket}</span>
                  <span className="text-ink">{g.metin}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {k.notlar.length ? (
          <ul className="space-y-1 text-xs leading-5 text-ink-mute">
            {k.notlar.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      <KartAlti tahmin={tahmin} nasil={k.nasil} />
    </Card>
  );
}

function Takvim({ t, tahmin }: { t: TakvimKarti; tahmin: string }) {
  return (
    <Card id="takvim" className="scroll-mt-20 lg:col-span-2" data-vergi-karti="takvim">
      <CardHeader icon={<CalendarDays />} title={t.baslik} description={`Önümüzdeki ${t.gun} gün; son gün iş gününe göre.`} />
      <CardContent className="space-y-3">
        {t.satirlar.length ? (
          <ul className="divide-y divide-line">
            {t.satirlar.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{r.baslik}</p>
                  <p className="text-xs leading-5 text-ink-mute">
                    {r.donem} · son gün {r.gunMetni}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {r.tutar !== null ? <span className="text-sm text-ink tabular">{tl(r.tutar)}</span> : null}
                  {r.odemelerde ? (
                    <ButtonLink href={r.href} size="sm" variant="ghost">
                      <Check size={16} aria-hidden="true" />
                      Ödemeler&apos;de var
                    </ButtonLink>
                  ) : (
                    <ButtonLink href={r.href} size="sm" variant="secondary">
                      <Plus size={16} aria-hidden="true" />
                      Ödemeler&apos;e ekle
                    </ButtonLink>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-mute">Önümüzdeki {t.gun} günde vergi günü yok.</p>
        )}
        {t.notlar.length ? (
          <ul className="space-y-1 text-xs leading-5 text-ink-mute">
            {t.notlar.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      <KartAlti tahmin={tahmin} nasil="Kanundaki gün; hafta sonuna ya da resmî tatile düşerse izleyen iş günü (VUK 18). Ödemeler'de aynı türde, o ayı karşılayan etkin hatırlatıcı varsa satır onu gösterir; yoksa şablonla eklenir." />
    </Card>
  );
}
