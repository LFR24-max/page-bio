// Envoie chaque inscription du formulaire "guide" vers Systeme.io (contact + tags).
// Clé API à mettre dans Netlify : variable d'environnement SYSTEME_API_KEY.
const API = 'https://api.systeme.io/api';

async function call(path, key, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { 'X-API-Key': key, 'Content-Type': 'application/json', Accept: 'application/json', ...(opts.headers || {}) },
  });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: r.ok, status: r.status, body };
}

async function tagId(name, key) {
  const found = await call('/tags?query=' + encodeURIComponent(name) + '&limit=100', key);
  const hit = (found.body?.items || []).find(t => (t.name || '').toLowerCase() === name.toLowerCase());
  if (hit) return hit.id;
  const made = await call('/tags', key, { method: 'POST', body: JSON.stringify({ name }) });
  if (!made.body?.id) console.log('Creation tag', name, made.status, JSON.stringify(made.body));
  return made.body?.id;
}

async function contactId(email, prenom, key, extra = []) {
  const made = await call('/contacts', key, {
    method: 'POST',
    body: JSON.stringify({ email, fields: [...(prenom ? [{ slug: 'first_name', value: prenom }] : []), ...extra] }),
  });
  if (made.ok && made.body?.id) return made.body.id;
  console.log('Creation contact', made.status, JSON.stringify(made.body));
  const found = await call('/contacts?email=' + encodeURIComponent(email) + '&limit=10', key);
  return (found.body?.items || []).find(c => (c.email || '').toLowerCase() === email.toLowerCase())?.id;
}

export const handler = async (event) => {
  const ok = (msg) => ({ statusCode: 200, body: msg });
  const key = process.env.SYSTEME_API_KEY;
  if (!key) { console.log('SYSTEME_API_KEY manquante'); return ok('pas de cle'); }
  let payload;
  try { payload = JSON.parse(event.body || '{}').payload; } catch (e) { console.log('JSON invalide'); return ok('json'); }
  const form = payload && payload.form_name;
  if (form !== 'guide' && form !== 'candidature') { console.log('formulaire ignore', form); return ok('ignore'); }
  const d = payload.data || {};
  const email = (d.email || '').trim();
  if (!email) return ok("pas d'e-mail");
  try {
    const extra = [];
    if (d.nom) extra.push({ slug: 'surname', value: String(d.nom).trim() });
    if (d.telephone) extra.push({ slug: 'phone_number', value: String(d.telephone).trim() });
    let id = await contactId(email, (d.prenom || '').trim(), key, extra);
    if (!id && extra.length) id = await contactId(email, (d.prenom || '').trim(), key);
    if (!id) { console.log('Contact non cree pour', email); return ok('echec contact'); }
    const tags = [];
    if (form === 'guide') { tags.push('Guide offert'); if (d.guide) tags.push('Guide : ' + d.guide); }
    else {
      tags.push('Candidature mentorat');
      tags.push(d.profil === 'Qualifié' ? 'Candidature qualifiee' : 'Candidature a nourrir');
      if (d.pret === 'Oui' || d.pret === 'Oui, en plusieurs fois') tags.push('Pret a demarrer');
    }
    if (d.capital) {
      const c = String(d.capital).toLowerCase().replace(/\s|\u00a0|\u202f/g, '');
      let lab = 'non precise';
      if (c.startsWith('moins')) lab = 'moins de 5k';
      else if (c.startsWith('5000')) lab = '5k a 20k';
      else if (c.startsWith('20000')) lab = '20k a 50k';
      else if (c.startsWith('50000')) lab = '50k a 100k';
      else if (c.startsWith('plus')) lab = form === 'candidature' ? 'plus de 100k' : 'plus de 50k';
      tags.push('Capital ' + lab);
    }
    for (const name of tags) {
      const t = await tagId(name, key);
      if (t) {
        const r = await call('/contacts/' + id + '/tags', key, { method: 'POST', body: JSON.stringify({ tagId: t }) });
        if (!r.ok && r.status !== 422) console.log('Tag', name, r.status, JSON.stringify(r.body));
      } else console.log('Tag introuvable/non cree', name);
    }
    console.log('Systeme.io OK', email, tags.join(' | '));
  } catch (e) { console.log('Erreur Systeme.io', e && e.message); }
  return ok('ok');
};
