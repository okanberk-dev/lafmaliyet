"use client";

import { ListTree } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { Terim } from "@/components/ui/terim";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { engelSayisi, GECIS_RAPORU_TAZE_MS, GECIS_SAYI_ALANLARI, gecisSatirAdi, gecisSayiAdi, raporYasi, sureMetni, type MenuGecisView } from "@/lib/menu/gecis-raporu";
import { menuKaynagiMetinleri } from "@/lib/menu/menu-kaynagi-metin";
import { menuKaynagiMetni, menuKaynagiSecenekleri, type MenuKaynagi } from "@/lib/menu/pos-menu";
import { setMenuKaynagi } from "@/server/actions/menu-kaynagi";

/** Düğmenin adı ve onay penceresinin metni (kasanın ne yapacağı) */
function eylem(hedef: MenuKaynagi, mevcut: MenuKaynagi, site: boolean, dil: Dil): { label: string; title: string; text: string } {
  const m = menuKaynagiMetinleri(dil).eylem;
  if (hedef === "karma") return mevcut === "panel" ? { label: m.karma, title: m.karmaGeriBaslik, text: m.karmaGeri } : { label: m.karma, title: m.karmaBaslik, text: m.karmaMetin };
  // Sitesiz şube (DS-1): yalnız kasası kurulu değilken; kasanın raporu ve geçişi yok. Metinde site sözü yok (Ş-E9)
  if (hedef === "panel") return { label: m.panel, title: m.panelBaslik, text: site ? m.panelMetin : m.panelSitesiz };
  return site ? { label: m.site, title: m.siteBaslik, text: m.siteMetin } : { label: m.kasa, title: m.kasaBaslik, text: m.kasaMetin };
}

/**
 * Kipin ekrandaki adı: `menuKaynagiMetni` ile aynı metin; siteli şubede geçiş dönemi açıklama balonlu. Sitesiz şubede
 * geçiş dönemi seçilemez ve açıklaması siteyi anar (Ş-E9): düz metin. `balon` kapalıysa düz metin: bir ekranda terimin ilk
 * geçişi işaretlenir (docs/TASARIM.md), kasa satırı ikinci geçiştir
 */
function kaynakAdi(kaynak: MenuKaynagi, site: boolean, dil: Dil, balon = true): ReactNode {
  if (kaynak === "karma" && site && balon) {
    const m = menuKaynagiMetinleri(dil).kart;
    return (
      <>
        {m.karmaOnu}
        {/* dil-sabit: sözlük anahtarı */ <Terim ad="geçiş dönemi">{m.gecisDonemi}</Terim>})
      </>
    );
  }
  return menuKaynagiMetni(kaynak, site, dil);
}

/**
 * Şube ayarları › AsilPOS › "Menünün kaynağı" (tasarım docs/planlar/kasa-menu-panelden.md §5.1, §5.3; P3, P6): yalnız
 * yönetici (sayfa yöneticinin; eylem de denetler). Panelin istediği kip ve kasanın uyguladığı, kasanın son geçiş raporu
 * (sayılar, engelleyen satırlar, genel engeller, rapor anı) ve üç eylem: "Geçiş dönemine al" (iç değer `karma`), "Menüyü tamamen
 * panelden al" (`panel`; yalnız şube `karma`da, rapor var, taze ve engelsizken; sunucu aynı kuralla yeniden reddeder),
 * "Menüyü yine siteden al" (`site`; sitesizde "…kasadan al"). Her eylem onay penceresiyle; İşlem geçmişine yazılır ve
 * şubenin menü işareti oynar. Bir şubenin kipi öbürünü izlemez. TERİM-1: ekrandaki adlar sade Türkçedir ("Karma" gibi iç
 * adlar görünmez; kip değerleri, kasa sözleşmesi ve günlük aynen kalır); "geçiş dönemi", "geçiş raporu" ve "engel"
 * açıklama balonludur (src/lib/terimler.ts). Kasadaki düğme adları kasada yazdığı gibi anılır; eski kasa sürümünün adı parantezde (src/lib/asilpos/kasa-yollari.ts KASA_MENU_DUGMELERI).
 */
