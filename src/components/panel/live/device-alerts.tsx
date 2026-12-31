"use client";

import { BellOff, BellRing, ChevronDown, MonitorSmartphone, Send, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useIsYeri } from "@/components/panel/is-yeri";
import { canliMetin } from "@/components/panel/live/canli-metin";
import { SEND_OFFLINE_TEXT, tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { ToggleRow } from "@/components/ui/toggle-row";
import type { Role } from "@/lib/constants";
import { hiddenTabNote } from "@/lib/live-poll";
import { can } from "@/lib/roles";
import { sendTestPush, setPushTopics } from "@/server/actions/push";

import { outputTips, OutputPicker } from "./output-picker";
import { updatePrefs, usePrefs, WARN_CHOICES } from "./prefs";
import { currentEndpoint, noteDeviceTopics, pushSupport, rememberTopics, subscribeDevice, unsubscribeDevice, type DeviceTopics, type PushSupport } from "./push-client";
import { alertsAudible, play, unlockAudio, useAudioState } from "./sounds";
import { useLive } from "./store";

const noopSubscribe = () => () => {};

/**
 * "Bu cihazda uyarılar": bildirim izni ve aboneliği (sekme kapalıyken bile yeni rezervasyon, yeni uygulama siparişi, onay
 * isteği, istenirse kontrol listesi ve sabah hatırlatma bildirimi), ses ve sesin çalacağı hoparlör, sipariş zili, karaoke alarmları, kaç dakika kala
 * uyarılacağı ve ekranın açık kalması. Tercihler cihaza özeldir: bardaki tablet çalar, yöneticinin telefonu yalnız
 * bildirim alabilir.
 */
export function DeviceAlerts({ role, karaoke = false }: { role: Role; karaoke?: boolean }) {
  const metin = useMetin(canliMetin);
  const dil = useDil();
  // Mağazada karaoke, rezervasyon ve sipariş anılmaz (docs/DIL.md › Mağazanın sözü)
  const isYeri = useIsYeri();
  const soz = isYeri === "magaza" ? metin.magaza : metin.bildirim;
  const prefs = usePrefs(role);
  const live = useLive();
  const publicKey = live.data?.push.publicKey ?? null;
  // İzin durumu tarayıcıdan okunur (sunucuda "desteklenmiyor"); izin değişince `rev` yeniden okutur
  const [rev, setRev] = useState(0);
  const support = useSyncExternalStore<PushSupport>(noopSubscribe, pushSupport, () => "unsupported");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  // Kayıtlı seçimler; gelene dek (ya da alınamazsa) satırlar kapalı durur: varsayılan değer kişinin seçimi değildir, dokunuş
  // onu kayda yazar ve açılmış kontrol listesi bildirimini kapatırdı
  const [topics, setTopics] = useState<DeviceTopics | null>(null);
  // Sunucunun kaydettiği son değerler: hızlı iki dokunuşta ekrandaki değer henüz yazılmamış (ya da yazılamamış) olabilir
  const kayitli = useRef<DeviceTopics | null>(null);
  const [kayitHatasi, setKayitHatasi] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const audio = useAudioState();

  useEffect(() => {
    void currentEndpoint().then(setEndpoint);
  }, [rev]);
  // İzin verilmişse kayıt tazelenir ve bu cihazın tercihleri (karaoke / sabah özeti) sunucudan gelir
  useEffect(() => {
    if (!publicKey || pushSupport() !== "granted") return;
    void subscribeDevice(publicKey, false).then(async (res) => {
      if (!res.ok) return void setKayitHatasi(res.error);
      kayitli.current = { karaoke: res.karaoke, reminders: res.reminders, orders: res.orders, checklists: res.checklists, approvals: res.approvals };
      setTopics(kayitli.current);
      setEndpoint(await currentEndpoint());
    });
  }, [publicKey]);

  async function enable() {
    if (!publicKey) return void toast.error(metin.bildirim.anahtarYok);
    setBusy(true);
    const res = await subscribeDevice(publicKey, true);
    setBusy(false);
    setRev((r) => r + 1);
    setKayitHatasi(res.ok ? null : res.error);
    if (!res.ok) return void toast.error(res.error);
    kayitli.current = { karaoke: res.karaoke, reminders: res.reminders, orders: res.orders, checklists: res.checklists, approvals: res.approvals };
    setTopics(kayitli.current);
    setEndpoint(await currentEndpoint());
    toast.success(metin.bildirim.acildi, { description: soz.acildiNot });
  }

  async function disable() {
    setBusy(true);
    await unsubscribeDevice();
    setBusy(false);
    setEndpoint(null);
    kayitli.current = null;
    setTopics(null);
    toast.success(metin.bildirim.kapatildi);
  }

  async function changeTopic(key: keyof DeviceTopics, value: boolean) {
    if (!endpoint || !topics) return;
    setTopics((t) => t && { ...t, [key]: value });
    // Yalnız dokunulan konu: önceden açılmış ikinci sekme öbür konuları eski hâline döndürmesin
    const res = await tryAction(() => setPushTopics(endpoint, { [key]: value }));
    // Beklerken abonelik kapandıysa yazılacak cihaz yok
    if (res?.ok && kayitli.current) kayitli.current = { ...kayitli.current, [key]: value };
    // Anahtar kaydedileni gösterir: kaydedilemeyen seçim ekranda kalmaz (E-51: atılan eylemin bildirimi tryAction'dan)
    setTopics((t) => t && kayitli.current && { ...t, [key]: kayitli.current[key] });
    if (!res?.ok) {
      if (res) toast.error(res.error);
      return;
    }
    if (!kayitli.current) return;
    noteDeviceTopics(kayitli.current);
    rememberTopics({ [key]: value });
  }

  async function test() {
    setBusy(true);
    // Bağlantı yoksa "Gönderilemedi" (kaydedilen bir şey yok; "Kaydedilemedi" kasa raporu kayboldu sandırır)
    // dil-sabit: bildirim bu sabiti kişinin diline çevirir (action-error.ts eylemMetni)
    const res = await tryAction(() => sendTestPush(), { offline: SEND_OFFLINE_TEXT });
    setBusy(false);
    if (!res) return;
    if (res.ok) toast.success(metin.bildirim.denemeGitti, { description: metin.bildirim.cihaz(res.data.sent) });
    else toast.error(res.error);
  }

  const subscribed = support === "granted" && Boolean(endpoint);
  const OUTPUT_TIPS = outputTips(metin);
  const tips = [
    karaoke
      ? metin.ipucu.sekme
      : metin.ipucu.saatli,
    metin.ipucu.dokunus,
    OUTPUT_TIPS.bluetooth,
    OUTPUT_TIPS.permission,
  ];
  // Bildirim yokken arka plandaki sekmenin ne yaptığı (karaoke sayfasında; bu cihazın zil tercihlerine göre)
  const note = karaoke ? hiddenTabNote(prefs, dil) : null;
  const status =
    support === "unsupported"
      ? { tone: "gray" as const, text: metin.bildirim.desteklenmiyor }
      : support === "denied"
        ? { tone: "red" as const, text: metin.bildirim.izinKapali }
        : subscribed
          ? { tone: "green" as const, text: metin.bildirim.acik }
          : { tone: "amber" as const, text: metin.bildirim.kapali };

  return (
    <Card>
      <CardHeader
        icon={<MonitorSmartphone />}
        title={metin.bildirim.baslik}
        meta={
          <Badge tone={status.tone} dot>
            {status.text}
          </Badge>
        }
      />
      <div className="space-y-2.5 px-5 pb-5">
        {support === "unsupported" ? (
          <p className="rounded-card bg-surface px-4 py-3 text-[13px] leading-5 text-ink-mute ring-1 ring-line">
            {metin.bildirim.desteksiz}{note ? ` ${note}` : null}
          </p>
        ) : support === "denied" ? (
          <Notice tone="bad" size="sm" title={metin.bildirim.izinYok}>
            {metin.bildirim.izinNasil}
            {note ? ` ${note}` : null}
          </Notice>
        ) : !subscribed ? (
          // Metin dar sütuna sıkışmasın: kart darsa (telefon, karaoke ekranının yan sütunu) düğme alt satıra iner, not ayrı
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <div className="flex flex-wrap items-center gap-3">
              <BellRing size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
              <p className="min-w-0 flex-1 basis-40 text-[13px] leading-5 text-ink-soft">
                {soz.neden}
              </p>
              <Button onClick={() => void enable()} disabled={busy || !publicKey}>
                {busy ? metin.bildirim.aciliyor : metin.bildirim.ac}
              </Button>
            </div>
            {note ? <p className="mt-2 text-[13px] leading-5 text-ink-mute">{note}</p> : null}
          </div>
        ) : (
          <>
            {!topics && kayitHatasi ? (
              <Notice
                tone="bad"
                size="sm"
                live="polite"
                title={metin.bildirim.secimYok}
                text={kayitHatasi}
                action={
                  <Button size="xs" variant="secondary" onClick={() => void enable()} disabled={busy || !publicKey}>
                    {metin.yenidenDene}
                  </Button>
                }
              />
            ) : null}
            {/* // yönetici-kapsamı: kendi cihazın bildirim tercihi */}
            {karaoke || (role === "admin" && isYeri !== "magaza") ? (
              <ToggleRow
                title={metin.bildirim.karaoke}
                description={metin.bildirim.karaokeNot}
                label={metin.bildirim.karaoke}
                checked={topics?.karaoke ?? true}
                onChange={(v) => void changeTopic("karaoke", v)}
                disabled={!topics}
              />
            ) : null}
            {karaoke ? (
              <ToggleRow
                title={metin.bildirim.siparis}
                description={metin.bildirim.siparisNot}
                label={metin.bildirim.siparis}
                checked={topics?.orders ?? role === "staff"}
                onChange={(v) => void changeTopic("orders", v)}
                disabled={!topics}
              />
            ) : null}
            {/* Onay bildirimleri (isteğe karar verebilen: yönetici ve müdür): personel onaya yeni bir istek gönderince
                (src/server/staff-requests/push.ts; docs/ONAYLAR.md), mağazada belge onay bekleyince. Kendi isteğinin sonucu bu
                anahtara bakmaz (müdürde). Gönderen yokken anahtar görünmezdi (tests/onay-kuyrugu.test.ts) */}
            {can(role, "onay") ? (
              <ToggleRow
                title={metin.bildirim.onay}
                description={soz.onayNot}
                label={metin.bildirim.onay}
                checked={topics?.approvals ?? true}
                onChange={(v) => void changeTopic("approvals", v)}
                disabled={!topics}
              />
            ) : null}
            {/* Kontrol listesi hatırlatması (herkeste, kapalı başlar): e-postayla aynı kişilere (docs/KONTROL-LISTELERI.md § 6) */}
            <ToggleRow
              title={metin.bildirim.kontrol}
              description={metin.bildirim.kontrolNot}
              label={metin.bildirim.kontrol}
              checked={topics?.checklists ?? false}
              onChange={(v) => void changeTopic("checklists", v)}
              disabled={!topics}
            />
            <ToggleRow
              title={metin.bildirim.ozet}
              description={metin.bildirim.ozetNot}
              label={metin.bildirim.ozet}
              checked={topics?.reminders ?? true}
              onChange={(v) => void changeTopic("reminders", v)}
              disabled={!topics}
            />
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => void test()} disabled={busy}>
                <Send size={14} /> {metin.denemeBildirimi}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void disable()} disabled={busy}>
                <BellOff size={14} /> {metin.bildirim.kapat}
              </Button>
            </div>
          </>
        )}

        <ToggleRow
          title={metin.ses.baslik}
          description={audio === "ready" ? metin.ses.acikNokta : undefined}
          label={metin.ses.baslik}
          checked={prefs.sound}
          onChange={(v) => updatePrefs(role, { sound: v })}
        />
        {prefs.sound ? <OutputPicker role={role} /> : null}
        {karaoke ? (
          <>
            <ToggleRow
              title={metin.ses.zil}
              description={metin.ses.zilNot}
              label={metin.ses.zil}
              checked={prefs.orderAlerts}
              onChange={(v) => updatePrefs(role, { orderAlerts: v })}
            />
            <ToggleRow
              title={metin.ses.karaoke}
              description={metin.ses.karaokeNot}
              label={metin.ses.karaoke}
              checked={prefs.karaokeAlarms}
              onChange={(v) => updatePrefs(role, { karaokeAlarms: v })}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line">
              <p className="text-sm font-medium text-ink">{metin.ses.kala}</p>
              <Segmented<string>
                label={metin.ses.kalaKac}
                value={String(prefs.warnMinutes)}
                onChange={(v) => updatePrefs(role, { warnMinutes: Number(v) })}
                options={WARN_CHOICES.map((m) => ({ value: String(m), label: m ? metin.dakika(m) : metin.kapali }))}
              />
            </div>
            <ToggleRow
              title={metin.ses.ekran}
              description={metin.ses.ekranNot}
              label={metin.ses.ekran}
              checked={prefs.wakeLock}
              onChange={(v) => updatePrefs(role, { wakeLock: v })}
            />
          </>
        ) : (
          <ToggleRow
            title={metin.ses.saatli}
            description={metin.ses.saatliNot}
            label={metin.ses.saatli}
            checked={prefs.reminderAlerts}
            onChange={(v) => updatePrefs(role, { reminderAlerts: v })}
          />
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            void unlockAudio().then((ok) => {
              if (!ok) return void toast.error(metin.ses.acilamadi);
              // "Yalnız bu bilgisayar" açık, hoparlör yok: ses genel hoparlöre gitmesin diye susar
              if (!alertsAudible()) return void toast.error(metin.ses.onceSecin); // uyari-kodsuz: form
              play(karaoke ? "ring" : "reminder");
            })
          }
        >
          <Volume2 size={14} /> {metin.ses.deneme}
        </Button>
        {/* Dört ipucu tek açılırda, metinler aynen (docs/planlar/ux-sade.md H5, §9 #25): dört gri kutu yerine */}
        <details className="group/tips">
          <summary className="relative inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-ink-soft underline decoration-current/40 underline-offset-2 outline-none select-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
            {metin.ipucu.baslik(tips.length)}
            <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className="size-3.5 motion-safe:transition-transform group-open/tips:rotate-180" />
          </summary>
          <ul className="list-disc space-y-1 pl-5 text-[13px] leading-5 text-ink-mute">
            {tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </details>
      </div>
    </Card>
  );
}
