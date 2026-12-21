"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { sendToAssistant } from "@/components/panel/assistant/assistant-inbox";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, NumberInput, Select } from "@/components/ui/form";
import { izinMesajlari, STANDING_DAY_CHOICES, STANDING_MAX_RECORDS, WEEKDAY_NAMES, WEEKDAY_SHORT, type StandingRunStatus } from "@/lib/assistant/kalici-izin";
import { parseNumberTR } from "@/lib/calc/expr";
import { hafizaKaydiniSil, kaliciIzinKartiniAc, kaliciIzinVer, kaliciIzniKapat } from "@/server/actions/asistan-izinleri";

/** Ayarlar'daki kalıcı izin satırı (sunucu kartı hazırlar; metinler biçimli) */
export interface IzinSatiri {
  id: number;
  /** İzni bu yönetici verdi ("Kartı aç" yalnız onun) */
  mine: boolean;
  owner: string;
  label: string;
  text: string;
  branch: string | null;
  days: string;
  limits: string;
  until: string | null;
  closed: string | null;
  active: boolean;
  lastRun: { label: string; status: StandingRunStatus; message: string; when: string } | null;
  /** Son çalıştırmanın kartı sohbete getirilebilir */
  card: boolean;
}

interface Arac {
  tool: string;
  label: string;
  branch: boolean;
  money: boolean;
}

const RUN_TONE: Record<StandingRunStatus, Tone> = {
  yapildi: "green",
  kart: "amber",
  "degisiklik-yok": "gray",
  yapilamadi: "red",
  belirsiz: "red",
  kapandi: "gray",
};

const BTN = "min-h-11";

/**
 * Ayarlar › Asistan: izinler ve hafıza'nın istemci kısmı: izin listesi (Kapat, Kartı aç), yeni izin formu ve hafızanın
 * kayıtları (Sil). Düğmeler en az 44 px. Kapat onay sormaz: izni kapatmak hiçbir kaydı değiştirmez, yalnız sabah işini durdurur
 */
