// Appli de tournage : lit, chiffre et envoie un morceau de clip de 4 Mo.
// Ce fichier est servi à la racine du site (/tournage-ouvrier.js), exprès hors de /tournage/ : le service worker de l'appli
// garde en mémoire une copie de tout ce qui passe par lui (640 Mo mesurés pour 14 clips envoyés, 95 Mo sans lui).
// Deux routes, donc deux connexions : sur un réseau mobile qui perd des paquets, une seule plafonne vite. La file qui commence par
// un morceau pair va droit à Supabase, l'autre passe par le relais du site. Au premier échec du direct, retour au relais pour ce clip.
const DIRECT='https://epvdzhzwfmtnioedyfgm.supabase.co/storage/v1/object/upload/sign/social-rushes/tournage/';
let direct;
// Abandon après un silence, jamais sur la durée totale : un réseau lent finit quand même par livrer le morceau. Rend 0 si le réseau a coupé.
const porter=(url,corps,silence)=>new Promise(ok=>{
  const x=new XMLHttpRequest();let fin;
  const veille=()=>{clearTimeout(fin);fin=setTimeout(()=>x.abort(),silence)};
  x.open('PUT',url);x.setRequestHeader('Content-Type','video/mp4');
  x.upload.onprogress=veille;x.onloadend=()=>{clearTimeout(fin);ok(x.status)};
  veille();x.send(corps);
});
self.onmessage=async({data:{url,tete,cle,infos,bout}})=>{
  try{
    let clair=new Uint8Array(await bout.arrayBuffer());
    if(infos){const c=new Uint8Array(4+infos.length+clair.length);new DataView(c.buffer).setUint32(0,infos.length,true);c.set(infos,4);c.set(clair,4+infos.length);clair=c}
    const iv=crypto.getRandomValues(new Uint8Array(12)), c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:tete},cle,clair)), o=new Uint8Array(36+c.length);
    o.set(tete);o.set(iv,24);o.set(c,36);
    direct??=tete[4]%2===0;
    let code=0;
    if(direct){code=await porter(url.replace(/^.*\/tournage\/envoi\//,DIRECT),o,9e4);direct=code>=200&&code<300}
    if(!direct)code=await porter(url,o,18e4);
    self.postMessage({code});
  }catch(e){self.postMessage({erreur:String(e&&e.message||e)})}
};
