# Migrations historiques (avril à décembre 2026)

Ces 163 fichiers sont l'histoire du projet. **Ils ne sont plus rejoués.**

Deux raisons, mesurées le 10/12/2026 :

1. Ils ne reconstruisent pas la base. La fondation vient de `../schema.sql`,
   collé à la main dans l'éditeur SQL en avril et jamais entré dans la chaîne.
   Une base vierge échoue dès le premier fichier, sur un `ALTER TABLE clients`
   visant une table qui n'existe pas.
2. Le CLI Supabase ignore en silence les 57 dont le nombre est suivi d'une
   lettre (`20261210a_...`), le timestamp devant être purement numérique.

Le point de départ est désormais `../migrations/20260101000000_baseline.sql`,
extrait de la production, qui rejoue proprement. Les nouvelles migrations se
posent par-dessus, nommées `AAAAMMJJHHMMSS_sujet.sql`.

On garde ces fichiers pour lire l'intention derrière une table ou une policy.
