// node --experimental-strip-types scripts/test-avis-sms.mjs
// Teste envoi-demandes-avis avec une base, Twilio et Resend simulés : aucun envoi réel.
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { enGsm, heureOk, mobile, nouveauCode, texteSms } from '../supabase/functions/envoi-demandes-avis/texte-sms.js';

const src = new URL('../supabase/functions/envoi-demandes-avis/', import.meta.url).pathname;
const dir = mkdtempSync(path.join(tmpdir(), 'avis-'));
copyFileSync(src + 'texte-sms.js', dir + '/texte-sms.mjs');
writeFileSync(dir + '/index.mts', readFileSync(src + 'index.ts', 'utf8')
  .replace(/^import \{ serve \}.*$/m, 'const serve = (f: any) => { (globalThis as any).fonction = f; };')
  .replace(/^import \{ createClient \}.*$/m, 'const createClient = (globalThis as any).createClient;')
  .replace("'./texte-sms.js'", "'./texte-sms.mjs'"));

// Midi à Paris, pour que le résultat ne dépende pas de l'heure du test.
const VraieDate = Date;
let maintenant = VraieDate.parse('2027-01-13T11:00:00Z');
globalThis.Date = class extends VraieDate {
  constructor(...a) { super(...(a.length ? a : [maintenant])); }
  static now() { return maintenant; }
};

let base, envois, twilioOk;
class Requete {
  constructor(t) { this.t = t; this.f = []; }
  select() { return this; }
  limit() { return this; }
  update(v) { this.v = v; return this; }
  insert(v) { base[this.t].push({ id: 'n' + base[this.t].length, sent_at: new Date().toISOString(), ...v }); return Promise.resolve({ error: null }); }
  eq(c, v) { this.f.push((l) => l[c] === v); return this; }
  is(c, v) { this.f.push((l) => (l[c] ?? null) === v); return this; }
  not(c, _o, v) { this.f.push((l) => (l[c] ?? null) !== v); return this; }
  gte(c, v) { this.f.push((l) => l[c] >= v); return this; }
  lte(c, v) { this.f.push((l) => l[c] <= v); return this; }
  lignes() {
    const r = base[this.t].filter((l) => this.f.every((f) => f(l)));
    if (this.v) r.forEach((l) => Object.assign(l, this.v));
    return r.map((l) => ({ ...l }));
  }
  maybeSingle() { return Promise.resolve({ data: this.lignes()[0] || null, error: null }); }
  single() { return this.maybeSingle(); }
  then(ok, ko) { return Promise.resolve({ data: this.lignes(), error: null }).then(ok, ko); }
}
globalThis.createClient = () => ({
  from: (t) => new Requete(t),
  rpc: async (_n, p) => {
    let q = base.quotas_notifications.find((x) => x.commercant_id === p.p_commercant_id);
    if (!q) base.quotas_notifications.push(q = { commercant_id: p.p_commercant_id, mois: '2027-01', sms_envoyes: 0, sms_quota: 50 });
    q.sms_envoyes++;
    return { error: null };
  },
});
globalThis.Deno = { env: { get: (k) => ({ SITE_URL: 'https://xn--marcho-fva.fr' })[k] ?? (k.startsWith('TWILIO') ? 'x' : k.startsWith('AVIS') || k === 'RESEND_FROM' ? undefined : 'x') } };
globalThis.fetch = async (url, o) => {
  const sms = url.includes('twilio');
  if (sms && !twilioOk) return new Response(JSON.stringify({ code: 21610, message: 'refus' }), { status: 400 });
  envois.push(sms ? { sms: new URLSearchParams(o.body) } : { mail: JSON.parse(o.body) });
  return new Response(JSON.stringify({ sid: 'SM1' }), { status: 200 });
};
await import(dir + '/index.mts');

