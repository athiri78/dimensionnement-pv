# Dimensionnement PV autonome – application Android

Application Android **hors ligne** de dimensionnement d'une installation photovoltaïque autonome (off-grid).
Elle reprend toutes les formules du classeur *Dimensionnement_PV_autonome.xlsx*, dont les résultats ont été vérifiés : 138 valeurs identiques.

## Fonctions

| Onglet | Contenu |
|---|---|
| Synthèse | Dossier client, chiffres clés, configuration retenue, statut global |
| Consommation | Liste d'appareils modifiable (ajout / suppression), E_j, puissances simultanées et de démarrage |
| Panneaux | Fiche du panneau, site, coefficients thermiques, puissance crête requise, tensions et courants du champ |
| Batteries | Capacité requise, montage série × parallèle, autonomie réelle |
| Régulateur | Courant de charge, nombre de régulateurs, plage de panneaux en série |
| Onduleur | Puissance apparente continue et de crête, courants DC/AC |
| Câbles | Section des 5 circuits (chute de tension + intensité admissible + calibre de protection) |
| Contrôles | 17 vérifications automatiques de compatibilité (OK / ALERTE) |

Les données saisies sont enregistrées sur le téléphone. Le bouton « Revenir à l'exemple du classeur » restaure les valeurs d'origine.

## Récupérer l'APK

La compilation est automatique avec **GitHub Actions** (`.github/workflows/build-apk.yml`) :

1. À chaque `push` sur `main` : onglet **Actions** → dernière exécution → artefact **Dimensionnement-PV-apk** (fichier zip qui contient l'APK).
2. Chaque `push` sur `main` met aussi à jour la **Release v1.0** (onglet Releases), avec l'APK à télécharger directement. Un tag `vX.Y` crée une nouvelle release.

Sur le téléphone, autoriser « Installer des applications inconnues », puis ouvrir `Dimensionnement-PV.apk`.

## Compiler en local (optionnel)

Il faut Android Studio, ou le JDK 17 + le SDK Android 34 + Gradle 8.9 :

```bash
gradle assembleDebug
# APK : app/build/outputs/apk/debug/app-debug.apk
```

## Structure

```
app/src/main/assets/engine.js   moteur de calcul (formules du classeur)
app/src/main/assets/index.html  interface mobile
app/src/main/java/.../MainActivity.java  WebView qui affiche l'interface
```

Le calculateur fonctionne aussi dans un navigateur : ouvrir `app/src/main/assets/index.html`.

## Avertissement

Outil d'aide au dimensionnement et à l'enseignement. Les intensités admissibles des câbles sont indicatives : vérifier selon la norme applicable (NF C 15-100, UTE C 15-712, IEC 62548) et les fiches des fabricants.
