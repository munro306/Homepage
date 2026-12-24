// Cloudflare Worker for Andrew's public iCloud Shared Album.
// Deploy in Cloudflare Workers. The album is public; no Apple credentials needed.
const ALBUM = '0a1vlIfs9kcitu8aMNy-B6uTA';
const CORS = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
const json = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...CORS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=300'}});
async function applePost(host,path,body){
  const opts={method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),redirect:'manual'};
  let response=await fetch(`https://${host}/${ALBUM}/sharedstreams/${path}`,opts);
  // Apple's shared-stream service uses a nonstandard 330 response to route to the right partition.
  if(response.status===330 || (response.status>=300 && response.status<400)){
    let redirectHost='';
    const location=response.headers.get('location')||response.headers.get('x-apple-mme-host')||'';
    if(location){try{redirectHost=new URL(location).host}catch{redirectHost=location.replace(/^https?:\/\//,'').split('/')[0]}}
    if(!redirectHost){try{const d=await response.json();redirectHost=d['X-Apple-MMe-Host']||d.host||d.hostname||''}catch{}}
    if(!/^p\d+-sharedstreams\.icloud\.com$/.test(redirectHost))throw Error('Apple partition redirect not recognized');
    host=redirectHost;
    response=await fetch(`https://${host}/${ALBUM}/sharedstreams/${path}`,opts);
  }
  if(!response.ok)throw Error('Apple '+path+' returned HTTP '+response.status);
  return {host,data:await response.json()};
}
async function loadPhotos(){
  const stream=await applePost('p01-sharedstreams.icloud.com','webstream',{streamCtag:null});
  const assets=(stream.data.photos||[]).filter(p=>p.photoGuid&&p.derivatives);
  if(!assets.length)return [];
  const result=await applePost(stream.host,'webasseturls',{photoGuids:assets.map(p=>p.photoGuid)});
  const urls=result.data.items||{};
  return assets.map(photo=>{
    const derivatives=Object.values(photo.derivatives||{}).filter(d=>d.checksum);
    derivatives.sort((a,b)=>(Number(b.width||0)*Number(b.height||0))-(Number(a.width||0)*Number(a.height||0)));
    const match=derivatives.map(d=>urls[d.checksum]).find(Boolean);
    if(!match)return null;
    const host=match.url_location;
    if(!/^[a-z0-9.-]+\.icloud-content\.com$/i.test(host))return null;
    const path=match.url_path||'';
    if(!path.startsWith('/'))return null;
    return {url:`https://${host}${path}`,id:photo.photoGuid};
  }).filter(Boolean);
}
export default {
  async fetch(request){
    if(request.method==='OPTIONS')return new Response(null,{headers:CORS});
    const url=new URL(request.url);
    if(url.pathname==='/health')return json({ok:true,source:'iCloud Shared Album'});
    if(url.pathname!=='/photos')return json({error:'Use /photos'},404);
    try{return json({source:'icloud',photos:await loadPhotos()})}
    catch(error){return json({error:error.message,photos:[]},502)}
  }
};
