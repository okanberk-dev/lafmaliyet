/**
 * Doğrulama hatasının iletisi: şemada kendi iletisi yazılmışsa o (`zMetin`; İngilizcesi kayıt defterinden), yazılmamışsa zod'un
 * İngilizce cümlesi yerine "Not: en çok 60 karakter olabilir." Kişinin göremediği alanda (kimlik, sürüm) düzeltilecek bir
 * şey yoktur: sayfayı yenilemesi söylenir. Yalnız kural ve sınır yazılır, girilen değer yazılmaz. Test: tests/zod-iletisi.test.ts
 */

import type { z } from "zod";

import { cozHata } from "./hata";
import { dilYereli, type Dil } from "./index";
import { zodMetin } from "./zod-metin";

/** zod'un kendi cümleleri (node_modules/zod/v4/locales/en.js); panelin iletileri şemada Türkçe yazılır */
const ZOD_CUMLESI = /^(?:Too (?:big|small): expected|Invalid (?:input|option|string|number|key in|value in|discriminator)|Unrecognized keys?:|Invalid [A-Za-z0-9 .-]+$)/;

export function zodIletisi(issue: z.core.$ZodIssue | undefined, dil: Dil): string {
  if (!issue) return zodMetin(dil).sayfa;
  if (issue.message && !ZOD_CUMLESI.test(issue.message)) return cozHata(issue.message, dil);
  const m = zodMetin(dil);
  const alan = [...issue.path].reverse().find((p) => typeof p === "string");
  const ad = alan !== undefined && Object.hasOwn(m.alan, alan) ? m.alan[alan as keyof typeof m.alan] : null;
  const kural = kuralMetni(issue, dil);
  // Uzunluk ve boşluk kişinin yazdığı bir alandandır, adı bilinmese de; ötekinde neyi düzelteceği söylenemez
  if (!ad && !(issue.code === "too_big" || issue.code === "too_small")) return m.sayfa;
  return `${ad ?? m.bilinmeyen}: ${kural}`;
}

function kuralMetni(issue: z.core.$ZodIssue, dil: Dil): string {
  const m = zodMetin(dil).kural;
  const yaz = (n: number | bigint) => n.toLocaleString(dilYereli(dil));
  switch (issue.code) {
    case "too_big":
      if (issue.origin === "string") return m.enCokHarf(yaz(issue.maximum));
      if (issue.origin === "array" || issue.origin === "set") return m.enCokSatir(yaz(issue.maximum));
      return issue.inclusive === false ? m.kucuk(yaz(issue.maximum)) : m.enCok(yaz(issue.maximum));
    case "too_small":
      if (issue.origin === "string") return Number(issue.minimum) <= 1 ? m.bos : m.enAzHarf(yaz(issue.minimum));
      if (issue.origin === "array" || issue.origin === "set") return m.enAzSatir(yaz(issue.minimum));
      return issue.inclusive === false ? m.buyuk(yaz(issue.minimum)) : m.enAz(yaz(issue.minimum));
    case "invalid_type":
      return issue.expected === "number" || issue.expected === "int" ? m.sayi : m.bos;
    case "invalid_format":
      return m.yazilis;
    default:
      return m.gecersiz;
  }
}
