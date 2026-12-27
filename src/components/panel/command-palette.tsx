"use client";

import { Clock, Coffee, CornerDownLeft, LayoutGrid, Package, Search, Truck, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { CommandPaletteKbd } from "@/components/akmanos/command-palette/command-palette-kbd";
import { EASE_OUT, SPRING_PANEL } from "@/components/akmanos/lib/motion-ease";
import { useMetin } from "@/components/dil/dil-saglayici";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { fold } from "@/components/ui/filters";
import { PencereKapaninca } from "@/components/ui/pencere-kapandi";
import { cn } from "@/lib/utils";
import { wordHit } from "@/lib/word-hit";
import type { SearchEntry } from "@/server/data/search";

import { useLocalList } from "./local-list";
import { samePageHash, type NavItem } from "./nav";

/**
 * AkmanOS "Command Palette" görünümünde panel araması: ⌘K / Ctrl+K ile her yerden açılır; ekranlar, ürünler,
 * hammaddeler ve tedarikçiler (unvan ve vergi no da aranır). Arama Türkçe harf ve aksan duyarsızdır ("sut" → "Süt"),
 * ekranların anahtar sözcüklerine de bakar ("kira" → Giderler). Ok tuşları gezinir, Enter açar, Esc kapatır; rakam
 * tuşları aramaya yazılır. Son açılan beş kayıt bu tarayıcıda hatırlanır.
 */

type Group = "ekran" | "urun" | "hammadde" | "tedarikci";

const GROUPS: { id: Group; icon: LucideIcon }[] = [
  { id: "ekran", icon: LayoutGrid },
  { id: "urun", icon: Coffee },
  { id: "hammadde", icon: Package },
  { id: "tedarikci", icon: Truck },
];

const GRUP_ADI = { ekran: "ekranlar", urun: "urunler", hammadde: "hammaddeler", tedarikci: "tedarikciler" } as const satisfies Record<Group, string>;

const GROUP_OF: Record<SearchEntry["kind"], Group> = { product: "urun", ingredient: "hammadde", supplier: "tedarikci" };
const ICON_OF: Record<SearchEntry["kind"], LucideIcon> = { product: Coffee, ingredient: Package, supplier: Truck };

interface Entry {
  id: string;
  group: Group;
  title: string;
  subtitle: string;
  href: string;
  icon: LucideIcon;
  /** Katlanmış başlık (sıralama için) */
  t: string;
  /** Katlanmamış küçük harfli başlık: aksanlı aramada başlığın aksanı da sayılır ("kâr" → Kâr / zarar, Karaoke değil) */
  raw: string;
  /** Katlanmış başlık + alt satır + anahtar sözcükler (eşleşme için) */
  hay: string;
  /** Öteki dilin adı ve sözcükleri (nav.ts paletDilde): yalnız kendi dilindekiler tutmayınca, en sonda */
  ote?: string;
}

interface Section {
  id: string;
  label: string;
  items: Entry[];
  /** Sınırın dışında kalan eşleşme sayısı */
  more: number;
  group?: Group;
  /** İlk öğenin düz listedeki sırası (klavye seçimi için) */
  offset: number;
}

const RECENT_KEY = "laf:arama:son";
/** Kategori seçili değilken her gruptan gösterilen en fazla sonuç */
const GROUP_LIMIT = 8;
const CATEGORY_LIMIT = 80;

function buildEntries(pages: NavItem[], index: SearchEntry[], ekranAdi: string): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  const push = (e: Entry) => {
    let id = e.id;
    for (let n = 2; seen.has(id); n++) id = `${e.id}#${n}`;
    seen.add(id);
    out.push({ ...e, id });
  };
  for (const p of pages) {
    push({
      id: `ekran:${p.href}`,
      group: "ekran",
      title: p.label,
      subtitle: ekranAdi,
      href: p.href,
      icon: p.icon,
      t: fold(p.label),
      raw: p.label.toLocaleLowerCase("tr-TR"),
      hay: fold([p.label, p.keywords].filter(Boolean).join(" ")),
      ...(p.ote ? { ote: fold(p.ote) } : {}),
    });
  }
  for (const e of index) {
    push({
      id: `${e.kind}:${e.href}`,
      group: GROUP_OF[e.kind],
      title: e.label,
      subtitle: e.hint,
      href: e.href,
      icon: ICON_OF[e.kind],
      t: fold(e.label),
      raw: e.label.toLocaleLowerCase("tr-TR"),
      hay: fold(`${e.label} ${e.hint}`),
    });
  }
  return out;
}

