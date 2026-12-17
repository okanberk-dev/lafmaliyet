"use client";

import { ArrowLeft, KeyRound, Loader2, Mail } from "lucide-react";
import { useActionState, useState } from "react";

import { AuthError, AuthHeading, authButton, authCard, authLink, FloatingField, FloatingPasswordField } from "@/app/giris/auth-ui";
import { catchingFormAction } from "@/components/ui/action-error";
import { PASSWORD_MIN, passwordProblem } from "@/lib/password-rules";
import { yonetimParolaKurtarAction, type ParolaKurtarState } from "@/server/actions/yonetim-parola";

/**
 * Konsolun "Parolamı unuttum" kartı: e-posta, parola kurtarma kodu, iki adımlı açıksa uygulamanın kodu (ya da iki adımlının
 * kurtarma kodu), yeni parola iki kez. Yanlış her şeyde sunucunun tek sözü (hesap ve neyin yanlış olduğu sızmaz).
 * Başarıda sunucu konsol girişine "Parolanız yenilendi" bildirimiyle gönderir. Ağ kesilirse form hata ekranına düşmez
 * (E-51); yazılan e-posta geri konur.
 */

const kurtar = catchingFormAction(yonetimParolaKurtarAction, (fd: FormData) => ({ email: String(fd.get("email") ?? "") }));

export function ParolaKurtarmaFormu({ epostaAcik, panelSifirlama, giris }: { epostaAcik: boolean; panelSifirlama: string; giris: string }) {
  const [state, action, pending] = useActionState<ParolaKurtarState, FormData>(kurtar, {});
  const [email, setEmail] = useState(state.email ?? "");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const short = password.length > 0 && password.length < PASSWORD_MIN;
  // Kural yazarken söylenir (sunucu aynı kuralla yine denetler; yazım hatası deneme hakkından düşmez)
  const weak = !short && password.length > 0 ? passwordProblem(password, email) : null;
  const mismatch = repeat.length > 0 && repeat !== password;

  return (
    <div data-component="yonetim-parola" className={authCard}>
      <AuthHeading title="Parolamı unuttum" subtitle="Asıl yöneticinin parolası" />
      <div className="mb-5 flex flex-col gap-2 rounded-lg bg-black/[0.04] px-4 py-3 text-[15px] leading-6 text-black/75">
        <p className="flex items-start gap-2.5">
          <KeyRound className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
          <span>
            Parola kurtarma kodlarınızdan biriyle yeni parola belirleyin. Kodları daha önce Yönetim konsolu › Yöneticiler › Parola kurtarma kodları&apos;ndan
            oluşturmuş olmalısınız; her kod bir kez çalışır.
          </span>
        </p>
        {epostaAcik ? (
          <p className="flex items-start gap-2.5">
            <Mail className="mt-1 size-4 shrink-0 text-[#bf3908] dark:text-[#ff7a47]" aria-hidden />
            <span>
              Kodunuz yoksa:{" "}
              <a href={panelSifirlama} className={authLink}>
                e-postayla sıfırlama bağlantısı isteyin
              </a>
              .
            </span>
          </p>
        ) : (
          <p className="pl-6.5 text-black/65">Kodunuz yoksa ve e-posta gönderimi kapalıysa yazılımcınız komut satırından tek kullanımlık bir sıfırlama bağlantısı üretebilir.</p>
        )}
      </div>
      <form action={action} className="flex flex-col gap-5">
        <FloatingField
          id="pk-email"
          label="* E-posta"
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="email"
          autoFocus
          required
          maxLength={200}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <FloatingField
          id="pk-kod"
          label="* Parola kurtarma kodu"
          name="kod"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={64}
          className="font-mono tracking-wider"
        />
        <div className="flex flex-col gap-1.5">
          <FloatingField
            id="pk-ikinci"
            label="İki adımlı doğrulama kodu"
            name="ikinci"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={64}
            aria-describedby="pk-ikinci-not"
            className="font-mono tracking-wider"
          />
          <span id="pk-ikinci-not" className="text-sm text-black/60">
            Yalnız iki adımlı doğrulamanız açıksa: uygulamadaki 6 haneli kod ya da iki adımlı kurtarma kodlarınızdan biri.
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <FloatingPasswordField
            id="pk-yeni"
            label="* Yeni parola"
            name="password"
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN}
            maxLength={200}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={short || weak ? true : undefined}
            aria-describedby="pk-yeni-not"
            strength={{ email }}
          />
          <span id="pk-yeni-not" className={`text-sm ${short || weak ? "font-semibold text-[#c82014] dark:text-bad" : "text-black/60"}`}>
            {short ? `En az ${PASSWORD_MIN} karakter (şu an ${password.length})` : (weak ?? `En az ${PASSWORD_MIN} karakter. Başka yerde kullanmadığınız bir parola seçin.`)}
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <FloatingPasswordField
            id="pk-tekrar"
            label="* Yeni parola (tekrar)"
            name="repeat"
            autoComplete="new-password"
            required
            maxLength={200}
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={mismatch ? true : undefined}
          />
          {mismatch ? <span className="text-sm font-semibold text-[#c82014] dark:text-bad">İki parola aynı değil</span> : null}
        </div>
        {state.error ? <AuthError>{state.error}</AuthError> : null}
        <div className="mt-1 flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:justify-between">
          <a href={giris} className={`inline-flex min-h-11 items-center gap-1.5 self-start text-[15px] ${authLink}`}>
            <ArrowLeft className="size-4" aria-hidden /> Girişe dön
          </a>
          <button type="submit" disabled={pending || short || Boolean(weak) || mismatch} className={`${authButton} max-sm:w-full`}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {pending ? "Yenileniyor…" : "Parolayı yenile"}
          </button>
        </div>
      </form>
    </div>
  );
}
