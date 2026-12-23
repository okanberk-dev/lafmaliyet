"use client";

import { Link2, Mail, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { ToggleRow } from "@/components/ui/toggle-row";
import { blockRowText } from "@/lib/notify-recipients";
import { setBranchSettingLink } from "@/server/actions/branch-settings";
import { sendCashTestEmail, updateCashSettings } from "@/server/actions/cash-report";
import type { CashSettingsCardData } from "@/server/cash/settings-card";
import { dilYereli } from "@/lib/dil";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaAyarMetin } from "./ayar-metin";

/**
 * Kasa raporunun gideceği e-posta adresleri, WhatsApp numarası ve çalışanların kısa gün sonu e-postası (yalnız
 * yönetici; şube başına, docs/SUBE.md › Şube başına ayarlar). Kasa sayfası ve Şube ayarları ekranı aynı kartı çizer
 * (veri src/server/cash/settings-card.ts). Birden çok kasa açıkken alıcılarda "Diğer şubeyle aynı": açıkken form çizilmez,
 * bağlandığı şubenin alıcıları salt okunur görünür; kapatılınca bugünkü değerler şubeye kopyalanır. Çalışan listesi her
 * şubenin kendisinin. `blocked`: kayıtlı adreslerden personel ya da pasif hesabın olanlar (E-53): gönderimde düşer,
 * burada ve zilde söylenir. `anchor`: kartın çapası (zilin bağlantısı #rapor-alicilari). `whatsappHere`: ülkesi TR
 * olmayan şubede (KP-10) kasa raporunun WhatsApp metni yok: numara alanı ve WhatsApp sözü çizilmez, kayıt numaraya
 * dokunmaz (kayıtlı değer silinmez). `testHere`: deneme e-postası düğmesi; Kasa raporu ekranının açık olduğu şubede
 * (src/lib/ekran-para.ts) çizilir, e-posta örnek raporu şubenin para birimiyle yazar
 */
