import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";

import { stageLabel } from "./feed";
import type { OrderFulfillment, OrderStage, SiteOrder } from "./schema";
import { siparisMetin } from "./siparis-metin";

/**
 * Bar ekranından tek dokunuşla sipariş aşaması: kurallar ve metinler (saf; sunucu eylemi, ekran ve testler paylaşır).
 * Panel siparişi kendisi değiştirmez: sitenin imzalı aşama ucuna (`POST /api/panel/orders/stage`) gider; ödeme, stok,
 * sadakat, e-posta ve bildirim sitenin kendi durum makinesinde kalır. Sözleşme sitenin docs/PANEL-ORDERS.md'si, panel
 * tarafı docs/SITE-SIPARIS.md. İsteğin gövdesi ve sitenin yanıtı `stage-request.ts`'te (zod'a dayanır; bu dosya
 * ekranın paketine girdiği için ondan bağımsız kalır).
 *
 * `from` panelin son gördüğü aşamadır (iyimser eşzamanlılık): sipariş arada ilerlediyse site 409 verir ve aynı
 * dokunuş iki kez uygulanmaz; bu yüzden ağ hatasından sonra yeniden denemek güvenlidir.
 */

/** Sitenin aşama ucu */
export const STAGE_PATH = "/api/panel/orders/stage";

export type StageAction = "preparing" | "ready" | "delivered";
export const STAGE_ACTIONS: readonly StageAction[] = ["preparing", "ready", "delivered"];

/**
 * Her işlemin izin verilen başlangıç aşamaları (sitenin kuralıyla aynı): "Hazırlanıyor" yalnız yeniden; hazır (gel-al
 * "Hazır", masa "Masaya götürüldü", kurye "Kuryeye verildi") yeniden de tek dokunuşla; "Teslim edildi" yalnız tezgâhta
 * bekleyen gel-al'da.
 */
export const STAGE_FROM: Record<StageAction, readonly OrderStage[]> = {
  preparing: ["new"],
  ready: ["new", "preparing"],
  delivered: ["ready"],
};

/** İşlem bu aşamadan (ve biliniyorsa bu teslim biçiminde) yapılabilir mi */
export function canAdvance(action: StageAction, from: OrderStage, fulfillment?: OrderFulfillment | null): boolean {
  if (!STAGE_FROM[action]?.includes(from)) return false;
  return action !== "delivered" || !fulfillment || fulfillment === "pickup";
}

/** Hazır düğmesinin adı teslim biçimine göre: gel-al tezgâhta hazır, masa siparişi masaya, kurye siparişi kuryeye */
export const readyLabel = (f: OrderFulfillment, dil: Dil = "tr"): string => {
  const m = siparisMetin(dil);
  return f === "table" ? m.masayaGoturuldu : f === "delivery" ? m.kuryeyeVerildi : m.hazir;
};
export const READY_LABEL: Record<OrderFulfillment, string> = { pickup: readyLabel("pickup", "tr"), table: readyLabel("table", "tr"), delivery: readyLabel("delivery", "tr") };

export interface StageButton {
  action: StageAction;
  label: string;
  /** Kartın birincil (siyah) düğmesi; değilse ikincil (beyaz) */
  primary: boolean;
}

/**
 * Kartın düğmeleri: yeni siparişte "Hazırlanıyor" (ikincil) ve hazır düğmesi (birincil); hazırlanırken yalnız hazır;
 * tezgâhta bekleyen gel-al'da "Teslim edildi". Masa ve kurye siparişi hazır olunca ekrandan kalkar, düğmesi yoktur.
 */
export function stageButtons(order: Pick<SiteOrder, "stage" | "fulfillment">, dil: Dil = "tr"): StageButton[] {
  const m = siparisMetin(dil);
  const ready: StageButton = { action: "ready", label: readyLabel(order.fulfillment, dil), primary: true };
  switch (order.stage) {
    case "new":
      return [{ action: "preparing", label: m.hazirlaniyor, primary: false }, ready];
    case "preparing":
      return [ready];
    case "ready":
      return order.fulfillment === "pickup" ? [{ action: "delivered", label: m.teslimEdildi, primary: true }] : [];
    default:
      return [];
  }
}

/** "#10234"; numara bilinmiyorsa "Sipariş" */
export function orderRef(orderNo: number | null | undefined, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  return orderNo ? `#${orderNo}` : m.siparis;
}

/** Başarı bildirimi: "#10234 hazırlanıyor", "#10234 hazır", "#10234 masaya götürüldü", "#10234 kuryeye verildi", "#10234 teslim edildi" */
export function stageDoneMessage(orderNo: number | null | undefined, action: StageAction, fulfillment?: OrderFulfillment | null, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  const ref = orderRef(orderNo, dil);
  if (action === "preparing") return m.hazirlaniyor2(ref);
  if (action === "delivered") return m.teslimEdildi2(ref);
  return `${ref} ${readyLabel(fulfillment ?? "pickup", dil).toLocaleLowerCase(dil === "en" ? "en-GB" : "tr-TR")}`;
}

