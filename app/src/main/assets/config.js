/* Réglages de l'application.
 * workerUrl : adresse du service de recherche (Cloudflare Worker), sans barre finale.
 * Les workflows GitHub réécrivent ce fichier avec la variable de dépôt WORKER_URL.
 * L'utilisateur peut aussi la saisir dans Synthèse → Recherche en ligne. */
window.PV_CONFIG = {
  workerUrl: "",
  tauxEurMad: 10.9
};
