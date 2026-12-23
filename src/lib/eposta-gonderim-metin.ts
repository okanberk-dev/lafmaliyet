/**
 * E-postanın neden gitmediği (src/server/notify/resend-http.ts). Türkçesi gönderim günlüğünde ve raporun satırında saklanır;
 * okuyanın dilinde src/lib/staff-errors.ts › epostaNedeni gösterir
 */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const epostaGonderimMetin = katalog("e-posta gönderimi", {
  tr: {
    adresYok: "Bildirim adresi yok.",
    sureYetmedi: "Süre yetmedi; e-posta gönderilmedi.",
    belirsiz: "Resend yanıt vermedi; e-posta yine de gitmiş olabilir.",
    denemeModu: "Resend hesabı deneme modunda: yalnız hesabın kendi adresine gönderebiliyor.",
    anahtarGecersiz: "Resend API anahtarı geçersiz ya da yetkisiz (RESEND_API_KEY).",
    gonderenGecersiz: "Gönderen adresi geçerli biçimde değil (Ad <ad@alanadi.com>).",
    aliciGecersiz: "Alıcı adresi geçerli biçimde değil.",
    kotaDoldu: "Resend gönderim kotası doldu; kota yenilenince yeniden deneyin.",
    cokIstek: "Resend şu an çok fazla istek alıyor; biraz sonra yeniden deneyin.",
    yanitVermiyor: "Resend şu an yanıt vermiyor; biraz sonra yeniden deneyin.",
    alanAdiDogrulanmamis: (alanAdi: string) => `${alanAdi} alan adı Resend'de doğrulanmamış; bu adresten e-posta çıkmaz. Doğrulanmış bir gönderen adresi yazın.`,
    ulasilamadi: (hata: string) => `Resend'e ulaşılamadı: ${hata}`,
    kabulEtmedi: (durum: string | number) => `Resend iletiyi kabul etmedi (HTTP ${durum}).`,
    kabulEtmediNeden: (durum: string | number, neden: string) => `Resend iletiyi kabul etmedi (HTTP ${durum}): ${neden}`,
  },
  en: {
    adresYok: "There is no address to send to.",
    sureYetmedi: "Time ran out; the email wasn’t sent.",
    belirsiz: "Resend didn’t respond; the email may still have been sent.",
    denemeModu: "The Resend account is in test mode: it can only send to the account’s own address.",
    anahtarGecersiz: "The Resend API key is invalid or not authorised (RESEND_API_KEY).",
    gonderenGecersiz: "The sender address isn’t in a valid format (Name <name@example.com>).",
    aliciGecersiz: "The recipient address isn’t in a valid format.",
    kotaDoldu: "The Resend sending quota is used up; try again when it renews.",
    cokIstek: "Resend is getting too many requests right now; try again a little later.",
    yanitVermiyor: "Resend isn’t responding right now; try again a little later.",
    alanAdiDogrulanmamis: (alanAdi) => `The domain ${alanAdi} isn’t verified in Resend; no email can go out from this address. Enter a verified sender address.`,
    ulasilamadi: (hata) => `Resend couldn’t be reached: ${hata}`,
    kabulEtmedi: (durum) => `Resend didn’t accept the message (HTTP ${durum}).`,
    kabulEtmediNeden: (durum, neden) => `Resend didn’t accept the message (HTTP ${durum}): ${neden}`,
  },
});
hatalariKaydet(epostaGonderimMetin);
