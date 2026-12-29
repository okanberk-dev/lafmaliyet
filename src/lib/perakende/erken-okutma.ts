/**
 * Sayfa hazır olmadan okutulanlar (docs/MAGAZA-STOK.md › Kuyruk). Okutma kutusu sunucunun HTML'iyle görünür, okuyucuyu
 * dinleyen kanca betikler inip çalışınca kurulur: arada (yavaş telefonda bir saniyeyi geçer) okutulan barkod sessizce
 * kaybolurdu. `<head>`deki bu betik okutma belgesinde (sayım, mal kabul, stok çıkışı, depo transferi) tuşları ve dize
 * biçimindeki metni bekletir; kanca dinlemeye başlayınca `window.__erkenOkutma()` ile alır, aynı kurallarla işler
 * (components/barkod/use-barkod-okuyucu.ts). Dize biçimi yalnız odaktaki kutuya girer: kutu görünür görünmez odaklanır.
 *
 * Okutma kutusuna gelen karakter ve Enter o ana kadar yalnız bu betiğindir (kutuya düşmez, React'e gitmez): React etkileri bir
 * tuşun ortasında çalıştırabilir, aynı okutmayı kutunun dinleyicisi de sayardı. Okuyucusu kapalı ekranda (`data-okuyucu` yok)
 * kutuya, hiçbir sayfada başka kutuya karışmaz.
 */

import { MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_SAYIM_YOLU, MAGAZA_STOK_CIKISI_YOLU } from "./magaza-ekranlari";

const BELGELER = [MAGAZA_SAYIM_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_STOK_CIKISI_YOLU, MAGAZA_DEPO_TRANSFERI_YOLU].join("|").replaceAll("/", "\\/");

// DOMContentLoaded'da okutma ekranı yoksa belge kapalıdır: bırakılmazsa belge sonradan açılınca eski tuşlar okutma olurdu
export const ERKEN_OKUTMA_SCRIPT = `
(function(){
if(!/^(${BELGELER})\\/\\d+\\/?$/.test(location.pathname))return;
var K="[data-okuyucu] [data-barkod-kutusu]",y={capture:true},o=[],g=new MutationObserver(function(){
var k=document.querySelector(K);
if(!k||!k.offsetParent)return;
g.disconnect();
if(document.activeElement===document.body)k.focus({preventScroll:true});
});
function al(e){
var h=e.target,k=h.matches(K),t=e.type==="keydown";
if(o.length>=5000||(t?!k&&(h.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(h.tagName)):!k||e.inputType!=="insertText"||!e.data||e.data.length<6))return;
o.push(e);
if(k&&(!t||e.key==="Enter"||e.key.length===1&&!e.ctrlKey&&!e.altKey&&!e.metaKey)){e.preventDefault();e.stopImmediatePropagation()}
}
function birak(){
window.removeEventListener("keydown",al,y);
window.removeEventListener("beforeinput",al,y);
g.disconnect();
return o.splice(0);
}
g.observe(document,{childList:true,subtree:true});
window.addEventListener("keydown",al,y);
window.addEventListener("beforeinput",al,y);
document.addEventListener("DOMContentLoaded",function(){if(!document.querySelector("[data-okuyucu],[data-okutma-kabugu]"))birak()});
window.__erkenOkutma=birak;
})()`.replace(/\n/g, "");
