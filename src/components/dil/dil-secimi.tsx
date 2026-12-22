"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { DILLER, type Dil } from "@/lib/dil";
import { dilCereziMetni } from "@/lib/dil/cerez";
import { cn } from "@/lib/utils";
import { kisiDiliniKaydet } from "@/server/actions/dil";
import { konsolDiliniKaydet } from "@/server/actions/yonetim-hesap";

import { DIL_ADI, dilMetin } from "./dil-metin";
import { useDil, useMetin, useSayfaDili } from "./dil-saglayici";

/** Boş seçenek: kişinin seçimi yok */
type Secenek = Dil | "";

/**
 * Dil düğmeleri: radyo grubu, ok tuşlarıyla (görünüm seçicisiyle aynı davranış); her seçenek en az 44 px. Dil adları kendi
 * dilinde yazılır ve ekran okuyucuya kendi diliyle okutulur
 */
export function DilSecenekleri({ deger, onSec, label, varsayilan, disabled, kisa, className }: {
  deger: Secenek | null;
  onSec: (v: Secenek) => void;
  label: string;
  /** Üçüncü seçeneğin adı (seçim yok); verilmezse yalnız diller */
  varsayilan?: string;
  disabled?: boolean;
  /** Dar yerde dil adları yerine TR | EN (ad ekran okuyucuda) */
  kisa?: boolean;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const secenekler: { v: Secenek; ad: string; kod?: string }[] = [
    ...DILLER.map((d) => ({ v: d, ad: DIL_ADI[d], kod: d.toUpperCase() })),
    ...(varsayilan ? [{ v: "" as const, ad: varsayilan }] : []),
  ];
  const simdiki = secenekler.findIndex((s) => s.v === deger);
  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    const adim = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!adim || disabled) return;
    e.preventDefault();
    const sonraki = (Math.max(0, simdiki) + adim + secenekler.length) % secenekler.length;
    onSec(secenekler[sonraki].v);
    refs.current[sonraki]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={tus} className={cn("inline-flex max-w-full flex-wrap gap-0.5 rounded-[22px] bg-sunken p-0.5", className)}>
      {secenekler.map((s, i) => {
        const secili = s.v === deger;
        return (
          <button
            key={s.v || "varsayilan"}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={secili}
            aria-label={kisa && s.kod ? s.ad : undefined}
            lang={s.v || undefined}
            tabIndex={secili || (simdiki < 0 && i === 0) ? 0 : -1}
            disabled={disabled}
            onClick={() => (secili ? undefined : onSec(s.v))}
            className={cn(
              "inline-flex min-h-11 min-w-11 flex-auto cursor-pointer items-center justify-center rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:cursor-default disabled:opacity-60",
              secili ? "bg-ink text-on-solid" : "text-ink-mute hover:text-ink",
            )}
          >
            {kisa ? (s.kod ?? s.ad) : s.ad}
          </button>
        );
      })}
    </div>
  );
}

/** Kişinin kendi dili (Hesabım'daki kart ve konsolun kişi menüsü): seçim hemen kaydedilir, sayfa o dilde yeniden çizilir */
export function HesapDili({ deger, konsol, varsayilanli = true, kisa, className }: { deger: Dil | null; konsol?: boolean; varsayilanli?: boolean; kisa?: boolean; className?: string }) {
  const m = useMetin(dilMetin);
  const dil = useDil();
  const [secim, setSecim] = useState<{ taban: Dil | null; v: Secenek } | null>(null);
  const [bekliyor, basla] = useActionTransition();
  // Kaydedilen değer sunucudan gelince yerel seçim düşer. Menüde "Varsayılan" yoktur: seçimi olmayan kişide gördüğü dil işaretli
  const simdi: Secenek = secim && secim.taban === deger ? secim.v : (deger ?? (varsayilanli ? "" : dil));
  const kaydet = (v: Secenek) => {
    setSecim({ taban: deger, v });
    basla(async () => {
      try {
        const res = konsol ? await konsolDiliniKaydet(v || null) : await kisiDiliniKaydet(v || null);
        if (res.ok) return void toast.success(dilMetin(res.data.dil).kaydedildi);
        toast.error(res.error);
        setSecim(null);
      } catch (e) {
        setSecim(null);
        throw e;
      }
    });
  };
  return <DilSecenekleri deger={simdi} onSec={kaydet} label={m.dil} varsayilan={varsayilanli ? m.varsayilan : undefined} disabled={bekliyor} kisa={kisa} className={className} />;
}

// ---------------------------------------------------------------- Girişten önceki sayfalar

/** Düğme bu sayfa açılışından beri kullanıldı mı (giriş formu bildirir: hesaba da sorulur) */
let kullanildi = false;
const dinleyenler = new Set<() => void>();
const dinle = (f: () => void) => {
  dinleyenler.add(f);
  return () => {
    dinleyenler.delete(f);
  };
};

/**
 * Giriş sayfasının dili: bu cihazın çerezine yazılır, kişinin hesabına yazılmaz. Bağlantısı dil taşıyan sayfada (`?dil=`,
 * davet) adresteki de değişir
 */
export function GirisDili({ className }: { className?: string }) {
  const dil = useSayfaDili();
  const router = useRouter();
  const sec = (v: Secenek) => {
    if (!v) return;
    document.cookie = dilCereziMetni(v, location.protocol === "https:");
    document.documentElement.lang = v;
    kullanildi = true;
    dinleyenler.forEach((f) => f());
    const adres = new URL(location.href);
    if (adres.searchParams.has("dil")) {
      adres.searchParams.set("dil", v);
      router.replace(`${adres.pathname}${adres.search}`);
    } else router.refresh();
  };
  return <DilSecenekleri deger={dil} onSec={sec} label={dilMetin(dil).girisDili} kisa className={className} />;
}

/** Giriş formlarının gizli alanları: sayfanın gösterildiği dil ve düğmenin bu girişte kullanılıp kullanılmadığı */
export function DilAlanlari() {
  const dil = useDil();
  const secildi = useSyncExternalStore(dinle, () => kullanildi, () => false);
  return (
    <>
      <input type="hidden" name="dil" value={dil} />
      {secildi ? <input type="hidden" name="dilSecildi" value="1" /> : null}
    </>
  );
}
