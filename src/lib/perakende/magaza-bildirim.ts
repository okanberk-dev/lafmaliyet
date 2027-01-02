/**
 * Mağaza belgelerinin "onay bekliyor" bildirimi (docs/BILDIRIMLER.md › Mağaza belgeleri, docs/MAGAZA-STOK.md §8): zilin
 * satırları ve telefon bildiriminin metni. Onay bekleyen sayım (kasa farkı hesapladı, durum `incelemede`) ve tamamlanmayı
 * bekleyen stok çıkışı (taslak) yalnız yetkilinin (`stok.onay`: yönetici ve mağazanın kendi müdürü) işidir; personel
 * çıkışı tamamlayamaz, sayımı onaylayamaz. Yalnız sayı, şubenin adı ve bağlantı: para, beklenen, fark ve adet yok (kör sayım).
 * Metinler şubenin dilinde (mağaza ekranlarının kuralı; Bugün'ün mağaza kartıyla aynı cümleler, src/lib/perakende/magaza-gunu.ts).
 *
 * Saf: veritabanına ve Next'e bağlı değil. Veri src/server/bell/magaza.ts (zil) ve src/server/notify/magaza-belge-push.ts
 * (telefon bildirimi).
 */

import { BRANCH_PARAM } from "../branches";
import type { Dil } from "../dil";
import { katalog } from "../dil/katalog";
import { ortakBicim } from "../dil/ortak-bicim";
import type { SubeDili } from "../sube-tipi";
import { magazaGunuMetinleri } from "./magaza-gunu";
import { MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_SAYIM_YOLU, MAGAZA_STOK_CIKISI_YOLU } from "./magaza-ekranlari";

/** Bir mağazanın bekleyen belgeleri: sayısı, tekse kimliği ve en yeni belgenin sürümü (satırın kimliğine girer) */
export interface MagazaBekleyenleri {
  subeId: string;
  subeAdi: string;
  dil: SubeDili;
  sayim: { sayi: number; id: number | null; surum: number };
  cikis: { sayi: number; id: number | null; surum: number };
  /** Tamamlanmayı bekleyen depo transferi; yalnız İç depolar'ı açık mağazada */
  transfer?: { sayi: number; id: number | null; surum: number };
}

/** Zilin satırı (src/server/actions/notifications.ts PanelNotification ile aynı şekil) */
export interface MagazaZilSatiri {
  id: string;
  kind: "warning";
  title: string;
  body: string;
  timeLabel: string;
  unread: true;
  href: string;
  group: "onay";
}

export interface MagazaBildirimMetinleri {
  /** Zilin sayım satırının gövdesi */
  sayimGovde: string;
  /** Zilin çıkış satırının gövdesi (sayıya göre) */
  cikisGovde: (n: number) => string;
  /** Zilin depo transferi satırının başlığı (gövdesi çıkışınki) */
  transfer: (n: string, tek: boolean) => string;
  /** Telefon bildiriminin çıkış başlığı (tek belge) */
  cikisBaslik: string;
  /** Reddedilen gün sonunun müdüre satırı (gunSonuRetSatirlari) */
  gunSonuYazilamadi: string;
  gunSonuYazilamadiGovde: string;
  /** Zilin `onay` grubunun başlığı (onayGrubuBasligi) */
  onaylar: string;
  isteklerim: string;
}

