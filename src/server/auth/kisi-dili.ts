import "server-only";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";

import { istekDiliCoz, type Dil } from "@/lib/dil";
import { getDb, schema as s } from "@/server/db";
import { dilOnerisi, dilOnerisiniSil, oturumDiliniYaz } from "@/server/dil-cerez";

import type { CurrentUser } from "./dal";

/**
 * Kişinin kendi dilini yazar (Hesabım ve konsolun kişi menüsü; docs/DIL.md). Yalnız kendi satırı ve yalnız dil: oturum
 * sürümü değişmez, parola istenmez, işlem geçmişine yazılmaz (görünüm tercihi gibi). Bilerek "use server" değil
 */
const zDil = z.enum(["tr", "en"]).nullable();

export async function dilimiYaz(me: CurrentUser, ham: unknown): Promise<{ dil: Dil }> {
  const locale = zDil.parse(ham);
  // yönetici-kapsamı: kendi yalnız kişinin kendi satırı
  await getDb().update(s.users).set({ locale }).where(eq(s.users.id, me.id));
  const dil = istekDiliCoz({ ...me, locale });
  const jar = await cookies();
  oturumDiliniYaz(jar, dil);
  dilOnerisiniSil(jar);
  return { dil };
}

/** Girişteki sorunun yanıtı: "Evet" sorulan dili yazar; iki yanıtta da soru silinir */
export async function dilSorusunuYanitla(me: CurrentUser, evet: unknown): Promise<null> {
  const dil = await dilOnerisi(me);
  if (evet === true && dil) await dilimiYaz(me, dil);
  else dilOnerisiniSil(await cookies());
  return null;
}
