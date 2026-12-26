"use client";

import { Link2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Select } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { setBranchSettingLink } from "@/server/actions/branch-settings";
import type { SettingLinkView } from "@/server/branch-settings-view";

import { ayniAyarMetin } from "./ayni-ayar-metin";

/**
 * "Diğer şubeyle aynı" anahtarı (docs/SUBE.md › Şube başına ayarlar): kartın ilk satırı. Açılınca şubenin kendi değeri
 * silinir, seçilen şubeninki kullanılır; kapatılınca o anki değer şubeye kopyalanır, sonra ayrı düzenlenir. Bu şubenin
 * ayarını kullanan şubeler varsa söyler. Kasa raporu alıcıları ve Paraşüt kartları kendi metinleriyle aynı akışı taşır;
 * öbür gruplar (komisyon, ModPOS, çalışma takvimi) bunu kullanır. Tek kasa açıkken ve şube kendi ayarını tutarken çizilmez (`link` null).
 */
export function SameAsToggle({
  link,
  branchId,
  branchName,
  group,
  what,
  anchor,
}: {
  link: SettingLinkView | null;
  branchId: string;
  branchName: string | null;
  /** Grubun kimliği (komisyon, modpos, isletme.takvim) */
  group: string;
  /** Ne paylaşılıyor, ekranın dilinde ve küçük harfle ("ödeme süreleri", "çalışma takvimi", "working calendar") */
  what: string;
  /** Bağlıyken "X şubesinde düzenle" bağlantısının çapası (Şube ayarları ekranındaki kartın kimliği) */
  anchor: string;
}) {
  const m = useMetin(ayniAyarMetin);
  const [confirm, setConfirm] = useState<null | "link" | "own">(null);
  const [target, setTarget] = useState(link?.targets[0]?.id ?? "");
  const [pending, start] = useActionTransition();
  if (!link || (link.mode.kind !== "linked" && !link.targets.length && !link.sharedWith.length)) return null;
  const linked = link.mode.kind === "linked";
  const here = branchName ?? m.buSube;
  /** Bağlandığı şubenin iyeliği: "Tuzla şubesinin"; adı söylenmeyen şubede "başka bir şubenin" */
  const kimin = link.gizli ? m.baskaBir : m.subesinin(link.toName);
  const targetName = link.targets.find((t) => t.id === target)?.name ?? link.targets[0]?.name ?? "";

  function change(to: "link" | "own") {
    start(async () => {
      const res = await setBranchSettingLink({ branchId, group, sameAs: to === "link" ? target : null });
      if (!res.ok) return void toast.error(res.error);
      setConfirm(null);
      toast.success(to === "link" ? m.artikAyni(here, targetName, what) : m.kendiAyari(here, what), {
        description: to === "link" ? undefined : m.kopyalandi,
      });
    });
  }

  return (
    <>
      {linked || link.targets.length ? (
        <ToggleRow
          title={linked ? (link.gizli ? m.baskaBirSubeyle : m.ileAyni(link.toName)) : link.targets.length === 1 ? m.ileAyni(targetName) : m.digerSubeyle}
          description={linked ? m.kullanir(here, kimin, what) : m.acarsaniz(what)}
          label={m.etiket(what)}
          checked={linked}
          disabled={pending}
          onChange={(v) => setConfirm(v ? "link" : "own")}
        />
      ) : null}
      {link.sharedWith.length ? (
        <p className="flex items-start gap-2 text-[13px] text-ink-mute">
          <Link2 size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{m.paylasan(link.sharedWith)}</span>
        </p>
      ) : null}
      {link.mode.kind === "linked" && !link.gizli ? (
        <ButtonLink href={`/panel/subeler/${encodeURIComponent(link.mode.to)}#${anchor}`} variant="secondary" size="sm" className="max-sm:w-full">
          {m.oradaDuzenle(link.toName)}
        </ButtonLink>
      ) : null}
      <ConfirmDialog
        open={confirm === "own"}
        onClose={() => setConfirm(null)}
        onConfirm={() => change("own")}
        pending={pending}
        tone="primary"
        confirmLabel={m.ayir}
        title={m.ayirBaslik(here, what)}
        description={m.ayirMetin(link.gizli ? m.baskaBirSubeninki : m.subesininki(link.toName))}
      />
      <ConfirmDialog
        open={confirm === "link"}
        onClose={() => setConfirm(null)}
        onConfirm={() => change("link")}
        pending={pending}
        tone="primary"
        confirmLabel={m.ayniYap}
        title={m.ayniBaslik(here, link.targets.length > 1 ? m.secilenSube : targetName, what)}
        description={
          <div className="space-y-3">
            <p>{m.ayniMetin(targetName)}</p>
            {link.targets.length > 1 ? (
              <Field label={m.hangiSube} htmlFor={`${anchor}-hedef`}>
                <Select id={`${anchor}-hedef`} value={target} onChange={(e) => setTarget(e.target.value)}>
                  {link.targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>
        }
      />
    </>
  );
}
