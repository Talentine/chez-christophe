// Texte et règles du SMS d'avis (sans accès réseau, testé par scripts/test-avis-sms.mjs).

// Alphabet SMS standard (GSM 03.38). Hors de cet alphabet, un SMS tombe à 70 caractères
// et serait facturé en plusieurs parties.
const GSM = new Set("@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà\n");

export function enGsm(texte) {
  return [...String(texte || '').replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/œ/g, 'oe').replace(/Œ/g, 'OE')]
    .map((c) => GSM.has(c) ? c : [...c.normalize('NFD')].filter((x) => GSM.has(x)).join(''))
    .join('').replace(/\s+/g, ' ').trim();
}

// Toujours 160 caractères au plus : 1 demande d'avis = 1 SMS du quota.
export function texteSms(boutique, google, lien, stop) {
  const nom = enGsm(boutique) || 'Votre commerçant';
  const fin = `${lien} STOP : ${stop}`;
  const phrases = google
    ? ['merci pour votre commande ! Votre avis Google compte :', 'votre avis Google sur votre commande :', 'votre avis Google :']
    : ['merci pour votre commande ! Votre avis compte :', 'votre avis sur votre commande :', 'votre avis :'];
  for (const p of phrases) {
    const t = enGsm(`${nom} : ${p} ${fin}`);
    if (t.length <= 160) return t;
  }
  const p = phrases[phrases.length - 1];
  const place = 160 - ` : ${p} ${fin}`.length;
  return enGsm(`${nom.slice(0, place).trim()} : ${p} ${fin}`);
}

// Numéro de mobile au format international, ou null (un fixe ne reçoit pas de SMS → e-mail).
export function mobile(brut, pays = 'FR') {
  let t = String(brut || '').replace(/[\s.\-()\/]/g, '');
  if (t.startsWith('00')) t = '+' + t.slice(2);
  if (t.startsWith('0')) t = (pays === 'BE' ? '+32' : '+33') + t.slice(1);
  if (!t.startsWith('+')) t = (pays === 'BE' ? '+32' : '+33') + t;
  t = t.replace(/^\+(33|32)0/, '+$1');
  return /^\+33[67]\d{8}$/.test(t) || /^\+324\d{8}$/.test(t) ? t : null;
}

// Pas de SMS d'avis la nuit (8 h à 21 h, heure de Paris).
export function heureOk(date = new Date()) {
  const h = Number(new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Paris' })
    .formatToParts(date).find((p) => p.type === 'hour').value);
  return h >= 8 && h < 21;
}

// SMS restants ce mois-ci : même règle que notify-client et incrementer_quota_notif.
export function smsRestants(offre, ligne) {
  const base = offre === 'livraison' ? 100 : offre === 'clickcollect' ? 50 : 0;
  return Math.max(0, Math.max(ligne?.sms_quota || 0, base) - (ligne?.sms_envoyes || 0));
}

export function nouveauCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let code = '';
  while (code.length < 8) {
    for (const o of crypto.getRandomValues(new Uint8Array(12))) {
      if (o < 224 && code.length < 8) code += abc[o % 56];
    }
  }
  return code;
}
