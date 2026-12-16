# Prompts Higgsfield — Session 3 (`/live` & récap mobile)

Contraintes communes à tous les clips :
- **Zéro texte, zéro lettre, zéro chiffre, zéro logo écrit** dans la vidéo (les noms et scores sont rendus en GSAP au-dessus).
- **Palette Coinch'Eirb** : fond brun-noir très chaud `#161210` / `#221B17`, lumière ambre doré `#E8A628`, touches terre cuite `#A64622`.
- **Interdits stricts** : aucun néon, aucun violet/magenta/cyan, aucune étincelle de casino cheap, aucun mouvement de caméra brusque.
- **Rythme** : caméra lente, atmosphère feutrée de club de cartes étudiant, lisible en arrière-plan sur vidéoprojecteur 1920×1080.
- **Poids cible après compression `ffmpeg`** : `< 3 Mo` pour les 5 clips 16:9, `< 1,5 Mo` pour le clip 9:16.

---

## Clips 16:9 pour `/live` (1080p, 5–8 s)

### 1. `verdict` — M1 Verdict des poules
- **Fichiers cibles** : `public/live/clips/verdict.webm`, `verdict.mp4`, `verdict-poster.jpg`
- **Format** : 16:9 · 6 s · ralenti doux
- **Prompt Higgsfield** :
  > Cinematic slow-motion top-down shot of two hands gently sweeping classic French playing cards off a deep espresso-brown felt card table (#161210). Warm overhead tungsten lamp casting soft golden amber light (#E8A628) and subtle terracotta reflections (#A64622) across the dark wood border. Shallow depth of field, fine film grain, calm slow camera drift, cozy dark card club atmosphere. No text, no letters, no numbers, no neon, no purple.

### 2. `repechage` — M2 Repêchage (meilleurs 3es/4es)
- **Fichiers cibles** : `public/live/clips/repechage.webm`, `repechage.mp4`, `repechage-poster.jpg`
- **Format** : 16:9 · 6 s · boucle douce
- **Prompt Higgsfield** :
  > Slow lateral tracking shot along a neat row of face-down playing cards resting on dark aged walnut wood (#161210). Warm amber rim lighting (#E8A628) skimming the gilded edges of the cards, soft terracotta shadows (#A64622) in the background, subtle dust motes floating in a warm beam of light. Very smooth slow camera glide, high contrast dark background suitable for UI overlay. No text, no symbols, no letters, no neon, no purple.

### 3. `demies` — M4 Demi-finales
- **Fichiers cibles** : `public/live/clips/demies.webm`, `demies.mp4`, `demies-poster.jpg`
- **Format** : 16:9 · 6 s · gros plan lent
- **Prompt Higgsfield** :
  > Intimate cinematic close-up of four classic playing cards placed deliberately one by one onto a dark espresso walnut table (#161210), back-lit by a warm golden amber desk lamp (#E8A628) with rich terracotta wood tones (#A64622). Very shallow depth of field, slow subtle push-in, calm tense atmosphere, realistic paper texture and matte shadows. No text, no words, no numbers, no neon, no purple.

### 4. `finale` — M5 Finale
- **Fichiers cibles** : `public/live/clips/finale.webm`, `finale.mp4`, `finale-poster.jpg`
- **Format** : 16:9 · 8 s · push-in lent
- **Prompt Higgsfield** :
  > Slow cinematic push-in toward a brushed brass and dark gold trophy cup resting on a dark walnut card table (#161210) beside a neat stack of face-down playing cards. A single warm amber spotlight (#E8A628) cuts through the dim room, illuminating tiny dust particles drifting lazily in the air, subtle terracotta ambient glow (#A64622) along the background. Calm, prestigious, understated mood. No text, no engravings, no letters, no neon, no purple.

### 5. `ambient-loop` — Boucle de fond `/live`
- **Fichiers cibles** : `public/live/clips/ambient-loop.webm`, `ambient-loop.mp4`, `ambient-loop-poster.jpg`
- **Format** : 16:9 · 8 s · boucle sans couture (seamless loop)
- **Prompt Higgsfield** :
  > Seamless slow-motion abstract background loop on a very dark warm charcoal-brown surface (#161210). Minimalist geometric silhouettes of classic card suits and a subtle stylized bee wing pattern drifting very slowly in soft focus, illuminated by gentle warm amber (#E8A628) and muted terracotta (#A64622) caustic light waves. Ultra-calm, low visual noise, dark edges for high text legibility. No text, no letters, no neon, no purple.

---

## Clip 9:16 pour le récap mobile (story Champions)

### 6. `story-champions` — M6 Fond story Champions
- **Fichiers cibles** : `public/live/clips/story-champions.webm`, `story-champions.mp4`, `story-champions-poster.jpg`
- **Format** : 9:16 vertical · 6 s · boucle douce · `< 1,5 Mo`
- **Prompt Higgsfield** :
  > Vertical 9:16 slow-motion background loop for mobile screen. Soft out-of-focus golden amber bokeh lights (#E8A628) and warm terracotta glints (#A64622) rising gently over a deep dark espresso background (#161210), with subtle drifting dark gold paper confetti flecks catching the light. Calm celebratory elegance, dark center area for clear foreground typography. No text, no letters, no logos, no neon, no purple.

---

## Pipeline `ffmpeg` (à lancer après téléchargement des 6 clips)

Pré-requis : `brew install ffmpeg`

```bash
# Exemple pour un clip 16:9 (< 3 Mo) :
ffmpeg -i input.mp4 -an -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080" -c:v libvpx-vp9 -b:v 2200k -maxrate 2800k -bufsize 4400k -crf 32 -row-mt 1 public/live/clips/<id>.webm
ffmpeg -i input.mp4 -an -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080" -c:v libx264 -preset slow -crf 24 -maxrate 2800k -bufsize 4400k -movflags +faststart -pix_fmt yuv420p public/live/clips/<id>.mp4
ffmpeg -i input.mp4 -ss 00:00:00.5 -vframes 1 -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080" -q:v 4 public/live/clips/<id>-poster.jpg

# Pour story-champions 9:16 (< 1,5 Mo) :
ffmpeg -i input.mp4 -an -vf "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280" -c:v libvpx-vp9 -b:v 1100k -maxrate 1400k -bufsize 2200k -crf 34 -row-mt 1 public/live/clips/story-champions.webm
ffmpeg -i input.mp4 -an -vf "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280" -c:v libx264 -preset slow -crf 26 -maxrate 1400k -bufsize 2200k -movflags +faststart -pix_fmt yuv420p public/live/clips/story-champions.mp4
ffmpeg -i input.mp4 -ss 00:00:00.5 -vframes 1 -vf "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280" -q:v 4 public/live/clips/story-champions-poster.jpg
```

Une fois les fichiers placés dans `public/live/clips/`, passer `available: true` sur chaque clip concerné dans `src/components/live/moments/moment-clips.ts`.