const WORD_SPLIT = /[\s·()/,.-]+/;

/**
 * Küçük puan daha iyi: tam eşleşme, başlangıç, sözcük başı, başlıkta geçiyor, yalnızca alt satırda. Sorgu aksanlıysa
 * ("kâr") ve başlığın hiçbir sözcüğü o aksanla başlamıyorsa yarım puan geride kalır: "kâr" Kâr / zarar'ı Karaoke'nin
 * önüne alır, "kar" yine Karaoke'yi üstte tutar. `rawQuery`: küçük harfli, katlanmamış sorgu.
 */
export function score(e: Pick<Entry, "t" | "raw">, q: string, words: string[], rawQuery = q): number {
  let s: number;
  if (e.t === q) s = 0;
  else if (e.t.startsWith(q)) s = 1;
  else if (e.t.split(WORD_SPLIT).some((w) => w.startsWith(words[0]))) s = 2;
  else if (words.every((w) => e.t.includes(w))) s = 3;
  else s = 4;
  const rawWord = rawQuery.split(" ")[0] ?? "";
  if (rawQuery !== fold(rawQuery) && !e.raw.split(WORD_SPLIT).some((w) => w.startsWith(rawWord))) s += 0.5;
  return s;
}

const bulunur = (e: Entry, words: string[]) => words.every((w) => wordHit(e.hay, w)) || (!!e.ote && words.every((w) => wordHit(e.ote!, w)));

const noop = () => () => {};

function useShortcutLabel() {
  return useSyncExternalStore(
    noop,
    () => (/Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘K" : "Ctrl K"),
    () => "⌘K",
  );
}

/** Paleti başka bir yerden açma isteği (sağ üstteki arama; top-actions.tsx). Palet tek örnektir (sidebar.tsx) */
const OPEN_SEARCH_EVENT = "panel:arama-ac";
export function openPanelSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

/** Kenar çubuğundaki geniş arama düğmesi ya da (compact) mobil üst çubuktaki ikon düğmesi */
export function SearchTrigger({ onClick, compact, magaza = false, className }: { onClick: () => void; compact?: boolean; /** Mağaza seçili: yalnız ekranlar aranır */ magaza?: boolean; className?: string }) {
  const m = useMetin(kabukMetin);
  const kbd = useShortcutLabel();
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={m.arama.ara}
        aria-haspopup="dialog"
        className={cn(
          "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-sunken text-foreground outline-none transition-colors hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50",
          className,
        )}
      >
        <Search className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      className={cn(
        "inline-flex h-10 min-h-10 w-full cursor-pointer items-center gap-2 rounded-full bg-sunken px-3.5 text-sm outline-none transition-colors hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:h-11",
        className,
      )}
    >
      <Search className="size-4 shrink-0 text-ink-mute" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 truncate text-left text-ink-mute">{magaza ? m.arama.magazaIpucu : m.arama.kisaIpucu}</span>
      <CommandPaletteKbd className="shrink-0 normal-case pointer-coarse:hidden">{kbd}</CommandPaletteKbd>
    </button>
  );
}

