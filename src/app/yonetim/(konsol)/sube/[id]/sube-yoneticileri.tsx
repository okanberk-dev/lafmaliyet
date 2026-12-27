"use client";

import { Store, UserMinus, UserPlus, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import type { AccessInfo } from "@/app/panel/kullanicilar/access";
import { AccessSheet } from "@/app/panel/kullanicilar/access-sheet";
import { erisimMetin } from "@/app/panel/kullanicilar/erisim-metin";
import type { UserRow } from "@/app/panel/kullanicilar/users-client";
import { Durum } from "@/app/yonetim/(konsol)/yoneticiler/yoneticiler-client";
import { yoneticilerMetin } from "@/app/yonetim/(konsol)/yoneticiler/yoneticiler-metin";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Avatar } from "@/components/ui/icon-tile";
import { isStepUpError, type StepUpConfirm } from "@/lib/step-up";
import {
  kapanacakBaglanti,
  kapsamParmakIzi,
  kapsamSecimiOf,
  sinirlamaGovdesi,
  subedenCikarmaGovdesi,
  subesizKalan,
  type KapsamSecimi,
} from "@/lib/yonetici-kapsami";
import { setUserActive } from "@/server/actions/settings";
import { DilAlani } from "@/components/dil/dil-alani";
import { dilMetin } from "@/components/dil/dil-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { subeninYoneticileriMetin } from "@/lib/yonetici-kapsami-metin";
import { subeyeYoneticiDavetEt, subeyiYoneticiyeEkle, yoneticiyiSubedenCikar, yoneticiyiSubeyleSinirla } from "@/server/actions/yonetici-kapsami";
import type { SubeYoneticileri } from "@/server/yonetici-hesaplari";

import { subeYoneticileriMetin } from "./metin";

/*
 * Yönetim konsolu › Şubeler › şube › "Şubenin yöneticileri" (docs/ROLLER.md › Şubelerle sınırlı yönetici): bu şubeyle
 * sınırlı yöneticiler, ekleme (davetle yeni yönetici yalnız bu şubeyi görür; var olan sınırlı yöneticiye bu şube),
 * çıkarma ve bütün şubeleri gören bir yöneticiyi bu şubeyle sınırlama. Her iş kendi parolanızla; sunucu kuralı yeniden
 * denetler (src/server/actions/yonetici-kapsami.ts). Son şube çıkarılmaz: onun yerine erişimi kapatma önerilir.
 * Metinler okuyanın dilinde: M ortak sözler (src/lib/yonetici-kapsami-metin.ts), m bu kartın kendisi (./metin.ts).
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TAP = "h-11 pointer-coarse:h-11";

type Soru =
  | { tur: "davet"; name: string; email: string; dil: Dil | null }
  | { tur: "ekle"; u: UserRow }
  | { tur: "cikar"; u: UserRow }
  /** Son şube: çıkarmak yerine erişimi kapatmak */
  | { tur: "kapat"; u: UserRow }
  | { tur: "sinirla"; u: UserRow };

const secimi = (u: UserRow): KapsamSecimi => kapsamSecimiOf(u.kapsam ?? { tur: "tum" });
const izi = (u: UserRow) => kapsamParmakIzi(secimi(u));

