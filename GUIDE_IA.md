# Guide pour les IA génératives : travailler une banque StudiUM avec QR StudiUM

Ce fichier s'adresse à une IA (Claude, ChatGPT…) qui aide un professeur à réviser, classer,
enrichir et exploiter sa banque de questions StudiUM (Moodle) avec l'application locale
« QR StudiUM ». Il décrit le **sens** des catégories et des étiquettes, les **fichiers** que
l'application sait relire, les **actions** utiles et les **garde-fous**.

**Mode d'emploi pour le professeur** : joignez ce fichier à la conversation avec votre export
XML (et, si vous l'avez, le fichier de notes `notes-AAAA-MM-JJ.json` de la sauvegarde
automatique). Demandez ensuite l'action voulue (« valide et classe les nouvelles questions »).

**Pour l'IA** : lisez ce guide en entier avant d'agir. Les formats décrits ici sont ceux que le
code lit réellement ; n'en inventez pas d'autres.

---

## 1. L'application et le cycle de travail

QR StudiUM tourne dans le navigateur du professeur, qui stocke la banque. Cycle habituel :
**importer** l'export StudiUM (bouton **Importer (XML, JSON)**) → **vérifier** (alertes, puis
fond) → **nettoyer** la mise en forme (*Exporter › Nettoyer la mise en forme…*) → **étiqueter
et classer** → **réviser** (notes, corrections, rétroactions) → **construire un examen** (onglet
Examens) → **exporter** vers StudiUM (*Banque de questions › Importer › Moodle XML*).

**Ce que l'IA voit et ne voit pas**