export const MAGAZA_BILDIRIM_METINLERI = katalog<MagazaBildirimMetinleri>("mağaza bildirimi", {
  tr: {
    sayimGovde: "Kasa farkı hesapladı; farkı inceleyip onaylayın.",
    cikisGovde: () => "Okutulan ürünleri denetleyip tamamlayın.",
    transfer: (n) => `${n} depo transferi tamamlanmayı bekliyor`,
    cikisBaslik: "Stok çıkışı tamamlanmanızı bekliyor",
    gunSonuYazilamadi: "Kasanın gün sonu panele yazılamadı",
    gunSonuYazilamadiGovde: "Yöneticiye haber verin; satış sürer",
    onaylar: "Onaylar",
    isteklerim: "İsteklerim",
  },
  en: {
    sayimGovde: "The till has worked out the differences; review and approve them.",
    cikisGovde: (n) => (n === 1 ? "Check the scanned items and complete it." : "Check the scanned items and complete them."),
    transfer: (n, tek) => `${n} stock ${tek ? "transfer" : "transfers"} waiting to be completed`,
    cikisBaslik: "A stock removal is waiting for you to complete it",
    gunSonuYazilamadi: "The till’s end of day was not accepted by the panel",
    gunSonuYazilamadiGovde: "Tell the administrator; you can go on selling",
    onaylar: "Approvals",
    isteklerim: "My requests",
  },
});

export function magazaBildirimMetinleri(dil: string | null | undefined): MagazaBildirimMetinleri {
  return MAGAZA_BILDIRIM_METINLERI[dil === "en" ? "en" : "tr"];
}

/** Zilin mağaza satırlarının kimlik öneki (`magazaZilSatirlari`) */
export const MAGAZA_ZIL_ONEKI = "magaza-";
/** Onaylar'da karar bekleyen isteğin kartı: isteğin sonucunu yazan satır oraya götürmez */
const ISTEK_KARTI = "/panel/onaylar#istek-";

/**
 * Zilin `onay` grubunun başlığı (src/components/panel/notifications.tsx). Yöneticide hep "Onaylar". Öteki rollerde
 * "İsteklerim" (önerilerinin ve isteklerinin sonucu; docs/ONAYLAR.md); ama grupta karar bekleyen satır varsa "Onaylar":
 * satır onun yapacağı iş. Karar bekleyen satır mağazanın belgesi (mağaza müdürü) ya da Onaylar'daki bir istektir (şubenin
 * müdürü; src/server/bell/kasa.ts › onayBekleyenler). Personele ikisi de gitmez. `dil`: zili açanın dili
 */
export function onayGrubuBasligi(role: string, satirlar: readonly { id: string; group?: string | null; href?: string }[], dil: Dil = "tr"): string {
  const m = MAGAZA_BILDIRIM_METINLERI(dil);
  // yönetici-kapsamı: muaf yalnız başlık metni
  if (role === "admin") return m.onaylar;
  return satirlar.some((n) => n.group === "onay" && (n.id.startsWith(MAGAZA_ZIL_ONEKI) || n.href?.startsWith(ISTEK_KARTI))) ? m.onaylar : m.isteklerim;
}

/** Bağlantıya mağazanın seçimi: seçici `?sube=`'yi çereze benimsetir (yönetici "Tümü"deyken de belge açılır) */
export function subeliYol(yol: string, subeId: string): string {
  return `${yol}?${BRANCH_PARAM}=${encodeURIComponent(subeId)}`;
}

/**
 * Zilin satırları, mağazaların sırasıyla: her mağazada önce onay bekleyen sayım, sonra tamamlanmayı bekleyen stok çıkışı ve
 * depo transferi.
 * Bekleyeni olmayan mağaza satır vermez. Başlıkta mağazanın adı (yönetici birden çok mağazayı görür). Tek belge varsa
 * satır doğrudan belgeye, birden çoksa listeye götürür. Kimlik mağazadan, sayıdan ve en yeni belgenin sürümünden: yeni belge
 * gelince (ya da sayım yeniden onaya düşünce) satır yeniden okunmamış olur, aynı durumda okunmuş kalır
 */
