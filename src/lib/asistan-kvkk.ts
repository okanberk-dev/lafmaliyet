/*
 * Sesli ve yazılı asistanın kısa aydınlatma metni (KVKK; docs/ASISTAN-SES.md › Aydınlatma metni). Tek kaynak: Ayarlar ›
 * Asistan bu metni gösterir; asistan sekmesi de (görüşme başlamadan, katlanır notta) aynı metni kullanır. Saf ve istemci güvenli: sunucu
 * modülü içe aktarmaz. Görünen metinde işletmeye özel ad ve eski panel adı yok (testle kilitli).
 */

export const ASISTAN_KVKK_BASLIGI = "Asistan ve kişisel veriler";

export const ASISTAN_KVKK_METNI: readonly string[] = Object.freeze([
  "Asistana yazdıklarınız ya da söyledikleriniz ve asistanın panelden okuduğu yanıtlar, konuşmayı yürüten üçüncü taraf ses hizmetine (ElevenLabs) ve onun dil modeline gider.",
  "Görüşmenin yazı dökümü 90 gün saklanır, sonra kendiliğinden silinir; ses kaydı saklanmaz. Dökümleri yalnız yönetici görür.",
  "Kişi başı ücret, maaş ve maaş ödemeleri, PIN, ödeme listesi ve kasadan çıkan para asistana hiç verilmez. Kira ve fatura hatırlatıcıları ile tedarikçi faturaları (tutar, vade, ödendi bilgisi) yöneticiye yanıt verirken asistana gider.",
  "Ayrıntılı analiz için Panel asistanını kullanın.",
]);
