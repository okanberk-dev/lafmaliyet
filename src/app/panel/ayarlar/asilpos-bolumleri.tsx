import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { asilposCardSummary, clearedText, isUnverifiedAfterOk, rejectionText, unverifiedText } from "@/lib/asilpos/status";
import { dateTimeTR, num } from "@/lib/format";
import { longDateTR } from "@/lib/reminders";
import type { AsilposCardData } from "@/server/asilpos/status";

import { AsilposDayDelete } from "./asilpos-client";

/*
 * AsilPOS kasasının durumunun ortak bölümleri (docs/ASILPOS.md › Durum ve onarım): Ayarlar › AsilPOS (kasa) kartı ve para
 * birimi Türk lirası olmayan şubenin kendi sayfası (../subeler/[id]/kasa-durumu.tsx) aynı retleri, aynı günleri ve aynı
 * silmeyi gösterir. Tutarı çağıran biçimler: şube sayfası tutar yazmaz.
 */

/** İmzası doğrulanamayan isteklerin satırı bu kadar gün görünür */
const UNVERIFIED_DAYS = 14;

/** Güne göre retler ve çözümü, güne bağlanamayan son ret, imzası doğrulanamayan istekler */
export function KasaRetleri({ data, now }: { data: AsilposCardData; now: Date }) {
  const sum = asilposCardSummary(data);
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
          <Notice key={e.date} tone={linked ? "warn" : "neutral"} size="sm" title={`AsilPOS'tan Gönder bekleniyor · ${longDateTR(e.date)}`} text={clearedText(e, today)} />
        ) : (
          <Notice
            key={e.date}
            tone={rejectTone}
            size="sm"
            title={`${longDateTR(e.date)} reddedildi · ${dateTimeTR(e.at)} · ${e.status}`}
            // 409'un çözümü: gün hâlâ reddeden Z ile kayıtlıysa silinebilir
            action={e.error === "z_conflict" && day && day.zNo === e.zNo ? <AsilposDayDelete branchId={data.branchId} date={e.date} zNo={day.zNo} lines={day.lines} label="Bu günün AsilPOS kaydını sil" /> : undefined}
          >
            {rejectionText(e, today)}
          </Notice>
        ),
      )}
      {undated ? (
        <Notice
          tone={undated.fresh ? rejectTone : "neutral"}
          size="sm"
          title={`${undated.fresh ? "Son gönderim reddedildi" : "Önceki ret"} · ${dateTimeTR(undated.rejection.at)} · ${undated.rejection.status}`}
        >
          {rejectionText(undated.rejection, today)}
        </Notice>
      ) : null}
      {unverified ? (
        <Notice tone={unverifiedLoud ? "warn" : "neutral"} size="sm" title={`${unverifiedText(unverified)}${unverifiedLoud ? "" : " O günden beri gün sonları geliyor."}`} />
      ) : null}
    </>
  );
}

/** Gelen günler, en yenisi üstte; `tutar` Z tutarını biçimler (verilmezse yazılmaz: yabancı para birimli kasa, P12) */
export function GelenGunler({ data, tutar }: { data: AsilposCardData; tutar?: (zTotal: number) => string }) {
  if (!data.days.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-ink-soft">
        Gelen günler{data.totalDays > data.days.length ? ` (son ${data.days.length}; toplam ${num(data.totalDays)})` : ""}
      </p>
      <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
        {data.days.map((d) => (
          <li key={d.date} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-ink">{longDateTR(d.date)}</span>
                {d.counted ? (
                  <Badge tone="green">Sayılıyor</Badge>
                ) : (
                  <Badge tone="gray" title="Geçiş gününden önce: ürün satışları sayılmaz, yazılmış Kasa raporu sayılır">
                    Deneme
                  </Badge>
                )}
              </p>
              <p className="mt-0.5 text-[13px] text-ink-mute tabular">
                Z {d.zNo} · {num(d.receipts)} fiş · {tutar ? <>{tutar(d.zTotal)} · </> : null}
                {num(d.lines)} satır · alındı {dateTimeTR(d.receivedAt)}
              </p>
            </div>
            <AsilposDayDelete branchId={data.branchId} date={d.date} zNo={d.zNo} lines={d.lines} />
          </li>
        ))}
      </ul>
    </div>
  );
}
