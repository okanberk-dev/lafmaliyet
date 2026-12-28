import { Bug, Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { Badge, type Tone } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { fieldControl } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/info-tip";
import { KodluMetin } from "@/components/ui/kodlu-metin";
import { Notice } from "@/components/ui/notice";
import { KopyalaDugmesi } from "@/components/ui/uyari-kopyala";
import { cspEnforced } from "@/lib/csp";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cspVerdict, DAILY_NEW_CAP, errorSummary, RETENTION_DAYS, rowDetail, rowMessage, seenText, type ErrorRow } from "@/lib/error-log";
import { ozetEpostaMetin } from "@/lib/ozet-eposta-metin";
import { aramaOku, satirKodYazisi, satirKopyasi, type HataAramasi } from "@/lib/uyari/hata-satiri";
import { uyariKoduMu, uyariMetin } from "@/lib/uyari/uyari-metin";
import { cn } from "@/lib/utils";
import { loadErrorLog, searchErrorLog } from "@/server/errors/store";

import { ResolveAllErrorsButton, ResolveErrorButton } from "./errors-client";
import { hatalarMetin } from "./hatalar-metin";
import { SectionCard } from "./section-card";

const SOURCE_TONE: Record<ErrorRow["source"], Tone> = { server: "red", action: "red", client: "amber", csp: "gray" };

/** Listede üç satıra kısalan ileti (sorgu hatası: neden + SQL); tamamı Ayrıntı'da */
const isLong = (message: string) => message.length > 120 || message.split("\n").length > 3;

function ErrorItem({ r, now, dil }: { r: ErrorRow; now: Date; dil: Dil }) {
  const m = hatalarMetin(dil);
  const message = rowMessage(r, dil);
  const tone = r.overflow ? "gray" : r.source === "csp" && r.level === "error" ? "amber" : SOURCE_TONE[r.source];
  const long = isLong(message);
  const hasDetails = Boolean(r.stack || r.detail || r.name || long);
  const kod = satirKodYazisi(r, dil);
  const kopya = satirKopyasi(r);
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={tone} dot>
              {ozetEpostaMetin(dil).sistem.kaynak[r.source]}
            </Badge>
            {r.count > 1 ? <span className="text-[13px] text-ink-mute tabular">× {ortakBicim(dil).num(r.count)}</span> : null}
            <span className="text-[13px] text-ink-mute">{m.son(seenText(r.lastSeen, now, dil))}</span>
          </p>
          <p className="mt-1 line-clamp-3 font-medium break-words whitespace-pre-line text-ink">{message}</p>
          <p className="mt-0.5 text-[13px] break-words text-ink-mute">
            {r.path ? <span className="font-mono text-[12px]">{r.path}</span> : null}
            {r.path ? " · " : null}
            {m.ilk(seenText(r.firstSeen, now, dil))}
            {/* Uyarıdaki kod ve son görülüşlerin kayıt numaraları, açıkta (sayfada aranınca bulunsun) */}
            {kod ? (
              <>
                {" · "}
                {m.hataKodu}{" "}
                <span className="font-mono text-[12px] text-ink-soft">
                  <KodluMetin metin={kod} />
                </span>
              </>
            ) : null}
          </p>
          {hasDetails ? (
            <details className="group mt-1">
              <summary className="cursor-pointer text-[13px] font-medium text-ink-mute select-none hover:text-ink">{m.ayrinti}</summary>
              {long ? <p className="mt-1 text-[13px] break-words whitespace-pre-line text-ink">{message}</p> : null}
              <dl className="mt-1 space-y-0.5 text-[13px] text-ink-mute">
                {r.name ? (
                  <div>
                    <dt className="inline">{m.ad} </dt>
                    <dd className="inline break-words text-ink">{r.name}</dd>
                  </div>
                ) : null}
                {r.detail ? (
                  <div>
                    <dt className="inline">{m.yer} </dt>
                    <dd className="inline break-words text-ink">{rowDetail(r.detail, dil)}</dd>
                  </div>
                ) : null}
              </dl>
              {r.stack ? (
                <pre className="mt-1 max-h-48 overflow-y-auto rounded-xl bg-panel px-3 py-2 font-mono text-[11px] leading-4 break-all whitespace-pre-wrap text-ink-soft">{r.stack}</pre>
              ) : null}
            </details>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {r.resolvedAt ? <Badge tone="gray">{m.cozulmus}</Badge> : <ResolveErrorButton id={r.id} />}
          {kopya ? <KopyalaDugmesi {...kopya} gorunum="satir" dil={dil} /> : null}
        </div>
      </div>
    </li>
  );
}

/** Kod ya da kayıt numarasıyla arama: adreste `?kod=`, yalnız gönderilince okunur */
function AramaKutusu({ aranan, dil }: { aranan: string; dil: Dil }) {
  const m = hatalarMetin(dil).arama;
  return (
    <Form action="/panel/ayarlar#hatalar" scroll={false} prefetch={false} role="search" className="flex flex-wrap items-end gap-2" data-hata-arama="">
      <label className="flex min-w-0 flex-1 basis-52 flex-col gap-1">
        <span className="text-[13px] font-medium text-ink-soft">{m.etiket}</span>
        <span className="relative">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
          <input key={aranan} name="kod" type="search" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false} defaultValue={aranan} placeholder={m.yerTutucu} maxLength={600} className={cn(fieldControl, "h-11 pl-10")} />
        </span>
      </label>
      <Button type="submit" variant="secondary" size="lg">
        {m.ara}
      </Button>
      {aranan ? (
        <Link href="/panel/ayarlar#hatalar" scroll={false} prefetch={false} className={buttonClass("ghost", "lg")}>
          {m.kaldir}
        </Link>
      ) : null}
    </Form>
  );
}

