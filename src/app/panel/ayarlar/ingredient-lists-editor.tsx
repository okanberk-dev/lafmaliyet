"use client";

import { ClipboardList, Package } from "lucide-react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { InfoTip } from "@/components/ui/misc";
import { ayarListesiMetin } from "@/lib/ayar-listesi-metin";
import { ingredientListNameIssue, type IngredientListKind } from "@/lib/ingredient-lists";
import { deleteIngredientListItem, saveIngredientList } from "@/server/actions/ingredient-lists";

import { ingredientListDeleteBlock, ingredientListForm, ingredientListUsage, type IngredientListItem } from "./ingredient-list-rows";
import { ListEditor } from "./list-editor";
import { ayarListeleriMetin } from "./liste-metin";
import { listSummary } from "./summaries";

const FORM = {
  tr: { kategori: ingredientListForm("kategori", "tr"), "sayim-grubu": ingredientListForm("sayim-grubu", "tr") },
  en: { kategori: ingredientListForm("kategori", "en"), "sayim-grubu": ingredientListForm("sayim-grubu", "en") },
};

/** İki listenin yeri ve simgesi; metinleri liste-metin.ts'te, davranışı aynı (ortak düzenleyici list-editor.tsx) */
const KART = {
  kategori: { id: "hammadde-kategorileri", icon: <Package />, inputId: "hammadde-kat" },
  "sayim-grubu": { id: "sayim-gruplari", icon: <ClipboardList />, inputId: "sayim-grubu" },
} as const satisfies Record<IngredientListKind, unknown>;

/** Hammadde kategorilerinin ve sayım gruplarının düzenleyicisi. Ad değişince hammaddelere dokunulmaz */
export function IngredientListEditor({
  kind,
  items,
  note,
}: {
  kind: IngredientListKind;
  items: IngredientListItem[];
  /** Listede satırı olmayan eski değerlerin notu (ingredientListNote) */
  note: string | null;
}) {
  const dil = useDil();
  const m = useMetin(ayarListeleriMetin);
  const kural = useMetin(ayarListesiMetin);
  const k = KART[kind];
  const t = m[kind];
  return (
    <ListEditor
      listed={items}
      form={FORM[dil][kind]}
      id={k.id}
      icon={k.icon}
      title={t.baslik}
      description={
        <>
          {t.aciklama} <InfoTip text={t.bilgi} />
        </>
      }
      summary={(list) => listSummary(list, t.tur, dil)}
      noun={t.tur}
      inputId={k.inputId}
      nameLabel={t.adEtiketi}
      namePlaceholder={t.adOrnegi}
      nameIssue={(name) => ingredientListNameIssue(kind, name, dil)}
      repeated={kural.ikiKez[kind === "kategori" ? "kategori" : "grup"]}
      newRow={(id) => ({ id, saved: null, name: "", active: true })}
      cell={(r) => (
        <span className="ml-7 min-w-0 flex-1 basis-[calc(100%-1.75rem)] text-xs text-ink-mute tabular sm:ml-0 sm:basis-40">
          {r.saved ? ingredientListUsage(kind, r.saved, dil) : m.yeni(t.tur[0])}
        </span>
      )}
      save={(sent, seen) =>
        saveIngredientList(
          kind,
          sent.map((r) => ({ key: r.saved?.key ?? null, name: r.name, active: r.active })),
          seen,
        )
      }
      saved={{ title: t.kaydedildi, description: t.kaydedildiNot }}
      remove={(key) => deleteIngredientListItem(kind, key)}
      deleteBlock={(c) => ingredientListDeleteBlock(kind, c, dil)}
      alwaysActive={(c) => (c.alwaysActive ? m.engel.pasifOlmaz(`${c.reason}`) : null)}
      confirm={{ title: t.silSorusu, description: t.silNot, confirmLabel: t.silDugmesi }}
      note={note}
    />
  );
}