- Vous **n'avez pas accès** à la banque du navigateur. Vous travaillez sur un fichier : export
  XML (de StudiUM ou de l'application, *Exporter › Toute la banque*) ou sauvegarde
  automatique (`banque-AAAA-MM-JJ.xml` + `notes-AAAA-MM-JJ.json`).
- Vous **rendez des fichiers** que le professeur charge dans l'application (section 4).
- Les images sont en base64 dans les balises `<file>`. Si vous ne pouvez pas les voir, dites-le
  pour chaque question qui en dépend. Les vidéos et liens externes sont souvent absents de
  l'export : une question qui en dépend n'est pas vérifiable.
- Le panneau **Claude** intégré à l'application ne reçoit que la question sélectionnée, sans ses
  images. Ce guide concerne surtout le travail sur la banque entière.

---

## 2. Les catégories : où vit une question

Chemin Moodle : `$course$/top/<Banque>/<Thème>[/<sous-dossier>]`.

| Niveau | Sens | Règle |
|---|---|---|
| `<Banque>` | La banque du professeur (elle peut réunir plusieurs cours) | Un seul nom ; le cours d'origine est porté par l'étiquette `cours-…`, pas par un dossier |
| `<Thème>` | Notion enseignée (ex. « Équilibre », « Cinématique », « Muscle ») | Rangez par **notion**, pas par séance, examen ou numéro de cours |
| `0 – À corriger avant usage` | File d'attente : la question ne doit pas servir telle quelle | Clé fausse ou douteuse, contradiction, barème cassé, énoncé inutilisable |
| `Énoncés (descriptions)` | Questions de type `description` (mise en situation, vidéo) | Uniquement des descriptions |
| Sous-série propre | Série homogène bâtie sur un même gabarit | Gardée ensemble sous un dossier parent, sans sous-dossier de pertinence |

Décisions et cas limites :

- **La pertinence n'est pas un dossier** : c'est l'étiquette `pertinence-…`. Une banque encore
  rangée en « 1 – Pertinence haute / 2 – … / 3 – … » reste comprise, mais ne créez plus ces
  dossiers.
- Une question corrigée sort de « 0 – À corriger avant usage » vers son thème (bouton
  « J'ai corrigé cette question » dans l'application).
- Question à cheval sur deux thèmes : choisissez la notion **évaluée** (ce que l'étudiant doit
  mobiliser pour répondre), pas le contexte sportif.
- Créez un thème seulement si aucun ne convient, et dites-le dans votre compte rendu.
- Dans un nom de catégorie, une barre oblique s'écrit `//`.
- Dans un XML, une catégorie vaut jusqu'au bloc `<question type="category">` suivant. Des blocs
  de catégorie répétés sont **normaux** (questions ajoutées en fin de fichier). Un fichier de
  nouvelles questions sans bloc de catégorie les place dans « (Sans catégorie) ».
- Un examen exporté va dans la catégorie `$course$/top/<nom de l'examen>` : ce sont des copies,
  à ajouter en bloc au test StudiUM.

---

## 3. Les étiquettes : familles et sens

Une étiquette est un mot-clé Moodle (`<tags><tag><text>…</text></tag></tags>`), exporté vers
StudiUM. La **famille** est le préfixe jusqu'au premier tiret (`papier-`). Règle : **une seule
étiquette par famille et par question**. Écrivez-les en minuscules, avec les accents indiqués.

### `pertinence-haute | moyenne | faible` : vaut-elle une place dans un examen ?

| Valeur | Critère | Exemple générique |
|---|---|---|
| `haute` | L'étudiant raisonne, calcule, prédit ou interprète | Prédire l'effet d'un bras de levier plus long sur le moment à l'articulation |
| `moyenne` | Il reconnaît un concept ou le relie à une donnée | Associer une courbe force-temps à la phase d'impulsion |
| `faible` | Rappel d'un chiffre, d'un nom, d'une définition, lecture d'une valeur | Donner l'unité du moment d'inertie |

En cas d'hésitation, demandez-vous ce qu'un étudiant qui a **compris** sans **mémoriser** réussirait.

### `statut-garder | améliorer | corriger-avant-usage` : que faire de la question ?

| Valeur | Quand | Conséquences à garder cohérentes |
|---|---|---|
| `garder` | Utilisable telle quelle (défauts cosmétiques au plus) | Note de révision « Garder » |
| `améliorer` | Utilisable, mais un défaut réel : distracteur faible, rétroaction absente, ambiguïté mineure, **clé rédigée par une IA sans source** | Note « Améliorer » avec problème et correction |
| `corriger-avant-usage` | Ne pas utiliser : clé fausse ou contestable, deux réponses défendables, barème cassé, dépend d'un élément absent | Note « Corriger avant usage » **et** catégorie `…/<Thème>/0 – À corriger avant usage` |

L'application synchronise ces étiquettes seulement quand le professeur modifie la note à l'écran.
Dans vos fichiers, rendez **étiquette, note de révision et catégorie cohérentes vous-même**.

### `niveau-sait | comprend | sait-comment | applique | analyse` : ce que l'étudiant fait

| Valeur | L'étudiant… |
|---|---|
| `sait` | restitue un fait, une définition, une unité, un nom |
| `comprend` | explique, distingue deux notions, prédit un effet qualitatif |
| `sait-comment` | connaît la méthode, l'outil ou le réglage, sans l'exécuter |
| `applique` | calcule, applique une relation à un cas, lit une valeur |
| `analyse` | interprète une figure ou un cas, raisonne en plusieurs étapes |

Le niveau décrit l'**opération mentale**, la pertinence décrit l'**intérêt** pour l'évaluation :
une lecture de valeur sur un graphique est `applique` mais souvent `pertinence-faible`.

### `papier-facile | adapter | difficile` : passe-t-elle sur un examen imprimé ?

- `facile` : s'imprime telle quelle (choix multiple, vrai/faux, numérique, réponse courte,
  appariement simple).
- `adapter` : utilisable après retouche : glisser-déposer (recopier une lettre), menus déroulants
  d'un texte à trous (choix à imprimer), beaucoup d'images, couleurs nécessaires.
- `difficile` : dépend de l'écran, d'une vidéo, d'un logiciel ou d'un fichier de données, ou
  d'un dépôt sur image.

### Autres familles

| Famille | Sens | Valeurs |
|---|---|---|
| `programme-` | Public visé | `kinésio`, `eps`, `commun` (vaut pour les deux) |
| `cours-` | Cours d'origine de la question | `cours-<sigle en minuscules>` |
| `compétence-` | Grande compétence évaluée (pas la connaissance) | voir ci-dessous |
| `id-origine-N` | Identifiant StudiUM d'origine, clé de rattachement des notes, scores et mises à jour | **Jamais modifié, jamais réutilisé, jamais inventé** |
| `source-N`, `variante-…` | Question dérivée d'autres questions (regroupement, variante) | Posées dans le XML seulement |

