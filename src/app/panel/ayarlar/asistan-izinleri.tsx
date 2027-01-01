"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { sendToAssistant } from "@/components/panel/assistant/assistant-inbox";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox, Field, NumberInput, Select } from "@/components/ui/form";
import { izinMesajlari } from "@/lib/assistant/izin-mesajlari";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import type { IzinDuragi, StandingDurum, StandingTool } from "@/lib/assistant/kalici-izin";
import { ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { kaliciIzinKartiniAc, kaliciIzinVer, kaliciIzniKapat } from "@/server/actions/asistan-izinleri";
import { cn } from "@/lib/utils";
import type { StandingView } from "@/server/kalici-izin-kayit";

import { izinKartMetin } from "./asistan-izinleri-metin";
import { SECTION_SCROLL_MARGIN } from "./sections";

/** Formun seçenekleri; kuralların sayıları sunucudan gelir (src/lib/assistant/kalici-izin.ts istemciye inmez) */
export interface IzinSecenekleri {
  isler: { tool: StandingTool; sube: boolean; para: boolean }[];
  subeler: { id: string; name: string }[];
  urunler: { kalem: string; urun: string }[];
  /** Haftanın günleri, pazartesiden (kısa) */
  gunler: readonly string[];
  sureler: readonly number[];
  enCokKayit: number;
  enCokIzin: number;
  enCokGun: number;
  /** Para sınırının simgesi (₺) */
  simge: string;
}

const RUN_TONE: Record<StandingDurum, Tone> = {
  yapildi: "green",
  onaylandi: "green",
  kart: "amber",
  "degisiklik-yok": "gray",
  vazgecildi: "gray",
  doldu: "gray",
  geriAlindi: "gray",
  yapilamadi: "red",
  belirsiz: "red",
  kapandi: "gray",
};

/** İş ve hangisi: "Ürünü Tükendi yap · Latte", "Haftanın vardiyasını … · Tuzla" */
const izinAdi = (r: StandingView) => [r.label, r.konu].filter(Boolean).join(" · ");

/** Dokunma hedefi en az 44 px */
const BTN = "min-h-11";
const ALAN = "h-11";

/**
 * Ayarlar › Asistan'daki kalıcı izinler (docs/ASISTAN-ISLEMLER.md § 1.24): açık ve kapanan izinler, son çalışmaları (Kartı aç
 * kartı sohbete getirir; Onayla ve Geri al kartın düğmeleridir), kapatma ve yeni izin formu. Yalnız asıl yöneticide çizilir;
 * kapıyı sunucu ayrıca denetler. `izinler` null ise liste okunamamıştır; `durak` izinlerin neden çalışmadığı (null: çalışır).
 * Zilin satırı bölümün kendi kimliğine iner (#asistan-izinleri; section-card.tsx)
 */
export function AsistanIzinleri({ izinler, secenekler, durak }: { izinler: StandingView[] | null; secenekler: IzinSecenekleri; durak: IzinDuragi | null }) {
  const m = useMetin(izinKartMetin);
  const dil = useDil();
  const [form, setForm] = useState(false);
  const [konu, setKonu] = useState<StandingView | null>(null);
  const [pending, start] = useActionTransition();
  const acikIzinler = izinler?.filter((r) => r.active) ?? [];
  const kapananlar = izinler?.filter((r) => !r.active) ?? [];
  // Acil kapatmada sohbet paneli yoktur: kart açılamaz (ötekilerde açılır)
  const kartla = durak !== "sunucu";
  const dolu = acikIzinler.filter((r) => r.mine).length >= secenekler.enCokIzin;

  const kapat = (r: StandingView) =>
    start(async () => {
      const res = await kaliciIzniKapat(r.id);
      setKonu(null);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.closed ? m.kapatildi : m.zatenKapali);
    });

  const kartiAc = (r: StandingView) =>
    start(async () => {
      const res = await kaliciIzinKartiniAc(r.id);
      if (!res.ok) return void toast.error(res.error);
      sendToAssistant(izinMesajlari(res.data.label, res.data.state, dil));
    });

  return (
    <section id="asistan-izinleri" aria-label={m.baslik} className={cn(SECTION_SCROLL_MARGIN, "space-y-3 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line")} data-component="asistan-izinleri">
      <div className="space-y-1">
        <h3 className="font-medium text-ink">{m.baslik}</h3>
        <p className="text-[13px] leading-5 text-pretty text-ink-mute">{m.aciklama(secenekler.enCokGun, secenekler.enCokKayit)}</p>
      </div>
      {durak ? <p className="text-ink">{m.durak[durak]}</p> : null}
      {izinler === null ? (
        <p className="text-ink">{m.okunamadi}</p>
      ) : (
        <>
          {acikIzinler.length ? (
            <ul className="divide-y divide-line">
              {acikIzinler.map((r) => (
                <IzinSatiri key={r.id} r={r} pending={pending} onKart={kartla ? () => kartiAc(r) : undefined} onKapat={() => setKonu(r)} />
              ))}
            </ul>
          ) : (
            <p className="text-ink">{m.yok}</p>
          )}
          {form ? (
            <YeniIzin secenekler={secenekler} onDone={() => setForm(false)} />
          ) : !durak && !dolu ? (
            <Button variant="secondary" size="sm" className={BTN} onClick={() => setForm(true)}>
              <Plus aria-hidden="true" />
              {m.yeni}
            </Button>
          ) : null}
          {dolu ? <p className="text-[13px] text-ink-mute">{m.dolu(secenekler.enCokIzin)}</p> : null}
          {kapananlar.length ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-[13px] font-medium text-ink">{m.kapananlar(kapananlar.length)}</summary>
              <ul className="divide-y divide-line">
                {kapananlar.map((r) => (
                  <IzinSatiri key={r.id} r={r} pending={pending} onKart={kartla ? () => kartiAc(r) : undefined} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
      <ConfirmDialog
        open={konu !== null}
        onClose={() => setKonu(null)}
        onConfirm={() => konu && kapat(konu)}
        pending={pending}
        title={m.onay.baslik}
        description={
          konu ? (
            <span className="block space-y-2">
              <span className="block font-medium wrap-anywhere text-ink">{izinAdi(konu)}</span>
              <span className="block wrap-anywhere">{konu.text}</span>
              <span className="block">{m.onay.metin}</span>
            </span>
          ) : null
        }
        confirmLabel={m.satir.kapat}
      />
    </section>
  );
}

function IzinSatiri({ r, pending, onKart, onKapat }: { r: StandingView; pending: boolean; onKart?: () => void; onKapat?: () => void }) {
  const m = useMetin(izinKartMetin).satir;
  const durum = useMetin(izinMetin).durum;
  const kart = r.mine && r.lastRun?.card ? onKart : undefined;
  const ayrinti = [r.days, m.kayit(r.maxRecords), r.money ? m.para(r.money) : null, r.closed ? null : m.bitis(r.expires), r.mine ? null : m.veren(r.owner)].filter(Boolean).join(" · ");
  return (
    <li className="space-y-1.5 py-3">
      <p className="font-medium wrap-anywhere text-ink">
        {r.label}
        {r.branch ? <span className="text-ink-mute"> · {r.branch}</span> : null}
      </p>
      <p className="text-[13px] leading-5 wrap-anywhere text-ink-mute">{r.text}</p>
      <p className="text-[13px] leading-5 text-ink-mute">{ayrinti}</p>
      {/* Kendiliğinden kapanan iznin nedeni son çalışmasında da yazar: bir kez */}
      {r.closed && r.lastRun?.status !== "kapandi" ? <p className={cn("text-[13px] leading-5", r.active ? "text-ink" : "text-ink-mute")}>{m.kapandi(r.closed.neden, r.closed.gun)}</p> : null}
      {r.lastRun ? (
        <div className="space-y-1 text-[13px]">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={RUN_TONE[r.lastRun.status]} dot>
              {durum[r.lastRun.status]}
            </Badge>
            <span className="tabular text-ink-mute">{r.lastRun.when}</span>
          </p>
          <p className="leading-5 wrap-anywhere text-ink">{r.lastRun.text}</p>
        </div>
      ) : r.active && !r.closed ? (
        <p className="text-[13px] text-ink-mute">{m.calismadi}</p>
      ) : null}
      {kart || onKapat ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {kart ? (
            <Button variant="secondary" size="sm" className={BTN} disabled={pending} onClick={kart} aria-label={m.kartiAcEtiketi(izinAdi(r))}>
              {m.kartiAc}
            </Button>
          ) : null}
          {onKapat ? (
            <Button variant="ghost" size="sm" className={BTN} disabled={pending} onClick={onKapat} aria-label={m.kapatEtiketi(izinAdi(r))}>
              {m.kapat}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function YeniIzin({ secenekler, onDone }: { secenekler: IzinSecenekleri; onDone: () => void }) {
  const { isler, subeler, urunler, gunler: gunAdlari, sureler, enCokKayit, simge } = secenekler;
  const m = useMetin(izinKartMetin).form;
  const is = useMetin(izinMetin).is;
  const dil = useDil();
  const { tutarOku } = ortakBicim(dil);
  const [pending, start] = useActionTransition();
  const [tool, setTool] = useState<StandingTool>(isler[0].tool);
  const [hedef, setHedef] = useState<"gelecek_hafta" | "bu_hafta">("gelecek_hafta");
  const [kalem, setKalem] = useState("");
  const [sube, setSube] = useState(subeler.length === 1 ? subeler[0].id : "");
  const [gunler, setGunler] = useState<number[]>([]);
  const [kayit, setKayit] = useState("20");
  const [para, setPara] = useState("0");
  const [sure, setSure] = useState(30);
  useYazimDili(dil, (yazildigi) => setPara((yazi) => taslakSayisi(yazi, yazildigi, dil)));
  const secili = isler.find((x) => x.tool === tool) ?? isler[0];
  const eksik = secili.sube ? !subeler.length : !urunler.length;

  const ver = () =>
    start(
      async () => {
        const res = await kaliciIzinVer({
          tool,
          template: secili.sube ? { hedef } : { kalem, urun: urunler.find((u) => u.kalem === kalem)?.urun ?? "" },
          branch: secili.sube ? sube : null,
          weekdays: gunler,
          // Menü işi tek kayıttır; para etkisi olmayan işte sınır sorulmaz
          maxRecords: secili.sube ? Number(kayit.trim()) : 1,
          maxMoney: secili.para ? sayiYa(tutarOku(para)) : 0,
          days: sure,
        });
        if (!res.ok) return void toast.error(res.error);
        toast.success(m.verildi, { description: m.verildiNotu });
        onDone();
      },
      { maybeSaved: true },
    );

  return (
    <form
      className="space-y-4 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        ver();
      }}
    >
      <Field label={m.is} htmlFor="izin-is">
        <Select id="izin-is" className={ALAN} value={tool} onChange={(e) => setTool(e.target.value as StandingTool)}>
          {isler.map((x) => (
            <option key={x.tool} value={x.tool}>
              {is[x.tool]}
            </option>
          ))}
        </Select>
      </Field>
      {eksik ? <p className="text-ink">{secili.sube ? m.subeYok : m.urunYok}</p> : null}
      {secili.sube ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={m.hafta} htmlFor="izin-hafta" hint={m.haftaNotu}>
            <Select id="izin-hafta" className={ALAN} value={hedef} onChange={(e) => setHedef(e.target.value === "bu_hafta" ? "bu_hafta" : "gelecek_hafta")}>
              <option value="gelecek_hafta">{m.haftalar.gelecek_hafta}</option>
              <option value="bu_hafta">{m.haftalar.bu_hafta}</option>
            </Select>
          </Field>
          <Field label={m.sube} htmlFor="izin-sube">
            <Select id="izin-sube" className={ALAN} value={sube} onChange={(e) => setSube(e.target.value)} required>
              {subeler.length === 1 ? null : <option value="">–</option>}
              {subeler.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : (
        <Field label={m.urun} htmlFor="izin-urun" hint={tool === "urun_satisa_ac" ? m.urunNotu.urun_satisa_ac : m.urunNotu.urun_tukendi_yap}>
          <Select id="izin-urun" className={ALAN} value={kalem} onChange={(e) => setKalem(e.target.value)} required>
            <option value="">{m.urunSec}</option>
            {urunler.map((u) => (
              <option key={u.kalem} value={u.kalem}>
                {u.urun}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <fieldset>
        <legend className="text-[13px] font-medium text-ink">{m.gunler}</legend>
        <div className="flex flex-wrap gap-x-4">
          {gunAdlari.map((g, i) => (
            <Checkbox key={g} className={BTN} label={g} checked={gunler.includes(i + 1)} onChange={(e) => setGunler((o) => (e.target.checked ? [...o, i + 1] : o.filter((x) => x !== i + 1)))} />
          ))}
        </div>
        <p className="text-[13px] text-ink-mute">{m.gunNotu}</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        {secili.sube ? (
          <Field label={m.kayit} htmlFor="izin-kayit" hint={m.kayitNotu(enCokKayit)}>
            <NumberInput id="izin-kayit" className={ALAN} inputMode="numeric" value={kayit} onChange={(e) => setKayit(e.target.value)} />
          </Field>
        ) : null}
        {secili.para ? (
          <Field label={m.para(simge)} htmlFor="izin-para" hint={m.paraNotu}>
            <NumberInput id="izin-para" className={ALAN} value={para} onChange={(e) => setPara(e.target.value)} />
          </Field>
        ) : null}
        <Field label={m.sure} htmlFor="izin-sure" hint={m.sureNotu}>
          <Select id="izin-sure" className={ALAN} value={String(sure)} onChange={(e) => setSure(Number(e.target.value))}>
            {sureler.map((n) => (
              <option key={n} value={n}>
                {m.sureGun(n)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={BTN} disabled={pending || eksik}>
          {m.ver}
        </Button>
        <Button variant="secondary" className={BTN} disabled={pending} onClick={onDone}>
          {m.vazgec}
        </Button>
      </div>
    </form>
  );
}
