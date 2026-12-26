"use client";

import { Check, Copy, Mail, MessageCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { SEND_OFFLINE_TEXT, tryAction } from "@/components/ui/action-error";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useKitMetni } from "@/components/ui/kit-dili";
import { Notice } from "@/components/ui/notice";
import { emailAccess } from "@/server/actions/invites";

import { accessSheetText, credentialsText, formatExpiry, whatsappUrl, type AccessInfo } from "./access";
import { CloseGuardFooter } from "./close-guard";
import { erisimMetin } from "./erisim-metin";
import { useCopied } from "./password-field";

const TAP = "h-11 pointer-coarse:h-11 w-full";

function Row({
  metin,
  children,
  note,
  copyKey,
  value,
  copied,
  onCopy,
}: {
  metin: { ad: string; kopyala: string; kopyalandi: string };
  children: ReactNode;
  note?: ReactNode;
  copyKey: string;
  value: string;
  copied: string | null;
  onCopy: (key: string, value: string, okMessage: string) => void | Promise<void>;
}) {
  return (
    <div className="flex items-start gap-2 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-ink-mute">{metin.ad}</dt>
        <dd className="mt-0.5 text-[15px] font-medium wrap-anywhere text-ink select-all">{children}</dd>
        {note ? <dd className="mt-1 text-xs text-ink-mute">{note}</dd> : null}
      </div>
      <button
        type="button"
        onClick={() => onCopy(copyKey, value, metin.kopyalandi)}
        className="-mr-1 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-mute hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
        aria-label={metin.kopyala}
      >
        {copied === copyKey ? <Check size={17} className="text-good" /> : <Copy size={17} />}
      </button>
    </div>
  );
}

/**
 * "Giriş bilgileri": kullanıcı eklenince, yeni parola verilince, davet ya da sıfırlama bağlantısı oluşunca açılır.
 * Panel adresi, e-posta, parola (yalnızca yönetici belirlediyse) ya da tek kullanımlık bağlantı; hepsi tek mesaj
 * olarak kopyalanır, WhatsApp'ta paylaşılır ya da kişinin e-postasına gönderilir. Parola ve bağlantı bir daha
 * gösterilmez: hiçbiri kopyalanmadan, paylaşılmadan ya da gönderilmeden kapatılmak istenirse (arka plana dokunma,
 * aşağı çekme, Esc, ✕, Tamam) önce sorulur.
 */
