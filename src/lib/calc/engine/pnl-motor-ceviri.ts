/**
 * Gelir-gider motorunun Türkçe sözleri okuyanın dilinde (`pnl-motor-metin.ts`, `mal-maliyeti-metin.ts`). Motor dile göre
 * hesaplamaz ve yazmaz; İngilizce okuyan için cümlenin değişkenleri kataloğun Türkçe kalıbından geri okunur (geri-oku.ts)
 * ve İngilizcesiyle yeniden kurulur: rakamlar motorun yazdıklarıdır. Kişi, şube, tedarikçi ve gider adları olduğu gibi.
 * Tanınmayan söz İngilizce okuyana Türkçe gösterilmez: ipucu ve açıklama yazılmaz, uyarının yerine genel cümle çıkar
 */

import { kasaAdi } from "../../asilpos/kasa-adi";
import { FIXED_SECTIONS, MANUAL_PNL_ROWS } from "../../constants";
import type { Dil } from "../../dil";
import { ayracEN, geriOku, kalipCevir, yuzdeEN } from "../../dil/geri-oku";
import { gelirGiderKural } from "../../gelir-gider-kural-metin";
import { genelBakisDokumMetin } from "../../genel-bakis-dokum-metin";
import { kategoriSatiriEN, kayitliKategori } from "../../harcama-kayit-metin";
import { personelUyariMetin } from "../personel-uyari-metin";
import { malMaliyetiAciklamasi, malMaliyetiMetin } from "./mal-maliyeti-metin";
import type { PnlCell, PnlRowDef } from "./model-tanimlari";
import { pnlMotorMetin, pnlSabitMetin } from "./pnl-motor-metin";

const { tr, en } = pnlMotorMetin;

type Cevir = (s: string) => string | null;
type Kalip = { [K in keyof typeof tr]: (typeof tr)[K] extends (...a: never[]) => string ? K : never }[keyof typeof tr];
type Duz = Exclude<keyof typeof tr, Kalip>;

const oldugu: Cevir = (s) => s;
const sayi: Cevir = yuzdeEN;
/** Boş olabilen parça */
const varsa =
  (c: Cevir): Cevir =>
  (s) =>
    s === "" ? "" : c(s);
const ilki =
  (...cs: Cevir[]): Cevir =>
  (s) => {
    for (const c of cs) {
      const v = c(s);
      if (v !== null) return v;
    }
    return null;
  };
const duz =
  (...anahtarlar: Duz[]): Cevir =>
  (s) => {
    const k = anahtarlar.find((a) => tr[a] === s);
    return k === undefined ? null : en[k];
  };
/** Kataloğun işlevi: değişkenler geri okunur, her biri kendi çeviricisinden geçer; biri tanınmazsa söz tanınmaz */
const kalip =
  (k: Kalip, ...cs: Cevir[]): Cevir =>
  (s) => {
    const a = geriOku(tr[k] as (...a: string[]) => string, s) as string[] | null;
    if (!a) return null;
    const v = a.map((x, i) => cs[i](x));
    return v.includes(null) ? null : (en[k] as (...a: string[]) => string)(...(v as string[]));
  };
const liste =
  (ayrac: string | RegExp, bag: string, c: Cevir): Cevir =>
  (s) => {
    const v = s.split(ayrac).map(c);
    return v.includes(null) ? null : v.join(bag);
  };
/** Sondaki tek boşluklu cümle: " Tam zamanlılar …" gibi eklenen parça ile öncesi */
const ekli =
  (govde: Cevir, ek: Duz): Cevir =>
  (s) => {
    if (!s.endsWith(tr[ek])) return govde(s);
    const v = govde(s.slice(0, -tr[ek].length));
    return v === null ? null : v + en[ek];
  };

// ---- Satır adları

const SATIR_ADLARI = duz(
  "malAlimiToplami",
  "oncekiAydanDevir",
  "ayIcindeAlinan",
  "sonrakiAyaDevreden",
  "cirodaKullanilanMal",
  "personelToplami",
  "faturaToplami",
  "kiraToplami",
  "genelToplami",
  "personelMaas",
  "personelEk",
  "yemekKartiSatiri",
  "partTimeSatiri",
  "genelPay",
  "kiraStopaji",
  "bankaPosKomisyonu",
  "komisyonToplami",
  "satilanMalMaliyeti",
  "komisyonGiderleri",
  "giderlerGenelToplami",
  "aylikCiroDahil",
  "netCiroDahil",
  "aylikCiroHaric",
  "kafeOnline",
  "magazaOnline",
  "karaokeOnOdemeli",
  "toplamCiro",
  "malVeGiderToplamlari",
  "karZarar",
  "maliyetOrani",
  "malMaliyeti",
  "kar",
);

