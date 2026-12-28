// one page at a time, default browser, stop at login wall
const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:900,height:2400}});
for(const h of process.argv.slice(2)){ if(fs.existsSync('prof/'+h+'.json'))continue;
 try{await p.goto('https://www.threads.com/@'+h,{waitUntil:'domcontentloaded',timeout:30000});await p.waitForTimeout(4500);
 const seen=new Map();let hdr='';
 for(let i=0;i<4;i++){const r=await p.evaluate(()=>[...document.querySelectorAll('div[data-pressable-container="true"]')].map(e=>({t:e.querySelector('time')?.getAttribute('datetime'),h:e.querySelector('a[href*="/post/"]')?.getAttribute('href'),
   btn:Object.fromEntries([...e.querySelectorAll('svg[aria-label],svg[title]')].map(s=>[(s.getAttribute('aria-label')||s.getAttribute('title')),((s.closest('[role="button"]')||s.parentElement).innerText||'').trim()])),
   img:[...e.querySelectorAll('img')].filter(i=>!/profile picture/.test(i.alt||'')&&i.getBoundingClientRect().width>=120).length,vid:e.querySelectorAll('video').length,x:e.innerText.slice(0,900)})));
  if(!hdr)hdr=await p.evaluate(()=>document.body.innerText.slice(0,500)); r.forEach(x=>x.h&&seen.set(x.h,x)); const n=seen.size; await p.mouse.wheel(0,2600);await p.waitForTimeout(1500);}
 fs.writeFileSync('prof/'+h+'.json',JSON.stringify({h,hdr,posts:[...seen.values()]}));console.log(h,seen.size);}catch(e){console.log(h,'ERR',e.message.slice(0,80))}}
await b.close()})()
