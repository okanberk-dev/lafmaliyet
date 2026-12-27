"use client";

import { Activity, Bell, ClipboardList, Coffee, FileText, MicVocal, Package, PlugZap, Receipt, Settings as SettingsIcon, Trash2, UserRound, Wallet, type LucideIcon } from "lucide-react";

import { useDil } from "@/components/dil/dil-saglayici";
import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { type PastelTone } from "@/components/ui/icon-tile";
import { ACTIVITY_KINDS, activityKindOf, OTHER_ACTIVITY_KIND, type ActivityKind, type ActivityKindId, type LogEntry } from "@/lib/islem-gecmisi";
import { islemGecmisiMetin } from "@/lib/islem-gecmisi-metin";

/*
 * İşlem geçmişinin görünüşü (Ayarlar › İşlem geçmişi): türün ikonu ve rengi, gün gün liste. Kartın son 60 kaydı ve
 * "Daha eski kayıtlar" aynı satırı çizer. Türlerin listesi ve sırası src/lib/islem-gecmisi.ts'te (sunucu da onu kullanır);
 * türün ekrandaki adı `islemTuruAdi(kind, dil)`.
 */

export type LogKind = ActivityKind & { kind: ActivityKindId; Icon: LucideIcon; tone: PastelTone };

/** Türün ikonu ve rengi */
const KIND_LOOK: Record<ActivityKindId, { Icon: LucideIcon; tone: PastelTone }> = {
  silme: { Icon: Trash2, tone: 3 },
  karaoke: { Icon: MicVocal, tone: 2 },
  kullanici: { Icon: UserRound, tone: 4 },
  ayar: { Icon: SettingsIcon, tone: 5 },
  parasut: { Icon: PlugZap, tone: 2 },
  odeme: { Icon: Bell, tone: 1 },
  urun: { Icon: Coffee, tone: 1 },
  fatura: { Icon: FileText, tone: 2 },
  hammadde: { Icon: Package, tone: 1 },
  satis: { Icon: Receipt, tone: 0 },
  sayim: { Icon: ClipboardList, tone: 2 },
  gider: { Icon: Wallet, tone: 0 },
  diger: { Icon: Activity, tone: 5 },
};

/** Türler kartın sırasıyla (ilk eşleşen kazanır) ve "Diğer" */
// dil-sabit: ekrandaki adı `islemTuruAdi` yazar
export const LOG_KINDS: LogKind[] = ACTIVITY_KINDS.map((k) => ({ ...k, ...KIND_LOOK[k.kind] }));
export const OTHER_KIND: LogKind = { ...OTHER_ACTIVITY_KIND, ...KIND_LOOK.diger };

export function kindOf(action: string): LogKind {
  const k = activityKindOf(action).kind;
  return LOG_KINDS.find((x) => x.kind === k) ?? OTHER_KIND;
}

export type LogRow = LogEntry & { meta: LogKind };

/** Kayıtlar gün başlıklarıyla gruplanır (sıra korunur) */
export function groupByDay<T extends LogRow>(rows: readonly T[]): { day: string; label: string; items: T[] }[] {
  const days: { day: string; label: string; items: T[] }[] = [];
  for (const l of rows) {
    const last = days.at(-1);
    if (last?.day === l.day) last.items.push(l);
    else days.push({ day: l.day, label: l.dayLabel, items: [l] });
  }
  return days;
}

/**
 * Gün gün kayıtlar: başlık, ikon, işlem, saat, kişi (aracı, plan adımı, şube) ve ayrıntı. İşlem ve ayrıntı kayıtta Türkçe durur:
 * İngilizce ekranda olduğu gibi, dili işaretli, başta bir satır açıklamayla
 */
export function LogDays({ days }: { days: { day: string; label: string; items: LogRow[] }[] }) {
  const dil = useDil();
  const m = islemGecmisiMetin(dil);
  const kayitDili = dil === "tr" ? undefined : "tr";
  return (
    <>
      {kayitDili && days.length ? <p className="px-1 text-[13px] text-pretty text-ink-mute">{m.kayitTurkce}</p> : null}
      {days.map((g) => (
        <section key={`${g.day}-${g.items[0].id}`} aria-label={g.label}>
          <h3 className="px-1 pb-0.5 text-[13px] font-medium text-ink-mute">{g.label}</h3>
          <ActivityList>
            {g.items.map((l) => (
              <ActivityItem
                key={l.id}
                icon={<l.meta.Icon />}
                tone={l.meta.tone}
                title={
                  <span title={l.action} lang={kayitDili}>
                    {l.action}
                  </span>
                }
                aside={
                  <time dateTime={l.iso} title={l.at}>
                    {l.time}
                  </time>
                }
                description={
                  <span title={kayitDili ? undefined : (l.detail ?? undefined)}>
                    {l.via?.onBehalf ? <span className="text-ink-mute">{m.adina.bas}</span> : null}
                    <span className="font-medium text-ink-soft">{l.person.name}</span>
                    {l.via?.onBehalf ? <span className="text-ink-mute">{m.adina.son}</span> : null}
                    {l.person.email ? <span className="break-all text-ink-mute"> ({l.person.email})</span> : null}
                    {l.viaAssistant ? <span className="text-ink-mute"> ({l.via?.text ?? m.araci.asistan})</span> : null}
                    {l.via?.step ? <span className="text-ink-mute"> · {l.via.step}</span> : null}
                    {l.branch ? <span className="text-ink-mute"> · {l.branch}</span> : null}
                    {!l.detail ? null : kayitDili ? (
                      <>
                        {" · "}
                        <span lang={kayitDili} title={l.detail}>
                          {l.detail}
                        </span>
                      </>
                    ) : (
                      ` · ${l.detail}`
                    )}
                  </span>
                }
              />
            ))}
          </ActivityList>
        </section>
      ))}
    </>
  );
}