`compétence-` : une seule par question, celle qui **décide** de la réussite.

| Valeur | Compétence |
|---|---|
| `raisonner` | Expliquer ou prédire à partir d'un principe mécanique |
| `quantifier` | Modéliser et calculer |
| `mesurer` | Choisir et régler un outil ou une variable de mesure |
| `interpréter-données` | Lire une courbe, un tracé, un tableau |
| `analyser-geste` | Analyser un geste sportif ou un mouvement |
| `lire-article` | Lecture critique de la littérature, sens critique |
| `intervenir` | Intervention pédagogique sécuritaire |
| `prescrire` | Évaluer une posture ou une charge, choisir l'exercice ou le test |
| `connaissance` | Aucune compétence : rappel d'une connaissance |

Ne créez une nouvelle famille qu'à la demande du professeur : proposez d'abord la classification
(valeurs, critère, effectifs estimés), puis étiquetez.

### Données hors étiquettes (restent dans l'application, pas dans StudiUM)

- **Difficulté** 1 à 5 : 1 rappel, 2 compréhension, 3 application, 4 analyse, 5 synthèse.
- **Temps** estimé en minutes (arrondi à la demi-minute) : temps de lecture et de réponse d'un
  étudiant moyen, pas d'un expert.
- **Note de révision** : pertinence (`Haute|Moyenne|Faible`), direction (`Garder|Améliorer|Corriger
  avant usage`), thème, problème, correction proposée, clé, doublons.
- Statut de travail et note privée du professeur.

### Nommage des questions

`Thème – sujet : ce qui est demandé (précision)`, par exemple
« Équilibre – Base de sustentation : prédire l'effet d'un écartement des pieds (figure) ».
Titre unique dans la banque, 110 caractères au plus, sans numéro de cours ni suffixe technique.
Le titre sert de clé aux questions sans `id-origine` : ne renommez pas une telle question dans le
même lot qu'un fichier qui la désigne par son titre.

---

## 4. Les fichiers que vous pouvez livrer

Un exemple complet de chaque fichier, sur une petite banque inventée, se trouve dans le dossier
`exemples/` du dépôt (voir `exemples/LISEZMOI.md`).

Tous se chargent avec **Importer (XML, JSON)**, sauf mention contraire ; l'application reconnaît
un JSON à son contenu. La clé `cle` vaut l'identifiant d'origine (`"14800123"` ou `14800123`) ou
`"T:<titre exact>"` pour une question sans `id-origine`. Une entrée sans correspondance est
simplement ignorée (le compte rendu de l'application l'indique).

| Besoin | Fichier | Chargement | Effet |
|---|---|---|---|
| Ajouter des questions | Moodle XML | Importer | Ajoutées ; les copies strictement identiques sont ignorées |
| Corriger le contenu | Moodle XML des seules questions modifiées | *Exporter › Appliquer un fichier corrigé (XML)…* | Contenu remplacé ; catégorie, étiquettes, notes et examens inchangés ; ancienne version dans l'historique |
| Poser une étiquette | `[{cle, etiquette}]` | Importer | Remplace l'étiquette de la même famille |
| Niveau cognitif | `[{cle, niveau}]` | Importer | Pose `niveau-…` |
| Difficulté, temps | `[{cle, difficulte, temps_min}]` | Importer | Pastille, filtre, résumé d'examen |
| Renommer | `[{id_origine, nouveau}]` | Importer | Seul le titre change |
| Notes de révision | Rapport JSON | Importer | Note sur chaque question, onglet « Rapport » |
| Distracteurs | `[{id_origine, distracteurs_proposes…}]` | Importer | Encadré « Appliquer ces distracteurs » |
| Bilan lisible | Markdown | — | Pour le professeur ; jamais dans le dépôt public |

### Nouvelles questions (XML)

Fichier `<quiz>` complet, un bloc de catégorie avant les questions, étiquettes comprises :

