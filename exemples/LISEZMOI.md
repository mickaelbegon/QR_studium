# Exemples : une petite banque et ses fichiers d'accompagnement

Questions **inventées**, pour essayer l'application et voir le format exact de chaque fichier
qu'elle sait lire. Tout se charge avec le bouton **Importer (XML, JSON)** ; l'application
reconnaît chaque fichier JSON à son contenu.

| Ordre | Fichier | Ce qu'il montre | Effet dans l'application |
|---|---|---|---|
| 1 | `banque-exemple.xml` | 7 questions (choix multiple, réponse courte, numérique, texte à trous, appariement, vrai/faux), rangées par thème, avec leurs étiquettes | Les questions apparaissent dans « Biomécanique (exemple) » |
| 2 | `etiquettes-papier.json` | Fichier d'étiquettes : une famille (`papier-…`) par fichier | Pose `papier-facile` ou `papier-adapter` |
| 3 | `niveaux.json` | Niveau cognitif | Pose `niveau-…`, pastille et filtre |
| 4 | `scores.json` | Difficulté (1 à 5) et temps estimé (minutes) | Pastille, filtre, résumé d'examen |
| 5 | `rapport-revision.json` | Notes de révision : pertinence, direction, problème, correction | Note sur chaque question, onglet « Rapport » |
| 6 | `distracteurs.json` | Propositions de distracteurs pour un choix multiple | Encadré « Appliquer ces distracteurs » |
| 7 | `titres.json` | Renommage par identifiant d'origine | La question « Poids 70 kg » reçoit un titre normalisé |

À remarquer :

- **Rattachement.** Chaque question porte une étiquette `id-origine-N` (ici des numéros fictifs
  90000001 à 90000006) : c'est la clé `cle` / `id_origine` des fichiers JSON. La question de
  réponse courte n'en a pas, pour montrer la clé de rechange `"T:<titre exact>"`.
- **Catégories.** `$course$/top/<Banque>/<Thème>` ; seule la file « 0 – À corriger avant usage »
  est un sous-dossier. La pertinence est une étiquette (`pertinence-haute|moyenne|faible`).
- **Une question volontairement fautive** (« Équilibre – Stabilité debout… ») : deux réponses à
  100 % en réponse unique. C'est une erreur de fond que les alertes automatiques ne voient pas :
  elle est rangée dans « 0 – À corriger avant usage » avec `statut-corriger-avant-usage`, et le
  rapport de révision porte le problème et la correction proposée.
- **Titres** : charger `titres.json` en dernier, puisqu'il change un titre.

Le sens des étiquettes et des catégories, et ce qu'une IA peut produire à partir d'un export, sont
décrits dans [GUIDE_IA.md](../GUIDE_IA.md).
