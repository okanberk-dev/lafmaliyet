"use client";

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { useId, useState, type ReactNode } from "react";

import { kitMetin } from "@/components/ui/kit-metin";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import type { CountUnit } from "@/lib/calc/types";
import { COUNT_UNITS } from "@/lib/constants";
import {
  BASE_UNIT,
  cleanName,
  COUNT_ITEM_NAME_MAX,
  COUNT_ITEM_NAME_MIN,
  defaultPackageSize,
  formulaStartMessage,
  nameKey,
  readPackagePrice,
  startsLikeFormula,
  type CountGroupOption,
} from "@/lib/count-item";

import { addCountItem } from "./actions";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { birimAdi } from "@/lib/dil/birim";
import { belirsizMi, ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakMiktari, taslakSayisi } from "@/lib/dil/taslak-sayi";
import { sayimMetin } from "./metin";

/** Paket içeriğinin açıklaması, malzemenin birimine göre */
const SIZE_HINT = (m: typeof sayimMetin.tr): Record<CountUnit, string> => ({
  KG: m.ekle.birPaketKacGram,
  LT: m.ekle.birPaketKacMl,
  ADET: m.ekle.birPaketteKacAdet,
  "DİLİM": m.ekle.birPaketteKacDilim,
});

/** Formun sunucuya gidecek değerleri (countItemSchema'nın girdisi; ayı çağıran ekler) */
export interface CountItemValues {
  name: string;
  /** Sayım grubunun kayda yazılan değeri (CountGroupOption.key) */
  group: string;
  countUnit: CountUnit;
  packageDesc: string | null;
  packageSize: number;
  /** "Paket fiyatı (₺, biliyorsanız)": boşsa null */
  packagePrice: number | null;
}

/**
 * "Listeye ekle" formunun durumu: Stok sayımı'ndaki pencere ve reçete önerisindeki "Yeni malzeme" aynı alanları ve
 * aynı denetimi kullanır (sunucu kuralı ortak: src/server/data/count-item.ts). `defaultGroup` yoksa sayımda ilk grup
 * seçili gelir; `requireGroup` iken grup boş başlar ve seçilmesi istenir (reçetede kalemin hangi grupta durduğu bilinmez).
 */
export function useCountItemForm({
  groups,
  defaultGroup,
  initialName = "",
  requireGroup = false,
  formId: givenId,
}: {
  groups: CountGroupOption[];
  /** Grubun değeri (key) */
  defaultGroup: string | null;
  initialName?: string;
  requireGroup?: boolean;
  /** Formun kimliği pencerenin altbilgisindeki gönder düğmesi için dışarıdan verilebilir */
  formId?: string;
}) {
  const dil = useDil();
  const m = useMetin(sayimMetin);
  const { num, miktarOku, sayiGirdisi } = ortakBicim(dil);
  // Kutunun dolu gelen yazımı; İngilizcede binlik ayırıcısız
  const kutu = (v: number) => (dil === "tr" ? num(v) : sayiGirdisi(v));
  const ownId = useId();
  const formId = givenId ?? ownId;
  const first = groups.find((g) => g.key === defaultGroup) ?? (requireGroup ? undefined : groups[0]);
  const [name, setNameValue] = useState(initialName);
  const [group, setGroup] = useState(first?.key ?? "");
  const [unit, setUnit] = useState<CountUnit>(first?.unit ?? "ADET"); // dil-sabit: birimin kaydı, ekrana birimAdi yazar
  const [unitTouched, setUnitTouched] = useState(false);
  const [packageDesc, setPackageDesc] = useState("");
  const [size, setSizeValue] = useState(kutu(defaultPackageSize(first?.unit ?? "ADET"))); // dil-sabit: birimin kaydı, ekrana birimAdi yazar
  const [sizeTouched, setSizeTouched] = useState(false);
  const [price, setPriceValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);

  // Pencere açıkken dil değişti: yazılmış içerik ve fiyat yeni dile çevrilir
  useYazimDili(dil, (yazildigi) => {
    setSizeValue(sizeTouched ? taslakMiktari(size, yazildigi, dil, BASE_UNIT[unit]) : kutu(defaultPackageSize(unit)));
    setPriceValue(taslakSayisi(price, yazildigi, dil));
    setSizeError(null);
    setPriceError(null);
  });

  function changeUnit(u: CountUnit) {
    setUnit(u);
    // Kullanıcı paket içeriğini yazmadıysa yeni birimin önerisi gelir (LT → 1000 ml, ADET → 1)
    if (!sizeTouched) setSizeValue(kutu(defaultPackageSize(u)));
  }

  const ids = { name: `${formId}-ad`, group: `${formId}-grup`, desc: `${formId}-paket`, size: `${formId}-icerik`, price: `${formId}-fiyat` };
  const focus = (id: string) => document.getElementById(id)?.focus();

  return {
    formId,
    ids,
    name,
    group,
    unit,
    packageDesc,
    size,
    price,
    error,
    nameError,
    groupError,
    sizeError,
    priceError,
    groups,
    setError,
    setName(v: string) {
      setNameValue(v);
      setNameError(null);
      setError(null);
    },
    pickGroup(key: string) {
      setGroup(key);
      setGroupError(null);
      // Birim elle seçilmediyse grubun olağan birimi gelir (şurup grubunda LT, ambalajda ADET)
      const g = groups.find((x) => x.key === key);
      if (g && !unitTouched) changeUnit(g.unit);
    },
    chooseUnit(u: CountUnit) {
      setUnitTouched(true);
      changeUnit(u);
    },
    setPackageDesc,
    setSize(v: string) {
      setSizeValue(v);
      setSizeTouched(true);
      setSizeError(null);
    },
    setPrice(v: string) {
      setPriceValue(v);
      setPriceError(null);
    },
    focusName: () => focus(ids.name),
    /** Alanları denetler; sorun varsa ilkine odaklanır ve null döner */
    validate(): CountItemValues | null {
      const clean = cleanName(name);
      if (clean.length < COUNT_ITEM_NAME_MIN || startsLikeFormula(clean)) {
        setNameError(!clean ? m.ekle.kaleminAdiniYazin : clean.length < COUNT_ITEM_NAME_MIN ? m.ekle.adEnAzHarf(COUNT_ITEM_NAME_MIN) : formulaStartMessage(m.ekle.ad, dil));
        focus(ids.name);
        return null;
      }
      if (!group) {
        setGroupError(m.ekle.sayimGrubunuSecin);
        focus(ids.group);
        return null;
      }
      const okunan = miktarOku(size, BASE_UNIT[unit]);
      const packageSize = sayiYa(okunan);
      if (packageSize === null || !(packageSize > 0)) {
        setSizeError(belirsizMi(okunan) ? belirsizSozu(size, dil) : m.ekle.paketIcerigini0Buyuk);
        focus(ids.size);
        return null;
      }
      const packagePrice = readPackagePrice(price, dil);
      if (packagePrice.error) {
        setPriceError(packagePrice.error);
        focus(ids.price);
        return null;
      }
      return { name: clean, group, countUnit: unit, packageDesc: packageDesc.trim() || null, packageSize, packagePrice: packagePrice.value };
    },
  };
}

