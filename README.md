# Dimensionnement PV autonome

Application de dimensionnement d'une installation photovoltaïque autonome (off-grid), pour téléphone.
Le calcul reprend toutes les formules du classeur *Dimensionnement_PV_autonome.xlsx* (138 valeurs vérifiées) et fonctionne **hors ligne**.
Depuis la version 1.1, l'application **cherche sur internet les panneaux, régulateurs, onduleurs et batteries compatibles**, avec leur fiche technique, leur prix et le lien du vendeur : en **dirhams au Maroc**, en **euros** ailleurs.

## Fonctions

| Onglet | Contenu |
|---|---|
| Synthèse | Dossier client, pays de l'installation, chiffres clés, configuration retenue, statut global |
| Consommation | Liste d'appareils modifiable, E_j, puissances simultanées et de démarrage |
| Panneaux | **Recherche en ligne** · fiche du panneau, site, coefficients thermiques, puissance crête requise, tensions et courants du champ |
| Batteries | **Recherche en ligne** · capacité requise, montage série × parallèle, autonomie réelle |
| Régulateur | **Recherche en ligne** · courant de charge, nombre de régulateurs, plage de panneaux en série |
| Onduleur | **Recherche en ligne** · puissance apparente continue et de crête, courants DC/AC |
| Câbles | Section des 5 circuits (chute de tension + intensité admissible + calibre de protection) |
| Contrôles | 17 vérifications automatiques de compatibilité (OK / ALERTE) |
| Devis | Quantités × prix des modèles retenus, accessoires, total ; partager ou copier |

### Comment marche la recherche

1. Dans un onglet (Panneaux, Batteries, Régulateur, Onduleur), **Chercher** envoie les critères issus du calcul : puissance requise, tension du système, courant de charge, tension à vide du champ par temps froid, etc.
2. Le service en ligne demande à Claude de chercher sur le web des produits **réellement en vente avec un prix affiché**, chez des vendeurs du pays choisi, et de relever leur fiche technique. Aucun prix ni aucune caractéristique n'est inventé : une valeur introuvable reste vide, et un produit sans prix affiché est écarté.
3. **Utiliser** recopie les caractéristiques du produit dans le formulaire : les 17 contrôles et le devis se mettent à jour aussitôt.

Les prix sont ceux relevés en ligne au moment de la recherche. Vérifiez-les toujours sur la page du vendeur avant un achat.

## Installer l'application sur le téléphone

**Version web (iPhone et Android), recommandée** : <https://athiri78.github.io/dimensionnement-pv/>

- iPhone : ouvrir le lien dans **Safari** → bouton **Partager** → **Sur l'écran d'accueil**.
- Android : ouvrir le lien dans **Chrome** → menu **⋮** → **Installer l'application** (ou le bouton « Installer l'application » dans Synthèse).

L'application s'ouvre alors en plein écran, comme une application du store, et le calcul fonctionne sans réseau.

**APK Android** : onglet **Releases** → `Dimensionnement-PV.apk`. Sur le téléphone, autoriser « Installer des applications inconnues », puis ouvrir le fichier.
L'APK est recompilé automatiquement à chaque `push` sur `main` (workflow `build-apk.yml`).

## Mettre en service la recherche en ligne (une seule fois)

La recherche passe par un petit service (Cloudflare Worker, dossier `worker/`) qui garde votre clé API secrète : elle n'est jamais dans l'application ni dans le dépôt.

0. **Avant de fusionner la pull request** : *Settings → Pages → Build and deployment → Source : GitHub Actions*. Sinon la première publication web échoue (sans gravité : il suffit de la relancer ensuite).
1. **Clé Claude** : sur <https://console.anthropic.com>, créer une clé API (*API Keys*). Le compte fonctionne avec des crédits prépayés : achetez un petit montant (par exemple 10 $) et **laissez le rechargement automatique désactivé**, la dépense ne pourra pas dépasser ce crédit. Vérifiez aussi le plafond mensuel dans *Settings → Limits*.
2. **Cloudflare** (gratuit) : créer un compte sur <https://dash.cloudflare.com>, puis **ouvrir une fois la page *Workers & Pages*** : c'est là que Cloudflare attribue votre sous-domaine `….workers.dev`, indispensable au déploiement. Sur cette même page, la section *Account details* donne l'**Account ID** (bouton *Click to copy*). Créer ensuite un jeton dans *My Profile → API Tokens → Create Token → modèle « Edit Cloudflare Workers »*.
3. **Secrets GitHub** : dans ce dépôt, *Settings → Secrets and variables → Actions → New repository secret*, ajouter :
   - `ANTHROPIC_API_KEY` : la clé Claude
   - `CLOUDFLARE_API_TOKEN` : le jeton Cloudflare
   - `CLOUDFLARE_ACCOUNT_ID` : l'Account ID
4. **Déployer le service** : onglet *Actions* → **Déployer le service de recherche (Cloudflare)** → *Run workflow*. À la fin, le journal de l'étape « Déployer » affiche l'adresse du service, de la forme `https://recherche-composants-pv.VOTRE-SOUS-DOMAINE.workers.dev`.
5. **Brancher l'application** : *Settings → Secrets and variables → Actions → onglet Variables → New repository variable* : `WORKER_URL` = l'adresse ci-dessus.
6. **Republier avec l'adresse** : *Actions* → **Publier l'application web (GitHub Pages)** → *Run workflow*, puis **Compiler l'APK Android** → *Run workflow*.

Contrôle : dans l'application, *Synthèse → Recherche en ligne → Tester le service* doit afficher « Service joignable et prêt ».
On peut aussi y saisir l'adresse du service à la main.

### Coûts

- Cloudflare Workers : gratuit jusqu'à 100 000 requêtes par jour.
- API Claude : facturé à l'usage, sur crédit prépayé. Chaque recherche fait au plus 5 recherches web (10 $ les 1 000 recherches web), plus le texte des pages lues : comptez de quelques centimes à environ 0,20 $ par recherche. Une recherche identique est réutilisée pendant 24 h sans être refacturée. Le crédit prépayé de l'étape 1 plafonne le total.
- Protection : 5 recherches par minute et par adresse IP, et seules l'application web et l'APK sont acceptés (réglable dans `worker/wrangler.toml`).

## Compiler en local (optionnel)

APK : Android Studio, ou JDK 17 + SDK Android 34 + Gradle 8.9 :

```bash
gradle assembleDebug
# APK : app/build/outputs/apk/debug/app-debug.apk
```

Service de recherche : `cd worker && npx wrangler dev` (avec `ANTHROPIC_API_KEY` dans un fichier `worker/.dev.vars`, jamais commité).

## Structure

```
app/src/main/assets/engine.js     moteur de calcul (formules du classeur)
app/src/main/assets/index.html    interface mobile + recherche en ligne + devis
app/src/main/assets/config.js     adresse du service (réécrite par les workflows)
app/src/main/assets/manifest.webmanifest, sw.js, icons/   installation web et hors ligne
app/src/main/java/.../MainActivity.java   WebView de l'APK
worker/src/index.js               service de recherche (Cloudflare Worker + Claude)
worker/wrangler.toml              configuration du service
.github/workflows/                APK, GitHub Pages, déploiement du service
```

## Avertissement

Outil d'aide au dimensionnement et à l'enseignement. Les intensités admissibles des câbles sont indicatives : vérifier selon la norme applicable (NF C 15-100, UTE C 15-712, IEC 62548) et les fiches des fabricants. Les prix et caractéristiques trouvés en ligne doivent être confirmés auprès du vendeur.
