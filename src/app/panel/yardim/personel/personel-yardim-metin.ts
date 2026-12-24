import { katalog } from "@/lib/dil/katalog";

/** Personelin Yardım'ının başlıkları; adımların ve soruların gövdesi content.tsx ve ingilizce.tsx'te (docs/DIL.md › Uzun yardım metni) */
export const personelYardimMetin = katalog("personel yardımı", {
  tr: {
    baslik: "Yardım",
    aciklama: "Ekranlarınızda ne yapılır, adım adım",
    mudurOlarak: "Müdür olarak",
    mudurOlarakAciklama: "Personelin ekranlarına ek olarak şubenizde yaptıklarınız.",
    mudurNeYapar: "Müdür ne yapar?",
    mudurNeYaparAciklama: "Müdürün personelin ekranlarına ek olarak yaptıkları; yönetici olarak hepsi sizde de var.",
    magazaMudurAciklama: "Personelin ekranlarına ek olarak şubede yapılanlar.",
    neZaman: "Ne zaman ne yapılır?",
    neZamanAciklama: "Bir günün sırası; her adım ilgili ekranı açar.",
    nasil: "Nasıl yapılır?",
    nasilAciklama: "Ekranlarınızdaki işler ve yöneticinin onayına gidenler",
  },
  en: {
    baslik: "Help",
    aciklama: "What to do on your screens, step by step",
    mudurOlarak: "As a manager",
    mudurOlarakAciklama: "What you do in your branch on top of the staff screens.",
    mudurNeYapar: "What does a manager do?",
    mudurNeYaparAciklama: "What a manager does on top of the staff screens; as an admin you can do all of it too.",
    magazaMudurAciklama: "What is done in the branch on top of the staff screens.",
    neZaman: "What to do and when",
    neZamanAciklama: "A day in order; each step opens its screen.",
    nasil: "How do I…?",
    nasilAciklama: "Tasks on your screens and what needs an admin’s approval",
  },
});
