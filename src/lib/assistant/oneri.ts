/*
 * Asistanın öneri modu (Asistan 2, AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20; tasarım docs/planlar/asistan-2.md § 4.8). Saf
 * (tarayıcı ve sunucu ortak kullanır; tests/asistan-oneri.test.ts): hangi işleme öneri bağlanabilir, önerinin kimliği,
 * günlük sınır ve 7 günlük susturma, sohbete düşen mesajlar.
 *
 * Akış: İçgörüler kartındaki içgörü (src/lib/calc/icgoruler.ts) bir işlem sözleşmesine bağlı girdi taslağı taşır ("Latte M
 * fiyatı 85 ₺ → 95 ₺"; fiyat motorun önerdiği). Sunucu kişinin öneri kaydını okur (assistant_suggestions): kapatılan ya da
 * onaylanan öneri ve gösterildikten sonra ürünün fiyatı (hangi yoldan olursa olsun) değişen öneri 7 gün gelmez, kişiye günde
 * en çok 3 farklı öneri gösterilir (gösterildiği gün sayılır). Kullanıcı "Kartı aç"a basınca sunucu taslağın motorun bugünkü
 * önerisi olduğunu denetler ve kart sözleşmenin kendi önizlemesiyle açılır (plan.ts planOp; model çağrısı yok), asistanın
 * sohbetine "Asistanın önerisi" diye düşer. Asistan onaysız yazmaz: yazım yalnız kartın Onayla'sında, asıl eylemin kendi
 * yetki, kapalı ay ve mühür denetimleriyle. Kullanıcı fiyatı sohbette düzeltebilir (asistan yeni kart hazırlar; o kart
 * onaylanınca da öneri 7 gün gelmez) ya da Vazgeç'e basar (öneri 7 gün gelmez).
 */

import type { Icgoru, IcgoruOnerisi } from "@/lib/calc/icgoruler";
import type { Dil } from "@/lib/dil";
import { geriOku } from "@/lib/dil/geri-oku";

import { oneriMetin } from "./oneri-metin";
import type { OpName } from "./op-specs";
import type { OpCard, OpStatus } from "./ops";
import type { ChatMessage } from "./protocol";

/** Kişi başına günde en çok bu kadar farklı öneri; kapatılan öneri bu kadar gün gelmez */
export const ONERI_SINIRI = { gunluk: 3, susturGun: 7 } as const;

/**
 * Öneri bağlanabilen işlemler: yalnız sözleşmesi olan (op-contract.ts OP_META; testte denetlenir). Zayi (fire) içgörüsüne
 * öneri bağlanmaz: yazılacak bir şey önermez, bağlantısı Zayi ve ikram ekranıdır
 */
export const ONERI_ISLEMLERI = ["urun_fiyati_degistir"] as const satisfies readonly OpName[];
export type OneriIslemi = (typeof ONERI_ISLEMLERI)[number];

export const isOneriIslemi = (v: unknown): v is OneriIslemi => typeof v === "string" && (ONERI_ISLEMLERI as readonly string[]).includes(v);

/** Kaydın kaynağı: İçgörüler kartı (kalıcı izin ve hafıza, AS1-8, kendi kaynağıyla yazar) */
export const ONERI_KAYNAGI = "icgoru";

/**
 * "Kartı aç"ın sonucu: açılan kart ve motorun BUGÜNKÜ önerisi (sunucu yeniden kurdu; sohbete düşen metin onun) ya da ret
 * metni (hiçbir şey yazılmadı)
 */
export type OneriSonucu = { ok: true; card: OpCard; oneri: IcgoruOnerisi } | { ok: false; message: string };

/**
 * Şeridin düğmelerinin sunucu eylemleri (src/server/actions/asistan-onerisi.ts). Sayfa (sunucu) kartın içine prop olarak
 * verir: İçgörüler kartı sunucu modülü içe aktarmaz, eylem verilmeyen yerde (Bugün'ün kısa hâli) şerit çizilmez
 */
