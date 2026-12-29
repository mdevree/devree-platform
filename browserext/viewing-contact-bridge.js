// Isolated CRM content script. Only the extension worker can call the office API.
window.addEventListener('message', async (event) => {
  if (event.source !== window || event.origin !== 'https://crm.realworks.nl') return;
  const msg = event.data;
  if (msg?.type !== 'DEVREE_VIEWING_ROWS' && msg?.type !== 'DEVREE_VIEWING_PENDING') return;
  try {
    const reply = await chrome.runtime.sendMessage(msg);
    if (msg.type === 'DEVREE_VIEWING_PENDING') {
      window.postMessage(
        { type: 'DEVREE_VIEWING_DATES', nonce: msg.nonce, pending: reply?.pending || [] },
        event.origin,
      );
    }
  } catch {
    /* A new extension version may have invalidated this page. */
  }
});

// Fetch only the missing days in the current selection. The recovery rows come
// from this isolated script's CRM response, never from window.postMessage.
(() => {
  let next = 0;
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== 'https://crm.realworks.nl' ||
        event.data?.type !== 'REALWORKS_AGENDA' || Date.now() < next) return;
    const employees = event.data.meta?.employees;
    if (typeof employees !== 'string' || !/^\d{1,12}(,\d{1,12}){0,30}$/.test(employees)) return;
    next = Date.now() + 300000;
    try {
      const result = await chrome.runtime.sendMessage({type:'AGENDA_RECOVERY_PENDING'});
      const days = new Map();
      for (const p of result?.pending || []) {
        const day = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',
          year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(p.at)).replaceAll('/','-');
        if (!days.has(day)) days.set(day, new Map());
        days.get(day).set(p.systemid, p);
      }
      const list = [...days.keys()];
      if (!list.length) return;
      const start = Math.floor(Date.now()/300000) % list.length;
      for (const day of list.slice(start).concat(list.slice(0,start)).slice(0,2)) {
        const response = await fetch('https://crm.realworks.nl/servlets/objects/rela.agenda/searchAgendaDay',{
          method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
          headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000),
          body:new URLSearchParams({employees,fromdate:day,todate:day})
        });
        if (!response.ok) return;
        const rows = await response.json();
        if (!Array.isArray(rows)) return;
        for (const [id,p] of days.get(day)) {
          const hits = rows.filter(r=>Number(r?.systemid)===id && r.employee_employeeid===756270);
          if (hits.length!==1) continue;
          const r=hits[0];
          if (r.agrtype!=='P' || r.agstatus!=='Definitief' || r.aginactive!==false ||
              r.viewing_block!==false || (r.agprive!=null && r.agprive!==false) || r.js_do_not_open===true || r.js_do_not_open==='true' ||
              r.agtype!==p.type || String(r.agrcode)!==p.code || String(r.relation_relationid)!==p.relationId ||
              typeof r.html_content!=='string' || r.html_content.length>5000 || !/Email:/i.test(r.html_content)) continue;
          await chrome.runtime.sendMessage({type:'AGENDA_RECOVERY_ROW', row:{
            systemid:id,code:p.code,relationId:p.relationId,type:p.type,
            start:r.agbegin,end:r.agend,html:r.html_content
          }});
        }
      }
    } catch { /* No local copy of customer details. Retry on the next CRM calendar read. */ }
  });
})();