/** `magaza`: perakende şubede kaydı olmayan kategori (ürün, hammadde, tedarikçi) ve onları anan ipuçları yok */
function PaletteDialog({ entries, magaza, onClose }: { entries: Entry[]; magaza: boolean; onClose: () => void }) {
  const m = useMetin(kabukMetin);
  const router = useRouter();
  const reduce = useReducedMotion();
  const uid = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Group | null>(null);
  const [active, setActive] = useState(0);
  const [recentIds, setRecentIds] = useLocalList(RECENT_KEY, 5);

  const { sections, flat, counts, total } = useMemo(() => {
    const q = fold(query).trim().replace(/\s+/g, " ");
    const rawQuery = query.toLocaleLowerCase("tr-TR").trim().replace(/\s+/g, " ");
    const words = q ? q.split(" ") : [];
    // Kısa sözcük yalnız sözcük başında tutar (wordHit): "süt" Paraşüt'ü getirmesin
    const hits = words.length ? entries.filter((e) => bulunur(e, words)) : entries;
    const counts: Record<Group, number> = { ekran: 0, urun: 0, hammadde: 0, tedarikci: 0 };
    for (const e of hits) counts[e.group]++;
    const pool = category ? hits.filter((e) => e.group === category) : hits;

    let sections: Section[];
    if (!words.length && !category) {
      // Boş arama: son açılanlar + ekranlar; ürün ve hammaddeler yazınca gelir
      const byId = new Map(entries.map((e) => [e.id, e]));
      const recent = recentIds.map((id) => byId.get(id)).filter((e): e is Entry => Boolean(e));
      const recentSet = new Set(recent.map((e) => e.id));
      sections = [
        { id: "son", label: m.arama.sonAcilanlar, items: recent, more: 0, offset: 0 },
        { id: "ekran", label: m.arama.ekranlar, items: pool.filter((e) => e.group === "ekran" && !recentSet.has(e.id)), more: 0, offset: 0 },
      ];
    } else {
      const limit = category ? CATEGORY_LIMIT : GROUP_LIMIT;
      sections = GROUPS.map((g) => {
        const scored = pool
          .filter((e) => e.group === g.id)
          .map((e) => ({ e, s: words.length ? score(e, q, words, rawQuery) + (words.every((w) => wordHit(e.hay, w)) ? 0 : 1) : 0 }))
          .sort((a, b) => a.s - b.s);
        return {
          section: { id: g.id, group: g.id, label: m.arama[GRUP_ADI[g.id]], items: scored.slice(0, limit).map((x) => x.e), more: Math.max(0, scored.length - limit), offset: 0 },
          best: scored[0]?.s ?? 99,
        };
      })
        // En iyi eşleşmenin olduğu grup üstte (ör. "latte" yazınca önce ürünler)
        .sort((a, b) => a.best - b.best)
        .map((x) => x.section);
    }
    const shown: Section[] = [];
    let offset = 0;
    for (const s of sections) {
      if (!s.items.length) continue;
      shown.push({ ...s, offset });
      offset += s.items.length;
    }
    sections = shown;
    return { sections, flat: sections.flatMap((s) => s.items), counts, total: pool.length };
  }, [entries, query, category, recentIds, m]);

  const sel = flat.length ? Math.min(active, flat.length - 1) : -1;

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  // Kapanınca odak paleti açarken odakta olan öğeye döner; o sırada başka yere geçtiyse (açılan ekranın kutusu, dokunulan
  // alan) orada kalır. Çizimde okunur: etki çalıştığında odak aramanın kutusundadır
  const kutu = useRef<HTMLInputElement>(null);
  const [previous] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(
    () => () => {
      const simdiki = document.activeElement;
      if (previous?.isConnected && (!simdiki || simdiki === document.body)) previous.focus({ preventScroll: true });
    },
    [previous],
  );

  const go = useCallback(
    (e: Entry) => {
      setRecentIds([e.id, ...recentIds.filter((id) => id !== e.id)]);
      onClose();
      // Bulunulan ekranın bölümü (nav.ts samePageHash): tarayıcının kendi çapa gezinmesi hashchange gönderir ve
      // :target'ı günceller; zaten o çapadaysa adres değişmez, olay elle gönderilir (bölüm yine açılır ve iner)
      const hash = samePageHash(e.href, window.location);
      if (hash === null) router.push(e.href);
      else if (window.location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: window.location.href, newURL: window.location.href }));
      else window.location.hash = hash;
    },
    [onClose, recentIds, router, setRecentIds],
  );

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      if (query) {
        setQuery("");
        setActive(0);
      } else onClose();
      return;
    }
    if (!flat.length) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const step = ev.key === "ArrowDown" ? 1 : -1;
      setActive((sel + step + flat.length) % flat.length);
    } else if (ev.key === "Enter" && !ev.nativeEvent.isComposing) {
      ev.preventDefault();
      go(flat[sel]);
    }
  };

  const pickCategory = (g: Group | null) => {
    setCategory(g);
    setActive(0);
  };

  const transition = reduce ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT };
  const hasQuery = query.trim().length > 0;
  const kategoriler = magaza ? GROUPS.filter((g) => g.id === "ekran" || entries.some((e) => e.group === g.id)) : GROUPS;

  return (
    <>
      {/* Kapanırken perde ve pencere dokunuş almaz: solarken arkadaki kenar çubuğuna ilk tıklama boşa gitmesin */}
      <motion.div
        data-scroll-lock
        aria-hidden="true"
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reduce ? undefined : { opacity: 0, pointerEvents: "none" }}
        transition={reduce ? { duration: 0 } : SPRING_PANEL}
        className="fixed inset-0 z-[60] bg-foreground/15 dark:bg-black/60"
        onClick={onClose}
      />
      {/* Telefonda görünür alan kadar yüksek (--vvh, bottom-nav.tsx): iOS'ta ekran klavyesi sonuçları örtmez. Karaoke
          şeridi (z-70) varken onun altından başlar (--alarm-h, globals.css): arama kutusu şeridin altında kalmaz */}
      <div className="pointer-events-none fixed inset-0 z-[61] flex items-start justify-center p-3 pt-[calc(0.75rem+var(--alarm-h))] max-sm:bottom-auto max-sm:h-[var(--vvh,100dvh)] sm:px-4 sm:pt-[calc(12dvh+var(--alarm-h))]">
        <motion.div
          data-component="command-palette"
          role="dialog"
          aria-modal="true"
          aria-label={m.arama.paneldeAra}
          // Boş yerine dokununca odak pencerede kalır: Esc yine kapatır
          tabIndex={-1}
          onKeyDown={onKeyDown}
          initial={reduce ? false : { opacity: 0, y: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? undefined : { opacity: 0, y: 6, scale: 0.98, pointerEvents: "none" }}
          transition={transition}
          className="pointer-events-auto flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-modal bg-chart-card-bg outline-none shadow-[0_24px_80px_rgba(0,0,0,0.12)] ring-1 ring-border sm:max-h-[min(38rem,calc(76dvh-var(--alarm-h)))]"
        >
          <PencereKapaninca />
          <div className="flex shrink-0 items-center gap-2 border-b border-border pr-2 pl-4">
            <Search className="size-[18px] shrink-0 text-chart-muted" strokeWidth={1.75} aria-hidden />
            <input
              ref={kutu}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls={`${uid}-list`}
              aria-activedescendant={sel >= 0 ? `${uid}-o${sel}` : undefined}
              aria-label={magaza ? m.arama.magazaIpucu : m.arama.ipucu}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="go"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder={magaza ? m.arama.magazaIpucu : m.arama.uzunIpucu}
              className="h-14 min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-chart-muted focus:outline-none sm:h-12 sm:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setActive(0);
                  // Düğme kaybolur: yazmaya aynı kutuda devam edilir
                  kutu.current?.focus();
                }}
                aria-label={m.arama.temizle}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-chart-muted transition-colors hover:bg-chart-metric-bg hover:text-foreground pointer-coarse:size-11"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden />
              </button>
            ) : null}
            <CommandPaletteKbd className="mr-2 shrink-0 normal-case max-sm:hidden pointer-coarse:hidden">Esc</CommandPaletteKbd>
            <button
              type="button"
              onClick={onClose}
              className="hidden h-10 shrink-0 cursor-pointer items-center rounded-full px-3 text-sm font-medium text-foreground hover:bg-sunken max-sm:inline-flex pointer-coarse:inline-flex pointer-coarse:h-11"
            >
              {m.kapat}
            </button>
          </div>

          {/* Tek kategori kalınca (mağaza: yalnız ekranlar) süzgeç satırı yok */}
          {kategoriler.length > 1 ? (
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] max-sm:px-2 [&::-webkit-scrollbar]:hidden" role="group" aria-label={m.arama.kategori}>
              {[{ id: null, icon: Search }, ...kategoriler].map((g) => {
                const on = category === g.id;
                const count = g.id ? counts[g.id] : undefined;
                return (
                  <button
                    key={g.id ?? "tumu"}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pickCategory(g.id)}
                    className={cn(
                      "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap transition-colors max-sm:px-2 pointer-coarse:h-11",
                      on ? "bg-chart-metric-bg text-foreground ring-1 ring-border" : "text-chart-muted hover:bg-chart-metric-bg hover:text-foreground",
                    )}
                  >
                    {g.id ? <g.icon className="size-3.5 shrink-0 max-sm:hidden" strokeWidth={1.75} aria-hidden /> : null}
                    {g.id ? m.arama[GRUP_ADI[g.id]] : m.arama.tumu}
                    {hasQuery && count !== undefined ? <span className="tabular text-chart-muted">{count}</span> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div ref={listRef} id={`${uid}-list`} role="listbox" aria-label={m.arama.sonuclar} className="command-palette-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
            {sections.map((s) => (
              <div key={s.id} role="group" aria-labelledby={`${uid}-g-${s.id}`}>
                <p id={`${uid}-g-${s.id}`} className="flex items-center gap-1.5 px-2 pt-2 pb-1 text-[0.65rem] font-medium tracking-wide text-chart-muted uppercase">
                  {s.id === "son" ? <Clock className="size-3" strokeWidth={2} aria-hidden /> : null}
                  {s.label}
                </p>
                {s.items.map((e, j) => {
                  const i = s.offset + j;
                  const on = i === sel;
                  return (
                    <div
                      key={e.id}
                      id={`${uid}-o${i}`}
                      role="option"
                      aria-selected={on}
                      data-active={on}
                      onClick={() => go(e)}
                      // Yalnız fare seçimi taşır: dokunuşun öncesindeki öykünme olayı satırı değiştirmez
                      onPointerMove={(ev) => {
                        if (ev.pointerType === "mouse" && !on) setActive(i);
                      }}
                      className={cn(
                        "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 transition-colors",
                        on ? "bg-chart-metric-bg shadow-[0_1px_2px_rgb(0_0_0/0.05)]" : "hover:bg-chart-metric-bg/60",
                      )}
                    >
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg text-chart-muted", on ? "bg-chart-bg" : "bg-chart-metric-bg ring-1 ring-border")}>
                        <e.icon className="size-4" strokeWidth={1.75} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{e.title}</span>
                        <span className="block truncate text-xs text-chart-muted">{e.subtitle}</span>
                      </span>
                      {on ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-foreground px-2.5 py-1 text-xs font-medium text-background max-sm:hidden pointer-coarse:hidden">
                          {m.arama.ac} <CornerDownLeft className="size-3" strokeWidth={2} aria-hidden />
                        </span>
                      ) : null}
                    </div>
                  );
                })}
                {s.more > 0 && s.group ? (
                  <button
                    type="button"
                    onClick={() => pickCategory(s.group!)}
                    className="mt-0.5 flex h-9 w-full cursor-pointer items-center rounded-xl px-2 text-left text-xs font-medium text-chart-muted hover:bg-chart-metric-bg/60 hover:text-foreground pointer-coarse:h-11"
                  >
                    {m.arama.dahaFazla(s.more, s.label)}
                  </button>
                ) : null}
              </div>
            ))}

            {!flat.length ? (
              <div className="px-4 py-10 text-center" role="status">
                <p className="text-sm font-medium text-foreground">{hasQuery ? m.arama.sonucYok(query.trim()) : m.arama.kategoriBos}</p>
                <p className="mt-1 text-[13px] text-chart-muted">
                  {category ? m.arama.baskaKategori : m.arama.yazimKontrol}
                </p>
                {category ? (
                  <button type="button" onClick={() => pickCategory(null)} className="mt-3 inline-flex h-9 cursor-pointer items-center rounded-full bg-chart-metric-bg px-3 text-[13px] font-medium text-foreground ring-1 ring-border hover:bg-chart-bg pointer-coarse:h-11">
                    {m.arama.tumKategoriler}
                  </button>
                ) : null}
              </div>
            ) : !hasQuery && !category && !magaza ? (
              <p className="px-2 pt-3 pb-1 text-xs text-chart-muted">{m.arama.yazin}</p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-4 py-2.5 text-xs text-chart-muted max-sm:hidden pointer-coarse:hidden">
            <span className="flex items-center gap-1.5">
              <CommandPaletteKbd>↑</CommandPaletteKbd>
              <CommandPaletteKbd>↓</CommandPaletteKbd> {m.arama.gezin}
            </span>
            <span className="flex items-center gap-1.5">
              <CommandPaletteKbd className="normal-case">Enter</CommandPaletteKbd> {m.arama.ac}
            </span>
            <span className="flex items-center gap-1.5">
              <CommandPaletteKbd className="normal-case">Esc</CommandPaletteKbd> {m.kapat}
            </span>
            {hasQuery || category ? (
              <span className="ml-auto tabular" aria-live="polite">
                {m.arama.sonuc(total)}
              </span>
            ) : null}
          </div>
        </motion.div>
      </div>
    </>
  );
}

/**
 * Panel araması. `open` verilmezse kendi düğmesi ve durumuyla çalışır; kabuk tek bir örneği açık/kapalı durumu
 * kendisi tutarak kullanır (kenar çubuğu, çekmece ve mobil üst çubuk aynı paleti açar).
 */
export function PanelSearch({
  pages,
  index,
  open: openProp,
  onOpenChange,
  hideTrigger,
  magaza = false,
}: {
  pages: NavItem[];
  index: SearchEntry[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Düğmeyi gizle (palet başka bir düğmeyle açılıyorsa) */
  hideTrigger?: boolean;
  /** Mağaza (perakende şube) seçili (docs/DIL.md › Mağazanın sözü) */
  magaza?: boolean;
}) {
  const m = useMetin(kabukMetin);
  const [own, setOwn] = useState(false);
  const open = openProp ?? own;
  const setOpen = useCallback(
    (next: boolean) => {
      if (openProp === undefined) setOwn(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );
  const entries = useMemo(() => buildEntries(pages, index, m.arama.ekran), [pages, index, m]);
  // Her açılış yeni bir oturum: kapanış animasyonu bitmeden yeniden açılsa da arama boş başlar
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSession((n) => n + 1);
  }

  // ⌘K / Ctrl+K her yerden açar ya da kapatır (açık bir pencere varken açılmaz)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      if (!open && document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setOpen(!open);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
    };
  }, [open, setOpen]);

  const close = useCallback(() => setOpen(false), [setOpen]);

  return (
    <>
      {hideTrigger ? null : <SearchTrigger onClick={() => setOpen(true)} magaza={magaza} />}
      <AnimatePresence>{open ? <PaletteDialog key={session} entries={entries} magaza={magaza} onClose={close} /> : null}</AnimatePresence>
    </>
  );
}
