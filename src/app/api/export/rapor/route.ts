import type { NextRequest } from "next/server";

import { kabukMetin } from "@/components/panel/kabuk-metin";
import { BRANCH_PARAM, type BranchRow, type BranchScope, toplamdaYokSubeler, tumuMu } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { ciktiHata } from "@/lib/cikti-hata-metin";
import { paraKapaliMetni } from "@/lib/cikti-para";
import { isMonthKey } from "@/lib/closed-period";
import type { Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { epostaMarkasi, hesapMarkasiOf } from "@/lib/eposta-marka";
import { raporDosyaMetin } from "@/lib/rapor-dosya-metin";
import { iscilikGorunumu, raporAyi, raporMu, RAPOR_YOLLARI, type RaporAdi } from "@/lib/rapor-suzgec";
import { can } from "@/lib/roles";
import { spanParam } from "@/lib/sube-karsilastirma";
import { isTuruOf } from "@/lib/sube-tipi";
import { subeYeri, yabanciKayitNotu, yabanciParada } from "@/lib/yabanci-rapor";
import { type CurrentUser, getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { adresKapsami, currentBranchScope, gorunurKutuk, gorunurSubeler, selectedBranchRow, withBranchScope } from "@/server/branch-scope";
import { loadLaborReport } from "@/server/data/iscilik";
import { loadLeakReport } from "@/server/data/kacak";
import { loadLossSummary } from "@/server/data/kayip-onleme";
import { loadBranchCompare } from "@/server/data/sube-karsilastirma";
import { istekDili, magazaDili } from "@/server/dil";
import { paraKapaliHatasi, sayfaIsYeri, seciliSubeTipi } from "@/server/ekran-tipi";
import { dosyaHatasi, dosyaUcu } from "@/server/errors/dosya";
import { seciliPara } from "@/server/para";
import { magazaKacakOku } from "@/server/perakende/kacak";

import { DOSYA_ONEKI } from "../dosya-oneki";
import { raporKitabi, type RaporDosyasi } from "./kitap";
import { iscilikDosyasi, kacakDosyasi, karsilastirmaDosyasi, kayipDosyasi, magazaKacakDosyasi } from "./tablolar";

/**
 * Raporlar'ın ekranlarının dışa aktarılan dosyası (.xlsx; docs/RAPORLAR.md › Dışa aktarma): `?rapor=karsilastirma|iscilik|kacak|kayip`,
 * `ay` (YYYY-MM), `sure` (dönemin ay sayısı), `gorunum=gun` (İşçilik / ciro) ve `sube`. Rakamlar ekranın yükleyicisinden
 * gelir, burada hesap yapılmaz. Yetki ekranınki: Raporlar yöneticinin; müdür yalnız İşçilik / ciro'yu alır, kendi şubesiyle,
 * işçiliğin tutarı ve günlük görünümü olmadan (yükleyici vermez). Şubenin para biriminde kapalı rapor dosya olarak da kapalıdır
 */
export const GET = kapsamliRota(dosyaUcu("rapor", async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  // yönetici-kapsamı: sube şube kişinin görebildiği kütükten seçilir (gorunurSubeler), "Tümü" kişinin şubeleridir (adresKapsami)
  const kapsamKapali = kapsamKapisi(user, "sube");
  if (kapsamKapali) return kapsamKapali;
  const dil = await istekDili();
  const m = ciktiHata(dil);
  if (!user || !can(user.role, "rapor.sube")) return Response.json({ error: m.yoneticiGerekli }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const rapor = params.get("rapor");
  if (!raporMu(rapor)) return metin(m.raporYok, 404);
  // yönetici-kapsamı: sube müdürün tek raporu İşçilik / ciro (docs/ROLLER.md); şubeler yukarıdaki kapıda
  if (rapor !== "iscilik" && user.role !== "admin") return Response.json({ error: m.yoneticiGerekli }, { status: 403 });
  const ay = params.get("ay");
  if (ay !== null && !isMonthKey(ay)) return metin(m.ayBicimi, 400);

  const raw = params.get(BRANCH_PARAM);
  const { kutuk, subeler, kilit } = await gorunurSubeler();
  if (raw && !tumuMu(raw) && ((kilit && raw !== kilit) || !subeler.some((b) => b.id === raw && b.active))) return metin(m.subeYok, 404);
  const scope: BranchScope = kilit ?? (await adresKapsami(raw, kutuk));
  try {
    return await withBranchScope(scope, async () => {
      const sube = await selectedBranchRow();
      const tip = await seciliSubeTipi();
      // Raporun ekranı şubenin para biriminde kapalıysa dosyası da kapalı (ekranın ve eylemlerinin kapısı)
      if (await paraKapaliHatasi(RAPOR_YOLLARI[rapor])) {
        // Kapsamlı yöneticinin "Tümü"sü de kapalı olabilir (bütün şubeleri yabancı para birimli): adı söylenecek tek şube yok
        const kapali = sube ?? subeler.find((b) => b.active);
        return metin(kapali ? paraKapaliMetni("dosya:/api/export/rapor", kapali, dil) : m.raporBos, 409);
      }
      const para = await seciliPara();
      if (sube && !para.bilinen) return metin(m.disaParaTaninmiyor(sube.name, sube.currency ?? null), 409);
      const magazaRaporu = rapor === "kacak" && !!tip && isTuruOf(tip.businessType) === "perakende";
      const dosyaDili = magazaRaporu ? await magazaDili(sube) : dil;
      const icerik = magazaRaporu
        ? sube?.kind === "fiziksel"
          ? await magazaKacagi(sube, ay, dosyaDili)
          : null
        : await raporIcerigi(rapor, user, { ay, sure: params.get("sure") ?? undefined, gorunum: params.get("gorunum") }, dil);
      if (!icerik) return metin(m.raporBos, 404);
      const marka = sube ? epostaMarkasi(sube) : hesapMarkasiOf(kutuk, user);
      const kitap = raporKitabi(icerik.dosya, { para, marka, dil: dosyaDili, now: new Date() });
      // "Yan yana" kipinde şube seçiliyken de bütün şubeler yazılır: ad yalnız tek şubenin dosyasında şubeyi söyler
      const tekSube = sube && icerik.subeler.every((id) => id === sube.id) ? [sube.id] : [];
      const ad = [DOSYA_ONEKI[marka], raporDosyaMetin(dosyaDili).dosya[rapor], ...icerik.ek, ...tekSube].join("-");
      return new Response(await kitap.xlsx.writeBuffer(), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${ad}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    });
  } catch (e) {
    return dosyaHatasi(e, "rapor", request, dil);
  }
}));

/** Raporun tabloları, içindeki şubeler ve dosya adının dönemi; bu seçimde rapor yoksa null (ekranda "şube seçin", "sayım yok") */
type Icerik = { dosya: RaporDosyasi; subeler: string[]; ek: string[] } | null;

const donemEki = (aylar: readonly string[]) => (aylar.length > 1 ? [aylar[0], aylar[aylar.length - 1]] : [...aylar]);

async function raporIcerigi(rapor: RaporAdi, user: CurrentUser, q: { ay: string | null; sure: string | undefined; gorunum: string | null }, dil: Dil): Promise<Icerik> {
  const current = businessDate().slice(0, 7);
  const ay = raporAyi(q.ay, current);
  const disarida = await toplamdaYokYazisi(user, dil);
  switch (rapor) {
    case "karsilastirma": {
      const data = await loadBranchCompare(ay, spanParam(q.sure));
      return data && { dosya: karsilastirmaDosyasi(data, disarida, dil), subeler: data.branches.map((b) => b.id), ek: donemEki(data.months) };
    }
    case "iscilik": {
      const gorunum = iscilikGorunumu(q.gorunum, can(user.role, "maas"));
      const data = await loadLaborReport(ay);
      return data && { dosya: iscilikDosyasi(data, gorunum, ay === current, disarida, dil), subeler: data.branches.map((b) => b.id), ek: [data.month, ...(gorunum === "gun" ? [raporDosyaMetin(dil).gunluk] : [])] };
    }
    case "kacak": {
      const data = await loadLeakReport(q.ay);
      return data.state === "ok" && data.report ? { dosya: kacakDosyasi(data.report, data.branchName, disarida, dil), subeler: [], ek: [data.report.month] } : null;
    }
    case "kayip": {
      const data = await loadLossSummary(ay, spanParam(q.sure));
      if (!data) return null;
      const para = paraDilde(await seciliPara(), dil);
      const magaza = (await sayfaIsYeri()) === "magaza";
      const yabanci = yabanciParada(para.birim);
      const { kutuk } = await gorunurSubeler();
      const yabanciNot = yabanci ? yabanciKayitNotu("kayip", subeYeri(await currentBranchScope(), kutuk, dil), para.birim, dil, magaza) : null;
      return { dosya: kayipDosyasi(data, { para, yabanci, magaza, yabanciNot }, disarida, dil), subeler: data.branches.map((b) => b.id), ek: donemEki(data.months) };
    }
  }
}

async function magazaKacagi(sube: BranchRow, ay: string | null, dil: Dil): Promise<Icerik> {
  const veri = await magazaKacakOku(sube.id, ay);
  return veri.durum === "ok" && veri.rapor ? { dosya: magazaKacakDosyasi(veri.rapor, veri.subeAdi, dil), subeler: [sube.id], ek: [veri.ay] } : null;
}

/** "Tümü"nün başlığının altındaki satır (ToplamdaYok bileşeni gibi): toplamın dışında kalan şubeler, yalnız yöneticide */
async function toplamdaYokYazisi(user: CurrentUser, dil: Dil): Promise<string | null> {
  // yönetici-kapsamı: sube satır yalnız kişinin gördüğü şubeleri adıyla yazar (gorunurKutuk)
  if (user.role !== "admin") return null;
  const { kutuk } = await gorunurSubeler();
  const disarida = toplamdaYokSubeler(await currentBranchScope(), await gorunurKutuk(kutuk));
  const m = kabukMetin(dil).sube;
  return disarida.length ? `${m.toplamdaYok} ${disarida.map((b) => `${b.name} (${m.para[b.currency ?? ""] ?? b.currency})`).join(", ")}` : null;
}

/** Düz metin yanıt (dosya yok) */
function metin(text: string, status: number): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
