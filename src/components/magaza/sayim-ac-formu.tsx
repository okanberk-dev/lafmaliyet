"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { KategoriDugumu } from "@/lib/perakende/sayim-sozluk";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaSayimiAc } from "@/server/actions/magaza-sayim";

import { Uyari } from "./sayim-bitir";

/*
 * Sayım aç formu (KP-48a): tam ya da kategori; kategori sayımında kategori ağacından en az bir yol (üst seviye seçilirse altı da kapsamda,
 * altları ayrıca işaretlenmez). Açılış sayımı yalnız sunucu izin verdiyse görünür. Sayılan yer (`depolar`: sunucunun
 * depoSecenekleri'si; boşsa seçim HİÇ çizilmez): ilk seçenek Mağaza; açılış sayımı işaretliyken Mağaza'ya kilitlenir. Mağazada
 * uygulanmış sayım yokken (`acilisBekleniyor`) açılış sayımı olmayan sayımda uyarı: onaylanınca açılış sayımı ve dosyadan
 * yükleme kapanır. Metinler şubenin dilinde
 */
export function SayimAcFormu({
  sube,
  dil,
  kategoriler,
  acilisSecilebilir,
  acilisBekleniyor = false,
  depolar = [],
}: {
  sube: string;
  dil: SubeDili;
  kategoriler: KategoriDugumu[];
  acilisSecilebilir: boolean;
  acilisBekleniyor?: boolean;
  depolar?: readonly { id: number; ad: string }[];
}) {
  const m = sayimMetinleri(dil);
  const router = useRouter();
  const [kapsam, setKapsam] = useState<"tam" | "bolum">("tam");
  const [secili, setSecili] = useState<Set<string>>(new Set());
  const [acilis, setAcilis] = useState(false);
  const [yer, setYer] = useState("");
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const ustSecili = (yol: string) => [...secili].some((s) => yol !== s && yol.startsWith(`${s} > `));
  const degistir = (yol: string) =>
    setSecili((eski) => {
      const yeni = new Set([...eski].filter((s) => !s.startsWith(`${yol} > `)));
      if (yeni.has(yol)) yeni.delete(yol);
      else yeni.add(yol);
      return yeni;
    });

  const gonder = () => {
    setHata(null);
    if (kapsam === "bolum" && !secili.size) {
      setHata(m.kategoriSecin);
      return;
    }
    basla(async () => {
      try {
        const acilisMi = kapsam === "tam" && acilisSecilebilir && acilis;
        // Yer yalnız seçilmiş bir depoyken gider (deposuz sayım bugünküyle aynı); açılış sayımı yalnız Mağaza'da
        const depo = depolar.length && yer !== "" && !acilisMi ? { depo: Number(yer) } : {};
        const r = await magazaSayimiAc(sube, kapsam === "bolum" ? { kapsam, kategoriler: [...secili], ...depo } : { kapsam, acilis: acilisSecilebilir && acilis, ...depo });
        if (r.ok) router.push(`${MAGAZA_SAYIM_YOLU}/${r.id}`);
        else if (r.kod === "acik_sayim_var" && r.acikId) router.push(`${MAGAZA_SAYIM_YOLU}/${r.acikId}`);
        else if (r.depo) setHata(icDepoMetinleri(dil).hata[r.depo]);
        else setHata(m.acmaHatasi[r.kod] ?? m.acmaHatasi.genel);
      } catch {
        // Bağlantı yok ya da sunucu yanıt vermedi: metin şubenin dilinde (genel bildirim Türkçe olurdu)
        setHata(m.acmaHatasi.genel);
      }
    });
  };

  const secenek = (deger: "tam" | "bolum", ad: string, aciklama: string) => (
    <label
      className={cn(
        "flex min-h-14 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2",
      )}
    >
      <input type="radio" name="kapsam" value={deger} checked={kapsam === deger} onChange={() => setKapsam(deger)} className="mt-1 size-5 accent-[var(--color-accent)]" />
      <span className="min-w-0">
        <span className="block font-medium text-ink">{ad}</span>
        <span className="block text-sm text-ink-mute">{aciklama}</span>
      </span>
    </label>
  );

  return (
    <form
      className="flex max-w-xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        gonder();
      }}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-ink">{m.kapsamSoru}</legend>
        {secenek("tam", m.tam, m.tamAciklama)}
        {secenek("bolum", m.bolum, m.bolumAciklama)}
      </fieldset>
      {kapsam === "bolum" ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-2 text-sm font-medium text-ink">{m.kategoriler}</legend>
          {kategoriler.length === 0 ? (
            <p className="text-sm text-ink-mute">{m.kategoriYok}</p>
          ) : (
            <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-card bg-surface p-1 ring-1 ring-line" data-kategori-agaci="">
              {kategoriler.map((k) => {
                const kapsanan = ustSecili(k.yol);
                return (
                  <li key={k.yol}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 hover:bg-sunken" style={{ paddingInlineStart: `${12 + k.derinlik * 20}px` }}>
                      <input type="checkbox" checked={kapsanan || secili.has(k.yol)} disabled={kapsanan} onChange={() => degistir(k.yol)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{k.ad}</span>
                      <span className="shrink-0 text-xs text-ink-mute tabular-nums">{m.urunSayisi(k.urun)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>
      ) : acilisSecilebilir ? (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line">
          <input type="checkbox" checked={acilis} onChange={(e) => setAcilis(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]" />
          <span className="min-w-0">
            <span className="block font-medium text-ink">{m.acilis}</span>
            <span className="block text-sm text-ink-mute">{m.acilisAciklama}</span>
          </span>
        </label>
      ) : null}
      {acilisBekleniyor && !(kapsam === "tam" && acilisSecilebilir && acilis) ? (
        <Uyari ton="warn">
          {m.acilisDegil.uyari} {acilisSecilebilir ? m.acilisDegil.isaretle : m.acilisDegil.yetkiliAcar}
        </Uyari>
      ) : null}
      {depolar.length ? (
        <div className="flex flex-col gap-1" data-barkod-yok="">
          <label htmlFor="sayim-yer" className="text-[13px] font-medium text-ink-soft">
            {m.sayilanYer}
          </label>
          <select
            id="sayim-yer"
            value={kapsam === "tam" && acilis ? "" : yer}
            disabled={kapsam === "tam" && acilis}
            onChange={(e) => setYer(e.target.value)}
            className={cn(fieldControl, "h-11")}
            data-yer-secimi="sayim-yer"
          >
            <option value="">{m.magaza}</option>
            {depolar.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.ad}
              </option>
            ))}
          </select>
          {kapsam === "tam" && acilis ? <p className="text-sm text-ink-mute">{m.acilisMagazada}</p> : null}
        </div>
      ) : null}
      {hata ? (
        <p role="alert" className="text-sm text-bad">
          {hata}
        </p>
      ) : null}
      <div>
        <Button type="submit" size="lg" disabled={bekliyor || (kapsam === "bolum" && kategoriler.length === 0)}>
          {bekliyor ? m.aciliyor : m.ac}
        </Button>
      </div>
    </form>
  );
}
