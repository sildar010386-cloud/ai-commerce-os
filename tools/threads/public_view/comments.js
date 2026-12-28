// usage: node com.js HANDLE/CODE ...  -> post/CODE.json ; one page at a time
const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:900,height:2400}});
for(const a of process.argv.slice(2)){const [h,c]=a.split('/');if(fs.existsSync('post/'+c+'.json'))continue;
 try{await p.goto(`https://www.threads.com/@${h}/post/${c}`,{waitUntil:'domcontentloaded',timeout:30000});await p.waitForTimeout(4500);const m=new Map();let views='';
 for(let i=0;i<4;i++){const r=await p.evaluate(()=>[...document.querySelectorAll('div[data-pressable-container="true"]')].map(e=>({h:e.querySelector('a[href*="/post/"]')?.getAttribute('href'),x:e.innerText.slice(0,1500)})));r.forEach(x=>x.h&&m.set(x.h,x));
 const v=await p.evaluate(()=>(document.body.innerText.match(/[\d.,]+[KM]?\s*(views|просмотр\S*)/i)||[''])[0]);views=views||v;await p.mouse.wheel(0,2600);await p.waitForTimeout(1500);}
 fs.writeFileSync('post/'+c+'.json',JSON.stringify({h,c,views,items:[...m.values()]}));console.log(a,views,m.size);}catch(e){console.log(a,'ERR',e.message.slice(0,80))}}
await b.close()})()
