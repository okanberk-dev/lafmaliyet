"use client";

import { ListTree } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { Terim } from "@/components/ui/terim";
import { dateTimeTR } from "@/lib/format";
import { engelSayisi, GECIS_RAPORU_TAZE_MS, GECIS_SATIR_ADI, GECIS_SAYI_ADI, GECIS_SAYI_ALANLARI, raporYasi, sureMetni, type MenuGecisView } from "@/lib/menu/gecis-raporu";
import { menuKaynagiMetni, menuKaynagiSecenekleri, type MenuKaynagi } from "@/lib/menu/pos-menu";
import { setMenuKaynagi } from "@/server/actions/menu-kaynagi";

/** Düğmenin adı ve onay penceresinin metni (kasanın ne yapacağı) */
function eylem(hedef: MenuKaynagi, mevcut: MenuKaynagi, site: boolean): { label: string; title: string; text: string } {
  if (hedef === "karma") {
    return mevcut === "panel"
      ? {
          label: "Geçiş dönemine al",
          title: "Geçiş dönemine geri alınsın mı?",
          text: "Kasa gün kapanınca menüyü yeniden siteden almaya başlar (panelden gelen ürünler yeniden siteye bağlanır; satırlar ve satışlar aynı kalır). Acil durumda kasada Yönetim › Site ve Asil paneli › \"Menüyü yine siteden al\" (eski kasada \"Menüyü yeniden siteden al\") hemen döner.",
        }
      : {
          label: "Geçiş dönemine al",
          title: "Geçiş dönemine alınsın mı?",
          text: "Kasa, panelden bu şubeye eklenen ürünleri de alır; sitedeki ürünler eskisi gibi siteden gelir. Kasa bunu güncel sürümdeyse ve gün kapalıyken uygular. Bu dönemde güncel kasa geçiş raporunu kendiliğinden çıkarıp buraya gönderir (eski kasada \"Panele geçişi dene\" ile).",
        };
  }
  if (hedef === "panel" && !site) {
    // Sitesiz şube (DS-1): yalnız kasası kurulu değilken; kasanın raporu ve geçişi yok. Metinde site sözü yok (Ş-E9)
    return {
      label: "Menüyü tamamen panelden al",
      title: "Menünün kaynağı Asil yönetim paneli olsun mu?",
      text: "Şubenin ürünleri ve fiyatları Asil yönetim panelinde tutulur (Ürünler › Yeni ürün › Hangi şubede satılacak). Şubenin kasası henüz kurulmadı; güncel sürümle kurulan kasa menüyü buradan alır. Geri almak için \"Menüyü yine kasadan al\".",
    };
  }
  if (hedef === "panel") {
    return {
      label: "Menüyü tamamen panelden al",
      title: "Menünün kaynağı Asil yönetim paneli olsun mu?",
      text: "Kasa bunu gün kapalıyken uygular: güncel kasa gün kapanınca raporu yeniden çıkarır ve engel yoksa kendiliğinden geçer (eski kasada yetkili kullanıcı Yönetim › Site ve Asil paneli › \"Panele geç\"e basar). Engel çıkarsa geçmez. Sonra ürünler, adlar ve fiyatlar yalnız buradan gelir. Geri almak için \"Geçiş dönemine al\".",
    };
  }
  return {
    label: site ? "Menüyü yine siteden al" : "Menüyü yine kasadan al",
    title: site ? "Menü yeniden yalnız siteden mi gelsin?" : "Menü yeniden kasada mı tutulsun?",
    text: site
      ? "Kasa panelden menü istemeyi hemen bırakır; ürünler ve fiyatlar bugünkü gibi laffogato.net'ten gelir. Panelden gelmiş ürünler kasada kalır ve satılır."
      : "Kasa panelden menü istemeyi hemen bırakır; ürünler ve fiyatlar bugünkü gibi kasada tutulur.",
  };
}

