"use client";

import { ExternalLink, HelpCircle, QrCode, Settings, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";

import { ProfileDropdown, type ProfileDropdownItem } from "@/components/akmanos/profile-dropdown";
import { toastUnreachable } from "@/components/ui/action-error";
import { forgetAssistantData } from "@/lib/assistant/history";
import { ROLES, type Role } from "@/lib/constants";
import { logoutAction } from "@/server/actions/auth";

import { forgetDeviceOnSignOut } from "./live/push-client";
import { ThemeChoice } from "./theme-choice";

export type PanelUser = { id: number; name: string; email: string; role: Role };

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
}: {
  user: PanelUser;
  placement: "top" | "bottom";
  align: "start" | "end";
  className?: string;
}) {
  const router = useRouter();
  const isAdmin = user.role === "admin";
  // Yardım iki rolde: her rol kendi sayfasına (personelinkinde yönetici bölümleri yok)
  const accountItems: ProfileDropdownItem[] = [
    { id: "hesap", label: "Hesabım", icon: <UserRound className="size-4" strokeWidth={1.75} />, onSelect: () => router.push("/panel/hesap") },
    ...(isAdmin ? [{ id: "ayarlar", label: "Ayarlar", icon: <Settings className="size-4" strokeWidth={1.75} />, onSelect: () => router.push("/panel/ayarlar") }] : []),
    { id: "yardim", label: "Yardım", icon: <HelpCircle className="size-4" strokeWidth={1.75} />, onSelect: () => router.push(isAdmin ? "/panel/yardim" : "/panel/yardim/personel") },
  ];
  const cafeItems: ProfileDropdownItem[] = [
    { id: "site", label: "laffogato.net", icon: <ExternalLink className="size-4" strokeWidth={1.75} />, onSelect: () => window.open("https://laffogato.net", "_blank", "noopener") },
    ...(isAdmin ? [{ id: "qr", label: "QR menü önizleme", icon: <QrCode className="size-4" strokeWidth={1.75} />, onSelect: () => window.open("/menu?onizleme=1", "_blank", "noopener") }] : []),
  ];
  return (
    <ProfileDropdown
      name={user.name}
      handle={ROLES[user.role]}
      email={user.email}
      menuPlacement={placement}
      menuAlign={align}
      accountItems={accountItems}
      workspaceItems={cafeItems}
      appearance={<ThemeChoice inMenu className="dark:bg-panel" />}
      onSignOut={async () => {
        // Mağaza sayımının telefonda bekleyen okutmaları varsa önce sorulur (docs/MAGAZA-STOK.md › Kuyruk; yoksa soru yok)
        const onay = await import("@/components/magaza/cikis-uyarisi").then((x) => x.sayimCikisOnayi(user.id)).catch(() => true);
        if (!onay) return;
        // Asistanın cihazdaki sohbet geçmişi bu kullanıcıyla gider (docs/ASISTAN.md › Sohbet geçmişi)
        forgetAssistantData(user.id, [safeStore("localStorage"), safeStore("sessionStorage")]);
        void forgetDeviceOnSignOut().finally(() => logoutAction().catch(toastUnreachable));
      }}
      className={className}
    />
  );
}
