import { AudioLines, ChevronRight } from "lucide-react";
import Link from "next/link";

import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { ASISTAN_KVKK_BASLIGI, ASISTAN_KVKK_METNI } from "@/lib/asistan-kvkk";
import { dateTR, num, pct } from "@/lib/format";
import { loadAsistanSesAyari } from "@/server/asistan-ses/ayar";
import { asistanSesOrtamDurumu, AYLIK_UYARI_USD } from "@/server/asistan-ses/bayrak";
import { ayKirilimSatirlari, ayMaliyeti } from "@/server/asistan-ses/kayit";
import { maliyetKarti, maliyetKirilimi, type KirilimKalemi } from "@/server/asistan-ses/maliyet";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";

import { AsistanSettingsForm } from "./asistan-settings";
import { SectionCard } from "./section-card";
import { usdText } from "./summaries";

/** Ortam satırının adları (değerleri hiçbir yerde gösterilmez: yalnız var / yok) */
const ORTAM_ADLARI = [
  ["apiAnahtari", "Ses hizmetinin API anahtarı"],
  ["ajanKimligi", "Ajan kimliği"],
  ["webhookGizlisi", "Görüşme kaydının gizli değeri"],
  ["aracGizlisi", "Araç gizli değeri"],
  ["oturumAnahtari", "Oturum imza anahtarı"],
] as const;

const KANAL_ADLARI: Record<string, string> = { sesli: "Sesli", yazili: "Yazılı", bilinmiyor: "Bilinmiyor" };

/** Eşiğe yakınlığın çubuğu ve metni */
const ESIK_TONU = { asildi: "bg-bad", yakin: "bg-warn", uzak: "bg-good" } as const;

