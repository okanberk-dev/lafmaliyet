import "server-only";

import { refresh as nextRefresh } from "next/cache";

import { kaliciIzinBaglami } from "./kalici-izin-baglami";

/**
 * Eylemin yazımından sonra açık ekranın yeniden çizimi (Next'in `refresh()`'i). Kalıcı iznin koşucusu asıl eylemi sabah
 * işinin rotasında çağırır: orada yenilenecek ekran yoktur ve Next'in `refresh()`'i sunucu eylemi dışında fırlatır (yazım
 * olmuşken eylem "yapılamadı" dönerdi). Bu yüzden kalıcı izne açık işlerin eylemleri `refresh`'i buradan alır
 * (tests/asistan-kalici-izin.test.ts kaynakta tutar); olağan istekte davranış aynıdır
 */
export function refresh(): void {
  if (kaliciIzinBaglami()) return;
  nextRefresh();
}
