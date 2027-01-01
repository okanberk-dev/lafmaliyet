import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { EkranBasligi, EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton, Skeleton } from "@/components/ui/misc";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { rolMetin } from "@/lib/rol-metin";
import { gorusme, gorusmeListesi, SAKLAMA_GUN, type IsOlcumu } from "@/server/asistan-ses/kayit";
import { requireAdmin } from "@/server/auth/dal";
import { getDb } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { usdText } from "../summaries";
import { gorusmeMetin } from "./gorusme-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => gorusmeMetin(dil).sayfa.baslik);

const YOL = "/panel/ayarlar/asistan-gorusmeleri";

/** "3 dk 12 sn" */
const sureMetni = (sn: number | null, dil: Dil): string => (sn === null ? "–" : gorusmeMetin(dil).sure(Math.floor(sn / 60), sn % 60));
/** Kaydın rolü ve kanalı okuyanın dilinde; tanınmayan rol olduğu gibi */
const rolAdi = (rol: string, dil: Dil): string => (rolMetin(dil) as Record<string, string>)[rol] ?? rol;
const kanalAdi = (kanal: string, dil: Dil): string | undefined => (gorusmeMetin(dil).kanal as Record<string, string>)[kanal];

/** Sesle istenen işlerin ortalama süresi, sayısı ve hatası; iş yoksa "–" */
function isMetni(g: IsOlcumu, dil: Dil): string {
  const { num } = ortakBicim(dil);
  if (!g.islemSayisi) return "–";
  return gorusmeMetin(dil).isler(num((g.islemMs ?? 0) / g.islemSayisi / 1000, 1), num(g.islemSayisi), g.islemHatasi ? num(g.islemHatasi) : null);
}

function Durum({ durum, hata, dil }: { durum: string | null; hata: string | null; dil: Dil }) {
  const m = gorusmeMetin(dil);
  if (hata || durum === "failed") return <Badge tone="red">{m.durum.hata}</Badge>;
  if (durum === "done") return <Badge tone="green">{m.durum.tamam}</Badge>;
  return <Badge>{durum ?? "–"}</Badge>;
}

/**
 * Asistan görüşmeleri (docs/ASISTAN-SES.md › Görüşme kaydı): yalnız yönetici. ElevenLabs'in görüşme sonrası webhook'unun
 * yazdığı satırlar (yalnız panelin ajanı): tarih, kişi, kanal, süre, araç sayısı, işlerin süresi, kredi, tutar, durum; bir satır seçilince
 * dökümü (yalnız rol, metin ve araç adı). Saklama 90 gün (günlük iş siler); ses saklanmaz.
 */
