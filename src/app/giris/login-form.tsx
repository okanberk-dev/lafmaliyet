"use client";

import { ArrowLeft, CircleCheck, KeyRound, Loader2, Mail, ShieldCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";

import { takeLoginEmail } from "@/app/davet/keys";
import { girisMetin } from "@/app/giris/giris-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { DilAlanlari } from "@/components/dil/dil-secimi";
import { catchingFormAction, type KapaliDurum } from "@/components/ui/action-error";
import { YONETIM_PAROLA } from "@/lib/yonetim-host";
import { cancelLoginCodeAction, loginAction, verifyLoginCodeAction, type LoginState, type TotpState } from "@/server/actions/auth";
import { requestPasswordReset, type ForgotState } from "@/server/actions/invites";

import { AuthError, AuthHeading, authButton, authCard, authInput, authLink, FloatingField, FloatingPasswordField } from "./auth-ui";

/**
 * Ağ kesilirse ya da panel güncellendiyse form hata ekranına düşmez; nedeni formun hata satırında (E-51). Yazılan
 * e-posta duruma geri konur: React formu boşaltır, alan `state.email`'den dolar (hatalı parolada olduğu gibi). Önceki
 * denemenin kod adımı kalmaz: "Geri"den sonra düşen deneme kod adımını iletisiz geri getiriyordu
 */
const login = catchingFormAction(loginAction, (fd: FormData) => ({ email: String(fd.get("email") ?? ""), step: undefined }));
const verifyCode = catchingFormAction(verifyLoginCodeAction);
const forgotPassword = catchingFormAction(requestPasswordReset);

/**
 * Giriş kartı: e-posta ve parola, gerekirse ikinci adımda doğrulama kodu. "Parolamı unuttum" aynı kartta ayrı bir
 * adım: e-posta istenir, yanıt her durumda aynıdır (hesabın var olup olmadığı anlaşılmaz). Sade, hareketsiz: kart
 * yeşil zeminde beyaz, alanlar çerçeveli, düğme hap biçimli (auth-ui.tsx).
 */

function SubmitButton({ pending, idle, busy, className }: { pending: boolean; idle: string; busy: string; className?: string }) {
  return (
    <button type="submit" disabled={pending} className={`${authButton} ${className ?? ""}`}>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {pending ? busy : idle}
    </button>
  );
}

/**
 * İkinci adım: doğrulama uygulamasındaki kod ya da kurtarma kodu. `verifyAction`: Yönetim konsolunun girişi kendi kod
 * eylemini verir (src/app/yonetim/giris); verilmezse panelinki
 */
export function CodeStep({
  email,
  onBack,
  onExpired,
  verifyAction = verifyCode,
}: {
  email?: string;
  onBack: () => void;
  onExpired: (message: string) => void;
  verifyAction?: (prev: TotpState, formData: FormData) => Promise<TotpState>;
}) {
  const metin = useMetin(girisMetin);
  const [state, action, pending] = useActionState<TotpState & KapaliDurum, FormData>(verifyAction, {});
  const [mode, setMode] = useState<"app" | "recovery">("app");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.expired) onExpired(state.error ?? metin.kod.sureDoldu);
  }, [state, onExpired, metin.kod.sureDoldu]);
  useEffect(() => {
    inputRef.current?.focus();
  }, [mode]);

  return (
    <form action={action} className="flex flex-col gap-5">
      {/* Kod tutmazsa sunucunun metni kipe göre: kurtarma kodunda "uygulamadaki kodu girin" denmez */}
      <input type="hidden" name="mode" value={mode} />
      <DilAlanlari />
      <p className="flex items-start gap-2.5 text-[15px] leading-6 text-black/70">
        <ShieldCheck className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
        <span>
          {mode === "app" ? metin.kod.uygulamaIste : metin.kod.kurtarmaIste}
          {email ? <span className="block font-semibold text-black/90">{email}</span> : null}
        </span>
      </p>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-black/70">{mode === "app" ? metin.kod.dogrulamaKodu : metin.kod.kurtarmaKodu}</span>
        {mode === "app" ? (
          <input
            ref={inputRef}
            key="app"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            required
            placeholder="123 456"
            className={`${authInput} text-center font-mono text-xl tracking-[0.35em] placeholder:text-black/30`}
          />
        ) : (
          <input
            ref={inputRef}
            key="recovery"
            name="code"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="abcde-fghjk" // dil-sabit: kodun biçimi
            className={`${authInput} text-center font-mono tracking-wider placeholder:text-black/30`}
          />
        )}
      </label>
      {state.error && !state.expired ? <AuthError kapali={state.kapali}>{state.error}</AuthError> : null}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 self-start text-[15px] font-semibold text-black/70 hover:text-black">
          <ArrowLeft className="size-4" aria-hidden /> {metin.geri}
        </button>
        <SubmitButton pending={pending} idle={metin.kod.dogrulaGir} busy={metin.kod.dogrulaniyor} className="max-sm:w-full" />
      </div>
      <button type="button" onClick={() => setMode((m) => (m === "app" ? "recovery" : "app"))} className={`inline-flex min-h-11 items-center gap-1.5 self-start text-[15px] ${authLink}`}>
        <KeyRound className="size-4" aria-hidden />
        {mode === "app" ? metin.kod.telefonYok : metin.kod.uygulamaKodu}
      </button>
    </form>
  );
}

