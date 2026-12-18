import {
  ArrowRight,
  ArrowRightLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock3,
  Info,
  KeyRound,
  ListChecks,
  MonitorUp,
  Power,
  RefreshCw,
  Store,
  TriangleAlert,
  UserPlus,
  Wand2,
  Wifi,
  WifiOff,
  Zap,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { dayMonthYearTR } from "@/lib/asilpos/switch";
import { dateTimeTR } from "@/lib/format";
import { KONSOL_SIHIRBAZLARI, type DikkatMaddesi, type DikkatTonu, type GenelDurum, type KonsolSihirbazi, type SubeKarti } from "@/lib/konsol-durum";
import { cn } from "@/lib/utils";
import { KONSOL_LISANS_YOLU, KONSOL_SUBELER_YOLU } from "@/lib/yonetim-host";

/*
 * Genel durum'un parçaları (sayfa: page.tsx; türetme saf: src/lib/konsol-durum.ts). Renk yalnız anlam için: turuncu
 * "şimdi" (çevrimiçi noktası), durum hapları yumuşak zeminde ve her biri simge ve metinle. Sayfada tek büyük rakam
 * (çevrimiçi kasa); öbür sayılar küçük ve tablo rakamıyla.
 */

/** Kasa sayısı: çevrimiçi / toplam (Uzaktan'a ulaşılamazsa panelin bildiği kurulu kasa); yanında üç küçük sayı */
export function Ozet({ d }: { d: GenelDurum }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <Card className="justify-between gap-6 p-5">
        <div className="flex items-center gap-2 text-[13px] font-medium text-ink-mute">
          {d.kasalar ? (
            <span className="relative flex size-2.5" aria-hidden="true">
              <span className="absolute inset-0 animate-ping rounded-full bg-accent opacity-40 motion-reduce:animate-none" />
              <span className="relative size-2.5 rounded-full bg-accent" />
            </span>
          ) : null}
          {d.kasalar ? "Çevrimiçi kasa" : "Kurulu kasa"}
        </div>
        <div>
          {d.kasalar ? (
            <p className="flex items-baseline gap-2 tabular">
              <span className="text-[56px] leading-none font-semibold tracking-tight text-ink">{d.kasalar.cevrimici}</span>
              <span className="text-2xl font-medium text-ink-mute">/ {d.kasalar.toplam}</span>
              <span className="sr-only">kasa çevrimiçi</span>
            </p>
          ) : (
            <p className="text-[56px] leading-none font-semibold tracking-tight text-ink tabular">{d.kuruluKasa}</p>
          )}
          {d.kasalar ? (
            <p className="mt-3 text-[13px] leading-5 text-ink-mute">
              {d.kasalar.toplam ? "Açık şubelerin kasaları, AsilPOS Uzaktan'a göre." : "AsilPOS Uzaktan'da bu şubelere bağlı kasa yok."}
            </p>
          ) : (
            <div className="mt-4">
              <Notice
                tone="warn"
                size="sm"
                title="Kasaların çevrimiçi bilgisi alınamadı"
                text={d.uzaktanHatasi ?? undefined}
                action={
                  <Link href={KONSOL_LISANS_YOLU} className="font-medium text-accent-ink underline underline-offset-2">
                    Lisans ve güncelleme
                  </Link>
                }
              />
            </div>
          )}
        </div>
      </Card>
      <Card className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Sayi etiket="Açık şube" deger={d.acikSube} alt={d.kapaliSube ? `${d.kapaliSube} kapalı şube` : "Kapalı şube yok"} />
        <Sayi
          etiket="Son sürüm"
          deger={d.surum?.surum ?? "Bilinmiyor"}
          alt={d.surum ? (d.surum.toplam ? `${d.surum.kasa} / ${d.surum.toplam} kasa bu sürümde` : "Bağlı kasa yok") : "Kanal bilgisi alınamadı"}
        />
        <Sayi etiket="Yönetici" deger={d.yoneticiSayisi} alt="Etkin hesap" />
      </Card>
    </div>
  );
}