export function SubeninYoneticileri({ sube, v }: { sube: { id: string; name: string; active: boolean; ingilizce?: boolean }; v: SubeYoneticileri }) {
  const dil = useDil();
  const M = useMetin(subeninYoneticileriMetin);
  const m = useMetin(subeYoneticileriMetin);
  const kaydedildi = useMetin(yoneticilerMetin).bildirim.subelerKaydedildi;
  const kendiParolaniz = useMetin(erisimMetin).onay.kendiParolaniz;
  const [davet, setDavet] = useState(false);
  const [varOlan, setVarOlan] = useState(false);
  const [soru, setSoru] = useState<Soru | null>(null);
  const [giris, setGiris] = useState<AccessInfo | null>(null);

  const kapanan = (u: UserRow, sonra: KapsamSecimi) => kapanacakBaglanti(v.bekleyenBaglantilar, secimi(u), sonra, v.kapsamSubeleri);
  const oburleri = (u: UserRow) => (u.kapsam?.tur === "secili" ? u.kapsam.subeler.filter((b) => b.id !== sube.id) : []);
  const kalan = (u: UserRow) => subesizKalan(secimi(u), sube.id, v.kapsamSubeleri);

  function metin(q: Soru): { title: string; govde: string; dugme: string; danger: boolean } {
    switch (q.tur) {
      case "davet":
        return { title: m.soru.davet.baslik(q.name), govde: m.soru.davet.metin(q.name, sube.name), dugme: m.davetEt, danger: false };
      case "ekle":
        return { title: m.soru.ekle.baslik(q.u.name), govde: m.soru.ekle.metin(q.u.name, sube.name), dugme: m.subeyiEkle, danger: false };
      case "cikar":
        return {
          title: m.soru.cikar.baslik(q.u.name),
          govde: subedenCikarmaGovdesi(
            q.u.name,
            sube.name,
            oburleri(q.u).map((b) => b.name),
            kapanan(q.u, kalan(q.u) ?? { tur: "secili", subeler: [] }),
            dil,
          ),
          dugme: m.soru.cikar.dugme,
          danger: false,
        };
      case "kapat":
        return { title: M.SON_BASLIK, govde: M.SON_GOVDE, dugme: M.ERISIMI_KAPAT, danger: true };
      case "sinirla":
        return { title: m.soru.sinirla.baslik, govde: sinirlamaGovdesi(q.u.name, sube.name, kapanan(q.u, { tur: "secili", subeler: [sube.id] }), dil), dugme: M.SINIRLA, danger: true };
    }
  }

  /** Parola hatası pencerede kalır; başka hata pencereyi kapatıp bildirim olur */
  async function onayla(q: Soru, confirm: StepUpConfirm): Promise<string | null> {
    let r: { ok: true } | { ok: false; error: string };
    let tamam: string;
    if (q.tur === "davet") {
      const c = await subeyeYoneticiDavetEt(sube.id, { name: q.name, email: q.email, ...(q.dil ? { locale: q.dil } : {}) }, confirm);
      if (c.ok) setGiris({ ...c.data, reason: "new" });
      r = c;
      tamam = m.eklendi(q.name);
    } else {
      const { u } = q;
      r =
        q.tur === "ekle"
          ? await subeyiYoneticiyeEkle(sube.id, u.id, izi(u), confirm)
          : q.tur === "cikar"
            ? await yoneticiyiSubedenCikar(sube.id, u.id, izi(u), confirm)
            : q.tur === "kapat"
              ? await setUserActive(u.id, false, confirm)
              : await yoneticiyiSubeyleSinirla(sube.id, u.id, izi(u), confirm);
      tamam = q.tur === "kapat" ? m.erisimiKapandi(u.name) : kaydedildi(u.name);
    }
    if (!r.ok && isStepUpError(r.error)) return r.error;
    if (r.ok) {
      toast.success(tamam);
      setDavet(false);
      setVarOlan(false);
    } else toast.error(r.error);
    setSoru(null);
    return null;
  }

  const istek = soru ? metin(soru) : null;
  return (
    <Card id="sube-yoneticileri">
      <CardHeader
        icon={<Users />}
        title={M.BASLIK}
        description={M.ACIKLAMA}
        actions={
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            <Button onClick={() => setDavet(true)} disabled={!sube.active} aria-describedby={sube.active ? undefined : "sy-kapali"} className="max-sm:h-11 max-sm:w-full">
              <UserPlus size={16} /> {M.EKLE}
            </Button>
            <Button variant="secondary" onClick={() => setVarOlan(true)} className="max-sm:h-11 max-sm:w-full">
              <Store size={16} /> {M.VAR_OLAN}
            </Button>
          </div>
        }
        actionsClassName="max-sm:w-full"
      />
      {sube.active ? null : (
        <p id="sy-kapali" className="px-5 pb-3 text-[13px] text-ink-mute">
          {M.KAPALI}
        </p>
      )}
      {v.sinirli.length ? (
        <ul className="flex flex-col gap-2 px-3 pb-3" aria-label={M.BASLIK}>
          {v.sinirli.map((u) => {
            const digerleri = oburleri(u);
            const son = kalan(u) === null;
            return (
              <li key={u.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-panel px-4 py-3.5${u.active ? "" : " opacity-70"}`}>
                <Avatar name={u.name} />
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold break-words text-ink">{u.name}</p>
                  <p className="text-[13px] wrap-anywhere text-ink-mute">{u.email}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <Durum u={u} />
                    <Badge tone="blue" className="max-w-full whitespace-normal">
                      {digerleri.length ? m.buSubeVe(digerleri.map((b) => b.name).join(", ")) : m.yalnizBuSube}
                    </Badge>
                  </p>
                </div>
                {son && !u.active ? (
                  <span className="text-[13px] text-ink-mute">{m.erisimiKapali}</span>
                ) : (
                  <Button variant="secondary" size="sm" className={`${TAP} max-sm:w-full sm:pointer-fine:h-9`} onClick={() => setSoru({ tur: son ? "kapat" : "cikar", u })} aria-label={`${u.name}: ${M.CIKAR}`}>
                    <UserMinus size={15} /> {M.CIKAR}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-5 pb-4 text-sm text-ink-mute">{M.BOS}</p>
      )}
      {v.genel.length ? (
        <div className="border-t border-line px-5 py-3">
          <p className="text-[13px] font-medium text-ink-soft">{m.butunSubeler}</p>
          <ul className="mt-1 flex flex-col">
            {v.genel.map((u) => (
              <li key={u.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
                <span className="min-w-0 text-sm break-words text-ink">
                  {u.name}
                  {u.anaAdmin ? <span className="text-ink-mute"> ({m.asilYonetici})</span> : u.active ? null : <span className="text-ink-mute"> ({m.pasif})</span>}
                </span>
                {u.anaAdmin ? null : (
                  <Button variant="ghost" size="sm" disabled={!sube.active} className={`${TAP} sm:pointer-fine:h-9`} onClick={() => setSoru({ tur: "sinirla", u })} aria-label={`${u.name}: ${M.SINIRLA}`}>
                    {M.SINIRLA}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {davet ? <DavetPenceresi sube={sube} onClose={() => setDavet(false)} onGonder={(name, email, dil) => setSoru({ tur: "davet", name, email, dil })} /> : null}
      {varOlan ? <VarOlanPenceresi adaylar={v.eklenebilir} onClose={() => setVarOlan(false)} onSec={(u) => setSoru({ tur: "ekle", u })} /> : null}
      {giris ? <AccessSheet info={giris} emailConfigured={v.emailConfigured} onClose={() => setGiris(null)} /> : null}
      {soru && istek ? (
        <ConfirmPasswordDialog
          title={istek.title}
          description={`${istek.govde} ${kendiParolaniz}`}
          confirmLabel={istek.dugme}
          danger={istek.danger}
          onClose={() => setSoru(null)}
          onConfirm={(password) => onayla(soru, { password })}
        />
      ) : null}
    </Card>
  );
}

/** Yönetici ekle: ad ve giriş e-postası; hesap davetle açılır ve baştan yalnız bu şubeyle sınırlıdır */
function DavetPenceresi({ sube, onClose, onGonder }: { sube: { name: string; ingilizce?: boolean }; onClose: () => void; onGonder: (name: string, email: string, dil: Dil | null) => void }) {
  const m = useMetin(subeYoneticileriMetin);
  const y = useMetin(yoneticilerMetin);
  const d = useMetin(dilMetin);
  /** Yeni yöneticinin dili (ekranınki değil) */
  const [dil, setDil] = useState<Dil | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [hata, setHata] = useState<{ name?: string; email?: string }>({});
  function gonder(e: FormEvent) {
    e.preventDefault();
    const h: typeof hata = {};
    if (!name.trim()) h.name = m.davet.adYazin;
    if (!EMAIL_RE.test(email.trim())) h.email = y.pencere.epostaYanlis;
    setHata(h);
    if (!h.name && !h.email) onGonder(name.trim(), email.trim().toLowerCase(), dil);
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={m.davet.baslik}
      description={m.davet.aciklama(sube.name)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="max-sm:h-11">
            {m.vazgec}
          </Button>
          <Button type="submit" form="sube-yonetici-davet" className="max-sm:h-11 max-sm:flex-1">
            {m.davetEt}
          </Button>
        </>
      }
    >
      <form id="sube-yonetici-davet" onSubmit={gonder} noValidate className="space-y-4 pb-2">
        <Field label={m.davet.ad} htmlFor="sy-ad" error={hata.name}>
          <Input id="sy-ad" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={80} className={TAP} />
        </Field>
        <Field label={m.davet.eposta} htmlFor="sy-eposta" error={hata.email} hint={hata.email ? undefined : y.ekle.epostaNot}>
          <Input id="sy-eposta" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" className={TAP} />
        </Field>
        <DilAlani deger={dil} onDegis={setDil} not={`${d.konsolNot}${sube.ingilizce ? ` ${d.konsolIngilizce}` : ""}`} />
        <p className="rounded-card bg-panel px-3.5 py-3 text-[13px] leading-5 text-ink-soft">{m.davet.not}</p>
      </form>
    </Dialog>
  );
}

/** Var olan yöneticiye bu şubeyi ekle: yalnız zaten şubelerle sınırlı yöneticiler; uymayan nedeniyle kapalı durur */
function VarOlanPenceresi({ adaylar, onClose, onSec }: { adaylar: SubeYoneticileri["eklenebilir"]; onClose: () => void; onSec: (u: UserRow) => void }) {
  const dil = useDil();
  const M = useMetin(subeninYoneticileriMetin);
  const m = useMetin(subeYoneticileriMetin);
  const [secili, setSecili] = useState<number | null>(null);
  const secilen = adaylar.find((a) => a.u.id === secili && !a.engel)?.u ?? null;
  return (
    <Dialog
      open
      onClose={onClose}
      title={M.VAR_OLAN}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="max-sm:h-11">
            {adaylar.length ? m.vazgec : m.kapat}
          </Button>
          {adaylar.length ? (
            <Button disabled={!secilen} onClick={() => secilen && onSec(secilen)} className="max-sm:h-11 max-sm:flex-1">
              {m.subeyiEkle}
            </Button>
          ) : null}
        </>
      }
    >
      {adaylar.length ? (
        <div role="radiogroup" aria-label={m.yonetici} className="flex flex-col gap-1 pb-2">
          {adaylar.map(({ u, engel }) => (
            <label key={u.id} className={`flex min-h-11 items-start gap-3 rounded-card px-3 py-2.5 ${engel ? "opacity-60" : "cursor-pointer hover:bg-panel"}`}>
              <input type="radio" name="sy-var-olan" value={u.id} disabled={!!engel} checked={secili === u.id} onChange={() => setSecili(u.id)} className="mt-0.5 size-5 shrink-0 accent-accent" />
              <span className="min-w-0">
                <span className="block text-sm font-medium break-words text-ink">{u.name}</span>
                <span className="block text-[13px] wrap-anywhere text-ink-mute">
                  {u.email}
                  {u.kapsam?.tur === "secili" && u.kapsam.subeler.length ? ` · ${u.kapsam.subeler.map((b) => b.name).join(", ")}` : ""}
                </span>
                {engel ? <span className="mt-0.5 block text-xs text-ink-mute">{cozHata(engel, dil)}</span> : null}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="pb-2 text-sm leading-6 text-ink-mute">{M.EKLENEBILIR_YOK}</p>
      )}
    </Dialog>
  );
}
