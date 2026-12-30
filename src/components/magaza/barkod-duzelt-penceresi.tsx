"use client";

import { Loader2, Search } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fieldControl } from "@/components/ui/form";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { barkodDuzeltmeMetinleri, yanitsizDuzeltme } from "@/lib/perakende/barkod-duzeltme-metin";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { konununYeri, type DuzeltmeKonusu } from "@/lib/perakende/duzeltme-konusu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { skuGosterimi } from "@/lib/perakende/katalog";
import { SATIR_TOPLAM_EN_COK } from "@/lib/perakende/stok-belgesi";
import { ADLA_EN_AZ } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaBarkodDuzeltmesiniOnizle, magazaBarkoduDuzelt, magazaDuzeltmeKaynagi, magazaDuzeltmeUrunleri } from "@/server/actions/magaza-barkod-duzeltme";
import type { DuzeltmeAramasi, DuzeltmeKaynagi, DuzeltmeOnizlemesi, DuzeltmeSonucu, DuzeltmeUrunu } from "@/server/perakende/barkod-duzeltme";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/** Adet ya da bölüm değişince önizleme bu kadar bekleyip yenilenir: her tuşta istek gitmez */
const TAZELEME_MS = 500;

type Secim = { kod: string } | { kaynakUrunId: number; adet?: number; bolumId?: number | null };

/*
 * "Barkodu düzelt" penceresi (docs/MAGAZA-STOK.md › Barkodu düzeltme): yanlış okutulan kodun, ya da katalogda olan ama yanlış
 * okutulmuş ürünün (hepsi ya da yazılan adet kadar) belgedeki okutmaları seçilen ürüne geçer. Doğru ürün okutulur (el terminali,
 * klavye gibi okuyucu, kamera), kodu yazılır ya da adıyla aranır; koduyla bulunan ürün doğrudan önizlenir. Pencere açıkken
 * okuyucuyu bu pencere dinler (ekranınki kapalıdır): okutulan barkod belgeye yazılmaz.
 *
 * Yanıtı gelmeyen düzeltme aynı kimlikle yinelenir. Sunucu reddederse nedeni yazar, sayılar yeniden okunur.
 */
