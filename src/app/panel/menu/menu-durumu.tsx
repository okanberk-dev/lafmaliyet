import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { NoticeGroup, NoticeLink, type NoticeItem } from "@/components/ui/notice";
import { ATLANAN_METNI, kasaDurumu, KAYNAK_CUMLESI, type MenuSayfasi } from "@/lib/menu/menu-sayfasi";
import { SITE_ONLY_HREF } from "@/lib/site-menu/create";

import { productHref } from "../urunler/logic";

/**
 * Menü sayfasının üstü: kasa listenin son hâlini aldı mı, değişiklik hangi yoldan gider ve kasada satılıp bu listede
 * görünmeyen ürünler (kasada açılmış; sitede olup panelde kartı olmayan; ürün satırı eksik)
 */
export function MenuDurumu({ veri, now }: { veri: MenuSayfasi; now: Date }) {
  const durum = kasaDurumu(veri, now);
  const notlar: NoticeItem[] = [
    ...(veri.kasadaVar
      ? [
          {
            key: "kasada",
            tone: "neutral" as const,
            title: `Kasada olup panelde olmayan ${veri.kasadaVar} ürün var`,
            text: "Kasada açıldıkları için bu listede görünmezler.",
            action: <NoticeLink href="/panel/urunler/kasada">Panele al</NoticeLink>,
          },
        ]
      : []),
    ...(veri.yalnizSitede
      ? [
          {
            key: "sitede",
            tone: "neutral" as const,
            title: `Sitede olup panelde kartı olmayan ${veri.yalnizSitede} ürün var`,
            text: veri.kaynak === "panel" ? "Bu listede olmadıkları için kasaya da gitmezler." : "Kasaya siteden gelirler ama bu listede görünmezler.",
            action: <NoticeLink href={SITE_ONLY_HREF}>Panelde aç</NoticeLink>,
          },
        ]
      : []),
    ...(veri.atlanan.length
      ? [
          {
            key: "atlanan",
            tone: "neutral" as const,
            title: `${veri.atlanan.length} ürün listeye giremedi`,
            text: "Ürünün boyu eksik; ne yapılacağı Ayrıntı'da.",
            children: (
              <ul className="list-disc space-y-1 pl-4">
                {veri.atlanan.map((a) => (
                  <li key={a.id}>
                    {a.ad}: {ATLANAN_METNI[a.neden]}
                    {a.productId === null ? null : (
                      <>
                        {" · "}
                        <NoticeLink href={productHref(a.productId)}>Ürün kartını aç</NoticeLink>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <Card>
        <CardContent className="space-y-1.5 py-4 first:pt-4">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
            <Badge tone={durum.ton} dot>
              {durum.etiket}
            </Badge>
            {durum.metin}
          </p>
          <p className="text-[13px] leading-5 text-ink-mute">
            {KAYNAK_CUMLESI[veri.kaynak]}{" "}
            <NoticeLink href={`/panel/subeler/${veri.branchId}#menu-kaynagi`}>
              Menünün kaynağı{veri.raporEngeli ? ` (${veri.raporEngeli} engel)` : ""}
            </NoticeLink>
          </p>
        </CardContent>
      </Card>
      <NoticeGroup items={notlar} label="Listede görünmeyenler" />
    </>
  );
}