export interface OneriEylemleri {
  ac(oneri: unknown): Promise<OneriSonucu>;
  kapat(oneri: unknown): Promise<{ ok: true } | { ok: false; message: string }>;
}

/** Kartın ve sohbetin başlığı */
export const ONERI_BASLIGI = oneriMetin.tr.baslik;

// Ret metinleri Türkçe döner; okuyanın diline eylem çevirir (src/server/actions/asistan-onerisi.ts, cozHata)
const RET = oneriMetin.tr.ret;
export const ONERI_SUSTURULDU = RET.susturuldu(ONERI_SINIRI.susturGun);
export const ONERI_UYGULANDI = RET.uygulandi(ONERI_SINIRI.susturGun);
export const ONERI_FIYAT_DEGISTI = RET.fiyatDegisti(ONERI_SINIRI.susturGun);
export const ONERI_SINIR_DOLDU = RET.sinirDoldu(ONERI_SINIRI.gunluk);
export const ONERI_ACILAMADI = RET.acilamadi;
/** Motor bugün bu taslağı önermiyor (fiyat ya da maliyet sayfa açıkken değişti): kart açılmaz */
export const ONERI_GUNCEL_DEGIL = RET.guncelDegil;

/**
 * Önerinin kimliği: sözleşme ve konu (ürünün adı, Türkçe harf ve büyük-küçük farkı gözetilmeden, ve boyu). Tutar kimliğe
 * girmez: önerilen fiyat değişse de kapatılan öneri 7 gün gelmez
 */
export interface OneriKimligi {
  islem: string;
  konu: string;
}

/** Ad katlanır: Türkçe küçük harf, ı → i, aksanlar yok (sunucunun ad eşlemesiyle aynı kural; istemcide de çalışır) */
const katla = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function oneriKimligi(o: { islem: string; girdi: { urun: string; boy?: string } }): OneriKimligi {
  return { islem: o.islem, konu: `${katla(o.girdi.urun)}|${o.girdi.boy ?? ""}` };
}

const metin = (k: OneriKimligi) => `${k.islem}\u0000${k.konu}`;

/** İki kimlik aynı öneri mi */
export const ayniOneri = (a: OneriKimligi, b: OneriKimligi): boolean => metin(a) === metin(b);

/** Kişinin öneri kaydının bir satırı (sunucu okur: assistant_suggestions + açılan kartın durumu) */
export interface OneriKaydi extends OneriKimligi {
  /** Gösterildiği iş günü */
  gun: string;
  /** O gün ilk gösterildiği an (satırın açıldığı an) */
  gosterildi: Date;
  /** Kişi Kapat'a bastı */
  kapatildi: Date | null;
  /** Kartı açıldıysa ne zaman ve kartın (assistant_ops) bugünkü durumu */
  acildi: Date | null;
  kartDurumu: OpStatus | null;
}

/**
 * Önerinin konusunun değiştiği an: ürün fiyatı önerisinde ürünün (ad ve boy) satış fiyatının değiştiği an (sunucu
 * `product_prices`'tan okur: fiyatı yazan her yol satır düşer; kart, sohbette açılan başka kart, Ürünler, Fiyatlar, site)
 */
export interface FiyatDegisimi extends OneriKimligi {
  at: Date;
}

/** Ürünün fiyat değişikliği → ürün fiyatı önerisinin kimliğiyle (önerinin konusu ürünün adı ve boyu) */
export const fiyatDegisimi = (p: { urun: string; boy: string; at: Date }): FiyatDegisimi => ({
  ...oneriKimligi({ islem: "urun_fiyati_degistir" satisfies OneriIslemi, girdi: { urun: p.urun, boy: p.boy } }),
  at: p.at,
});

/**
 * Onaylanan kartın durumları (Onayla'ya basıldı: yazılıyor, yapıldı, sonucu bilinmiyor, geri alınıyor, geri alındı). Yazım
 * yapılamayan (failed) ve süresi dolan kart onaylanmış sayılmaz
 */
