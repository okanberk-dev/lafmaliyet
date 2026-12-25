import type { NextRequest } from "next/server";

import { BRANCH_PARAM } from "@/lib/branches";
import { ciktiHata } from "@/lib/cikti-hata-metin";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { businessDate } from "@/lib/cash-report";
import { isMonthKey, prevMonth } from "@/lib/closed-period";
import { can } from "@/lib/roles";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { withBranchScope, adresKapsami } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { istekDili } from "@/server/dil";
import { PaketKapali, packageFile } from "@/server/muhasebe/paket";

/**
 * Muhasebe paketi (docs/MUHASEBE-PAKETI.md): ayın faturaları, harcamaları, kasa raporları, yazarkasa Z KDV dökümü ve
 * sabit giderleri tek .xlsx'te. Yalnız yönetici (muhasebeci rolü 4 Aralık 2026'da kaldırıldı). `?ay=YYYY-MM`; verilmezse
 * geçen ay (iş gününe göre). `?sube=` verilirse (şube seçiliyken ekranın indirme bağlantısı) o şubenin paketi (şube
 * ayrımı parça 6), verilmezse bütün şubeler.
 */
export const GET = kapsamliRota(async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  // yönetici-kapsamı: sube kişinin şubeleri (adresKapsami); şubesiz kayıt yalnız işletme geneli onunsa (kıskaç)
  const kapsamKapali = kapsamKapisi(user, "sube");
  if (kapsamKapali) return kapsamKapali;
  const dil = await istekDili();
  // Yalnız yönetici (docs/ROLLER.md › "muhasebe.oku")
  if (!user || !can(user.role, "muhasebe.oku")) return Response.json({ error: ciktiHata(dil).yoneticiGerekli }, { status: 403 });
  const raw = request.nextUrl.searchParams.get("ay");
  const month = raw && isMonthKey(raw) ? raw : prevMonth(businessDate().slice(0, 7));
  const rawBranch = request.nextUrl.searchParams.get(BRANCH_PARAM);
  // Tanınmayan ya da pasif şube "Tümü"ne düşer (parseBranchScope); müdür bu uca giremez (muhasebe.oku)
  // Tek şubeli kapsamda "Tümü" o şubedir: para birimi kapısı kütüğü ister
  const branches = rawBranch || kapsamliMi(user) ? await listBranches() : [];
  // Şube verilmezse "Tümü"; kapsamlı yöneticide şubelerinin toplamı
  const scope = await adresKapsami(rawBranch, branches);
  // Para birimi Türk lirası olmayan şubenin paketi henüz yok (P6; src/lib/cikti-para.ts): 409 ve açıklama, dosya yok
  const kapali = yabanciKapsamKapali("dosya:/api/muhasebe/paket", scope, branches, dil);
  if (kapali) return kapaliDosya(kapali);
  try {
    const file = await withBranchScope(scope, () => packageFile(month, new Date(), scope));
    return new Response(file.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof PaketKapali) return kapaliDosya(yabanciKapsamKapali("dosya:/api/muhasebe/paket", scope, await listBranches(), dil) ?? e.message);
    console.error("[muhasebe] paket hazırlanamadı", e);
    return new Response(ciktiHata(dil).paketHazirlanamadi, {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
});

/**
 * Kapalı dosyanın yanıtı: 409 ve düz metin, dosya yok (açıklamalı bir .xlsx başarılı indirme sanılırdı; uçların öteki
 * hataları da düz metindir, 500). Paneldeki bağlantılar `download` taşır ve tarayıcı bu metni göstermez: kullanıcı metni
 * ekranda okur, bağlantıyı çizen ekran aynı kapıyı sorup bağlantı yerine metni çizer (src/components/panel/kapali-dosya.tsx).
 * Uç yine reddeder: elle yazılan adres ve başka çağıran dosyayı Türk lirasıyla alamaz
 */
function kapaliDosya(metin: string): Response {
  return new Response(metin, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
