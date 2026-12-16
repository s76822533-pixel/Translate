# Scan Translate

Lecteur de scans (manga, manhwa, manhua) qui lit le texte des bulles (OCR dans le navigateur avec Tesseract.js) et affiche la traduction par-dessus l'image.

## Structure

- `index.html` : l'application (OCR, regroupement des bulles, affichage).
- `api/page.js` : récupère la page du chapitre et en extrait les images.
- `api/img.js` : relaie les images (évite les blocages de hotlink et permet l'OCR).
- `api/tr.js` : traduction (Google Translate, repli sur MyMemory).
- `api/_lib.js` : user-agent et `safeFetch` (bloque les adresses privées et internes).

## Déploiement

Projet Vercel `scan-translate`, sans build : `index.html` est servi tel quel et `api/*.js` devient des fonctions Node.

Lien direct vers un chapitre : `/?u=<lien du chapitre>`.
