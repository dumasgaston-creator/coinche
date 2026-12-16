---
name: model-routing
description: Choisit automatiquement quel modèle travaille sur quelle tâche du projet Coinch'Eirb (code, animations GSAP, vidéos Higgsfield, recherche), délègue aux sous-agents avec le bon modèle et indique quand changer le modèle principal dans le sélecteur (Gemini 4 Hydrogen, Neon, Carbon, Argon ou Orchestrator).
---

# Skill : routage des modèles Coinch'Eirb

But : protéger le quota hebdo en envoyant chaque tâche au modèle le moins cher capable de la faire correctement. Tu prends la décision toi-même, sans demander, et tu l'annonces en une ligne (`-> Hydrogen : retouche CSS`).

## 1. Les modèles du sélecteur (Gemini 4)

| Modèle | Rôle | Coût quota |
|---|---|---|
| **Hydrogen** | Rapide, tâches bien définies | Faible |
| **Neon** | Intermédiaire : code multi-fichiers, agentique, bon rapport qualité/tokens | Moyen |
| **Carbon** | Le plus lourd : architecture, longues tâches, revues de sécurité | Élevé |
| **Argon** | Raisonnement pointu : bugs intermittents, temps réel, concurrence | Élevé |
| **Orchestrator Neon + Hydrogen** | Neon planifie et relit, Hydrogen exécute | Moyen, **mode par défaut conseillé** |

> Le modèle principal ne peut être changé **que par l'utilisateur** dans le sélecteur. Toi, tu changes de modèle en déléguant aux sous-agents.

## 2. Grille de décision

| Tâche | Modèle principal conseillé | Sous-agent (`invoke_subagent`) |
|---|---|---|
| Lister, lire, chercher dans le code, inventaires | aucun changement | `research` + `flash_lite` |
| CSS, textes, métadonnées SEO, petites corrections | Hydrogen | `self` + `flash` |
| Composants, pages, formulaires, stories mobiles du récap | Neon (ou Orchestrator) | `self` + `flash` pour les morceaux isolés |
| Animations GSAP du grand écran (moments, arbre vivant, repêchage) | Neon, Carbon seulement pour poser le `MomentDirector` | `self` + `inherit` |
| Schéma Supabase, RLS, sécurité, architecture | Carbon, en session courte | `self` + `pro` |
| Bug temps réel ou intermittent, désynchronisation | Argon | `self` + `pro` |
| Prompts et génération de vidéos Higgsfield | Hydrogen ou Neon (c'est Higgsfield qui calcule) | `self` + `flash` |
| Images ou visuels fixes | aucun changement | `image-generator` |

Règles :
- Commence toujours par le plus léger. Tu ne montes d'un cran qu'après un échec réel (tests rouges, rendu faux).
- Tâches indépendantes -> plusieurs sous-agents en parallèle, chacun avec le modèle de la grille.
- Si un sous-agent bute sur un quota -> relance-le sur un modèle plus léger plutôt que de le tuer.
- Quota hebdo bas (moins de 50 %) -> Carbon et Argon interdits sauf blocage, Orchestrator Neon + Hydrogen par défaut.

## 3. Quand le modèle principal doit changer

À la fin de chaque étape validée, termine par un bloc court :

```
Prochaine étape : <tâche>
Sélecteur : <Hydrogen | Neon | Carbon | Argon | Orchestrator Neon + Hydrogen>
Nouvelle conversation : oui
```

Changer de modèle en cours de conversation est possible si l'utilisateur le veut : tu continues simplement avec le nouveau modèle, mais tu rappelles qu'une nouvelle session coûte moins cher.

## 4. Vidéos Higgsfield (motion design)

- Avant toute génération : `estimate_video_cost` ou `estimate_image_cost`, puis tu annonces le coût et tu attends l'accord.
- Modèle vidéo : `model: "auto"` par défaut. Tu n'en choisis un autre (via `models_explore`, `action: "list"`) que si son usage colle au besoin (boucle parfaite, 9:16 mobile, ralenti cinématique).
- Plusieurs clips -> `generate_video_batch`, puis `jobs_wait`.
- Contraintes fixes : aucun texte dans la vidéo, palette Coinch'Eirb (`#161210`, `#E8A628`, `#A64622`), ni néon ni violet, 16:9 pour `/live`, 9:16 pour le mobile, moins de 3 Mo (1,5 Mo sur mobile).
- Si Higgsfield renvoie une erreur d'authentification -> tu t'arrêtes et tu demandes de reconnecter le plugin dans le Plugins Manager.