export function BarkodDuzeltPenceresi({
  dil,
  belgeId,
  konu,
  konuAdi,
  okuyucu,
  bekleyenleriGonder,
  onKapat,
  onDuzeldi,
}: {
  dil: SubeDili;
  belgeId: number;
  konu: DuzeltmeKonusu;
  /** Yanlış okutulan ürünün ekrandaki adı: sunucudan okunana kadar */
  konuAdi: string;
  okuyucu: boolean;
  /** Bu telefonda bekleyen okutmaları gönderir; kalan varsa false */
  bekleyenleriGonder: () => Promise<boolean>;
  onKapat: () => void;
  onDuzeldi: (sonuc: DuzeltmeSonucu, urun: DuzeltmeUrunu) => void;
}) {
  const m = barkodDuzeltmeMetinleri(dil);
  const um = urunMetinleri(dil);
  const hataMetni = useHataMetni();
  const kaynakUrunId = "kod" in konu ? null : konu.urunId;
  const [ad, setAd] = useState("");
  const [sonuc, setSonuc] = useState<(DuzeltmeAramasi & { q: string }) | null>(null);
  const [onizleme, setOnizleme] = useState<DuzeltmeOnizlemesi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [araniyor, setAraniyor] = useState(false);
  const [yaziliyor, yaz] = useActionTransition();
  /** Yanlış ürünün belgedeki adedi ve bölümleri; adet kutusu (null: dokunulmadı, hepsi) ve seçilen bölüm (null: bölümsüz) */
  const [kaynak, setKaynak] = useState<DuzeltmeKaynagi | null>(null);
  const [adet, setAdet] = useState<string | null>("kod" in konu || konu.adet === undefined ? null : String(konu.adet));
  const [bolumId, setBolumId] = useState<number | null | undefined>("kod" in konu ? undefined : konu.bolumId);
  /** Yanlış üründe seçilen doğru ürün: adet ya da bölüm değişince önizlemesi yenilenir */
  const [secilen, setSecilen] = useState<DuzeltmeUrunu | null>(null);
  /** Kutudaki seçimin bugünkü hâli: arama yoldayken değişen adet ya da bölüm önizlemeye girsin */
  const guncel = useRef({ adet, bolumId, secilen });
  const tazeleme = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Son isteğin sırası: geç gelen yanıt sonra okutulanın yerine geçmez */
  const istek = useRef(0);
  /** Sonucu bilinmeyen düzeltmenin kimliği */
  const kimlik = useRef<string | null>(null);
  const icerik = useRef<HTMLDivElement>(null);
  const kart = useRef<HTMLDivElement>(null);
  // Telefonda sonuç cümlesi pencerenin altında kalmasın: görülmeden onaylanırdı
  useEffect(() => {
    if (onizleme) kart.current?.scrollIntoView({ block: "nearest" });
  }, [onizleme]);

  /** Bir kısmı geçecekse ve okutmalar birden çok bölümdeyse bölüm sorulur; hepsi geçiyorsa her okutma kendi bölümünde kalır */
  const kismi = (metin: string | null) => metin !== null && !(kaynak && Number(metin) === kaynak.gecebilir);
  const secimi = (metin: string | null, bolum: number | null | undefined): Secim | { hata: string } => {
    if (kaynakUrunId === null) return { kod: "kod" in konu ? konu.kod : "" };
    if (metin === null) return { kaynakUrunId };
    const enCok = kaynak?.gecebilir ?? SATIR_TOPLAM_EN_COK;
    const n = /^\d{1,9}$/.test(metin.trim()) ? Number(metin) : 0;
    if (n < 1 || n > enCok) return { hata: m.urun.adetHatasi(enCok) };
    if (!kismi(metin) || (kaynak && !kaynak.bolumler.length)) return { kaynakUrunId, adet: n };
    const gecerli = kaynak && !kaynak.bolumler.some((b) => b.id === bolum) ? undefined : bolum;
    if (kaynak && gecerli === undefined) return { hata: m.urun.bolumSecin };
    return { kaynakUrunId, adet: n, ...(gecerli === undefined ? {} : { bolumId: gecerli }) };
  };
  const secim = secimi(adet, bolumId);

  /** Ürünün önizlemesi; geçirilemezse nedeni */
  const onizle = async (urunId: number): Promise<{ onizleme: DuzeltmeOnizlemesi } | { hata: string }> => {
    const s = secimi(guncel.current.adet, guncel.current.bolumId);
    if ("hata" in s) return s;
    if (!(await bekleyenleriGonder().catch(() => false))) return { hata: m.bekleyen };
    const r = await eylemSonucu(() => magazaBarkodDuzeltmesiniOnizle(belgeId, { ...s, urunId }), "oku");
    return r.ok ? { onizleme: r.data } : { hata: hataMetni(r.error, dil) };
  };
  /** Arama ya da seçim: yalnız son isteğin yanıtı yazılır. Yanıtını kameraya da döndürür */
  const sor = async (is: (guncelMi: () => boolean) => Promise<string | null>): Promise<string | null> => {
    clearTimeout(tazeleme.current);
    const no = ++istek.current;
    const guncelMi = () => no === istek.current;
    kimlik.current = null;
    setHata(null);
    setOnizleme(null);
    setAraniyor(true);
    const r = await eylemSonucu(async () => ({ ok: true as const, neden: await is(guncelMi) }), "oku");
    const neden = r.ok ? r.neden : hataMetni(r.error, dil);
    if (guncelMi()) {
      setAraniyor(false);
      setHata(neden);
    }
    return neden;
  };
  const urunSec = (u: DuzeltmeUrunu | null) => {
    guncel.current.secilen = u;
    setSecilen(u);
  };
  const sec = async (u: DuzeltmeUrunu, guncelMi: () => boolean) => {
    if (u.id === kaynakUrunId) return hataMetni(magazaHata.tr.belge.duzeltme.ayniUrun, dil);
    if (kaynakUrunId !== null && guncelMi()) urunSec(u);
    const r = await onizle(u.id);
    if ("hata" in r) return r.hata;
    if (guncelMi()) setOnizleme(r.onizleme);
    return null;
  };
  const ara = async (metin: string): Promise<OkutmaYaniti | undefined> => {
    const q = metin.trim();
    if (!q || yaziliyor) return undefined;
    setSonuc(null);
    urunSec(null);
    let bulunan = q;
    const neden = await sor(async (guncelMi) => {
      const r = await magazaDuzeltmeUrunleri(belgeId, q);
      if (!r.ok) return hataMetni(r.error, dil);
      if (guncelMi()) setSonuc({ ...r.data, q });
      const [u] = r.data.urunler;
      if (!u) return m.yok(q);
      if (!r.data.kodla) return null;
      bulunan = u.ad;
      return u.engel ? `${u.ad}: ${m.engel[u.engel]}` : sec(u, guncelMi);
    });
    return neden ? { tur: "ret", metin: neden } : { tur: "kabul", ad: bulunan };
  };

  /** Yanlış ürünün belgedeki adedi: bu telefonda bekleyen okutmalar da sayılsın */
  const kaynagiSor = () =>
    sor(async () => {
      if (kaynakUrunId === null) return null;
      if (!(await bekleyenleriGonder().catch(() => false))) return m.bekleyen;
      const r = await magazaDuzeltmeKaynagi(belgeId, kaynakUrunId);
      if (!r.ok) return hataMetni(r.error, dil);
      setKaynak(r.data);
      return null;
    });
  const ilkSoru = useEffectEvent(() => void kaynagiSor());
  useEffect(() => {
    if (kaynakUrunId === null) return;
    const t = setTimeout(ilkSoru, 0);
    return () => clearTimeout(t);
  }, [kaynakUrunId]);
  useEffect(() => () => clearTimeout(tazeleme.current), []);
  const degistir = (metin: string | null, bolum: number | null | undefined) => {
    setAdet(metin);
    setBolumId(bolum);
    guncel.current = { ...guncel.current, adet: metin, bolumId: bolum };
    const urun = guncel.current.secilen;
    if (!urun) {
      setHata(null);
      return;
    }
    // Eski sayılarla onaylanmasın: önizleme hemen kalkar, yolda olan yanıt sayılmaz
    istek.current++;
    setOnizleme(null);
    setAraniyor(true);
    setHata(null);
    clearTimeout(tazeleme.current);
    tazeleme.current = setTimeout(() => void sor((guncelMi) => sec(urun, guncelMi)), TAZELEME_MS);
  };

  const onayla = () => {
    if (!onizleme || "hata" in secim) return;
    const { urun, okutma, adet: gecen } = onizleme;
    setHata(yeniDeneme);
    yaz(async () => {
      const id = (kimlik.current ??= crypto.randomUUID());
      const istegi = "kod" in secim ? { ...secim, okutma } : { ...secim, kaynakAdet: onizleme.kaynak?.once ?? 0 };
      const r = await eylemSonucu(() => magazaBarkoduDuzelt(belgeId, { ...istegi, id, urunId: urun.id, adet: gecen }), "kayit");
      if (r.ok) {
        onDuzeldi(r.data, urun);
        return;
      }
      setHata(denemeHatasi(yanitsizDuzeltme(r.error, dil) ?? hataMetni(r.error, dil)));
      if (!("kesin" in r && r.kesin)) return;
      kimlik.current = null;
      const [y, k] = await Promise.all([onizle(urun.id), kaynakUrunId === null ? null : eylemSonucu(() => magazaDuzeltmeKaynagi(belgeId, kaynakUrunId), "oku")]);
      setOnizleme("onizleme" in y ? y.onizleme : null);
      if (k?.ok) setKaynak(k.data);
    });
  };
  const baskaUrun = () => {
    clearTimeout(tazeleme.current);
    istek.current++;
    urunSec(null);
    setOnizleme(null);
    setAraniyor(false);
    setHata(null);
    icerik.current?.querySelector<HTMLInputElement>("[data-barkod-kutusu]")?.focus({ preventScroll: true });
  };
  const hedef = onizleme?.urun ?? secilen;

  useBarkodOkuyucu({ etkin: okuyucu, onOkut: (o) => void ara(o.kod), onHata: (h) => void ara(h.kod), almaz: () => yaziliyor, tekrarSustur: false });

  return (
    <Dialog
      open
      onClose={() => !yaziliyor && onKapat()}
      title={kaynakUrunId === null ? m.dugme : m.urun.baslik}
      description={kaynakUrunId === null ? m.aciklama : m.urun.aciklama}
      closeLabel={m.kapat}
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onKapat} disabled={yaziliyor}>
            {m.vazgec}
          </Button>
          <Button variant="primary" size="lg" onClick={onayla} disabled={!onizleme || yaziliyor} data-barkod-duzelt-onay="">
            {yaziliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
            {yaziliyor ? m.yaziliyor : kaynakUrunId === null ? m.onayla : m.urun.onayla}
          </Button>
        </>
      }
    >
      <div ref={icerik} lang={dil} className="flex flex-col gap-4" data-barkod-duzelt={"kod" in konu ? konu.kod : `u${konu.urunId}`}>
        {"kod" in konu ? (
          <p className="rounded-card bg-sunken px-4 py-3 text-sm font-medium text-ink [overflow-wrap:anywhere]">{m.okutulanKod(konu.kod)}</p>
        ) : (
          <YanlisUrun dil={dil} ad={konuAdi} kaynak={kaynak} adet={adet} bolumId={bolumId} bolumSor={!!kaynak?.bolumler.length && kismi(adet)} kilitli={yaziliyor} onDegis={degistir} />
        )}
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
            kameraYeri={konununYeri("kod" in secim ? secim : "hata" in secim || kaynakUrunId === null ? konu : { urunId: kaynakUrunId, ...(secim.adet === undefined ? {} : { adet: secim.adet }), ...(secim.bolumId === undefined ? {} : { bolumId: secim.bolumId }) })}
            ad={m.okutEtiket}
          />
        </div>
        {hedef ? null : (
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
              <span data-barkod-duzelt-hata="">
                <KodluSatir metin={hata} />
              </span>
            </Uyari>
          ) : null}
          {hata && kaynakUrunId !== null && !kaynak && !hedef ? (
            <Button variant="secondary" size="lg" className="self-start" onClick={() => void kaynagiSor()} data-barkod-duzelt-yeniden="">
              {m.urun.yeniden}
            </Button>
          ) : null}
          {hedef ? (
            <div ref={kart} className="flex scroll-mb-4 flex-col items-start gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line" {...(onizleme ? { "data-barkod-duzelt-onizleme": hedef.id } : {})}>
              {onizleme?.kaynak ? (
                <p className="text-base font-semibold text-ink tabular-nums" data-barkod-duzelt-sonuc="">
                  {m.urun.sonuc(onizleme.adet, onizleme.kaynak, onizleme)}
                </p>
              ) : null}
              {kaynakUrunId === null ? null : (
                <p className="text-sm text-ink-soft [overflow-wrap:anywhere]">
                  {m.urun.bu([kaynak?.urun.ad ?? konuAdi, kaynak?.urun.nitelik].filter(Boolean).join(" · "))}
                  <span className="block">{m.urun.oburu}</span>
                </p>
              )}
              <UrunYazisi u={hedef} dil={dil} />
              {onizleme && !onizleme.kaynak ? (
                <p className="text-base font-semibold text-ink tabular-nums" data-barkod-duzelt-sonuc="">
                  {m.sonuc(onizleme.adet, onizleme.once, onizleme.sonra)}
                </p>
              ) : null}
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
                      onClick={() => void sor((guncelMi) => sec(u, guncelMi))}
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

/** Yanlış okutulan ürün, kaç adedinin geçeceği ve bir kısmı geçecekse hangi bölümden olduğu */
function YanlisUrun({
  dil,
  ad,
  kaynak,
  adet,
  bolumId,
  bolumSor,
  kilitli,
  onDegis,
}: {
  dil: SubeDili;
  ad: string;
  kaynak: DuzeltmeKaynagi | null;
  adet: string | null;
  bolumId: number | null | undefined;
  bolumSor: boolean;
  kilitli: boolean;
  onDegis: (adet: string | null, bolumId: number | null | undefined) => void;
}) {
  const m = barkodDuzeltmeMetinleri(dil).urun;
  const bolumAdi = (b: DuzeltmeKaynagi["bolumler"][number]) => b.ad ?? depoBolumuMetinleri(dil).bolumsuz;
  return (
    <div className="flex flex-col gap-3 rounded-card bg-sunken px-4 py-3">
      <div>
        <p className="text-[13px] font-medium text-ink-soft">{m.okutulan}</p>
        {kaynak ? <UrunYazisi u={kaynak.urun} dil={dil} /> : <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{ad}</p>}
      </div>
      {kaynak ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="barkod-duzelt-adet" className="text-[13px] font-medium text-ink-soft">
            {m.adet}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="barkod-duzelt-adet"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              disabled={kilitli || !kaynak.gecebilir}
              value={adet ?? String(kaynak.gecebilir)}
              onChange={(e) => onDegis(e.target.value, bolumId)}
              aria-describedby="barkod-duzelt-adet-ipucu"
              className={cn(fieldControl, "h-12 w-28 bg-surface tabular-nums")}
            />
            <Button variant="secondary" size="lg" className="h-12" disabled={kilitli || adet === null} onClick={() => onDegis(null, bolumId)} data-barkod-duzelt-hepsi="">
              {m.hepsi}
            </Button>
          </div>
          <p id="barkod-duzelt-adet-ipucu" className="text-xs text-ink-mute tabular-nums">
            {kaynak.gecebilir < kaynak.adet ? m.gecebilir(kaynak.adet, kaynak.gecebilir) : m.belgede(kaynak.adet)}
          </p>
        </div>
      ) : null}
      {kaynak && bolumSor ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="barkod-duzelt-bolum" className="text-[13px] font-medium text-ink-soft">
            {m.bolum}
          </label>
          <select
            id="barkod-duzelt-bolum"
            disabled={kilitli}
            value={kaynak.bolumler.some((b) => b.id === bolumId) ? String(bolumId) : ""}
            onChange={(e) => onDegis(adet, e.target.value === "null" ? null : Number(e.target.value))}
            className={cn(fieldControl, "h-12 bg-surface")}
          >
            <option value="" disabled>
              {m.bolumSecin}
            </option>
            {kaynak.bolumler.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.adet === null ? bolumAdi(b) : m.bolumAdedi(bolumAdi(b), b.adet)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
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