const SATIRLAR = "divide-y divide-line rounded-card bg-surface ring-1 ring-line";

/** Aranan kodun anlamı ve ne yapılacağı (docs/UYARILAR.md), altında tuttuğu satırlar */
async function AramaSonucu({ arama, now, dil }: { arama: HataAramasi; now: Date; dil: Dil }) {
  const m = hatalarMetin(dil);
  const { kod } = arama;
  // Kasanın kodu panelin kaydında aranmaz
  if (kod && !kod.startsWith("P-")) return <Notice tone="neutral" size="sm" title={m.arama.kasanin(kod)} text={m.arama.kasada} />;
  const sonuc = await searchErrorLog(arama).catch((e) => {
    console.error("Hata kaydında aranamadı", (e as Error)?.message);
    return null;
  });
  const bilgi = uyariKoduMu(kod) ? uyariMetin(dil).kod[kod] : null;
  return (
    <div className="space-y-3" data-hata-sonuc="">
      {bilgi ? <Notice tone="neutral" size="sm" title={`${kod} · ${bilgi.baslik}`} text={`${bilgi.neden} ${bilgi.yap}`} /> : kod ? <Notice tone="neutral" size="sm" title={m.arama.taninmiyor(kod)} /> : null}
      {!sonuc ? (
        <Notice tone="bad" size="sm" title={m.okunamadi} />
      ) : sonuc.satirlar.length ? (
        <>
          <p className="text-[13px] leading-5 text-pretty text-ink-mute">{sonuc.yakin ? m.arama.yakin : m.arama.bulunan(sonuc.satirlar.length)}</p>
          <ul className={SATIRLAR}>
            {sonuc.satirlar.map((r) => (
              <ErrorItem key={r.id} r={r} now={now} dil={dil} />
            ))}
          </ul>
        </>
      ) : (
        <Notice tone="neutral" size="sm" title={m.arama.yok} text={m.arama.yokNeden(RETENTION_DAYS)} />
      )}
    </div>
  );
}

/**
 * Ayarlar › Hata kaydı (docs/HATA-KAYDI.md): panelde oluşan hatalar (sunucu, işlem, tarayıcı, CSP), aynı hata tek
 * satırda sayısı ve ilk / son görülüşüyle; satırı ya da hepsini "Çözüldü". Üstte güvenlik politikasının (CSP) kararı
 * kanıtla (src/lib/error-log.ts cspVerdict). Sayfa yalnız yöneticiye açık; burada yalnız okunur. `arama`: sayfanın sorgusu;
 * `?kod=` uyarının koduyla ya da kayıt numarasıyla arar, çözülmüş satırları da bulur.
 */
export async function ErrorLogCard({ dil = "tr", arama }: { dil?: Dil; arama?: Promise<{ kod?: string | string[] }> }) {
  const m = hatalarMetin(dil);
  const sorgu = (await arama)?.kod;
  const aranan = (typeof sorgu === "string" ? sorgu : "").trim().slice(0, 600);
  const aramasi = aramaOku(aranan);
  const view = await loadErrorLog().catch((e) => {
    console.error("Hata kaydı okunamadı", (e as Error)?.message);
    return null;
  });
  const now = new Date();
  const summary = view ? errorSummary(view.open, now, dil) : { text: m.kayitOkunamadi, tone: "bad" as const };
  const verdict = view ? cspVerdict(view.csp, { enforced: cspEnforced(process.env), since: view.since, now }, dil) : null;
  return (
    <SectionCard
      id="hatalar"
      icon={<Bug />}
      title={m.baslik}
      summary={summary.text}
      summaryTone={summary.tone}
      description={
        <>
          {m.aciklama(RETENTION_DAYS)} <InfoTip text={m.ayrintili(DAILY_NEW_CAP.server, DAILY_NEW_CAP.csp)} />
        </>
      }
      actionsClassName="max-sm:w-full"
      actions={view?.openCount ? <ResolveAllErrorsButton count={view.openCount} /> : null}
    >
      <CardContent className="space-y-3">
        {verdict && !aranan ? <Notice tone={verdict.tone} size="sm" title={verdict.title} text={verdict.text} tech={verdict.tech} /> : null}
        {aranan || (view && (view.openCount || view.resolvedCount)) ? <AramaKutusu aranan={aranan} dil={dil} /> : null}
        {aranan ? (
          aramasi ? (
            <AramaSonucu arama={aramasi} now={now} dil={dil} />
          ) : (
            <Notice tone="warn" size="sm" title={m.arama.anlasilmadi} text={<KodluMetin metin={m.arama.ornek} />} />
          )
        ) : !view ? (
          <Notice tone="bad" size="sm" title={m.okunamadi} />
        ) : view.open.length ? (
          <ul className={SATIRLAR}>
            {view.open.map((r) => (
              <ErrorItem key={r.id} r={r} now={now} dil={dil} />
            ))}
          </ul>
        ) : (
          <Notice tone="good" size="sm" title={m.acikYok} />
        )}
        {view && !aranan && (view.openCount > view.open.length || view.resolvedCount) ? (
          <p className="text-[13px] leading-5 text-pretty text-ink-mute">
            {view.openCount > view.open.length ? `${m.sonGorulen(view.open.length, view.openCount)} ` : null}
            {view.resolvedCount ? m.gizli(view.resolvedCount) : null}
          </p>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
