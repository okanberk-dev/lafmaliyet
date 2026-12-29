"use client";

import { ExternalLink, HelpCircle, QrCode, Settings, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";

import { ProfileDropdown, type ProfileDropdownItem } from "@/components/akmanos/profile-dropdown";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kabuguSil } from "@/components/magaza/kabuk-sil";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { toastUnreachable } from "@/components/ui/action-error";
import { forgetAssistantData } from "@/lib/assistant/history";
import type { Role } from "@/lib/constants";
import { rolMetin } from "@/lib/rol-metin";
import { logoutAction } from "@/server/actions/auth";

import { forgetDeviceOnSignOut } from "./live/push-client";
import { ThemeChoice } from "./theme-choice";

export type PanelUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  /** false: şubelerle sınırlı yönetici ve işletme geneli onun değil (docs/ROLLER.md): kafelerin sitesi, QR menüsü ve yönetici Yardım'ı yok */
  isletme?: boolean;
};

/** Tarayıcı deposu (kapalıysa null: gizli sekme, engelli site verisi) */
function safeStore(kind: "localStorage" | "sessionStorage"): Storage | null {
  try {
    return window[kind];
  } catch {
    return null;
  }
}

/**
 * Profil menüsü (Hesabım, Ayarlar, Yardım, site, görünüm, çıkış). Yönetici masaüstünde sağ üstte (top-actions.tsx);
 * personelde ve telefonda kenar çubuğunun / çekmecenin altında (sidebar.tsx).
 */
export function PanelProfileMenu({
  user,
  placement,
  align,
  className,
  kafesiz = false,
}: {
  user: PanelUser;
  placement: "top" | "bottom";
  align: "start" | "end";
  className?: string;
  /** Mağazaya ya da yurt dışı şubesine bağlı hesap (src/lib/eposta-marka.ts): kafelerin sitesine bağlantı yok */
  kafesiz?: boolean;
}) {
  const m = useMetin(kabukMetin);
  const dil = useDil();
  const router = useRouter();
  // yönetici-kapsamı: sube Ayarlar kişiye göre; işletme geneli öğeler aşağıda
  const isAdmin = user.role === "admin";
  const isletme = user.isletme !== false;
  // Yardım iki rolde: her rol kendi sayfasına (personelinkinde yönetici bölümleri yok)
  const accountItems: ProfileDropdownItem[] = [
    { id: "hesap", label: m.profil.hesabim, icon: <UserRound className="size-4" strokeWidth={1.75} />, onSelect: () => router.push("/panel/hesap") },
    ...(isAdmin ? [{ id: "ayarlar", label: m.profil.ayarlar, icon: <Settings className="size-4" strokeWidth={1.75} />, onSelect: () => router.push("/panel/ayarlar") }] : []),
    { id: "yardim", label: m.profil.yardim, icon: <HelpCircle className="size-4" strokeWidth={1.75} />, onSelect: () => router.push(isAdmin && isletme ? "/panel/yardim" : "/panel/yardim/personel") },
  ];
  const cafeItems: ProfileDropdownItem[] = [
    { id: "site", label: "laffogato.net", icon: <ExternalLink className="size-4" strokeWidth={1.75} />, onSelect: () => window.open("https://laffogato.net", "_blank", "noopener") },
    ...(isAdmin ? [{ id: "qr", label: m.profil.qrMenu, icon: <QrCode className="size-4" strokeWidth={1.75} />, onSelect: () => window.open("/menu?onizleme=1", "_blank", "noopener") }] : []),
  ];
  return (
    <ProfileDropdown
      name={user.name}
      handle={rolMetin(dil)[user.role]}
      email={user.email}
      menuPlacement={placement}
      menuAlign={align}
      accountItems={accountItems}
      workspaceItems={isletme && !kafesiz ? cafeItems : []}
      appearance={<ThemeChoice inMenu className="dark:bg-panel" />}
      onSignOut={async () => {
        // Mağaza sayımının telefonda bekleyen okutmaları varsa önce sorulur (docs/MAGAZA-STOK.md › Kuyruk; yoksa soru yok)
        const onay = await import("@/components/magaza/cikis-uyarisi").then((x) => x.sayimCikisOnayi(user.id)).catch(() => true);
        if (!onay) return;
        // Asistanın cihazdaki sohbet geçmişi bu kullanıcıyla gider (docs/ASISTAN.md › Sohbet geçmişi)
        forgetAssistantData(user.id, [safeStore("localStorage"), safeStore("sessionStorage")]);
        // Bağlantı yokken açılan okutma sayfası da; bekleyen okutmalar telefonda kalır
        void kabuguSil();
        void forgetDeviceOnSignOut().finally(() => logoutAction().catch(toastUnreachable));
      }}
      className={className}
    />
  );
}