export function magazaZilSatirlari(magazalar: readonly MagazaBekleyenleri[]): MagazaZilSatiri[] {
  const out: MagazaZilSatiri[] = [];
  for (const m of magazalar) {
    const g = magazaGunuMetinleri(m.dil);
    const b = magazaBildirimMetinleri(m.dil);
    if (m.sayim.sayi > 0)
      out.push({
        id: `${MAGAZA_ZIL_ONEKI}sayim-${m.subeId}-${m.sayim.sayi}-${m.sayim.surum}`,
        kind: "warning",
        title: `${g.onay(m.sayim.sayi)} · ${m.subeAdi}`,
        body: b.sayimGovde,
        timeLabel: "",
        unread: true,
        href: subeliYol(m.sayim.id ? `${MAGAZA_SAYIM_YOLU}/${m.sayim.id}` : MAGAZA_SAYIM_YOLU, m.subeId),
        group: "onay",
      });
    if (m.cikis.sayi > 0)
      out.push({
        id: `${MAGAZA_ZIL_ONEKI}cikis-${m.subeId}-${m.cikis.sayi}-${m.cikis.surum}`,
        kind: "warning",
        title: `${g.cikis(m.cikis.sayi)} · ${m.subeAdi}`,
        body: b.cikisGovde(m.cikis.sayi),
        timeLabel: "",
        unread: true,
        href: subeliYol(m.cikis.id ? `${MAGAZA_STOK_CIKISI_YOLU}/${m.cikis.id}` : MAGAZA_STOK_CIKISI_YOLU, m.subeId),
        group: "onay",
      });
    const t = m.transfer;
    if (t && t.sayi > 0)
      out.push({
        id: `${MAGAZA_ZIL_ONEKI}transfer-${m.subeId}-${t.sayi}-${t.surum}`,
        kind: "warning",
        title: `${b.transfer(ortakBicim(m.dil).num(t.sayi), t.sayi === 1)} · ${m.subeAdi}`,
        body: b.cikisGovde(t.sayi),
        timeLabel: "",
        unread: true,
        href: subeliYol(t.id ? `${MAGAZA_DEPO_TRANSFERI_YOLU}/${t.id}` : MAGAZA_DEPO_TRANSFERI_YOLU, m.subeId),
        group: "onay",
      });
  }
  return out;
}

/** Telefon bildiriminin metni (src/server/push/send.ts PushMessage'ın `kind` dışındaki alanları) */
export interface MagazaPushMetni {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/**
 * Tek belgenin telefon bildirimi: sayım onaya geldi ya da stok çıkışı tamamlanmayı bekliyor. Başlıkta mağazanın adı, gövdede
 * ne yapılacağı; dokununca belge açılır. Etiket belgeden: aynı belgenin yeni bildirimi telefonda öncekinin yerine geçer
 */
export function magazaPushMetni(o: { tur: "sayim" | "cikis"; belgeId: number; subeId: string; subeAdi: string; dil: string | null | undefined }): MagazaPushMetni {
  const g = magazaGunuMetinleri(o.dil);
  const b = magazaBildirimMetinleri(o.dil);
  const sayim = o.tur === "sayim";
  return {
    title: `${sayim ? g.onay(1) : b.cikisBaslik} · ${o.subeAdi}`,
    body: sayim ? b.sayimGovde : b.cikisGovde(1),
    url: subeliYol(`${sayim ? MAGAZA_SAYIM_YOLU : MAGAZA_STOK_CIKISI_YOLU}/${o.belgeId}`, o.subeId),
    tag: `magaza-belge-${o.belgeId}`,
  };
}

/**
 * Müdüre reddedilen gün sonunun satırı: kaç ret olursa olsun tek satır, nedensiz ve günsüz. Kimlik en yeni retten: yeni bir
 * gün reddedilince satır yeniden okunmamış olur (`retler` en yeni gün önce; src/lib/asilpos/status.ts rejectionBells)
 */
export function gunSonuRetSatirlari(retler: readonly { id: string }[], dil: Dil) {
  if (!retler.length) return [];
  const m = MAGAZA_BILDIRIM_METINLERI(dil);
  return [{ id: `mudur-${retler[0].id}`, kind: "danger" as const, title: m.gunSonuYazilamadi, body: m.gunSonuYazilamadiGovde, timeLabel: "", unread: true, href: "/panel/kasa", group: "kasa" as const }];
}
