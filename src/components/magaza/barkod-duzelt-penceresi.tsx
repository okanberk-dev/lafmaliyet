"use client";

import { Loader2, Search } from "lucide-react";
import { useRef, useState } from "react";

import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fieldControl } from "@/components/ui/form";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { barkodDuzeltmeMetinleri } from "@/lib/perakende/barkod-duzeltme-metin";
import { skuGosterimi } from "@/lib/perakende/katalog";
import { ADLA_EN_AZ } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaBarkodDuzeltmesiniOnizle, magazaBarkoduDuzelt, magazaDuzeltmeUrunleri } from "@/server/actions/magaza-barkod-duzeltme";
import type { DuzeltmeAramasi, DuzeltmeOnizlemesi, DuzeltmeSonucu, DuzeltmeUrunu } from "@/server/perakende/barkod-duzeltme";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/** Pencerenin kamerasının yeri (ardından düzeltilen kod): kamera sayfayı yeniden yüklerse ekran pencereyi bu kodla yeniden açar */
export const DUZELTME_KAMERASI = "barkod-duzelt:";

/*
 * "Barkodu düzelt" penceresi (docs/MAGAZA-STOK.md › Barkodu düzeltme): yanlış okutulan kodun belgedeki okutmaları seçilen ürüne
 * geçer. Doğru ürün okutulur (el terminali, klavye gibi okuyucu, kamera), kodu yazılır ya da adıyla aranır; koduyla bulunan ürün
 * doğrudan önizlenir. Pencere açıkken okuyucuyu bu pencere dinler (ekranınki kapalıdır): okutulan barkod belgeye yazılmaz.
 *
 * Yanıtı gelmeyen düzeltme aynı kimlikle yinelenir. Sunucu reddederse nedeni yazar, sayılar yeniden okunur.
 */
