// ============================================================
// Build Vercel : rend le code du site plus difficile à copier
// (minification des pages HTML, du CSS et du JavaScript).
// Les fichiers du dépôt ne changent pas : seule la copie déployée
// est minifiée. Un fichier qui échoue reste tel quel (jamais de
// build cassé à cause de la minification).
// ============================================================
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { minify as minifierHtml } from 'html-minifier-terser';
import { minify as minifierJs } from 'terser';

const RACINE = process.cwd();
// Dossiers non servis comme pages ou déjà traités ailleurs.
const IGNORES = new Set(['middleware.js', 'node_modules', '.git', '.vercel', 'api', 'supabase', 'scripts',
  'generate-catalogue', 'marcheo-a-deposer', 'docs', 'marketing', 'seo', 'legal']);

const OPTIONS_JS = {
  compress: { passes: 2, drop_debugger: true },
  mangle: true,          // noms locaux raccourcis ; les noms globaux (onclick=…) restent intacts
  format: { comments: false },
};

const OPTIONS_HTML = {
  collapseWhitespace: true,
  conservativeCollapse: true,
  removeComments: true,
  minifyCSS: true,
  minifyJS: OPTIONS_JS,
  keepClosingSlash: true,
  caseSensitive: true,
  continueOnParseError: true,
  ignoreCustomFragments: [/<\?[\s\S]*?\?>/],
};

async function lister(dossier) {
  const sortie = [];
  for (const nom of await readdir(dossier)) {
    if (IGNORES.has(nom) || nom.startsWith('.')) continue;
    const chemin = join(dossier, nom);
    const s = await stat(chemin);
    if (s.isDirectory()) sortie.push(...await lister(chemin));
    else if (['.html', '.js', '.css'].includes(extname(nom))) sortie.push(chemin);
  }
  return sortie;
}

let ok = 0, ko = 0, avant = 0, apres = 0;
for (const f of await lister(RACINE)) {
  const ext = extname(f);
  const src = await readFile(f, 'utf8');
  try {
    let out;
    if (ext === '.html') out = await minifierHtml(src, OPTIONS_HTML);
    else if (ext === '.js') out = (await minifierJs(src, OPTIONS_JS)).code;
    else out = await minifierHtml('<style>' + src + '</style>', { minifyCSS: true }).then((h) => h.slice(7, -8));
    if (!out || out.length < 10) throw new Error('sortie vide');
    await writeFile(f, out);
    ok++; avant += src.length; apres += out.length;
  } catch (e) {
    ko++;
    console.warn('[minifier] laissé tel quel :', f.slice(RACINE.length + 1), '-', String(e.message || e).slice(0, 160));
  }
}
console.log(`[minifier] ${ok} fichiers minifiés, ${ko} laissés tels quels, ${Math.round(avant / 1024)} Ko → ${Math.round(apres / 1024)} Ko`);
