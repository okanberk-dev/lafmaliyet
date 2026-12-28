"use client";

import { Loader2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fieldControl, Select } from "@/components/ui/form";
import { RAF_EN_COK, rafAnahtari } from "@/lib/perakende/raf-yeri";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { BOLUM_EN_COK } from "@/lib/perakende/stok-belgesi";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaSayimRafNotlari, magazaSayimRafNotunuDegistir } from "@/server/actions/magaza-urun";
import type { SayimRafNotlari } from "@/server/perakende/raf-notlari";

import { useHataMetni } from "./hata-metni";
import { RafNotuListesi } from "./raf-notu-listesi";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Uygulanmış sayımda "Yanlış raf notunu değiştir" (docs/MAGAZA-STOK.md › Raf notları; yalnız yetkili): yazılmış raflardan biri
 * seçilir, o raftaki ürünler hepsi işaretli gelir, doğru raf yazılır. Miktar yoktur; kural sunucuda (raf-notlari.ts). Pencere
 * açıkken okutulan barkod kutuya yazılmaz, Enter kaydetmez.
 */

const yok = () => {};

export function SayimRafNotu({ belgeId, dil, okuyucu }: { belgeId: number; dil: SubeDili; okuyucu: boolean }) {
  const m = sayimMetinleri(dil).rafNotu;
  const um = urunMetinleri(dil);
  const router = useRouter();
  const hataMetni = useHataMetni();
  const [acik, setAcik] = useState(false);
  const [veri, setVeri] = useState<SayimRafNotlari | null>(null);
  const [eski, setEski] = useState("");
  const [yeni, setYeni] = useState("");
  const [secili, setSecili] = useState<ReadonlySet<number>>(new Set());
  const [hata, setHata] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  useBarkodOkuyucu({ etkin: okuyucu && acik, onOkut: yok, ses: false, titresim: false });

  /** Raf başına ürünler */
  const raftakiler = useMemo(() => {
    const l = new Map((veri?.raflar ?? []).map((raf) => [raf, [] as SayimRafNotlari["urunler"]]));
    const adlar = new Map([...l.keys()].map((raf) => [rafAnahtari(raf), raf]));
    for (const x of veri?.urunler ?? []) for (const raf of new Set(x.raflar.map((y) => adlar.get(rafAnahtari(y))))) if (raf !== undefined) l.get(raf)!.push(x);
    return l;
  }, [veri]);

  const sec = (raf: string) => {
    setHata(null);
    setEski(raf);
    setSecili(new Set((raftakiler.get(raf) ?? []).map((x) => x.urunId)));
  };
  const ac = () => {
    setAcik(true);
    setVeri(null);
    setEski("");
    setYeni("");
    setSecili(new Set());
    setHata(null);
    setBilgi(null);
    basla(async () => {
      try {
        const r = await magazaSayimRafNotlari(belgeId);
        if (r.ok) setVeri({ raflar: r.raflar, urunler: r.urunler });
        else setHata(hataMetni(r.metin, dil));
      } catch {
        setHata(genelMetin(dil));
      }
    });
  };
  const degistir = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => magazaSayimRafNotunuDegistir(belgeId, { eski, yeni, urunIds: [...secili] }), "kayit");
      if (!r.ok) return setHata(denemeHatasi(hataMetni("metin" in r ? r.metin : r.error, dil)));
      setBilgi(m.degisti(r.urun));
      setAcik(false);
      router.refresh();
    });
  };

  return (
    <>
      <div>
        <Button variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" onClick={ac} data-raf-notunu-degistir="">
          <MapPin size={16} aria-hidden="true" />
          {m.baslik}
        </Button>
      </div>
      {bilgi ? (
        <p role="status" className="text-sm text-ink" data-raf-notu-bilgisi="">
          {bilgi}
        </p>
      ) : null}
      {acik ? (
        <Dialog
          open
          onClose={() => !bekliyor && setAcik(false)}
          title={m.baslik}
          description={m.ipucu}
          footer={
            <>
              <Button variant="neutral" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
                {um.vazgec}
              </Button>
              <Button size="lg" onClick={degistir} disabled={bekliyor || !eski || !yeni.trim() || secili.size === 0} data-raf-notu-onay="">
                {m.degistir}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4 pb-2" lang={dil}>
            {hata ? (
              <Uyari ton="bad" alert>
                <span data-raf-notu-hatasi="">
                  <KodluSatir metin={hata} />
                </span>
              </Uyari>
            ) : null}
            {veri && !veri.raflar.length ? <p className="text-sm text-ink-mute">{m.yok}</p> : null}
            {veri?.raflar.length ? (
              <>
                <div className="grid gap-3 min-[520px]:grid-cols-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor="raf-notu-eski" className="text-[13px] font-medium text-ink-soft">
                      {m.eski}
                    </label>
                    <Select id="raf-notu-eski" className="h-12" value={eski} onChange={(e) => sec(e.target.value)} disabled={bekliyor} data-raf-notu-eski="">
                      <option value="" disabled>
                        {m.sec}
                      </option>
                      {veri.raflar.map((raf) => (
                        <option key={raf} value={raf}>
                          {m.secenek(raf, raftakiler.get(raf)!.length)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor="raf-notu-yeni" className="text-[13px] font-medium text-ink-soft">
                      {m.yeni}
                    </label>
                    <input
                      id="raf-notu-yeni"
                      type="text"
                      value={yeni}
                      maxLength={BOLUM_EN_COK}
                      autoComplete="off"
                      enterKeyHint="done"
                      onChange={(e) => (setYeni(e.target.value), setHata(null))}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        e.currentTarget.blur();
                      }}
                      className={cn(fieldControl, "h-12 w-full")}
                      data-raf-notu-yeni=""
                    />
                  </div>
                </div>
                {eski ? (
                  <RafNotuListesi
                    key={eski}
                    urunler={raftakiler.get(eski) ?? []}
                    secili={secili}
                    onSecim={(s) => (setSecili(s), setHata(null))}
                    dil={dil}
                    not={(x) => (x.raflar.length > RAF_EN_COK ? <span className="text-xs text-ink-mute">{um.rafListesi.fazla(RAF_EN_COK)}</span> : null)}
                  />
                ) : null}
              </>
            ) : null}
            {!veri && !hata ? (
              <p className="flex items-center gap-2 text-sm text-ink-mute" role="status">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                {um.rafListesi.okunuyor}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
