/**
 * Service de recherche de composants photovoltaïques — Cloudflare Worker.
 *
 * L'application envoie : POST /recherche  { categorie, pays, contraintes }
 * Le service demande à Claude (outil de recherche web) des produits réellement
 * en vente, avec leur fiche technique, leur prix et le lien de la boutique,
 * puis renvoie un JSON nettoyé. La clé API reste ici, jamais dans l'application.
 *
 * Secrets / variables (voir wrangler.toml et README) :
 *   ANTHROPIC_API_KEY  (secret, obligatoire)
 *   MODEL              modèle Claude (défaut : claude-sonnet-5-5)
 *   ALLOWED_ORIGINS    origines web autorisées, séparées par des virgules
 *   CACHE_HEURES       durée de conservation d'une recherche identique (défaut 24)
 *   LIMITER            liaison de limitation de débit (wrangler.toml)
 */

const PAYS = {
  MA: { nom: "Maroc", devise: "MAD", ville: "Casablanca", tz: "Africa/Casablanca" },
  FR: { nom: "France", devise: "EUR", ville: "Paris", tz: "Europe/Paris" },
  BE: { nom: "Belgique", devise: "EUR", ville: "Bruxelles", tz: "Europe/Brussels" },
  ES: { nom: "Espagne", devise: "EUR", ville: "Madrid", tz: "Europe/Madrid" },
  IT: { nom: "Italie", devise: "EUR", ville: "Rome", tz: "Europe/Rome" },
  DE: { nom: "Allemagne", devise: "EUR", ville: "Berlin", tz: "Europe/Berlin" },
  PT: { nom: "Portugal", devise: "EUR", ville: "Lisbonne", tz: "Europe/Lisbon" },
  LU: { nom: "Luxembourg", devise: "EUR", ville: "Luxembourg", tz: "Europe/Luxembourg" }
};

/* Champs techniques attendus pour chaque catégorie : ce sont les clés du moteur de calcul de l'application. */
const CATEGORIES = {
  pan: {
    nom: "panneau solaire photovoltaïque (module)",
    champs: {
      pc: "puissance crête STC en Wc", voc: "tension à vide Voc en V", vmpp: "tension Vmpp en V",
      isc: "courant de court-circuit Isc en A", impp: "courant Impp en A",
      bvoc: "coefficient de température de Voc en %/°C (négatif)", gp: "coefficient de température de Pmax en %/°C (négatif)",
      noct: "température NOCT ou NMOT en °C"
    },
    texte: []
  },
  bat: {
    nom: "batterie de stockage solaire",
    champs: {
      vb: "tension nominale d'une batterie en V", cb: "capacité d'une batterie en Ah",
      idis: "courant de décharge continu max en A", ich: "courant de charge max en A",
      dod: "profondeur de décharge recommandée (0 à 1)"
    },
    texte: { tech: ["LiFePO4", "Plomb-acide", "AGM", "Gel"] }
  },
  reg: {
    nom: "régulateur de charge solaire",
    champs: {
      vpvmax: "tension d'entrée PV max en V", vmin: "tension MPPT minimale en V", vmax: "tension MPPT maximale en V",
      iout: "courant de charge max en sortie en A", ppvmax: "puissance PV max admissible en W (à la tension du système)",
      iscmax: "courant Isc PV max admissible en A"
    },
    texte: { tech: ["MPPT", "PWM"] }
  },
  ond: {
    nom: "onduleur ou convertisseur pour site isolé (off-grid, pur sinus)",
    champs: {
      s: "puissance apparente nominale en VA", p: "puissance active nominale en W", speak: "puissance de crête en VA",
      vinmin: "tension d'entrée DC min en V", vinmax: "tension d'entrée DC max en V", vout: "tension de sortie AC en V"
    },
    texte: { type: ["Convertisseur", "Hybride"] }
  }
};

const MAX_PRODUITS = 6;

function cors(origin, env) {
  const ok = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  // L'APK Android charge l'interface depuis file:// : son origine est « null ».
  const allow = origin === "null" || !origin ? "*" : (ok.length === 0 || ok.includes(origin) ? origin : "");
  const h = {
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (allow) h["Access-Control-Allow-Origin"] = allow;
  return { headers: h, refused: !allow };
}

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, extra || {})
  });
}

const n = v => { const x = parseFloat(String(v).replace(",", ".")); return isFinite(x) ? x : null; };
const str = (v, max) => (v === null || v === undefined) ? "" : String(v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max || 200);

