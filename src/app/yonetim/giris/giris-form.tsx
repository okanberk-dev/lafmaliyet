"use client";

import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";

import { AuthError, AuthHeading, authButton, authCard, authLink, FloatingField, FloatingPasswordField } from "@/app/giris/auth-ui";
import { girisMetin } from "@/app/giris/giris-metin";
import { CodeStep } from "@/app/giris/login-form";
import { useMetin } from "@/components/dil/dil-saglayici";
import { DilAlanlari } from "@/components/dil/dil-secimi";
import { catchingFormAction, type KapaliDurum } from "@/components/ui/action-error";
import { Notice } from "@/components/ui/notice";
import { PAROLA_YENILENDI } from "@/lib/yonetim-host";
import { yonetimGirisAction, yonetimKodAction, yonetimKodVazgecAction, type YonetimGirisState } from "@/server/actions/yonetim-giris";

/**
 * Yönetim konsolunun giriş kartı (docs/planlar/yonetim-konsolu.md › Kim girer): e-posta ve parola, iki adımlı açıksa
 * kod adımı (panelin CodeStep'i, konsolun eylemiyle). Yanlış hesabın yanıtı kayıtsız e-postanınkiyle aynı; "yalnız asıl
 * yönetici" sayfada sabit metin. "Parolamı unuttum" konsolun kendi sayfasına (parola kurtarma kodu), "ladmin" bağlantısı
 * panelin adresinden (APP_URL) gelir. Kurtarma koduyla parola yenilenince (`?parola=yenilendi`) bildirim gösterilir.
 */

// Düşen deneme önceki denemenin kod adımını geri getirmez (panelin girişindeki gibi, src/app/giris/login-form.tsx)
const giris = catchingFormAction(yonetimGirisAction, (fd: FormData) => ({ email: String(fd.get("email") ?? ""), step: undefined }));
const kod = catchingFormAction(yonetimKodAction);

export function YonetimGirisForm({ parolaUnuttum, ladminGiris }: { parolaUnuttum: string; ladminGiris: string }) {
  const m = useMetin(girisMetin);
  const params = useSearchParams();
  const expired = params.get("oturum") === "bitti";
  const yenilendi = params.get("parola") === PAROLA_YENILENDI;
  const [state, action, pending] = useActionState<YonetimGirisState & KapaliDurum, FormData>(giris, {});
  // Kod adımından "Geri" denince aynı sonuç yeniden kod adımı açmasın
  const [left, setLeft] = useState<YonetimGirisState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const codeStep = state.step === "totp" && left !== state;
  const error = codeStep ? null : left === state ? notice : (state.error ?? (expired && !state.email ? m.oturumBitti : null));

  function back(message?: string) {
    setLeft(state);
    setNotice(message ?? null);
    yonetimKodVazgecAction().catch(() => undefined);
  }

  return (
    <div data-component="yonetim-giris" className={authCard}>
      {codeStep ? (
        <>
          <AuthHeading title={m.kod.baslik} subtitle={m.kod.altBaslik} />
          <CodeStep email={state.email} onBack={() => back()} onExpired={back} verifyAction={kod} />
        </>
      ) : (
        <>
          <AuthHeading title={m.girisYap} subtitle={m.konsol.altBaslik} />
          <div className="mb-5 flex flex-col gap-1.5 rounded-lg bg-black/[0.04] px-4 py-3 text-[15px] leading-6 text-black/75">
            <p className="flex items-start gap-2.5">
              <ShieldCheck className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
              <span>{m.konsol.yalnizAsil}</span>
            </p>
            <p className="pl-6.5">{m.konsol.yeniCihaz}</p>
            <p className="flex items-start gap-2.5">
              <KeyRound className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
              <span>{m.konsol.unutursaniz}</span>
            </p>
          </div>
          <form action={action} className="flex flex-col gap-5">
            <DilAlanlari />
            {yenilendi && !state.error ? <Notice tone="good" size="sm" live="polite" title={m.konsol.yenilendi} text={m.konsol.oturumlarKapandi} /> : null}
            <FloatingField
              id="yonetim-email"
              label={m.eposta}
              type="email"
              name="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="email"
              autoFocus={!state.email}
              required
              defaultValue={state.email}
            />
            <FloatingPasswordField id="yonetim-password" label={m.parola} name="password" autoComplete="current-password" autoFocus={Boolean(state.email)} required />
            {error ? (
              <AuthError kapali={left === state ? undefined : state.kapali}>
                {error}
                {state.kurulum && left !== state ? (
                  <>
                    {" "}
                    <a href={ladminGiris} className={authLink}>
                      {m.konsol.panelGirisi}
                    </a>
                  </>
                ) : null}
              </AuthError>
            ) : null}
            <div className="mt-1 flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:justify-between">
              <a href={parolaUnuttum} className={`inline-flex min-h-11 items-center self-start text-[15px] ${authLink}`}>
                {m.unuttum.baslik}
              </a>
              <button type="submit" disabled={pending} className={`${authButton} max-sm:w-full`}>
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {pending ? m.girisYapiliyor : m.girisYap}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
