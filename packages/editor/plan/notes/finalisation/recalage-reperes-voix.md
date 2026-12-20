# Repères de voix par langue et recalage

## Lien commun et calage par variante

Le lien qui rattache un keyframe ou un événement à un repère de parole est
unique. Son calage peut varier selon la langue et la piste de voix retenue.
Par exemple, le même événement peut se déclencher à 2,1 s sur « départ » dans
l'enregistrement français et à 3,4 s sur « start » dans l'enregistrement anglais.

Le choix de la variante de contenu et le calage sont deux données distinctes.
Une forme à étudier conserve un repère temporel stable et enregistre son
calage par variante de contenu. Le calage peut désigner un cue de la source
ou être réglé manuellement dans la version concernée.

1. Enregistrer et restituer les calages propres à chaque langue et à chaque
   version de voix. Une correction manuelle s'applique à la version concernée.
   La forme du lien et le stockage des calages restent à définir.
2. Étudier ensuite le recalage automatique à partir de la traduction et de
   l'enregistrement correspondant. L'automatisme doit pouvoir être désactivé
   pour permettre le réglage manuel.

Aujourd'hui, les cues appartiennent au `Content` de leur source.
L'aimantation d'un keyframe sur un cue enregistre uniquement le `timeMs`
obtenu. Le rattachement durable disponible concerne les marqueurs auteur.
Voir la [spécification de la timeline](../../../specs/sequence-editor-v2-cues-markers-spec.md).

## SimAlign pour proposer les calages entre langues

SimAlign est une bibliothèque Python sous licence MIT. Elle compare la
représentation des mots fournie par un modèle multilingue préentraîné, tel
que mBERT, pour proposer des correspondances entre deux passages traduits.
La méthode ne demande pas d'entraînement sur un corpus parallèle propre au
projet. Elle prend en entrée deux passages qui se correspondent déjà.
[Dépôt et exemples d'utilisation](https://github.com/cisnlp/simalign),
[article EMNLP 2020](https://aclanthology.org/2020.findings-emnlp.147/).

`SentenceAligner.get_word_aligns(source, target)` accepte deux listes de mots.
Pour chaque méthode de comparaison sélectionnée, l'appel renvoie une liste
de paires `(index_source, index_cible)` dont les indices commencent à zéro.
Cette sortie fournit les correspondances entre mots. Les temps proviennent
des cues de chaque enregistrement.
[Exemple d'appel](https://github.com/cisnlp/simalign#installation-and-usage),
[implémentation](https://github.com/cisnlp/simalign/blob/master/simalign/simalign.py).

Dans Editor, chaque position de la liste de mots doit pouvoir être reliée à
ses cues de début et de fin. Avec `["Le", "départ", "approche"]` et
`["The", "start", "is", "near"]`, une paire illustrative `(1, 1)` relie
« départ » à « start ». Si leurs cues de début valent respectivement 2 100 ms et
3 400 ms dans leurs enregistrements, Editor peut proposer le cue à 3 400 ms
pour ce même repère dans la variante anglaise. Un repère en fin de mot
utiliserait la borne de fin correspondante. Le KF ou l'événement garde sa
référence au repère commun. Editor résout ensuite le cue choisi dans le temps
de scène selon le placement et l'élagage de la plage.

L'essai doit vérifier comment récupérer les occurrences de mots et leurs
deux bornes depuis les cues disponibles, y compris quand un mot se répète. Avec
[une cue par mot](./audio-de-scene.md#une-cue-par-mot), le mot et ses deux bornes
sont déjà dans la même cue, repérée par son index.
Il faut également prévoir la confirmation manuelle lorsqu'un mot correspond
à une expression ou a été omis. Les propositions doivent rester désactivables
et un recalcul doit préserver les corrections manuelles par variante.

Avec des mots déjà horodatés dans chaque enregistrement, SimAlign couvre
l'étape de correspondance entre langues. Le
[Montreal Forced Aligner](https://montreal-forced-aligner.readthedocs.io/en/v3.4.3/first_steps/index.html)
est un outil possible en amont lorsqu'il reste à aligner une transcription
sur son enregistrement.
