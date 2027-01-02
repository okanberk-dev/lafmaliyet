"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, NumberInput } from "@/components/ui/form";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { parseNumberTR } from "@/lib/calc/expr";
import { money } from "@/lib/format";
import { buyukDegisim, hepsiEtiketi, type MenuKalemi } from "@/lib/menu/menu-sayfasi";
import { effectiveFromText } from "@/lib/prices/branch";
import { fromMinor, toMinor } from "@/lib/site-menu/slot";
import { setMenuItemPrice } from "@/server/actions/menu-sayfasi";

import { productHref } from "../urunler/logic";
import { priceText } from "../urunler/price-text";

/** "150 ₺ / 170 ₺"; tek boyda yalnız M (kuruştan) */
export const ciftMetni = (p: { priceMinor: number; priceMinorL: number }) => `${money(fromMinor(p.priceMinor))}${p.priceMinorL > 0 ? ` / ${money(fromMinor(p.priceMinorL))}` : ""}`;

const HATA = "Fiyat 0'dan büyük olmalı";

/**
 * Menüdeki kalemin fiyatı: M ve (iki boyluysa) L, "Hemen" geçerli. Kalem başka şubede de satılıyorsa önce sorulur: yalnız bu
 * şube mi, hepsi mi. Yalnız yazılan boy gönderilir. Kural ve yazım sunucuda (Uzaktan'ın fiyat çekirdeği:
 * src/server/menu/menu-fiyati.ts); planlı (ileri tarihli) fiyat Fiyatlar › Şube fiyatı'nda
 */
