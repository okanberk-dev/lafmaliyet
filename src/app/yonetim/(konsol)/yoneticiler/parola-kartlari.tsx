"use client";

import { ExternalLink, KeyRound, Lock, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { PasswordForm } from "@/app/panel/hesap/password-form";
import { RecoveryCodesDialog } from "@/app/panel/hesap/two-factor";
import { kullanicilarMetin } from "@/app/panel/kullanicilar/kullanicilar-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { parolaKodlariMetni } from "@/lib/parola-kodlari-metni";
import { konsolParolaKodlariniOlustur } from "@/server/actions/yonetim-hesap";

import { yoneticilerMetin } from "./yoneticiler-metin";

/*
 * Yönetim konsolu › Yöneticiler › asıl yöneticinin kendi hesabı (docs/ROLLER.md › Asıl yönetici; docs/DEPLOY.md › Asıl
 * yönetici kilitlenirse):
 * - Hesabınız: giriş e-postası kilitli (nedeni ve nasıl değiştiği altında; ASIL_EPOSTA_SABIT), Parolamı değiştir (panelin
 *   Hesabım'ıyla aynı form ve gövde, konsolun eylemi: bu konsol açık kalır, öteki oturumlar kapanır).
 * - Parola kurtarma kodları: kalan kod sayısı, oluştur / yenile (mevcut parolayla); kodlar bir kez gösterilir (kopyala,
 *   indir, yazdır), yenileyince eskiler geçersiz. Parolayı unutunca konsolun "Parolamı unuttum" sayfasında kullanılır.
 */

export function HesabinizKarti({ email, epostaKilidi, hesabim }: { email: string; epostaKilidi: string; hesabim: string }) {
  const m = useMetin(yoneticilerMetin).hesabiniz;
  const k = useMetin(kullanicilarMetin);
  return (
    <Card id="hesabiniz" className="scroll-mt-24">
      <CardHeader icon={<UserRound />} title={m.baslik} description={m.aciklama(m.oturumNotu)} />
      <CardContent className="space-y-5">
        <Field label={k.form.girisEpostasi} htmlFor="hk-eposta" hint={epostaKilidi}>
          <div className="relative">
            <Input id="hk-eposta" type="email" value={email} readOnly aria-readonly className="bg-panel pr-10 text-ink-mute" />
            <Lock className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-mute" aria-hidden />
          </div>
        </Field>
        <div>
          <p className="mb-3 text-sm font-semibold text-ink">{m.parolamiDegistir}</p>
          <PasswordForm email={email} konsol />
        </div>
      </CardContent>
      <CardFooter>
        <span>{m.oturumlarVeUygulamalar}</span>
        <a href={hesabim} className={buttonClass("ghost", "sm", "max-sm:w-full")}>
          {k.yonetici.hesabim} <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </CardFooter>
    </Card>
  );
}

export function ParolaKodlariKarti({ kalan, email }: { kalan: number; email: string }) {
  const dil = useDil();
  const m = useMetin(yoneticilerMetin).kodlar;
  const router = useRouter();
  const [soru, setSoru] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  return (
    <Card id="parola-kurtarma" className="scroll-mt-24">
      <CardHeader
        icon={<KeyRound />}
        title={m.baslik}
        description={m.aciklama}
        meta={
          kalan > 0 ? (
            <Badge dot tone="green">
              {m.kaldi(kalan)}
            </Badge>
          ) : (
            <Badge dot tone="amber">
              {m.kodYok}
            </Badge>
          )
        }
      />
      <CardContent className="space-y-3">
        {kalan === 0 ? (
          <Notice tone="warn" size="sm" risk="veri" title={m.henuzYok.baslik} text={m.henuzYok.metin} />
        ) : kalan <= 2 ? (
          <Notice tone="warn" size="sm" risk="veri" title={m.azaldi.baslik} text={m.azaldi.metin} />
        ) : null}
        <Button variant={kalan === 0 ? "dark" : "secondary"} onClick={() => setSoru(true)} className="w-full sm:w-auto">
          <KeyRound size={16} /> {kalan === 0 ? m.olustur : m.yenile}
        </Button>
      </CardContent>
      {soru ? (
        <ConfirmPasswordDialog
          title={kalan === 0 ? m.soru.olustur : m.soru.yenile}
          description={kalan === 0 ? m.soru.olusturNot : m.soru.yenileNot}
          confirmLabel={m.soru.dugme}
          onClose={() => setSoru(false)}
          onConfirm={async (password) => {
            const res = await konsolParolaKodlariniOlustur(password);
            if (!res.ok) return res.error;
            toast.success(m.olusturuldu);
            setSoru(false);
            setCodes(res.data.codes);
            router.refresh();
            return null;
          }}
        />
      ) : null}
      {codes ? (
        <RecoveryCodesDialog
          codes={codes}
          onClose={() => setCodes(null)}
          title={m.pencere.baslik}
          description={m.pencere.aciklama}
          text={parolaKodlariMetni(codes, email, dil)}
          filename={m.dosya}
          printable
        />
      ) : null}
    </Card>
  );
}