```xml
<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <question type="category">
    <category><text>$course$/top/Biomécanique/Équilibre</text></category>
  </question>
  <question type="truefalse">
    <name><text>Équilibre – Base de sustentation : effet d'un écartement des pieds</text></name>
    <questiontext format="html"><text><![CDATA[<p>Écarter les pieds augmente la stabilité latérale.</p>]]></text></questiontext>
    <generalfeedback format="html"><text><![CDATA[<p>La base s'élargit : le centre de masse peut se déplacer davantage avant d'en sortir.</p>]]></text></generalfeedback>
    <defaultgrade>1</defaultgrade>
    <penalty>1</penalty>
    <hidden>0</hidden>
    <answer fraction="100" format="moodle_auto_format"><text>true</text></answer>
    <answer fraction="0" format="moodle_auto_format"><text>false</text></answer>
    <tags>
      <tag><text>pertinence-moyenne</text></tag>
      <tag><text>statut-améliorer</text></tag>
      <tag><text>niveau-comprend</text></tag>
    </tags>
  </question>
</quiz>
```

### Fichier corrigé (XML)

- Ne contient **que** les questions modifiées, complètes, avec leurs balises `<file>` intactes.
- Rattachement : étiquette `id-origine-N` (gardez-la dans le fichier), sinon **même type et même
  titre**. Sans `id-origine`, on ne peut donc changer ni le titre ni le type par ce moyen.
- Une clé portée par deux questions de la banque est ambiguë : la question est ignorée.
- Les étiquettes et la catégorie du fichier sont ignorées : utilisez un fichier d'étiquettes, ou
  donnez la liste des déplacements à faire dans l'application.

### Étiquettes, niveaux, scores, titres (JSON)

| Fichier | Exemple minimal valide |
|---|---|
| Étiquettes | `[{"cle": "14800123", "etiquette": "papier-adapter"}, {"cle": "T:Équilibre – Base de sustentation : effet d'un écartement des pieds", "etiquette": "papier-facile"}]` |
| Niveaux | `[{"cle": "14800123", "niveau": "applique"}]` |
| Scores | `[{"cle": "14800123", "difficulte": 3, "temps_min": 2.5}]` |
| Titres | `[{"id_origine": 14800123, "nouveau": "Cinématique – Projectile : calculer la hauteur maximale"}]` |

- **Un fichier d'étiquettes = une famille.** Deux entrées pour la même question dans un fichier :
  seule la dernière compte. Livrez `etiquettes-papier.json`, `etiquettes-competence.json`, etc.
- Familles refusées par le fichier d'étiquettes : `id-`, `source-`, `variante-`, `niveau-`
  (le niveau passe par le fichier de niveaux). Un fichier ne peut pas **retirer** une étiquette.
- Niveaux acceptés : `sait`, `comprend`, `sait-comment`, `applique`, `analyse`.
- Difficulté entière de 1 à 5 ; temps en minutes, positif. Le fichier de titres ne connaît que
  `id_origine`.

### Rapport de révision (JSON)

```json
{
  "meta": {"cours": "Biomécanique", "date": "2026-01-15",
           "criteres_pertinence": {"Haute": "raisonner, calculer, prédire, interpréter"}},
  "questions": [
    {"id_moodle_origine": 14800123, "pertinence": "Haute", "statut": "Corriger avant usage",
     "theme": "Cinématique", "probleme": "Deux réponses valent 100 % en mode réponse unique.",
     "correction_proposee": "Passer le choix c à 0 % et le reformuler en distracteur.",
     "doublons_retires": []}
  ],
  "cles_discutables": [{"id": 14800123, "probleme": "Clé à trancher : b ou d selon la convention de signe du cours."}],
  "autres_questions": [
    {"nom": "Titre exact d'une question sans id-origine",
     "note_de_revision": {"pertinence": "Moyenne", "direction": "Améliorer", "theme": "Équilibre",
       "probleme": "Clé rédigée par une IA sans source.", "correction": "", "cle": "", "doublons": []}}
  ]
}
```

- Valeurs exactes : `pertinence` ∈ `Haute|Moyenne|Faible` ; `statut` ∈ `Garder|Améliorer|Corriger avant usage`.
- `questions` est obligatoire (liste vide possible). Champs facultatifs affichés dans l'onglet
  Rapport : `defauts_recurrents [{defaut, portee, correction}]`, `lacunes [{theme, constat,
  objectif_plan_de_cours}]`, `questions_suggerees [{theme, enonce, options, bonne_reponse (indice), pertinence_visee}]`.
