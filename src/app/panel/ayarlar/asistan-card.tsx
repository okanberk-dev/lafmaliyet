import { AudioLines, ChevronRight } from "lucide-react";
import Link from "next/link";

import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { asistanKvkk } from "@/lib/asistan-kvkk";
import { HAFIZA_MAX } from "@/lib/assistant/hafiza";
import { STANDING_DAY_CHOICES, STANDING_MAX_ACTIVE, STANDING_MAX_DAYS, STANDING_MAX_RECORDS, STANDING_TOOLS, standingNeedsBranch } from "@/lib/assistant/kalici-izin";
import { OP_META } from "@/lib/assistant/op-contract";
import type { BranchRow } from "@/lib/branches";
import { weekdayShort } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { ANA_PARA_BICIMI } from "@/lib/para";
import { todayTR } from "@/lib/reminders";
import { loadAsistanSesAyari } from "@/server/asistan-ses/ayar";
import { asistanSesOrtamDurumu, AYLIK_TAVAN_EN_AZ_USD, AYLIK_TAVAN_EN_COK_USD, AYLIK_UYARI_USD } from "@/server/asistan-ses/bayrak";
import { ayKirilimSatirlari, ayMaliyeti, sesAyToplami } from "@/server/asistan-ses/kayit";
import { kurulumYetkisi } from "@/server/asistan-ses/kurulum-dugmesi";
import { kurulumKarti } from "@/server/asistan-ses/kurulum-sunucu";
import { maliyetKarti, maliyetKirilimi, type KirilimKalemi } from "@/server/asistan-ses/maliyet";
import { izinDuragi } from "@/server/asistan-acik";
import { sesHarcamasi, tavanDoldu } from "@/server/asistan-ses/tavan";
import { listMemory } from "@/server/asistan-hafiza";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { izinSubeleri, izinUrunleri, listStanding, standingViews } from "@/server/kalici-izin-kayit";

import { AsistanHafizasi } from "./asistan-hafiza";
import { AsistanIzinleri } from "./asistan-izinleri";
import { asistanKartMetin } from "./asistan-metin";
import { AsistanKurulum } from "./asistan-kurulum";
import { AsistanSettingsForm } from "./asistan-settings";
import { SectionCard } from "./section-card";
import { usdText } from "./summaries";

/** Ortam satırları, sırasıyla (değerleri hiçbir yerde gösterilmez: yalnız var / yok) */
const ORTAM = ["apiAnahtari", "ajanKimligi", "webhookGizlisi", "aracGizlisi", "oturumAnahtari"] as const;

/** Eşiğe yakınlığın çubuğu ve metni */
const ESIK_TONU = { asildi: "bg-bad", yakin: "bg-warn", uzak: "bg-good" } as const;

