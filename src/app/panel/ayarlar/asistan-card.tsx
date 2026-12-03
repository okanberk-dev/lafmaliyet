import { AudioLines, ChevronRight } from "lucide-react";
import Link from "next/link";

import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { num } from "@/lib/format";
import { loadAsistanSesAyari } from "@/server/asistan-ses/ayar";
import { asistanSesOrtamDurumu, AYLIK_UYARI_USD } from "@/server/asistan-ses/bayrak";
import { ayMaliyeti } from "@/server/asistan-ses/kayit";
import { maliyetKarti } from "@/server/asistan-ses/maliyet";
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

/**
 * Ayarlar › Asistan (docs/ASISTAN-SES.md › Ayarlar): sesli ve yazılı asistanın aç / kapat, deneme modu ve şubesi, roller,
 * günlük sınır, mikrofon; bu ayın maliyeti (görüşme kaydından; 100 USD uyarı eşiği) ve ortam hazır mı (yalnız var / yok).
 * Yalnız yönetici (Ayarlar sayfası yöneticinin). Görüşmeler ayrı ekranda (/panel/ayarlar/asistan-gorusmeleri).
 */
export async function AsistanCard() {
  const now = new Date();
  const [ayar, ay, subeler] = await Promise.all([
    loadAsistanSesAyari(),
    ayMaliyeti(getDb(), now).catch((e) => {
      console.error("Asistan maliyeti okunamadı", e instanceof Error ? e.name : "hata");
      return null;
    }),
    listBranches(),
  ]);
  const ortam = asistanSesOrtamDurumu(process.env);
  const eksik = ORTAM_ADLARI.filter(([k]) => !ortam[k]);
  const kart = ay ? maliyetKarti(ay, ayar.binKrediUsd) : null;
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
          <p className="text-[13px] text-ink-mute">Aylık uyarı eşiği: {num(AYLIK_UYARI_USD)} $.</p>
        </div>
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
        <p className="text-[13px] leading-5 text-pretty text-ink-mute">
          Görüşmenin yazısı (ses değil) 90 gün saklanır ve yalnız yönetici görür. Soru ve araçların yanıtları ses hizmetine (ElevenLabs) ve onun dil modeline
          gider; kişi başı ücret, maaş, ödeme ve kasadan çıkan para gitmez.
        </p>
      </CardContent>
    </SectionCard>
  );
}