/** Valide et normalise la demande de l'application. */
export function lireDemande(body) {
  if (!body || typeof body !== "object") throw new Error("Demande vide");
  const categorie = String(body.categorie || "");
  if (!CATEGORIES[categorie]) throw new Error("Catégorie inconnue");
  const pays = PAYS[String(body.pays || "").toUpperCase()] ? String(body.pays).toUpperCase() : "MA";
  const c = {};
  const src = body.contraintes && typeof body.contraintes === "object" ? body.contraintes : {};
  for (const k of Object.keys(src).slice(0, 12)) {
    const v = src[k];
    if (typeof v === "number" || (typeof v === "string" && n(v) !== null && /^[\d.,\s-]+$/.test(v))) {
      const x = n(v); if (x !== null) c[str(k, 30)] = Math.round(x * 10) / 10; // arrondi : les recherches proches partagent le cache
    } else if (typeof v === "string") c[str(k, 30)] = str(v, 40);
  }
  const precision = str(body.precision, 120);
  return { categorie, pays, contraintes: c, precision };
}

function consigne(d) {
  const cat = CATEGORIES[d.categorie], p = PAYS[d.pays];
  const champs = Object.entries(cat.champs).map(([k, v]) => `"${k}": nombre ou null  // ${v}`)
    .concat(Object.entries(cat.texte || {}).map(([k, v]) => `"${k}": l'une de ${JSON.stringify(v)} ou null`));
  const today = new Date().toISOString().slice(0, 10);
  return {
    system:
`Tu es acheteur technique de matériel photovoltaïque. Tu cherches sur internet des produits réellement en vente aujourd'hui, avec un prix affiché, chez des vendeurs qui livrent en ${p.nom}.
Règles :
- Prix : le prix TTC affiché sur la page du vendeur, en ${p.devise}${p.devise === "MAD" ? " (dirhams marocains)" : " (euros)"}. N'invente jamais un prix : si la page n'affiche pas de prix, écarte le produit.
- Caractéristiques : relève-les sur la fiche produit ou la fiche technique du fabricant. Si une valeur n'est pas trouvée, mets null. N'invente rien.
- url : l'adresse exacte de la page produit chez le vendeur (https).
- Propose de 3 à ${MAX_PRODUITS} produits compatibles avec les contraintes, de gammes variées (économique à haut de gamme), en privilégiant les vendeurs ${d.pays === "MA" ? "marocains (sites .ma, boutiques en ligne au Maroc)" : "établis dans le pays"}.
- Réponds uniquement par un objet JSON valide, sans texte autour, de la forme :
{"produits":[{"marque":"","modele":"","type":"","caracteristiques":{${champs.join(", ")}},"prix":nombre,"devise":"${p.devise}","vendeur":"","url":"https://...","disponibilite":"en stock | sur commande | inconnue","date_releve":"${today}"}],"remarque":"une phrase utile ou vide"}`,
    user:
`Catégorie : ${cat.nom}.
Pays de l'installation : ${p.nom}. Devise : ${p.devise}.
Contraintes issues du dimensionnement : ${JSON.stringify(d.contraintes)}.
${d.precision ? "Précision de l'utilisateur : " + d.precision : ""}
Trouve les produits compatibles et réponds avec le JSON demandé.`
  };
}

/** Extrait l'objet JSON de la réponse texte de Claude. */
export function extraireJSON(texte) {
  const t = String(texte || "");
  const bloc = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const cands = [];
  if (bloc) cands.push(bloc[1]);
  const i = t.indexOf("{"), j = t.lastIndexOf("}");
  if (i >= 0 && j > i) cands.push(t.slice(i, j + 1));
  for (const c of cands) { try { return JSON.parse(c); } catch (e) {} }
  throw new Error("Réponse illisible");
}