/**
 * "Parolamı unuttum": e-posta → genel yanıt. Sunucuda e-posta gönderimi kapalıysa (RESEND_API_KEY yok) form hiç
 * gösterilmez (bağlantı gönderilecekmiş gibi vaat edilmez); iki yol söylenir: asıl yönetici konsolun "Parolamı unuttum"
 * sayfasında parola kurtarma koduyla yeniler (`asilKurtarma`), öteki hesaplara yöneticisi Kullanıcılar › Giriş
 * bağlantısı ile tek kullanımlık bağlantı iletir.
 */
function ForgotStep({
  defaultEmail,
  onBack,
  emailConfigured,
  asilKurtarma,
}: {
  defaultEmail: string;
  onBack: () => void;
  emailConfigured: boolean;
  asilKurtarma: string;
}) {
  const m = useMetin(girisMetin);
  const [state, action, pending] = useActionState<ForgotState & KapaliDurum, FormData>(forgotPassword, {});
  const backButton = (
    <button type="button" onClick={onBack} className={`inline-flex min-h-11 items-center gap-1.5 self-start text-[15px] ${authLink}`}>
      <ArrowLeft className="size-4" aria-hidden /> {m.unuttum.giriseDon}
    </button>
  );
  if (!emailConfigured) {
    return (
      <div className="flex flex-col gap-4">
        <div role="status" className="flex flex-col gap-3 text-[15px] leading-6 text-black/70">
          <p>{m.unuttum.kapali}</p>
          <p className="flex items-start gap-2.5">
            <KeyRound className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
            <span>
              <strong className="font-semibold text-black/85">{m.unuttum.asilYonetici}</strong>{" "}
              <a href={asilKurtarma} className={authLink}>
                {m.unuttum.kodlaYenile}
              </a>{" "}
              {m.unuttum.konsol}
            </span>
          </p>
          <p className="flex items-start gap-2.5">
            <Mail className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
            <span>
              <strong className="font-semibold text-black/85">{m.unuttum.oteki}</strong> {m.unuttum.otekiYol}
            </span>
          </p>
        </div>
        {backButton}
      </div>
    );
  }
  if (state.message) {
    return (
      <div className="flex flex-col gap-4">
        <p
          role="status"
          className={`flex items-start gap-2.5 rounded-lg px-4 py-3 text-[15px] leading-6 ${state.tone === "ok" ? "bg-good-soft text-good-ink" : "bg-black/[0.04] text-black/80"}`}
        >
          {state.tone === "ok" ? <Mail className="mt-1 size-4 shrink-0" aria-hidden /> : <KeyRound className="mt-1 size-4 shrink-0" aria-hidden />}
          <span>{state.message}</span>
        </p>
        {backButton}
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5">
      <DilAlanlari />
      <p className="text-[15px] leading-6 text-black/70">{m.unuttum.iste}</p>
      <FloatingField
        id="forgot-email"
        label={m.eposta}
        type="email"
        name="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="email"
        autoFocus
        required
        defaultValue={defaultEmail}
      />
      {state.error ? <AuthError kapali={state.kapali}>{state.error}</AuthError> : null}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {backButton}
        <SubmitButton pending={pending} idle={m.unuttum.gonder} busy={m.unuttum.gonderiliyor} className="max-sm:w-full" />
      </div>
    </form>
  );
}

/** `asilKurtarma`: konsolun "Parolamı unuttum" sayfası (asıl yöneticinin parola kurtarma kodu; src/lib/yonetim-host.ts › panelden) */
export function LoginForm({ emailConfigured = true, asilKurtarma = YONETIM_PAROLA }: { emailConfigured?: boolean; asilKurtarma?: string }) {
  const m = useMetin(girisMetin);
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  const expired = params.get("oturum") === "bitti";
  // /davet'te parola kaydedildi
  const passwordSet = params.get("parola") === "yeni";
  // Yönetim konsolunun "Parolamı unuttum" bağlantısı (?parola=unuttum) sıfırlama adımını açar
  const [view, setView] = useState<"login" | "forgot">(params.get("parola") === "unuttum" ? "forgot" : "login");
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [forgotEmail, setForgotEmail] = useState("");
  // Davet / sıfırlama sayfası e-postayı bu sekmede bırakır: alan hazır dolar, parolaya odaklanılır
  useEffect(() => {
    const saved = takeLoginEmail();
    if (saved && emailRef.current && !emailRef.current.value) {
      emailRef.current.value = saved;
      passwordRef.current?.focus();
    }
  }, []);
  const [state, action, pending] = useActionState<LoginState & KapaliDurum, FormData>(login, {});
  // Parola yazarken Caps Lock açıksa uyar (en sık "parola yanlış" sebebi)
  const [caps, setCaps] = useState(false);
  // Kod adımından "Geri" denince aynı sonuç yeniden kod adımı açmasın
  const [left, setLeft] = useState<LoginState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const codeStep = state.step === "totp" && left !== state;
  const error = codeStep ? null : left === state ? notice : (state.error ?? (expired && !state.email ? m.oturumBitti : null));

  function back(message?: string) {
    setLeft(state);
    setNotice(message ?? null);
    // En iyi çaba: bekleyen kod adımının çerezi silinir; istek düşerse çerez kendi süresiyle kalkar
    cancelLoginCodeAction().catch(() => undefined);
  }

  return (
    <div data-component="login-card" className={authCard}>
      {codeStep ? (
        <>
          <AuthHeading title={m.kod.baslik} subtitle={m.kod.altBaslik} />
          <CodeStep email={state.email} onBack={() => back()} onExpired={back} />
        </>
      ) : view === "forgot" ? (
        <>
          <AuthHeading title={m.unuttum.baslik} subtitle={m.unuttum.altBaslik} />
          <ForgotStep defaultEmail={forgotEmail} onBack={() => setView("login")} emailConfigured={emailConfigured} asilKurtarma={asilKurtarma} />
        </>
      ) : (
        <>
          <AuthHeading title={m.girisYap} subtitle={m.affogatoPaneli} />
          <form action={action} className="flex flex-col gap-5">
            <input type="hidden" name="next" value={next} />
            <DilAlanlari />
            {passwordSet && !state.error ? (
              <p role="status" className="flex items-start gap-2.5 rounded-lg bg-good-soft px-4 py-3 text-[15px] leading-6 text-good-ink">
                <CircleCheck className="mt-1 size-4 shrink-0" aria-hidden />
                <span>{m.parolaKaydedildi}</span>
              </p>
            ) : null}
            <p className="-mt-2 text-sm text-black/60">{m.zorunlu}</p>
            <FloatingField
              ref={emailRef}
              id="login-email"
              label={m.eposta}
              type="email"
              name="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="email"
              // Hatalı denemeden sonra e-posta dolu gelir; o zaman parola alanına odaklanılır
              autoFocus={!state.email}
              required
              defaultValue={state.email}
            />
            <div className="flex flex-col gap-1.5">
              {/* Parola kutusu (ui/password-input.tsx): göz düğmesi kendi içinde, gizliyken karakterler DOM'a yazılmaz */}
              <FloatingPasswordField
                ref={passwordRef}
                id="login-password"
                label={m.parola}
                name="password"
                autoComplete="current-password"
                autoFocus={Boolean(state.email)}
                onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
                onBlur={() => setCaps(false)}
                aria-describedby={caps ? "caps-warning" : undefined}
                required
              />
              {caps ? (
                <span id="caps-warning" role="status" className="text-sm font-semibold text-[#c82014] dark:text-bad">
                  {m.capsLock}
                </span>
              ) : null}
            </div>

            {error ? <AuthError kapali={left === state ? undefined : state.kapali}>{error}</AuthError> : null}

            <div className="mt-1 flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(emailRef.current?.value ?? "");
                  setView("forgot");
                }}
                className={`inline-flex min-h-11 items-center self-start text-[15px] ${authLink}`}
              >
                {m.unuttum.baslik}
              </button>
              <SubmitButton pending={pending} idle={m.girisYap} busy={m.girisYapiliyor} className="max-sm:w-full" />
            </div>
          </form>
        </>
      )}
    </div>
  );
}
