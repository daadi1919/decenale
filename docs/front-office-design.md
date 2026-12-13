# Front-office : direction artistique et design system

Périmètre : site public uniquement (`src/app/(site)`, `src/components/site`, présentation de
`src/components/forms/QuoteForm.tsx`). Le back-office n'est pas concerné.

## Direction : « ardoise et balise de chantier »

| Rôle | Valeur | Justification |
| --- | --- | --- |
| Ardoise `--s-ink` | `#1F2A30` | Matériau de couverture : sérieux, solidité, lisible sur blanc (contraste > 14:1). |
| Texte `--s-ink-2` | `#36454D` | Texte courant, moins dur que le noir. |
| Pierre `--s-stone` | `#E9ECEA` | Gris minéral froid pour alterner les sections sans cartes ni ombres. |
| Mortier `--s-line` | `#CDD3D1` | Filets de 1 px qui structurent la page. |
| Balise `--s-signal` | `#F2B33D` | Jaune de signalisation de chantier, réservé aux actions principales (texte ardoise : contraste ≈ 9:1). |
| Balise foncée `--s-signal-text` | `#9A6A00` | Petits libellés d'accent sur fond clair (AA). |

Territoires évités (benchmark) : bleu (AXA, Coover, APRIL), violet (Orus, Simplis), vert foncé (Stello), rouge (Hiscox).

Typographie : Schibsted Grotesk (une seule famille, graisses 400 à 800, latin étendu), chargée par
`next/font` dans le seul layout `(site)`.

## Règles

- Classes `s-*` et variables `--s-*` définies dans `src/app/(site)/site.css`, limitées à `.site-root`,
  placées dans les couches `base` et `components` ; les utilitaires Tailwind restent prioritaires.
- `globals.css`, le layout racine et la configuration Tailwind ne sont pas modifiés.
- Pas de cartes en série : listes à filets, grilles à bordures de 1 px, numérotation réservée aux vraies séquences (étapes).
- Rayons : 6 px (contrôles), 10 px (panneaux). Une seule ombre, pour les panneaux posés sur le bandeau.
- Mouvement : transitions de couleur au survol uniquement ; `prefers-reduced-motion` respecté.
- Focus visible : contour jaune de 3 px ; cibles tactiles d'au moins 44 px.

## Photographies

Photos par défaut dans `public/images/site/` (provenance et licences : `CREDITS.md`), affichées seulement si
aucune image n'est renseignée dans l'administration. Les licences CC BY / CC BY-SA sont créditées à l'écran.

## Contenus administrables : points d'attention

- Les champs « mascotte » des blocs (`showMascot`, `bubbleTitle`, `bubbleText`) et le paramètre
  `showMascotLogo` restent enregistrés mais ne sont plus affichés.
- L'ordre des sections de l'accueil se règle dans l'administration (Pages > Accueil).
- Le logo : si une image est fournie dans les paramètres, elle remplace le pictogramme par défaut.
