"use client";

import { ClipboardList, Package } from "lucide-react";

import { InfoTip } from "@/components/ui/misc";
import { ingredientListNameIssue, type IngredientListKind } from "@/lib/ingredient-lists";
import { deleteIngredientListItem, saveIngredientList } from "@/server/actions/ingredient-lists";

import { ingredientListDeleteBlock, ingredientListForm, ingredientListUsage, type IngredientListItem } from "./ingredient-list-rows";
import { ListEditor } from "./list-editor";
import { listSummary } from "./summaries";

const FORM = { kategori: ingredientListForm("kategori"), "sayim-grubu": ingredientListForm("sayim-grubu") };

/** İki listenin metinleri; davranışı aynı (ortak düzenleyici list-editor.tsx) */
const TEXT = {
  kategori: {
    id: "hammadde-kategorileri",
    icon: <Package />,
    title: "Hammadde kategorileri",
    description: "Malzemenin türü: Hammaddeler ve reçete ekranları bu sırayla dizilir. Adı değiştirince malzemeler yerinde kalır, her yerde yeni ad görünür.",
    info: "Sayımdaki raf ayrı bir listedir (aşağıdaki Sayım grupları): kategorinin adını ya da sırasını değiştirmek sayımı değiştirmez. Yeni malzemede sayım grubu, kategorideki malzemelerin en çok durduğu gruptan önerilir; formda değiştirebilirsiniz. Hammadde formuna yazılan yeni kategori bu listenin sonuna eklenir.",
    noun: "kategori",
    inputId: "hammadde-kat",
    nameLabel: "hammadde kategorisinin adı",
    namePlaceholder: "Kategori adı",
    repeated: "her kategorinin adı farklı olmalı",
    saved: { title: "Hammadde kategorileri kaydedildi", description: "Malzemeleriniz değişmedi; ekranlar yeni adları ve sırayı kullanır." },
    confirm: {
      title: (name: string) => `“${name}” kategorisi silinsin mi?`,
      description: "Kategori listeden silinir. Hiçbir hammaddede kullanılmıyor; aynı adla yeniden ekleyebilirsiniz.",
      confirmLabel: "Kategoriyi sil",
    },
  },
  "sayim-grubu": {
    id: "sayim-gruplari",
    icon: <ClipboardList />,
    title: "Sayım grupları",
    description: "Stok sayımında malzemelerin altında durduğu raflar. Adı değiştirince malzemeler ve eski sayımlar aynı grupta, yeni adla kalır.",
    info: "Malzemenin sayım grubu kategorisinden ayrıdır; Hammaddeler'de malzemenin formundan seçilir. Buradaki sıra seçim listelerinin sırasıdır: sayım ekranında gruplar malzemelerin sırasıyla dizilir. Yeni grup, içine malzeme konunca sayımda görünür. Pasif grup yeni malzemede önerilmez, içindeki malzemeler sayılmaya devam eder.",
    noun: "grup",
    inputId: "sayim-grubu",
    nameLabel: "sayım grubunun adı",
    namePlaceholder: "Grup adı",
    repeated: "her grubun adı farklı olmalı",
    saved: { title: "Sayım grupları kaydedildi", description: "Malzemeleriniz ve sayımlarınız değişmedi; sayım ekranı yeni adları kullanır." },
    confirm: {
      title: (name: string) => `“${name}” grubu silinsin mi?`,
      description: "Grup listeden silinir. Hiçbir hammaddede kullanılmıyor; aynı adla yeniden ekleyebilirsiniz.",
      confirmLabel: "Grubu sil",
    },
  },
} as const satisfies Record<IngredientListKind, unknown>;

/** Hammadde kategorilerinin ve sayım gruplarının düzenleyicisi. Ad değişince hammaddelere dokunulmaz */
export function IngredientListEditor({
  kind,
  items,
  unlisted,
}: {
  kind: IngredientListKind;
  items: IngredientListItem[];
  /** Listede satırı olmayan eski değerler (kendi adlarıyla görünürler) */
  unlisted: string[];
}) {
  const t = TEXT[kind];
  return (
    <ListEditor
      listed={items}
      form={FORM[kind]}
      id={t.id}
      icon={t.icon}
      title={t.title}
      description={
        <>
          {t.description} <InfoTip text={t.info} />
        </>
      }
      summary={(list) => listSummary(list, t.noun)}
      noun={t.noun}
      inputId={t.inputId}
      nameLabel={t.nameLabel}
      namePlaceholder={t.namePlaceholder}
      nameIssue={(name) => ingredientListNameIssue(kind, name)}
      repeated={(name) => `“${name}” iki kez yazılmış; ${t.repeated}`}
      newRow={(id) => ({ id, saved: null, name: "", active: true })}
      cell={(r) => (
        <span className="ml-7 min-w-0 flex-1 basis-[calc(100%-1.75rem)] text-xs text-ink-mute tabular sm:ml-0 sm:basis-40">
          {r.saved ? ingredientListUsage(kind, r.saved) : `Yeni ${t.noun}`}
        </span>
      )}
      save={(sent, seen) =>
        saveIngredientList(
          kind,
          sent.map((r) => ({ key: r.saved?.key ?? null, name: r.name, active: r.active })),
          seen,
        )
      }
      saved={t.saved}
      remove={(key) => deleteIngredientListItem(kind, key)}
      deleteBlock={(c) => ingredientListDeleteBlock(kind, c)}
      alwaysActive={(c) => (c.alwaysActive ? `${c.reason}; pasif yapılamaz` : null)}
      confirm={t.confirm}
      note={unlisted.length ? `Listede olmayıp hammaddelerde duran eski ${t.noun}: ${unlisted.join(", ")}. Ekranlarda bu adla, sonda görünür; aynı adla eklerseniz listeye girer.` : null}
    />
  );
}