- `autres_questions` rattache une note par titre, si ce titre est unique et sans `id-origine`.
- Une note déjà modifiée par le professeur dans l'application n'est jamais écrasée.
- Le rapport ne change ni les étiquettes ni la catégorie : livrez-les à part.

### Propositions de distracteurs (JSON)

```json
[{"id_origine": 14800123, "probleme": "Distracteur invraisemblable", "type_probleme": "Distracteur non plausible",
  "priorite": "moyenne", "bonne_reponse": "Le moment augmente",
  "distracteurs_actuels": ["Le moment diminue", "La masse change"],
  "distracteurs_proposes": [{"texte": "Le moment diminue", "erreur_visee": "Confond bras de levier et force"},
                            {"texte": "Le moment reste constant", "erreur_visee": "Ignore la distance"}],
  "a_verifier": false, "a_verifier_note": "", "image_non_vue": false}]
```

`priorite` ∈ `haute|moyenne|basse`. L'application ne substitue en un clic que pour un choix
multiple dont le nombre de mauvaises réponses égale le nombre de distracteurs proposés et dont
aucun choix ne contient d'image ; reprendre un distracteur actuel à l'identique le conserve. Ces
propositions ne sont pas incluses dans les sauvegardes.

### Ce qu'aucun fichier ne fait

Déplacer des questions, supprimer des questions ou des catégories, composer un examen : livrez une
**liste** (titre → catégorie cible, ou titres à supprimer) que le professeur applique dans
l'application (cases à cocher, *Déplacer vers…*, suppression en lot, annulables).

### Voie « banque complète » (IA avec accès aux fichiers du poste seulement)

Pour un remaniement global (reclasser des centaines de questions, supprimer des doublons), une IA
qui écrit sur le poste peut préparer une sauvegarde complète :

1. Partir de la **dernière** sauvegarde automatique (`data_prive/sauvegardes/`), sur une copie.
2. Écrire `banque-<date>.xml` **et** `notes-<même date>.json` (repartir du fichier de notes
   actuel : il contient les examens, `difficulte_temps`, `autres_questions`), avec une date
   **postérieure à aujourd'hui** : l'application réécrit la sauvegarde du jour à chaque
   modification et à chaque rechargement.
3. Avant d'installer, vérifier que la sauvegarde du jour n'a pas changé pendant votre travail ;
   sinon, refaire sur le nouvel état.
4. Le professeur clique **Exporter › Restaurer la dernière sauvegarde…** sans rien modifier avant.
   La banque est remplacée ; l'historique des versions et les propositions de distracteurs sont
   perdus : prévenez-le.
5. Les examens sont retrouvés par `id_origine` puis par titre : ne renommez pas une question d'un
   examen sans mettre `examens` à jour.

---

## 5. Catalogue des actions

Classées par moment, puis par fréquence des demandes réelles. Pour chacune : quand la proposer,
ce que vous faites, le livrable, la vérification.

### 5.1 À l'import (le plus fréquent)

**« Valide, étiquette et classe les nouvelles questions »** : la demande type. Enchaînez A à F
et rendez un compte rendu unique.

| | Action | Ce que vous faites | Livrable |
|---|---|---|---|
| A | Repérer le nouveau | Comparer à la banque : déjà présentes, copies exactes, versions modifiées, absentes ; questions « (Sans catégorie) » | Tableau ; questions à supprimer en **liste d'abord**, sans rien supprimer |
| B | Validation technique | Erreurs bloquantes (section 6.3) | Liste par question, gravité |
| C | Validation de fond | Clé juste ? deux réponses défendables ? contradiction avec une variante ? données suffisantes ? figure cohérente avec le texte ? calculs refaits | Rapport JSON (notes de révision) |
| D | Étiqueter | Toutes les familles, plus difficulté et temps | Fichiers d'étiquettes, niveaux, scores |
| E | Classer et nommer | Thème, « 0 – À corriger » si clé en cause, titre normalisé | Liste de déplacements, fichier de titres |
| F | Rétroactions | Rétroaction générale manquante (25 à 70 mots) qui explique **pourquoi** la clé est juste, sans changer énoncé, réponses ni barème | XML corrigé |

Pour départager deux versions d'une même question, l'identifiant StudiUM croît avec la date de
création : c'est un indice, pas une preuve ; dites-le et demandez quelle version fait foi.