const bolumAdi: Cevir = (s) => {
  const b = FIXED_SECTIONS.find((x) => x.label.toLocaleUpperCase("tr-TR") === s);
  return b ? pnlSabitMetin.en.bolum[b.key] : null;
};

/**
 * Motorun satır adı İngilizcede; kullanıcının yazdığı ad (tedarikçi, sabit gider, harcama kategorisi) ise null: onu ekran
 * girildiği gibi yazar. `giderAdi`: stopaj satırının sabit gideri, girildiği gibi
 */
export function pnlSatirAdiEN(def: Pick<PnlRowDef, "key" | "label">, giderAdi?: string): string | null {
  if (def.key.startsWith("purchase:")) return null;
  // Panelin açtığı kategori sözlükten, kişinin yazdığı ad olduğu gibi
  if (def.key.startsWith("expense:")) return kategoriSatiriEN(def.label);
  if (def.key.startsWith("fixed:")) return kalip("silinmisGider", oldugu)(def.label);
  if (def.key.startsWith("commission:") && def.key !== "commission:pos") return en.komisyonu(def.key.slice("commission:".length));
  if (def.key.startsWith("stopaj:") && def.label !== tr.kiraStopaji) return giderAdi ? en.giderStopajiBaslik(giderAdi) : kalip("giderStopajiBaslik", oldugu)(def.label);
  return ilki(SATIR_ADLARI, kalip("bankaPosKomisyonuOran", sayi), bolumAdi)(def.label) ?? genelBakisDokumMetin("en").satirAdi(def.key) ?? null;
}

// ---- Satır ipuçları

const oran = ilki(kalip("ayAyOran", sayi), sayi);
const kasa: Cevir = (s) => kasaAdi(s, "en");
const KASADA: Readonly<Record<string, string>> = { kasada: "the till", "eski kasada": "the old till", "AsilPOS'ta": "AsilPOS" };
const siteKdv = kalip("siteKdv", duz("siparislerin", "rezervasyonlarin"), oran, kasa);
/** Online satışın ipucu KDV cümlesi ve kaynağıyla biter, aralarında yalnız boşluk var: sabit kaynak ayrılır, gövde baştan sona okunur */
const magazaOnline = ekli((s) => {
  const v = siteKdv(geriOku((kdv: string) => tr.magazaOnlineIpucu(kdv, ""), s)?.[0] ?? "");
  return v && en.magazaOnlineIpucu(v, "");
}, "siteKaynagi");
const karaokeOnline = ekli((s) => {
  const v = siteKdv(geriOku((kdv: string) => tr.karaokeIpucu(kdv, ""), s)?.[0] ?? "");
  return v && en.karaokeIpucu(v, "");
}, "siteKaynagi");
const kafeOnline = ekli((s) => {
  const a = geriOku((kasada: string, kdv: string) => tr.kafeOnlineIpucu(kasada, kdv, ""), s);
  const [k, v] = a ? [KASADA[a[0]], siteKdv(a[1])] : [];
  return k && v ? en.kafeOnlineIpucu(k, v, "") : null;
}, "siteKaynagi");
const kural = gelirGiderKural;
const kilit: Cevir = (s) => {
  if (s === ` ${kural.tr.ayToplamiKilitli}`) return ` ${kural.en.ayToplamiKilitli}`;
  const a = geriOku((ad: string) => ` ${kural.tr.kanalKilitli(ad)}`, s);
  return a && ` ${kural.en.kanalKilitli(a[0])}`;
};
const elleIpucu: Cevir = (s) =>
  s === pnlSabitMetin.tr.digerMalIpucu ? pnlSabitMetin.en.digerMalIpucu : s === pnlSabitMetin.tr.suIpucu ? pnlSabitMetin.en.suIpucu : null;

const IPUCU = ilki(
  duz(
    "faturalardanOtomatik",
    "oncekiAydanDevirIpucu",
    "sonrakiAyaDevredenIpucu",
    "cirodaKullanilanMalIpucu",
    "personelMaasIpucu",
    "personelEkIpucu",
    "partTimeIpucu",
    "genelPayIpucu",
    "kiraStopajiIpucu",
    "silinmisGiderIpucu",
    "bankaPosKomisyonuIpucu",
    "komisyonFaturalarindan",
    "netCiroIpucu",
  ),
  elleIpucu,
  kalip("yemekKartiIpucu", ayracEN),
  kalip("harcamaIpucu", varsa(kalip("harcamaIpucuFatura", oldugu))),
  kalip("aylikCiroIpucu", varsa(kilit)),
  kalip("aylikCiroHaricIpucu", oran, oran, varsa(duz("iadeMatrahiDusuldu"))),
  kafeOnline,
  magazaOnline,
  karaokeOnline,
  kalip("toplamCiroIpucu", kasa),
);

