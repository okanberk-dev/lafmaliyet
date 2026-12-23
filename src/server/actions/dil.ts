"use server";

import { refresh } from "next/cache";

import { requireUser } from "@/server/auth/dal";
import { dilimiYaz, dilSorusunuYanitla } from "@/server/auth/kisi-dili";

import { attempt } from "./util";

/** Hesabım › Dil: kişinin kendi dili ("tr" | "en"; null: seçim yok, bugünkü kural). Sayfa yeni dilde yeniden çizilir */
export async function kisiDiliniKaydet(dil: "tr" | "en" | null) {
  return attempt(async () => {
    const r = await dilimiYaz(await requireUser("kendi"), dil);
    refresh();
    return r;
  });
}

/** Girişteki "Bu hesapta … kullanılsın mı?" sorusunun yanıtı */
export async function dilOnerisiniYanitla(evet: boolean) {
  return attempt(async () => {
    await dilSorusunuYanitla(await requireUser("kendi"), evet);
    refresh();
    return null;
  });
}