export default function AsistanGorusmeleriPage({ searchParams }: PageProps<"/panel/ayarlar/asistan-gorusmeleri">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <DilKoku>
        <DilliSayfa searchParams={searchParams} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: görüşmeler okunurken de görünür */
async function DilliSayfa({ searchParams }: Pick<PageProps<"/panel/ayarlar/asistan-gorusmeleri">, "searchParams">) {
  const dil = await istekDili();
  const m = gorusmeMetin(dil).sayfa;
  const baslik = <PageHeader dil={dil} title={m.baslik} path={YOL} description={m.aciklama(SAKLAMA_GUN)} more={m.ayrinti} />;
  return (
    <>
      <Suspense fallback={baslik}>
        <EkranBasligi path="/panel/ayarlar/asistan-gorusmeleri">{baslik}</EkranBasligi>
      </Suspense>
      <Suspense fallback={<Skeleton className="h-[420px] rounded-card" />}>
        <EkranKapisi path="/panel/ayarlar/asistan-gorusmeleri">
          <Icerik searchParams={searchParams} />
        </EkranKapisi>
      </Suspense>
    </>
  );
}

async function Icerik({ searchParams }: { searchParams: PageProps<"/panel/ayarlar/asistan-gorusmeleri">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const raw = Array.isArray(sp.g) ? sp.g[0] : sp.g;
  const secili = raw && /^\d{1,9}$/.test(raw) ? Number(raw) : null;
  const dil = await istekDili();
  const m = gorusmeMetin(dil);
  const { num, tarihSaat } = ortakBicim(dil);
  const db = getDb();
  const [liste, ayrinti] = await Promise.all([gorusmeListesi(db, 200), secili ? gorusme(db, secili) : Promise.resolve(null)]);
  return (
    <div className="space-y-4">
      {ayrinti ? (
        <Card>
          <CardHeader
            title={m.gorusme(tarihSaat(ayrinti.baslangic ?? ayrinti.createdAt))}
            description={[ayrinti.userName ?? m.kisiBilinmiyor, ayrinti.rol ? rolAdi(ayrinti.rol, dil) : null, ayrinti.kanal ? kanalAdi(ayrinti.kanal, dil) : null, sureMetni(ayrinti.sureSn, dil)]
              .filter(Boolean)
              .join(" · ")}
            actions={
              <ButtonLink href={YOL} variant="outline" size="sm">
                {m.kapat}
              </ButtonLink>
            }
          />
          <CardContent className="space-y-2">
            {ayrinti.hata ? <p className="text-sm text-bad">{m.hata(ayrinti.hata)}</p> : null}
            {ayrinti.dokum.length ? (
              <ol className="space-y-2">
                {ayrinti.dokum.map((d, i) => (
                  <li key={i} className={d.rol === "kullanici" ? "rounded-card bg-surface px-4 py-2 ring-1 ring-line" : "px-4 py-2"}>
                    <p className="text-[12px] font-medium text-ink-mute">{d.rol === "kullanici" ? m.kisi : m.asistan}</p>
                    {d.metin ? <p className="text-sm whitespace-pre-wrap text-ink">{d.metin}</p> : null}
                    {d.araclar?.length ? <p className="text-[12px] text-ink-mute">{m.araclar(d.araclar.join(", "))}</p> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-ink-mute">{m.dokumYok}</p>
            )}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader title={m.liste.baslik} description={liste.length ? m.liste.son(num(liste.length)) : undefined} />
        {liste.length ? (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>{m.sutun.tarih}</TH>
                  <TH>{m.sutun.kisi}</TH>
                  <TH>{m.sutun.kanal}</TH>
                  <TH numeric>{m.sutun.sure}</TH>
                  <TH numeric>{m.sutun.arac}</TH>
                  <TH numeric>{m.sutun.isSuresi}</TH>
                  <TH numeric>{m.sutun.kredi}</TH>
                  <TH numeric>{m.sutun.tutar}</TH>
                  <TH>{m.sutun.durum}</TH>
                </tr>
              </THead>
              <tbody>
                {liste.map((g) => (
                  <TR key={g.id} className={g.id === secili ? "bg-surface" : undefined}>
                    <TD>
                      <Link href={`${YOL}?g=${g.id}`} className="font-medium underline-offset-4 hover:underline">
                        {tarihSaat(g.baslangic ?? g.createdAt)}
                      </Link>
                    </TD>
                    <TD>{g.userName ?? "–"}</TD>
                    <TD>{g.kanal ? kanalAdi(g.kanal, dil) : "–"}</TD>
                    <TD numeric>{sureMetni(g.sureSn, dil)}</TD>
                    <TD numeric>{num(g.aracSayisi)}</TD>
                    <TD numeric>{isMetni(g, dil)}</TD>
                    <TD numeric>{g.kredi === null ? "–" : num(Math.round(g.kredi))}</TD>
                    <TD numeric>{g.usd === null ? "–" : usdText(g.usd, dil)}</TD>
                    <TD>
                      <Durum durum={g.durum} hata={g.hata} dil={dil} />
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <CardContent>
            <p className="text-sm text-ink-mute">{m.bos}</p>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
