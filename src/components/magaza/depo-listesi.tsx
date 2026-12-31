"use client";

import { Archive, ArchiveRestore, LayoutGrid, Pencil, Plus, Warehouse } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { DEPO_AD_EN_COK, DEPO_EN_COK, DEPO_KOD_EN_COK, DEPO_NOT_EN_COK } from "@/lib/perakende/ic-depo";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { depoHataKodu, icDepoMetinleri, type DepoHataKodu } from "@/lib/perakende/ic-depo-metin";
import { bolumlerYolu } from "@/lib/perakende/magaza-ekranlari";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaDepoArsivle, magazaDepoGeriAl, magazaDepoKaydet } from "@/server/actions/magaza-depo";

import { Uyari } from "./sayim-bitir";

/*
 * Depolar ekranının listesi ve formu (İç depolar; docs/MAGAZA-STOK.md › İç depolar ve depo transferi). Yalnız yetkili
 * (`stok.onay`) açar. Her satır: ad, kod, not, "Arşivde" rozeti, kasanın son özetinden depodaki ürün ve adet (kasa dağılımı
 * bildirmediyse "Kasadan henüz gelmedi"), "Bölümler (n)" (depo-bolumleri.tsx), Düzenle ve Arşivle / Arşivden çıkar. "Yeni depo" aynı formu açar. Kural (ad ve kod
 * tekilliği, "Mağaza" adının ayrılmışlığı, 50 sınırı, arşiv kuralı) sunucuda; cümle şubenin dilinde (depoHataKodu)
 */

export interface DepoListesiSatiri {
  id: number;
  ad: string;
  kod: string | null;
  not: string | null;
  arsiv: boolean;
  urun: number | null;
  adet: number | null;
  /** Etkin bölüm sayısı */
  bolum: number;
}

type Form = { id: number | null; ad: string; kod: string; not: string };