export function FiyatPenceresi({ kalem, sube, onClose }: { kalem: MenuKalemi; sube: { id: string; ad: string }; onClose: () => void }) {
  const { fiyat, digerleri } = kalem;
  const ikiBoy = (fiyat?.priceMinorL ?? kalem.priceMinorL) > 0;
  // null: alana dokunulmadı (şimdiki fiyat gösterilir, gönderilmez)
  const [m, setM] = useState<string | null>(null);
  const [l, setL] = useState<string | null>(null);
  const [kapsam, setKapsam] = useState<"yalniz" | "hepsi">("yalniz");
  const [onay, setOnay] = useState(false);
  const [pending, start] = useActionTransition();

  const deger = (yazi: string | null) => (yazi === null ? null : parseNumberTR(yazi));
  const [mDeger, lDeger] = [deger(m), ikiBoy ? deger(l) : null];
  const mHata = m !== null && !(mDeger !== null && mDeger > 0) ? HATA : null;
  const lHata = ikiBoy && l !== null && !(lDeger !== null && lDeger > 0) ? HATA : null;
  // Yalnız değişen boy gider; "hepsi"nde öbür şubenin fiyatı farklıysa yazılan değer bu şubede aynı kalsa da gider
  const hepsi = kapsam === "hepsi" && digerleri.length > 0;
  const farkli = (v: number | null, alan: "priceMinor" | "priceMinorL") =>
    v !== null && v > 0 && fiyat !== null && (toMinor(v) !== fiyat[alan] || (hepsi && digerleri.some((d) => toMinor(v) !== d[alan])));
  const set = { ...(farkli(mDeger, "priceMinor") ? { M: mDeger! } : {}), ...(farkli(lDeger, "priceMinorL") ? { L: lDeger! } : {}) };
  const bos = set.M === undefined && set.L === undefined;
  const oburAdlar = digerleri.map((d) => d.ad).join(", ");
  // Bugünküne göre çok büyük değişim ikinci bir basış ister; fiyat ya da şube seçimi değişince yeniden sorulur
  const buyuk = fiyat
    ? buyukDegisim(
        [fiyat, ...(hepsi ? digerleri : [])].flatMap((s) => [
          ...(set.M === undefined ? [] : [{ eski: s.priceMinor, yeni: toMinor(set.M) }]),
          ...(set.L === undefined ? [] : [{ eski: s.priceMinorL, yeni: toMinor(set.L) }]),
        ]),
      )
    : null;
  const sor = onay && buyuk !== null;
  const degistir = <T,>(yaz: (v: T) => void) => (v: T) => {
    setOnay(false);
    yaz(v);
  };
  const planli = [...(fiyat?.bekleyen.length ? [{ ad: "", b: fiyat.bekleyen[0]! }] : []), ...(hepsi ? digerleri.flatMap((d) => (d.bekleyen.length ? [{ ad: `${d.ad}: `, b: d.bekleyen[0]! }] : [])) : [])];

  function kaydet() {
    if (pending || !fiyat || mHata || lHata || bos) return;
    if (buyuk && !onay) return setOnay(true);
    start(async () => {
      const res = await setMenuItemPrice({
        branchId: sube.id,
        saleItemId: kalem.saleItemId,
        set,
        kapsam: hepsi ? "hepsi" : "yalniz",
        surum: fiyat.surum,
        digerleri: digerleri.map((d) => ({ branchId: d.id, surum: d.surum })),
      });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.degisti) toast.success(`${kalem.ad}: fiyat değişti`, { description: res.data.mesaj });
      else toast.info(`${kalem.ad}: fiyat zaten bu`);
      onClose();
    });
  }

  const kapali = fiyat === null ? "Bu ürünün fiyatı buradan değiştirilemiyor." : fiyat.engel;
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={kalem.ad}
      description={`${sube.ad} · şimdi ${ciftMetni(fiyat ?? kalem)}`}
      footer={
        kapali ? (
          <Button variant="secondary" onClick={onClose}>
            Kapat
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button variant={sor ? "danger" : undefined} onClick={kaydet} disabled={pending || !!mHata || !!lHata || bos}>
              {pending ? "Kaydediliyor…" : sor ? "Evet, kaydet" : "Kaydet"}
            </Button>
          </>
        )
      }
    >
      {kapali ? (
        <Notice tone="neutral" size="sm" title="Fiyat buradan değişmiyor" text={kapali} action={<NoticeLink href={productHref(kalem.productId)}>Ürün kartını aç</NoticeLink>} />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            kaydet();
          }}
        >
          <div className={ikiBoy ? "grid grid-cols-2 gap-3" : ""}>
            <Field label={ikiBoy ? "M fiyatı" : "Fiyat"} htmlFor="menu-fiyat-m" error={mHata}>
              <NumberInput id="menu-fiyat-m" data-autofocus="always" value={m ?? priceText(fromMinor(fiyat!.priceMinor))} onFocus={(e) => e.target.select()} onChange={(e) => degistir(setM)(e.target.value)} className="h-11 sm:h-10" />
            </Field>
            {ikiBoy ? (
              <Field label="L fiyatı" htmlFor="menu-fiyat-l" error={lHata}>
                <NumberInput id="menu-fiyat-l" value={l ?? priceText(fromMinor(fiyat!.priceMinorL))} onFocus={(e) => e.target.select()} onChange={(e) => degistir(setL)(e.target.value)} className="h-11 sm:h-10" />
              </Field>
            ) : null}
          </div>
          {digerleri.length ? (
            <div className="space-y-1.5">
              <p className="text-[13px] font-medium text-ink-soft">Nerede değişsin?</p>
              <Segmented
                stretch
                label="Nerede değişsin?"
                value={kapsam}
                onChange={degistir(setKapsam)}
                options={[
                  { value: "yalniz", label: `Yalnız ${sube.ad}` },
                  { value: "hepsi", label: hepsiEtiketi(digerleri.length + 1) },
                ]}
              />
              <p className="text-[13px] leading-5 text-ink-mute">
                {hepsi ? `${oburAdlar} da yazdığınız fiyata geçer.` : `Değişmez: ${digerleri.map((d) => `${d.ad} ${ciftMetni(d)}`).join(", ")}.`}
              </p>
            </div>
          ) : null}
          <div aria-live="polite">
            {sor ? (
              <Notice
                tone="warning"
                size="sm"
                title={`${money(fromMinor(buyuk.eski))} olan fiyat ${money(fromMinor(buyuk.yeni))} oluyor (%${Math.abs(buyuk.yuzde)} ${buyuk.yuzde > 0 ? "artış" : "düşüş"})`}
                text="Doğruysa yeniden basın; yanlışsa fiyatı düzeltin."
              />
            ) : null}
          </div>
          {planli.length ? (
            <Notice
              tone="neutral"
              size="sm"
              title={`Planlı fiyat var: ${planli.map((p) => `${p.ad}${bekleyenMetni(p.b)}`).join(", ")}`}
              text="Yazdığınız fiyat o zamana kadar geçer."
              action={<NoticeLink href="/panel/urunler/fiyatlar">Fiyatlar</NoticeLink>}
            />
          ) : null}
          <p className="text-[13px] leading-5 text-ink-mute">
            {kalem.bagli ? "Hemen geçerli olur: önce laffogato.net'e yazılır, uygulama, web ve kasa oradan alır. Gün kapalıysa kasa gün açılınca alır." : "Hemen geçerli olur; kasa gün açıkken birkaç dakika içinde alır, kapalıysa gün açılınca."}
          </p>
          {/* Enter ile kaydetme: altbilgideki düğme formun dışında */}
          <button type="submit" hidden />
        </form>
      )}
    </Dialog>
  );
}

/** "3 Ocak 05:00'ten 210 ₺" ya da tabana dönüş */
export function bekleyenMetni(b: { effectiveFrom: string; priceMinor: number | null; priceMinorL: number }): string {
  return `${effectiveFromText(b.effectiveFrom)} ${b.priceMinor === null ? "taban fiyat" : ciftMetni({ priceMinor: b.priceMinor, priceMinorL: b.priceMinorL })}`;
}
