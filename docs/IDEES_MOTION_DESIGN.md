# Motion design pour `/live` : idées et méthode

## 1. Ce que j'ai vu dans le code (pourquoi ça fait un peu daté)

| Constat | Fichier | Effet à l'écran |
|---|---|---|
| Rotation fixe de 16 s entre slides, toujours la même transition d'entrée | [LiveProjectorApp.tsx](file:///Users/gast/Projets/coincheirb/src/components/live/LiveProjectorApp.tsx) | Ça défile comme un diaporama, il n'y a pas de vrais « moments » |
| Le « moteur GSAP » est fait maison avec la Web Animations API. **GSAP n'est pas installé** | [gsap-engine.ts](file:///Users/gast/Projets/coincheirb/src/components/live/gsap-engine.ts) | Pas de Flip, de MotionPath ni de SplitText, donc pas de déplacement d'éléments d'une vue à l'autre |
| L'arbre est un affichage statique en colonnes | [BracketView.tsx](file:///Users/gast/Projets/coincheirb/src/components/live/BracketView.tsx) | Le gagnant n'« avance » pas, on voit juste une case changer |
| La vue des meilleurs 4es affiche le résultat d'un coup | [BestFourthsView.tsx](file:///Users/gast/Projets/coincheirb/src/components/live/BestFourthsView.tsx) | Aucune tension, alors que c'est le moment le plus attendu de la soirée |

> [!NOTE]
> Selon le nombre d'équipes, le repêchage concerne les meilleurs 3es ou les meilleurs 4es (pour 20 équipes c'est le meilleur 4e). La vue doit s'appeler « Repêchage » et rester générique.

## 2. Principe : deux couches superposées

```mermaid
flowchart TD
  E["Changement d'état du tournoi (Supabase realtime)"] --> D["MomentDirector : file d'attente prioritaire"]
  D --> A["Couche A : clip vidéo Higgsfield (fond, 3 à 8 s, sans texte)"]
  D --> B["Couche B : vraies données animées en GSAP (noms, scores, arbre)"]
  A --> S["Écran /live"]
  B --> S
  D -->|"fin du moment"| R["Retour à la rotation normale"]
```

- **Higgsfield = ambiance pré-rendue** : stingers, boucles de fond, intros de phase. L'IA écrit mal le texte et les noms d'équipes changent à chaque soirée, donc **aucun texte ni score dans les vidéos**.
- **Code = données réelles** : noms, points, qualifiés, arbre. On utilise le vrai GSAP (gratuit, plugins compris : Flip, MotionPath, SplitText, DrawSVG).
- **Déclenchement mixte** : automatique quand l'état change, avec un bouton admin « Lancer le verdict » / « Rejouer » pour caler l'animation sur l'annonce au micro.

## 3. Les 5 moments forts

### M1. Fin des poules : « Le verdict » (~25 s)
1. Clip Higgsfield : des cartes balayées d'un tapis de jeu sous une lumière ambrée.
2. Les 5 poules arrivent en cascade, une colonne après l'autre.
3. Ligne par ligne, les qualifiés passent au vert `#2D7D4E` avec un petit coup de tampon et les éliminés s'estompent en gris.
4. Le compteur « 16 qualifiés » monte en `tabular-nums`.

