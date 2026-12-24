"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";

import { authButton } from "@/app/giris/auth-ui";
import { girisMetin } from "@/app/giris/giris-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import type { TokenStatus } from "@/server/auth/tokens";

import { girisAdresi } from "./keys";

export type ProblemStatus = Exclude<TokenStatus, "ok"> | "invalid";

type Sorun = keyof typeof girisMetin.tr.sorun;
const TEXT: Record<ProblemStatus, readonly [baslik: Sorun, metin: Sorun]> = {
  invalid: ["gecersiz", "gecersizNot"],
  used: ["kullanildi", "kullanildiNot"],
  expired: ["sureDoldu", "sureDolduNot"],
  blocked: ["cokDeneme", "cokDenemeNot"],
  inactive: ["pasif", "pasifNot"],
};

/** Kullanılamayan bağlantı: neden ve ne yapılacağı, giriş sayfasına düğme */
export function TokenProblem({ status }: { status: ProblemStatus }) {
  const m = useMetin(girisMetin);
  const dil = useDil();
  const [baslik, metin] = TEXT[status];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-lg bg-[#fdf3f2] dark:bg-bad-soft px-4 py-3.5">
        <CircleAlert className="mt-0.5 size-5 shrink-0 text-[#c82014] dark:text-bad" aria-hidden />
        <div className="min-w-0">
          <h2 className="text-base font-bold text-black/90">{m.sorun[baslik]}</h2>
          <p className="mt-1 text-[15px] leading-6 text-black/70">{m.sorun[metin]}</p>
        </div>
      </div>
      <Link href={girisAdresi(dil)} className={`${authButton} w-full sm:ml-auto sm:w-auto`}>
        {m.sorun.giriseGit}
      </Link>
    </div>
  );
}
