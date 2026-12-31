import { CircleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { KapaliKutusu, KodluSatir } from "@/components/panel/kapali-metni";
import { PasswordInput, type PasswordInputProps } from "@/components/ui/password-input";
import { uyariOku } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { kapaliSinifi } from "@/lib/veritabani-kapali";

/*
 * Giriş, parola sıfırlama ve davet ekranlarının ortak parçaları (29 Kasım 2026, AsilPOS'un renkleri; sahibin isteği: "daha
 * hoş bir giriş"): sis zeminde saç telli beyaz kart, çerçeveli alan (etiketi alanın içinde, yazınca yukarı kayar), hap
 * biçimli mürekkep düğme (koyuda beyaz), turuncu odak ve bağlantı. Turuncu yazı koyu tonda (#bf3908, beyazda 5,5:1);
 * parlak turuncu yalnız süs ve odak çizgisi.
 */

/** Beyaz kart (sis zeminde, saç telli). Koyu temada `auth-card` kapsamında siyah ↔ beyaz yer değiştirir (globals.css): kart #0D1012 */
export const authCard = "auth-card w-full rounded-3xl border border-black/[0.08] bg-white p-6 text-black/90 shadow-[0_1px_2px_rgb(13_16_18/0.04),0_24px_48px_-28px_rgb(13_16_18/0.35)] sm:p-9 dark:shadow-none";

/** Çerçeveli alan; telefonda 16px yazı (iOS odaklanınca yakınlaştırmaz) */
export const authInput =
  "h-14 w-full rounded-lg border border-black/35 bg-white px-4 text-base text-black/90 outline-none transition-[border-color,box-shadow] hover:border-black/60 focus:border-[#f04e14] dark:focus:border-[#ff5a1f] focus:shadow-[inset_0_0_0_1px_#f04e14] dark:focus:shadow-[inset_0_0_0_1px_#ff5a1f] aria-invalid:border-[#d62b1f] dark:aria-invalid:border-bad";

/** Hap biçimli birincil düğme */
export const authButton =
  "inline-flex h-12 min-w-36 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0d1012] dark:bg-primary dark:text-on-primary dark:shadow-none px-7 text-base font-semibold text-white shadow-[0_0_6px_rgb(0_0_0/0.24),0_8px_12px_rgb(0_0_0/0.14)] transition-[background-color,box-shadow,transform] hover:bg-[#262b2e] dark:hover:bg-primary/85 active:scale-[0.97] active:shadow-none disabled:cursor-not-allowed disabled:opacity-60";

/** Altı çizili turuncu bağlantı ya da bağlantı gibi düğme */
export const authLink = "cursor-pointer font-semibold text-[#bf3908] dark:text-[#ff7a47] underline underline-offset-2 hover:text-[#9a2e06] dark:hover:text-[#ff9a70]";

/** Alanın içindeki etiket: boşken ortada, odaklanınca ya da doluyken yukarı kayar (alanın `peer` kardeşi) */
const floatingLabel =
  "pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-base text-black/60 transition-all duration-150 peer-focus:top-[1.05rem] peer-focus:text-xs peer-focus:font-semibold peer-focus:text-[#bf3908] dark:peer-focus:text-[#ff7a47] peer-[:not(:placeholder-shown)]:top-[1.05rem] peer-[:not(:placeholder-shown)]:text-xs peer-[:not(:placeholder-shown)]:font-semibold";

/** Parola kutusunun göz düğmesi kartta: yuvarlak, 44 px, alanın sağ iç kenarında */
export const authToggle = "right-1 size-11 rounded-full text-black/60 hover:bg-black/[0.04] hover:text-black focus-visible:ring-[#f04e14]/50 dark:focus-visible:ring-[#ff5a1f]/50";

/**
 * Etiketi alanın içinde duran çerçeveli alan: boşken etiket ortada, odaklanınca ya da doluyken yukarı kayar
 * (`placeholder=" "` ve :placeholder-shown ile; tarayıcının otomatik doldurması da etiketi kaldırır).
 */
export function FloatingField({ id, label, trailing, className, ...props }: ComponentProps<"input"> & { id: string; label: string; trailing?: ReactNode }) {
  return (
    <div className="relative">
      <input id={id} placeholder=" " className={cn(authInput, "peer pt-5 pb-1", trailing ? "pr-12" : null, className)} {...props} />
      <label htmlFor={id} className={floatingLabel}>
        {label}
      </label>
      {trailing ? <div className="absolute top-1/2 right-1 -translate-y-1/2">{trailing}</div> : null}
    </div>
  );
}

/**
 * Etiketi içinde duran parola alanı (FloatingField'ın parola hâli): panelin parola kutusu (ui/password-input.tsx),
 * kartın çerçevesiyle. Göz düğmesi kendi içinde; gizliyken parolanın karakterleri DOM'a yazılmaz.
 */
export function FloatingPasswordField({ id, label, className, ...props }: Omit<PasswordInputProps, "plain" | "after" | "placeholder"> & { id: string; label: string }) {
  return (
    <PasswordInput
      id={id}
      plain
      placeholder=" "
      className={cn(authInput, "peer pt-5 pb-1", className)}
      toggleClassName={authToggle}
      after={
        <label htmlFor={id} className={floatingLabel}>
          {label}
        </label>
      }
      {...props}
    />
  );
}

/**
 * Hata kutusu. `kapali`: eylem veritabanına ulaşamadıysa hatanın kodu (catchingFormAction); kutu o zaman nedeni söyler. Metnin
 * sonunda uyarı kodu varsa (docs/UYARILAR.md) altında Kopyala
 */
export function AuthError({ children, kapali }: { children: ReactNode; kapali?: string }) {
  const sinif = kapaliSinifi(kapali);
  return (
    <p role="alert" className="flex items-start gap-2.5 rounded-lg bg-[#fdf3f2] dark:bg-bad-soft px-4 py-3 text-sm leading-6 text-[#c82014] dark:text-bad">
      <CircleAlert className="mt-1 size-4 shrink-0" aria-hidden="true" />
      {kapali && sinif ? <KapaliKutusu kod={kapali} sinif={sinif} /> : typeof children === "string" && uyariOku(children) ? <KodluSatir metin={children} /> : <span>{children}</span>}
    </p>
  );
}

/** Kartın başlığı */
export function AuthHeading({ title, subtitle }: { title: ReactNode; subtitle?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-[26px] leading-tight font-bold tracking-tight text-pretty text-black/90 sm:text-[28px]">{title}</h1>
      {subtitle ? <p className="mt-1.5 text-[15px] leading-6 text-black/60">{subtitle}</p> : null}
    </header>
  );
}
