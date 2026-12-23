import {languages,shortList} from './taallink';
const names=(tag:string)=>new Intl.DisplayNames([tag],{type:'language',languageDisplay:'dialect'});
const rows=languages.map(tag=>({tag,native:names(tag).of(tag),nl:names('nl').of(tag),en:names('en').of(tag)}));
export function page(){
 return String.raw`<!doctype html>
<html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">

<title>De Vree Makelaardij · Terugbelverzoek</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:640px;padding:24px 18px 56px;background:#f7f6f1;color:#182f2a;font:16px/1.48 system-ui}
header{display:flex;align-items:center;justify-content:space-between;color:#07563f;gap:12px}header b{font:italic 600 21px Georgia}header span{font-size:12px;letter-spacing:1px;background:#e1ece6;padding:6px 10px;border-radius:6px}
h1{font:400 33px/1.15 Georgia;margin:34px 0 8px}p{margin:0 0 18px;color:#455952}
button,input{width:100%;background:#fff;font:inherit;color:inherit;padding:14px;border:1px solid #bdd0c7;border-radius:11px;text-align:left;cursor:pointer}
button:hover,button:focus-visible,input:focus-visible{outline:2px solid #067153}
button span{display:block;color:#546a5f;font-size:14px}button b{font-size:18px}
#buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0 21px}
#buttons button{overflow-wrap:anywhere}input{cursor:text;margin-top:6px}
small{font-size:14px;color:#52655e}label{font-weight:600}footer{margin-top:24px;border-top:1px solid #cdd8cd;padding-top:14px}
#more{text-align:center;background:#e2eee7;color:#074c39;font-weight:600}#submit{text-align:center;background:#07563f;color:white}#back{text-align:center;margin-top:12px}button:disabled{opacity:.6}#notice{font-weight:600}
article{background:white;border-radius:12px;padding:18px;margin:20px 0}article p{margin:0}
</style>
<header><b>De Vree Makelaardij</b><span>TERUGBELLEN</span></header>
<main><p id="notice" role="status" tabindex="-1"></p><section id="choose"><h1>In welke taal mogen we u terugbellen?</h1><p lang="en">Which language would you prefer for a callback?</p>
<label for="q">Zoek uw taal · Search</label><input id="q" type="search" autocomplete="off" placeholder="العربية, Deutsch, Français…">
<div id="buttons"></div><button id="more">Alle talen bekijken · All languages</button></section>
<section id="confirm" hidden><h1 id="label" tabindex="-1"></h1><p id="subtitle"></p><article><p id="preview"></p></article><button id="submit" lang="en">Request a callback</button><button id="back">Andere taal · Change language</button></section></main>
<footer><small>Deze keuze geldt alleen voor dit terugbelverzoek. · This choice applies to this request only.</small></footer>
<script>
const rows=${JSON.stringify(rows)},first=${JSON.stringify(shortList)};
const el=id=>document.getElementById(id);
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l').replace(/ı/g,'i').trim();
let full=false,selected='',busy=false;
const token=location.hash.slice(1);
if(token)history.replaceState(null,'',location.pathname);
const notice=el('notice');
const labels={en:'Request a callback',pl:'Proszę o telefon',tr:'Beni arayın',uk:'Передзвоніть мені'};
function finish(message){
 el('choose').hidden=true;el('confirm').hidden=true;notice.textContent=message;notice.focus()
}
el('submit').onclick=async()=>{
 if(!selected||busy)return;
 busy=true;el('submit').disabled=el('back').disabled=true;
 notice.textContent='';
 try{
  const result=await fetch(location.pathname,{method:'POST',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,lang:selected})});
  if(result.status===201)return finish('Uw verzoek is ontvangen. · Callback requested. ✓');
  if(result.status===409)return finish('Dit verzoek is al ontvangen. · Already requested. ✓');
  if([400,404].includes(result.status))return finish('Deze link is verlopen of ongeldig. · Link expired or invalid. 0181 611 919');
  throw Error()
 }catch{
  notice.textContent='Probeer het opnieuw. · Please try again.';
  busy=false;el('submit').disabled=el('back').disabled=false;
 }
};

const phrases={en:'Your choice for this callback is English.',pl:'Wybrany język rozmowy telefonicznej to polski.',tr:'Geri arama için Türkçeyi seçtiniz.',uk:'Для зворотного дзвінка ви обрали українську мову.'};
function select(row){
 selected=row.tag;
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
el('back').onclick=()=>{el('choose').hidden=false;el('confirm').hidden=true;el('q').focus()};
if(/^[a-zA-Z0-9_-]{80,240}$/.test(token))render();else finish('Open de link uit WhatsApp. · Open the link in WhatsApp.');
</script></html>
`;
}
