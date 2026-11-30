"use client";

import { ListTree } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { menuKaynagiMetni, menuKaynagiSecenekleri, type MenuKaynagi } from "@/lib/menu/pos-menu";
import { cn } from "@/lib/utils";
import { setMenuKaynagi } from "@/server/actions/menu-kaynagi";

/**
 * Şube ayarları › AsilPOS › "Menünün kaynağı" (tasarım docs/planlar/kasa-menu-panelden.md §5.1; P3): yalnız yönetici
 * (sayfa yöneticinin; eylem de denetler). `site` ↔ `karma` seçilir; `panel` görünür ama kapalı, nedeni yazılı (geçiş
 * ekranı ve kasanın raporu şartı, P6). Sitesi olmayan şubede `karma` da kapalı. Kaydedince İşlem geçmişine yazılır ve
 * şubenin menü işareti oynar; kasa yeni kipi güncel sürümdeyse ve gün kapalıyken uygular. Bir şubenin kipi öbürünü izlemez.
 */
export function MenuKaynagiCard({ branchId, branchName, kaynak, site }: { branchId: string; branchName: string; kaynak: MenuKaynagi; site: boolean }) {
  const [choice, setChoice] = useState<MenuKaynagi>(kaynak);
  const [pending, start] = useActionTransition();
  const options = menuKaynagiSecenekleri(site);
  const changed = choice !== kaynak;

  function save() {
    start(async () => {
      const res = await setMenuKaynagi({ branchId, kaynak: choice });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${branchName}: menünün kaynağı ${menuKaynagiMetni(choice, site)}`, {
        description: "Kasa bunu güncel sürümdeyse ve gün kapalıyken uygular; en geç 10 dakika içinde öğrenir.",
      });
    });
  }

  return (
    <Card id="menu-kaynagi" className="scroll-mt-20">
      <CardHeader icon={<ListTree />} title="Menünün kaynağı" description={`${branchName} kasasının ürünleri ve fiyatları nereden aldığı. Bu şubenin ayarıdır; öbür şubeyi etkilemez.`} />
      <CardContent className="space-y-3">
        <fieldset className="space-y-2" disabled={pending}>
          <legend className="sr-only">Menünün kaynağı</legend>
          {options.map((o) => (
            <label
              key={o.kaynak}
              className={cn(
                "flex gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-line",
                o.disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer",
                choice === o.kaynak && "ring-ink/40",
              )}
            >
              <input
                type="radio"
                name={`menu-kaynagi-${branchId}`}
                value={o.kaynak}
                checked={choice === o.kaynak}
                disabled={o.disabled !== null}
                onChange={() => setChoice(o.kaynak)}
                className="mt-1 size-4 shrink-0 accent-ink"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink">
                  {o.label}
                  {o.kaynak === kaynak ? <span className="ml-2 text-xs font-normal text-ink-mute">(şu an)</span> : null}
                </span>
                <span className="block text-[13px] leading-5 text-ink-mute">{o.text}</span>
                {o.disabled ? <span className="mt-1 block text-[13px] leading-5 text-ink-soft">{o.disabled}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex justify-end">
          <Button onClick={save} disabled={!changed || pending}>
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
