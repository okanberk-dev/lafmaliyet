import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

/** Ayarlar › Açılış öncesi kayıtlar: kart (backfill-card.tsx) ve listesi (backfill-client.tsx); satırların sözü src/lib/branch-backfill-metin.ts */
export const acilisOncesiKartMetin = katalog("açılış öncesi kayıtlar bölümü", {
  tr: {
    baslik: "Açılış öncesi kayıtlar",
    aciklama:
      "İkinci şube açılmadan önce girilen, şubesi boş (işletme geneli) gider, sabit gider, yatırım ve ödemeleri ilk şubeye toplu atayın; ortak kalacakları işaretten çıkarın. Tümü'nün rakamı değişmez, Geri al vardır.",
    bekliyor: (n: number, sube: string, gun: string) => `${n} şubesiz kayıt ${sube} için bekliyor (${gun} öncesi)`,
    yok: "Açılıştan önceki şubesiz kayıt yok",

    hedef: "Hedef şube",
    hedefIpucu: (sube: string, gun: string) => `${sube} ${gun} günü açıldı; ondan önceki şubesiz kayıtlar listelenir.`,
    subeninYok: (sube: string) => `${sube} açılmadan önceki şubesiz kayıt yok`,
    secili: (n: number, toplam: number) => `${n} / ${toplam} kayıt seçili`,
    hepsiniSec: "Hepsini seç",
    hicbiri: "Hiçbirini seçme",
    ataEtiketi: (kayit: string, sube: string) => `${kayit}: ${sube}'ya ata`,
    atlanir: (neden: string) => `Atlanır: ${neden}`,
    isaretsiz: (neden: string) => `İşaretsiz geldi: ${neden}`,
    kapaliDonem: "Kapalı dönem",
    ataDugmesi: (n: number, sube: string) => `${n} kaydı ${sube} şubesine ata`,
    kalirNotu: "İşaretini kaldırdığınız kayıt işletme geneli kalır, dokunulmaz.",

    onayBaslik: (n: number, sube: string) => `${n} kayıt ${sube} şubesine atanacak`,
    onayMetni:
      "Kayıtların şubesi işletme genelinden hedef şubeye geçer; tutar ve tarih değişmez. Tümü'nün rakamı aynı kalır, şube seçiliyken o şubenin listesi ve kârı değişir. İşlem geçmişine her kayıt yazılır; Geri al aynı ekranda.",
    ata: "Ata",

    atandi: (n: number, sube: string) => `${n} kayıt ${sube} şubesine atandı`,
    atandiMetni: (no: string) => `Toplu atama ${no}. İşlem geçmişinde her kayıt eski → yeni şube ile yazıldı.`,
    atlandi: (n: number, liste: string) => ` ${n} kayıt atlandı: ${liste}.`,
    atandiBildirim: (no: string) => `Toplu atama ${no}; Geri al aşağıda`,
    geriAl: "Geri al",
    geriAlNo: (no: string) => `Geri al (${no})`,
    geriDondu: (n: number) => `${n} kayıt işletme geneline döndü`,
    dokunulmadi: (n: number, neden: string) => `${n} kayıt dokunulmadı: ${neden}`,
    sonAtamalar: "Son toplu atamalar",
    atama: (n: number, sube: string) => `${n} kayıt → ${sube}`,
  },
  en: {
    baslik: "Records before opening",
    aciklama:
      "Expenses, fixed expenses, investments and payments entered before the second branch opened have no branch (they are business-wide). Assign them to the first branch in one go here; untick the ones that stay shared. The figures under All branches don’t change, and you can undo it.",
    bekliyor: (n, sube, gun) => `${cogul(n, "record", "records")} without a branch waiting for ${sube} (before ${gun})`,
    yok: "No records without a branch from before the opening",

    hedef: "Assign to branch",
    hedefIpucu: (sube, gun) => `${sube} opened on ${gun}; the list shows records without a branch from before that day.`,
    subeninYok: (sube) => `No records without a branch from before ${sube} opened`,
    secili: (n, toplam) => `${n} of ${cogul(toplam, "record", "records")} selected`,
    hepsiniSec: "Select all",
    hicbiri: "Select none",
    ataEtiketi: (kayit, sube) => `${kayit}: assign to ${sube}`,
    atlanir: (neden) => `Skipped: ${neden}`,
    isaretsiz: (neden) => `Not ticked: ${neden}`,
    kapaliDonem: "Closed period",
    ataDugmesi: (n, sube) => `Assign ${cogul(n, "record", "records")} to ${sube}`,
    kalirNotu: "A record you untick stays business-wide and isn’t changed.",

    onayBaslik: (n, sube) => `Assign ${cogul(n, "record", "records")} to ${sube}?`,
    onayMetni:
      "The records move from business-wide to the branch you chose; amounts and dates don’t change. The figures under All branches stay the same; when the branch is selected, its list and profit change. Every record is written to the activity log; you can undo it on this screen.",
    ata: "Assign",

    atandi: (n, sube) => `${cogul(n, "record", "records")} assigned to ${sube}`,
    atandiMetni: (no) => `Assignment ${no}. The activity log shows the old → new branch of every record.`,
    atlandi: (n, liste) => ` ${cogul(n, "record", "records")} skipped: ${liste}.`,
    atandiBildirim: (no) => `Assignment ${no}; Undo is below`,
    geriAl: "Undo",
    geriAlNo: (no) => `Undo (${no})`,
    geriDondu: (n) => `${cogul(n, "record is", "records are")} business-wide again`,
    dokunulmadi: (n, neden) => `${cogul(n, "record wasn’t", "records weren’t")} changed: ${neden}`,
    sonAtamalar: "Recent assignments",
    atama: (n, sube) => `${cogul(n, "record", "records")} → ${sube}`,
  },
});
