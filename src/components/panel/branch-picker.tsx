"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { useMetin } from "@/components/dil/dil-saglayici";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import {
  ALL_BRANCHES,
  BRANCH_PARAM,
  branchLinkStep,
  type BranchRow,
  type BranchScope,
  seciciGruplari,
  sortBranches,
} from "@/lib/branches";
import { BRANCH_VIEW_HREF } from "@/lib/branch-view";
import { duyurulacakSecim, SUBE_KANALI, type SubeYayini, subeYayiniAdimi, subeYayiniOku } from "@/lib/sube-yayini";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { chooseBranchScope } from "@/server/actions/branches";

import { useActionTransition } from "../ui/action-error";
import { Select } from "../ui/form";
import { BRANCH_LEAVE } from "../ui/leave-guard";

/** Grup başlığı: para biriminin adı ("Türk lirası", "Kenya şilini"); tanınmayan kod olduğu gibi */

/**
 * Panelin şube seçicisi (docs/SUBE.md › Seçici). Kenar çubuğunun başlığının altında durur: masaüstünde sürekli
 * görünür, telefonda çekmecenin içinde.
 *
 * Seçim yalnız görünümü süzer, yetki vermez. Tek kaynağı ÇEREZ'dir (`chooseBranchScope`): Next'te `layout.tsx`
 * adresin sorgusunu almaz, yani seçici `?sube=`'yi kendi başına göremez — çerez olmasa kenar çubuğu ile sayfanın
 * içeriği ayrı şube gösterebilirdi. Paylaşılan bağlantıdaki `?sube=` bu yüzden açılışta çereze BENİMSETİLİR ve
 * adresten düşürülür: bağlantı yine çalışır, panelin tamamı tek seçimde kalır.
 *
 * Tek şube açıkken seçici gösterilmez: tek şubeli bir işletmeye "Tümü / Tuzla" sormak gürültü olur.
 *
 * Para birimi (P4; docs/SUBE.md › Tümü ve para birimi): "Tümü" yalnız ana para birimindeki şubeleri toplar. Başka para
 * birimiyle çalışan açık şube varsa liste gruplanır: ana para grubunda "Tümü" ve Türk lirası şubeleri, ayrı grupta yabancı
 * şube para birimi rozetiyle ("Nairobi · KES"). Öyle bir şube yokken çizim bugünküyle aynı (tests/para-kapsami.test.ts).
 *
 * Başka sekme (PN16; src/lib/sube-yayini.ts): seçimi değişen sekme yeni değeri duyurur; öbür sekmeler (görünürse hemen,
 * arka plandaysa öne gelince) sayfayı sunucudan yeniler, seçici ve içerik yeni çerezle çizilir. Kaydedilmemiş form o sekmede
 * seçicideki değişiklik gibi önce sorar (`BRANCH_LEAVE`).
 */