/** Satırın ipucu; sabit giderin ipucu kullanıcının notudur, olduğu gibi */
export function pnlSatirIpucu(def: Pick<PnlRowDef, "key" | "hint">, dil: Dil): string | undefined {
  if (dil === "tr" || !def.hint) return def.hint;
  const v = IPUCU(def.hint);
  return v ?? (def.key.startsWith("fixed:") ? def.hint : undefined);
}

/** Satır adının altı: online satışın kaynağı; tedarikçinin ürünleri (veri) olduğu gibi */
export const pnlSatirAlti = (sub: string | undefined, dil: Dil): string | undefined => (dil === "en" && sub === tr.siteKdvHaric ? en.siteKdvHaric : sub);

// ---- Hücre açıklamaları

/** "ad 1.250 ₺": tutar sondadır, ad boşluk ve sayı içerebilir */
const adTutar =
  (ad: Cevir): Cevir =>
  (s) => {
    const m = /^([\s\S]*) (\S+\s₺)$/.exec(s);
    const a = m && ad(m[1]);
    return m && a !== null ? `${a} ${ayracEN(m[2])}` : null;
  };
/** Elle satırın motordaki adı → İngilizcesi */
const ELLE_SATIRLAR: ReadonlyMap<string, string> = new Map(MANUAL_PNL_ROWS.map((r) => [r.label, genelBakisDokumMetin("en").satirAdi(r.key) ?? r.label]));
/** İşletme geneli payının kalemi: kalıp satır ve panelin açtığı kategori İngilizce, kullanıcının yazdığı ad olduğu gibi */
const paylasilanAd: Cevir = (s) => {
  const elle = ELLE_SATIRLAR.get(s);
  return elle ?? ilki(duz("stopajSilinmisKalem"), kalip("silinmisGiderNo", oldugu), kalip("giderStopaji", oldugu), kalip("komisyonu", oldugu))(s) ?? kayitliKategori(s, "en");
};
const kisiGun: Cevir = (s) => {
  const m = /^([\s\S]*) (\S+)$/.exec(s.endsWith(" gün") ? s.slice(0, -4) : "");
  return m ? en.kisiGun(m[1], ayracEN(m[2])) : null;
};
const partTimeKisi: Cevir = (s) => {
  const m = /^([\s\S]*): (\S+) gün × (\S+\s₺)( \+ ek (\S+\s₺))?$/.exec(s);
  return m ? en.partTimeKisi(m[1], ayracEN(m[2]), ayracEN(m[3]), m[4] ? en.partTimeEk(ayracEN(m[5])) : "") : null;
};
const yemekParcasi = (() => {
  const govde = ilki(kalip("yemekKartiAyniGun", sayi, sayi, sayi, sayi), kalip("yemekKartiKarisikGun", sayi, sayi, sayi), kalip("yemekKartiAsilpos", ilki(kalip("kisiSayisi", sayi), liste(", ", ", ", kisiGun)), sayi));
  const oranli: Cevir = (s) => {
    const m = /^([\s\S]*)( × \S+ \/ \S+ gün)$/.exec(s);
    const [a, b] = m ? [govde(m[1]), kalip("yemekKartiOran", sayi, sayi)(m[2])] : [null, null];
    return a !== null && b !== null ? a + b : null;
  };
  return ilki(oranli, govde);
})();
const personelEkParcalari = liste(/(?<=\s₺), /, ", ", ilki(kalip("isverenPayi", sayi), kalip("yemekYolPrim", sayi), adTutar(duz("kesintilerYasal", "kesintiler"))));
/** Parçaların sonundaki nokta tutarın binlik noktasıyla karışır: not ayrılır, gövde baştan sona okunur */
const personelEk: Cevir = (s) => {
  const yasal = ` ${tr.yasalBordroNotu}`;
  const govde = s.endsWith(yasal) ? s.slice(0, -yasal.length) : s;
  const a = geriOku((x: string, y: string) => tr.personelEkDokumu(x, y, ""), govde);
  const [gunler, parcalar] = a ? [varsa(kalip("gunOrani", sayi, sayi))(a[0]), personelEkParcalari(a[1])] : [null, null];
  return gunler === null || parcalar === null ? null : en.personelEkDokumu(gunler, parcalar, govde === s ? "" : ` ${en.yasalBordroNotu}`);
};
const genelPay: Cevir = (s) => {
  const a = geriOku((x: string) => tr.genelPayDokumu(x, ""), s);
  if (!a) return null;
  const m = /^([\s\S]*\s₺)( ve \d+ kalem daha)?$/.exec(a[0]);
  const kalemler = m && liste(/(?<=\s₺), /, ", ", adTutar(paylasilanAd))(m[1]);
  const daha = m && varsa(kalip("veKalemDaha", sayi))(m[2] ?? "");
  return kalemler === null || daha === null ? null : en.genelPayDokumu(kalemler, daha);
};
const posParcasi = ilki(kalip("posKart", oldugu, sayi, sayi, sayi), kalip("posCiroPayi", oldugu, sayi, sayi));