const ONAYLANAN: ReadonlySet<OpStatus> = new Set<OpStatus>(["running", "done", "unknown", "undoing", "undone"]);

export type SusturmaNedeni = "kapatildi" | "uygulandi" | "degisti";

/**
 * Öneri neden susturulmuş: son 7 günde kapatıldı ya da açılan kartında Vazgeç'e basıldı ("kapatildi"), açılan kartı
 * onaylandı ("uygulandi") ya da öneri gösterildikten sonra konusu (ürünün fiyatı) son 7 günde değişti ("degisti"; `fiyatlar`).
 * Onaylanan öneri de, fiyatı başka yoldan değiştirilen öneri de 7 gün gelmez: zammı fiyata yansıtan fiyat (motorun "zammın
 * payı", price-impact.ts keepPrice) ürünün BUGÜNKÜ fiyatından kurulur, fiyat değişince öneri yeni fiyattan yukarı kayıp aynı
 * dayanakla geri gelirdi; kişi öneriye fiyatla yanıt verdi (öneri kartı, sohbette açılan başka kart, eski kart, Ürünler,
 * Fiyatlar). Süresi dolan ya da yazılamayan kart susturmaz; öneri gösterilmeden önceki fiyat değişikliği susturmaz.
 * Birden çok neden varsa kapatma, sonra onay. Susturulmamışsa null
 */
export function susturmaNedeni(kayitlar: readonly OneriKaydi[], k: OneriKimligi, now: Date, fiyatlar: readonly FiyatDegisimi[] = []): SusturmaNedeni | null {
  const sinir = now.getTime() - ONERI_SINIRI.susturGun * 86_400_000;
  const m = metin(k);
  const ayni = kayitlar.filter((r) => metin(r) === m);
  let neden: SusturmaNedeni | null = null;
  for (const r of ayni) {
    const acik = r.acildi !== null && r.acildi.getTime() > sinir;
    if ((r.kapatildi !== null && r.kapatildi.getTime() > sinir) || (acik && r.kartDurumu === "cancelled")) return "kapatildi";
    if (acik && r.kartDurumu !== null && ONAYLANAN.has(r.kartDurumu)) neden = "uygulandi";
  }
  if (neden) return neden;
  const degisti = fiyatlar.some((f) => metin(f) === m && f.at.getTime() > sinir && ayni.some((r) => r.gosterildi.getTime() < f.at.getTime()));
  return degisti ? "degisti" : null;
}

/** Öneri susturulmuş mu (susturmaNedeni) */
export const susturuldu = (kayitlar: readonly OneriKaydi[], k: OneriKimligi, now: Date, fiyatlar: readonly FiyatDegisimi[] = []): boolean =>
  susturmaNedeni(kayitlar, k, now, fiyatlar) !== null;

/** Bugün gösterilen farklı öneriler */
const bugunku = (kayitlar: readonly OneriKaydi[], gun: string) => new Set(kayitlar.filter((r) => r.gun === gun).map(metin));

/** İçgörünün önerisi çıkarılmış hâli (öteki alanlar aynı) */
export function onerisiz(x: Icgoru): Icgoru {
  if (!x.oneri) return x;
  const rest = { ...x };
  delete rest.oneri;
  return rest;
}

/**
 * Kişiye gösterilecek öneriler (sıralı içgörülerden, sırayla): sözleşmesi olmayan, susturulmuş (`fiyatlar`: susturmaNedeni)
 * ve aynı öneriyi ikinci kez taşıyan içgörünün önerisi düşer; bugün gösterilmiş öneri kalır; yeni öneri günün sınırı dolana
 * dek eklenir. `yeni`: bugün ilk kez gösterilecekler (sunucu kayda yazar)
 */
