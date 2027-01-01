import type { Role } from "@/lib/constants";
import { VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { adminLevel } from "@/lib/roles";
import { zilMetin } from "@/lib/zil-metin";

/**
 * Zilin okunamayan bölümleri (denetim bulgu 88). Zil bölüm bölüm paralel okunur; Neon uyanırken bir okuma zaman aşımına
 * düşerse o bölüm önceden sessizce boş görünürdü: eksik kasa raporu, geciken kontrol listesi, onay isteği ya da "sabah
 * işi çalışmadı" uyarısı kaybolur, menü "Dikkat isteyen bir şey yok" diyebilirdi. Artık düşen her bölüm kendi grubunda
 * tek bir "{Grup} yüklenemedi" satırı bırakır; aynı gruptan birden çok kaynak düşerse satır birdir, gövdesi neyin
 * okunamadığını sayar. Satır okunmamış sayılmaz (geçici; rozeti şişirmez), kimliği grup ve günden türer. Maliyet modeli
 * ("Maliyet uyarıları yüklenemedi") ve ödemeler ("Ödemeler yüklenemedi") kendi satırlarını zaten koyar
 * (src/server/actions/notifications.ts modelFailed, paymentsFailedRow).
 */

/** Zilin bir kaynağı: grubu ve satırın bağlantısı; gövdedeki adı zilMetin.okunamadi.ne'de (`personelde`: personelinki ayrı) */
const PARTS = {
  hatirlatici: { group: "hatirlatici", href: "/panel/hatirlaticilarim" },
  recete: { group: "onay", personelde: true, href: { admin: "/panel/onaylar", staff: "/panel/receteler#onerilerim" } },
  istek: { group: "onay", personelde: true, href: { admin: "/panel/onaylar", staff: "/panel/kasa#isteklerim" } },
  bekletme: { group: "onay", href: "/panel/onaylar" },
  zayi: { group: "onay", personelde: true, href: { admin: "/panel/onaylar", staff: "/panel/zayi" } },
  karaoke: { group: "onay", personelde: true, href: { admin: "/panel/onaylar", staff: "/panel/karaoke" } },
  // Mağaza belgeleri (src/server/bell/magaza.ts): yalnız yönetici ve mağazanın müdürü görür
  magaza: { group: "onay", href: "/panel/magaza/sayim" },
  // Asistanın kalıcı izinleri (src/server/bell/asistan-izni.ts): yalnız izni veren görür
  asistan: { group: "onay", href: "/panel/ayarlar#asistan-izinleri" },
  kasa: { group: "kasa", href: "/panel/kasa" },
  kontrol: { group: "kontrol", href: "/panel/kontrol" },
  fatura: { group: "fatura", href: "/panel/faturalar" },
  komisyon: { group: "fatura", href: "/panel/komisyonlar" },
  sistem: { group: "sistem", href: "/panel/ayarlar" },
  guvenlik: { group: "sistem", href: "/panel/hesap" },
  alici: { group: "sistem", href: "/panel/ayarlar" },
  asilpos: { group: "sistem", href: "/panel/ayarlar#asilpos" },
  fiyatsiz: { group: "uyari", href: "/panel/hammaddeler?durum=fiyatsiz" },
  fiyat: { group: "uyari", href: { admin: "/panel/urunler/fiyatlar?sekme=kasa", staff: "/panel/kasa/fiyatlar" } },
  tukendi: { group: "uyari", href: "/panel/urunler" },
  sayim: { group: "uyari", href: "/panel/sayim" },
  vardiya: { group: "uyari", href: "/panel/vardiya" },
  // Azalan ürünler (src/server/bell/az-kalan.ts): mağazanınki yönetici ve müdürde, kafeninki yalnız yöneticide
  azKalan: { group: "uyari", href: "/panel/magaza/stok" },
  defter: { group: "uyari", href: "/panel/sayim/eldeki" },
  operasyon: { group: "uyari", href: "/panel" },
  belge: { group: "uyari", href: "/panel/personel/belgeler" },
} as const;

export type BellPart = keyof typeof PARTS;
export type BellGroup = (typeof PARTS)[BellPart]["group"];

/** Rolün bağlantısı: yalnız yöneticininki ayrı, öteki her rol personelinkini alır (src/lib/roles.ts › adminLevel) */
const byRole = <T>(v: T | Record<"admin" | "staff", T>, role: Role): T =>
  // yönetici-kapsamı: muaf yalnız metin seçer
  typeof v === "object" && v !== null && "admin" in v ? (v as Record<"admin" | "staff", T>)[adminLevel(role)] : (v as T);

/**
 * Ekranı bu şubede ya da bu kişide açık kaynaklar (`acik`: zilin kapalı ekran süzgeci). Satırdan önce süzülür: mağazada "Onaylar yüklenemedi"
 * reçete önerilerini de sayardı ve bağlantısı grubun ilk kaynağınınki olduğu için satır, mağazanın kendi belgeleri de okunamamışken, süzgeçte
 * bütünüyle düşerdi
 */
export const acikKaynaklar = (parts: readonly BellPart[], role: Role, acik: (href: string) => boolean): BellPart[] => parts.filter((p) => acik(byRole<string>(PARTS[p].href, role)));

/** Zil satırının şekli (src/server/actions/notifications.ts PanelNotification ile aynı) */
export interface FailedBellRow {
  id: string;
  kind: "warning";
  title: string;
  body: string;
  timeLabel: string;
  unread: false;
  href: string;
  group: BellGroup;
}

/**
 * Düşen kaynakların satırları, grup başına bir tane (kaynakların sırası korunur; bağlantı grubun ilk düşen kaynağınınki).
 * Kimlik `okunamadi-{grup}-{gün}`: aynı gün yeniden düşerse aynı satır.
 */
export function failedBellRows(parts: readonly BellPart[], role: Role, day: string, dil: Dil = VARSAYILAN_DIL): FailedBellRow[] {
  const m = zilMetin(dil);
  const { baslik, ne, govde } = m.okunamadi;
  // yönetici-kapsamı: muaf yalnız metin seçer
  const personel = adminLevel(role) !== "admin";
  // dil-sabit: anahtarın eki
  const adi = (p: BellPart) => (personel && "personelde" in PARTS[p] ? ne[`${p}Personel` as keyof typeof ne] : ne[p]);
  const groups = new Map<BellGroup, BellPart[]>();
  for (const p of parts) {
    const g = PARTS[p].group;
    const list = groups.get(g) ?? [];
    if (!list.includes(p)) list.push(p);
    groups.set(g, list);
  }
  return [...groups].map(([group, list]) => {
    const what = list.map(adi);
    const joined = what.length > 1 ? m.ve(what.slice(0, -1).join(", "), what.at(-1)!) : what[0];
    return {
      id: `okunamadi-${group}-${day}`,
      kind: "warning",
      title: group === "onay" && personel ? baslik.onayPersonel : baslik[group],
      body: govde(dil === "tr" ? `${joined.charAt(0).toLocaleUpperCase("tr-TR")}${joined.slice(1)}` : joined),
      timeLabel: "",
      unread: false,
      href: byRole<string>(PARTS[list[0]].href, role),
      group,
    };
  });
}

/** Bir kaynağın düştüğünü bildiren geri çağırma (zilin her bölümü kendi kaynaklarını bununla söyler) */
export type BellFailed = (part: BellPart, error: unknown) => void;

/** Varsayılan geri çağırma: yalnız günlüğe yazar (zilin dışında tek başına çağrılan bölüm için) */
export const logBellFailed: BellFailed = (part, error) => console.error(`Zil: ${part} okunamadı`, error);
