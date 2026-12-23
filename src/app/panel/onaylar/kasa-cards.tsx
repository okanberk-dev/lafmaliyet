"use client";

import { Check, ExternalLink, Pencil, Trash2, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps, type ReactNode } from "react";
import { toast } from "sonner";

import { DilSaglayici, useDil, useIstekDili, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox, Field, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { carryDiffText, changeLine, computeCash, diffText, stampTR, zNoOrder, type CashReportFields } from "@/lib/cash-report";
import { olderFirstText } from "@/lib/cash-requests";
import type { ParaBicimi } from "@/lib/format";
import type { AsilposDay } from "@/lib/asilpos/prefill";
import type { Dil } from "@/lib/dil";
import { onayKasaMetin } from "@/lib/onaylar-kasa-metin";
import { genitive } from "@/lib/recipe-change";
import { dayMonthTR, longDateTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { reviewCashRequest } from "@/server/actions/cash-requests";
import type { LateCard } from "@/server/data/cash-late";
import type { CashRequestCard, CorrectionCard, DeleteCard } from "@/server/data/cash-requests";

import { CashForm } from "../kasa/cash-form";
import { SavedPhotos } from "../kasa/cash-photos";
import { CashBreakdown, AsilposDiffList } from "../kasa/cash-summary";
import { useKasaParasi } from "../kasa/kasa-parasi";
// İsteğin kasası (birden çok şube açıkken): kartta adı, günün bağlantısında `?sube=`; kasadan çıkan kartları da kullanır
import { BranchBadge, kasaDayHref } from "./branch-badge";
import { ClosedDayItem } from "./kasa-closed-cards";
import { CashOutItem, PhotoRemovalItem } from "./kasa-out-cards";

/**
 * Onaylar › Kasa kartları (yalnız yönetici): personelin kasa raporu düzeltme önerileri ve silme istekleri. Düzeltmede
 * raporun şimdiki hâlinden onaydan sonraki hâline değişenler (kasa alanları kalın ve uyarı renginde), rapor istekten
 * sonra değiştiyse üç sütun, sonuç ve devir, sonraki raporun açılışı, fişler ve geçmiş ay uyarısı; silmede raporun
 * özeti; geç raporda fotoğraflar, Z no sırası, devir zinciri, ay ve kasadan çıkanlar. Kasa alanı değişen onay ve her
 * silme onay penceresi açar. Not personele görünür (tutar yazılmaz).
 */
export function KasaRequestCards({
  cards,
  counters,
  categories,
  siteSlots = {},
}: {
  cards: CashRequestCard[];
  /** "Kasayı sayan" seçenekleri kartın kasasına göre (şube kimliği; kasası bilinmeyen kart "") */
  counters: Record<string, { id: number; name: string }[]>;
  categories: { id: number; name: string }[];
  /** Kapalı gün kartlarının site sayıları (sunucuda, kart başına ayrı Suspense) */
  siteSlots?: Record<number, ReactNode>;
}) {
  const m = useMetin(onayKasaMetin);
  return (
    <Card>
      <CardHeader
        icon={<Wallet />}
        title={m.kasa}
        description={m.personelinKasaIstekleriEn}
      />
      <div className="divide-y divide-line border-t border-line">
        {cards.map((c) =>
          c.kind === "kasa-duzeltme" ? (
            <CorrectionItem key={c.id} card={c} />
          ) : c.kind === "kasa-silme" ? (
            <DeleteItem key={c.id} card={c} />
          ) : c.kind === "kasa-gec" ? (
            <LateItem key={c.id} card={c} counters={counters[c.branch?.id ?? ""] ?? []} />
          ) : c.kind === "kasa-cikan" ? (
            <CashOutItem key={c.id} card={c} categories={categories} />
          ) : c.kind === "kapali-gun" ? (
            <ClosedDayItem key={c.id} card={c} site={siteSlots[c.id]} />
          ) : (
            <PhotoRemovalItem key={c.id} card={c} />
          ),
        )}
      </div>
    </Card>
  );
}

/** Kartın başı: tür ve gün, isteyen, an, bekleme, neden */
function Head({ card, title, badge }: { card: CorrectionCard | DeleteCard; title: string; badge?: ReactNode }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  return (
    <div className="space-y-1">
      <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
        <span className="min-w-0 break-words">{title}</span>
        <BranchBadge branch={card.branch} />
        {badge}
      </h3>
      <p className="text-[13px] text-ink-mute tabular">
        {m.bekliyor(card.requestedByName, stampTR(card.createdAt, dil), card.waited)}
      </p>
      {card.message ? <p className="text-sm break-words text-ink-soft">{m.neden(card.message)}</p> : null}
    </div>
  );
}

type Decided = { revision: number | null; next: { date: string; opening: number } | null; nextBroken: boolean; skippedPhotos: number };

/** Karar: not alanı ve düğmeler; sonuç toast ile. Geç raporda raporun sürümü yok, "Düzeltip onayla" değerleri ve teslim işareti */
function useDecision(card: CorrectionCard | DeleteCard | LateCard) {
  const m = useMetin(onayKasaMetin);
  const [note, setNote] = useState("");
  const [pending, start] = useActionTransition();
  const decide = (decision: "approve" | "reject" | "close", done: (r: Decided) => void, extra: { fields?: Omit<CashReportFields, "date"> | null; handoverSeen?: boolean } = {}) =>
    start(async () => {
      const res = await reviewCashRequest({
        id: card.id,
        seenVersion: card.version,
        seenRevision: card.kind === "kasa-gec" ? null : card.reportRevision,
        decision,
        note: note.trim() || null,
        ...extra,
      });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      done(res.data);
    });
  const noteField = (
    <Field label={m.notIstegeBagliPersonele} htmlFor={`not-${card.id}`}>
      <Textarea id={`not-${card.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
    </Field>
  );
  return { pending, decide, noteField };
}

function CorrectionItem({ card }: { card: CorrectionCard }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  // Tutarlar isteğin şubesinin para biriminde
  const { money } = useKasaParasi(card.birim);
  const { pending, decide, noteField } = useDecision(card);
  const [confirm, setConfirm] = useState(false);
  const sensitive = card.changes.filter((c) => c.sensitive);
  const day = dayMonthTR(card.date, dil);

  function approve() {
    setConfirm(false);
    decide("approve", (r) => {
      toast.success(m.kasaRaporuGuncellendi(day), { description: m.onerisiOnaylandiRaporYeni(genitive(card.requestedByName, dil)) });
      if (r.next) {
        toast.warning(m.acilisiBuDevirleTutmuyor(dayMonthTR(r.next.date, dil), r.nextBroken ? m.artik : ""), { description: m.ertesiGununAcilisiniYa, duration: 12_000 });
      }
    });
  }

  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <Head card={card} title={m.kasaDuzeltmesi(longDateTR(card.date, dil))} badge={<Badge tone={card.gate === "kilitli" ? "blue" : "amber"}>{card.gate === "kilitli" ? m.kilitliGun : m.ertesiGun}</Badge>} />
      {card.changes.length ? (
        <section aria-label={m.degisecek} className="space-y-1">
          <h4 className="text-[13px] font-semibold text-ink-soft">{m.degisecek}</h4>
          <ul className="space-y-0.5 text-sm">
            {card.changes.map((c) => (
              <li key={c.key} className={cn("break-words", c.sensitive ? "font-semibold text-warn" : "text-ink")}>
                {changeLine(c, undefined, dil)}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Notice tone="neutral" size="sm" title={m.raporZatenBuHalde} />
      )}
      {card.threeCols?.length ? (
        <div className="overflow-x-auto">
          <p className="mb-1 text-[13px] text-warn">{m.raporIstektenSonraDegisti}</p>
          <table className="w-full min-w-[22rem] text-[13px]">
            <thead>
              <tr className="text-left text-ink-mute">
                <th className="py-1 pr-2 font-medium">{m.alan}</th>
                <th className="py-1 pr-2 font-medium">{m.oneriAni}</th>
                <th className="py-1 pr-2 font-medium">{m.simdi}</th>
                <th className="py-1 font-medium">{m.onaydanSonra}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {card.threeCols.map((r) => (
                <tr key={r.label}>
                  <td className="py-1 pr-2 text-ink-mute">{r.label}</td>
                  <td className="py-1 pr-2 break-words tabular">{r.atProposal}</td>
                  <td className="py-1 pr-2 break-words tabular">{r.now}</td>
                  <td className="py-1 font-medium break-words text-ink tabular">{r.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {card.result || card.carry || card.next || card.receipts || card.monthPassed ? (
        <ul className="space-y-1 text-sm">
          {card.result ? <li className="font-medium text-ink">{card.result}</li> : null}
          {card.carry ? <li className="text-ink-soft">{card.carry}</li> : null}
          {card.next ? (
            <li className={card.next.holds ? "text-ink-soft" : "text-warn"}>
              {m.acilisiBuDevirle(dayMonthTR(card.next.date, dil), money(card.next.opening))} {card.next.holds ? m.tutacak : m.tutmayacak}
            </li>
          ) : null}
          {card.receipts ? (
            <li className="text-ink-soft">
              {m.fislerdenKalem(card.receipts.count, money(card.receipts.total))}
            </li>
          ) : null}
          {card.receipts?.unreceipted ? <li className="font-medium text-bad">{m.fissizCikis(money(card.receipts.unreceipted))}</li> : null}
          {card.receipts?.asilposHanded ? (
            <li className="text-ink-soft">
              {m.fislerdenFazlasiAsilposTa(money(card.receipts.asilposHanded))}
            </li>
          ) : null}
          {card.monthPassed ? (
            <li>
              <Notice tone="warn" size="line" title={card.monthPassed} />
            </li>
          ) : null}
        </ul>
      ) : null}
      <Link href={kasaDayHref(card)} className="inline-flex items-center gap-1 text-sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5">
        <ExternalLink size={14} aria-hidden="true" /> {m.raporuAc}
      </Link>
      {noteField}
      <div className="flex flex-wrap justify-end gap-2">
        {card.changes.length ? (
          <>
            <Button variant="ghost" onClick={() => decide("reject", () => toast.success(m.onerisiReddedildi(genitive(card.requestedByName, dil)), { description: m.raporDegismedi }))} disabled={pending}>
              <X size={15} /> {m.reddet}
            </Button>
            <Button onClick={() => (sensitive.length ? setConfirm(true) : approve())} disabled={pending}>
              <Check size={15} /> {m.onayla}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={() => decide("close", () => toast.success(m.istekKapatildi))} disabled={pending}>
            <Check size={15} /> {m.kapat}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={approve}
        pending={pending}
        tone="primary"
        confirmLabel={m.onayla}
        title={m.kasaRaporuDuzeltilsinMi(day)}
        description={m.kasaAlanlariDegisecekRapor(sensitive.map((c) => changeLine(c, false, dil)).join("; "))}
      />
    </article>
  );
}

function DeleteItem({ card }: { card: DeleteCard }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  const { pending, decide, noteField } = useDecision(card);
  const [confirm, setConfirm] = useState(false);
  const day = dayMonthTR(card.date, dil);
  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <Head card={card} title={m.kasaRaporuSilme(longDateTR(card.date, dil))} badge={<Badge tone="red">{m.silme}</Badge>} />
      <p className="text-sm text-ink tabular">{card.summary}</p>
      <Notice
        tone="warn"
        size="sm"
        risk="veri"
        title={m.silininceRaporVeOnceki}
        text={
          <>
            {m.degerleriIslemGecmisindeKalir}
            {card.next ? <span className="block font-medium text-ink">{card.next}</span> : null}
          </>
        }
      />
      <Link href={kasaDayHref(card)} className="inline-flex items-center gap-1 text-sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5">
        <ExternalLink size={14} aria-hidden="true" /> {m.raporuAc}
      </Link>
      {noteField}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => decide("reject", () => toast.success(m.silmeIstegiReddedildi, { description: m.raporYerindeKaldi }))} disabled={pending}>
          <X size={15} /> {m.reddet}
        </Button>
        <Button variant="danger" onClick={() => setConfirm(true)} disabled={pending}>
          <Trash2 size={15} /> {m.onaylaVeSil}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          decide("approve", () => toast.success(m.raporuSilindi(day), { description: m.istegiOnaylandi(genitive(card.requestedByName, dil)) }));
        }}
        pending={pending}
        confirmLabel={m.sil}
        title={m.raporuSilinsinMi(day)}
        description={m.raporVeOncekiSurumleri}
      />
    </article>
  );
}

/** "AsilPOS gün sonu · Z 14 · 63 fiş · 12.400 ₺ · nakit 3.100 ₺ · sayılan 3.050 ₺" (yönetici kartı) */
function asilposZLine(day: AsilposDay, { money }: ParaBicimi, dil: Dil = "tr"): string {
  const m = onayKasaMetin(dil);
  const v = day.prefill.values;
  const n = (k: keyof typeof v) => (v[k] ? Number(v[k]!.value) : null);
  const parts = [
    v.zNo ? `Z ${v.zNo.value}` : null,
    n("receipts") !== null ? m.fis(n("receipts") ?? 0) : null,
    n("zTotal") !== null ? money(n("zTotal")!) : null,
    n("cash") !== null ? m.nakit(money(n("cash")!)) : null,
    n("countedCash") !== null ? m.sayilan(money(n("countedCash")!)) : m.sayimYok,
  ].filter(Boolean);
  return m.asilposGunSonu(parts.join(" · "));
}

/** Zincirin bir halkasının adı: "13 Ekim" ya da "13 Ekim (onay bekliyor)" */
const linkName = (l: { date: string; kind: "rapor" | "bekleyen" }, dil: Dil = "tr") => {
  const m = onayKasaMetin(dil);
  return `${dayMonthTR(l.date, dil)}${l.kind === "bekleyen" ? m.onayBekliyor : ""}`;
};

/**
 * "Düzeltip onayla"nın formu: Kasa raporunun kendi formu, henüz Türkçe. Kutuları Türkçe yazımı okur ("1.250,50"), bu yüzden
 * İngilizce gören kişide de tutarları, etiketleri ve kutuları birlikte Türkçe çizilir (docs/DIL.md › Sayılar: gösterim ile
 * okuma kuralı aynı anda değişir). Form çevrilince bu sarmalayıcı kalkar
 */
export function DuzeltmeFormu(props: ComponentProps<typeof CashForm>) {
  const dil = useDil();
  const istek = useIstekDili();
  if (dil === "tr") return <CashForm {...props} />;
  return (
    <div>
      <DilSaglayici dil="tr" istek={istek}>
        <CashForm {...props} />
      </DilSaglayici>
    </div>
  );
}

/**
 * Geç kasa raporu (docs/KASA-RAPORU.md › Geç rapor): personelin girdiği gün, fotoğraflar ve okumalar, Z no sırası,
 * döküm ve teslim alan, devir zinciri iki yönde, ay satırı, kasadan çıkanlar. "Onayla ve kaydet" teslim varsa işaret
 * ister; "Düzeltip onayla" formu personelin değerleriyle açar; aynı aralıkta daha eski bekleyen gün ya da artık
 * raporlu gün varken onay kapalı.
 */
function LateItem({ card, counters }: { card: LateCard; counters: { id: number; name: string }[] }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  const para = useKasaParasi(card.birim);
  const { money } = para;
  const { pending, decide, noteField } = useDecision(card);
  const [seen, setSeen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const day = longDateTR(card.date, dil);
  const f = card.fields;
  const { prev, next, prevCheck, nextCheck } = card.chain;
  // Z no sırası yalnız aynı kasanın komşusuyla (AsilPOS'a geçişte Z numarası 1'den başlar)
  const zPrev = prev && card.asilpos.sameTill.prev ? { date: prev.date, zNo: prev.zNo, pending: prev.kind === "bekleyen" } : null;
  const zNext = next && card.asilpos.sameTill.next ? { date: next.date, zNo: next.zNo, pending: next.kind === "bekleyen" } : null;
  const z = zNoOrder(zPrev, f.zNo, zNext, dil);
  const zOtherTill = (prev && !card.asilpos.sameTill.prev) || (next && !card.asilpos.sameTill.next);
  const carry = computeCash(f).carryOver;
  const blocked = card.reported ? m.buGununRaporuArtik : card.olderPending ? olderFirstText(card.olderPending, dil) : null;
  // Açılış önceki raporun devriyle tutmuyor ve not yok: kayıt kuralı not ister, olduğu gibi onaylanamaz
  const needsNote = !blocked && prev?.kind === "rapor" && Boolean(prevCheck) && !(f.note ?? "").trim();

  const approved = (r: Decided, corrected: boolean) => {
    toast.success(m.raporuKaydaGecti(day), {
      description: m.girdiRaporKaydedildi(card.requestedByName, corrected ? m.sizDuzelttiniz : "", r.skippedPhotos ? m.fotografBaglanamadi(r.skippedPhotos) : ""),
    });
    if (r.next) toast.warning(m.acilisiBuDevirleTutmuyor2(dayMonthTR(r.next.date, dil)), { description: m.ertesiGununAcilisiniYa, duration: 12_000 });
  };
  const handover = f.handedOver > 0;

  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
          <span className="min-w-0 break-words">{m.kasaRaporu(day)}</span>
          <BranchBadge branch={card.branch} />
          <Badge tone="amber">{m.gecRapor}</Badge>
        </h3>
        <p className="text-[13px] text-ink-mute tabular">
          {m.gonderdi(card.requestedByName, stampTR(card.createdAt, dil), card.lateBy)}
        </p>
        {card.message ? <p className="text-sm break-words text-ink-soft">{m.nedenGec(card.message)}</p> : null}
      </div>
      {card.photos.length ? <SavedPhotos photos={card.photos} diffs={card.diffs} canDelete={false} birim={card.birim} /> : null}
      {/* AsilPOS gününde kanıt AsilPOS'un gün sonu (G8); personelin ondan farklı yazdıkları (E-09) */}
      {card.asilpos.day ? (
        <Notice tone="neutral" size="sm" className="tabular" title={asilposZLine(card.asilpos.day, para, dil)} />
      ) : card.asilpos.asilpos ? (
        <Notice tone="warn" size="sm" title={m.asilposUnBuGun} />
      ) : null}
      <AsilposDiffList diffs={card.asilpos.diffs} birim={card.birim} />
      {card.unread ? <Notice tone="warn" size="sm" title={m.fotografOkunmadiTarihiVe} /> : null}
      <p className={cn("text-sm break-words tabular", z.ok === false ? "font-medium text-bad" : "text-ink-soft")}>
        {z.text}
        {zOtherTill ? m.komsuRaporOtekiKasanin : ""}
      </p>
      {/* Yazarkasa Z'si iki komşusuyla: Z no sırası ve kümülatif zinciri (docs/planlar/okc-z.md §3.8) */}
      {card.okcChain ? <p className={cn("text-sm break-words tabular", card.okcChain.ok === false ? "font-medium text-bad" : "text-ink-soft")}>{card.okcChain.text}</p> : null}
      {/* dil-sabit: kasanın kodu, adını kart yazar */}
      <CashBreakdown report={f} carry={prevCheck} next={nextCheck} audience="admin" kasa={card.asilpos.asilpos ? "AsilPOS" : "Eski kasa"} cardExtra={card.asilpos.day?.cardExtra ?? null} offDevice={card.asilpos.day?.offDevice ?? null} birim={card.birim} />
      {handover ? (
        <p className="text-sm text-ink">
          {m.teslimEdilen(money(f.handedOver))}
          {card.handedTo ? (
            <span className="text-ink-soft">
              {" "}
              · {card.handedTo.kind === "banka" ? m.bankayaYatirildi : m.alan2(card.handedTo.name)} {m.yazdi(card.requestedByName)}
            </span>
          ) : null}
        </p>
      ) : null}
      <ul className="space-y-1 text-sm">
        <li className={prevCheck ? "text-warn" : "text-ink-soft"}>
          {prev ? m.acilisDevri(money(f.openingCash), linkName(prev, dil), money(prev.carry), prevCheck ? carryDiffText(prevCheck, para, dil) : m.tutuyor) : m.oncekiRaporYokAcilis}
        </li>
        <li className={nextCheck ? "text-warn" : "text-ink-soft"}>
          {next ? m.acilisiBuRaporunDevri(linkName(next, dil), money(next.openingCash), money(carry), nextCheck ? carryDiffText(nextCheck, para, dil) : m.tutuyor) : m.sonrakiRaporYok}
        </li>
        <li className="text-ink-soft">{card.monthLine}</li>
        {card.outs.warning ? <li className={card.outs.asilposHanded !== null && card.outs.unreceipted < 1 ? "text-ink-soft" : "font-medium text-bad"}>{card.outs.warning}</li> : null}
        <li>
          <Notice tone="neutral" size="line" title={m.devirZincirininTutmasiKanit} />
        </li>
      </ul>
      <p className="text-sm text-ink">
        {m.kasaFarki} <span className="font-semibold">{diffText(card.cashDiff, para, dil)}</span>
      </p>
      {blocked ? <Notice tone="bad" size="sm" title={blocked} /> : null}
      {needsNote ? (
        // Onayı engelliyor: kırmızı (docs/planlar/ux-sade.md Ek A 148)
        <Notice tone="bad" size="sm" title={m.acilisDevirleTutmuyorVe} text={m.duzeltipOnaylayinVeNedeni} />
      ) : null}
      {correcting ? (
        <DuzeltmeFormu
          date={card.date}
          report={null}
          carry={prev ? { date: prev.date, amount: prev.carry } : null}
          whatsapp={null}
          recipients={0}
          canEdit
          photoUi={{ storage: false, reading: "off", admin: true, me: "" }}
          saved={null}
          cashOuts={[]}
          counters={counters}
          mode="review"
          initial={f}
          prevOkcZ={card.okcPrevZ}
          asilpos={card.asilpos.day}
          asilposMode={card.asilpos.asilpos}
          birim={card.birim}
          odemeler={card.odemeler}
          mobilPara={card.mobilPara}
          reviewPending={pending}
          onCancel={() => {
            setCorrecting(false);
            setSeen(false);
          }}
          onReview={(fields) => {
            const { date: _d, ...rest } = fields;
            void _d;
            if ((handover || fields.handedOver > 0) && !seen) return void toast.error(m.teslimiAldiginiziYaDa);
            decide(
              "approve",
              (r) => {
                setCorrecting(false);
                approved(r, true);
              },
              { fields: rest, handoverSeen: seen },
            );
          }}
        />
      ) : null}
      {noteField}
      {/* Düzeltirken de: personel teslim 0 yazmış, yönetici teslim yazıyorsa onay işaret ister (sunucu da) */}
      {(handover || correcting) && !blocked ? (
        <Checkbox
          checked={seen}
          onChange={(e) => setSeen(e.target.checked)}
          label={
            correcting
              ? handover
                ? m.teslimiAldimBankadaGordum
                : m.teslimYazdiysanizTeslimiAldim
              : m.buTeslimiAldimBankada(money(f.handedOver), card.handedTo ? `, ${card.handedTo.kind === "banka" ? m.banka : card.handedTo.name}` : "")
          }
        />
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => decide("reject", () => toast.success(m.gecRaporReddedildi, { description: m.raporKaydedilmediFotograflar30 }))} disabled={pending}>
          <X size={15} /> {m.reddet}
        </Button>
        {!blocked ? (
          <>
            {!correcting ? (
              <Button
                variant="secondary"
                onClick={() => {
                  // Personelin tutarı için verilen işaret düzeltilen tutara geçmez
                  setSeen(false);
                  setCorrecting(true);
                }}
                disabled={pending}
              >
                <Pencil size={15} /> {m.duzeltipOnayla}
              </Button>
            ) : null}
            <Button onClick={() => decide("approve", (r) => approved(r, false), { handoverSeen: seen })} disabled={pending || (handover && !seen) || correcting || needsNote}>
              <Check size={15} /> {m.onaylaVeKaydet}
            </Button>
          </>
        ) : null}
      </div>
    </article>
  );
}
