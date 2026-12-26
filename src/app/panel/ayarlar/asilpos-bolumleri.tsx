import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { asilposCardSummary, clearedText, isUnverifiedAfterOk, rejectionText, unverifiedText } from "@/lib/asilpos/status";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { longDateTR } from "@/lib/reminders";
import type { AsilposCardData } from "@/server/asilpos/status";

import { AsilposDayDelete } from "./asilpos-client";
import { asilposKartMetin } from "./asilpos-metin";

/*
 * AsilPOS kasasının durumunun ortak bölümleri (docs/ASILPOS.md › Durum ve onarım): Ayarlar › AsilPOS (kasa) kartı ve para
 * birimi Türk lirası olmayan şubenin kendi sayfası (../subeler/[id]/kasa-durumu.tsx) aynı retleri, aynı günleri ve aynı
 * silmeyi gösterir. Tutarı çağıran biçimler: şube sayfası tutar yazmaz. Sunucu bileşenleri: dili (`dil`) çağıran verir.
 */

/** İmzası doğrulanamayan isteklerin satırı bu kadar gün görünür */
const UNVERIFIED_DAYS = 14;

/** Güne göre retler ve çözümü, güne bağlanamayan son ret, imzası doğrulanamayan istekler */
export function KasaRetleri({ data, now, dil }: { data: AsilposCardData; now: Date; dil: Dil }) {
  const m = asilposKartMetin(dil).ret;
  const an = ortakBicim(dil).tarihSaat;
  const sum = asilposCardSummary(data, dil);
  const { state, today } = data;
  const linked = data.secretProblem === null;
  // Bağlantı kapalıyken retler kırmızı değil (özet de saymaz)
  const rejectTone = linked ? "bad" : "neutral";
  const undated = sum.undated;
  const unverified = state.unverified && now.getTime() - Date.parse(state.unverified.lastAt) < UNVERIFIED_DAYS * 86_400_000 ? state.unverified : null;
  // Sonradan başarılı gönderim geldiyse bağlantı çalışıyor: uyarı değil, soluk bilgi
  const unverifiedLoud = unverified !== null && isUnverifiedAfterOk(state);
  return (
    <>
      {sum.dayRejections.map(({ rejection: e, day, status }) =>
        status === "cleared" ? (
          <Notice key={e.date} tone={linked ? "warn" : "neutral"} size="sm" title={m.bekleniyor(longDateTR(e.date, dil))} text={clearedText(e, today, dil)} />
        ) : (
          <Notice
            key={e.date}
            tone={rejectTone}
            size="sm"
            title={m.reddedildi(longDateTR(e.date, dil), an(e.at), e.status)}
            // 409'un çözümü: gün hâlâ reddeden Z ile kayıtlıysa silinebilir
            action={e.error === "z_conflict" && day && day.zNo === e.zNo ? <AsilposDayDelete branchId={data.branchId} date={e.date} zNo={day.zNo} lines={day.lines} label={m.gunuSil} /> : undefined}
          >
            {rejectionText(e, today, dil)}
          </Notice>
        ),
      )}
      {undated ? (
        <Notice
          tone={undated.fresh ? rejectTone : "neutral"}
          size="sm"
          title={(undated.fresh ? m.sonRet : m.oncekiRet)(an(undated.rejection.at), undated.rejection.status)}
        >
          {rejectionText(undated.rejection, today, dil)}
        </Notice>
      ) : null}
      {unverified ? (
        <Notice tone={unverifiedLoud ? "warn" : "neutral"} size="sm" title={`${unverifiedText(unverified, dil)}${unverifiedLoud ? "" : ` ${m.sonraGeldi}`}`} />
      ) : null}
    </>
  );
}

/** Gelen günler, en yenisi üstte; `tutar` Z tutarını biçimler (verilmezse yazılmaz: yabancı para birimli kasa, P12) */
export function GelenGunler({ data, tutar, dil }: { data: AsilposCardData; tutar?: (zTotal: number) => string; dil: Dil }) {
  if (!data.days.length) return null;
  const m = asilposKartMetin(dil).gunler;
  const { num, tarihSaat } = ortakBicim(dil);
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-ink-soft">{data.totalDays > data.days.length ? m.sinirli(data.days.length, num(data.totalDays)) : m.baslik}</p>
      <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
        {data.days.map((d) => (
          <li key={d.date} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-ink">{longDateTR(d.date, dil)}</span>
                {d.counted ? (
                  <Badge tone="green">{m.sayiliyor}</Badge>
                ) : (
                  <Badge tone="gray" title={m.denemeIpucu}>
                    {m.deneme}
                  </Badge>
                )}
              </p>
              <p className="mt-0.5 text-[13px] text-ink-mute tabular">
                Z {d.zNo} · {m.fis(num(d.receipts))} · {tutar ? <>{tutar(d.zTotal)} · </> : null}
                {m.satir(num(d.lines))} · {m.alindi(tarihSaat(d.receivedAt))}
              </p>
            </div>
            <AsilposDayDelete branchId={data.branchId} date={d.date} zNo={d.zNo} lines={d.lines} />
          </li>
        ))}
      </ul>
    </div>
  );
}
