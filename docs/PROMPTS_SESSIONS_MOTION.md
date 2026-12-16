# Prompts des sessions motion design

Une session = une nouvelle conversation. Choisis le modèle dans le sélecteur **avant** de coller le prompt.
Valide visuellement à la fin de chaque session avant de passer à la suivante.

| Session | Contenu | Sélecteur |
|---|---|---|
| 1 | GSAP + MomentDirector + M2 Repêchage | Orchestrator Neon + Hydrogen |
| 2 | M3 Arbre vivant temps réel | Orchestrator Neon + Hydrogen |
| 3 | Clips Higgsfield + intégration vidéo | Hydrogen |
| 4 | M1 Verdict, M4 Demies, M5 Finale, boutons admin | Orchestrator Neon + Hydrogen |
| 5a | M6 Récap mobile (stories) | Orchestrator Neon + Hydrogen |
| 5b | Podium cliquable + photos et badges | Orchestrator Neon + Hydrogen (Carbon seulement si la RLS du Storage bloque) |
| 6 | Audit final des animations (projecteur + 375 px) | Hydrogen |

> Si une session se termine sur un bug temps réel incompréhensible (désynchronisation, double déclenchement), ouvre une session ciblée en **Argon** avec juste le symptôme et les fichiers concernés.

---

## Session 1 : GSAP, MomentDirector, Repêchage
**Sélecteur : Orchestrator Neon + Hydrogen**

```
Session 1 motion design /live.
Lis uniquement docs/IDEES_MOTION_DESIGN.md (sections 2, 3-M2 et 8) et le skill
.agent/skills/model-routing/SKILL.md, puis les fichiers de src/components/live
strictement nécessaires.

Objectif :
1. Installer gsap + @gsap/react (Flip, MotionPath, SplitText) sans casser
   gsap-engine.ts (migration progressive).
2. Créer un MomentDirector : file prioritaire moment > pop-up > rotation,
   déclenché par changement d'état du tournoi + déclenchement manuel admin
   (prévoir l'API, les boutons viendront en session 4).
3. Coder le moment M2 "Repêchage" : cartes face cachée, roulement de tambour
   via sound-engine.ts, révélation du plus petit au plus grand total, dernière
   carte en ambre #E8A628, bandeau de départage "poule la plus forte".
   Générique 3es ou 4es selon le nombre d'équipes.

Respecte GEMINI.md (palette, zéro ternaire, TypeScript strict, commentaires
courts). Testable avec demo-data.ts. Lance typecheck + tests.
Arrête-toi après M2 pour validation visuelle.
```

---

## Session 2 : Arbre vivant
**Sélecteur : Orchestrator Neon + Hydrogen**

```
Session 2 motion design /live : moment M3 "Arbre vivant".
Lis docs/IDEES_MOTION_DESIGN.md (section 3-M3), le skill model-routing, puis
BracketView.tsx, le MomentDirector créé en session 1 et live-data-source.ts.

Objectif :
1. Génération de l'arbre : les noms partent d'un paquet au centre et sont
   distribués dans leurs cases (GSAP Flip), puis les traits se dessinent.
2. Pendant les matchs : barre de progression par duel vers le score cible
   (500 / 600 / 700 / 1000), mise à jour en temps réel.
3. Fin de match : la carte du gagnant suit le trait jusqu'au tour suivant
   (MotionPath), le perdant passe en sourdine.
4. Balle de match : pulsation ambre lente au-delà de 90 % du score cible.

Lisible à 10 m en 1920x1080 sur fond #161210. Pas de saccade si plusieurs
matchs finissent en même temps (passer par la file du MomentDirector).
Testable avec demo-data.ts. Typecheck + tests, puis stop pour validation.
```

---

## Session 3 : Clips Higgsfield
**Sélecteur : Hydrogen**
Pré-requis : Higgsfield reconnecté dans le Plugins Manager.

```
Session 3 : clips vidéo Higgsfield pour /live et le récap mobile.
Lis docs/IDEES_MOTION_DESIGN.md (section 4) et le skill model-routing (section 4).

1. Rédige les 5 prompts 16:9 (verdict, repêchage, demies, finale, boucle de fond)
   + 1 prompt 9:16 (fond de la story Champions). Aucun texte dans les vidéos,
   palette #161210 / #E8A628 / #A64622, ni néon ni violet, caméra lente.
2. Estime le coût total et attends mon accord avant de générer.
3. Génère en batch, montre-moi les résultats, je choisis.
4. Télécharge les clips retenus dans public/live/clips/, compresse en WebM + MP4
   (< 3 Mo, < 1,5 Mo pour le 9:16) avec ffmpeg, image poster pour chacun.
5. Crée un composant MomentVideo (muted, autoplay, playsinline, préchargement,
   fond uni de secours) et branche-le sur le moment Repêchage pour tester.
Stop pour validation.
```

