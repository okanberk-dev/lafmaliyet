import {
  ArrowLeftRight,
  Banknote,
  Barcode,
  BellRing,
  CalendarClock,
  CalendarPlus,
  Camera,
  CircleHelp,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  Coins,
  DoorOpen,
  FileSpreadsheet,
  FileUp,
  Hourglass,
  LayoutGrid,
  LayoutList,
  type LucideIcon,
  MapPin,
  MoonStar,
  PackageCheck,
  PackageMinus,
  PackageSearch,
  Palette,
  PauseCircle,
  Percent,
  Printer,
  RefreshCw,
  ScanBarcode,
  ScanSearch,
  ShoppingBag,
  Sigma,
  Smartphone,
  Sun,
  Tag,
  Tags,
  TrendingDown,
  Undo2,
  UserPlus,
  UserRound,
  Warehouse,
  WifiOff,
} from "lucide-react";
import { Fragment, type ReactNode, Suspense } from "react";

import { kapsamAgaci, NAV_FOOTER, navAdi, navDilde, navTreeFor, type NavNode, paraAgaci, screenFeatureOn } from "@/components/panel/nav";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { IconTile, toneFor } from "@/components/ui/icon-tile";
import { branchFeatures } from "@/lib/branch-features";
import type { BranchRow, BranchScope } from "@/lib/branches";
import type { Role } from "@/lib/constants";
import { subeDili } from "@/lib/dil";
import {
  type AdimKimligi,
  type MagazaYardimMetinleri,
  magazaYardimMetinleri,
  type SoruKimligi,
  YARDIM_ADIMLARI,
  type YardimKitlesi,
  yardimSuz,
} from "@/lib/perakende/yardim-metin";
import { canOpen } from "@/lib/roles";
import { isTuruOf, type SubeDili, type SubeTipi, ulkeOf } from "@/lib/sube-tipi";
import { canOpenFor, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import { buildFaq, type FaqItem } from "./faq-build";
import { type FaqGroup, HelpFaq, HelpFaqFallback } from "./faq-search";
import { RoutineSteps } from "./routine-steps";

/**
 * Mağazanın Yardım'ı (docs/MAGAZA-STOK.md › Mağazanın Yardım'ı): yöneticinin (page.tsx) ve personelin (personel/page.tsx)
 * Yardım'ı, seçili ya da okuyanın şubesi mağaza iken kafenin adımları ve soruları yerine bunu çizer. Metin ve hangi sorunun
 * kime çıktığı src/lib/perakende/yardim-metin.ts'te; burada yalnız okuyanın menüsüyle birleştirilir: menü adı kenar
 * çubuğunun gösterdiği ağaçtan gelir, menüde kapalı olan ekranın sorusu ve bağlantısı çıkmaz. Kafede hiç çizilmez
 */

const SORU_IKONU: Readonly<Record<SoruKimligi, LucideIcon>> = {
  "gun-ac": Sun,
  satis: ShoppingBag,
  mpesa: Smartphone,
  "satis-beklet": PauseCircle,
  iade: Undo2,
  "kasa-hareketi": Coins,
  "kasa-devri": RefreshCw,
  "gun-sonu": MoonStar,
  okutma: ScanBarcode,
  kamera: Camera,
  "bilinmeyen-barkod": Barcode,
  internet: WifiOff,
  "urun-bul": ScanSearch,
  "urun-yeri": MapPin,
  sayim: ClipboardList,
  "magaza-bolumleri": LayoutGrid,
  "magaza-bolum-adlari": LayoutGrid,
  "sayim-topla": Sigma,
  "sayim-bitir": ClipboardCheck,
  "mal-kabul": PackageCheck,
  "mal-kabul-dosya": FileUp,
  "stok-cikisi": PackageMinus,
  "depo-transferi": ArrowLeftRight,
  "acilis-sayimi": DoorOpen,
  "sayim-dosya": FileUp,
  "sayim-onay": ClipboardCheck,
  "raf-notlari": ClipboardPen,
  "istek-onay": ClipboardCheck,
  "belge-durumu": Hourglass,
  "cikis-tamamla": PackageMinus,
  "stok-ozeti": PackageSearch,
  depolar: Warehouse,
  "depo-bolumleri": LayoutGrid,
  "bolum-sec": MapPin,
  "bolum-tasi": ArrowLeftRight,
  "bolum-sayimi": ScanBarcode,
  "bolum-sayimi-onay": ClipboardCheck,
  kacak: TrendingDown,
  urunler: Tag,
  cesitler: Palette,
  "toplu-fiyat": Tags,
  etiket: Printer,
  "kdv-kenya": Percent,
  "kdv-turkiye": Percent,
  "ice-aktar": FileSpreadsheet,
  bugun: Sun,
  "liste-doldur": ClipboardCheck,
  "liste-gecmis": ClipboardList,
  "liste-duzenle": ClipboardPen,
  vardiya: CalendarClock,
  "vardiya-yaz": CalendarPlus,
  hatirlaticilarim: BellRing,
  "hesap-ac": UserPlus,
  hesabim: UserRound,
  "menu-adlari": LayoutList,
};

const ADIM_IKONU: Readonly<Record<AdimKimligi, LucideIcon>> = {
  acilis: Sun,
  "gun-ici": ScanBarcode,
  gelen: PackageCheck,
  cikan: PackageMinus,
  "gun-sonu": Banknote,
  kapanis: MoonStar,
};

/** Yardımı okuyanın mağazası: seçili şube mağazaysa o; şubelerle sınırlı yöneticinin "Tümü"sünde şubelerinin hepsi mağazaysa ilki. Kafede null */
export function yardimMagazasi(secili: BranchScope | null, tip: SubeTipi | null | undefined, kutuk: readonly BranchRow[] | null): BranchRow | null {
  if (!secili || !kutuk || !tip || isTuruOf(tip.businessType) !== "perakende") return null;
  const magaza = (b: BranchRow) => b.kind === "fiziksel" && isTuruOf(b.businessType) === "perakende";
  return kutuk.find((b) => b.id === secili && magaza(b)) ?? kutuk.find((b) => b.active && magaza(b)) ?? null;
}

/** Okuyanın mağazadaki menüsü, kenar çubuğuyla aynı süzgeçler (src/components/panel/sidebar.tsx) */
export function magazaMenusu(rol: Role, sube: BranchRow, kisi: KapsamKisisi | null): NavNode[] {
  return paraAgaci(kapsamAgaci(navTreeFor(rol, branchFeatures(sube), sube), kisi), sube.currency, sube);
}

/** Ekran bu mağazada okuyana açık mı (rol, şube özelliği, iş türü, para birimi, yöneticinin kapsamı) */
export function magazadaAcik(rol: Role, sube: BranchRow, kisi: KapsamKisisi | null): (href: string) => boolean {
  const ozellikler = branchFeatures(sube);
  return (href) => {
    const yol = href.split(/[?#]/)[0];
    return canOpen(rol, yol) && (!kisi || canOpenFor(kisi, yol)) && screenFeatureOn(yol, ozellikler, sube, sube.currency);
  };
}

/** Menüdeki yol: ["Stok", "Sayım"], menünün dilinde; menüde ayrı satırı olmayan Hesabım profil menüsünden */
function menuYolu(agac: readonly NavNode[], href: string, menuDili: SubeDili): string[] {
  for (const n of navDilde([...agac], menuDili)) {
    if (n.href === href) return [n.label];
    const c = n.children?.find((x) => x.href === href);
    if (c) return [n.label, c.label];
  }
  const alt = NAV_FOOTER.find((i) => i.href === href);
  return alt ? [navAdi(alt.label, menuDili)] : [];
}

/** Metnin işaretleri: `**Düğme**` koyu ad, `{yol:/panel/…}` okuyanın menüsündeki yol (`menuDili`: menü kişinin dilinde, ekran okuyucuya da) */
export function metniCiz(metin: string, agac: readonly NavNode[], t: MagazaYardimMetinleri, menuDili: SubeDili = "tr"): ReactNode {
  return metin.split(/(\*\*[^*]+\*\*|\{yol:[^}]+\})/).map((p, i) => {
    if (p.startsWith("**"))
      return (
        <strong key={i} className="font-semibold text-ink">
          {p.slice(2, -2)}
        </strong>
      );
    if (p.startsWith("{yol:")) {
      const href = p.slice(5, -1);
      const yol = menuYolu(agac, href, menuDili);
      return (
        <strong key={i} className="font-semibold text-ink" lang={yol.length ? menuDili : undefined}>
          {yol.length ? yol.join(" › ") : ((t.ekranAdi as Record<string, string>)[href] ?? "")}
        </strong>
      );
    }
    return <Fragment key={i}>{p}</Fragment>;
  });
}

/** Menüdeki ad ve ekranın şubenin dilindeki adı; ikisi aynıysa satır çıkmaz */
export function menuAdlari(agac: readonly NavNode[], t: MagazaYardimMetinleri): { href: string; menu: string; ad: string }[] {
  const adlar = t.ekranAdi as Record<string, string>;
  return agac
    .flatMap((n) => (n.children ? n.children.map((c) => ({ href: c.href, menu: `${n.label} › ${c.label}` })) : n.href ? [{ href: n.href, menu: n.label }] : []))
    .filter((s) => adlar[s.href] && adlar[s.href] !== s.menu.split(" › ").at(-1))
    .map((s) => ({ ...s, ad: adlar[s.href] }));
}

export interface MagazaYardimi {
  dil: SubeDili;
  t: MagazaYardimMetinleri;
  adimlar: { id: AdimKimligi; href: string; baslik: string; govde: ReactNode }[];
  gruplar: { title: string; items: FaqItem[] }[];
}

interface Okuyan {
  rol: Role;
  sube: BranchRow;
  kisi: KapsamKisisi | null;
  /** Yardım'ın dili (`magazaDili`: kişinin seçimi, yoksa şubenin dili); verilmezse şubenin dili */
  dil?: SubeDili;
  /** Menünün dili (`istekDili`): dil seçmemiş yöneticide Türkçe. Menü de İngilizceyse menüdeki adların karşılıkları listelenmez, ortak ekranların düğmeleri İngilizce adıyla yazılır */
  menuDili?: SubeDili;
}

/** Okuyana çıkan bütün içerik; çizimden ayrı, testler bunu okur. */
export function magazaYardimi({ rol, sube, kisi, dil = subeDili(sube.locale), menuDili = "tr" }: Okuyan): MagazaYardimi {
  const t = magazaYardimMetinleri(dil, menuDili);
  const agac = magazaMenusu(rol, sube, kisi);
  const kime: YardimKitlesi = rol === "admin" ? "yonetici" : rol === "manager" ? "yetkili" : "herkes";
  const { adimlar, gruplar: hepsi } = yardimSuz({ dil, ulke: ulkeOf(sube.country).kod, kime, ozellikler: branchFeatures(sube), acik: magazadaAcik(rol, sube, kisi) });
  const gruplar = menuDili === "tr" ? hepsi : hepsi.map((g) => ({ ...g, sorular: g.sorular.filter((s) => s.id !== "menu-adlari") })).filter((g) => g.sorular.length);
  return {
    dil,
    t,
    adimlar: adimlar.map((id) => ({
      id,
      href: YARDIM_ADIMLARI.find((a) => a.id === id)!.yol,
      baslik: t.adim[id].baslik,
      govde: metniCiz(t.adim[id].metin, agac, t, menuDili),
    })),
    gruplar: gruplar.map((g) => ({
      title: t.grup[g.id],
      items: g.sorular.map((s) => ({
        id: s.id,
        q: t.soru[s.id].s,
        a:
          s.id === "menu-adlari" ? (
            <>
              {t.soru[s.id].c}
              <span className="mt-1 block">
                {menuAdlari(agac, t).map((m) => (
                  <span key={m.href} className="block">
                    <span lang="tr">{m.menu}</span>
                    {`: ${m.ad}`}
                  </span>
                ))}
              </span>
            </>
          ) : (
            metniCiz(t.soru[s.id].c, agac, t, menuDili)
          ),
        icon: SORU_IKONU[s.id] ?? CircleHelp,
        links: s.bag?.length ? s.bag.map((href) => ({ href, label: t.ekranAdi[href] })) : undefined,
      })),
    })),
  };
}

/**
 * Mağazanın Yardım'ı: günün sırası ve sorular, kişinin dilinde, seçmemişse şubenin. `ekGruplar`: sayfanın kendi sorularından mağazada da geçerli
 * olanlar (Türkçe). `kisi` yalnız şubelerle sınırlı yöneticide dolu. Async: sızıntı süpürmesi (tests/helpers/sunucu-cizimi.ts)
 * yalnız async bileşenin içini tarar
 */
export async function MagazaYardim({ ekGruplar = [], oburSubeNotu = false, children, ...okuyan }: Okuyan & { ekGruplar?: FaqGroup[]; oburSubeNotu?: boolean; children?: ReactNode }) {
  const { dil, t, adimlar, gruplar } = magazaYardimi(okuyan);
  const faq = [...buildFaq(gruplar, () => undefined), ...ekGruplar];
  return (
    <div lang={dil} className="space-y-4">
      <div className="px-1">
        <h2 className="text-lg font-semibold text-ink">{t.baslik}</h2>
        <p className="text-sm text-pretty text-ink-mute">{t.aciklama}</p>
        {oburSubeNotu ? <p className="mt-1 text-[13px] text-pretty text-ink-mute">{t.oburSubeNotu}</p> : null}
      </div>
      <Card>
        <CardHeader icon={<ClipboardCheck />} title={t.gunBaslik} description={t.gunAciklama} />
        <CardContent>
          <RoutineSteps
            metin={t.adimDugmesi}
            steps={adimlar.map((a) => {
              const Ikon = ADIM_IKONU[a.id];
              return {
                title: a.baslik,
                href: a.href,
                body: a.govde,
                icon: (
                  <IconTile size="sm" tone={toneFor(a.href)}>
                    <Ikon />
                  </IconTile>
                ),
              };
            })}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader icon={<CircleHelp />} title={t.soruBaslik} description={t.soruAciklama} />
        <CardContent>
          <Suspense fallback={<HelpFaqFallback groups={faq} metin={t.arama} />}>
            <HelpFaq groups={faq} metin={t.arama} />
          </Suspense>
        </CardContent>
      </Card>
      {children}
    </div>
  );
}