function Sayi({ etiket, deger, alt }: { etiket: string; deger: string | number; alt: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 px-5 py-4 sm:flex-col sm:items-start sm:justify-center sm:py-5">
      <p className="text-[13px] font-medium text-ink-mute">{etiket}</p>
      <div className="min-w-0 text-right sm:text-left">
        <p className="truncate text-[28px] leading-9 font-medium tracking-tight text-ink tabular">{deger}</p>
        <p className="truncate text-[13px] text-ink-mute">{alt}</p>
      </div>
    </div>
  );
}

const DIKKAT: Record<DikkatTonu, { simge: LucideIcon; etiket: string; kuyu: string; rozet: "red" | "amber" | "blue" }> = {
  bad: { simge: CircleAlert, etiket: "Önemli", kuyu: "bg-bad-soft text-bad-ink", rozet: "red" },
  warn: { simge: TriangleAlert, etiket: "Dikkat", kuyu: "bg-warn-soft text-warn-ink", rozet: "amber" },
  info: { simge: Info, etiket: "Bilgi", kuyu: "bg-info-soft text-info", rozet: "blue" },
};

/** Dikkat isteyenler: kırmızı önce; her maddede düzeltildiği yere tek bağlantı */
export function DikkatListesi({ maddeler }: { maddeler: DikkatMaddesi[] }) {
  return (
    <Card>
      <CardHeader
        icon={<ListChecks />}
        title="Dikkat isteyenler"
        description="Kasalar, şube kurulumu ve yönetici hesapları. Her maddede düzeltileceği yere bağlantı var."
        meta={maddeler.length ? <span className="tabular">{maddeler.length} madde</span> : null}
      />
      {maddeler.length ? (
        <ul className="flex flex-col gap-2 px-3 pb-3">
          {maddeler.map((m) => {
            const t = DIKKAT[m.ton];
            return (
              <li key={`${m.tur}:${m.baslik}`} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card bg-panel px-4 py-3.5">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", t.kuyu)}>
                  <t.simge className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-ink">{m.baslik}</span>
                    <Badge tone={t.rozet}>{t.etiket}</Badge>
                  </p>
                  <p className="mt-0.5 text-[13px] leading-5 text-ink-mute">{m.metin}</p>
                </div>
                <MaddeBaglantisi m={m} />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mx-3 mb-3 flex items-center gap-3 rounded-card bg-panel px-4 py-4" role="status">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-good-soft text-good-ink">
            <CircleCheck className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Her şey yolunda</p>
            <p className="text-[13px] text-ink-mute">Bir kasa susarsa ya da bir kurulum yarım kalırsa burada görünür.</p>
          </div>
        </div>
      )}
    </Card>
  );
}

function MaddeBaglantisi({ m }: { m: DikkatMaddesi }) {
  const sinif =
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-surface px-4 text-[13px] font-medium text-ink ring-1 ring-line-strong ring-inset transition-colors hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none max-sm:w-full max-sm:justify-center";
  const ic = (
    <>
      {m.eylem}
      <ArrowRight className="size-4" aria-hidden="true" />
    </>
  );
  // Hesabım panelin sayfası: tam sayfa geçiş (başka adres)
  return m.dis ? (
    <a href={m.href} className={sinif} aria-label={`${m.baslik}: ${m.eylem} (Asil yönetim paneli)`}>
      {ic}
    </a>
  ) : (
    <Link href={m.href} className={sinif} aria-label={`${m.baslik}: ${m.eylem}`}>
      {ic}
    </Link>
  );
}

const SIHIRBAZ_SIMGESI: Record<KonsolSihirbazi["simge"], LucideIcon> = {
  sube: Store,
  hizli: Zap,
  tasi: MonitorUp,
  yonetici: UserPlus,
  kapat: Power,
  guncelle: RefreshCw,
  gecis: ArrowRightLeft,
};

/** Sihirbazlar: konsolun adım adım akışları (liste src/lib/konsol-durum.ts KONSOL_SIHIRBAZLARI) */
export function Sihirbazlar() {
  return (
    <Card>
      <CardHeader icon={<Wand2 />} title="Sihirbazlar" description="Adım adım işler." />
      <ul className="flex flex-col gap-2 px-3 pb-3">
        {KONSOL_SIHIRBAZLARI.map((s) => {
          const Simge = SIHIRBAZ_SIMGESI[s.simge];
          return (
            <li key={s.id}>
              <Link
                href={s.href}
                className="group flex min-h-[60px] items-center gap-3 rounded-card bg-panel px-4 py-3 transition-colors hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-ink">
                  <Simge className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">{s.baslik}</span>
                  <span className="block text-[13px] leading-5 text-ink-mute">{s.aciklama}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-mute transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const KART_SIMGESI: Record<string, LucideIcon> = {
  "Çevrimiçi": Wifi,
  "Çevrimdışı": WifiOff,
  "Kasa kurulu": CircleCheck,
  "Kurulum bekliyor": Clock3,
  "Lisans etkin değil": KeyRound,
};

/** Açık fiziksel şubelerin kartları: durum hapı (simge ve metin), sürüm, son görülme, son gün sonu */
export function SubeKartlari({ kartlar }: { kartlar: SubeKarti[] }) {
  return (
    <section aria-labelledby="gd-subeler">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="gd-subeler" className="text-base font-semibold tracking-tight text-ink">
          Şubeler
        </h2>
        <Link href={KONSOL_SUBELER_YOLU} className="inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-accent-ink underline-offset-2 hover:underline">
          Şubeler ve kasalar
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      {kartlar.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {kartlar.map((k) => {
            const Simge = KART_SIMGESI[k.durum] ?? CircleDashed;
            return (
              <li key={k.id}>
                <Link
                  href={k.href}
                  aria-label={`${k.ad}: ${k.durum}, şube işlemleri`}
                  className="group flex h-full flex-col gap-4 rounded-card bg-panel p-5 transition-shadow hover:ring-1 hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 truncate text-[15px] font-semibold text-ink">{k.ad}</p>
                    <Badge tone={k.ton}>
                      <Simge className="size-3.5" aria-hidden="true" />
                      {k.durum}
                    </Badge>
                  </div>
                  <dl className="grid gap-1.5 text-[13px]">
                    <Satir ad="Kasa sürümü" deger={k.surum ?? "Bilinmiyor"} />
                    <Satir ad="Son görülme" deger={k.sonGorulme ? dateTimeTR(new Date(k.sonGorulme)) : "Bilinmiyor"} />
                    <Satir ad="Son gün sonu" deger={k.sonGun ? dayMonthYearTR(k.sonGun) : "Henüz gelmedi"} />
                  </dl>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Card className="items-start gap-1 p-5">
          <p className="text-sm font-semibold text-ink">Henüz açık fiziksel şube yok</p>
          <p className="text-[13px] text-ink-mute">Yeni şube ile ilk şubeyi açın; kasası burada görünür.</p>
        </Card>
      )}
    </section>
  );
}

function Satir({ ad, deger }: { ad: string; deger: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-mute">{ad}</dt>
      <dd className="truncate text-right font-medium text-ink tabular">{deger}</dd>
    </div>
  );
}

/** Veri gelirken: aynı yerleşimde gri kutular */
export function OzetIskeleti() {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-busy="true" aria-label="Yükleniyor">
      <Skeleton className="h-[184px] rounded-card" />
      <Skeleton className="h-[184px] rounded-card max-sm:h-[228px]" />
    </div>
  );
}

export function ListeIskeleti({ satir = 3 }: { satir?: number }) {
  return (
    <div className="space-y-2.5 rounded-card bg-panel p-5" aria-busy="true" aria-label="Yükleniyor">
      <div className="h-6 w-40 animate-pulse rounded-full bg-sunken" />
      {Array.from({ length: satir }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-card bg-sunken" />
      ))}
    </div>
  );
}