/** Kırılımın küçük tablosu: ad, görüşme, kredi, USD tahmini */
function KirilimTablosu({ baslik, kalemler, ad }: { baslik: string; kalemler: KirilimKalemi[]; ad: (k: KirilimKalemi) => string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[13px] font-medium text-ink">{baslik}</p>
      <table className="w-full text-[13px] tabular-nums">
        <tbody>
          {kalemler.map((k) => (
            <tr key={k.ad} className="border-t border-line first:border-t-0">
              <td className="truncate py-1 pr-2 text-ink">{ad(k)}</td>
              <td className="py-1 pr-2 text-right text-ink-mute">{num(k.gorusme)}</td>
              <td className="py-1 pr-2 text-right text-ink-mute">{num(Math.round(k.kredi))} kr.</td>
              <td className="py-1 text-right text-ink">{k.usd === null ? "–" : usdText(k.usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Ayarlar › Asistan (docs/ASISTAN-SES.md › Ayarlar): sesli ve yazılı asistanın aç / kapat, deneme modu ve şubesi, roller,
 * günlük sınır, mikrofon; bu ayın maliyeti (görüşme kaydından; günlük, kişi ve kanal kırılımı, 100 USD uyarı eşiğine
 * yakınlık; yeni dış çağrı yok), ortam hazır mı (yalnız var / yok) ve kısa aydınlatma metni (KVKK). Yalnız yönetici
 * (Ayarlar sayfası yöneticinin). Görüşmeler ayrı ekranda (/panel/ayarlar/asistan-gorusmeleri).
 */
export async function AsistanCard() {
  const now = new Date();
  const [ayar, ay, satirlar, subeler] = await Promise.all([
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
  ]);
  const ortam = asistanSesOrtamDurumu(process.env);
  const eksik = ORTAM_ADLARI.filter(([k]) => !ortam[k]);
  const kart = ay ? maliyetKarti(ay, ayar.binKrediUsd) : null;
  const kirilim = satirlar ? maliyetKirilimi(satirlar, ayar.binKrediUsd, now) : null;
  const esik = kirilim?.esik;
  const denemeSubesi = ayar.denemeSubesi ? subeler.find((b) => b.id === ayar.denemeSubesi)?.name ?? null : null;
  const summary = !ayar.enabled ? "Kapalı" : ayar.deneme ? `Açık · deneme${denemeSubesi ? `: ${denemeSubesi}` : ""}` : "Açık";
  return (
    <SectionCard
      id="asistan"
      icon={<AudioLines />}
      title="Asistan (sesli ve yazılı)"
      summary={summary}
      description="Panelde konuşarak ya da yazarak soru sorulan asistan: rakamları panelden okur, hiçbir şey yazmaz. Maaş, ödeme ve tedarikçi ayrıntısı bu asistanda yok. Varsayılan kapalı."
    >
      <CardContent className="space-y-4">
        <AsistanSettingsForm
          initial={{ ...ayar }}
          subeler={subeler.filter((b) => b.active).map((b) => ({ id: b.id, name: b.name }))}
        />
        <div className="space-y-1 rounded-2xl bg-surface px-4 py-3 text-sm ring-1 ring-line">
          <p className="text-ink">
            <span className="text-ink-mute">Bu ay:</span> {kart ? kart.satir : "okunamadı"}
            {kart?.usd !== null && kart?.usd !== undefined ? ` · yaklaşık ${usdText(kart.usd)}${kart.kaynak === "elevenlabs" ? " (ses hizmetinin bildirdiği)" : ""}` : ""}
          </p>
          {kart?.oranGerekli ? <p className="text-[13px] text-ink-mute">Dolar tahmini için yukarıda 1.000 kredinin USD karşılığını girin.</p> : null}
          <p className="text-[13px] text-ink-mute">
            Aylık uyarı eşiği: {num(AYLIK_UYARI_USD)} $
            {esik?.oran !== null && esik?.oran !== undefined ? ` · eşiğe göre ${pct(esik.oran, 0)}` : ""}
            {esik?.aySonu !== null && esik?.aySonu !== undefined ? ` · bu hızla ay sonunda yaklaşık ${usdText(esik.aySonu)}` : ""}.
          </p>
          {esik?.oran !== null && esik?.oran !== undefined && esik.durum ? (
            <div
              className="h-1.5 overflow-hidden rounded-full bg-panel-deep"
              role="progressbar"
              aria-label="Aylık uyarı eşiğine yakınlık"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(esik.oran * 100))}
            >
              <div className={`h-full rounded-full ${ESIK_TONU[esik.durum]}`} style={{ width: `${Math.min(100, Math.round(esik.oran * 100))}%` }} />
            </div>
          ) : null}
        </div>
        {esik?.durum === "yakin" ? (
          <Notice tone="neutral" size="sm" risk="para" title={`Bu ayki asistan maliyeti ${num(AYLIK_UYARI_USD)} $ eşiğine yaklaşıyor`} />
        ) : null}
        {kirilim && kirilim.gunler.length ? (
          <details className="rounded-2xl px-4 py-3 text-sm ring-1 ring-line">
            <summary className="cursor-pointer font-medium text-ink">Bu ayın ayrıntısı: gün, kişi ve kanal</summary>
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              <KirilimTablosu baslik="Kanal" kalemler={kirilim.kanallar} ad={(k) => KANAL_ADLARI[k.ad] ?? k.ad} />
              <KirilimTablosu baslik="Kişi" kalemler={kirilim.kisiler} ad={(k) => k.ad} />
              <KirilimTablosu baslik="Gün" kalemler={kirilim.gunler} ad={(k) => dateTR(k.ad)} />
            </div>
            <p className="mt-2 text-[12px] text-ink-mute">Sütunlar: görüşme, kredi, dolar tahmini. Kaynak görüşme kayıtlarıdır; ses hizmetine ayrıca sorulmaz.</p>
          </details>
        ) : null}
        {kart?.uyari ? <Notice tone="warn" size="sm" risk="para" title={`Bu ayki asistan maliyeti ${num(AYLIK_UYARI_USD)} $ eşiğini geçti`} /> : null}
        {eksik.length ? (
          <Notice
            tone="neutral"
            size="sm"
            title="Ortam hazır değil: asistan bu ortamda başlamaz"
            tech={`Eksik ortam değişkenleri: ${eksik.map(([, ad]) => ad).join(", ")}. Canlıda Vercel'e girilir (docs/ASISTAN-SES.md › Kurulum).`}
          />
        ) : (
          <p className="text-[13px] text-ink-mute">Ortam hazır: anahtarlar ve ajan kimliği tanımlı.</p>
        )}
        <ul className="grid gap-x-4 gap-y-1 text-[13px] text-ink-mute sm:grid-cols-2">
          {ORTAM_ADLARI.map(([k, ad]) => (
            <li key={k}>
              {ad}: <span className={ortam[k] ? "text-good" : "text-bad"}>{ortam[k] ? "var" : "yok"}</span>
            </li>
          ))}
        </ul>
        <Link href="/panel/ayarlar/asistan-gorusmeleri" className="inline-flex items-center gap-1 text-sm font-medium text-ink underline-offset-4 hover:underline">
          Asistan görüşmeleri <ChevronRight className="size-4" />
        </Link>
        <div className="space-y-1 rounded-2xl bg-surface px-4 py-3 ring-1 ring-line">
          <p className="text-[13px] font-medium text-ink">{ASISTAN_KVKK_BASLIGI}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] leading-5 text-pretty text-ink-mute">
            {ASISTAN_KVKK_METNI.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="text-[13px] leading-5 text-pretty text-ink-mute">Görüşme dökümlerini yalnız yönetici görür; ödeme ve kasadan çıkan para da asistana gitmez.</p>
        </div>
      </CardContent>
    </SectionCard>
  );
}
