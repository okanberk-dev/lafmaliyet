"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useMetin, useDil } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { onayMetin } from "@/lib/onaylar-metin";
import { diffRecipe, qtyLabel, type DiffRow, type RecipeSnapshot } from "@/lib/recipe-change";
import { cn } from "@/lib/utils";

const ROW_TONE: Record<DiffRow["kind"], string> = {
  added: "bg-lime/15",
  removed: "bg-bad-soft/60",
  changed: "bg-warn-soft/60",
  same: "",
};

/**
 * Reçete farkı, satır satır: "Önce" öneri anındaki (ya da bugünkü) reçete, "Sonra" önerilen. Eklenen yeşil, çıkarılan
 * kırmızı ve üstü çizili, değişen sarı; değişmeyen satırlar istenince görünür. Renk tek başına anlam taşımaz, her
 * satırda rozet yazar. Hazırlama notu değiştiyse altta önce / sonra.
 */
export function RecipeDiff({ before, after, className }: { before: RecipeSnapshot; after: RecipeSnapshot; className?: string }) {
  const dil = useDil();
  const m = useMetin(onayMetin);
  const diff = diffRecipe(before, after);
  const [showSame, setShowSame] = useState(false);
  const same = diff.rows.filter((r) => r.kind === "same").length;
  const rows = showSame ? diff.rows : diff.rows.filter((r) => r.kind !== "same");
  return (
    <div className={cn("space-y-2", className)}>
      <div className="overflow-hidden rounded-card bg-surface ring-1 ring-line">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line-strong text-left text-[13px] text-ink-soft">
              <th scope="col" className="px-3 py-2 font-semibold">
                {m.malzeme}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                {m.once}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                {m.sonra}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r) => (
                <tr key={`${r.kind}-${r.key}`} className={cn("border-b border-line align-top last:border-0", ROW_TONE[r.kind])}>
                  <td className="px-3 py-2">
                    <span className={cn("font-medium break-words", r.kind === "removed" ? "text-bad line-through" : r.kind === "same" ? "text-ink-mute" : "text-ink")}>{r.name}</span>
                    {r.kind === "added" ? (
                      <Badge tone="green" className="ml-1.5">
                        {m.yeni}
                      </Badge>
                    ) : r.kind === "removed" ? (
                      <Badge tone="red" className="ml-1.5">
                        {m.cikarildi}
                      </Badge>
                    ) : r.kind === "changed" ? (
                      <Badge tone="amber" className="ml-1.5">
                        {r.qty ? m.miktar : m.not2}
                      </Badge>
                    ) : null}
                    {r.kind === "changed" && r.note ? (
                      <span className="mt-1 block text-xs text-ink-mute">
                        {m.not3} <span className="line-through">{r.before.note || "—"}</span> → <span className="text-ink-soft">{r.after.note || "—"}</span>
                      </span>
                    ) : (r.kind === "added" || r.kind === "same") && r.after.note ? (
                      <span className="mt-1 block text-xs text-ink-mute">{m.not(r.after.note)}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular text-ink-mute">
                    {r.kind === "added" ? "—" : <span className={cn(r.kind === "changed" && r.qty && "line-through")}>{qtyLabel(r.before, dil)}</span>}
                  </td>
                  <td className={cn("px-3 py-2 text-right whitespace-nowrap tabular", r.kind === "same" ? "text-ink-mute" : "font-semibold text-ink")}>
                    {r.kind === "removed" ? "—" : qtyLabel(r.after, dil)}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="px-3 py-3 text-[13px] text-ink-mute">
                  {diff.empty ? m.malzemelerdeDegisiklikYok : m.malzemelerAyniYalnizcaSiralari}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {same ? (
        <button
          type="button"
          onClick={() => setShowSame((v) => !v)}
          aria-expanded={showSame}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full px-1 text-[13px] font-medium text-ink-mute hover:text-ink pointer-coarse:min-h-11"
        >
          <ChevronDown size={14} className={cn("transition-transform", showSame && "rotate-180")} aria-hidden="true" />
          {showSame ? m.degismeyenSatirlariGizle : m.degismeyenSatiriDaGoster(same)}
        </button>
      ) : null}
      {diff.note.changed ? (
        <div className="grid gap-2 rounded-card bg-surface p-3 text-[13px] ring-1 ring-line sm:grid-cols-2">
          <div>
            <p className="font-medium text-ink-soft">{m.hazirlamaNotuOnce}</p>
            <p className="mt-0.5 break-words whitespace-pre-line text-ink-mute">{diff.note.before || "—"}</p>
          </div>
          <div>
            <p className="font-medium text-ink-soft">{m.hazirlamaNotuSonra}</p>
            <p className="mt-0.5 break-words whitespace-pre-line text-ink">{diff.note.after || "—"}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Yeni ürün önerisinin reçetesi (önceki hâli yok): malzeme ve miktar, satır notu altında. Maliyet göstermez; personelin
 * "Önerilerim"i ve yöneticinin "Son kararlar"ı kullanır.
 */
export function RecipeList({ recipe, className }: { recipe: RecipeSnapshot; className?: string }) {
  const dil = useDil();
  const m = useMetin(onayMetin);
  return (
    <div className={cn("overflow-hidden rounded-card bg-surface ring-1 ring-line", className)}>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line-strong text-left text-[13px] text-ink-soft">
            <th scope="col" className="px-3 py-2 font-semibold">
              {m.malzeme}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {m.miktar}
            </th>
          </tr>
        </thead>
        <tbody>
          {recipe.items.length ? (
            recipe.items.map((l, i) => (
              <tr key={`${l.ingredientId}-${i}`} className="border-b border-line align-top last:border-0">
                <td className="px-3 py-2">
                  <span className="font-medium break-words text-ink">{l.name}</span>
                  {l.note ? <span className="mt-1 block text-xs text-ink-mute">{m.not(l.note)}</span> : null}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap text-ink tabular">{qtyLabel(l, dil)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={2} className="px-3 py-3 text-[13px] text-ink-mute">
                {m.malzemeYok}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {recipe.note ? <p className="border-t border-line px-3 py-2 text-[13px] break-words whitespace-pre-line text-ink-mute">{recipe.note}</p> : null}
    </div>
  );
}
