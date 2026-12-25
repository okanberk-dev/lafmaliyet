import { sesMetin } from "@/lib/asistan-ses/ses-metin";

/*
 * Sesli ve yazılı asistanın kısa aydınlatma metni (KVKK; docs/ASISTAN-SES.md › Aydınlatma metni). Tek kaynak: Ayarlar ›
 * Asistan bu metni gösterir; asistan sekmesi de (görüşme başlamadan, katlanır notta) aynı metni kullanır. Saf ve istemci güvenli: sunucu
 * modülü içe aktarmaz. Görünen metinde işletmeye özel ad ve eski panel adı yok (testle kilitli).
 */

export const ASISTAN_KVKK_BASLIGI = sesMetin.tr.kvkk.baslik;

export const ASISTAN_KVKK_METNI: readonly string[] = Object.freeze([...sesMetin.tr.kvkk.maddeler]);
