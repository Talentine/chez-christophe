// Appli de tournage : lit, chiffre et envoie un morceau de clip de 4 Mo.
// Ce fichier est servi à la racine du site (/tournage-ouvrier.js), exprès hors de /tournage/ : le service worker de l'appli
// garde en mémoire une copie de tout ce qui passe par lui (640 Mo mesurés pour 14 clips envoyés, 95 Mo sans lui).
// Deux adresses du même site, donc deux connexions séparées, une par file. Sur un réseau mobile, une connexion meurt parfois sans
// prévenir : après un silence on repart tout de suite par l'AUTRE adresse, car un nouvel envoi par la même retomberait sur la connexion
// morte. Ne pas viser Supabase en direct : Chrome y passe en HTTP/3 (UDP), et rien n'arrivait depuis le réseau mobile de Paul (23/12).
const AUTRE='https://project-8mrfn.vercel.app/tournage/envoi/';
// Le premier ouvrier prend le verrou et l'adresse du site, le second trouve le verrou pris et part par l'autre.
const rang=new Promise(ok=>{try{navigator.locks.request('tournage-route',{ifAvailable:true},v=>{ok(!v);return v?new Promise(()=>{}):0}).catch(()=>ok(false))}catch{ok(false)}});
// Silences tolérés, en secondes : pendant l'envoi, puis une fois tout donné au téléphone (il lui reste à vider sa réserve).
// La patience monte à chaque échec : un réseau très lent finit toujours par livrer le morceau au lieu de tourner en rond.
const PATIENCE=[[25,60],[50,90],[100,120],[180,180]];
let autre, essai=0;
// Rend le code de la réponse : 0 si le réseau a coupé ou s'est tu, 409 si le morceau était déjà arrivé.
const porter=(url,corps,[envoi,reponse])=>new Promise(ok=>{
  const x=new XMLHttpRequest();let fin;
  const veille=s=>{clearTimeout(fin);fin=setTimeout(()=>x.abort(),s*1000)};
  x.open('PUT',url);x.setRequestHeader('Content-Type','video/mp4');
  x.upload.onprogress=()=>veille(envoi);x.upload.onload=()=>veille(reponse);
  x.onloadend=()=>{clearTimeout(fin);ok(/Duplicate|already exists/.test(x.responseText)?409:x.status)};
  veille(envoi);x.send(corps);
});
self.onmessage=async({data:{url,tete,cle,infos,bout}})=>{
  try{
    let clair=new Uint8Array(await bout.arrayBuffer());
    if(infos){const c=new Uint8Array(4+infos.length+clair.length);new DataView(c.buffer).setUint32(0,infos.length,true);c.set(infos,4);c.set(clair,4+infos.length);clair=c}
    const iv=crypto.getRandomValues(new Uint8Array(12)), c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:tete},cle,clair)), o=new Uint8Array(36+c.length);
    o.set(tete);o.set(iv,24);o.set(c,36);
    autre??=await rang;
    let code=0;
    for(let n=0;n<4;n++){
      code=await porter(autre?url.replace(/^.*\/tournage\/envoi\//,AUTRE):url,o,PATIENCE[Math.min(essai,3)]);
      if(code>=200&&code<300||code===409||!autre&&code>=400&&code<500)break;
      autre=!autre;if(!code)essai++;
    }
    if(code===409)code=400; // la page lit 400 comme « déjà là », puis vérifie la liste des morceaux arrivés
    self.postMessage({code});
  }catch(e){self.postMessage({erreur:String(e&&e.message||e)})}
};