### M2. Repêchage des meilleurs 3es/4es : suspense (~20 s)
1. Une carte face cachée par poule, alignées comme une main de coinche.
2. Roulement de tambour (le [sound-engine.ts](file:///Users/gast/Projets/coincheirb/src/components/live/sound-engine.ts) existe déjà).
3. Les cartes se retournent **du plus petit au plus grand total de points**, et chaque carte retournée vire au rouge.
4. La dernière carte se retourne avec un liseré ambre `#E8A628` : c'est l'équipe repêchée.
5. En cas d'égalité, un bandeau « Départagé : poule la plus forte » avec les deux totaux.

### M3. L'arbre vivant, en temps réel
- **Génération** : les noms partent d'un paquet au centre et sont « distribués » vers leur case (GSAP Flip), puis les traits se dessinent (DrawSVG).
- **Pendant les matchs** : une barre de progression sous chaque duel avance vers le score cible (500/600/700/1000).
- **Fin d'un match** : la carte du gagnant suit le trait jusqu'au tour suivant (MotionPath) et le perdant passe en sourdine.
- **Balle de match** : quand une équipe dépasse 90 % du score cible, sa case pulse lentement en ambre.

### M4. Demi-finales (~15 s)
1. Clip Higgsfield : gros plan cinématique sur 4 as posés sur du bois sombre.
2. Écran partagé, duel par duel : « Équipe A — VS — Équipe B », avec le parcours de chacune (rang en poule, points cumulés, tours passés).
3. Zoom caméra sur la colonne demi-finales de l'arbre, puis retour à la rotation.

### M5. Finale et champion
- Intro identique à M4 mais avec un seul duel et « 1000 pts ».
- À la victoire : photo des gagnants (`winnerPhotoUrl` existe déjà), pluie d'enseignes de cartes SVG aux couleurs de la palette à la place de confettis, puis enchaînement automatique sur les stats de la soirée.

### M6. Sur tous les téléphones : le « Récap de la soirée » (format story)
Il se déclenche au coup de sifflet final, sur les 5 onglets en même temps, via le temps réel. C'est un plein écran vertical à la manière d'une story Instagram : on tape pour passer à la suite et on balaie vers le bas pour fermer.

| Story | Contenu | Animation |
|---|---|---|
| 1. Champions | Nom de l'équipe, les deux vainqueurs, photo | Les deux prénoms arrivent de chaque côté et se rejoignent au centre, puis les enseignes de cartes tombent |
| 2. Finalistes | Les deux équipes de la finale et le score final (sur 1000) | Les deux scores défilent jusqu'à leur valeur finale, et le vainqueur s'allume en ambre |
| 3. L'arbre | Arbre complet, adapté à 375 px | Pas d'arbre de 16 équipes rétréci : on remonte **le parcours du champion** tour par tour, puis on dézoome sur l'arbre en version compacte |
| 4. Classement général | Top 10 annuel mis à jour | Les lignes se réordonnent avec GSAP Flip, et des flèches ↑ ↓ indiquent le nombre de places gagnées ou perdues |
| 5. Ton parcours | Si on est entré avec un code d'équipe : rang du soir, points, place au classement annuel | Les chiffres défilent un par un |
| 6. Partager | Export PNG de la story « Champions » ou « Ton parcours » | Aucune |

Points techniques à prévoir :
- **Charge** : 100 téléphones reçoivent l'événement en même temps. Le message temps réel ne transporte qu'un signal « tournoi terminé », et le récap est servi en **JSON mis en cache** (une seule requête calculée côté serveur), pas 100 requêtes Supabase.
- **Classement avant / après** : il faut une **photo du classement annuel avant la soirée** pour calculer les ↑ ↓. Une table ou une colonne en plus est à prévoir.
- **Rattrapage** : bouton « Revoir le récap » sur Classement, pour ceux qui ont fermé trop vite ou qui arrivent plus tard.
- **Mobile** : thème clair par défaut, `prefers-reduced-motion` respecté (fondus simples), aucune vidéo lourde. Un clip Higgsfield vertical 9:16 de moins de 1,5 Mo est possible seulement en fond de la story Champions.

## 4. Clips à générer avec Higgsfield (proposition)

Contraintes communes : 16:9, 1080p, 5 à 8 s, **aucun texte**, palette `#161210` / ambre `#E8A628` / terre cuite `#A64622`, pas de néon ni de violet, caméra lente.

| # | Usage | Idée de prompt |
|---|---|---|
| 1 | M1 verdict | Mains qui balaient des cartes à jouer d'un tapis feutré sombre, lumière de lampe ambrée, ralenti |
| 2 | M2 repêchage | Une rangée de cartes face cachée sur du bois, travelling latéral lent, ombres chaudes |
| 3 | M4 demies | Quatre as posés un par un sur une table en noyer, gros plan, faible profondeur de champ |
| 4 | M5 finale | Trophée doré sur une table de jeu, poussière dans un rayon de lumière chaude, push-in lent |
| 5 | Boucle de fond | Abeille stylisée et enseignes de cartes en mouvement très lent, fond brun très sombre (boucle parfaite) |

Intégration : `<video muted autoplay playsinline>` en WebM et MP4, moins de 3 Mo par clip, préchargés dès l'ouverture de `/live`, avec un fond uni de secours si la vidéo ne charge pas.

## 5. Plan de mise en œuvre

1. `npm i gsap @gsap/react`, puis remplacer progressivement le moteur maison.
2. Créer un `MomentDirector` : file prioritaire `moment > pop-up > rotation`.
3. M2 (repêchage) puis M3 (arbre vivant) : c'est là que le gain est le plus visible.
4. M1, M4 et M5 en réutilisant les mêmes briques.
5. M6 « Récap » mobile : photo du classement avant la soirée, endpoint JSON en cache, puis les stories.
6. Boutons admin « Lancer / Rejouer le moment ».
7. Test sur le vrai vidéoprojecteur en 1920×1080 (contraste sur fond sombre, lisibilité à 10 m).

## 6. Au-delà du grand écran (modernisation rapide)
- Transitions entre pages mobiles avec l'API View Transitions (native dans Next 15 / Chrome).
- Retour visuel immédiat à la saisie d'une donne (le score « tombe » dans le total).
- Écran d'attente entre deux matchs sur « Ma table » : prochain adversaire, numéro de table, position dans l'arbre.

## 7. Boîte à idées (à trier)

### [PRIORITÉ · À BRAINSTORMER] Système d'Elo façon Échecs + classement mensuel (contexte bar)
- **Objectif** : éviter qu'un nouveau joueur ou un absent soit dégoûté par un écart irrattrapable sur l'année, tout en gardant un système motivant et adapté à l'ambiance **bar étudiant**.
- **Points à brainstormer avant d'implémenter** :
  - **Parties au bar vs tournois officiels** : est-ce que les parties libres au bar comptent dans l'Elo (avec un poids/facteur $K$ plus faible, ou uniquement les tournois, ou deux classements séparés) ? Comment éviter le farming/triche entre potes au bar ?
  - **Reset mensuel vs Elo continu** : reset mensuel complet (Ligue du mois + couronnes) combiné à un Elo continu sur l'année, ou soft reset mensuel, ou uniquement mensuel ?
  - **Coinche 2v2 avec partenaires changeants** : calcul d'Elo individuel basé sur la moyenne Elo des deux équipes, départ à `1000` (ou `1200`), seuils de rangs.
  - **Attribution des couronnes** : lien entre le classement mensuel et les couronnes « N°1 du mois » / « Podium du mois ».

### Podium cliquable sur la page Classement
- Le podium (1er / 2e / 3e) est affiché en haut de la page. Quand on tape une marche, la liste en dessous se réorganise avec GSAP Flip : on fait défiler jusqu'à l'équipe et elle est mise en avant (parcours, points, badges).
- Variante : taper le podium bascule entre le classement « Ce soir » et le classement « Année ». Les lignes glissent jusqu'à leur nouvelle place.
- **À confirmer avec Gaston** : quelle variante il voulait dire.

### Photo et badge de présence
- Les joueurs présents à la soirée (équipe qui a fait son check-in) peuvent ajouter une photo, depuis Mon équipe ou dans la story 5 du récap.
- Badges vectoriels SVG aux couleurs de la palette (sans emoji) : « Présent · 15/12 », « Champion », « Finaliste », « Capot réussi », « Générale réussie », « Fidèle (5 soirées) ».
- **Badges d'ancienneté par édition** : « Coinch'Eirb 2025 », « Coinch'Eirb 2026 », « Ancien du BAR (2+ saisons) » pour marquer la présence historique d'un joueur d'une année scolaire à l'autre.
- Les badges alimentent le profil et le classement annuel (comptes optionnels).
- **Sécurité et RGPD** : consentement explicite pour l'affichage public, vérification du vrai type MIME et du poids, image recompressée côté serveur, **validation par l'admin avant tout affichage** sur `/live` ou au classement, suppression à la demande. Les photos restent dans le Storage Supabase avec RLS.

### Couronnes persistantes (façon Fortnite) & réinitialisation mensuelle
- À la réinitialisation du classement (nouveau tournoi ou nouveau mois), les vainqueurs conservent une **couronne SVG** affichée sur leur nom/carte (classement, profil Mon équipe, et éventuellement `/live`) :
  - **Petite couronne « Tenants du titre »** : portée par les **2 vainqueurs du tournoi précédent** jusqu'à la soirée suivante.
  - **Couronne « Podium du mois »** (design distinct) : portée par les joueurs du **podium du mois précédent (2e et 3e)** après réinitialisation mensuelle.
  - **Grande couronne « N°1 du mois »** (version dorée supérieure) : réservée au **1er du mois précédent**.
- Se cumule avec les autres badges SVG (Présent, Champion, Finaliste, Capot réussi, Générale réussie, Fidèle…), attribués automatiquement côté serveur à la clôture d'un tournoi ou lors du snapshot de fin de mois.

## 8. Ordre des sessions conseillé

| Session | Contenu | Sélecteur |
|---|---|---|
| 1 | Installer GSAP, créer le `MomentDirector`, faire M2 (repêchage) | Orchestrator Neon + Hydrogen |
| 2 | M3 : arbre vivant en temps réel | Orchestrator Neon + Hydrogen |
| 3 | Générer les clips Higgsfield et les intégrer | Hydrogen |
| 4 | M1 (verdict), M4 (demies), M5 (finale), boutons admin | Orchestrator Neon + Hydrogen |
| 5 | M6 : récap mobile, podium cliquable, photos et badges | Orchestrator Neon + Hydrogen (Carbon seulement pour la RLS des photos si besoin) |
