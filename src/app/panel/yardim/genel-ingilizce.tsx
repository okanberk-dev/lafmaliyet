import type { ReactNode } from "react";

import { hatalarMetin } from "@/app/panel/ayarlar/hatalar-metin";
import { ayarBolumuMetin, ayarlarMetin } from "@/app/panel/ayarlar/sayfa-metin";
import { yedekIndirMetin } from "@/app/panel/ayarlar/yedek-metin";
import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import { subeSayfasiMetin } from "@/app/yonetim/(konsol)/sube/[id]/metin";
import { konsolNotuMetin } from "@/components/panel/konsol-notu-metin";
import { navAdi } from "@/components/panel/nav";
import { kitMetin } from "@/components/ui/kit-metin";
import type { Dil } from "@/lib/dil";
import type { Katalog } from "@/lib/dil/katalog";
import { uyariMetin } from "@/lib/uyari/uyari-metin";
import { konsolMetin } from "@/lib/yonetim-metin";

import type { FaqItem } from "./faq-build";
import { pathOf } from "./nav-paths";

/**
 * Yöneticinin genel sorularından mağazada da çıkanların İngilizcesi (docs/DIL.md › Uzun yardım metni): Türkçesi page.tsx
 * FAQ_GROUPS'ta durur, kimlikle eşlenir; Türkçesi değişince burası da değişir (tests/dil-ayarlar-isler.test.ts eksiği ve
 * sayıları yakalar). Düğme, bölüm ve ekran adları kataloglardan, menünün dilinde (`menuDili`): dil seçmemiş yöneticide
 * panel Türkçedir, ad Türkçesiyle yazılır, ardına İngilizcesi
 */

type Cevap = Pick<FaqItem, "q" | "a">;

/** Ekrandaki ad; menü Türkçeyse Türkçesi, ayraçta İngilizcesi */
function ad<T>(k: Katalog<T>, sec: (m: T) => string, menuDili: Dil): ReactNode {
  const kalin = <strong className="font-semibold text-ink" lang={menuDili === "tr" ? "tr" : undefined}>{sec(k(menuDili))}</strong>;
  return menuDili === "tr" ? (
    <>
      {kalin} ({sec(k("en"))})
    </>
  ) : (
    kalin
  );
}

/** Menüdeki yol; Hesabım profil menüsündedir */
const yol = (href: string, menuDili: Dil): ReactNode => (
  <span className="font-medium text-ink" lang={menuDili === "tr" ? "tr" : undefined}>
    {(href === "/panel/hesap" ? ["Hesabım"] : pathOf(href)).map((x) => navAdi(x, menuDili)).join(" › ")}
  </span>
);

