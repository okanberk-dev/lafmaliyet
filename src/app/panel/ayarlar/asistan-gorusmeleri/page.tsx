import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { EkranBasligi, EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { dateTimeTR, num } from "@/lib/format";
import { gorusme, gorusmeListesi, SAKLAMA_GUN } from "@/server/asistan-ses/kayit";
import { requireAdmin } from "@/server/auth/dal";
import { getDb } from "@/server/db";

export const metadata: Metadata = { title: "Asistan görüşmeleri" };

const YOL = "/panel/ayarlar/asistan-gorusmeleri";
const ROL_ADI: Record<string, string> = { admin: "Yönetici", manager: "Müdür", accountant: "Muhasebeci", staff: "Personel" };
const KANAL_ADI: Record<string, string> = { sesli: "Sesli", yazili: "Yazılı" };

/** "3 dk 12 sn" */
function sureMetni(sn: number | null): string {
  if (sn === null) return "–";
  const dk = Math.floor(sn / 60);
  return dk ? `${dk} dk ${sn % 60} sn` : `${sn} sn`;
}

function Durum({ durum, hata }: { durum: string | null; hata: string | null }) {
  if (hata || durum === "failed") return <Badge tone="red">Hata</Badge>;
  if (durum === "done") return <Badge tone="green">Tamam</Badge>;
  return <Badge>{durum ?? "–"}</Badge>;
}

/**
 * Asistan görüşmeleri (docs/ASISTAN-SES.md › Görüşme kaydı): yalnız yönetici. ElevenLabs'in görüşme sonrası webhook'unun
 * yazdığı satırlar (yalnız panelin ajanı): tarih, kişi, kanal, süre, araç sayısı, kredi, durum; bir satır seçilince
 * dökümü (yalnız rol, metin ve araç adı). Saklama 90 gün (günlük iş siler); ses saklanmaz.
 */
export default function AsistanGorusmeleriPage({ searchParams }: PageProps<"/panel/ayarlar/asistan-gorusmeleri">) {
  const baslik = (
    <PageHeader
      title="Asistan görüşmeleri"
      path={YOL}
      description={`Sesli ve yazılı asistanla yapılan görüşmeler; ${SAKLAMA_GUN} gün saklanır.`}
      more="Kişi, kanal, süre, çağrılan araçlar ve ses hizmetinin kredisi. Dökümde yalnız yazılan ya da söylenen metin ve araçlar durur; ses kaydı saklanmaz."
    />
  );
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
  const db = getDb();
  const [liste, ayrinti] = await Promise.all([gorusmeListesi(db, 200), secili ? gorusme(db, secili) : Promise.resolve(null)]);
  return (
    <div className="space-y-4">
      {ayrinti ? (
        <Card>
          <CardHeader
            title={`Görüşme · ${dateTimeTR(ayrinti.baslangic ?? ayrinti.createdAt)}`}
            description={[ayrinti.userName ?? "Kişi bilinmiyor", ayrinti.rol ? ROL_ADI[ayrinti.rol] ?? ayrinti.rol : null, ayrinti.kanal ? KANAL_ADI[ayrinti.kanal] : null, sureMetni(ayrinti.sureSn)]
              .filter(Boolean)
              .join(" · ")}
            actions={
              <ButtonLink href={YOL} variant="outline" size="sm">
                Kapat
              </ButtonLink>
            }
          />
          <CardContent className="space-y-2">
            {ayrinti.hata ? <p className="text-sm text-bad">Hata: {ayrinti.hata}</p> : null}
            {ayrinti.dokum.length ? (
              <ol className="space-y-2">
                {ayrinti.dokum.map((d, i) => (
                  <li key={i} className={d.rol === "kullanici" ? "rounded-card bg-surface px-4 py-2 ring-1 ring-line" : "px-4 py-2"}>
                    <p className="text-[12px] font-medium text-ink-mute">{d.rol === "kullanici" ? "Kişi" : "Asistan"}</p>
                    {d.metin ? <p className="text-sm whitespace-pre-wrap text-ink">{d.metin}</p> : null}
                    {d.araclar?.length ? <p className="text-[12px] text-ink-mute">Araç: {d.araclar.join(", ")}</p> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-ink-mute">Döküm yok.</p>
            )}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="Görüşmeler" description={liste.length ? `Son ${num(liste.length)} görüşme` : undefined} />
        {liste.length ? (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Tarih</TH>
                  <TH>Kişi</TH>
                  <TH>Kanal</TH>
                  <TH numeric>Süre</TH>
                  <TH numeric>Araç</TH>
                  <TH numeric>Kredi</TH>
                  <TH>Durum</TH>
                </tr>
              </THead>
              <tbody>
                {liste.map((g) => (
                  <TR key={g.id} className={g.id === secili ? "bg-surface" : undefined}>
                    <TD>
                      <Link href={`${YOL}?g=${g.id}`} className="font-medium underline-offset-4 hover:underline">
                        {dateTimeTR(g.baslangic ?? g.createdAt)}
                      </Link>
                    </TD>
                    <TD>{g.userName ?? "–"}</TD>
                    <TD>{g.kanal ? KANAL_ADI[g.kanal] : "–"}</TD>
                    <TD numeric>{sureMetni(g.sureSn)}</TD>
                    <TD numeric>{num(g.aracSayisi)}</TD>
                    <TD numeric>{g.kredi === null ? "–" : num(Math.round(g.kredi))}</TD>
                    <TD>
                      <Durum durum={g.durum} hata={g.hata} />
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <CardContent>
            <p className="text-sm text-ink-mute">Henüz görüşme yok. Asistan açılıp kullanıldıkça görüşmeler burada görünür (Ayarlar › Asistan).</p>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