export function AsistanIzinleri({
  izinler,
  hafiza,
  hafizaSiniri,
  kalanIzin,
  araclar,
  subeler,
  anaSimge,
}: {
  izinler: IzinSatiri[];
  hafiza: { id: number; key: string; value: string }[];
  hafizaSiniri: number;
  kalanIzin: number;
  araclar: Arac[];
  subeler: { id: string; name: string; simge: string }[];
  anaSimge: string;
}) {
  const [pending, start] = useActionTransition();
  const [form, setForm] = useState(false);
  const open = izinler.filter((r) => r.active);
  const closed = izinler.filter((r) => !r.active);

  const kapat = (r: IzinSatiri) =>
    start(async () => {
      const res = await kaliciIzniKapat(r.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.closed ? "Kalıcı izin kapatıldı" : "İzin zaten kapalıydı", { description: r.label });
    });

  const kartiAc = (r: IzinSatiri) =>
    start(async () => {
      const res = await kaliciIzinKartiniAc(r.id);
      if (!res.ok) return void toast.error(res.error);
      sendToAssistant(izinMesajlari(res.data.label, res.data.state));
    });

  const sil = (id: number, key: string) =>
    start(async () => {
      const res = await hafizaKaydiniSil(id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.deleted ? "Hafızadan silindi" : "Kayıt zaten yoktu", { description: key });
    });

  return (
    <div className="space-y-5">
      <section aria-labelledby="kalici-izinler-baslik" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="kalici-izinler-baslik" className="text-sm font-semibold text-ink">
            Kalıcı izinler
          </h3>
          {!form ? (
            <Button variant="secondary" size="sm" className={BTN} onClick={() => setForm(true)} disabled={kalanIzin === 0}>
              <Plus aria-hidden="true" />
              Yeni izin
            </Button>
          ) : null}
        </div>
        {form ? <YeniIzin araclar={araclar} subeler={subeler} anaSimge={anaSimge} onDone={() => setForm(false)} /> : null}
        {open.length ? (
          <ul className="space-y-2">
            {open.map((r) => (
              <IzinKarti key={r.id} r={r} pending={pending} onKapat={() => kapat(r)} onKart={() => kartiAc(r)} />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-ink-mute">Açık izin yok: asistan kendiliğinden hiçbir şey yazmaz.</p>
        )}
        {kalanIzin === 0 ? <p className="text-[13px] text-ink-mute">Açık izin sınırına ulaştınız; yeni izin için önce birini kapatın.</p> : null}
        {closed.length ? (
          <details className="rounded-card px-4 py-3 text-sm ring-1 ring-line">
            <summary className="cursor-pointer font-medium text-ink">Kapanan izinler ({closed.length})</summary>
            <ul className="mt-3 space-y-2">
              {closed.map((r) => (
                <IzinKarti key={r.id} r={r} pending={pending} onKart={() => kartiAc(r)} />
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="asistan-hafiza-baslik" className="space-y-2">
        <h3 id="asistan-hafiza-baslik" className="text-sm font-semibold text-ink">
          Hafıza
        </h3>
        <p className="text-[13px] text-ink-mute">
          Asistana &quot;bunu hatırla&quot; diye söylediğiniz kısa tercihler (en çok {hafizaSiniri}). Yalnız siz görürsünüz; asistan her soruda bunları
          okur, hiçbirini kendiliğinden eklemez.
        </p>
        {hafiza.length ? (
          <ul className="divide-y divide-line rounded-card ring-1 ring-line">
            {hafiza.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-1.5 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium text-ink">{m.key}</span>
                  <span className="text-ink-mute">: {m.value}</span>
                </span>
                <Button variant="ghost" size="sm" className={BTN} disabled={pending} onClick={() => sil(m.id, m.key)} aria-label={`Hafızadan sil: ${m.key}`}>
                  Sil
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-ink-mute">Hafızada kayıt yok.</p>
        )}
      </section>
    </div>
  );
}

function IzinKarti({ r, pending, onKapat, onKart }: { r: IzinSatiri; pending: boolean; onKapat?: () => void; onKart: () => void }) {
  return (
    <li className="space-y-1.5 rounded-card bg-surface px-4 py-3 ring-1 ring-line">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">
            {r.label}
            {r.branch ? <span className="text-ink-mute"> · {r.branch}</span> : null}
          </p>
          <p className="text-[13px] text-ink-mute">{r.text}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.card ? (
            <Button variant="secondary" size="sm" className={BTN} disabled={pending} onClick={onKart}>
              Kartı aç
            </Button>
          ) : null}
          {onKapat ? (
            <Button variant="outline" size="sm" className={BTN} disabled={pending} onClick={onKapat} aria-label={`Kalıcı izni kapat: ${r.label}`}>
              Kapat
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-[13px] text-ink-mute">
        {r.days} · {r.limits}
        {r.until ? ` · ${r.until}` : ""} · Veren: {r.mine ? "siz" : r.owner}
      </p>
      {r.closed ? <p className="text-[13px] text-ink-mute">Kapandı: {r.closed}</p> : null}
      {r.lastRun ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-soft">
          <Badge tone={RUN_TONE[r.lastRun.status]} dot>
            {r.lastRun.label}
          </Badge>
          <span className="text-ink-mute">{r.lastRun.when}</span>
          <span className="min-w-0 break-words">{r.lastRun.message}</span>
        </p>
      ) : r.active ? (
        <p className="text-[13px] text-ink-mute">Henüz çalışmadı: ilk çalışma seçili günün sabahı.</p>
      ) : null}
    </li>
  );
}

function YeniIzin({ araclar, subeler, anaSimge, onDone }: { araclar: Arac[]; subeler: { id: string; name: string; simge: string }[]; anaSimge: string; onDone: () => void }) {
  const [pending, start] = useActionTransition();
  const [tool, setTool] = useState(araclar[0]?.tool ?? "");
  const [hedef, setHedef] = useState<"bu_hafta" | "gelecek_hafta">("gelecek_hafta");
  const [urun, setUrun] = useState("");
  const [sube, setSube] = useState(subeler[0]?.id ?? "");
  const [gunler, setGunler] = useState<number[]>([]);
  const [kayit, setKayit] = useState("20");
  const [para, setPara] = useState("");
  const [sure, setSure] = useState<number>(30);
  const arac = araclar.find((a) => a.tool === tool);
  const simge = arac?.branch ? (subeler.find((b) => b.id === sube)?.simge ?? "") : anaSimge;

  const gunDegis = (w: number, on: boolean) => setGunler((g) => (on ? [...new Set([...g, w])] : g.filter((x) => x !== w)).sort((a, b) => a - b));

  const ver = () =>
    start(
      async () => {
        const res = await kaliciIzinVer({
          tool,
          template: tool === "vardiya_hafta_kopyala" ? { hedef } : { urun },
          branch: arac?.branch ? sube : null,
          weekdays: gunler,
          maxRecords: parseNumberTR(kayit) ?? NaN,
          maxMoney: arac?.money ? (parseNumberTR(para) ?? NaN) : 0,
          days: sure,
        });
        if (!res.ok) return void toast.error(res.error);
        toast.success("Kalıcı izin verildi", { description: "İlk çalışma seçtiğiniz günün sabahı; tek dokunuşla kapatabilirsiniz." });
        onDone();
      },
      { maybeSaved: true },
    );

  return (
    <form
      className="space-y-4 rounded-card bg-surface px-4 py-4 ring-1 ring-line"
      onSubmit={(e) => {
        e.preventDefault();
        ver();
      }}
    >
      <Field label="İş" htmlFor="izin-is">
        <Select id="izin-is" value={tool} onChange={(e) => setTool(e.target.value)}>
          {araclar.map((a) => (
            <option key={a.tool} value={a.tool}>
              {a.label}
            </option>
          ))}
        </Select>
      </Field>
      {tool === "vardiya_hafta_kopyala" ? (
        <Field label="Hangi hafta" htmlFor="izin-hafta" hint="Yalnız boş hücreler doldurulur; elle yazılmış hücreye dokunulmaz.">
          <Select id="izin-hafta" value={hedef} onChange={(e) => setHedef(e.target.value === "bu_hafta" ? "bu_hafta" : "gelecek_hafta")}>
            <option value="gelecek_hafta">Gelecek hafta, bu haftadan kopyalanır</option>
            <option value="bu_hafta">Bu hafta, geçen haftadan kopyalanır</option>
          </Select>
        </Field>
      ) : (
        <Field label="Ürün" htmlFor="izin-urun" hint="Menüdeki adıyla (ör. Latte). Asistan adı bulamazsa ya da birden çok ürün eşleşirse hiçbir şey yazmaz.">
          <Input id="izin-urun" value={urun} onChange={(e) => setUrun(e.target.value)} maxLength={80} autoComplete="off" />
        </Field>
      )}
      {arac?.branch ? (
        <Field label="Şube" htmlFor="izin-sube">
          <Select id="izin-sube" value={sube} onChange={(e) => setSube(e.target.value)}>
            {subeler.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <fieldset className="space-y-1.5">
        <legend className="text-[13px] font-medium text-ink-soft">Günler (sabah çalışır)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {WEEKDAY_SHORT.map((g, i) => (
            <Checkbox key={g} label={<span aria-label={WEEKDAY_NAMES[i]}>{g}</span>} checked={gunler.includes(i + 1)} onChange={(e) => gunDegis(i + 1, e.target.checked)} />
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="En çok kayıt" htmlFor="izin-kayit" hint={`Daha çok kayıt değişecekse yazılmaz, kart onayınızı bekler (1–${STANDING_MAX_RECORDS}).`}>
          <NumberInput id="izin-kayit" inputMode="numeric" value={kayit} onChange={(e) => setKayit(e.target.value)} />
        </Field>
        {arac?.money ? (
          <Field label={`En çok para etkisi${simge ? ` (${simge})` : ""}`} htmlFor="izin-para" hint="Tahmini para etkisi bunu aşarsa yazılmaz, kart onayınızı bekler.">
            <NumberInput id="izin-para" inputMode="decimal" value={para} onChange={(e) => setPara(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Geçerlilik" htmlFor="izin-sure" hint="Süre dolunca izin kendiliğinden kapanır.">
          <Select id="izin-sure" value={String(sure)} onChange={(e) => setSure(Number(e.target.value))}>
            {STANDING_DAY_CHOICES.map((d) => (
              <option key={d} value={d}>
                {d} gün
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="text-[13px] text-ink-mute">
        İş sizin adınıza ve sizin yetkinizle çalışır; kapalı ay, mühür ve şube kilidi denetimleri her zamanki gibi uygulanır. Yaptığı iş işlem geçmişine
        &quot;asistan aracılığıyla&quot; düşer ve 24 saat içinde kartın Geri al&apos;ıyla geri alınır.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={BTN} disabled={pending || !tool}>
          İzni ver
        </Button>
        <Button variant="neutral" className={BTN} disabled={pending} onClick={onDone}>
          Vazgeç
        </Button>
      </div>
    </form>
  );
}