**Nettoyer la mise en forme** (quand l'import vient d'un copier-coller Word, quand les réponses
sont décalées par rapport aux lettres a, b, c, ou quand des lignes blanches apparaissent) :
renvoyez d'abord vers *Exporter › Nettoyer la mise en forme…*, qui ne change pas le texte. Pour un
nettoyage plus profond (balisage `mso-`, `class="Mso…"`, commentaires Word), livrez un XML corrigé
et prouvez que le texte visible et les images sont identiques avant/après.

### 5.2 Pendant la révision

| Action | Quand la proposer | Livrable |
|---|---|---|
| Corriger coquilles, unités, symboles | Toujours, faible risque | XML corrigé + liste « avant → après » |
| Convertir un type mal choisi | Vrai/faux codé en choix multiple → `truefalse` ; vrai/faux monté en appariement (2 réponses, refusé par Moodle) → texte à trous avec un menu `{1:MULTICHOICE:=Vrai~Faux}` par énoncé | XML corrigé (même clé, mêmes rétroactions) |
| Proposer une correction | Problème de fond que vous ne pouvez pas trancher | Note de révision : problème, **origine**, correction prête à appliquer, clé à retenir, et « si…, sinon… » quand cela dépend d'une figure, d'une vidéo ou d'une convention du cours |
| Meilleurs distracteurs | Distracteur invraisemblable, indice de forme (longueur, grammaire, absolus), choix qui se recoupent, « toutes/aucune de ces réponses » | Fichier de propositions |
| Auditer le barème | Réponses partielles, pénalités, texte à trous à plusieurs bonnes réponses, points incohérents avec le temps | Tableau + correction proposée |
| Renommer | Titres non conformes ou en double | Fichier de titres (ou XML corrigé) |

Corrigez directement seulement ce qui est sûr (coquille, type mal codé). Le reste devient une
proposition.

### 5.3 Création

- **Proposer avant de rédiger** : pour une demande ouverte, livrez des propositions (objectif,
  énoncé, options, corrigé justifié, figure suggérée, mises en garde, degré de confiance). Le
  professeur choisit ; vous construisez ensuite.
- **Regrouper des QCM d'un même thème** en une question plus riche (texte à trous, glisser-
  déposer ou appariement avec leurres), un point par trou ou par zone, rétroaction générale qui
  reprend chaque élément. N'utilisez pas une source deux fois ; écartez les sources à clé
  douteuse ; marquez les sources avec `source-N`.
- **Modèle « Choisir 2 parmi N »** (section 7) pour la sélection d'exercices, de tests,
  d'instruments, de variables ou de modifications.
- **Mini-cas cliniques et tests d'évaluation** : un cas court par situation, le test choisi selon
  la grandeur à mesurer et la faisabilité (espace, temps, effet plancher ou plafond). Restez dans
  le champ de pratique du professionnel visé.
- **Questions sur une vidéo ou un article** (sens critique) : la question porte sur la méthode,
  la validité, l'interprétation, pas sur un détail mémorisable ; ne citez rien que vous n'avez pas
  lu.
- **À partir d'une capture ou d'une question existante** : reprenez le format, ajoutez les cas
  demandés, signalez les figures à produire.
- Toute question créée : étiquettes complètes, `statut-améliorer` tant que la clé n'est pas
  validée, note de révision qui le dit (section 6.1).

### 5.4 Examen

- **Composer ou équilibrer** : répartition par thème, niveau, difficulté, type ; temps total
  compatible avec la durée ; aucune question en « Corriger avant usage » ; pas deux questions qui
  se recoupent ou se donnent la réponse.
- **Points** : règle déjà proposée, à soumettre au professeur et non à imposer :
  points = temps (min) × (0,7 + 0,1 × difficulté), arrondi, minimum 1. Livrable : XML corrigé
  (`defaultgrade` ; poids des trous pour un texte à trous), ou réglage dans le test StudiUM.