const ACIKLAMA = ilki(
  (s) => malMaliyetiAciklamasi(s, "en"),
  duz("bilgiSubeFaturalari", "bilgiSubeVeGenelFaturalar", "tahminiDevir", "tamAy", "genelGiderYok", "partTimeYok"),
  kalip("subeSeciliDevir", oldugu),
  kalip("herKisiKendiSubesinin", personelEk),
  personelEk,
  ekli(kalip("yemekKartiDokumu", liste("; ", "; ", yemekParcasi)), "tamZamanlilarKendiSubesinin"),
  kalip("partTimeSayisi", sayi),
  kalip("partTimeDokumu", liste(" · ", " · ", partTimeKisi)),
  kalip("stopajHesabi", sayi, varsa(sayi), sayi, varsa(kalip("gunPayi", sayi, sayi))),
  kalip("posDokumu", liste("; ", "; ", posParcasi)),
  kalip("kartPayiKasa", sayi, varsa(kalip("yemekKartiHaric", sayi))),
  kalip("kartPayiElle", sayi, sayi),
  kalip("kartliOranElle", sayi),
  kalip("kartliOranAyar", sayi),
  kalip("iadeHesabi", sayi, sayi, sayi, sayi),
  genelPay,
);

// ---- Hücre uyarıları

const ikiz = ilki(kalip("ikizHarcama", oldugu), kalip("ikizFatura", oldugu), kalip("ikizElle", oldugu));
const bordroYili = kalip("bordroTahmini", oldugu);
const iseBaslama = kalip("iseBaslamaVarsayim", ilki(kalip("iseBaslamaSayi", sayi), kalip("iseBaslamaAdlar", oldugu)));
const UYARI = ilki(
  kalip("partTimeBagsizSayi", sayi),
  (s) => kalipCevir(personelUyariMetin.tr.baglantisizNeden, personelUyariMetin.en.baglantisizNeden, s),
  kalip("kanalsizKomisyonFaturasi", oldugu),
  kalip("stopajIkiz", oldugu),
  kalip("ikizUyarisi", liste(/(?<=\)), (?=harcama olarak|faturası da|Gelir-gider)/, ", ", ikiz)),
  // Yılın değerleri ile işe başlama uyarısı aynı hücrede yan yana
  (s) => {
    const i = s.indexOf("). ");
    const [a, b] = i < 0 ? [null, null] : [bordroYili(s.slice(0, i + 2)), iseBaslama(s.slice(i + 3))];
    return a !== null && b !== null ? `${a} ${b}` : null;
  },
  bordroYili,
  iseBaslama,
);

// ---- Hücre

const etiketEN = (t: string): string | undefined => {
  if (t === pnlSabitMetin.tr.etiket.tahmini) return pnlSabitMetin.en.etiket.tahmini;
  const y = malMaliyetiMetin.tr.yontem;
  const k = (Object.keys(y) as (keyof typeof y)[]).find((a) => y[a] === t);
  return k && malMaliyetiMetin.en.yontem[k];
};

/** Hücre okuyanın dilinde: etiketi, açıklaması ve uyarısı; tutarı, kullanıcının notu ve öbür alanları olduğu gibi */
export function pnlHucresi(cell: PnlCell, dil: Dil): PnlCell {
  if (dil === "tr" || !(cell.info || cell.warn || cell.tag)) return cell;
  return {
    ...cell,
    ...(cell.tag ? { tag: etiketEN(cell.tag) } : {}),
    ...(cell.info ? { info: ACIKLAMA(cell.info) ?? undefined } : {}),
    // Uyarının kendisi kaybolmaz: tanınmayanın yerine genel cümle
    ...(cell.warn ? { warn: UYARI(cell.warn) ?? pnlSabitMetin.en.taninmayanUyari } : {}),
  };
}
