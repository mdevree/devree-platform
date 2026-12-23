import {languages,shortList} from './taallink';
const names=(tag:string)=>new Intl.DisplayNames([tag],{type:'language',languageDisplay:'dialect'});
const rows=languages.map(tag=>({tag,native:names(tag).of(tag),nl:names('nl').of(tag),en:names('en').of(tag)}));
export function page(proof=""){
 return String.raw`<!doctype html>
<html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">

<title>De Vree Makelaardij · Terugbelverzoek</title>
<style>
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;color:#011a14;background:white;font:17px/1.55 -apple-system,system-ui,"Segoe UI",Roboto,Ubuntu,"Helvetica Neue",sans-serif}
a{color:#03543d;text-underline-offset:3px}
a:hover{text-decoration:underline}
a:focus-visible,summary:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #197c61;outline-offset:3px}
header{margin:auto;max-width:1340px;padding:0 24px}
.contact,.brand,.links,.bar,.contact a{display:flex;align-items:center}
.contact{gap:5px;justify-content:flex-end;flex-wrap:wrap}
.contact a{font-size:16px;gap:7px;background:#edf2f7;padding:4px 8px;border-radius:3px;color:#011a14;text-decoration:none}
.contact a:hover,.links a:hover{text-decoration:underline}
.bar{min-height:80px;justify-content:space-between;position:relative}
.brand{gap:14px}
.brand img{object-fit:contain}
.links{gap:22px}
.links a{color:#295346;text-decoration:none}
#toggle{display:none}
.hero{background-color:#023c2e;background-image:linear-gradient(90deg,rgba(0,39,30,.96),rgba(0,38,28,.76) 54%,rgba(0,37,29,.26)),url(/wp-content/uploads/2026/12/spijkenisse-lucht-1024x768.avif);background-position:center 52%;background-size:cover;color:#fff}
.inner{max-width:1120px;padding:40px 24px;margin:auto}
.eyebrow{display:block;color:#ffebbe;letter-spacing:.13em;font-weight:800;font-size:13px;text-transform:uppercase}
h1{font-size:clamp(34px,3.8vw,48px);letter-spacing:-.04em;line-height:1.09;margin:9px 0 11px;max-width:23ch;text-wrap:balance}
p{margin:0}
.hero p{font-size:19px;line-height:1.4;font-weight:500;max-width:48ch;text-wrap:balance}
.content{padding:34px 24px 54px;margin:auto;max-width:1120px;display:grid;grid-template-columns:minmax(0,1.8fr) minmax(250px,1fr);gap:clamp(36px,7vw,100px)}
h2,label{display:block;margin:0 0 12px;color:#00452f;font-weight:700;font-size:22px;line-height:1.3;letter-spacing:-.02em}
label span{font-weight:400;font-size:17px;color:#295346}
aside{padding:18px 0 0;border-top:2px solid #7db78e;align-self:start}
aside p[lang=en]{margin:9px 0 14px;font-size:16px;color:#39594e}
aside a{font-weight:600}
input,button{width:100%;padding:13px 16px;font:inherit;color:inherit;background:white;border:1px solid #b1c6be;border-radius:4px;cursor:pointer}
.search{position:relative}
.search svg{position:absolute;top:50%;transform:translateY(-50%);left:15px;pointer-events:none;color:#295346}
input{padding-left:46px;cursor:text;appearance:none;min-width:0}
#buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:18px 0}
#buttons button{display:flex;flex-direction:column;justify-content:center;text-align:left;overflow-wrap:anywhere;position:relative;padding-right:32px;line-height:1.4}
#buttons b{color:#00452f;font-size:19px}
#buttons span{font-size:15px;color:#39594e}
#buttons button:after{content:'';position:absolute;right:17px;top:calc(50% - 5px);height:9px;width:9px;border:solid #03543d;border-width:2px 2px 0 0;transform:rotate(45deg)}
#buttons button:hover,#back:hover{background:#f1f7f4;border-color:#03543d}
#more,#submit{background:#03543d;color:white;border:1px solid #03543d;font-weight:700}
#more:hover,#submit:hover{background:#013c2c}
#back{margin-top:12px;color:#03543d;border-color:#03543d;font-weight:600}
button:disabled{opacity:.6;cursor:default}
#notice:not(:empty){border-left:4px solid #03543d;padding:16px 18px;background:#f1f7f4;margin-bottom:16px;font-weight:600}
#notice a{display:inline-block;margin-top:8px}
#label{font-size:29px;overflow-wrap:anywhere;margin-bottom:2px;text-align:left}
#subtitle{color:#39594e}
#preview{margin:20px 0}
#destination{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 14px;padding:12px 15px;background:#edf2f7;border-radius:4px;margin-bottom:20px;color:#143e32}
#destLabel{font-size:15px}
#phone{font-weight:700;font-size:18px;font-variant-numeric:tabular-nums;white-space:nowrap;letter-spacing:.015em}
#retry{margin-bottom:20px}
footer{border-top:1px solid #d6e5df;padding:20px 24px;color:#295346;font-size:15px}
footer div{margin:auto;max-width:1072px}
@media(max-width:940px){
 #toggle{display:flex;align-items:center;justify-content:center;border:none;color:#295346;width:44px;height:44px;padding:0;justify-self:end}
 .links{display:none;position:absolute;z-index:2;right:0;top:100%;width:min(310px,100%);background:#fff;box-shadow:0 8px 18px #011a1424;padding:12px 18px}
 .links a{display:block;padding:10px 0}
 #toggle[aria-expanded=true]+.links{display:block}
}
@media(max-width:760px){
 header{padding:0 20px}
 .contact{justify-content:space-between;gap:2px}
 .contact a{font-size:clamp(12px,3.4vw,15px);gap:4px;padding:5px 4px;min-height:32px}
 .contact svg{width:13px}
 .bar{min-height:74px}
 .brand{display:grid;grid-template-columns:44px 1fr 44px;gap:0;flex:1}
 .brand img:first-child{width:28px;height:51px}
 .brand img:last-child{justify-self:center;max-width:100%;height:auto}
 #toggle{margin-left:-44px}
 .hero{background-image:linear-gradient(90deg,rgba(0,38,29,.90),rgba(0,38,29,.61)),url(/wp-content/uploads/2026/12/spijkenisse-lucht-1024x768.avif)}
 .inner{padding:25px 22px 27px}
 h1{font-size:clamp(29px,8.35vw,37px);line-height:1.1}
 .hero p{font-size:16px}
 .eyebrow{font-size:12px}
 .content{display:block;padding:23px 20px 28px}
 #buttons{gap:10px;margin:13px 0}
 #buttons button{padding:12px 22px 12px 12px}
 #buttons button:after{right:11px;width:7px;height:7px}
 #buttons b{font-size:17px}
 label{font-size:20px;margin-bottom:8px}
 input,#more,#submit,#back{font-size:16px;padding-top:12px;padding-bottom:12px}
 aside{margin-top:29px;font-size:16px}
 aside h2{font-size:20px}
 footer{padding:15px 20px}footer strong{display:block}footer span{display:none}
}
@media(max-width:365px){.contact svg{display:none}#buttons b{font-size:16px}#buttons button{padding-left:9px}.content,header{padding-left:15px;padding-right:15px}}
</style>
<body>
<header>
 <div class="contact">
  <a href="tel:+31181611919"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3H3c-1 0-1 1-1 2 1 9 8 16 17 17 1 0 2 0 2-1v-5l-5-2-2 2c-3-1-5-3-6-6l2-2-2-5z"/></svg>0181-611919</a>
  <a href="mailto:info@devreemakelaardij.nl"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="1"/><path d="m2 6 10 8L22 6"/></svg>info@devreemakelaardij.nl</a>
 </div>
 <div class="bar">
  <a class="brand" href="/" target="_blank" rel="noopener noreferrer"><img src="/wp-content/uploads/2025/nvm-koninlijke-34x62.png" width="34" height="62" alt="NVM"><img src="/wp-content/uploads/2017/01/DEVREE-300x102.png" alt="De Vree Makelaardij" width="140" height="48"></a>
  <button id="toggle" aria-expanded="false" aria-controls="links" aria-label="Menu"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg></button>
  <nav class="links" id="links" aria-label="Website">
   <a href="/verkoop/" target="_blank" rel="noopener noreferrer">Woning verkopen</a>
   <a href="/aankoop/" target="_blank" rel="noopener noreferrer">Woning kopen</a>
   <a href="/taxatie/" target="_blank" rel="noopener noreferrer">Taxatie</a>
   <a href="/aanbod/" target="_blank" rel="noopener noreferrer">Aanbod</a>
   <a href="/contact/" target="_blank" rel="noopener noreferrer">Advies &amp; Contact</a>
  </nav>
 </div>
</header>
<main>
 <div class="hero"><div class="inner">
  <span class="eyebrow">Terugbelverzoek</span>
  <h1>In welke taal mogen we u terugbellen?</h1>
  <p lang="en">Which language would you prefer for a callback?</p>
 </div></div>
 <div class="content">
  <div>
   <div id="notice" role="status" tabindex="-1"></div>
   <button id="retry" hidden>Opnieuw proberen · Try again</button>
   <section id="choose" hidden>
    <div id="destination"><span id="destLabel">We bellen u terug op · <span lang="en">Callback number</span></span><bdi id="phone" dir="ltr"></bdi></div>
    <label for="q">Zoek uw taal <span lang="en">· Search</span></label>
    <div class="search"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input id="q" type="search" dir="auto" autocomplete="off" placeholder="العربية, Deutsch, Français…"></div>
    <div id="buttons"></div><button id="more">Alle talen bekijken · All languages</button>
   </section>
   <section id="confirm" hidden><h2 id="label" tabindex="-1"></h2><p id="subtitle"></p><p id="preview"></p>
    <div id="numberFields" hidden>
      <label id="numberLabel" for="number">Op welk nummer mogen we u bellen?</label>
      <input id="number" style="padding-left:12px" type="tel" autocomplete="tel" maxlength="28" dir="ltr" placeholder="+31 6 12 34 56 78" aria-describedby="check consent" required>
      <div aria-hidden="true" style="position:absolute;left:-10000px"><label for="website">Website</label><input id="website" tabindex="-1" autocomplete="off"></div>
      <p id="check" style="margin-top:8px;color:#972921" role="alert"></p>
      <p id="consent" style="margin:12px 0 18px;font-size:16px"></p>
    </div>
    <button id="submit" lang="en">Request a callback</button><button id="back">Andere taal · Change language</button></section>
   <noscript>Schakel JavaScript in of bel 0181 611 919. · Please enable JavaScript or call 0181 611 919.</noscript>
  </div>
  <aside><h2>Goed om te weten</h2>${proof?'<p>We controleren uw nummer en taalvoorkeur als we u bellen. Daarna bewaren we uw voorkeur voor een volgend contact.</p><p lang="en">We’ll check your number and language when we call, then save your preference for future contact.</p>':'<p>Uw taalkeuze geldt alleen voor dit terugbelverzoek. Pas na uw bevestiging ontvangen wij uw aanvraag.</p><p lang="en">Your choice applies to this callback only. We receive your request once you confirm it.</p>'}<a href="tel:+31181611919">0181 611 919</a></aside>
 </div>
</main>
<footer><div><strong>De Vree Makelaardij B.V.</strong><span> &nbsp; · &nbsp; </span>De Zoom 3-5, Spijkenisse</div></footer>
<script>
const rows=${JSON.stringify(rows)},first=${JSON.stringify(shortList)};
const el=id=>document.getElementById(id);
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l').replace(/ı/g,'i').trim();
let full=false,selected='',busy=false;
const proof=${JSON.stringify(proof)};
const token=proof?'':location.hash.slice(1);
if(token)history.replaceState(null,'',location.pathname);
const notice=el('notice');
const menu=el('toggle');
function closeMenu(){menu.setAttribute('aria-expanded','false')}
menu.onclick=()=>menu.setAttribute('aria-expanded',String(menu.getAttribute('aria-expanded')!=='true'));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.getAttribute('aria-expanded')==='true'){closeMenu();menu.focus()}});
document.addEventListener('click',e=>{if(!menu.contains(e.target))closeMenu()});
const labels={en:'Request a callback',pl:'Proszę o telefon',tr:'Beni arayın',uk:'Передзвоніть мені'};
const destination=el('destination');
const destLabels={en:'We will call you on',pl:'Oddzwonimy na numer',tr:'Aranacak numara',uk:'Ми зателефонуємо вам за номером'};
const nums={
 en:['What number should we call?','We will save your preferred language once we have verified your number.','Please check your phone number.'],
 pl:['Na jaki numer mamy oddzwonić?','Po zweryfikowaniu numeru zapiszemy preferowany język.','Sprawdź numer telefonu.'],
 tr:['Hangi numarayı arayalım?','Numaranızı doğruladıktan sonra dil tercihinizi kaydedeceğiz.','Telefon numaranızı kontrol edin.'],
 uk:['На який номер вам зателефонувати?','Після перевірки номера ми збережемо вашу мовну перевагу.','Перевірте номер телефону.']
};
function finish(message){
 el('choose').hidden=true;el('confirm').hidden=true;notice.textContent=message;notice.focus()
}
function request(data){
 return fetch(location.pathname,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(proof?data:{token,...data})});
}
async function loadNumber(){
 el('retry').hidden=true;
 notice.textContent='Even geduld… · Please wait…';
 try{
  const result=await request({action:'preview'});
  if([400,404].includes(result.status))return finish('Deze link is verlopen of ongeldig. · Link expired or invalid. 0181 611 919');
  if(result.status!==200)throw Error();
  const {last4}=await result.json();
  if(typeof last4!=='string'||!/^[0-9]{4}$/.test(last4))throw Error();
  el('phone').textContent='06 •• •• '+last4.slice(0,2)+' '+last4.slice(2);
  notice.textContent='';el('choose').hidden=false;render();
 }catch{
  notice.textContent='We kunnen uw nummer nu niet controleren. · We could not check your number.';
  el('retry').hidden=false;
 }
}
el('number').oninput=()=>{el('check').textContent='';notice.textContent=''};
el('number').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();el('submit').click()}};
el('retry').onclick=loadNumber;
el('submit').onclick=async()=>{
 if(!selected||busy)return;
 const phone=el('number').value.trim();
 const warning=()=>{el('check').textContent=(nums[selected]||nums.en)[2];el('number').focus()};
 if(proof){
  el('check').textContent='';
  const digits=phone.replace(/[ ().-]/g,'').replace(/^00/,'+');
  if(!/^(?:0[1-9][0-9]{8}|31[1-9][0-9]{8}|[+][1-9][0-9]{7,14})$/.test(digits))return warning();
 }
 busy=true;el('number').disabled=el('submit').disabled=el('back').disabled=true;
 notice.textContent='';
 try{
  const result=await request(proof?{proof,phone,lang:selected,website:el('website').value}:{lang:selected});
  if(proof){
   if(result.status===201){
    el('number').value='';
    return finish(({pl:'Dziękujemy. Otrzymaliśmy prośbę o telefon.',tr:'Teşekkürler. Talebinizi aldık.',uk:'Дякуємо. Ми отримали ваш запит.'})[selected]||'Uw verzoek is ontvangen. · Callback requested. ✓');
   }
   busy=false;el('number').disabled=el('submit').disabled=el('back').disabled=false;
   if(result.status===400){
    warning();notice.textContent='Controleer het nummer of vernieuw de pagina. · Check the number or reload the page.';return
   }
   if(result.status===409)return finish('Dit formulier is al gebruikt. Open de pagina opnieuw voor een nieuwe aanvraag. · Please reload the page to make a new request.');
   if(result.status===429){notice.textContent='Probeer het over 10 minuten opnieuw. · Try again in 10 minutes.';return}
   throw Error()
  }
  if(result.status===201)return finish('Uw verzoek is ontvangen. · Callback requested. ✓');
  if(result.status===409)return finish('Dit verzoek is al ontvangen. · Already requested. ✓');
  if([400,404].includes(result.status))return finish('Deze link is verlopen of ongeldig. · Link expired or invalid. 0181 611 919');
  throw Error()
 }catch{
  notice.textContent='Probeer het opnieuw. · Please try again.';
  busy=false;el('number').disabled=el('submit').disabled=el('back').disabled=false;
 }
};

const phrases={en:'Your choice for this callback is English.',pl:'Wybrany język rozmowy telefonicznej to polski.',tr:'Geri arama için Türkçeyi seçtiniz.',uk:'Для зворотного дзвінка ви обрали українську мову.'};
function select(row){
 selected=row.tag;
 if(proof){
  const [label,consent]=nums[row.tag]||nums.en;
  el('numberFields').hidden=false;el('numberFields').lang=nums[row.tag]?row.tag:'en';
  el('numberLabel').textContent=label;el('consent').textContent=consent;el('check').textContent='';
 }else{
 el('destLabel').textContent=destLabels[row.tag]||destLabels.en;
 el('destLabel').lang=destLabels[row.tag]?row.tag:'en';
 el('submit').before(destination);
 }
 el('submit').textContent=labels[row.tag]||'Request a callback';
 el('submit').lang=labels[row.tag]?row.tag:'en';
 el('choose').hidden=true;el('confirm').hidden=false;el('label').textContent=row.native;el('label').lang=row.tag;el('label').dir='auto';
 el('subtitle').textContent=row.nl+' · '+row.en;
 el('preview').lang=phrases[row.tag]?row.tag:'en';
 el('preview').textContent=phrases[row.tag]||'Your selection is a request. Our team would first check whether we can assist in this language.';
 el('label').focus();
}
function render(){
 const q=norm(el('q').value), all=full||!!q;
 const list=all?rows.filter(r=>Object.values(r).some(v=>norm(v).includes(q))).sort((a,b)=>a.nl.localeCompare(b.nl,'nl')):first.map(t=>rows.find(r=>r.tag===t));
 const holder=el('buttons');holder.replaceChildren();el('more').hidden=!!q;el('more').textContent=full?'Terug · Back':'Alle talen bekijken · All languages';
 if(!list.length)holder.textContent='Geen resultaat · No match';
 for(const r of list){
  const btn=document.createElement('button'), title=document.createElement('b'), sub=document.createElement('span');
  title.textContent=r.native;title.lang=r.tag;title.dir='auto';sub.textContent=r.nl;btn.append(title,sub);btn.onclick=()=>select(r);holder.append(btn)
 }
}
el('q').oninput=render;el('more').onclick=()=>{full=!full;render();el('q').focus()};
el('back').onclick=()=>{
 notice.textContent='';el('choose').prepend(destination);
 el('destLabel').lang='nl';el('destLabel').textContent='We bellen u terug op · Callback number';
 el('choose').hidden=false;el('confirm').hidden=true;el('q').focus()
};
if(proof){
 destination.hidden=true;el('choose').hidden=false;render();
}else if(/^[a-zA-Z0-9_-]{80,240}$/.test(token)){
 loadNumber();
}else{
 finish('Open de persoonlijke link uit WhatsApp om uw taal te kiezen. De link is 30 minuten geldig.');
 const en=document.createElement('p');en.lang='en';en.textContent='Open the personal link in WhatsApp to choose your language. The link is valid for 30 minutes.';notice.append(en);
}
</script></body></html>
`;
}