export function DepoListesi({ sube, dil, depolar }: { sube: string; dil: SubeDili; depolar: DepoListesiSatiri[] }) {
  const m = icDepoMetinleri(dil);
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(null);
  const [hata, setHata] = useState<{ id: number | null; kod: DepoHataKodu | null } | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const dolu = depolar.length >= DEPO_EN_COK;

  const hataMetni = (kod: DepoHataKodu | null) => (kod ? m.hata[kod] : m.genelHata);
  const sonuc = (id: number | null, r: { ok: true; data: { ad: string } } | { ok: false; error: string }, basari: (ad: string) => string) => {
    if (r.ok) {
      setForm(null);
      setBilgi(basari(r.data.ad));
      router.refresh();
    } else setHata({ id, kod: depoHataKodu(r.error) });
  };

  const kaydet = () => {
    if (!form) return;
    setHata(null);
    setBilgi(null);
    basla(async () => {
      const r = await magazaDepoKaydet(sube, { ...(form.id ? { id: form.id } : {}), ad: form.ad, kod: form.kod.trim() || null, not: form.not.trim() || null });
      sonuc(form.id, r, m.kaydedildi);
    });
  };

  const arsiv = (d: DepoListesiSatiri) => {
    setHata(null);
    setBilgi(null);
    basla(async () => {
      const r = d.arsiv ? await magazaDepoGeriAl(sube, d.id) : await magazaDepoArsivle(sube, d.id);
      sonuc(d.id, r, d.arsiv ? m.geriAlindi : m.arsivlendi);
    });
  };

  const formu = (id: number | null) =>
    form && form.id === id ? (
      <form
        className="flex flex-col gap-3 px-4 py-3"
        data-depo-formu={id ?? "yeni"}
        data-barkod-yok=""
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          kaydet();
        }}
      >
        <Alan id={`depo-ad-${id ?? "yeni"}`} etiket={m.ad}>
          <input
            id={`depo-ad-${id ?? "yeni"}`}
            value={form.ad}
            onChange={(e) => setForm({ ...form, ad: e.target.value })}
            maxLength={DEPO_AD_EN_COK}
            autoComplete="off"
            placeholder={m.adYerTutucu}
            className={cn(fieldControl, "h-11")}
            data-depo-ad=""
            autoFocus
          />
        </Alan>
        <Alan id={`depo-kod-${id ?? "yeni"}`} etiket={m.kod}>
          <input
            id={`depo-kod-${id ?? "yeni"}`}
            value={form.kod}
            onChange={(e) => setForm({ ...form, kod: e.target.value.toUpperCase() })}
            maxLength={DEPO_KOD_EN_COK}
            autoComplete="off"
            autoCapitalize="characters"
            className={cn(fieldControl, "h-11 font-mono")}
            data-depo-kod=""
          />
        </Alan>
        <Alan id={`depo-not-${id ?? "yeni"}`} etiket={m.not}>
          <textarea
            id={`depo-not-${id ?? "yeni"}`}
            value={form.not}
            onChange={(e) => setForm({ ...form, not: e.target.value })}
            maxLength={DEPO_NOT_EN_COK}
            rows={2}
            className={cn(fieldControl, "min-h-16 rounded-[18px] py-2.5")}
            data-depo-not=""
          />
        </Alan>
        {hata && hata.id === id ? (
          <p role="alert" className="text-sm text-bad" data-depo-hatasi={hata.kod ?? "genel"}>
            {hataMetni(hata.kod)}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="lg" disabled={bekliyor} data-depo-kaydet="">
            {bekliyor ? m.kaydediliyor : m.kaydet}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={bekliyor}
            onClick={() => {
              setForm(null);
              setHata(null);
            }}
          >
            {m.vazgec}
          </Button>
        </div>
      </form>
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="lg"
          disabled={bekliyor || dolu || form?.id === null}
          onClick={() => {
            setForm({ id: null, ad: "", kod: "", not: "" });
            setHata(null);
            setBilgi(null);
          }}
          data-depo-yeni=""
        >
          <Plus size={18} aria-hidden="true" />
          {m.yeni}
        </Button>
        <span className="text-sm text-ink-mute tabular-nums">{m.sinir(depolar.length)}</span>
      </div>
      {bilgi ? (
        <p role="status" className="text-sm text-ink" data-depo-bilgi="">
          {bilgi}
        </p>
      ) : null}
      {form?.id === null ? <div className="rounded-card bg-surface ring-1 ring-line">{formu(null)}</div> : null}
      {depolar.length === 0 && form?.id !== null ? <EmptyState icon={<Warehouse size={22} aria-hidden="true" />} title={m.bos} description={m.bosAciklama} /> : null}
      {depolar.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-depo-listesi="">
          {depolar.map((d) => (
            <li key={d.id} data-depo={d.id} data-arsiv={d.arsiv ? "" : undefined}>
              {form?.id === d.id ? (
                formu(d.id)
              ) : (
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn("font-medium [overflow-wrap:anywhere]", d.arsiv ? "text-ink-mute" : "text-ink")}>{d.ad}</span>
                      {d.kod ? <span className="font-mono text-xs text-ink-mute">{d.kod}</span> : null}
                      {d.arsiv ? <Badge tone="gray">{m.arsivde}</Badge> : null}
                    </div>
                    {d.not ? <p className="mt-1 text-sm break-words text-ink-mute">{d.not}</p> : null}
                    <p className="mt-0.5 text-xs text-ink-mute tabular-nums" data-depo-stok="">
                      {d.urun == null || d.adet == null ? m.dagilimYok : d.urun === 0 ? m.bosDepo : m.urunAdet(d.urun, d.adet)}
                    </p>
                  </div>
                  <div className="flex max-w-full min-w-0 flex-wrap gap-2">
                    <ButtonLink href={bolumlerYolu(d.id)} variant="secondary" size="sm" data-depo-bolumleri={d.bolum}>
                      <LayoutGrid size={14} aria-hidden="true" />
                      {depoBolumuMetinleri(dil).baglanti(d.bolum)}
                    </ButtonLink>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={bekliyor}
                      onClick={() => {
                        setForm({ id: d.id, ad: d.ad, kod: d.kod ?? "", not: d.not ?? "" });
                        setHata(null);
                        setBilgi(null);
                      }}
                      data-depo-duzenle=""
                    >
                      <Pencil size={14} aria-hidden="true" />
                      {m.duzenle}
                    </Button>
                    <Button type="button" variant="secondary" size="sm" disabled={bekliyor} onClick={() => arsiv(d)} data-depo-arsiv={d.arsiv ? "geri" : "arsivle"}>
                      {d.arsiv ? <ArchiveRestore size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />}
                      {d.arsiv ? m.geriAl : m.arsivle}
                    </Button>
                  </div>
                  {hata && hata.id === d.id ? (
                    <div className="w-full">
                      <Uyari ton="bad" alert>
                        <span data-depo-hatasi={hata.kod ?? "genel"}>{hataMetni(hata.kod)}</span>
                      </Uyari>
                    </div>
                  ) : null}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {dolu ? <p className="text-sm text-ink-mute">{m.hata.cok}</p> : null}
    </div>
  );
}

function Alan({ id, etiket, children }: { id: string; etiket: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-soft">
        {etiket}
      </label>
      {children}
    </div>
  );
}
