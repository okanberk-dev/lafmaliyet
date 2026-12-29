/**
 * Sayfa hazır olmadan okutulanlar (docs/MAGAZA-STOK.md › Kuyruk). Okutma kutusu sunucunun HTML'iyle görünür, okuyucuyu
 * dinleyen kanca betikler inip çalışınca kurulur: arada (yavaş telefonda bir saniyeyi geçer) okutulan barkod sessizce
 * kaybolurdu. `<head>`deki bu betik okutma belgesinde (sayım, mal kabul, stok çıkışı, depo transferi) tuşları ve dize
 * biçimindeki metni bekletir; kanca dinlemeye başlayınca `window.__erkenOkutma()` ile alır, aynı kurallarla işler
 * (components/barkod/use-barkod-okuyucu.ts). Dize biçimi yalnız odaktaki kutuya girer: kutu görünür görünmez odaklanır.
 *
 * Okutma kutusuna gelen karakter, silme ve Enter o ana kadar yalnız bu betiğindir (kutuya düşmez, React'e gitmez): React etkileri
 * bir tuşun ortasında çalıştırabilir, aynı okutmayı kutunun dinleyicisi de sayardı. Odak düğmedeyken gelen dize okutması ve
 * okutmanın son eki de (Enter, Tab) kancadaki gibi durur: barkod kutuda kalmaz, odak kaymaz, düğmeye basılmaz. Okuyucusu kapalı
 * ekranda (`data-okuyucu` yok) kutuya, hiçbir sayfada başka kutuya karışmaz. Tutulanlar o adresin belgesinindir: başka belgeye
 * geçilince atılır.
 */

import { MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_SAYIM_YOLU, MAGAZA_STOK_CIKISI_YOLU } from "./magaza-ekranlari";

const BELGELER = [MAGAZA_SAYIM_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_STOK_CIKISI_YOLU, MAGAZA_DEPO_TRANSFERI_YOLU].join("|").replaceAll("/", "\\/");

// Eşikler algilayici.ts'nindir (en az 6 karakter, son ek 300 ms içinde, karakterler arası ortalama 35 ms), kafe sayfası okuyucu
// modülünü yüklemesin diye burada yazılıdır; tests/erken-okutma.test.ts denetler.
// DOMContentLoaded'da okutma ekranı yoksa belge kapalıdır: bırakılmazsa belge sonradan açılınca eski tuşlar okutma olurdu
export const ERKEN_OKUTMA_SCRIPT = `
(function(){
var p=location.pathname;
if(!/^(${BELGELER})\\/\\d+\\/?$/.test(p))return;
var K="[data-okuyucu] [data-barkod-kutusu]",y={capture:true},o=[],g=new MutationObserver(function(){
var k=document.querySelector(K);
if(!k||!k.offsetParent)return;
g.disconnect();
if(document.activeElement===document.body)k.focus({preventScroll:true});
});
function al(e){
if(!e.target.matches||e.type==="keydown"&&!e.key)return;
var h=e.target,k=h.matches(K),v=document.querySelector(K),t=e.type==="keydown",u=e.key,m=e.ctrlKey||e.altKey||e.metaKey,s=o[o.length-1],x=o[o.length-6];
if(o.length>=5000||!k&&(h.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(h.tagName)))return;
if(!t&&(!v||e.inputType!=="insertText"||!e.data||(k?e.data.length<6:!/^(\\d{8}|\\d{12,13})$/.test(e.data.trim()))))return;
o.push(e);
if(!t||k&&(u==="Enter"||!m&&(u.length===1||u==="Backspace"))
||v&&(u==="Enter"||u==="Tab")&&!m&&!e.shiftKey&&s&&Math.abs(e.timeStamp-s.timeStamp)<=300&&(s.type==="beforeinput"||x&&s.key.length===1&&s.timeStamp-x.timeStamp<=175)
){e.preventDefault();e.stopImmediatePropagation()}
}
function birak(){
window.removeEventListener("keydown",al,y);
window.removeEventListener("beforeinput",al,y);
g.disconnect();
var x=o.splice(0);
return location.pathname===p?x:[];
}
g.observe(document,{childList:true,subtree:true});
window.addEventListener("keydown",al,y);
window.addEventListener("beforeinput",al,y);
document.addEventListener("DOMContentLoaded",function(){if(!document.querySelector("[data-okuyucu],[data-okutma-kabugu]"))birak()});
window.__erkenOkutma=birak;
})()`.replace(/\n/g, "");