export function oneriSecimi(
  items: readonly Icgoru[],
  kayitlar: readonly OneriKaydi[],
  gun: string,
  now: Date,
  fiyatlar: readonly FiyatDegisimi[] = [],
): { items: Icgoru[]; yeni: OneriKimligi[] } {
  const bugun = bugunku(kayitlar, gun);
  let kalan = Math.max(0, ONERI_SINIRI.gunluk - bugun.size);
  const verilen = new Set<string>();
  const yeni: OneriKimligi[] = [];
  const out = items.map((x) => {
    if (!x.oneri) return x;
    if (!isOneriIslemi(x.oneri.islem)) return onerisiz(x);
    const k = oneriKimligi(x.oneri);
    const m = metin(k);
    if (verilen.has(m) || susturuldu(kayitlar, k, now, fiyatlar)) return onerisiz(x);
    if (!bugun.has(m)) {
      if (kalan <= 0) return onerisiz(x);
      kalan--;
      yeni.push(k);
    }
    verilen.add(m);
    return x;
  });
  return { items: out, yeni };
}

const SUSTURMA_METNI: Record<SusturmaNedeni, string> = { kapatildi: ONERI_SUSTURULDU, uygulandi: ONERI_UYGULANDI, degisti: ONERI_FIYAT_DEGISTI };

/** Kartı açılabilir mi: susturulmuşsa ya da bugün gösterilmemiş öneride günün sınırı dolduysa ret metni, değilse null */
export function oneriAcilisi(kayitlar: readonly OneriKaydi[], k: OneriKimligi, gun: string, now: Date, fiyatlar: readonly FiyatDegisimi[] = []): string | null {
  const neden = susturmaNedeni(kayitlar, k, now, fiyatlar);
  if (neden) return SUSTURMA_METNI[neden];
  const bugun = bugunku(kayitlar, gun);
  if (!bugun.has(metin(k)) && bugun.size >= ONERI_SINIRI.gunluk) return ONERI_SINIR_DOLDU;
  return null;
}

/** Türkçe yazılmış tutar İngilizce ayraçlarla: "1.250,50 ₺" → "1,250.50 ₺" */
const ayracEN = (tutar: string) => tutar.replace(/[.,]/g, (c) => (c === "." ? "," : "."));

/**
 * Önerinin gösterilen iki cümlesi okuyanın dilinde. Motorun metni Türkçedir (içgörünün geri kalanı gibi); İngilizcesi aynı
 * ürün adı ve tutarlarla yeniden kurulur. Tanınmayan cümle olduğu gibi kalır. Karta giden girdi bu metinlerden gelmez
 */
export function oneriMetni(o: Pick<IcgoruOnerisi, "metin" | "neden">, dil: Dil): { metin: string; neden: string } {
  if (dil === "tr") return { metin: o.metin, neden: o.neden };
  const { tr, en } = oneriMetin;
  const f = geriOku(tr.fiyat, o.metin);
  return {
    metin: f ? en.fiyat(f[0], ayracEN(f[1]), ayracEN(f[2])) : o.metin,
    neden: o.neden === tr.neden.zam ? en.neden.zam : o.neden === tr.neden.hedef ? en.neden.hedef : o.neden,
  };
}

/**
 * Kart açılınca sohbete düşen iki mesaj: kullanıcının dokunuşu (soru olarak; asistan sonraki turda bilsin) ve asistanın
 * önerisi, kartıyla. Model çağrılmaz; metin ve kartı sunucu yazdı
 */
export function oneriMesajlari(o: Pick<IcgoruOnerisi, "metin" | "neden">, card: OpCard, dil: Dil = "tr"): ChatMessage[] {
  const m = oneriMetin(dil);
  const { metin, neden } = oneriMetni(o, dil);
  return [
    { role: "user", text: m.soru(metin) },
    { role: "assistant", text: m.yanit(metin, neden, ONERI_SINIRI.susturGun), cards: [{ card, status: "pending" }] },
  ];
}