/** İşlemin neden olmadığı: bağlantı kapalı, ağ, zaman aşımı ya da sitenin HTTP yanıtı (`error`, 400'de `field`) */
export type StageFailure =
  | { kind: "off" }
  | { kind: "network" }
  | { kind: "timeout" }
  | { kind: "http"; status: number; error?: string | null; field?: string | null };

export const STAGE_OFF_ERROR = zMetin(siparisMetin, (m) => m.laffogatoNetBaglantisiKurulmamisKaraoke);

/** 409: sipariş arada değişti (`now`: şimdiki aşaması, "gone": ekrandan çıkmış, null: bilinmiyor); liste yeniden çekildikten sonra */
export function staleMessage(now: OrderStage | "gone" | null, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  if (now === "gone") return m.siparisBuAradaDegisti;
  if (now) return m.siparisBuAradaDegistiSimdi(stageLabel(now, dil));
  return m.siparisBuAradaDegistiEkran;
}

/** 2xx ama yanıt okunamadı: işlem büyük olasılıkla yapıldı, liste yeniden çekildi */
export const UNREADABLE_MESSAGE = zMetin(siparisMetin, (m) => m.siteninYanitiOkunamadiEkran);

const alanAdlari = (m: typeof siparisMetin.tr): Record<string, string> => ({
  id: m.siparisKimligi,
  action: m.islem,
  from: m.asama,
  actor: m.kullaniciAdi,
  body: m.istekGovdesi,
});

/** Ağ hatasından sonra yeniden denemek güvenli: `from` aynı dokunuşun iki kez uygulanmasını önler */
const tekrar = (dil: Dil) => siparisMetin(dil).tekrarDeneyinSiparisIki;

/** Personelin sipariş aşamasında gördüğü kurulum hatası: anahtar adı, imza ve sitenin sürümü yalnız yöneticiye (E-64) */
export const STAGE_STAFF_ERROR = siparisMetin.tr.siteSorunu(siparisMetin.tr.siparisIlerletilmedi);

/**
 * Hata bağlantının kurulumundan mı (anahtar yok ya da tutmuyor, site güncel değil, panel ile site uyumsuz): personel
 * bunu düzeltemez, yöneticiye haber verir. Ağ, zaman aşımı, "sipariş bu arada değişti" (409), "sipariş artık ekranda
 * değil" (JSON'lu 404) ve sitenin veritabanının kısa kesintisi (503 `unavailable`) değil: onlar yeniden denenir.
 */
export function isStageSetupFailure(failure: StageFailure): boolean {
  if (failure.kind === "off") return true;
  if (failure.kind !== "http") return false;
  if (failure.status === 409) return false;
  if (failure.status === 404) return !failure.error;
  if (failure.status === 503) return failure.error !== "unavailable";
  return true;
}

/**
 * İşlem olmayınca bar ekranında gösterilen metin. Personel (`role` "staff") kurulum hatasında sabit metni görür
 * (STAGE_STAFF_ERROR); yönetici ayrıntıyı.
 */
export function stageFailureMessage(failure: StageFailure, role: Role = "admin", dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  // yönetici-kapsamı: muaf yalnız metin
  if (role !== "admin" && isStageSetupFailure(failure)) return m.siteSorunu(m.siparisIlerletilmedi);
  if (failure.kind === "off") return m.laffogatoNetBaglantisiKurulmamisKaraoke;
  if (failure.kind === "timeout") return m.site8SaniyedeYanit(tekrar(dil));
  if (failure.kind === "network") return m.siteyeUlasilamadi(tekrar(dil));
  switch (failure.status) {
    case 400:
      return m.siteIstegiKabulEtmedi(alanAdlari(m)[failure.field ?? ""] ?? failure.field ?? m.gecersizAlan);
    case 401:
      return m.imzaReddedildiIkiProjedeki;
    case 404:
      // Uç varsa site JSON ve `error` döner; yoksa (site güncel değil) Next'in 404 sayfası gelir
      return failure.error ? m.siparisSitedeBulunamadiYa : m.sitedeSiparisIlerletmeUcu;
    case 409:
      return staleMessage(null, dil);
    case 413:
      return m.siteIstegiCokBuyuk;
    case 503:
      return failure.error === "not_configured"
        ? m.sitedeKaraokeSyncSecret
        : m.siteninVeritabaniSuAn(tekrar(dil));
    default:
      return m.siteYanitVermediHttp(failure.status, tekrar(dil));
  }
}
