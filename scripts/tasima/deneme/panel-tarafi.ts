// Provada panelin payını panelin kendi kodu yapar (deneme.mjs `tam` bölümü başlatır): derlemenin yazdığı mühürlü satırlar, yeni adresin açılması
// ve yeni veritabanının kapısı. Sonucu tek satır JSON olarak yazar; adres yalnız deneme.mjs'in okuduğu bu satırda bulunur, günlüğe yazılmaz.

import { panelAdresi } from "../../../src/server/db/adres";
import { TASIMA_SATIRI, tasimaSatirlari, yeniVeritabaniKapisi } from "../../predeploy-tasima";

const isler: Record<string, () => unknown> = {
  satirlar: () => {
    const [anahtar, kutu] = tasimaSatirlari({ ...process.env, VERCEL_ENV: "production" });
    return { acik: anahtar.replace(TASIMA_SATIRI.anahtar, ""), kutu: kutu.replace(TASIMA_SATIRI.kutu, "") };
  },
  adres: () => panelAdresi(process.env),
  gecis: () => yeniVeritabaniKapisi(process.env.ADRES!, { ...process.env, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: "deneme" }),
};
void Promise.resolve()
  .then(() => isler[process.argv[2]]())
  .then((sonuc) => console.log(JSON.stringify({ sonuc })), (e: Error) => console.log(JSON.stringify({ hata: e.message })));