export function BranchPicker({
  scope,
  branches,
  locked = false,
  companyWide = null,
  kapsamIpucu = null,
}: {
  scope: BranchScope;
  branches: readonly BranchRow[];
  locked?: boolean;
  companyWide?: string | null;
  /** Şubelerle sınırlı yönetici: "Tümü"nün altındaki satır ("Şubelerinizin toplamı"); öbür hesaplarda null */
  kapsamIpucu?: string | null;
}) {
  const m = useMetin(kabukMetin);
  const [pending, run] = useActionTransition();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  /** Benimsenen bağlantı (yol + sorgu); adreste ?sube= yokken null */
  const benimsenen = useRef<string | null>(null);

  // Derin bağlantı: her bağlantının ?sube='si BİR KEZ çereze yazılır ve adresten düşer (çerez zaten oysa yalnız düşer).
  // Anahtar bağlantının kendisi, değer değil: aynı bağlantı yeniden açılınca yine benimsenir; adreste kalmış eski
  // ?sube= de seçiciden sonradan yapılan seçimi geri almaz (branchLinkStep; denetim 21 Kasım #22). Şubesi kilitli
  // personelde benimsenmez (sunucu da reddeder). # beklemeden önce okunur: sayfa içi yer (İşlem geçmişi) bağlantıyla kalır.
  useEffect(() => {
    const adim = branchLinkStep({ pathname, search, hash: window.location.hash, scope, branches, locked, adopted: benimsenen.current });
    benimsenen.current = adim.key;
    if (!adim.adopt) return;
    const { scope: secim, href } = adim.adopt;
    run(async () => {
      if (secim !== null) await chooseBranchScope({ scope: secim });
      router.replace(href);
    });
  }, [pathname, search, scope, branches, locked, router, run]);

  // Başka sekme: bu sekmede seçim değiştiyse duyurulur (ilk çizim değil)
  const onceki = useRef<string | null>(null);
  useEffect(() => {
    const secim = duyurulacakSecim(onceki.current, scope);
    onceki.current = scope;
    if (secim === null || typeof BroadcastChannel === "undefined") return;
    const kanal = new BroadcastChannel(SUBE_KANALI);
    kanal.postMessage({ scope: secim } satisfies SubeYayini);
    kanal.close();
  }, [scope]);

  // Öbür sekmenin duyurusu: seçim farklıysa sayfa yenilenir (arka plandaysa öne gelince). Bekleyen duyuru adres değişse de
  // kalsın diye ref'te
  const bekleyen = useRef<string | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const kanal = new BroadcastChannel(SUBE_KANALI);
    const uygula = (yeni: string) => {
      bekleyen.current = null;
      const q = new URLSearchParams(search);
      q.set(BRANCH_PARAM, yeni);
      // Kaydedilmemiş form önce sorar; "Kaydetmeden geç" ?sube= ile gelir ve çereze benimsenir (yukarıdaki etki)
      if (!window.dispatchEvent(new CustomEvent(BRANCH_LEAVE, { cancelable: true, detail: `${pathname}?${q}` }))) return;
      router.refresh();
    };
    kanal.onmessage = (e: MessageEvent) => {
      const adim = subeYayiniAdimi({ veri: e.data, scope, locked, gizli: document.hidden });
      const yeni = subeYayiniOku(e.data)?.scope ?? null;
      if (adim === "yenile" && yeni) uygula(yeni);
      else if (adim === "bekle") bekleyen.current = yeni;
      // Aynı seçime dönüldü: bekleyen yenileme gereksiz
      else if (yeni !== null) bekleyen.current = null;
    };
    const gorunur = () => {
      if (document.hidden || bekleyen.current === null) return;
      // Bu sekme arada aynı seçime geçtiyse yenilemeye gerek yok
      if (bekleyen.current === scope) bekleyen.current = null;
      else uygula(bekleyen.current);
    };
    document.addEventListener("visibilitychange", gorunur);
    return () => {
      kanal.close();
      document.removeEventListener("visibilitychange", gorunur);
    };
  }, [scope, locked, pathname, search, router]);

  const acik = sortBranches(branches.filter((b) => b.active));
  // Tek şubeli kapsamlı yönetici: seçici yok ama şubesinin adı yazar (kilitli hesap gibi)
  if (acik.length < 2 && !(locked && kapsamIpucu)) return null;
  // Para birimi grupları (P4): yabancı para birimli açık şube yokken düz liste, bugünkü çizim
  const gruplar = seciciGruplari(acik);

  // Şubesi yönetici tarafından belirlenen personel: seçici yerine yalnız şubenin adı
  if (locked) {
    return (
      <div className="shrink-0 px-1">
        <p className="mb-1.5 px-1 text-[11px] font-medium text-ink-mute">{m.sube.ad}</p>
        <p className="rounded-full bg-sunken px-4 py-2 text-sm font-medium text-ink">{acik.find((b) => b.id === scope)?.name ?? scope}</p>
      </div>
    );
  }

  return (
    <div className="shrink-0 px-1">
      <label htmlFor="sube-secici" className="mb-1.5 block px-1 text-[11px] font-medium text-ink-mute">
        {m.sube.ad}
      </label>
      <Select
        id="sube-secici"
        value={scope}
        disabled={pending}
        aria-busy={pending}
        onChange={(e) => {
          const secim = e.target.value;
          // Kaydedilmemiş form (Stok sayımı; şube değişince baştan kurulur) önce sorar: olayı iptal eder, seçici yerinde
          // kalır. "Kaydetmeden geç" bu adrese gider, ?sube= yukarıdaki etkiyle çereze benimsenir (src/components/ui/leave-guard.ts)
          const q = new URLSearchParams(search);
          q.set(BRANCH_PARAM, secim);
          if (!window.dispatchEvent(new CustomEvent(BRANCH_LEAVE, { cancelable: true, detail: `${pathname}?${q}` }))) {
            e.target.value = scope;
            return;
          }
          run(() => chooseBranchScope({ scope: secim }), { maybeSaved: true });
        }}
      >
        {gruplar.yabanci.length ? (
          <>
            {/* Ana para grubu: "Tümü" yalnız bu şubeleri toplar (P4); yabancı para birimli şube ayrı grupta, rozetiyle */}
            <optgroup label={m.sube.para[ANA_PARA_BIRIMI]}>
              <option value={ALL_BRANCHES}>{m.sube.tumu}</option>
              {gruplar.ana.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </optgroup>
            {gruplar.yabanci.map((g) => (
              <optgroup key={g.para} label={m.sube.para[g.para] ?? g.para}>
                {g.subeler.map((b) => (
                  <option key={b.id} value={b.id}>
                    {`${b.name} · ${g.para}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </>
        ) : (
          <>
            <option value={ALL_BRANCHES}>{m.sube.tumu}</option>
            {acik.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </>
        )}
      </Select>
      {/* Şubelerle sınırlı yöneticide "Tümü" firmanın değil, kendi şubelerinin toplamı.
          // yönetici-kapsamı: sube istemciye küme "hepsi" olarak gelir (istemciSecimi) */}
      {kapsamIpucu && scope === ALL_BRANCHES ? <p className="mt-1.5 px-1 text-xs text-ink-mute">{kapsamIpucu}</p> : null}
      {/* Şube seçiliyken firma geneline alınmış ekranlar (şube ayrımı 3): çipteki düğme tercihi hesaba kalıcı yazıyor, bu
          işaret görünür izi; bağlantı Hesabım › Şube görünümü */}
      {companyWide ? (
        <Link href={BRANCH_VIEW_HREF} className="mt-1.5 block truncate rounded-md text-xs text-ink-mute underline-offset-2 outline-none hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent/50" data-company-wide-mark>
          {companyWide}
        </Link>
      ) : null}
    </div>
  );
}