/** Kırılımın küçük tablosu: ad, görüşme, kredi, USD tahmini */
function KirilimTablosu({ baslik, kalemler, ad, dil }: { baslik: string; kalemler: KirilimKalemi[]; ad: (k: KirilimKalemi) => string; dil: Dil }) {
  const { num } = ortakBicim(dil);
  const m = asistanKartMetin(dil);
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[13px] font-medium text-ink">{baslik}</p>
      <table className="w-full text-[13px] tabular-nums">
        <tbody>
          {kalemler.map((k) => (
            <tr key={k.ad} className="border-t border-line first:border-t-0">
              <td className="truncate py-1 pr-2 text-ink">{ad(k)}</td>
              <td className="py-1 pr-2 text-right text-ink-mute">{num(k.gorusme)}</td>
              <td className="py-1 pr-2 text-right text-ink-mute">{m.kirilim.kredi(num(Math.round(k.kredi)))}</td>
              <td className="py-1 text-right text-ink">{k.usd === null ? "–" : usdText(k.usd, dil)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Kalıcı izinler (docs/ASISTAN-ISLEMLER.md § 1.24): yalnız asıl yönetici görür, verir ve kapatır. Liste okunamazsa kart açılır */
async function KaliciIzinler({ meId, subeler, dil }: { meId: number; subeler: readonly BranchRow[]; dil: Dil }) {
  const okunamadi = (e: unknown) => {
    console.error("Asistanın kalıcı izinleri okunamadı", e instanceof Error ? e.name : "hata");
    return null;
  };
  const [izinler, urunler, hal] = await Promise.all([
    listStanding()
      .then((rows) => standingViews(rows, meId, dil))
      .catch(okunamadi),
    izinUrunleri().catch(okunamadi),
    izinDuragi()
      .then((durak) => ({ durak }))
      .catch(okunamadi),
  ]);
  return (
    <AsistanIzinleri
      izinler={hal && izinler}
      durak={hal?.durak ?? null}
      secenekler={{
        isler: STANDING_TOOLS.map((tool) => ({ tool, sube: standingNeedsBranch(tool), para: OP_META[tool].money })),
        subeler: izinSubeleri(subeler).map((b) => ({ id: b.id, name: b.name })),
        urunler: urunler ?? [],
        gunler: weekdayShort(dil),
        sureler: STANDING_DAY_CHOICES,
        enCokKayit: STANDING_MAX_RECORDS,
        enCokIzin: STANDING_MAX_ACTIVE,
        enCokGun: STANDING_MAX_DAYS,
        simge: ANA_PARA_BICIMI.simge,
      }}
    />
  );
}

/**
 * Ayarlar › Asistan (docs/ASISTAN-SES.md › Ayarlar): sesli ve yazılı asistanın aç / kapat, deneme modu ve şubesi, roller,
 * günlük sınır, mikrofon, sesin aylık harcama sınırı (yalnız asıl yönetici); bu ayın maliyeti (görüşme kaydından; günlük, kişi ve kanal kırılımı, 100 USD uyarı eşiğine
 * yakınlık; yeni dış çağrı yok), ortam hazır mı (yalnız var / yok) ve kısa aydınlatma metni (KVKK). Yalnız yönetici
 * (Ayarlar sayfası yöneticinin). Sesli asistanın kurulumu (asistan-kurulum.tsx): durumu her yönetici görür, düğme yalnız
 * asıl yöneticide; sayfa açılırken ses hizmetine sorulmaz. Görüşmeler ayrı ekranda (/panel/ayarlar/asistan-gorusmeleri).
 *
 * Panel asistanının hafızası da burada (docs/ASISTAN-ISLEMLER.md § 1.21): kişi oturumdan, yalnız kendi kayıtları. Kalıcı
 * izinler (§ 1.24) yalnız asıl yöneticide.
 */
export async function AsistanCard({ dil = "tr" }: { dil?: Dil }) {
  const me = await requireAdmin();
  const now = new Date();
  const m = asistanKartMetin(dil);
  const { num, pct, tarih } = ortakBicim(dil);
  const kvkk = asistanKvkk(dil);
  const [ayar, ay, satirlar, subeler, hafiza, kurulum, ses] = await Promise.all([
    loadAsistanSesAyari(),
    ayMaliyeti(getDb(), now).catch((e) => {
      console.error("Asistan maliyeti okunamadı", e instanceof Error ? e.name : "hata");
      return null;
    }),
    ayKirilimSatirlari(getDb(), now).catch((e) => {
      console.error("Asistan maliyet ayrıntısı okunamadı", e instanceof Error ? e.name : "hata");
      return null;
    }),
    listBranches(),
    listMemory(me.id).catch((e) => {
      console.error("Asistanın hafızası okunamadı", e instanceof Error ? e.name : "hata");
      return null;
    }),
    kurulumKarti(me).catch((e) => {
      console.error("Asistanın kurulumu okunamadı", e instanceof Error ? e.name : "hata");
      return null;
    }),
    sesAyToplami(getDb(), now).catch((e) => {
      console.error("Sesin harcaması okunamadı", e instanceof Error ? e.name : "hata");
      return null;
    }),
  ]);
  const ortam = asistanSesOrtamDurumu(process.env);
  const eksik = ORTAM.filter((k) => !ortam[k]);
  const kart = ay ? maliyetKarti(ay, ayar.binKrediUsd, undefined, dil) : null;
  const kirilim = satirlar ? maliyetKirilimi(satirlar, ayar.binKrediUsd, now, undefined, dil) : null;
  const esik = kirilim?.esik;
  const denemeSubesi = ayar.denemeSubesi ? subeler.find((b) => b.id === ayar.denemeSubesi)?.name ?? null : null;
  const summary = !ayar.enabled ? m.ozet.kapali : ayar.deneme ? m.ozet.deneme(denemeSubesi) : m.ozet.acik;
  const uyariEsigi = num(AYLIK_UYARI_USD);
  return (
    <SectionCard
      id="asistan"
      icon={<AudioLines />}
      title={m.baslik}
      summary={summary}
      description={m.aciklama}
    >
      <CardContent className="space-y-4">
        <AsistanSettingsForm
          initial={{ ...ayar }}
          subeler={subeler.filter((b) => b.active).map((b) => ({ id: b.id, name: b.name }))}
          tavan={{ enAz: AYLIK_TAVAN_EN_AZ_USD, enCok: AYLIK_TAVAN_EN_COK_USD, degisir: kurulumYetkisi(me, process.env) }}
        />
        {kurulum ? <AsistanKurulum {...kurulum} tarih={kurulum.zaman ? tarih(todayTR(new Date(kurulum.zaman))) : null} /> : null}
        <AsistanHafizasi satirlar={hafiza} enCok={HAFIZA_MAX} />
        {isAnaAdmin(me) ? <KaliciIzinler meId={me.id} subeler={subeler} dil={dil} /> : null}
        <div className="space-y-1 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
          <p className="text-ink">
            <span className="text-ink-mute">{m.maliyet.buAy}</span> {kart ? kart.satir : m.maliyet.okunamadi}
            {kart?.usd !== null && kart?.usd !== undefined ? `${m.maliyet.yaklasik(usdText(kart.usd, dil))}${kart.kaynak === "elevenlabs" ? m.maliyet.bildirilen : ""}` : ""}
          </p>
          <p className="text-[13px] text-ink-mute">{ses ? m.maliyet.ses(usdText(sesHarcamasi(ses, ayar.binKrediUsd), dil), num(ayar.aylikTavanUsd)) : m.maliyet.sesOkunamadi}</p>
          {kart?.oranGerekli ? <p className="text-[13px] text-ink-mute">{m.maliyet.oranGerekli}</p> : null}
          <p className="text-[13px] text-ink-mute">
            {m.maliyet.esik(uyariEsigi)}
            {esik?.oran !== null && esik?.oran !== undefined ? m.maliyet.esigeGore(pct(esik.oran, 0)) : ""}
            {esik?.aySonu !== null && esik?.aySonu !== undefined ? m.maliyet.aySonu(usdText(esik.aySonu, dil)) : ""}.
          </p>
          {esik?.oran !== null && esik?.oran !== undefined && esik.durum ? (
            <div
              className="h-1.5 overflow-hidden rounded-full bg-panel-deep"
              role="progressbar"
              aria-label={m.maliyet.yakinlik}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(esik.oran * 100))}
            >
              <div className={`h-full rounded-full ${ESIK_TONU[esik.durum]}`} style={{ width: `${Math.min(100, Math.round(esik.oran * 100))}%` }} />
            </div>
          ) : null}
        </div>
        {ses && tavanDoldu(ses, ayar) ? <Notice tone="warn" size="sm" risk="para" title={m.maliyet.sesDoldu(num(ayar.aylikTavanUsd))} /> : null}
        {esik?.durum === "yakin" ? (
          <Notice tone="neutral" size="sm" risk="para" title={m.maliyet.yaklasiyor(uyariEsigi)} />
        ) : null}
        {kirilim && kirilim.gunler.length ? (
          <details className="rounded-card px-4 py-3 text-sm ring-1 ring-line">
            <summary className="cursor-pointer font-medium text-ink">{m.kirilim.baslik}</summary>
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              <KirilimTablosu baslik={m.kirilim.kanal} kalemler={kirilim.kanallar} ad={(k) => (m.kirilim.kanallar as Record<string, string>)[k.ad] ?? k.ad} dil={dil} />
              <KirilimTablosu baslik={m.kirilim.kisi} kalemler={kirilim.kisiler} ad={(k) => k.ad} dil={dil} />
              <KirilimTablosu baslik={m.kirilim.gun} kalemler={kirilim.gunler} ad={(k) => tarih(k.ad)} dil={dil} />
            </div>
            <p className="mt-2 text-[12px] text-ink-mute">{m.kirilim.not}</p>
          </details>
        ) : null}
        {kart?.uyari ? <Notice tone="warn" size="sm" risk="para" title={m.maliyet.gecti(uyariEsigi)} /> : null}
        {eksik.length ? (
          <Notice
            tone="neutral"
            size="sm"
            title={m.ortamEksik}
            tech={m.ortamEksikTeknik(eksik.map((k) => m.ortam[k]).join(", "), "docs/ASISTAN-SES.md")}
          />
        ) : (
          <p className="text-[13px] text-ink-mute">{m.ortamHazir}</p>
        )}
        <ul className="grid gap-x-4 gap-y-1 text-[13px] text-ink-mute sm:grid-cols-2">
          {ORTAM.map((k) => (
            <li key={k}>
              {m.ortam[k]}: <span className={ortam[k] ? "text-good" : "text-bad"}>{ortam[k] ? m.var : m.yok}</span>
            </li>
          ))}
        </ul>
        <Link href="/panel/ayarlar/asistan-gorusmeleri" className="inline-flex items-center gap-1 text-sm font-medium text-ink underline-offset-4 hover:underline">
          {m.gorusmeler} <ChevronRight className="size-4" />
        </Link>
        <div className="space-y-1 rounded-card bg-surface px-4 py-3 ring-1 ring-line">
          <p className="text-[13px] font-medium text-ink">{kvkk.baslik}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] leading-5 text-pretty text-ink-mute">
            {kvkk.maddeler.map((madde) => (
              <li key={madde}>{madde}</li>
            ))}
          </ul>
        </div>
      </CardContent>
    </SectionCard>
  );
}
