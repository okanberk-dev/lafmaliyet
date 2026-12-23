"use client";

import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import { catchingFormAction, useActionTransition } from "@/components/ui/action-error";
import { useCalmMotion } from "@/components/ui/motion";
import { EASE_OUT } from "@/components/akmanos/lib/motion-ease";
import { AsilAvatar } from "@/components/brand";
import { sayfaDili, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import "@/lib/auth-metin";
import { cozHata } from "@/lib/dil/hata";
import { PASSWORD_MIN, passwordProblem } from "@/lib/password-rules";
import { changePasswordAction, updateProfile, type PasswordState } from "@/server/actions/auth";
import { konsolParolaDegistir } from "@/server/actions/yonetim-hesap";

/** Ağ kesilirse ya da panel güncellendiyse form hata ekranına düşmez; nedeni formun hata satırında (E-51) */
const changePassword = catchingFormAction(changePasswordAction);
/** Yönetim konsolu › Yöneticiler › Parolamı değiştir: aynı gövde, konsol oturumu (src/server/actions/yonetim-hesap.ts) */
const changePasswordKonsol = catchingFormAction(konsolParolaDegistir);

/**
 * AsilPOS avatarı, büyük boy (kenar çubuğundaki profil menüsüyle aynı; `AsilAvatar`, src/components/brand.tsx).
 * Fotoğraf yok: baş harfler. Kart açılırken avatar hafifçe belirir; hareket azaltılınca anında görünür.
 */
export function AccountAvatar({ name, className }: { name: string; className?: string }) {
  const reduce = useCalmMotion();
  return (
    // Başlangıç sunucuda ve istemcide aynı (hidrasyon uyuşmazlığı olmasın); hareket azaltılınca anında görünür
    <motion.div
      initial={reduce ? false : { opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={reduce ? { duration: 0 } : { duration: 0.45, ease: EASE_OUT }}
    >
      <AsilAvatar name={name} size="lg" className={className} />
    </motion.div>
  );
}

/**
 * `email`: kişinin giriş e-postası (parolada geçmesin kuralı yazarken de söylenir). `konsol`: Yönetim konsolunun kartı
 * (konsolun eylemi; bu tarayıcının konsol oturumu yenilenir, öteki oturumlar kapanır)
 */
export function PasswordForm({ email, konsol = false }: { email: string; konsol?: boolean }) {
  const m = useMetin(hesapMetin);
  const dil = useDil();
  const [state, action, pending] = useActionState<PasswordState, FormData>(konsol ? changePasswordKonsol : changePassword, {});
  const ref = useRef<HTMLFormElement>(null);
  // Yazarken uyarı: kısa parola ve tekrarın tutmaması gönderilmeden görünsün (sunucu yine denetler)
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const tooShort = next.length > 0 && next.length < PASSWORD_MIN;
  // Kolay tahmin edilen ve e-postayı içeren parola da yazarken söylenir (sunucu aynı kuralla yine denetler)
  const weak = !tooShort && next.length > 0 ? passwordProblem(next, email) : null;
  const mismatch = repeat.length > 0 && repeat !== next;
  useEffect(() => {
    if (state.ok) {
      // Dil değişince yeniden söylenmesin: metin o an okunur
      toast.success(hesapMetin(sayfaDili()).parola.degisti);
      ref.current?.reset();
    }
  }, [state]);
  return (
    <form
      ref={ref}
      action={action}
      onReset={() => {
        setNext("");
        setRepeat("");
      }}
      className="space-y-4"
    >
      <Field label={m.parola.mevcut} htmlFor="pw-c">
        <PasswordInput id="pw-c" name="current" autoComplete="current-password" required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.parola.yeni} hint={m.parola.enAz8} error={tooShort ? m.parola.enAzSimdi(PASSWORD_MIN, next.length) : (weak ? cozHata(weak, dil) : undefined)} htmlFor="pw-n">
          <PasswordInput
            id="pw-n"
            name="next"
            autoComplete="new-password"
            required
            minLength={8}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={tooShort || Boolean(weak) || undefined}
            strength={{ email }}
          />
        </Field>
        <Field label={m.parola.tekrar} error={mismatch ? m.parola.ayniDegil : undefined} htmlFor="pw-r">
          <PasswordInput
            id="pw-r"
            name="repeat"
            autoComplete="new-password"
            required
            minLength={8}
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={mismatch || undefined}
          />
        </Field>
      </div>
      {state.error ? (
        <Notice tone="bad" size="sm" live="assertive" title={state.error} />
      ) : null}
      <Button type="submit" disabled={pending || tooShort || Boolean(weak) || mismatch} className="w-full">
        {pending ? m.kaydediliyor : m.parola.degistir}
      </Button>
    </form>
  );
}

/**
 * Ad ve giriş e-postası; değişiklik parolayla onaylanır. `emailLocked`: asıl yöneticinin e-postası değişmez (yetki adrese
 * bağlı; docs/ROLLER.md › Asıl yönetici): alan salt okunur, nedeni altında (sunucu da reddeder)
 */
export function ProfileForm({ name: initialName, email: initialEmail, emailLocked = null }: { name: string; email: string; emailLocked?: string | null }) {
  const m = useMetin(hesapMetin);
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const dirty = name.trim() !== initialName || email.trim().toLowerCase() !== initialEmail;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await updateProfile({ name, email, password });
      if (!res.ok) return setError(res.error);
      setPassword("");
      toast.success(m.bilgi.guncellendi);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.bilgi.ad} htmlFor="pr-n">
          <Input id="pr-n" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={80} />
        </Field>
        <Field label={m.bilgi.girisEposta} htmlFor="pr-e" hint={emailLocked ?? undefined}>
          <Input
            id="pr-e"
            type="email"
            value={email}
            readOnly={emailLocked !== null}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            className={emailLocked !== null ? "bg-panel text-ink-mute" : undefined}
          />
        </Field>
      </div>
      {dirty ? (
        <Field label={m.bilgi.parola} htmlFor="pr-p" hint={m.bilgi.parolaNeden}>
          <PasswordInput id="pr-p" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
      ) : null}
      {error ? (
        <Notice tone="bad" size="sm" live="assertive" title={error} />
      ) : null}
      <Button type="submit" variant="secondary" disabled={pending || !dirty || !password} className="w-full sm:w-auto">
        {pending ? m.kaydediliyor : m.bilgi.kaydet}
      </Button>
    </form>
  );
}