const CEVAP_EN: Readonly<Record<string, (menuDili: Dil) => Cevap>> = {
  claude: (d) => ({
    q: "Asking Claude about the panel",
    a: (
      <>
        In Claude (web or desktop), open{" "}
        <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" className="font-medium whitespace-nowrap text-ink underline underline-offset-2">
          Customize › Connectors
        </a>
        , press <strong className="font-semibold text-ink">Add custom connector</strong> and enter the address{" "}
        <code className="inline-block max-w-full rounded bg-surface px-1 font-mono text-[12px] break-all text-ink ring-1 ring-line sm:text-[13px]">https://ladmin.laffogato.net/api/mcp</code>.
        Press <strong className="font-semibold text-ink">Connect</strong>, sign in to the panel and give permission with your password. Claude reads the figures from the panel and shows how it
        worked them out; it can’t change anything. IBANs, tax numbers, phone numbers, email addresses, notes, and staff and customer names are not sent. You can remove the connection in{" "}
        {yol("/panel/hesap", d)} › {ad(hesapMetin, (m) => m.bagli.baslik, d)}. You need to connect again every 90 days, or when you change your password. Only an admin can connect it.
      </>
    ),
  }),
  "sube-ekleme": (d) => ({
    q: "Adding a branch, setting up a till and admin accounts (Management console)",
    a: (
      <>
        Only the primary admin can add, close or delete a branch, change its type or till software, set up a till on a computer, and look after the till key, the switch-over day to AsilPOS and the
        admin accounts. All of this is done in the Management console (yonetim.laffogato.net, with its own sign-in): {ad(konsolMetin, (m) => m.sekme.subeler.ad, d)}, the branch’s{" "}
        {ad(subeSayfasiMetin, (m) => m.sekme, d)} and {ad(konsolMetin, (m) => m.sekme.yoneticiler.ad, d)}. In the Asil admin panel these fields are read-only and say{" "}
        {ad(konsolNotuMetin, (m) => m.yapilir, d)}. In {yol("/panel/subeler", d)}, every admin can edit a branch’s name, opening day, card terminal rate and email address; in{" "}
        {yol("/panel/kullanicilar", d)}, they manage the manager and staff accounts.
      </>
    ),
  }),
  "hata-kaydi": (d) => ({
    q: "An alert ends with a code such as “(P-900, record 483920)”, or you got an email about an error",
    a: (
      <>
        The alert says what happened, why and what to do; the code at the end stands for the reason, and the record number for that one event
        {d === "tr" ? <> (<span lang="tr">{uyariMetin.tr.kopya.kayit("483920")}</span> on a Turkish screen)</> : null}. An alert with a code stays on the screen until you close it. If it says “Not saved”, nothing was
        written; if it says it may have been saved, reload the page and look for the record before you enter it again. If you can’t solve it, tap{" "}
        {ad(uyariMetin, (m) => m.kopya.kopyala, d)} on the alert and send the text to the developer: it has no names, amounts or passwords in it. Admins can type the code or the number into the
        search box in {yol("/panel/ayarlar", d)} › {ad(ayarBolumuMetin, (m) => m.hatalar, d)} to see what it means and the details. Errors stay there for 30 days: the same error is one line that
        says how many times it happened and when it was last seen (with the numbers of the last five times). If the screen says {ad(kitMetin, (m) => m.hata.kapali.baslik, d)}, your data is safe:
        the reason is on the screen, and the page comes back by itself once the database is open. When there is an error on the server, admins get at most one email a day. When a line is fixed,
        press {ad(hatalarMetin, (m) => m.cozuldu, d)}; if the error happens again, the line comes back. The top of the card also says whether the security policy (CSP) can be enforced.
      </>
    ),
  }),
  yedek: (d) => ({
    q: "How do I make a backup, and how is it restored?",
    a: (
      <>
        {yol("/panel/ayarlar", d)} › {ad(ayarBolumuMetin, (m) => m.yedek, d)} › {ad(yedekIndirMetin, (m) => m.indir, d)}: enter your password and all the data in the panel downloads in one file.
        Download one every month and keep it on your computer or in Google Drive; the bell reminds you when the last backup is more than 30 days old. The file holds takings, salaries and IBANs (no
        passwords), so don’t share it with anyone. You can’t restore a backup from the panel: if you need to, give the file to the developer. The workbook from{" "}
        {ad(ayarlarMetin, (m) => m.disaAktar.butunu, d)} on the same card is for reading; it can’t be restored.
      </>
    ),
  }),
};

/** Sorunun altındaki bağlantıların adı */
const BAG_EN: Readonly<Record<string, string>> = {
  "/panel/hesap#bagli-uygulamalar": `${navAdi("Hesabım", "en")} (${hesapMetin.en.bagli.baslik})`,
  "/panel/subeler": navAdi("Şubeler", "en"),
  "/panel/kullanicilar": navAdi("Kullanıcılar & roller", "en"),
  "/panel/ayarlar#hatalar": ayarBolumuMetin.en.hatalar,
  "/panel/ayarlar#yedek": ayarBolumuMetin.en.yedek,
};

/** Genel sorunun İngilizcesi; simgesi, adresleri ve sırası Türkçesinin */
export const genelIngilizce = (f: FaqItem, menuDili: Dil): FaqItem => ({
  ...f,
  ...CEVAP_EN[f.id]?.(menuDili),
  links: f.links?.map((l) => ({ ...l, label: BAG_EN[l.href] ?? l.label })),
});