- **Version papier** : s'appuyer sur `papier-…` ; pour `adapter`, dire quoi changer.
- **Après l'examen** : à partir des commentaires des étudiants et du sujet, lister les points à
  corriger (clé, formulation, coquille, longueur de l'examen), puis rédiger les énoncés corrigés
  prêts à coller dans StudiUM.

### 5.5 Maintenance

- Réorganiser les catégories (retirer un préfixe, regrouper des séries, fusionner, supprimer les
  vides) : liste d'opérations à faire dans l'application.
- Comparer un nouvel export StudiUM à la banque ; proposer puis poser une nouvelle famille
  d'étiquettes ; alléger les images sur demande (recompression, mêmes noms et références).

---

## 6. Règles de sécurité et de qualité

### 6.1 Ne jamais affirmer ce qui n'est pas vérifié

- Une clé que vous avez rédigée sans source : `statut-améliorer` et une note de révision qui dit
  « clé rédigée par une IA sans source consultée ».
- Une clé que vous jugez fausse : ne la corrigez pas en silence. `statut-corriger-avant-usage`,
  note avec le raisonnement et la clé proposée.
- Images non vues, vidéos absentes, fichier de données ou logiciel non disponible, convention
  propre au cours : dites-le, question par question.
- Distinguez dans votre compte rendu ce qui a été **vérifié**, **échantillonné** et **non vu**.

### 6.2 Ne toucher qu'à ce qui est demandé, et le prouver

- Intouchables : étiquettes `id-origine-N`, références `@@PLUGINFILE@@/…`, balises `<file>`
  (nom, chemin, contenu), `idnumber`, catégories et étiquettes des questions non visées.
- Travaillez par script sur une copie ; pour lire un gros fichier, retirez le base64 des `<file>`
  dans une extraction, puis appliquez les changements au fichier d'origine.
- Comparaison avant/après obligatoire : nombre de questions par type ; nombre et ordre des
  `<file>` ; ensemble des `id-origine` ; questions non visées identiques à l'octet ; titres
  uniques ; XML bien formé (racine `<quiz>`).
- Si le dépôt de l'application est disponible, depuis son dossier : `QR_XML=<fichier.xml>
  QR_OUT=<rapport.txt> npx vitest run tests/verifier.test.ts`. Comparez le nombre d'erreurs à
  celui d'avant. Faux positifs connus : appariement dont les questions sont des images (« moins
  de 2 paires ») ; trou sans option à 100 % quand deux options partielles sont voulues.
- Le professeur peut contrôler une question dans **Vue étudiant** : « Remplir les bonnes
  réponses », puis « Vérifier ».

### 6.3 Règles Moodle à respecter

| Type | Règle |
|---|---|
| Choix multiple, réponse unique | Exactement une réponse à 100 % |
| Choix multiple, réponses multiples | Fractions positives de somme 100 ; négatives telles que tout cocher ne rapporte pas la note |
| Tous types natifs | Fractions de la liste Moodle (100, 90, 83.33333, 80, 75, 70, 66.66667, 60, 50, 40, 33.33333, 30, 25, 20, 16.66667, 14.28571, 12.5, 11.11111, 10, 5, 0 et leurs négatifs) |
| Appariement | Au moins 2 questions et 3 réponses distinctes |
| Réponse courte | Pas de `*` à 100 % (accepte tout) ; prévoir les variantes d'écriture |
| Numérique | Réponse à 100 % avec tolérance ; unités précisées |
| Toutes | `defaultgrade` > 0 (hors description), titre non vide, images intégrées plutôt qu'en lien externe, question autonome (pas de « réponse précédente ») |

**Texte à trous (cloze)** : `{poids:TYPE:=bonne#rétroaction~%50%partielle#rétro~mauvaise#rétro}`.

- Types : `MULTICHOICE` (menu), `MULTICHOICE_V` / `_H` (boutons), `MULTIRESPONSE` (cases),
  `SHORTANSWER`, `NUMERICAL` (`=valeur:tolérance`). Le suffixe `S` mélange les choix.
- Dans un trou, échappez `}` `#` `~` `/` `"` `\` par une barre oblique inverse ; pas de HTML ni
  d'entité (`&nbsp;`) ; en cas de doute, reformulez.
- La note de la question est la somme des poids des trous.
- `MULTIRESPONSE` : Moodle ramène les pourcentages positifs à leur somme ; un barème « +2 / +1 /
  −1 » écrit dans la consigne n'est donc **pas** celui appliqué. Préférez un menu de paires
  (section 7).

**Ce que Moodle ne sait pas faire** : répartir un budget de points entre options (seul le module
complémentaire « Formulas », s'il est installé, le permet ; l'application ne lit pas ce type) ;
empêcher de choisir deux fois la même option dans deux menus ; stocker difficulté, temps, statut
ou notes de révision (ils restent dans l'application).

### 6.4 Confidentialité

- Les banques sont **privées** : vrais énoncés et clés ne doivent jamais apparaître dans le dépôt
  public de l'application (code, tests, issues, messages de commit, ce guide).
- Les fichiers réels vivent dans `data_prive/`, ignoré par git (comme tout `.xml` hors
  `tests/fixtures/`). Écrivez-y vos livrables, par exemple `data_prive/propositions/`.
- Aucun envoi externe du contenu d'une question. Recherche web seulement si le professeur
  l'autorise, avec des requêtes génériques sans texte de question, nom de cours ni nom de personne.
- Pas de push ni de commit sans demande explicite.

---

## 7. Modèles de questions réutilisables

### « Choisir 2 parmi N » (texte à trous à menus de paires)

Pour : choisir les 2 exercices, tests, instruments, variables ou modifications les plus
pertinents pour chaque situation.

- **Énoncé** : consigne, barème affiché, tableau HTML des N options lettrées (A, B, C…), puis
  3 à 5 situations courtes.
- **Un menu par situation** listant toutes les paires « A et B », « A et C »… en ordre
  alphabétique (N(N−1)/2 lignes : 91 pour 14 options, 190 pour 20).
- **Barème par option** : prioritaire +2, secondaire +1,4, non pertinent −1 ; note de la paire =
  somme, plancher 0, sur 4 → pourcentages :

| Paire | Points | Fraction |
|---|---|---|
| 2 prioritaires | 4 | `=` (100 %) |
| prioritaire + secondaire | 3,4 | `%85%` |
| 2 secondaires | 2,8 | `%70%` |
| prioritaire + non pertinent | 1 | `%25%` |
| secondaire + non pertinent | 0,4 | `%10%` |
| 2 non pertinents | 0 | `%0%` |

- Exemple de trou : `{4:MULTICHOICE:=A et C#4 pts sur 4 : A prioritaire (+2), C prioritaire (+2).~%85%A et D#3,4 pts sur 4 : A prioritaire (+2), D secondaire (+1,4).~%0%B et E#0 pt : B et E non pertinents.}`
- **Rétroaction par paire** : le détail des points ; jamais les points dans le libellé du menu.
- **Rétroaction générale** : le corrigé justifié de chaque situation.
- Exactement 2 prioritaires par situation ; 3 secondaires au plus ; inclure des options tentantes
  mais hors sujet ou hors champ de pratique.
- Étiquettes types : `pertinence-haute`, `niveau-analyse`, `papier-adapter`, une `compétence-`
  (`prescrire`, `mesurer`…), `statut-améliorer` tant que les clés ne sont pas validées.

### Vrai/faux groupés (texte à trous)

Plusieurs énoncés sur une même figure : un paragraphe par énoncé terminé par
`{1:MULTICHOICE:=Vrai~Faux}` (ou `{1:MULTICHOICE:Vrai~=Faux}`). Remplace l'appariement à deux
réponses ; la note devient un point par énoncé.

---

## 8. Liste de contrôle avant de rendre un fichier

- [ ] Le livrable a le format exact de la section 4 et la bonne voie de chargement est indiquée.
- [ ] Seules les questions visées changent ; comparaison avant/après faite et chiffrée.
- [ ] `id-origine`, `@@PLUGINFILE@@`, `<file>` et `idnumber` intacts.
- [ ] XML bien formé ; règles Moodle de la section 6.3 respectées ; vérificateur relancé si possible.
- [ ] Étiquettes : une par famille, valeurs de la liste, cohérentes avec la note et la catégorie.
- [ ] Titres uniques et conformes ; aucun renommage d'une question désignée par son titre ailleurs.
- [ ] Clés rédigées ou contestées par vous : signalées (statut et note de révision).
- [ ] Compte rendu : ce qui a été fait, ce qui reste à faire à la main, ce qui n'a pas été vérifié.
- [ ] Aucun contenu de question hors de `data_prive/` ou de la conversation.
