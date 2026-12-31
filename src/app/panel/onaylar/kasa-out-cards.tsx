"use client";

import { Check, ExternalLink, ImageMinus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useMetin, useDil } from "@/components/dil/dil-saglayici";
import { PhotoThumb } from "@/components/panel/photo-picker";
import { PhotoViewer } from "@/components/panel/photo-viewer";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { diffText, stampTR } from "@/lib/cash-report";
import { cashOutRequestText, cashOutCardTitle, lineText, photoCardTitle, type CashOutLineT } from "@/lib/cash-out-requests";
import type { Dil } from "@/lib/dil";
import type { ParaBicimi } from "@/lib/format";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { onayKasaMetin } from "@/lib/onaylar-kasa-metin";
import { photoCaption } from "@/lib/photo-rules";
import { genitive } from "@/lib/recipe-change";
import { dayMonthTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { reviewCashOutRequest, reviewPhotoRemoval } from "@/server/actions/cash-out-requests";
import type { CashOutCard, PhotoRemovalCard } from "@/server/data/cash-out-requests";

import { useKasaParasi } from "../kasa/kasa-parasi";
import { BranchBadge, kasaDayHref } from "./branch-badge";

/*
 * Onaylar › Kasa: kasadan çıkan istekleri ve fotoğraf kaldırma (yalnız yönetici; docs/KASA-RAPORU.md › Kasadan çıkan:
 * kapanmış gün, yöneticinin satırı). Kartta satır, fişi, değişiklikler ve bağlam (günün kasa farkı, o günün satırları,
 * fiş tekrarı, kırmızı işaretler, gider ayı); onay kasa raporunu değiştirmez, fark kartta görünür ve rapor normal yoldan
 * düzeltilir. Not personele görünür (tutar yazılmaz). Birden çok kasa açıkken kart isteğin kasasını adıyla yazar ve
 * "Günü aç" / "Raporu aç" o şubenin gününü açar (`?sube=`; denetim 21 Kasım #29).
 */

const OP_BADGE = { ekle: { tone: "blue", ad: "opEkle" }, duzelt: { tone: "amber", ad: "opDuzelt" }, sil: { tone: "red", ad: "silme" } } as const;
const DOC: Record<CashOutLineT["docType"], "fis2" | "eArsiv" | "fatura" | "belgesiz"> = { fis: "fis2", e_arsiv: "eArsiv", fatura: "fatura", yok: "belgesiz" };

/** Satırın ayrıntısı: "Migros · süt · 412,50 ₺ · fiş · fiş tarihi 21 Eki · KDV 30,50 ₺" */
function lineDetail(l: CashOutLineT, para: ParaBicimi, dil: Dil = "tr"): string {
  const m = onayKasaMetin(dil);
  const parts = [lineText(l, para, dil)];
  if (l.kind === "harcama") {
    parts.push(m[DOC[l.docType]]);
    if (l.receiptDate) parts.push(m.fisTarihi(dayMonthTR(l.receiptDate, dil)));
    if (l.vat !== null) parts.push(m.kdv(para.money(l.vat)));
  }
  if (l.kind === "harcama" && l.description && l.store) parts.splice(1, 0, l.description);
  return parts.join(" · ");
}

function Head({ title, by, createdAt, waited, message, badges }: { title: string; by: string; createdAt: string; waited: string; message: string | null; badges: ReactNode }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  return (
    <div className="space-y-1">
      <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
        <span className="min-w-0 break-words">{title}</span>
        {badges}
      </h3>
      <p className="text-[13px] text-ink-mute tabular">
        {m.bekliyor(by, stampTR(createdAt, dil), waited)}
      </p>
      {message ? <p className="text-sm break-words text-ink-soft">{m.not(message)}</p> : null}
    </div>
  );
}

function NoteField({ id, note, setNote }: { id: number; note: string; setNote: (v: string) => void }) {
  const m = useMetin(onayKasaMetin);
  return (
    <Field label={m.notIstegeBagliPersonele} htmlFor={`not-${id}`}>
      <Textarea id={`not-${id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
    </Field>
  );
}

/**
 * Kasadan çıkan isteği: ekleme (satır ve fiş), düzeltme (değişecekler) ya da silme; satır istekten sonra değiştiyse
 * amber uyarı ve "Yine de uygula". Ekleme ve düzeltmede "Aylık harcamalar'a da yaz" ve kategori (yöneticiye bütün etkin
 * kategoriler, müdüre personelinkiler; düzeltmede satırın şimdiki kategorisi kalabilir). Yöneticinin kategorisindeki
 * satırın isteğinde müdürün kartı karar çizmez, "isteğe yönetici karar verir" der (`ownerDecides`).
 */
export function CashOutItem({ card, categories }: { card: CashOutCard; categories: { id: number; name: string }[] }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  // Tutarlar isteğin şubesinin para biriminde
  const para = useKasaParasi(card.birim);
  const { money } = para;
  const [note, setNote] = useState("");
  const [toExpenses, setToExpenses] = useState(card.defaults.toExpenses);
  const [categoryId, setCategoryId] = useState(card.defaults.categoryId ? String(card.defaults.categoryId) : "");
  const [confirm, setConfirm] = useState(false);
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  const [pending, start] = useActionTransition();
  const l = card.line;
  const harcama = l?.kind === "harcama";
  const who = genitive(card.requestedByName, dil);
  const c = card.context;
  // Düzeltmede satırın şimdiki kategorisi seçicide yoksa (yöneticide kapatılmış kategori; müdürde kart karar çizmez)
  const currentHidden = card.op === "duzelt" && card.defaults.categoryId !== null && !categories.some((k) => k.id === card.defaults.categoryId);

  function decide(decision: "approve" | "reject") {
    if (decision === "approve" && harcama && toExpenses && !categoryId) return void toast.error(m.kategoriSecin); // uyari-kodsuz: form
    start(async () => {
      const res = await reviewCashOutRequest({
        id: card.id,
        seenVersion: card.version,
        decision,
        note: note.trim() || null,
        toExpenses: harcama ? toExpenses : null,
        categoryId: harcama && toExpenses && categoryId ? Number(categoryId) : null,
        force: card.changedSince,
      });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      setConfirm(false);
      if (decision === "reject") toast.success(m.istegiReddedildi(who), { description: m.kasaDegismedi });
      else toast.success(card.op === "sil" ? m.satirSilindi : card.op === "ekle" ? m.satirKasayaEklendi : m.satirDuzeltildi, { description: m.istegiOnaylandiKasaRaporu(who) });
    });
  }

  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <Head
        title={cashOutCardTitle(card.op, card.date, dil)}
        by={card.requestedByName}
        createdAt={card.createdAt}
        waited={card.waited}
        message={card.message}
        badges={
          <>
            <BranchBadge branch={card.branch} />
            <Badge tone={OP_BADGE[card.op].tone}>{m[OP_BADGE[card.op].ad]}</Badge>
            {c.dayClosed ? <Badge tone="gray">{m.kapanmisGun}</Badge> : null}
            {card.expense?.admin ? <Badge tone="violet">{m.yoneticininSatiri}</Badge> : null}
          </>
        }
      />
      {card.photoId ? (
        <PhotoThumb id={card.photoId} caption={photoCaption("fis", card.createdAt, card.requestedByName, undefined, undefined, dil)} onOpen={() => setViewer({ id: card.photoId!, caption: m.fis3 })} />
      ) : null}
      {card.op === "ekle" && l ? <p className="text-sm break-words text-ink tabular">{lineDetail(l, para, dil)}</p> : null}
      {card.op !== "ekle" && card.before ? (
        <p className="text-sm break-words text-ink-soft tabular">
          {card.op === "sil" ? m.silinecek : m.simdiki}
          {m.ekledi(lineDetail(card.before, para, dil), card.before.createdByName)}
        </p>
      ) : null}
      {card.changes.length ? (
        <section aria-label={m.degisecek} className="space-y-1">
          <h4 className="text-[13px] font-semibold text-ink-soft">{m.degisecek}</h4>
          <ul className="space-y-0.5 text-sm">
            {card.changes.map((x) => (
              <li key={x} className="font-medium break-words text-warn">
                {x}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {card.expense ? (
        <p className="text-[13px] text-ink-mute">
          {/* Müdüre yöneticinin kategorisinin adı gelmez (categoryName null): yalnız "yöneticinin kategorisi" */}
          {m.bagliGider} {card.expense.categoryName ? kayitliKategori(card.expense.categoryName, dil) : card.expense.admin ? m.yoneticininKategorisi : m.kategoriYok}
          {card.expense.admin && card.expense.categoryName ? m.yoneticininKategorisi2 : ""}
        </p>
      ) : null}
      {card.rowGone ? <Notice tone="bad" size="sm" title={m.satirSilinmisIstegiReddedin} /> : null}
      {/* Müdür yöneticinin kategorisindeki satırın isteğine karar vermez: onay da ret de yöneticinin (sunucu da reddeder) */}
      {card.ownerDecides ? <Notice tone="neutral" size="sm" title={cashOutRequestText(dil).ownerReview} /> : null}
      {card.changedSince ? (
        <Notice
          tone="warn"
          size="sm"
          title={m.istektenSonraDegisti}
          text={m.satirFisiYaDa}
        />
      ) : null}
      {c.flags.length ? (
        <ul className="space-y-1">
          {c.flags.map((f) => (
            <li key={f}>
              <Notice tone="bad" size="line" title={f} />
            </li>
          ))}
        </ul>
      ) : null}
      <section aria-label={m.oGun} className="space-y-1.5 rounded-card bg-panel px-3 py-2.5 text-[13px] leading-5">
        <p className="text-ink">
          {c.report ? (
            <>
              {m.kasaFarki} <span className="font-semibold">{diffText(c.report.cashDiff, para, dil)}</span> {m.raporGunIcindeKasadan(money(c.report.cashOut), money(c.totals.after))}
            </>
          ) : (
            <>{m.oGununKasaRaporu(money(c.totals.after))}</>
          )}
        </p>
        {c.lines.length ? (
          <ul className="space-y-0.5 text-ink-soft">
            {c.lines.map((x) => (
              <li key={x.id} className={cn("flex min-w-0 gap-2", x.subject && "font-medium text-ink")}>
                <span className="min-w-0 flex-1 truncate">
                  {x.label} · {x.by}
                  {x.photo ? m.fisli : ""}
                </span>
                <span className="shrink-0 tabular">{money(x.amount)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-mute">{m.oGuneKayitliKasadan}</p>
        )}
        {c.duplicates.length ? (
          <div className="text-warn">
            <p className="font-medium">{m.olasiTekrar}</p>
            <ul>
              {c.duplicates.map((d) => (
                <li key={d} className="break-words">
                  {d}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {c.monthWarning ? <p className="text-warn">{c.monthWarning}</p> : null}
        <Link href={kasaDayHref(card)} className="inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5">
          <ExternalLink size={14} aria-hidden="true" /> {m.gunuAc}
        </Link>
      </section>
      {harcama && card.op !== "sil" && !card.rowGone && !card.ownerDecides ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Switch checked={toExpenses} onChange={setToExpenses} label={m.aylikHarcamalarADa} showText onText={m.aylikHarcamalarADa} offText={m.aylikHarcamalarAYazilmaz} />
          </div>
          {toExpenses ? (
            <Field label={m.kategori} htmlFor={`kat-${card.id}`} className="sm:col-span-2">
              <Select id={`kat-${card.id}`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{m.kategoriSecin}</option>
                {/* Satırın şimdiki kategorisi listede yoksa (kapatılmış kategori): kalabilir. Müdürde böyle satırın kararı yöneticinin (ownerDecides) */}
                {currentHidden ? <option value={card.defaults.categoryId!}>{card.expense?.categoryName ? kayitliKategori(card.expense.categoryName, dil) : m.yoneticininKategorisi3} {m.simdiki2}</option> : null}
                {categories.map((k) => (
                  <option key={k.id} value={k.id}>
                    {kayitliKategori(k.name, dil)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}
      {card.ownerDecides ? null : (
        <>
          <NoteField id={card.id} note={note} setNote={setNote} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => decide("reject")} disabled={pending}>
              <X size={15} /> {m.reddet}
            </Button>
            {!card.rowGone ? (
              card.op === "sil" ? (
                <Button variant="danger" onClick={() => setConfirm(true)} disabled={pending}>
                  <Trash2 size={15} /> {card.changedSince ? m.yineDeSil : m.onaylaVeSil}
                </Button>
              ) : (
                <Button onClick={() => decide("approve")} disabled={pending}>
                  <Check size={15} /> {card.changedSince ? m.yineDeUygula : m.onayla}
                </Button>
              )
            ) : null}
          </div>
        </>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => decide("approve")}
        pending={pending}
        confirmLabel={m.sil}
        title={m.satirSilinsinMi}
        description={card.before ? m.silinirBagliGiderKaydi(lineText(card.before, para, dil)) : undefined}
      />
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
    </article>
  );
}

/** Fotoğraf kaldırma: küçük resim, okuma farkları ve neden; tek Z, okuma farkı ya da kopuk bağda onay yok */
export function PhotoRemovalItem({ card }: { card: PhotoRemovalCard }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  const [note, setNote] = useState("");
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useActionTransition();
  const who = genitive(card.requestedByName, dil);

  function decide(decision: "approve" | "reject") {
    start(async () => {
      const res = await reviewPhotoRemoval({ id: card.id, seenVersion: card.version, decision, note: note.trim() || null });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      setConfirm(false);
      toast.success(decision === "approve" ? m.fotografRapordanCikarildi : m.istegiReddedildi(who), { description: decision === "approve" ? m.fotograf30GunSaklanir : m.fotografYerindeKaldi });
    });
  }

  const caption = card.photo ? photoCaption(card.photo.kind, card.photo.createdAt, card.photo.byName, undefined, card.photo.from, dil) : "";
  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <Head
        title={photoCardTitle(card.photoKind, card.date, dil)}
        by={card.requestedByName}
        createdAt={card.createdAt}
        waited={card.waited}
        message={card.message}
        badges={
          <>
            <BranchBadge branch={card.branch} />
            <Badge tone="red">{m.fotograf}</Badge>
          </>
        }
      />
      {card.photo ? <PhotoThumb id={card.photo.id} caption={caption} onOpen={() => setViewer({ id: card.photo!.id, caption })} /> : null}
      <p className="text-sm text-ink-soft">{card.diffs.length ? m.okuma(card.diffs.join("; ")) : m.okumaFarkiYok}</p>
      {card.refusal ? <Notice tone="bad" size="sm" title={m.istegiReddedin(card.refusal)} /> : null}
      <Link href={kasaDayHref(card)} className="inline-flex items-center gap-1 text-sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5">
        <ExternalLink size={14} aria-hidden="true" /> {m.raporuAc}
      </Link>
      <NoteField id={card.id} note={note} setNote={setNote} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => decide("reject")} disabled={pending}>
          <X size={15} /> {m.reddet}
        </Button>
        {!card.refusal ? (
          <Button variant="danger" onClick={() => setConfirm(true)} disabled={pending}>
            <ImageMinus size={15} /> {m.onaylaVeKaldir}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => decide("approve")}
        pending={pending}
        confirmLabel={m.kaldir}
        title={m.fotografRapordanCikarilsinMi}
        description={m.raporKalirFotograf30}
      />
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
    </article>
  );
}