---

## Session 4 : Verdict, Demies, Finale, boutons admin
**Sélecteur : Orchestrator Neon + Hydrogen**

```
Session 4 motion design /live : moments M1, M4, M5 + pilotage admin.
Lis docs/IDEES_MOTION_DESIGN.md (sections 3-M1, M4, M5), le skill model-routing,
le MomentDirector, MomentVideo et les vues live concernées.

1. M1 "Verdict des poules" : clip d'intro, poules en cascade, qualifiés en vert
   #2D7D4E avec effet tampon, éliminés estompés, compteur de qualifiés.
2. M4 "Demi-finales" : clip d'intro, écran partagé duel par duel avec parcours
   (rang en poule, points, tours passés), zoom sur la colonne demies de l'arbre.
3. M5 "Finale" : même intro avec un seul duel en 1000 pts ; à la victoire photo
   des gagnants (winnerPhotoUrl), pluie d'enseignes SVG, puis stats de soirée.
4. Dashboard /admin : boutons "Lancer" et "Rejouer" pour chaque moment, avec
   vérification du rôle admin côté serveur et diffusion en temps réel vers /live.
Typecheck + tests, stop pour validation sur le vrai vidéoprojecteur.
```

---

## Session 5a : Récap mobile
**Sélecteur : Orchestrator Neon + Hydrogen**

```
Session 5a : moment M6 "Récap de la soirée" sur mobile.
Lis docs/IDEES_MOTION_DESIGN.md (section 3-M6), le skill model-routing, puis
seulement les fichiers de classement, de layout mobile et de schéma Supabase utiles.

1. Migration Supabase : photo du classement annuel avant la soirée (pour les
   flèches ↑ ↓), avec RLS testée.
2. Endpoint serveur qui calcule le récap une seule fois et le sert en JSON mis
   en cache (100 téléphones en même temps) ; le message temps réel ne
   transporte qu'un signal "tournoi terminé".
3. Stories plein écran (tap = suivant, glisser vers le bas = fermer) :
   Champions, Finalistes, Parcours du champion puis arbre compact, Classement
   annuel animé (GSAP Flip + ↑ ↓), Ton parcours (si code d'équipe), Partager (PNG).
4. Bouton "Revoir le récap" sur la page Classement.
Thème clair par défaut, prefers-reduced-motion respecté, test à 375 px.
Typecheck + tests, stop pour validation.
```

---

## Session 5b : Podium cliquable, photos et badges
**Sélecteur : Orchestrator Neon + Hydrogen** (Carbon seulement si la RLS du Storage bloque)

```
Session 5b : podium cliquable + photos et badges de présence.
Lis docs/IDEES_MOTION_DESIGN.md (section 7), le skill model-routing, puis
seulement les fichiers Classement, Mon équipe, admin et schéma utiles.

Avant de coder, demande-moi quelle variante de podium je veux
(mise en avant de l'équipe OU bascule soirée/année).

1. Podium cliquable avec réorganisation GSAP Flip de la liste.
2. Photo de présence : réservée aux équipes qui ont fait leur check-in ;
   consentement explicite, vrai type MIME et poids vérifiés côté serveur,
   recompression, Storage Supabase avec RLS, file de validation admin avant
   tout affichage, suppression à la demande.
3. Badges SVG (pas d'emoji) : Présent + date, Champion, Finaliste,
   Capot réussi, Générale réussie, Fidèle (5 soirées), et badges d'ancienneté
   par édition (« Coinch'Eirb 2025 », « Coinch'Eirb 2026 », « Ancien 2+ saisons »).
   Attribution automatique côté serveur, affichage sur Mon équipe et au
   classement annuel.
Test à 375 px, typecheck + tests, stop pour validation.
```

---

## Session 6 : Audit final des animations
**Sélecteur : Hydrogen**

```
Session 6 : audit des animations motion design.
Lis docs/IDEES_MOTION_DESIGN.md (section 8) et le skill model-routing.
Vérifie sans réécrire : enchaînement des moments sans chevauchement, retour
correct à la rotation, chargement des clips et fond de secours, performances
(propriétés composites uniquement, pas de chute d'images), lisibilité en
1920x1080, récap mobile à 375 px, prefers-reduced-motion, sécurité des boutons
admin et des uploads. Donne-moi une liste courte de corrections classées par
priorité, puis corrige seulement ce que je valide.
```