const ilYA = (h) => new Date(maintenant - h * 3600e3).toISOString();
async function passage({ cmd = {}, client = {}, boutique = {}, quota, notifs = [], twilio = true, action = 'cron', fois = 1 } = {}) {
  envois = []; twilioOk = twilio;
  base = {
    commandes: [{ id: 'c1', numero: 'T-1', created_at: ilYA(48), remise_le: ilYA(25), review_token: 'jeton', avis_code: null, avis_demande_envoyee_at: null, ...cmd,
      clients: { id: 'cl1', prenom: 'Léa', email: 'lea@example.com', telephone: '06 12 34 56 78', opt_out_sms: false, avis_sms_refus_at: null, ...client },
      commercants: { id: 'b1', nom_boutique: 'Boucherie Pantalacci', google_place_id: 'ChIJ0000000000', offre: 'clickcollect', pays: 'FR', abonnement_actif: true, avis_sms_depuis: ilYA(200), ...boutique } }],
    quotas_notifications: quota ? [{ commercant_id: 'b1', mois: '2027-01', ...quota }] : [], notifications_envoyees: notifs,
  };
  for (let i = 0; i < fois; i++) {
    const r = await globalThis.fonction(new Request('http://x', { method: 'POST', body: JSON.stringify({ action, commande_id: 'c1' }) }));
    assert.equal(r.status, 200, await r.clone().text());
  }
  return envois.map((e) => e.sms ? 'sms' : 'mail').join();
}
const cas = async (nom, attendu, o) => { const v = await passage(o); assert.equal(v, attendu, nom); console.log('ok', nom, '→', v || 'rien'); };

await cas('SMS activé, 2 passages : un seul SMS, pas de mail', 'sms', { fois: 2 });
assert.equal(envois[0].sms.get('To'), '+33612345678');
assert.equal(base.quotas_notifications[0].sms_envoyes, 1);
assert.equal(base.notifications_envoyees[0].statut, 'envoyee');
console.log('  ', envois[0].sms.get('Body').length, envois[0].sms.get('Body'));
await cas('SMS non activé : mail comme avant', 'mail', { boutique: { avis_sms_depuis: null }, fois: 2 });
assert.equal(base.quotas_notifications.length, 0);
await cas('quota épuisé : mail', 'mail', { quota: { sms_envoyes: 50, sms_quota: 50 } });
await cas('pack acheté : SMS', 'sms', { quota: { sms_envoyes: 60, sms_quota: 150 } });
await cas('offre Vitrine : mail', 'mail', { boutique: { offre: 'vitrine' } });
await cas('sans abonnement : mail', 'mail', { boutique: { abonnement_actif: false } });
await cas('commande avant activation : mail', 'mail', { boutique: { avis_sms_depuis: ilYA(1) } });
await cas('client désinscrit : mail', 'mail', { client: { opt_out_sms: true } });
await cas('refus au panier : mail', 'mail', { client: { avis_sms_refus_at: ilYA(48) } });
await cas('numéro fixe : mail', 'mail', { client: { telephone: '0495000000' } });
await cas('SMS reçu il y a 10 jours : mail', 'mail', { notifs: [{ client_id: 'cl1', template_nom: 'avis_commande', statut: 'envoyee', sent_at: ilYA(240) }] });
await cas('Twilio refuse : mail, pas de décompte', 'mail', { twilio: false, fois: 2 });
assert.equal(base.quotas_notifications.length, 0);
await cas('sans email : SMS', 'sms', { client: { email: null } });
await cas('retrait il y a 23 h : rien', '', { cmd: { remise_le: ilYA(23) } });
await cas('déjà demandé, renvoi manuel : mail', 'mail', { cmd: { avis_demande_envoyee_at: ilYA(1) }, action: 'send' });
maintenant = VraieDate.parse('2027-01-13T22:00:00Z');
await cas('23 h à Paris, envoi manuel : mail', 'mail', { action: 'send' });

const L = 'https://xn--marcho-fva.fr/a/ABCDEFGH', S = 'https://xn--marcho-fva.fr/s/ABCDEFGH';
for (const nom of ['Arnaud Givry Primeur', 'L’Îlot Vert', 'La Crèmerie & Épicerie fine des Baratineurs de Caen centre ville', 'Bœuf 🥩 Ça', '']) {
  for (const g of [true, false]) {
    const t = texteSms(nom, g, L, S);
    assert.ok(t.length <= 160 && t.includes(L) && t.endsWith(S) && enGsm(t) === t, t);
  }
}
assert.equal(mobile('+33 (0)7 11 22 33 44'), '+33711223344');
assert.equal(mobile('0470 12 34 56', 'BE'), '+32470123456');
assert.equal(mobile('0412'), null);
assert.ok(heureOk(new VraieDate('2027-07-01T06:00:00Z')) && !heureOk(new VraieDate('2027-07-01T19:00:00Z')));
assert.match(nouveauCode(), /^[A-Za-z0-9]{8}$/);
console.log('Tout est bon.');
