// Appli de tournage : lit, chiffre et envoie un morceau de clip de 4 Mo.
// Ce fichier est servi à la racine du site (/tournage-ouvrier.js), exprès hors de /tournage/ : le service worker de l'appli
// garde en mémoire une copie de tout ce qui passe par lui (640 Mo mesurés pour 14 clips envoyés, 95 Mo sans lui).
self.onmessage=async({data:{url,tete,cle,infos,bout}})=>{
  try{
    let clair=new Uint8Array(await bout.arrayBuffer());
    if(infos){const c=new Uint8Array(4+infos.length+clair.length);new DataView(c.buffer).setUint32(0,infos.length,true);c.set(infos,4);c.set(clair,4+infos.length);clair=c}
    const iv=crypto.getRandomValues(new Uint8Array(12)), c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:tete},cle,clair)), o=new Uint8Array(36+c.length);
    o.set(tete);o.set(iv,24);o.set(c,36);
    const a=new AbortController(), fin=setTimeout(()=>a.abort(),12e4);
    let code=0;try{const r=await fetch(url,{method:'PUT',headers:{'Content-Type':'video/mp4'},body:o,signal:a.signal});await r.arrayBuffer();code=r.status}catch{}
    clearTimeout(fin);self.postMessage({code});
  }catch(e){self.postMessage({erreur:String(e&&e.message||e)})}
};