export function BarkodDuzeltPenceresi({
  dil,
  belgeId,
  kod,
  okuyucu,
  bekleyenleriGonder,
  onKapat,
  onDuzeldi,
}: {
  dil: SubeDili;
  belgeId: number;
  /** Yanlış okutulan kod */
  kod: string;
  okuyucu: boolean;
  /** Bu telefonda bekleyen okutmaları gönderir; kalan varsa false */
  bekleyenleriGonder: () => Promise<boolean>;
  onKapat: () => void;
  onDuzeldi: (sonuc: DuzeltmeSonucu, urun: DuzeltmeUrunu) => void;
}) {
  const m = barkodDuzeltmeMetinleri(dil);
  const um = urunMetinleri(dil);
  const hataMetni = useHataMetni();
  const [ad, setAd] = useState("");
  const [sonuc, setSonuc] = useState<(DuzeltmeAramasi & { q: string }) | null>(null);
  const [onizleme, setOnizleme] = useState<DuzeltmeOnizlemesi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [araniyor, setAraniyor] = useState(false);
  const [yaziliyor, yaz] = useActionTransition();
  /** Son isteğin sırası: geç gelen yanıt sonra okutulanın yerine geçmez */
  const istek = useRef(0);
  /** Sonucu bilinmeyen düzeltmenin kimliği */
  const kimlik = useRef<string | null>(null);
  const icerik = useRef<HTMLDivElement>(null);

  /** Ürünün önizlemesi; geçirilemezse nedeni */
  const onizle = async (urunId: number): Promise<{ onizleme: DuzeltmeOnizlemesi } | { hata: string }> => {
    if (!(await bekleyenleriGonder().catch(() => false))) return { hata: m.bekleyen };
    const r = await magazaBarkodDuzeltmesiniOnizle(belgeId, { kod, urunId }).catch(() => null);
    return !r ? { hata: m.baglanti } : r.ok ? { onizleme: r.data } : { hata: hataMetni(r.error, dil) };
  };
  /** Arama ya da seçim: yalnız son isteğin yanıtı yazılır. Yanıtını kameraya da döndürür */
  const sor = async (is: (guncelMi: () => boolean) => Promise<string | null>): Promise<string | null> => {
    const no = ++istek.current;
    const guncelMi = () => no === istek.current;
    kimlik.current = null;
    setHata(null);
    setOnizleme(null);
    setAraniyor(true);
    const neden = await is(guncelMi).catch(() => m.baglanti);
    if (guncelMi()) {
      setAraniyor(false);
      setHata(neden);
    }
    return neden;
  };
  const sec = (urunId: number, guncelMi: () => boolean) =>
    onizle(urunId).then((r) => {
      if ("hata" in r) return r.hata;
      if (guncelMi()) setOnizleme(r.onizleme);
      return null;
    });
  const ara = async (metin: string): Promise<OkutmaYaniti | undefined> => {
    const q = metin.trim();
    if (!q || yaziliyor) return undefined;
    setSonuc(null);
    let bulunan = q;
    const neden = await sor(async (guncelMi) => {
      const r = await magazaDuzeltmeUrunleri(belgeId, q);
      if (!r.ok) return hataMetni(r.error, dil);
      if (guncelMi()) setSonuc({ ...r.data, q });
      const [u] = r.data.urunler;
      if (!u) return m.yok(q);
      if (!r.data.kodla) return null;
      bulunan = u.ad;
      return u.engel ? `${u.ad}: ${m.engel[u.engel]}` : sec(u.id, guncelMi);
    });
    return neden ? { tur: "ret", metin: neden } : { tur: "kabul", ad: bulunan };
  };
  const onayla = () => {
    if (!onizleme) return;
    const { urun, okutma, adet } = onizleme;
    setHata(null);
    yaz(async () => {
      const id = (kimlik.current ??= crypto.randomUUID());
      const r = await magazaBarkoduDuzelt(belgeId, { id, kod, urunId: urun.id, okutma, adet }).catch(() => null);
      if (r?.ok) {
        onDuzeldi(r.data, urun);
        return;
      }
      if (!r?.kesin) {
        setHata(m.yanitYok);
        return;
      }
      kimlik.current = null;
      setHata(hataMetni(r.error, dil));
      const y = await onizle(urun.id);
      setOnizleme("onizleme" in y ? y.onizleme : null);
    });
  };
  const baskaUrun = () => {
    istek.current++;
    setOnizleme(null);
    setHata(null);
    icerik.current?.querySelector<HTMLInputElement>("[data-barkod-kutusu]")?.focus({ preventScroll: true });
  };

  useBarkodOkuyucu({ etkin: okuyucu, onOkut: (o) => void ara(o.kod), onHata: (h) => void ara(h.kod), almaz: () => yaziliyor, tekrarSustur: false });

  return (
    <Dialog
      open
      onClose={() => !yaziliyor && onKapat()}
      title={m.dugme}
      description={m.aciklama}
      closeLabel={m.kapat}
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onKapat} disabled={yaziliyor}>
            {m.vazgec}
          </Button>
          <Button variant="primary" size="lg" onClick={onayla} disabled={!onizleme || yaziliyor} data-barkod-duzelt-onay="">
            {yaziliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
            {yaziliyor ? m.yaziliyor : m.onayla}
          </Button>
        </>
      }
    >
      <div ref={icerik} lang={dil} className="flex flex-col gap-4" data-barkod-duzelt={kod}>
        <p className="rounded-card bg-sunken px-4 py-3 text-sm font-medium text-ink [overflow-wrap:anywhere]">{m.okutulanKod(kod)}</p>
        <div className="flex flex-col gap-1">
          <label htmlFor="barkod-duzelt-kutu" className="text-[13px] font-medium text-ink-soft">
            {m.okutEtiket}
          </label>
          <OkutmaKutusu
            dil={dil}
            id="barkod-duzelt-kutu"
            pencerede
            onOkut={(o) => (o.kaynak === "kamera" ? ara(o.kod).then((y) => y ?? null) : void ara(o.kod))}
            onHata={(h) => (h.kaynak !== "kamera" && h.kod.trim() ? void ara(h.kod) : undefined)}
            tekrarSustur={false}
            disabled={yaziliyor}
            kamera={okuyucu}
            kameraGorunumu={{ kip: "tek" }}
            kameraYeri={DUZELTME_KAMERASI + kod}
            ad={m.okutEtiket}
          />
        </div>
        {onizleme ? null : (
          <form
            role="search"
            className="flex flex-col gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (ad.trim().length >= ADLA_EN_AZ) void ara(ad);
            }}
            data-barkod-duzelt-ad=""
          >
            <label htmlFor="barkod-duzelt-ad" className="text-[13px] font-medium text-ink-soft">
              {um.adlaAra}
            </label>
            <div className="flex min-w-0 gap-2">
              <input id="barkod-duzelt-ad" type="search" enterKeyHint="search" autoComplete="off" maxLength={200} value={ad} onChange={(e) => setAd(e.target.value)} aria-describedby="barkod-duzelt-ad-ipucu" className={cn(fieldControl, "h-12 min-w-0 flex-1")} />
              <Button type="submit" variant="secondary" size="lg" className="h-12" disabled={ad.trim().length < ADLA_EN_AZ}>
                <Search size={18} aria-hidden="true" />
                {um.ara}
              </Button>
            </div>
            <p id="barkod-duzelt-ad-ipucu" className="text-xs text-ink-mute">
              {um.adlaIpucu}
            </p>
          </form>
        )}
        <div aria-live="polite" className="flex flex-col gap-3">
          {araniyor ? (
            <p className="flex items-center gap-2 text-sm text-ink-mute">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              {m.araniyor}
            </p>
          ) : null}
          {hata ? (
            <Uyari ton="bad" alert>
              <span data-barkod-duzelt-hata="">{hata}</span>
            </Uyari>
          ) : null}
          {onizleme ? (
            <div className="flex flex-col items-start gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line" data-barkod-duzelt-onizleme={onizleme.urun.id}>
              <UrunYazisi u={onizleme.urun} dil={dil} />
              <p className="text-base font-semibold text-ink tabular-nums" data-barkod-duzelt-sonuc="">
                {m.sonuc(onizleme.adet, onizleme.once, onizleme.sonra)}
              </p>
              <Button variant="secondary" size="lg" onClick={baskaUrun} disabled={yaziliyor}>
                {m.baskaUrun}
              </Button>
            </div>
          ) : sonuc?.urunler.length ? (
            <section className="flex flex-col gap-2" data-barkod-duzelt-sonuclar={sonuc.urunler.length}>
              <p className="text-sm text-ink-mute">{sonuc.fazla ? um.adlaSonuc(sonuc.urunler.length, true) : m.secin}</p>
              <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
                {sonuc.urunler.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      disabled={u.engel !== null || araniyor}
                      onClick={() => void sor((guncelMi) => sec(u.id, guncelMi))}
                      className="flex min-h-12 w-full cursor-pointer flex-col items-start px-4 py-2 text-left hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:hover:bg-transparent"
                      data-barkod-duzelt-urun={u.id}
                    >
                      <UrunYazisi u={u} dil={dil} />
                      {u.engel ? <span className="text-xs font-medium text-warn">{m.engel[u.engel]}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

/** Ürünün adı, rengi ve ebadı, barkodu (yoksa stok kodu) */
function UrunYazisi({ u, dil }: { u: DuzeltmeUrunu; dil: SubeDili }) {
  const m = barkodDuzeltmeMetinleri(dil);
  return (
    <span className="flex max-w-full min-w-0 flex-col [overflow-wrap:anywhere]">
      <span className="text-sm font-medium text-ink">{u.ad}</span>
      {u.nitelik ? <span className="text-sm text-ink-soft">{u.nitelik}</span> : null}
      <span className="text-xs text-ink-mute">{u.barkod ? m.barkod(u.barkod) : u.sku ? m.stokKodu(skuGosterimi(u.sku)) : m.kodsuz}</span>
    </span>
  );
}
