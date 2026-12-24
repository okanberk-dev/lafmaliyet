import { cloneElement, isValidElement, type ReactNode } from "react";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";

import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/ui/info-tip";

import { kabukMetin } from "./kabuk-metin";
import { baglamSatiri } from "./nav";

/**
 * Sayfa başlığı: üstte küçük bağlam satırı (kenar çubuğunda bu ekranı açan grubun adı), başlık, tek cümlelik açıklama,
 * sağda eylemler. `tabs` verilirse başlığın altına bölüm sekmeleri gelir.
 *
 * Bağlam satırı ağaçtan türer (docs/planlar/ux-sade.md §3.8): elle yazılmaz, menüde olmayan ad ("Günlük", "Sistem")
 * çıkmaz; üst düzey ekranda (Bugün, Kasa raporu) ve grubun adını taşıyan giriş ekranında (Ayarlar) çizilmez. Telefonda
 * gizli: üst çubuk ekranın adını zaten yazıyor.
 */
export function PageHeader({
  title,
  description,
  more,
  meta,
  toplam,
  actions,
  path,
  role = "admin",
  tabs,
  dil = "tr",
  isTuru,
  className,
}: {
  title: string;
  description?: ReactNode;
  /** Eski uzun açıklama ("nasıl çalışır"): açıklamanın sonunda ⓘ. Personelin ekranında yönetici kavramı içeren metin verilmez */
  more?: string;
  /** Açıklamanın altında tek satır (ör. satış kaynağı) */
  meta?: ReactNode;
  /** "Tümü"nün toplamına girmeyen şubeler (toplamda-yok.tsx); satırı kendisi çizer, yoksa hiçbir şey */
  toplam?: ReactNode;
  actions?: ReactNode;
  /** Ekranın adresi: bağlam satırı rolün ağacından (contextLineOf); üst düzey ekranda çizilmez */
  path?: string;
  /** Ekranı açan rol; iki rolün açtığı sayfada kullanıcınınki, yükleme iskeletinde "staff" (ortak olan en dar bağlam) */
  role?: Role;
  tabs?: ReactNode;
  /** Sayfanın dili: yalnız çevrilmiş sayfa verir (docs/DIL.md); bağlam satırı ve ⓘ o dilde */
  dil?: Dil;
  /** Seçili şubenin iş türü: bağlam satırı menüyle aynı adı yazar (mağazada "Kafe" yerine "Mağaza"); verilmezse kafeninki */
  isTuru?: string | null;
  className?: string;
}) {
  const contextLineOf = baglamSatiri(dil, isTuru);
  const group = path ? contextLineOf(path, role, title) : undefined;
  return (
    <header className={cn("mb-6", className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {group ? <p className="mb-1.5 text-xs text-ink-mute max-sm:hidden">{group}</p> : null}
          <h1 className="text-2xl leading-8 font-semibold tracking-tight text-balance text-ink sm:text-[28px] sm:leading-[1.2]">{title}</h1>
          {description || more ? (
            <p className="mt-1.5 max-w-3xl text-sm leading-6 text-ink-mute">
              {description}
              {more ? (
                <>
                  {description ? " " : null}
                  <InfoTip text={more} label={kabukMetin(dil).nasilCalisir} />
                </>
              ) : null}
            </p>
          ) : null}
          {meta ? <p className="mt-1 text-xs text-ink-mute">{meta}</p> : null}
          {toplam}
        </div>
        {actions ? <div className="no-print flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {tabs ? <div className="no-print mt-5">{tabs}</div> : null}
    </header>
  );
}

/** Kapalı ekranın başlığı, kafenin adını görmeyen hesapta (tip-kapisi.tsx): açıklaması kafeyi anıyorsa açıklamasız */
export function kafesizBaslik(baslik: ReactNode): ReactNode {
  if (!isValidElement<{ description?: ReactNode }>(baslik)) return baslik;
  const { description } = baslik.props;
  return typeof description === "string" && /affogato/i.test(description) ? cloneElement(baslik, { description: undefined }) : baslik;
}
