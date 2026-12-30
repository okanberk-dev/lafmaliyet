"use client";

import { Gift, Plus, Search, Send, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useMetin, useDil } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { useParaBicimi } from "@/components/panel/para-kapsami";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { branchRequired } from "@/lib/branches";
import { birimAdi } from "@/lib/dil/birim";
import { ortakBicim, belirsizMi } from "@/lib/dil/ortak-bicim";
import { okunanMiktar } from "@/lib/dil/okunan-miktar";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakMiktari } from "@/lib/dil/taslak-sayi";
import { clockTR } from "@/lib/ozel-gun";
import { longDateTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { matchesChoice, qtyText, wasteKindLabel, WASTE_REASONS, wasteReasonText, type WasteChoice, type WasteKind } from "@/lib/waste";
import type { WasteDeleteMode } from "@/lib/waste-requests";
import { zayiMetin } from "@/lib/zayi-ekran-metin";
import { ikramMetin, zayiIstekMetin } from "@/lib/zayi-metin";
import { withdrawStaffRequest } from "@/server/actions/staff-requests";
import { addWasteEntry, deleteWasteEntry } from "@/server/actions/waste";
import { requestLateWaste, requestWasteDelete } from "@/server/actions/waste-requests";
import type { WasteEntryDTO } from "@/server/data/waste";

const MAX_RESULTS = 8;

/** Kişinin bu güne bekleyen geç kayıt isteği (listenin başında soluk satır) */
export interface PendingLate {
  id: number;
  item: string;
  reason: string | null;
}

/**
 * AsilPOS gününün ikram ve zayi satırları (geçiş gününden itibaren; src/lib/asilpos/ikram.ts), salt okunur. Personele ad
 * ve adet; yöneticiye nedeni, menü değeri ve ürüne bağlı olmayan satır da (sunucu personelinkini boş gönderir)
 */
export interface AsilposDayView {
  branchId: string;
  /** "Ürün ikramı 10 Kasım'dan beri AsilPOS'ta işaretlenir. Burada hammadde ikramı ve zayi girilir." */
  note: string;
  /** O günün gün sonu geldi */
  received: boolean;
  /** Ürün ikramı bu güne panelden kapalı (gün sonu geldi ya da gün bugün; productIkramClosed) */
  closed: boolean;
  /** Gün bugünden önce (gün sonu gelmediyse ürün ikramı panelden girilebilir) */
  past: boolean;
  lines: { kind: WasteKind; name: string; qty: number; reason: string | null; menuValue: number | null; unmatched: boolean; service?: boolean }[];
  /** Panele girilmiş, sayılmayan ürün ikramı kayıtları (gün sonu geldiyse) */
  notCounted: number[];
  /** Paneldeki ürün zayisi, aynı gün aynı ürün AsilPOS'ta da zayi yazıldı (ikisi de sayılır) */
  maybeTwice: number[];
  /** "Tümü"de birden çok kasa açıkken kasanın şubesi (listenin başlığında; şube kapsamı C P2-7); yoksa null */
  branchName?: string | null;
  /**
   * Ürüne bağlı olmayan satırın "Ayarlar › AsilPOS'ta bağlayın" bağlantısı; Ayarlar'ı açamayan rolde null (müdür satırın
   * notunu görür, bağlantıyı görmez; src/lib/roles.ts › openableHref)
   */
  settingsHref: string | null;
}

/**
 * Zayi / ikram girişi ve günün listesi. Ürün ya da hammadde aranıp seçilir (ürün adetle, hammadde sayım biriminde),
 * neden tek dokunuşla; kayıt anında listeye düşer. İstek kipinde (personel, kilitli dün ve önceki 14 gün; dalga 10
 * §2.8) kart "Geç kayıt isteği" olur: yöneticiye açıklama zorunlu, kayıt onaya kadar listeye girmez. Satırın silme
 * kipi sunucuda hesaplanır (deleteModes): doğrudan (çöp kutusu), istek ("Silinmesini iste") ya da yok. Tutar yok.
 * AsilPOS gününde (`asilpos`) ürün ikramı AsilPOS'ta işaretlenir: İkram'da yalnız hammadde aranır (gün sonu gelmeyen
 * geçmiş günde ürün de), AsilPOS'un ikram ve zayi satırları salt okunur listelenir, panele girilmiş ürün ikramı
 * "sayılmıyor", AsilPOS'ta da zayi yazılan ürünün panel zayisi "AsilPOS'ta da zayi" der.
 */
export function WasteBoard({
  date,
  choices,
  entries,
  mode,
  deleteModes,
  deleteAsks,
  lateBadges,
  pendingLate,
  asilpos = [],
  branches,
}: {
  date: string;
  choices: WasteChoice[];
  entries: WasteEntryDTO[];
  /** Bu güne yazım: doğrudan ya da istek (personel) */
  mode: "direct" | "request";
  deleteModes: Record<number, WasteDeleteMode>;
  /** Silinmesi istenen kayıtlar: isteyenin adı; `mine` ise "Geri çek" */
  deleteAsks: Record<number, { requestId: number; by: string; mine: boolean }[]>;
  /** Onayla giren geç kayıtların rozeti: "Geç kayıt · Mehmet onayladı 24 Eki" */
  lateBadges: Record<number, string>;
  pendingLate: PendingLate[];
  /** AsilPOS günü (geçiş gününden itibaren); değilse null: bugünkü gibi */
  /** AsilPOS günü olan kasalar: tek şube seçiliyken en çok bir, "Tümü"de her kasa */
  asilpos?: readonly AsilposDayView[];
  /**
   * Kaydın ineceği şube (docs/SUBE.md › Yazarken hangi şube): tekse o; "Tümü"de birden çoksa form sorar, varsayılan yok.
   * Sunucu doğrular (formBranch "waste"); gönderim anındaki seçim değil bu yazılır
   */
  branches: { id: string; name: string }[];
}) {
  const dil = useDil();
  const m = useMetin(zayiMetin);
  // AsilPOS satırının menü değeri sayfanın para biriminde (P10b; SayfaParasi). Yabancı para birimli şubede sunucu menü
  // değerini göndermez (Türk lirası fiyatlı katalog)
  const T = useMetin(zayiIstekMetin);
  const zayiNotu = ikramMetin(dil).zayiNote;
  const { miktarOku, paraBicimi } = ortakBicim(dil);
  const { tl } = paraBicimi(useParaBicimi().birim);
  const [kind, setKind] = useState<WasteKind>("zayi");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<WasteChoice | null>(null);
  const [qty, setQty] = useState("1");
  // Hammadde birimiyle okunur: KG ve LT'de noktalı yazım ondalık, tanede sorulur (docs/DIL.md › Sayılar)
  const birim = picked?.unit ?? "";
  useYazimDili(dil, (yazildigi) => setQty((t) => taslakMiktari(t, yazildigi, dil, birim)));
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useActionTransition();
  const [branchPick, setBranchPick] = useState<string | null>(null);
  // Şube seçimi açılışta nötr; yalnız şubesiz kayıt denenince hatalı görünür (Satışlar'ın "Satır ekle"si gibi)
  const [branchTried, setBranchTried] = useState(false);
  const branchId = branches.length === 1 ? branches[0].id : branchPick;
  const [removing, setRemoving] = useState<WasteEntryDTO | null>(null);
  const [asking, setAsking] = useState<WasteEntryDTO | null>(null);
  const [askReason, setAskReason] = useState("");
  // Çift dokunuşa karşı istemci anahtarı (doğrudan kayıtta da, UI-01): başarılı gönderimden sonra yenilenir; aynı
  // anahtarla gelen ikinci istek sunucuda yeni kayıt açmaz
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  // Gönderim sürerken Enter'a ikinci basış: `pending` bir sonraki çizimde gelir, aynı karedeki olayı bu bayrak tutar
  const sending = useRef(false);
  const late = mode === "request";
  // AsilPOS gününde ürün ikramı AsilPOS'ta işaretlenir: İkram'da yalnız hammadde seçilir (sunucu da reddeder); gün sonu
  // gelmeyen geçmiş günde ürün de seçilir
  // "Tümü"de her kasa kendi gününe bakar: seçilen şubenin kasası, şube seçilmeden ancak hepsi kapalıysa
  const kasaGunu = (sube: string | null) =>
    sube ? asilpos.find((a) => a.branchId === sube) : asilpos.length && branches.every((b) => asilpos.some((a) => a.branchId === b.id && a.closed)) ? asilpos[0] : undefined;
  const formKasasi = kasaGunu(branchId);
  const noProducts = !!formKasasi?.closed && kind === "ikram";
  // Seçilen kasada ürün ikramı kapalıysa önceden seçilmiş ürün düşer (türü İkram'a çevirmek gibi)
  const subeSec = (sube: string | null) => {
    setBranchPick(sube);
    if (kasaGunu(sube)?.closed && kind === "ikram" && picked?.type === "product") setPicked(null);
  };
  const pickable = noProducts ? choices.filter((c) => c.type !== "product") : choices;
  const notCounted = new Set(asilpos.flatMap((a) => a.notCounted));
  const maybeTwice = new Set(asilpos.flatMap((a) => a.maybeTwice));
  const itemLabel = noProducts ? m.hammadde : m.urunYaDaHammadde;

  const results = query.trim() ? pickable.filter((c) => matchesChoice(c, query)).slice(0, MAX_RESULTS) : [];
  // Son girilen kalemler: aynı şey çoğu gün tekrar eder (bir dokunuşla seçilsin)
  const recent = [...new Map(entries.map((e) => [`${e.type}:${e.name}`, e])).values()]
    .map((e) => pickable.find((c) => c.name === e.name && (c.type === e.type)))
    .filter((c): c is WasteChoice => Boolean(c))
    .slice(0, 6);

  function choose(c: WasteChoice) {
    setPicked(c);
    setQuery("");
    setQty(c.type === "product" ? "1" : "");
    window.setTimeout(() => document.getElementById("zi-miktar")?.focus(), 0);
  }

  function submit() {
    // Miktar alanındaki Enter düğmenin kilidini atlar (denetim UI-01): kayıt sürerken ikinci gönderim yok
    if (sending.current || pending) return;
    if (!picked) return void toast.error(m.onceSecin(itemLabel.toLocaleLowerCase(dil))); // uyari-kodsuz: form
    const n = miktarOku(qty, birim);
    if (belirsizMi(n)) return void (toast.error(belirsizSozu(qty, dil)), document.getElementById("zi-miktar")?.focus()); // uyari-kodsuz: form
    if (n === null || n <= 0) return void (toast.error(m.miktariYazinOr1), document.getElementById("zi-miktar")?.focus()); // uyari-kodsuz: form
    if (late && message.trim().length < 3) return void (toast.error(T.messageShort), document.getElementById("zi-aciklama")?.focus()); // uyari-kodsuz: form
    if (!branchId) return void (setBranchTried(true), toast.error(branchRequired(dil)), document.getElementById("zi-sube")?.focus()); // uyari-kodsuz: form
    const input = {
      branchId,
      date,
      kind,
      productId: picked.type === "product" ? picked.id : null,
      ingredientId: picked.type === "ingredient" ? picked.id : null,
      qty: n,
      reason,
      note: note.trim() || null,
    };
    sending.current = true;
    start(async () => {
      try {
        if (late) {
          const res = await requestLateWaste({ ...input, message: message.trim(), clientKey });
          if (!res.ok) return void toast.error(res.error);
          toast.success(m.onayaGonderildi(picked.name, qtyText(n, picked.type === "product" ? "adet" : picked.unit, dil)));
          setMessage("");
        } else {
          const res = await addWasteEntry({ ...input, clientKey });
          // Sunucu miktarı reddettiyse ("Ürün adetle girilir") düzeltilecek alan miktar
          if (!res.ok) return void (toast.error(res.error), document.getElementById("zi-miktar")?.focus());
          // Aynı anahtarla yazılmış kayıt vardı (yanıtı yolda kalan gönderimin tekrarı): yenisi açılmadı
          toast.success(`${res.data.repeated ? m.zatenKaydedilmisti : wasteKindLabel(kind, dil)}: ${res.data.name} ${qtyText(res.data.qty, res.data.unit, dil)}`);
        }
        setClientKey(crypto.randomUUID());
        setPicked(null);
        setQty("1");
        setNote("");
        setReason(null);
      } finally {
        sending.current = false;
      }
      // Doğrudan kayıtta yanıt yolda kaybolursa zayi yazılmış olabilir: bildirim bunu söyler; yeniden göndermek aynı
      // anahtarla gider, ikinci kayıt açılmaz (geç kaydın isteği de öyle)
    }, { maybeSaved: !late });
  }

  function askDelete() {
    if (!asking) return;
    if (askReason.trim().length < 3) return void (toast.error(T.messageShort), document.getElementById("zi-sil-neden")?.focus()); // uyari-kodsuz: form
    const target = asking;
    start(async () => {
      const res = await requestWasteDelete({ id: target.id, message: askReason.trim(), clientKey: crypto.randomUUID() });
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.silmeIstegiGonderildi(target.name, qtyText(target.qty, target.unit, dil)));
      setAsking(null);
      setAskReason("");
    });
  }

  function withdraw(id: number) {
    start(async () => {
      const res = await withdrawStaffRequest(id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.istekGeriCekildi);
    });
  }

  function remove() {
    if (!removing) return;
    start(async () => {
      const res = await deleteWasteEntry(removing.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.kayitSilindi);
      setRemoving(null);
    });
  }

  const counts = { zayi: entries.filter((e) => e.kind === "zayi").length, ikram: entries.filter((e) => e.kind === "ikram").length };

  return (
    <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card>
        <CardHeader
          icon={late ? <Send /> : <Gift />}
          title={late ? T.lateTitle : m.yeniKayit}
          description={late ? `${longDateTR(date, dil)} · ${T.lateHint}` : m.odenmeyenVeAtilanHer(longDateTR(date, dil))}
        />
        <div className="space-y-4 px-5 pb-5">
          {branches.length > 1 ? (
            // "Tümü" seçili ve birden çok kasa açık: kayıt hangi şubenin, varsayılan yok (sessizce Tuzla'ya inmez)
            <Field label={m.sube} htmlFor="zi-sube">
              <Select id="zi-sube" value={branchId ?? ""} onChange={(e) => subeSec(e.target.value || null)} aria-invalid={(branchTried && !branchId) || undefined}>
                {branchId ? null : <option value="">{m.subeSecin}</option>}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Segmented<WasteKind>
            label={m.kayitTuru}
            value={kind}
            onChange={(k) => {
              setKind(k);
              setReason(null);
              if (formKasasi?.closed && k === "ikram" && picked?.type === "product") setPicked(null);
            }}
            options={[
              { value: "zayi", label: m.zayiAtildiBozuldu },
              { value: "ikram", label: m.ikramOdenmedi },
            ]}
          />
          {noProducts && formKasasi ? (
            <Notice tone="neutral" size="sm" title={formKasasi.note} />
          ) : (branchId ? formKasasi : asilpos[0]) && kind === "zayi" ? (
            <Notice tone="neutral" size="sm" title={zayiNotu} />
          ) : kind === "ikram" ? (
            <p className="text-xs leading-5 text-ink-mute">
              {m.uygulamadakiOdulleDamgaKarti}
            </p>
          ) : null}
          {picked ? (
            <div className="flex items-center gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{picked.name}</p>
                <p className="text-xs text-ink-mute">
                  {picked.type === "product" ? m.menuUrunuMalzemesiReceteden : m.hammadde2(picked.group)}
                </p>
              </div>
              <IconButton label={m.baskaKalemSec} onClick={() => setPicked(null)}>
                <X size={16} />
              </IconButton>
            </div>
          ) : (
            <div className="space-y-2">
              <Field label={itemLabel} htmlFor="zi-ara">
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
                  <Input
                    id="zi-ara"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && results[0]) {
                        e.preventDefault();
                        choose(results[0]);
                      }
                    }}
                    placeholder={noProducts ? m.orSutSurup : m.orLatteSutKruvasan}
                    className="pl-9"
                    autoComplete="off"
                    enterKeyHint="search"
                  />
                </div>
              </Field>
              {results.length ? (
                <ul className="divide-y divide-line overflow-hidden rounded-card ring-1 ring-line" aria-label={m.aramaSonuclari}>
                  {results.map((c) => (
                    <li key={`${c.type}:${c.id}`}>
                      <button type="button" onClick={() => choose(c)} className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-panel pointer-coarse:py-3">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{c.name}</span>
                        <span className="shrink-0 text-xs text-ink-mute">{c.type === "product" ? c.group : `${c.group} · ${birimAdi(c.unit, dil)}`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : query.trim() ? (
                <p className="text-sm text-ink-mute">{m.eslesenYok(itemLabel.toLocaleLowerCase(dil))}</p>
              ) : recent.length ? (
                <div className="flex flex-wrap gap-2" aria-label={m.sonGirilenler}>
                  {recent.map((c) => (
                    <button
                      key={`${c.type}:${c.id}`}
                      type="button"
                      onClick={() => choose(c)}
                      className="cursor-pointer rounded-full bg-surface px-3 py-1.5 text-[13px] font-medium text-ink-soft ring-1 ring-line hover:text-ink pointer-coarse:py-2.5"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <Field label={m.miktar(picked ? ` (${birimAdi(picked.unit, dil)})` : "")} htmlFor="zi-miktar" hint={okunanMiktar(qty, birim, dil) ?? undefined}>
              <NumberInput
                id="zi-miktar"
                inputMode={picked?.type === "product" ? "numeric" : "decimal"}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submit();
                }}
                enterKeyHint="done"
              />
            </Field>
            <Field label={m.not} htmlFor="zi-not" hint={m.istegeBagli}>
              <Input id="zi-not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={kind === "ikram" ? m.orMasa4Dogum : m.orSonKullanmaTarihi} autoComplete="off" />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={m.neden}>
            {/* dil-sabit: kayda yazılan neden; ekrandaki adı wasteReasonText ile */}
            {WASTE_REASONS[kind].map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={reason === r}
                onClick={() => setReason(reason === r ? null : r)}
                className={cn(
                  "cursor-pointer rounded-full px-3 py-1.5 text-[13px] font-medium ring-1 transition-colors pointer-coarse:min-h-11 pointer-coarse:py-2.5",
                  reason === r ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink-soft ring-line hover:text-ink",
                )}
              >
                {wasteReasonText(r, dil)}
              </button>
            ))}
          </div>
          {late ? (
            <Field label={T.messageLabel} htmlFor="zi-aciklama" hint={m.zorunlu}>
              <Textarea
                id="zi-aciklama"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={2}
                maxLength={300}
                placeholder={m.orAksamGirmeyiUnuttum}
              />
            </Field>
          ) : null}
          <Button size="lg" className="w-full" onClick={submit} disabled={pending || !picked}>
            {late ? <Send size={16} /> : <Plus size={16} />}{" "}
            {pending ? (late ? m.gonderiliyor : m.kaydediliyor) : late ? T.send : m.olarakKaydet(wasteKindLabel(kind, dil))}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={longDateTR(date, dil)}
          description={entries.length ? m.zayiIkram3(counts.zayi, counts.ikram) : m.buGunKayitYok}
        />
        {entries.length || pendingLate.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {pendingLate.map((r) => (
              <li key={`istek-${r.id}`} className="flex items-start gap-3 px-5 py-3 opacity-70">
                <Badge tone="amber">{T.pending}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium break-words text-ink">{r.item}</p>
                  <p className="text-xs break-words text-ink-mute">{[m.gecKayitIstegi, r.reason && wasteReasonText(r.reason, dil)].filter(Boolean).join(" · ")}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => withdraw(r.id)} disabled={pending} className="min-h-11 sm:min-h-8">
                  <Undo2 size={14} /> {T.withdraw}
                </Button>
              </li>
            ))}
            {entries.map((e) => {
              const del = deleteModes[e.id] ?? "none";
              const asks = deleteAsks[e.id] ?? [];
              const mineAsk = asks.find((a) => a.mine);
              return (
                <li key={e.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                  <Badge tone={e.kind === "zayi" ? "red" : "blue"}>{wasteKindLabel(e.kind, dil)}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words text-ink">
                      {e.name} <span className="font-normal text-ink-mute tabular">· {qtyText(e.qty, e.unit, dil)}</span>
                      {/* "Tümü"de birden çok kasa açıkken kaydın şubesi (şube kapsamı C P2-7) */}
                      {branches.length > 1 ? (
                        <Badge tone="gray" className="ml-1.5 align-middle">
                          {branches.find((b) => b.id === e.branchId)?.name ?? e.branchId}
                        </Badge>
                      ) : null}
                    </p>
                    <p className="text-xs break-words text-ink-mute">
                      {[e.reason && wasteReasonText(e.reason, dil), e.note, e.createdByName, clockTR(e.createdAt)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {lateBadges[e.id] || asks.length || notCounted.has(e.id) || maybeTwice.has(e.id) ? (
                      <p className="mt-1 flex flex-wrap gap-1.5">
                        {notCounted.has(e.id) ? <Badge tone="gray">{ikramMetin(dil).notCounted}</Badge> : null}
                        {maybeTwice.has(e.id) ? (
                          // Uzun uyarı: telefonda satıra sığsın diye kırılır
                          <Badge tone="amber" className="rounded-lg whitespace-normal">
                            {ikramMetin(dil).maybeTwice}
                          </Badge>
                        ) : null}
                        {lateBadges[e.id] ? <Badge tone="gray">{lateBadges[e.id]}</Badge> : null}
                        {asks.map((a) => (
                          <Badge key={a.requestId} tone="amber">
                            {m.silinmesiniIstedi(a.by)}
                          </Badge>
                        ))}
                      </p>
                    ) : null}
                  </div>
                  {mineAsk ? (
                    <Button size="sm" variant="ghost" onClick={() => withdraw(mineAsk.requestId)} disabled={pending} className="min-h-11 sm:min-h-8">
                      <Undo2 size={14} /> {T.withdraw}
                    </Button>
                  ) : del === "direct" ? (
                    <IconButton label={m.kaydiniSil(e.name)} tone="danger" onClick={() => setRemoving(e)} disabled={pending}>
                      <Trash2 size={15} />
                    </IconButton>
                  ) : del === "request" ? (
                    <Button size="sm" variant="secondary" onClick={() => setAsking(e)} disabled={pending} className="min-h-11">
                      {T.deleteAsk}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border-t border-line px-5 py-6 text-sm text-ink-mute">
            {asilpos.some((a) => a.closed)
              ? m.atilanBirSeyYa
              : m.atilanYaDaIkram}
          </p>
        )}
        {asilpos.map((a) => (
          // AsilPOS'un ikram ve zayi satırları salt okunur: kasada işaretlendi, tüketime oradan girer
          <section key={a.branchId} aria-label={ikramMetin(dil).listTitle} className="border-t border-line px-5 py-4">
            <h3 className="text-sm font-semibold text-ink">
              {ikramMetin(dil).listTitle}
              {a.branchName ? ` · ${a.branchName}` : ""}
            </h3>
            {!a.received ? (
              <p className="mt-1 text-sm text-ink-mute">{a.past ? ikramMetin(dil).waitingPast : ikramMetin(dil).waiting}</p>
            ) : a.lines.length ? (
              <ul className="mt-2 space-y-2">
                {a.lines.map((l, i) => (
                  <li key={i} className="flex flex-wrap items-start gap-x-3 gap-y-0.5 text-sm">
                    <Badge tone={l.kind === "zayi" ? "red" : "blue"}>{wasteKindLabel(l.kind, dil)}</Badge>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words text-ink">
                        {l.name} <span className="font-normal text-ink-mute tabular">· {qtyText(l.qty, "adet", dil)}</span>
                      </p>
                      {l.reason || l.unmatched || l.service ? (
                        <p className="text-xs break-words text-ink-mute">
                          {/* dil-sabit: neden sunucuda kişinin dilinde yazıldı (asilposReasonText) */}
                          {[l.reason, l.unmatched ? ikramMetin(dil).unmatched : null, l.service ? ikramMetin(dil).service : null].filter(Boolean).join(" · ")}
                          {l.unmatched && a.settingsHref ? (
                            <>
                              {" · "}
                              <Link href={a.settingsHref} className="font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
                                {m.ayarlarAsilposTaBaglayin}
                              </Link>
                            </>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                    {l.menuValue !== null ? <span className="text-xs text-ink-mute tabular">{tl(l.menuValue)}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-ink-mute">{ikramMetin(dil).none}</p>
            )}
          </section>
        ))}
      </Card>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        pending={pending}
        title={removing ? m.kaydiSilinsinMi(removing.name) : m.kayitSilinsinMi}
        description={m.yanlisGirildiyseSilinStok}
        confirmLabel={m.sil}
      />
      <Dialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={asking ? m.kaydininSilinmesiniIsteyin(asking.name) : T.deleteAsk}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)} disabled={pending} className="max-sm:bg-panel">
              {m.vazgec}
            </Button>
            <Button variant="danger" onClick={askDelete} disabled={pending}>
              {pending ? m.gonderiliyor : T.deleteAsk}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">{m.yoneticiOnaylarsaKayitSilinir}</p>
          <Field label={T.reasonLabel} htmlFor="zi-sil-neden" hint={m.zorunlu}>
            <Textarea id="zi-sil-neden" value={askReason} onChange={(e) => setAskReason(e.target.value)} rows={2} maxLength={300} placeholder={m.orIkiKezGirilmis} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