/**
 * Kipin ekrandaki adı: `menuKaynagiMetni` ile aynı metin; siteli şubede geçiş dönemi açıklama balonlu. Sitesiz şubede
 * geçiş dönemi seçilemez ve açıklaması siteyi anar (Ş-E9): düz metin. `balon` kapalıysa düz metin: bir ekranda terimin ilk
 * geçişi işaretlenir (docs/TASARIM.md), kasa satırı ikinci geçiştir
 */
function kaynakAdi(kaynak: MenuKaynagi, site: boolean, balon = true): ReactNode {
  if (kaynak === "karma" && site && balon) {
    return (
      <>
        laffogato.net ve Asil yönetim paneli (<Terim ad="geçiş dönemi">geçiş dönemi</Terim>)
      </>
    );
  }
  return menuKaynagiMetni(kaynak, site);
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
  const [pending, start] = useActionTransition();
  const [ask, setAsk] = useState<MenuKaynagi | null>(null);
  // Sitesiz şubede `panel` yalnız kasası kurulu değilken, raporsuz (DS-1; sunucu aynı kuralla yeniden denetler)
  const options = menuKaynagiSecenekleri(site, view.raporsuz);
  const { kaynak, kasa, rapor } = view;
  const now = new Date(view.now);

  function run(hedef: MenuKaynagi) {
    start(async () => {
      const res = await setMenuKaynagi({ branchId: view.branchId, kaynak: hedef });
      setAsk(null);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${branchName}: menünün kaynağı ${menuKaynagiMetni(hedef, site)}`, {
        description:
          hedef === "panel" && site ? "Kasa en geç 10 dakika içinde öğrenir; gün kapanınca engel yoksa kendiliğinden geçer." : hedef === "panel" ? "Ürünleri Ürünler sayfasından bu şubeye ekleyin." : "Kasa en geç 10 dakika içinde öğrenir.",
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
        text: site ? "Bilinmiyor: kasa menüyü panelden hiç istemedi (menü siteden geldiği sürece istemez, ya da kasa güncel sürümde değil)." : "Bilinmiyor: kasa menüyü panelden hiç istemedi (kasa kurulu değil ya da güncel değil).",
        tone: "gray" as const,
        badge: null,
      };
    const tutar = kasa.kip === kaynak;
    const bekleyen =
      kaynak === "panel" && kasa.kip === "karma"
        ? "Kasa gün kapanınca geçer (eski kasada \"Panele geç\" bekleniyor)"
        : kaynak === "site"
          ? "Kasa en geç 10 dakika içinde bırakır"
          : "Kasa gün kapanınca uygular";
    return { text: (<>{kaynakAdi(kasa.kip, site, false)} · son bildirim {dateTimeTR(kasa.at)}</>), tone: tutar ? ("green" as const) : ("amber" as const), badge: tutar ? "Aynı" : bekleyen };
  })();
  const isaretGuncel = kasa?.uygulanan ? kasa.uygulanan === view.isaret : null;

  return (
    <Card id="menu-kaynagi" className="scroll-mt-20">
      <CardHeader icon={<ListTree />} title="Menünün kaynağı" description={`${branchName} kasasının ürünleri ve fiyatları nereden aldığı. Bu şubenin ayarıdır; öbür şubeyi etkilemez.`} />
      <CardContent className="space-y-4">
        <dl className="space-y-2 text-sm">
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <dt className="text-[13px] text-ink-mute">Panelde seçili olan</dt>
            <dd className="font-medium text-ink">{kaynakAdi(kaynak, site)}</dd>
            <dd className="text-[13px] leading-5 text-ink-mute">{options.find((o) => o.kaynak === kaynak)?.text}</dd>
          </div>
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <dt className="text-[13px] text-ink-mute">Kasada şu an geçerli olan</dt>
            <dd className="flex flex-wrap items-center gap-2 text-ink">
              <span>{kasaSatiri.text}</span>
              {kasaSatiri.badge ? <Badge tone={kasaSatiri.tone}>{kasaSatiri.badge}</Badge> : null}
            </dd>
            {isaretGuncel === null ? null : (
              <dd className="text-[13px] leading-5 text-ink-mute">{isaretGuncel ? "Kasa menünün son hâlini aldı." : "Kasa menünün son hâlini henüz almadı (en geç 10 dakika)."}</dd>
            )}
          </div>
        </dl>

        {/* Geçiş raporu geçiş döneminin (iç adı karma) işidir: sitesiz şubede geçiş dönemi yok, rapor gelmediyse bölüm yok (DS-1) */}
        {!site && !rapor ? null : (
        <section aria-labelledby="gecis-raporu" className="space-y-2">
          <h3 id="gecis-raporu" className="text-sm font-medium text-ink">
            Kasanın <Terim ad="geçiş raporu">geçiş raporu</Terim>
          </h3>
          {!rapor ? (
            <p className="text-[13px] leading-5 text-ink-mute">
              Rapor yok. Şube geçiş dönemindeyken güncel kasa raporu kendiliğinden çıkarıp buraya gönderir (gün açılınca ilk menü çekiminden
              sonra ve en geç 20 saatte bir; eski kasada Yönetim › Site ve Asil paneli › &quot;Panele geçişi dene&quot;ye basılır). Kasa hiçbir
              şeyi değiştirmeden karşılaştırır.
            </p>
          ) : (
            <div className="space-y-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {engelSayisi(rapor) ? (
                  <Badge tone="red">
                    {engelSayisi(rapor)} <Terim ad="engel">engel</Terim>
                  </Badge>
                ) : (
                  <Badge tone="green">Engel yok</Badge>
                )}
                <span className="text-ink-mute">
                  {dateTimeTR(rapor.alindi)} ({sureMetni(yas)} önce)
                </span>
                {yas > GECIS_RAPORU_TAZE_MS ? <Badge tone="amber">Eski</Badge> : null}
              </div>
              <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] text-ink-mute sm:grid-cols-2">
                {GECIS_SAYI_ALANLARI.map((k) => (
                  <li key={k} className="flex justify-between gap-2">
                    <span>{GECIS_SAYI_ADI[k]}</span>
                    <span className="tabular-nums text-ink">{rapor.sayilar[k]}</span>
                  </li>
                ))}
              </ul>
              {rapor.genel.length ? (
                <ul className="space-y-1 text-[13px] leading-5 text-bad">
                  {rapor.genel.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              ) : null}
              {rapor.satirlar.length ? (
                <ul className="divide-y divide-line text-[13px] leading-5">
                  {rapor.satirlar.map((r, i) => (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                      <Badge tone={r.engeller ? "red" : "gray"}>{GECIS_SATIR_ADI[r.tur] ?? r.tur}</Badge>
                      <span className="font-medium text-ink">{r.ad}</span>
                      {r.detay ? <span className="text-ink-mute">{r.detay}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {rapor.isaret !== view.isaret ? (
                <p className="text-[13px] leading-5 text-ink-mute">Rapordan sonra menü değişti; kasa geçmeden önce raporu yeniden çıkarır.</p>
              ) : null}
            </div>
          )}
        </section>
        )}

        {panelNedeni && site ? <Notice tone="neutral" size="sm" title="Menüyü tamamen panelden almak için" text={panelNedeni} /> : null}

        <div className="flex flex-wrap justify-end gap-2">
          {sira.map((hedef) => {
            const e = eylem(hedef, kaynak, site);
            const kapali = hedef === kaynak || neden(hedef) !== null;
            return (
              <Button key={hedef} variant={hedef === "panel" ? "primary" : "secondary"} onClick={() => setAsk(hedef)} disabled={kapali || pending} title={neden(hedef) ?? undefined}>
                {e.label}
                {hedef === kaynak ? <span className="ml-1 text-xs font-normal">(şu an)</span> : null}
              </Button>
            );
          })}
        </div>
      </CardContent>
      <ConfirmDialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        onConfirm={() => ask && run(ask)}
        title={ask ? eylem(ask, kaynak, site).title : ""}
        description={ask ? eylem(ask, kaynak, site).text : undefined}
        confirmLabel={ask ? eylem(ask, kaynak, site).label : "Tamam"}
        pending={pending}
        tone="primary"
      />
    </Card>
  );
}