export type CountItemForm = ReturnType<typeof useCountItemForm>;

/**
 * "Listeye ekle" alanları: ad, grup, sayım birimi, paket, paket içeriği ve isteğe bağlı paket fiyatı. Paket fiyatı
 * yalnız yazılır: pencere kayıtlı bir fiyat göstermez (personel kaydettiği fiyatı bir daha görmez). `nameNotice` adın altındaki
 * hatanın yerine geçer (ör. "zaten sayım listesinde", "listede var · Onu seç").
 */
export function CountItemFields({ form, nameNotice, priceHint, autoFocusName = true }: { form: CountItemForm; nameNotice?: ReactNode; priceHint: string; autoFocusName?: boolean }) {
  const m = useMetin(sayimMetin);
  const dil = useDil();
  const base = birimAdi(BASE_UNIT[form.unit], dil);
  const shownNameError = nameNotice ?? form.nameError;
  return (
    <>
      {form.error ? (
        <Notice tone="bad" size="sm" live="assertive" title={form.error} />
      ) : null}
      <Field label={m.ekle.ad} htmlFor={form.ids.name} error={shownNameError}>
        <Input
          id={form.ids.name}
          value={form.name}
          onChange={(e) => form.setName(e.target.value)}
          maxLength={COUNT_ITEM_NAME_MAX}
          placeholder={m.ekle.orCilekSurubu}
          autoComplete="off"
          aria-invalid={shownNameError ? true : undefined}
          data-autofocus={autoFocusName ? "always" : undefined}
        />
      </Field>
      <Field label={m.ekle.grup} htmlFor={form.ids.group} error={form.groupError}>
        <Select id={form.ids.group} value={form.group} onChange={(e) => form.pickGroup(e.target.value)} aria-invalid={form.groupError ? true : undefined}>
          {!form.group ? <option value="">{m.ekle.sayimGrubuSecin}</option> : null}
          {form.groups.map((g) => (
            <option key={g.key} value={g.key}>
              {g.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={m.ekle.sayimBirimi} hint={m.ekle.siseYaDaKutu}>
        {/* dil-sabit: birimin kaydı, ekrana birimAdi yazar */}
        <Segmented<CountUnit> label={m.ekle.sayimBirimi} value={form.unit} onChange={form.chooseUnit} options={COUNT_UNITS.map((u) => ({ value: u, label: birimAdi(u, dil) }))} stretch />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={m.ekle.paketIstegeBagli} htmlFor={form.ids.desc}>
          <Input
            id={form.ids.desc}
            value={form.packageDesc}
            onChange={(e) => form.setPackageDesc(e.target.value)}
            maxLength={160}
            placeholder={m.ekle.or750MlSise}
            autoComplete="off"
          />
        </Field>
        <Field label={m.ekle.paketIcerigi(base)} htmlFor={form.ids.size} error={form.sizeError} hint={SIZE_HINT(m)[form.unit]}>
          <NumberInput id={form.ids.size} value={form.size} onChange={(e) => form.setSize(e.target.value)} aria-invalid={form.sizeError ? true : undefined} className="cell-input" />
        </Field>
      </div>
      <Field label={m.ekle.paketFiyatiBiliyorsaniz} htmlFor={form.ids.price} error={form.priceError} hint={priceHint}>
        <div className="relative sm:max-w-[calc(50%-0.375rem)]">
          <NumberInput
            id={form.ids.price}
            value={form.price}
            onChange={(e) => form.setPrice(e.target.value)}
            placeholder={m.ekle.or760}
            aria-invalid={form.priceError ? true : undefined}
            className="cell-input pr-7"
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-mute">₺</span>
        </div>
      </Field>
    </>
  );
}

/**
 * Stok sayımı › "Listeye ekle": sayım listesine yeni kalem (personel de ekler). Kalem hemen hammadde olarak açılır ve
 * bu aydan itibaren her ay listede çıkar. Paket fiyatı isteğe bağlı: biliniyorsa yazılır (Tahmini kalır), bilinmiyorsa
 * yönetici Hammaddeler'den girer; pencere kayıtlı fiyat göstermez. Telefonda alttan açılan sayfa. Aynı ad bugünkü
 * listede varsa hemen söylenir; sunucu pasif ve "Sayılmaz" hammaddelere de bakar. Her açılışta temiz başlar (açılınca
 * bağlanır).
 */
export function AddCountItemDialog({
  isAdmin,
  branchId,
  month,
  groups,
  defaultGroup,
  initialName = "",
  listNames,
  onClose,
  onAdded,
}: {
  isAdmin: boolean;
  /** Formun gösterdiği şube: aynı adlı ek kalem uyarısı o şubenin listesine bakar (sunucu doğrular, formCountBranch) */
  branchId: string;
  month: string;
  /** Sayım grupları listedeki sırayla, gruptaki kalemlerin çoğunun sayım birimiyle (önerilen birim) */
  groups: CountGroupOption[];
  /** Kullanıcının baktığı grubun değeri (süzgeç ya da ekrandaki grup) */
  defaultGroup: string | null;
  /** Arama kutusunda yazılan (bulunamayan) ad */
  initialName?: string;
  /** Gösterilen ayın sayım listesindeki adlar */
  listNames: string[];
  onClose: () => void;
  /** `existed`: kalem zaten vardı, daha sonraki bir aydan itibaren listedeydi; artık bu aydan itibaren de. `priced`: paket fiyatı yazıldı */
  onAdded: (item: {
    id: number;
    name: string;
    group: string;
    groupKey: string;
    existed: boolean;
    priced: boolean;
    extraTwin?: { name: string; qty: number; unit: string } | null;
    sealedNote?: string | null;
  }) => void;
}) {
  const dil = useDil();
  const m = useMetin(sayimMetin);
  const form = useCountItemForm({ groups, defaultGroup, initialName });
  const [busy, setBusy] = useState(false);
  const inList = form.name.trim() ? listNames.find((n) => nameKey(n) === nameKey(form.name)) : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (inList) return form.focusName();
    const values = form.validate();
    if (!values) return;
    setBusy(true);
    form.setError(null);
    try {
      const res = await addCountItem({ month, branchId, ...values });
      if (!res.ok) return form.setError(res.error);
      onAdded(res.data);
    } catch (e) {
      unstable_rethrow(e);
      // Panel yeniden yayınlandıysa yeniden denemek hep düşer: sayfayı yenilemek gerekir
      form.setError(unstable_isUnrecognizedActionError(e) ? kitMetin(dil).eylem.guncellendi : m.ekle.eklenemediBaglantiYokGibi);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title={m.ekle.sayimListesineEkle}
      description={m.ekle.kalemBuAydanItibaren}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="max-sm:h-11">
            {m.ekle.vazgec}
          </Button>
          <Button type="submit" form={form.formId} disabled={busy || !!inList} className="max-sm:h-11 max-sm:flex-1">
            {busy ? m.ekle.ekleniyor : m.ekle.listeyeEkle}
          </Button>
        </>
      }
    >
      <form id={form.formId} onSubmit={submit} className="space-y-4 pb-3" noValidate>
        <CountItemFields
          form={form}
          nameNotice={inList ? m.ekle.zatenSayimListesinde(inList) : undefined}
          priceHint={isAdmin ? m.ekle.kdvHaricYazinBilmiyorsaniz : m.ekle.fistekiGibiKdvDahil}
        />
      </form>
    </Dialog>
  );
}
