# 2026-migration-ige-website

Tableau de bord de révision pour la migration de l'intranet IGE
(SPIP → Drupal). Application 100 % statique (aucun build, aucune
dépendance hors l'API officielle des widgets Grist) servie par GitHub
Pages et intégrée au document Grist
[spip-drupal-staging](https://grist.numerique.gouv.fr/o/ige-web/iQ462oGK2Dkw/spip-drupal-staging)
comme *custom widget*.

## Architecture

```
GitHub Pages (ce dépôt)          grist.numerique.gouv.fr
┌──────────────────────┐  iframe  ┌─────────────────────────────┐
│  widget statique      │ <──────> │ doc spip-drupal-staging     │
│  docs/index.html      │ plugin   │ Articles / Rubriques /      │
│  js/grist.js etc.     │ API      │ Documents / Documents_Liens │
└──────────────────────┘          └─────────────────────────────┘
```

- **Lecture** : `grist.fetchTable()` sur les 4 tables ; mises à jour
  poussées via `grist.onRecords`.
- **Écriture** : `grist.applyUserActions(['BulkUpdateRecord', …])` —
  chaque participant écrit avec SA propre session Grist (aucune clé
  API, aucun backend). L'accès complet est demandé une fois par
  utilisateur (bouton « Allow full access » dans Grist).
- **Audit** : l'historique du document Grist trace chaque
  modification ; le widget ajoute `decided_at` / `decided_by`
  (identité saisie à la première utilisation, stockée en
  localStorage).

## Onglets

| Onglet | Usage |
|---|---|
| **Revue** | Parcourir les 1203 articles (recherche, section, filtres de décision), lire le rendu HTML dans un iframe sécurisé, voir les documents liés, poser une décision : à décider / ne pas migrer / ok pour migration / migré (+ note). |
| **Documents** | Les 872 fichiers : statut serveur (en ligne / introuvable), usage par article, décision par fichier. |
| **Progrès** | Vue projet : camemberts de décisions, avancement %, santé des fichiers, progrès par section racine, dernières décisions. |

## Déploiement

Pages est servie depuis `docs/` sur la branche `main` :
<https://lesommer.github.io/2026-migration-ige-website/>

Modifier le widget = pousser sur `main` (pas de build). Le document
Grist recharge l'iframe à l'actualisation de la page.

## Développement

```bash
cd docs && python3 -m http.server 8080   # aperçu local
```
Ouvrir <http://localhost:8080> — hors de Grist, le widget affiche un
message d'erreur explicite (comportement attendu).

Fichiers : `index.html` (coque), `style.css` (design), `js/grist.js`
(couche API), `js/app.js` (état + onglets), `js/revue.js`,
`js/documents.js`, `js/progres.js`.

### Durcissement des formes d'enregistrements

L'hôte Grist peut livrer les enregistrements sous des formes variées
(enveloppe `.fields`, références encodées `["r", N, "libellé"]`, clés
de casse différente). Comme pour le widget programme du workshop
DRAKKAR (`programme-widget.html`, correctif « Harden session ref
parsing »), `js/grist.js` normalise chaque ligne à l'ingestion
(`pick` / `refOf` / `numOr` / `toModel`) et le bandeau
« Données brutes (debug) » en bas de page montre ce que l'hôte livre
réellement — le réflexe diagnostic en cas d'affichage vide.

## Accès participants

1. Créer un compte sur grist.numerique.gouv.fr.
2. Être invité dans l'organisation `ige-web` (rôle *éditeur* sur le
   document).
3. Ouvrir le document → page **Dashboard** → autoriser l'accès
   complet quand Grist le demande → saisir son nom.

## Licence

MIT.