export function AccessSheet({ info, emailConfigured, onClose }: { info: AccessInfo; emailConfigured: boolean; onClose: () => void }) {
  const m = useMetin(erisimMetin);
  const kit = useKitMetni();
  const dil = useDil();
  // Kopyalama sonucu pencerenin içinde yazar: telefonda üstte çıkan bildirim başlığı ve ✕'i örtmesin
  const { copied, copy } = useCopied({ quiet: true, hata: m.kopyalanamadi });
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Parola ya da bağlantı bir yere aktarıldı mı (kopyala, WhatsApp, e-posta)
  const [kept, setKept] = useState(false);
  const [asking, setAsking] = useState(false);
  // Mesaj kişinin dilinde (`info.dil`), pencere okuyanın
  const message = credentialsText(info);
  const secret = info.kind === "password" ? info.handle : info.token;
  const { title, description } = accessSheetText(info, dil);
  const iletilmedi = info.kind === "password" ? m.iletilmedi.parola : m.iletilmedi.baglanti;
  const birDaha = info.kind === "password" ? m.birDaha.parola : m.birDaha.baglanti;

  const copyRow = async (key: string, value: string, okMessage: string) => {
    const ok = await copy(key, value);
    if (!ok) return;
    setNote(okMessage);
    if (key === "password" || key === "link" || key === "all") keep();
  };
  // Parola ya da bağlantı iletildi: kapatmak artık sorulmaz (soru açıksa kalkar)
  const keep = () => {
    setKept(true);
    setAsking(false);
  };
  // Arka plana dokunma, aşağı çekme, Esc, ✕ ve Tamam: iletilmediyse pencerenin altında sorulur (soru açıkken tekrar
  // denemek pencereyi kapatmaz; "Yine de kapat" gerekir)
  const requestClose = () => {
    if (kept) onClose();
    else setAsking(true);
  };

  async function sendMail() {
    if (!secret) return;
    setSending(true);
    // dil-sabit: bildirim bu sabiti kişinin diline çevirir (action-error.ts eylemMetni)
    const res = await tryAction(() => emailAccess({ userId: info.userId, kind: info.kind, secret, reason: info.reason }), { offline: SEND_OFFLINE_TEXT });
    setSending(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    // Sonuç düğmede ("Gönderildi") ve altındaki satırda yazar
    setSentTo(res.data.to);
    setNote(null);
    keep();
  }

  return (
    <Dialog
      open
      onClose={requestClose}
      title={title}
      description={description}
      footer={
        asking ? (
          <CloseGuardFooter
            title={iletilmedi.uyari}
            description={iletilmedi.aciklama}
            confirmLabel={m.iletilmedi.yineKapat}
            onStay={() => setAsking(false)}
            onLeave={onClose}
          />
        ) : (
          <Button onClick={requestClose} className="max-sm:h-11 max-sm:w-full">
            {kit.tamam}
          </Button>
        )
      }
    >
      <div className="space-y-4 pb-2">
        <dl className="divide-y divide-line rounded-card bg-panel px-4 py-3.5">
          <Row metin={m.bilgi.adres} copyKey="url" value={info.loginUrl} copied={copied} onCopy={copyRow}>
            {info.loginUrl}
          </Row>
          <Row metin={m.bilgi.eposta} copyKey="email" value={info.email} copied={copied} onCopy={copyRow}>
            {info.email}
          </Row>
          {info.kind === "password" && info.password ? (
            <Row metin={m.bilgi.parola} copyKey="password" value={info.password} copied={copied} onCopy={copyRow}>
              <span className="font-mono text-base tracking-wide">{info.password}</span>
            </Row>
          ) : null}
          {info.link ? (
            <Row
              metin={info.kind === "invite" ? m.bilgi.davet : m.bilgi.sifirlama}
              copyKey="link"
              value={info.link}
              copied={copied}
              onCopy={copyRow}
              note={info.expiresAt ? m.bilgi.tekKullanimlikSon(formatExpiry(info.expiresAt, dil)) : m.bilgi.tekKullanimlik}
            >
              <span className="text-[13px] leading-5 font-normal text-ink-soft">{info.link}</span>
            </Row>
          ) : null}
        </dl>

        <div className="space-y-2">
          <div className="grid gap-2">
            <Button className={TAP} onClick={() => copyRow("all", message, m.gonder.mesajKopyalandi)}>
              {copied === "all" ? <Check size={16} /> : <Copy size={16} />} {copied === "all" ? m.kopyalandi : m.kopyala}
            </Button>
            <a
              href={whatsappUrl(message)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                keep();
                setNote(m.gonder.whatsappAcildi);
              }}
              className={buttonClass("secondary", "md", TAP)}
            >
              <MessageCircle size={16} /> {m.gonder.whatsapp}
            </a>
            <Button variant="secondary" className={TAP} disabled={!emailConfigured || sending || !secret || sentTo !== null} onClick={sendMail}>
              {sentTo ? <Check size={16} /> : <Mail size={16} />} {sending ? m.gonder.gonderiliyor : sentTo ? m.gonder.gonderildi : m.gonder.eposta}
            </Button>
          </div>
          {/* Kopyalama / gönderim sonucu burada yazar (ekran okuyucu da duyurur) */}
          <div aria-live="polite" className="space-y-1.5">
            {note ? <Notice tone="good" size="line" title={note} /> : null}
            {!emailConfigured ? (
              <Notice
                tone="neutral"
                size="sm"
                title={info.kind === "password" ? m.gonder.kapaliParola : m.gonder.kapaliBaglanti}
                tech={m.gonder.kapaliNeden}
              />
            ) : sentTo ? (
              <Notice tone="good" size="line" title={m.gonder.adreseGonderildi(sentTo)} />
            ) : null}
          </div>
        </div>

        <details className="group rounded-card bg-surface ring-1 ring-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-[13px] font-medium text-ink-soft select-none">{m.gonder.mesajiGor}</summary>
          <pre className="px-4 pb-4 font-sans text-[13px] leading-5 whitespace-pre-wrap break-words text-ink-soft">{message}</pre>
        </details>

        <Notice
          tone="warn"
          size="sm"
          risk="veri"
          title={birDaha.baslik}
          text={birDaha.aciklama}
        />
      </div>
    </Dialog>
  );
}