/** Ne garde que des produits propres : nombres, liens https, textes courts. */
export function nettoyer(brut, d) {
  const cat = CATEGORIES[d.categorie], dev = PAYS[d.pays].devise;
  const liste = Array.isArray(brut && brut.produits) ? brut.produits : [];
  const out = [];
  for (const x of liste) {
    if (!x || typeof x !== "object") continue;
    const url = str(x.url, 500);
    const prix = n(x.prix);
    if (!/^https:\/\//i.test(url) || prix === null || prix <= 0) continue;
    const car = {}, src = x.caracteristiques && typeof x.caracteristiques === "object" ? x.caracteristiques : {};
    for (const k of Object.keys(cat.champs)) { const v = n(src[k]); car[k] = v; }
    for (const [k, opts] of Object.entries(cat.texte || {})) { const v = str(src[k], 30); car[k] = opts.includes(v) ? v : null; }
    out.push({
      marque: str(x.marque, 60), modele: str(x.modele, 120), type: str(x.type, 80),
      caracteristiques: car, prix: Math.round(prix * 100) / 100,
      devise: dev,
      vendeur: str(x.vendeur, 80), url,
      disponibilite: str(x.disponibilite, 30), date_releve: str(x.date_releve, 10)
    });
    if (out.length >= MAX_PRODUITS) break;
  }
  return { produits: out, remarque: str(brut && brut.remarque, 300) };
}

/** Appelle l'API Claude avec l'outil de recherche web ; gère les pauses de longue recherche. */
async function demanderAClaude(d, env) {
  const { system, user } = consigne(d);
  const p = PAYS[d.pays];
  const messages = [{ role: "user", content: user }];
  const corps = {
    model: env.MODEL || "claude-sonnet-5-5",
    max_tokens: 4096,
    system,
    tools: [{
      type: "web_search_20250305", name: "web_search", max_uses: Number(env.MAX_RECHERCHES || 5),
      user_location: { type: "approximate", country: d.pays, city: p.ville, timezone: p.tz }
    }],
    messages
  };
  let rep, texte = "", sources = [];
  for (let tour = 0; tour < 3; tour++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(corps)
    });
    if (!r.ok) {
      const t = await r.text();
      throw Object.assign(new Error("API Claude : " + r.status), { detail: t.slice(0, 300), status: r.status });
    }
    rep = await r.json();
    for (const b of rep.content || []) {
      if (b.type === "text") texte += b.text;
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const s of b.content) if (s && s.url) sources.push(s.url);
    }
    if (rep.stop_reason !== "pause_turn") break;
    // Recherche longue : on renvoie la réponse partielle pour que Claude continue.
    messages.push({ role: "assistant", content: rep.content });
    texte = "";
  }
  return { brut: extraireJSON(texte), nbSources: new Set(sources).size, usage: rep && rep.usage };
}

async function cle(d) {
  const data = new TextEncoder().encode(JSON.stringify(d));
  const h = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const c = cors(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: c.headers });
    if (c.refused) return json({ erreur: "Origine non autorisée" }, 403, c.headers);

    if (url.pathname === "/" || url.pathname === "/sante") {
      return json({ ok: true, service: "recherche de composants PV", cle: !!env.ANTHROPIC_API_KEY }, 200, c.headers);
    }
    if (url.pathname !== "/recherche" || request.method !== "POST") return json({ erreur: "Introuvable" }, 404, c.headers);
    if (!env.ANTHROPIC_API_KEY) return json({ erreur: "Clé API Claude absente du service" }, 500, c.headers);

    const ip = request.headers.get("CF-Connecting-IP") || "inconnu";
    if (env.LIMITER) {
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ erreur: "Trop de recherches : réessayez dans une minute." }, 429, c.headers);
    }

    let d;
    try { d = lireDemande(await request.json()); }
    catch (e) { return json({ erreur: e.message || "Demande invalide" }, 400, c.headers); }

    const cache = caches.default;
    const k = new Request("https://cache.recherche-pv/" + await cle(d));
    const deja = await cache.match(k);
    if (deja) {
      const data = await deja.json();
      return json(Object.assign(data, { cache: true }), 200, c.headers);
    }

    try {
      const { brut, nbSources } = await demanderAClaude(d, env);
      const res = nettoyer(brut, d);
      const data = { categorie: d.categorie, pays: d.pays, devise: PAYS[d.pays].devise, ...res, sources_consultees: nbSources, date: new Date().toISOString() };
      if (res.produits.length) {
        const h = Number(env.CACHE_HEURES || 24);
        ctx.waitUntil(cache.put(k, new Response(JSON.stringify(data), { headers: { "Cache-Control": "max-age=" + Math.round(h * 3600), "Content-Type": "application/json" } })));
      }
      return json(data, 200, c.headers);
    } catch (e) {
      const code = e.status === 429 || e.status === 529 ? 503 : 502;
      return json({ erreur: "La recherche n'a pas abouti. Réessayez dans un instant.", detail: e.message }, code, c.headers);
    }
  }
};