export function CashSettingsCard({
  settings,
  emailConfigured,
  blocked = [],
  branchId,
  branchName = null,
  link = null,
  showStaff = true,
  anchor = "rapor-alicilari",
  whatsappHere = true,
  testHere = true,
}: Partial<Pick<CashSettingsCardData, "blocked" | "branchName" | "link" | "showStaff" | "whatsappHere" | "testHere">> &
  Pick<CashSettingsCardData, "settings" | "branchId"> & { emailConfigured: boolean; anchor?: string }) {
  const dil = useDil();
  const m = useMetin(kasaAyarMetin);
  const [recipients, setRecipients] = useState(settings.recipients.join("\n"));
  const [emailEnabled, setEmailEnabled] = useState(settings.emailEnabled);
  const [whatsapp, setWhatsapp] = useState(settings.whatsapp ?? "");
  const [staffRecipients, setStaffRecipients] = useState((settings.staffRecipients ?? []).join("\n"));
  const [staffAmounts, setStaffAmounts] = useState(!!settings.staffAmounts);
  /** "Aynı" seçimini değiştirme onayı: "link" bağlar (hedefle), "own" ayırır (kopyalar) */
  const [confirm, setConfirm] = useState<null | "link" | "own">(null);
  const [target, setTarget] = useState(link?.targets[0]?.id ?? "");
  const [pending, start] = useActionTransition();
  const linked = link?.mode.kind === "linked";
  const here = branchName ?? m.cashSettings.buSube;

  function save() {
    start(async () => {
      // Alıcılar başka şubeninkiyse yalnız çalışan listesi gider (sunucu bağlı şubeye alıcı yazmaz)
      // Çalışan listesi yalnız alanı çizildiyse (ModPOS'lu şubenin kartında yok; sunucu gönderilmeyene dokunmaz)
      // WhatsApp numarası yalnız alanı çizildiyse (yabancı şubede yok; sunucu gönderilmeyen numaraya dokunmaz)
      const res = await updateCashSettings({
        branchId,
        ...(linked ? {} : { recipients, emailEnabled, ...(whatsappHere ? { whatsapp } : {}) }),
        ...(showStaff ? { staffRecipients, staffAmounts } : {}),
      });
      if (!res.ok) return void toast.error(res.error);
      if (!linked) {
        setRecipients(res.data.recipients.join("\n"));
        setWhatsapp(res.data.whatsapp ?? "");
      }
      if (showStaff) setStaffRecipients((res.data.staffRecipients ?? []).join("\n"));
      toast.success(m.cashSettings.kasaRaporuAlicilariKaydedildi, { description: linked ? undefined : res.data.recipients.join(", ") || m.cashSettings.ePostaKapali });
    });
  }

  function test() {
    start(async () => {
      const res = await sendCashTestEmail(branchId);
      if (res.ok) {
        toast.success(m.cashSettings.denemeEPostasiAdrese(res.data.to), {
          description: res.data.skipped ? m.cashSettings.gonderilmediGelmezseIstenmeyenSpam(res.data.skipped) : m.cashSettings.gelmezseIstenmeyenSpamKlasorune,
        });
      }
      else toast.error(res.error, { duration: 10_000 });
    });
  }

  function changeLink(to: "link" | "own") {
    start(async () => {
      const res = await setBranchSettingLink({ branchId, group: "kasa.rapor", sameAs: to === "link" ? target : null });
      if (!res.ok) return void toast.error(res.error);
      setConfirm(null);
      toast.success(to === "link" ? m.cashSettings.alicilarArtikOrtak : m.cashSettings.kendiAlicilariniKullaniyor(here), {
        description: to === "link" ? undefined : m.cashSettings.bugunkuDegerlerKopyalandiSimdi,
      });
    });
  }

  const targetName = link?.targets.find((t) => t.id === target)?.name ?? link?.targets[0]?.name ?? "";

  return (
    <Card id={anchor} className="scroll-mt-20">
      <CardHeader
        icon={<Mail />}
        title={branchName ? m.cashSettings.raporAlicilari(branchName) : m.cashSettings.raporAlicilari2}
        description={branchName ? m.cashSettings.personelKasasininRaporunu(branchName) : m.cashSettings.personelRaporuGonderinceBu}
      />
      <div className="space-y-3 px-5 pb-5">
        {!emailConfigured ? (
          <Notice
            tone="neutral"
            size="sm"
            title={whatsappHere ? m.cashSettings.ePostaGonderimiKurulmadi : m.cashSettings.ePostaGonderimiKurulmadi2}
            tech={m.cashSettings.vercelResendApiKey}
          />
        ) : null}
        {link?.mode.kind !== "linked" && settings.emailEnabled && !settings.recipients.length ? (
          <Notice
            tone="warn"
            size="sm"
            title={m.cashSettings.buSubeninAlicisiYok}
            text={m.cashSettings.raporBaskaSubeninAlicilarina}
          />
        ) : null}
        {blocked.length ? (
          <Notice
            tone="bad"
            size="sm"
            title={m.cashSettings.buAdreslereRaporGitmez}
            text={
              <>
                {blocked.map((b) => (
                  <span key={b.email} className="block break-words">
                    <span className="font-medium text-ink">{b.email}</span>: {blockRowText(dil)[b.reason].toLocaleLowerCase(dilYereli(dil))}
                  </span>
                ))}
                {/* Neden kişiye göre: personele karaoke ön ödemesi gitmesin; pasif hesaba e-posta hiç gitmez */}
                <span className="block">
                  {m.cashSettings.listedenCikarinYaDa(blocked.some((b) => b.reason === "staff" || b.reason === "manager") ? m.cashSettings.kasaEPostasindaKaraoke : m.cashSettings.pasifHesabaEPosta, blocked.length > 1 ? m.cashSettings.buAdresleri : m.cashSettings.buAdresi)}
                </span>
              </>
            }
          />
        ) : null}
        {link && (linked || link.targets.length) ? (
          <ToggleRow
            title={linked ? m.cashSettings.ileAyni(link.gizli ? m.cashSettings.baskaBirSube : (link.toName ?? targetName)) : link.targets.length === 1 ? m.cashSettings.ileAyni(targetName) : m.cashSettings.digerSubeyleAyni}
            description={
              linked
                ? m.cashSettings.alicilariniKullanir(here, link.gizli ? m.cashSettings.baskaBirSubenin : m.cashSettings.subesinin(link.toName ?? targetName), whatsappHere ? m.cashSettings.veWhatsappNumarasini : "")
                : m.cashSettings.acarsanizBuSubeninAlicilari
            }
            label={m.cashSettings.digerSubeyleAyniAlicilar}
            checked={linked}
            disabled={pending}
            onChange={(v) => setConfirm(v ? "link" : "own")}
          />
        ) : null}
        {link?.sharedWith.length ? (
          <p className="flex items-start gap-2 text-[13px] text-ink-mute">
            <Link2 size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {m.cashSettings.deBuAlicilariKullaniyor(link.sharedWith.join(", "), link.sharedWith.length > 1 ? m.cashSettings.subeleri : m.cashSettings.subesi)}
            </span>
          </p>
        ) : null}
        {linked ? (
          <div className="space-y-2 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
            <p className="text-ink">
              <span className="text-ink-mute">{m.cashSettings.ePosta}</span> {settings.emailEnabled ? settings.recipients.join(", ") || m.cashSettings.aliciYok : m.cashSettings.kapali}
            </p>
            {settings.whatsapp && whatsappHere ? (
              <p className="text-ink">
                <span className="text-ink-mute">WhatsApp:</span> {settings.whatsapp}
              </p>
            ) : null}
            {link?.mode.kind === "linked" && !link.gizli ? (
              <ButtonLink href={`/panel/subeler/${encodeURIComponent(link.mode.to)}#rapor-alicilari`} variant="secondary" size="sm" className="max-sm:w-full">
                {m.cashSettings.subesindeDuzenle(link.toName)}
              </ButtonLink>
            ) : null}
          </div>
        ) : (
          <>
            <ToggleRow title={m.cashSettings.ePostaGonder} description={whatsappHere ? m.cashSettings.kapaliykenRaporYalnizPanelde : m.cashSettings.kapaliykenRaporYalnizPanelde2} label={m.cashSettings.kasaRaporuEPostasi} checked={emailEnabled} onChange={setEmailEnabled} />
            <Field label={m.cashSettings.ePostaAdresleri} htmlFor={`${anchor}-alicilar`} hint={m.cashSettings.herSatiraBirAdres}>
              <Textarea id={`${anchor}-alicilar`} value={recipients} onChange={(e) => setRecipients(e.target.value)} rows={3} spellCheck={false} autoCapitalize="none" />
            </Field>
          </>
        )}
        {showStaff ? (
          <>
            <Field label={m.cashSettings.calisanlarAsilposGunSonu} htmlFor={`${anchor}-calisan`} hint={m.cashSettings.herSatiraBirAdres2}>
              <Textarea id={`${anchor}-calisan`} value={staffRecipients} onChange={(e) => setStaffRecipients(e.target.value)} rows={3} spellCheck={false} autoCapitalize="none" />
            </Field>
            <ToggleRow title={m.cashSettings.calisanEPostasindaTutarlar} description={m.cashSettings.acikkenCiroVeOdeme} label={m.cashSettings.calisanEPostasindaTutarlar} checked={staffAmounts} onChange={setStaffAmounts} />
          </>
        ) : null}
        {linked || !whatsappHere ? null : (
          <Field label={m.cashSettings.whatsappNumarasi} htmlFor={`${anchor}-wp`} hint={m.cashSettings.istegeBagliWhatsappIle}>
            <Input id={`${anchor}-wp`} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" placeholder={m.cashSettings.or053212345} autoComplete="off" />
          </Field>
        )}
        <div className="flex flex-wrap gap-2">
          {linked && !showStaff ? null : (
            <Button onClick={save} disabled={pending}>
              {pending ? m.cashSettings.kaydediliyor : m.cashSettings.kaydet}
            </Button>
          )}
          {testHere ? (
            <Button variant="secondary" onClick={test} disabled={pending || !emailConfigured}>
              <Send size={14} />{" "}{m.cashSettings.denemeEPostasi}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={confirm === "own"}
        onClose={() => setConfirm(null)}
        onConfirm={() => changeLink("own")}
        pending={pending}
        tone="primary"
        confirmLabel={m.cashSettings.ayir}
        title={m.cashSettings.kendiAlicilariniKullansinMi(here)}
        description={m.cashSettings.bugunkuDegerlerAlicilariBu(link?.gizli ? m.cashSettings.baskaBirSubenin : m.cashSettings.subesinin(link?.toName ?? m.cashSettings.bagli), whatsappHere ? m.cashSettings.veWhatsappNumarasi : "")}
      />
      <ConfirmDialog
        open={confirm === "link"}
        onClose={() => setConfirm(null)}
        onConfirm={() => changeLink("link")}
        pending={pending}
        tone="primary"
        confirmLabel={m.cashSettings.ayniYap}
        title={m.cashSettings.veAyniAlicilariKullansin(here, link && link.targets.length > 1 ? m.cashSettings.secilenSube : targetName)}
        description={
          <div className="space-y-3">
            <p>
              {m.cashSettings.buSubeninKendiAlicilari(whatsappHere ? m.cashSettings.veWhatsappNumarasi : "", targetName)}
            </p>
            {link && link.targets.length > 1 ? (
              <Field label={m.cashSettings.hangiSubeyleAyni} htmlFor={`${anchor}-hedef`}>
                <Select id={`${anchor}-hedef`} value={target} onChange={(e) => setTarget(e.target.value)}>
                  {link.targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>
        }
      />
    </Card>
  );
}
