"use client";

import { Download, History } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { UNREACHABLE_TEXT, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { SearchField } from "@/components/ui/filters";
import { Input, Select } from "@/components/ui/form";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { downloadCsv } from "@/lib/csv";
import { dateTR } from "@/lib/format";
import { ACTIVITY_KIND_IDS, ESKI_ARALIKLAR, ESKI_ARAMA_EN_COK, islemCsvAdi, islemCsvSatirlari, type EskiAralik } from "@/lib/islem-gecmisi";
import { eskiIslemKayitlari, type EskiIslemGirdisi, type EskiIslemSonucu } from "@/server/actions/islem-gecmisi";

import { groupByDay, kindOf, LOG_KINDS, LogDays, OTHER_KIND } from "./activity-days";

/** Süzgecin uygulanan hâli ("Daha fazla" aynı süzgeçle sonraki sayfayı ister) */
type Suzgec = Required<Pick<EskiIslemGirdisi, "aralik">> & { bas: string; bit: string; tur: string; kisi: string; ara: string };

/**
 * Ayarlar › İşlem geçmişi › Daha eski kayıtlar (docs/AYARLAR.md § 11): kartın son 60 kaydının ötesi. Tarih aralığı, tür,
 * kişi ve arama sunucuda (eskiIslemKayitlari); 50'şer kayıt, "Daha fazla" sonrakini ekler. "Görünen listeyi CSV indir"
 * yalnız o an yüklenmiş kayıtları indirir. Kartın araması ve türü açılışta buraya taşınır. Yalnız okur.
 */
export function OlderActivity({ initial }: { initial: { ara: string; tur: string } }) {
  const [pending, run] = useActionTransition();
  const [form, setForm] = useState<Suzgec>(() => ({
    aralik: "ay",
    bas: "",
    bit: "",
    tur: (ACTIVITY_KIND_IDS as readonly string[]).includes(initial.tur) ? initial.tur : "",
    kisi: "",
    ara: initial.ara.slice(0, ESKI_ARAMA_EN_COK),
  }));
  const [result, setResult] = useState<{ suzgec: Suzgec; data: EskiIslemSonucu } | null>(null);
  const [people, setPeople] = useState<{ value: string; label: string }[]>([]);
  // İlk yükleme düştü (sunucunun reddi ya da bağlantı): iskelet yerine yeniden dene
  const [failed, setFailed] = useState(false);
  // Art arda değişen süzgeçte yalnız son isteğin yanıtı yazılır
  const seq = useRef(0);

  const load = (f: Suzgec, more?: { after: string; prev: EskiIslemSonucu }) => {
    const n = more ? seq.current : ++seq.current;
    run(
      async () => {
        setFailed(false);
        try {
          const r = await eskiIslemKayitlari({ ...f, bas: f.bas || null, bit: f.bit || null, tur: (f.tur || null) as EskiIslemGirdisi["tur"], kisi: (f.kisi || null) as EskiIslemGirdisi["kisi"], imlec: more?.after ?? null });
          if (n !== seq.current) return;
          if (!r.ok) {
            setFailed(true);
            toast.error(r.error, { id: "eski-islemler" });
            return;
          }
          if (r.data.kisiler) setPeople(r.data.kisiler);
          setResult({ suzgec: f, data: more ? { ...r.data, kayitlar: [...more.prev.kayitlar, ...r.data.kayitlar] } : r.data });
        } catch (e) {
          if (n === seq.current) setFailed(true);
          throw e;
        }
      },
      { id: "eski-islemler", offline: UNREACHABLE_TEXT },
    );
  };

  // Açılışta kartın araması ve türüyle bu ay
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    load(form);
    // Yalnız açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = (patch: Partial<Suzgec>) => {
    const next = { ...form, ...patch };
    setForm(next);
    // Özel aralık iki gün de seçilince istenir
    if (next.aralik === "ozel" && (!next.bas || !next.bit)) return;
    load(next);
  };

  const onRange = (aralik: EskiAralik) => {
    // Özel aralık o an gösterilen aralıkla başlar
    if (aralik === "ozel") apply({ aralik, bas: form.bas || result?.data.aralik.bas || "", bit: form.bit || result?.data.aralik.bit || "" });
    else apply({ aralik });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply({});
  };

  const rows = (result?.data.kayitlar ?? []).map((l) => ({ ...l, meta: kindOf(l.action) }));
  const days = groupByDay(rows);
  const range = result?.data.aralik;
  const next = result?.data.sonraki ?? null;

  return (
    <>
      <form role="search" onSubmit={submit} className="flex flex-wrap items-center gap-2 px-5 pb-3" aria-busy={pending}>
        <div className="flex w-full min-w-0 flex-wrap gap-2 @md:w-auto">
          <Select value={form.aralik} onChange={(e) => onRange(e.target.value as EskiAralik)} aria-label="Tarih aralığı" className="min-w-0 flex-1 @md:w-auto @md:flex-none">
            {ESKI_ARALIKLAR.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
          {form.aralik === "ozel" ? (
            <div className="flex w-full min-w-0 gap-2 @md:w-auto">
              <Input type="date" value={form.bas} max={form.bit || undefined} onChange={(e) => apply({ bas: e.target.value })} aria-label="Başlangıç günü" className="min-w-0 flex-1 @md:w-40 @md:flex-none" />
              <Input type="date" value={form.bit} min={form.bas || undefined} onChange={(e) => apply({ bit: e.target.value })} aria-label="Bitiş günü" className="min-w-0 flex-1 @md:w-40 @md:flex-none" />
            </div>
          ) : null}
        </div>
        <div className="flex w-full min-w-0 gap-2 @md:w-auto">
          <Select value={form.tur} onChange={(e) => apply({ tur: e.target.value })} aria-label="İşlem türü" className="min-w-0 flex-[3_1_0%] @md:w-auto">
            <option value="">Bütün işlemler</option>
            {[...LOG_KINDS, OTHER_KIND].map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </Select>
          <Select value={form.kisi} onChange={(e) => apply({ kisi: e.target.value })} aria-label="Kişi" className="min-w-0 flex-[2_1_0%] @md:w-auto">
            <option value="">Herkes</option>
            {people.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex w-full min-w-0 gap-2 @md:w-auto">
          <SearchField
            value={form.ara}
            // Temizlenen arama hemen uygulanır; yazılan Ara'ya (ya da Enter'a) basınca
            onChange={(v) => (v ? setForm((f) => ({ ...f, ara: v.slice(0, ESKI_ARAMA_EN_COK) })) : apply({ ara: "" }))}
            placeholder="İşlem, ayrıntı ya da kişi"
            label="Eski kayıtlarda ara"
            shortcut={false}
            className="min-w-0 flex-1 @md:w-56"
          />
          <Button type="submit" variant="secondary" disabled={pending}>
            Ara
          </Button>
        </div>
      </form>

      {result ? (
        <>
          <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
            <p className="text-[13px] text-ink-mute tabular" aria-live="polite">
              {range ? `${dateTR(range.bas)} – ${dateTR(range.bit)} · ` : null}
              <span className="font-semibold text-ink">{rows.length}</span> işlem{next ? " (daha var)" : ""}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="ml-auto"
              disabled={!rows.length}
              onClick={() => downloadCsv(islemCsvAdi(range?.bas ?? "", range?.bit ?? ""), islemCsvSatirlari(result.data.kayitlar))}
              title="Yalnız yüklenmiş kayıtlar indirilir"
            >
              <Download size={15} aria-hidden="true" /> Görünen listeyi CSV indir
            </Button>
          </div>
          {rows.length ? (
            <>
              <CardContent className="space-y-3 pt-0 pb-2">
                <LogDays days={days} />
              </CardContent>
              {next ? (
                <div className="mt-auto border-t border-line px-5 py-3">
                  <Button variant="secondary" className="w-full" disabled={pending} onClick={() => load(result.suzgec, { after: next, prev: result.data })}>
                    {pending ? "Yükleniyor…" : "Daha fazla"}
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState icon={<History />} title="Bu aralıkta eşleşen işlem yok" description="Aralığı genişletin ya da süzgeçleri değiştirin." />
          )}
        </>
      ) : failed && !pending ? (
        <EmptyState
          icon={<History />}
          title="Kayıtlar yüklenemedi"
          description="Süzgeçleri kontrol edip yeniden deneyin."
          action={
            <Button variant="secondary" onClick={() => load(form)}>
              Yeniden dene
            </Button>
          }
        />
      ) : (
        <div className="space-y-2 px-5 pb-5" aria-busy="true" aria-label="Yükleniyor">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      )}
    </>
  );
}