export function MenuKaynagiCard({ view, branchName, site }: { view: MenuGecisView; branchName: string; site: boolean }) {
  const dil = useDil();
  const m = menuKaynagiMetinleri(dil).kart;
  const { tarihSaat } = ortakBicim(dil);
  const sayiAdi = gecisSayiAdi(dil);
  // Kasanın yazdığı metin (genel engel, satırın ayrıntısı) Türkçedir
  const kasaninSozu = dil === "tr" ? undefined : "tr";
  const [pending, start] = useActionTransition();
  const [ask, setAsk] = useState<MenuKaynagi | null>(null);
  // Sitesiz şubede `panel` yalnız kasası kurulu değilken, raporsuz (DS-1; sunucu aynı kuralla yeniden denetler)
  const options = menuKaynagiSecenekleri(site, view.raporsuz, dil);
  const { kaynak, kasa, rapor } = view;
  const now = new Date(view.now);

  function run(hedef: MenuKaynagi) {
    start(async () => {
      const res = await setMenuKaynagi({ branchId: view.branchId, kaynak: hedef });
      setAsk(null);
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.degisti(branchName, menuKaynagiMetni(hedef, site, dil)), {
        description: hedef === "panel" ? (site ? m.ogrenirPanel : m.urunEkleyin) : m.ogrenir,
      });
    });
  }

  // Düğmeler: şu anki kip kapalı; seçilemeyen kip nedeniyle kapalı; `panel` ayrıca raporun şartıyla
  const neden = (hedef: MenuKaynagi): string | null => {
    if (hedef === kaynak) return null;
    const d = options.find((o) => o.kaynak === hedef)?.disabled ?? null;
    if (d) return d;
    return hedef === "panel" ? view.panelEngeli : null;
  };
  const sira: MenuKaynagi[] = ["karma", "panel", "site"];
  const panelNedeni = kaynak === "panel" ? null : neden("panel");
  const yas = rapor ? raporYasi(rapor, now) : 0;

  const kasaSatiri = (() => {
    if (!kasa?.kip)
      return {
        text: site ? m.bilinmiyorSite : m.bilinmiyor,
        tone: "gray" as const,
        badge: null,
      };
    const tutar = kasa.kip === kaynak;
    const bekleyen = kaynak === "panel" && kasa.kip === "karma" ? m.bekliyorPanel : kaynak === "site" ? m.bekliyorSite : m.bekliyorKarma;
    return { text: (<>{kaynakAdi(kasa.kip, site, dil, false)}{m.sonBildirim(tarihSaat(kasa.at))}</>), tone: tutar ? ("green" as const) : ("amber" as const), badge: tutar ? m.ayni : bekleyen };
  })();
  const isaretGuncel = kasa?.uygulanan ? kasa.uygulanan === view.isaret : null;

  return (
    <Card id="menu-kaynagi" className="scroll-mt-20">
      <CardHeader icon={<ListTree />} title={m.baslik} description={m.aciklama(branchName)} />
      <CardContent className="space-y-4">
        <dl className="space-y-2 text-sm">
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <dt className="text-[13px] text-ink-mute">{m.secili}</dt>
            <dd className="font-medium text-ink">{kaynakAdi(kaynak, site, dil)}</dd>
            <dd className="text-[13px] leading-5 text-ink-mute">{options.find((o) => o.kaynak === kaynak)?.text}</dd>
          </div>
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <dt className="text-[13px] text-ink-mute">{m.gecerli}</dt>
            <dd className="flex flex-wrap items-center gap-2 text-ink">
              <span>{kasaSatiri.text}</span>
              {kasaSatiri.badge ? <Badge tone={kasaSatiri.tone}>{kasaSatiri.badge}</Badge> : null}
            </dd>
            {isaretGuncel === null ? null : (
              <dd className="text-[13px] leading-5 text-ink-mute">{isaretGuncel ? m.isaretGuncel : m.isaretEski}</dd>
            )}
          </div>
        </dl>

        {/* Geçiş raporu geçiş döneminin (iç adı karma) işidir: sitesiz şubede geçiş dönemi yok, rapor gelmediyse bölüm yok (DS-1) */}
        {!site && !rapor ? null : (
        <section aria-labelledby="gecis-raporu" className="space-y-2">
          <h3 id="gecis-raporu" className="text-sm font-medium text-ink">
            {m.raporOnu}
            {/* dil-sabit: sözlük anahtarı */ <Terim ad="geçiş raporu">{m.raporTerimi}</Terim>}
          </h3>
          {!rapor ? (
            <p className="text-[13px] leading-5 text-ink-mute">{m.raporYok}</p>
          ) : (
            <div className="space-y-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {engelSayisi(rapor) ? (
                  <Badge tone="red">
                    {engelSayisi(rapor)} <Terim ad="engel">{m.engel(engelSayisi(rapor))}</Terim>
                  </Badge>
                ) : (
                  <Badge tone="green">{m.engelYok}</Badge>
                )}
                <span className="text-ink-mute">
                  {m.once(tarihSaat(rapor.alindi), sureMetni(yas, dil))}
                </span>
                {yas > GECIS_RAPORU_TAZE_MS ? <Badge tone="amber">{m.eski}</Badge> : null}
              </div>
              <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] text-ink-mute sm:grid-cols-2">
                {GECIS_SAYI_ALANLARI.map((k) => (
                  <li key={k} className="flex justify-between gap-2">
                    <span>{sayiAdi[k]}</span>
                    <span className="tabular-nums text-ink">{rapor.sayilar[k]}</span>
                  </li>
                ))}
              </ul>
              {rapor.genel.length ? (
                <ul className="space-y-1 text-[13px] leading-5 text-bad">
                  {rapor.genel.map((g, i) => (
                    <li key={i} lang={kasaninSozu}>
                      {g}
                    </li>
                  ))}
                </ul>
              ) : null}
              {rapor.satirlar.length ? (
                <ul className="divide-y divide-line text-[13px] leading-5">
                  {rapor.satirlar.map((r, i) => (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                      <Badge tone={r.engeller ? "red" : "gray"}>{gecisSatirAdi(r.tur, dil)}</Badge>
                      <span className="font-medium text-ink">{r.ad}</span>
                      {r.detay ? <span className="text-ink-mute" lang={kasaninSozu}>{r.detay}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {rapor.isaret !== view.isaret ? (
                <p className="text-[13px] leading-5 text-ink-mute">{m.menuDegisti}</p>
              ) : null}
            </div>
          )}
        </section>
        )}

        {panelNedeni && site ? <Notice tone="neutral" size="sm" title={m.panelIcin} text={panelNedeni} /> : null}

        <div className="flex flex-wrap justify-end gap-2">
          {sira.map((hedef) => {
            const e = eylem(hedef, kaynak, site, dil);
            const kapali = hedef === kaynak || neden(hedef) !== null;
            return (
              <Button key={hedef} variant={hedef === "panel" ? "primary" : "secondary"} onClick={() => setAsk(hedef)} disabled={kapali || pending} title={neden(hedef) ?? undefined}>
                {e.label}
                {hedef === kaynak ? <span className="ml-1 text-xs font-normal">{m.suAn}</span> : null}
              </Button>
            );
          })}
        </div>
      </CardContent>
      <ConfirmDialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        onConfirm={() => ask && run(ask)}
        title={ask ? eylem(ask, kaynak, site, dil).title : ""}
        description={ask ? eylem(ask, kaynak, site, dil).text : undefined}
        confirmLabel={ask ? eylem(ask, kaynak, site, dil).label : m.tamam}
        pending={pending}
        tone="primary"
      />
    </Card>
  );
}
