"use client";

import { ExternalLink, KeyRound, Lock, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { PasswordForm } from "@/app/panel/hesap/password-form";
import { RecoveryCodesDialog } from "@/app/panel/hesap/two-factor";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { parolaKodlariMetni } from "@/lib/parola-kodlari-metni";
import { konsolParolaKodlariniOlustur } from "@/server/actions/yonetim-hesap";

/*
 * Yönetim konsolu › Yöneticiler › asıl yöneticinin kendi hesabı (docs/ROLLER.md › Asıl yönetici; docs/DEPLOY.md › Asıl
 * yönetici kilitlenirse):
 * - Hesabınız: giriş e-postası kilitli (nedeni ve nasıl değiştiği altında; ASIL_EPOSTA_SABIT), Parolamı değiştir (panelin
 *   Hesabım'ıyla aynı form ve gövde, konsolun eylemi: bu konsol açık kalır, öteki oturumlar kapanır).
 * - Parola kurtarma kodları: kalan kod sayısı, oluştur / yenile (mevcut parolayla); kodlar bir kez gösterilir (kopyala,
 *   indir, yazdır), yenileyince eskiler geçersiz. Parolayı unutunca konsolun "Parolamı unuttum" sayfasında kullanılır.
 */

const OTURUM_NOTU = "Asil yönetim panelindeki ve öteki cihazlardaki oturumlarınız kapanır; bu konsol açık kalır.";

export function HesabinizKarti({ email, epostaKilidi, hesabim }: { email: string; epostaKilidi: string; hesabim: string }) {
  return (
    <Card id="hesabiniz" className="scroll-mt-24">
      <CardHeader icon={<UserRound />} title="Hesabınız" description={`Parolanızı buradan değiştirebilirsiniz. ${OTURUM_NOTU}`} />
      <CardContent className="space-y-5">
        <Field label="Giriş e-postası" htmlFor="hk-eposta" hint={epostaKilidi}>
          <div className="relative">
            <Input id="hk-eposta" type="email" value={email} readOnly aria-readonly className="bg-panel pr-10 text-ink-mute" />
            <Lock className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-mute" aria-hidden />
          </div>
        </Field>
        <div>
          <p className="mb-3 text-sm font-semibold text-ink">Parolamı değiştir</p>
          <PasswordForm email={email} konsol />
        </div>
      </CardContent>
      <CardFooter>
        <span>Oturumlarınız ve bağlı uygulamalar Asil yönetim paneli › Hesabım&apos;da.</span>
        <a href={hesabim} className={buttonClass("ghost", "sm", "max-sm:w-full")}>
          Hesabım <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </CardFooter>
    </Card>
  );
}

export function ParolaKodlariKarti({ kalan, email }: { kalan: number; email: string }) {
  const router = useRouter();
  const [soru, setSoru] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  return (
    <Card id="parola-kurtarma" className="scroll-mt-24">
      <CardHeader
        icon={<KeyRound />}
        title="Parola kurtarma kodları"
        description="Parolanızı unutursanız konsolun giriş sayfasındaki “Parolamı unuttum” ile bu kodlardan biriyle yeni parola belirlersiniz. E-posta gönderimi kapalıyken de çalışır. İki adımlı doğrulamanız açıksa uygulamanın kodu da istenir."
        meta={
          kalan > 0 ? (
            <Badge dot tone="green">
              {kalan} kod kaldı
            </Badge>
          ) : (
            <Badge dot tone="amber">
              Kod yok
            </Badge>
          )
        }
      />
      <CardContent className="space-y-3">
        {kalan === 0 ? (
          <Notice tone="warn" size="sm" risk="veri" title="Henüz parola kurtarma kodunuz yok" text="Oluşturup güvenli bir yerde (kasada, parola yöneticisinde) saklayın." />
        ) : kalan <= 2 ? (
          <Notice tone="warn" size="sm" risk="veri" title="Parola kurtarma kodunuz azaldı" text="Yenilerini oluşturun; eskiler geçersiz olur." />
        ) : null}
        <Button variant={kalan === 0 ? "dark" : "secondary"} onClick={() => setSoru(true)} className="w-full sm:w-auto">
          <KeyRound size={16} /> {kalan === 0 ? "Kod oluştur" : "Kodları yenile"}
        </Button>
      </CardContent>
      {soru ? (
        <ConfirmPasswordDialog
          title={kalan === 0 ? "Parola kurtarma kodları oluştur" : "Parola kurtarma kodlarını yenile"}
          description={
            kalan === 0
              ? "Onaylamak için mevcut parolanızı girin. Sekiz kod bir kez gösterilir."
              : "Eski kodların hepsi geçersiz olur. Onaylamak için mevcut parolanızı girin; sekiz yeni kod bir kez gösterilir."
          }
          confirmLabel="Oluştur"
          onClose={() => setSoru(false)}
          onConfirm={async (password) => {
            const res = await konsolParolaKodlariniOlustur(password);
            if (!res.ok) return res.error;
            toast.success("Parola kurtarma kodları oluşturuldu");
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
          title="Parola kurtarma kodlarınız"
          description="Parolanızı unutursanız konsolun “Parolamı unuttum” sayfasında bu kodlardan birini kullanın. Her kod bir kez çalışır ve bir daha gösterilmez."
          text={parolaKodlariMetni(codes, email)}
          filename="asil-yonetim-parola-kurtarma-kodlari.txt"
          printable
        />
      ) : null}
    </Card>
  );
}
