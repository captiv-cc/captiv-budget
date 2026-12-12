-- ============================================================================
-- Jeu de données de test, BASE LOCALE UNIQUEMENT.
--
-- Joué automatiquement par `supabase start` et `supabase db reset`. Il ne part
-- jamais en production : la production n'est jamais atteinte par le CLI (voir
-- CLAUDE.md, « Base de données »).
--
-- Mot de passe des trois comptes : captiv-local-test
-- Ce sont des comptes jetables sur une base jetable. Aucun ne vaut ailleurs.
-- ============================================================================

-- Plusieurs triggers de la base appellent leurs fonctions sans qualifier le
-- schéma et sans SET search_path (ex. _plans_on_organisation_insert). En prod
-- ça passe par le chemin de recherche de la session ; ici il faut le poser.
SET search_path = public, extensions;

-- ── L'organisation ──────────────────────────────────────────────────────────
INSERT INTO public.organisations (id, legal_name, display_name, email, brand_color)
VALUES ('11111111-1111-1111-1111-111111111111',
        'CAPTIV TEST SARL', 'Captiv Test', 'contact@captiv.example', '#4d9fff')
ON CONFLICT (id) DO NOTHING;

-- ── Les comptes ─────────────────────────────────────────────────────────────
-- On insère directement dans auth.users : en local, GoTrue lit cette table.
DO $$
DECLARE
  r record;
  v_pwd text := crypt('captiv-local-test', gen_salt('bf'));
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('22222222-2222-2222-2222-222222222221'::uuid, 'admin@captiv.example',       'Alex Admin',      'admin'),
      ('22222222-2222-2222-2222-222222222222'::uuid, 'prod@captiv.example',        'Camille Prod',    'charge_prod'),
      ('22222222-2222-2222-2222-222222222223'::uuid, 'prestataire@captiv.example', 'Dominique Presta','prestataire')
    ) AS t(id, email, nom, role)
  LOOP
    -- GoTrue lit ces colonnes de jetons en texte non nullable : un NULL le fait
    -- echouer avec « Database error querying schema », message peu parlant.
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token,
      reauthentication_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
      r.email, v_pwd, now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', r.nom),
      '', '', '', '', '', '', '', ''
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO auth.identities (
      provider_id, user_id, identity_data, provider, last_sign_in_at,
      created_at, updated_at
    ) VALUES (
      r.id::text, r.id,
      jsonb_build_object('sub', r.id::text, 'email', r.email),
      'email', now(), now(), now()
    ) ON CONFLICT (provider, provider_id) DO NOTHING;

    INSERT INTO public.profiles (id, org_id, full_name, email, role, actif)
    VALUES (r.id, '11111111-1111-1111-1111-111111111111', r.nom, r.email, r.role, true)
    ON CONFLICT (id) DO UPDATE SET org_id = EXCLUDED.org_id, role = EXCLUDED.role;
  END LOOP;
END $$;

-- ── Un projet, pour que les écrans aient quelque chose à montrer ────────────
INSERT INTO public.projects (id, org_id, title, ref_projet, status, date_debut, date_fin, created_by)
VALUES ('33333333-3333-3333-3333-333333333333',
        '11111111-1111-1111-1111-111111111111',
        'Festival de test', 'TEST-001', 'en_cours',
        current_date, current_date + 30,
        '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- De quoi remplir les grilles denses.
--
-- Sans ces lignes, le devis, l'annuaire et le matériel s'affichent vides, et
-- on ne peut rien vérifier dessus : ni la tenue des colonnes en vue
-- téléphone, ni le plancher tactile, ni les totaux.
--
-- Les montants sont plausibles mais inventés, les personnes aussi.
-- ============================================================================

-- ── Le devis ────────────────────────────────────────────────────────────────
INSERT INTO public.devis_lots (id, project_id, title, sort_order)
VALUES ('44444444-0000-0000-0000-000000000001',
        '33333333-3333-3333-3333-333333333333', 'Principal', 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis (id, project_id, lot_id, version_number, title, status,
                          tva_rate, acompte_pct, marge_globale_pct, assurance_pct,
                          message_client, created_by)
VALUES ('44444444-0000-0000-0000-000000000010',
        '33333333-3333-3333-3333-333333333333',
        '44444444-0000-0000-0000-000000000001',
        1, 'Captation du festival, 3 jours', 'brouillon',
        20, 40, 12, 1.5,
        'Devis de démonstration, monté pour éprouver les écrans denses.',
        '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis_categories (id, devis_id, name, sort_order, dans_marge) VALUES
  ('44444444-0000-0000-0000-000000000101','44444444-0000-0000-0000-000000000010','Équipe technique',   0, true),
  ('44444444-0000-0000-0000-000000000102','44444444-0000-0000-0000-000000000010','Matériel image',     1, true),
  ('44444444-0000-0000-0000-000000000103','44444444-0000-0000-0000-000000000010','Son et lumière',     2, true),
  ('44444444-0000-0000-0000-000000000104','44444444-0000-0000-0000-000000000010','Post-production',    3, true),
  ('44444444-0000-0000-0000-000000000105','44444444-0000-0000-0000-000000000010','Frais de tournage',  4, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis_lines
  (devis_id, category_id, ref, produit, description, regime, use_line, quantite, unite, tarif_ht, cout_ht, nb, sort_order, is_crew)
VALUES
  -- Équipe technique
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000101','TEC-01','Réalisateur',           'Préparation, tournage, suivi montage','Intermittent Technicien', true,  5, 'jour', 650, 420, 1,  0, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000101','TEC-02','Chef opérateur',        'Trois jours de captation',            'Intermittent Technicien', true,  3, 'jour', 580, 390, 1,  1, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000101','TEC-03','Cadreur',               'Deux postes en simultané',            'Intermittent Technicien', true,  3, 'jour', 420, 290, 2,  2, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000101','TEC-04','Assistant caméra',      NULL,                                  'Intermittent Technicien', true,  3, 'jour', 320, 215, 1,  3, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000101','TEC-05','Ingénieur du son',      'Captation multipiste',                'Intermittent Technicien', true,  3, 'jour', 480, 320, 1,  4, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000101','TEC-06','Chargé de production',  'Coordination sur site',               'Interne',                 true,  6, 'jour', 390, 260, 1,  5, true),

  -- Matériel image
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000102','IMG-01','Sony FX6, corps',       'Avec cage et accessoires',            'Location matériel', true, 3, 'jour', 180, 95,  2,  6, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000102','IMG-02','Série optiques Sigma',  '18-35 et 50-100',                     'Location matériel', true, 3, 'jour', 140, 70,  1,  7, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000102','IMG-03','Trépied Sachtler',      NULL,                                  'Location matériel', true, 3, 'jour', 45,  22,  2,  8, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000102','IMG-04','Stabilisateur Ronin',   'Pour les plans d''ambiance',          'Location matériel', true, 2, 'jour', 95,  48,  1,  9, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000102','IMG-05','Cartes et stockage',    '4 To, sauvegarde double',             'Location matériel', true, 1, 'forfait', 320, 180, 1, 10, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000102','IMG-06','Moniteur de retour',    'Atomos Shogun',                       'Location matériel', true, 3, 'jour', 60,  30,  2, 11, false),

  -- Son et lumière
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000103','SON-01','Kit micros HF',         'Quatre émetteurs',                    'Location matériel', true, 3, 'jour', 110, 55,  1, 12, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000103','SON-02','Enregistreur Sound Devices', NULL,                             'Location matériel', true, 3, 'jour', 85,  42,  1, 13, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000103','SON-03','Perche et bonnette',    NULL,                                  'Location matériel', true, 3, 'jour', 25,  12,  1, 14, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000103','LUM-01','Kit LED Aputure',       'Deux 600d et un 300x',                'Location matériel', true, 3, 'jour', 190, 95,  1, 15, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000103','LUM-02','Pieds, drapeaux, gélatines', NULL,                             'Location matériel', true, 3, 'jour', 70,  35,  1, 16, false),

  -- Post-production
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000104','POS-01','Montage',               'Aftermovie 3 minutes et teaser',      'Intermittent Technicien', true, 8, 'jour', 450, 300, 1, 17, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000104','POS-02','Étalonnage',            'DaVinci Resolve',                     'Prestation facturée',     true, 2, 'jour', 520, 340, 1, 18, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000104','POS-03','Mixage son',            NULL,                                  'Prestation facturée',     true, 1, 'jour', 480, 310, 1, 19, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000104','POS-04','Habillage graphique',   'Générique et bandeaux',               'Prestation facturée',     true, 3, 'jour', 400, 260, 1, 20, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000104','POS-05','Droits musicaux',       'Deux titres, licence 3 ans',          'Frais divers',            true, 1, 'forfait', 850, 850, 1, 21, false),

  -- Frais de tournage
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000105','FRA-01','Transport équipe',      'Deux véhicules, 3 jours',             'Frais', true, 1, 'forfait', 480, 480, 1, 22, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000105','FRA-02','Hébergement',           '6 personnes, 3 nuits',                'Frais', true, 18, 'nuit',    95, 95,  1, 23, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000105','FRA-03','Repas',                 'Défraiement conventionnel',           'Frais', true, 54, 'repas',   22, 22,  1, 24, false),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000105','FRA-04','Carburant et péages',   NULL,                                  'Frais', true, 1, 'forfait', 260, 260, 1, 25, false)
ON CONFLICT DO NOTHING;

-- ── L'annuaire ──────────────────────────────────────────────────────────────
INSERT INTO public.contacts (org_id, nom, prenom, email, telephone, regime, specialite, tarif_jour_ref, ville, actif) VALUES
  ('11111111-1111-1111-1111-111111111111','Berger',   'Camille', 'camille.berger@example.test',  '06 12 34 56 78','Intermittent Technicien','Chef opérateur',      580, 'Paris',     true),
  ('11111111-1111-1111-1111-111111111111','Nguyen',   'Linh',    'linh.nguyen@example.test',     '06 23 45 67 89','Intermittent Technicien','Cadreur',             420, 'Lyon',      true),
  ('11111111-1111-1111-1111-111111111111','Dufour',   'Sacha',   'sacha.dufour@example.test',    '06 34 56 78 90','Intermittent Technicien','Ingénieur du son',    480, 'Nantes',    true),
  ('11111111-1111-1111-1111-111111111111','Moreau',   'Alix',    'alix.moreau@example.test',     '06 45 67 89 01','Intermittent Technicien','Monteur',             450, 'Paris',     true),
  ('11111111-1111-1111-1111-111111111111','Lemaire',  'Noa',     'noa.lemaire@example.test',     '06 56 78 90 12','Intermittent Technicien','Assistant caméra',    320, 'Bordeaux',  true),
  ('11111111-1111-1111-1111-111111111111','Fontaine', 'Charlie', 'charlie.fontaine@example.test','06 67 89 01 23','Intermittent Artiste',   'Musicien',            390, 'Marseille', true),
  ('11111111-1111-1111-1111-111111111111','Roussel',  'Maé',     'mae.roussel@example.test',     '06 78 90 12 34','Interne',                'Chargé de production',390, 'Paris',     true),
  ('11111111-1111-1111-1111-111111111111','Girard',   'Yann',    'yann.girard@example.test',     '06 89 01 23 45','Interne',                'Coordination',        360, 'Paris',     true),
  ('11111111-1111-1111-1111-111111111111','Perrin',   'Ines',    'ines.perrin@example.test',     '06 90 12 34 56','Externe',                'Étalonneuse',         520, 'Lille',     true),
  ('11111111-1111-1111-1111-111111111111','Bonnet',   'Théo',    'theo.bonnet@example.test',     '07 01 23 45 67','Externe',                'Mixage son',          480, 'Toulouse',  true),
  ('11111111-1111-1111-1111-111111111111','Leroy',    'Jade',    'jade.leroy@example.test',      '07 12 34 56 78','Technique',              'Régie générale',      410, 'Rennes',    true),
  ('11111111-1111-1111-1111-111111111111','Marchand', 'Elio',    'elio.marchand@example.test',   '07 23 45 67 89','Intermittent Technicien','Machiniste',          300, 'Strasbourg',false)
ON CONFLICT DO NOTHING;

-- ── Le matériel ─────────────────────────────────────────────────────────────
INSERT INTO public.matos_listes (id, project_id, titre, sort_order, created_by)
VALUES ('55555555-0000-0000-0000-000000000001',
        '33333333-3333-3333-3333-333333333333', 'Captation principale', 0,
        '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.matos_versions (id, project_id, matos_liste_id, numero, label, is_active, created_by)
VALUES ('55555555-0000-0000-0000-000000000010',
        '33333333-3333-3333-3333-333333333333',
        '55555555-0000-0000-0000-000000000001',
        1, 'Départ tournage', true,
        '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.matos_blocks (id, version_id, titre, couleur, sort_order) VALUES
  ('55555555-0000-0000-0000-000000000101','55555555-0000-0000-0000-000000000010','Caméra',  '#4d9fff', 0),
  ('55555555-0000-0000-0000-000000000102','55555555-0000-0000-0000-000000000010','Son',     '#22c55e', 1),
  ('55555555-0000-0000-0000-000000000103','55555555-0000-0000-0000-000000000010','Lumière', '#f59e0b', 2),
  ('55555555-0000-0000-0000-000000000104','55555555-0000-0000-0000-000000000010','Régie',   '#a855f7', 3)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.matos_items (block_id, designation, label, quantite, remarques, sort_order) VALUES
  ('55555555-0000-0000-0000-000000000101','Sony FX6',                 'CAM-01', 2, 'Vérifier les firmwares',  0),
  ('55555555-0000-0000-0000-000000000101','Sigma 18-35 f1.8',         'OPT-01', 1, NULL,                      1),
  ('55555555-0000-0000-0000-000000000101','Sigma 50-100 f1.8',        'OPT-02', 1, NULL,                      2),
  ('55555555-0000-0000-0000-000000000101','Trépied Sachtler Ace',     'TRE-01', 2, NULL,                      3),
  ('55555555-0000-0000-0000-000000000101','DJI Ronin RS3',            'STA-01', 1, 'Batteries chargées',      4),
  ('55555555-0000-0000-0000-000000000101','Moniteur Atomos Shogun',   'MON-01', 2, NULL,                      5),
  ('55555555-0000-0000-0000-000000000101','Cartes CFexpress 512 Go',  'CAR-01', 6, 'Formatées la veille',     6),
  ('55555555-0000-0000-0000-000000000102','Sound Devices MixPre-6',   'ENR-01', 1, NULL,                      7),
  ('55555555-0000-0000-0000-000000000102','Micros HF Sennheiser',     'HF-01',  4, 'Piles neuves',            8),
  ('55555555-0000-0000-0000-000000000102','Perche Rode',              'PER-01', 1, NULL,                      9),
  ('55555555-0000-0000-0000-000000000102','Bonnette anti-vent',       'BON-01', 1, NULL,                     10),
  ('55555555-0000-0000-0000-000000000102','Casques de contrôle',      'CAS-01', 2, NULL,                     11),
  ('55555555-0000-0000-0000-000000000103','Aputure 600d',             'LED-01', 2, NULL,                     12),
  ('55555555-0000-0000-0000-000000000103','Aputure 300x',             'LED-02', 1, NULL,                     13),
  ('55555555-0000-0000-0000-000000000103','Pieds C-stand',            'PIE-01', 4, NULL,                     14),
  ('55555555-0000-0000-0000-000000000103','Drapeaux et gélatines',    'GEL-01', 1, 'Jeu complet',            15),
  ('55555555-0000-0000-0000-000000000104','Rallonges et multiprises', 'REG-01', 8, NULL,                     16),
  ('55555555-0000-0000-0000-000000000104','Talkies',                  'REG-02', 6, 'Vérifier les canaux',    17),
  ('55555555-0000-0000-0000-000000000104','Malle à outils',           'REG-03', 1, NULL,                     18),
  ('55555555-0000-0000-0000-000000000104','Gaffer et consommables',   'REG-04', 1, NULL,                     19)
ON CONFLICT DO NOTHING;

-- ════════════════════════════════════════════════════════════════════════════
-- De quoi faire parler le bloc « Aujourd'hui » de l'accueil
-- ════════════════════════════════════════════════════════════════════════════
--
-- Les règles de features/accueil/regles.js ne se déclenchent que si le projet
-- a un lieu géocodé, des dates proches, et une équipe. Sans ça l'accueil est
-- vide et on ne peut rien juger.
--
-- Saint-Malo en décembre fournit à peu près toujours de la pluie ou des
-- rafales, ce qui tombe bien pour éprouver la règle météo.

UPDATE projects SET
  lat         = 48.649,
  lon         = -2.026,
  lieu_text   = 'Saint-Malo',
  date_debut  = (current_date + 9),
  date_fin    = (current_date + 11),
  geocoded_at = now()
WHERE id = '33333333-3333-3333-3333-333333333333';

-- Six personnes : quatre avec contrat, deux sans ; trois présentes plusieurs
-- nuits sans hébergement renseigné. Le régime est contraint par
-- projet_membres_regime_check, qui n'accepte pas « intermittent » tout court.
INSERT INTO projet_membres (project_id, contact_id, nom, prenom, regime, specialite,
                            movinmotion_contrat_ok, presence_days, hebergement, category)
SELECT '33333333-3333-3333-3333-333333333333', c.id, c.nom, c.prenom,
       'Intermittent Technicien', 'Technicien',
       (row_number() OVER (ORDER BY c.id)) <= 4,
       ARRAY[(current_date + 9)::text, (current_date + 10)::text, (current_date + 11)::text],
       CASE WHEN (row_number() OVER (ORDER BY c.id)) <= 3 THEN 'Hôtel Central' END,
       'EQUIPE TECHNIQUE'
FROM contacts c
WHERE c.org_id = '11111111-1111-1111-1111-111111111111'
LIMIT 6;

-- ────────────────────────────────────────────────────────────────────────────
-- De quoi exercer les règles du bloc « Aujourd'hui » de l'accueil.
--
-- Sans ça, le seed ne les déclenchait pas : tous les membres étaient
-- « Intermittent Technicien » en statut « non_applicable », et il n'existait
-- aucune session, donc aucune présence au sens de la Logistique.
--
-- Les membres sont désignés par leur rang, jamais par leur nom : ils sont
-- tirés de `contacts` dans l'ordre des UUID, donc les noms changent à chaque
-- `db reset`. Un `WHERE nom = 'Dufour'` ne retombait pas sur la même personne
-- d'une fois sur l'autre, et le jeu d'essai n'était pas reproductible.
-- ────────────────────────────────────────────────────────────────────────────

-- Le rang est recalculé dans chaque requête par une CTE : le CLI Supabase
-- envoie le seed par lots, sur des sessions différentes, donc une table
-- temporaire ne survit pas d'une requête à la suivante.

-- Un Interne et un Externe : ils n'ont pas de contrat d'intermittence, et la
-- règle ne doit jamais leur en réclamer un.
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
UPDATE projet_membres m SET regime = 'Interne', movinmotion_statut = 'non_applicable',
       movinmotion_contrat_ok = NULL
  FROM rangs r WHERE r.id = m.id AND r.rang = 1;
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
UPDATE projet_membres m SET regime = 'Externe', movinmotion_statut = 'non_applicable',
       movinmotion_contrat_ok = NULL
  FROM rangs r WHERE r.id = m.id AND r.rang = 2;

-- Deux intermittents sans contrat, un signé, un écarté explicitement.
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
UPDATE projet_membres m SET movinmotion_statut = 'a_integrer', movinmotion_contrat_ok = false
  FROM rangs r WHERE r.id = m.id AND r.rang IN (3, 5);
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
UPDATE projet_membres m SET movinmotion_statut = 'contrat_signe', movinmotion_contrat_ok = true
  FROM rangs r WHERE r.id = m.id AND r.rang = 4;
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
UPDATE projet_membres m SET movinmotion_statut = 'non_applicable', movinmotion_contrat_ok = NULL
  FROM rangs r WHERE r.id = m.id AND r.rang = 6;

-- Le rang 4 tient un second poste. C'est la même personne et son contrat est
-- signé : la règle doit l'ignorer, et ne compter que les rangs 3 et 5.
--
-- Les gardes NOT EXISTS ne rendent pas ce fichier rejouable pour autant :
-- l'insertion des membres plus haut ne l'est pas non plus, et ne l'a jamais
-- été. Ce seed se joue par `supabase db reset`, qui repart d'une base vide.
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
INSERT INTO projet_membres (project_id, contact_id, nom, prenom, regime, specialite,
                            movinmotion_statut, movinmotion_contrat_ok, presence_days, category)
SELECT m.project_id, m.contact_id, m.nom, m.prenom, m.regime, 'Second poste',
       'a_integrer', false, m.presence_days, m.category
  FROM projet_membres m JOIN rangs r ON r.id = m.id
 WHERE r.rang = 4
   AND NOT EXISTS (SELECT 1 FROM projet_membres x
                    WHERE x.project_id = m.project_id AND x.specialite = 'Second poste');

-- Une session de tournage, et les présences qui vont avec. C'est
-- projet_session_membres que lit la Logistique ; projet_membres.presence_days
-- n'en est qu'un miroir.
INSERT INTO projet_sessions (id, project_id, sort_order, label, start_date, end_date,
                             presence_days, lieu_principal_text, statut)
VALUES (
  '44444444-4444-4444-4444-444444444444',
  '33333333-3333-3333-3333-333333333333',
  0, 'Tournage principal',
  CURRENT_DATE + 9, CURRENT_DATE + 11,
  ARRAY[(CURRENT_DATE + 9)::text, (CURRENT_DATE + 10)::text, (CURRENT_DATE + 11)::text],
  'Saint-Malo', 'confirme'
) ON CONFLICT (id) DO NOTHING;

-- Quatre personnes sur place trois jours, donc deux nuits chacune.
WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
INSERT INTO projet_session_membres (session_id, membre_id, project_id, presence_days, statut)
SELECT '44444444-4444-4444-4444-444444444444', m.id, m.project_id,
       ARRAY[(CURRENT_DATE + 9)::text, (CURRENT_DATE + 10)::text, (CURRENT_DATE + 11)::text],
       'confirme'
  FROM projet_membres m JOIN rangs r ON r.id = m.id
 WHERE r.rang BETWEEN 3 AND 6
   AND NOT EXISTS (SELECT 1 FROM projet_session_membres s
                    WHERE s.membre_id = m.id
                      AND s.session_id = '44444444-4444-4444-4444-444444444444');

-- Un hôtel, et une seule chambre attribuée : les trois autres dorment sur
-- place sans hébergement, ce que la règle doit signaler.
INSERT INTO projet_logistique_hebergements (id, project_id, nom, type, adresse, sort_order)
VALUES (
  '55555555-5555-5555-5555-555555555555',
  '33333333-3333-3333-3333-333333333333',
  'Hôtel du Port', 'hotel', 'Saint-Malo', 0
) ON CONFLICT (id) DO NOTHING;

WITH rangs AS (
  SELECT id, row_number() OVER (ORDER BY id) AS rang
    FROM projet_membres
   WHERE project_id = '33333333-3333-3333-3333-333333333333'
     AND specialite <> 'Second poste'
)
INSERT INTO projet_logistique_hebergement_membres (project_id, hebergement_id, membre_id, chambre)
SELECT m.project_id, '55555555-5555-5555-5555-555555555555', m.id, '204'
  FROM projet_membres m JOIN rangs r ON r.id = m.id
 WHERE r.rang = 3
   AND NOT EXISTS (SELECT 1 FROM projet_logistique_hebergement_membres h
                    WHERE h.membre_id = m.id);

-- Un dossier d'embauche, pour que la règle « contrats » de l'accueil ait de
-- quoi mordre. C'est `embauches` qui suit réellement les contrats, pas
-- `projet_membres` : deux à rédiger, un en attente de signature, un signé.
INSERT INTO embauche_dossiers (id, org_id, project_id, nom, mode, coef_vente, convention, statut, date_debut, date_fin)
VALUES (
  '66666666-6666-6666-6666-666666666666',
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  'Festival de test', 'portage', 0.8, '2642', 'en_cours',
  CURRENT_DATE + 9, CURRENT_DATE + 11
) ON CONFLICT (id) DO NOTHING;

INSERT INTO embauches (dossier_id, contact_id, nom, prenom, libelle_poste, taux, unite_taux,
                       infos_recues, contrat_fait, contrat_signe, sort_order)
SELECT '66666666-6666-6666-6666-666666666666', m.contact_id, m.nom, m.prenom, m.specialite,
       450, 'jour_8h',
       v.infos, v.fait, v.signe, v.rang
  FROM (
    SELECT id, nom, prenom, specialite, contact_id,
           row_number() OVER (ORDER BY id) AS rang
      FROM projet_membres
     WHERE project_id = '33333333-3333-3333-3333-333333333333'
  ) m
  JOIN (VALUES
    (1, false, false, false),
    (2, true,  false, false),
    (3, true,  true,  false),
    (4, true,  true,  true)
  ) AS v(rang, infos, fait, signe) ON v.rang = m.rang
 WHERE NOT EXISTS (
   SELECT 1 FROM embauches e WHERE e.dossier_id = '66666666-6666-6666-6666-666666666666');

-- Les jours de tournage vivent dans metadata.periodes.tournage, que la fiche
-- projet possède et propage au planning. `projects.date_debut` ne les porte
-- pas : c'est pour ça que l'accueil annonçait « aucune date posée » sur des
-- projets dont la fiche affichait « TOURNAGE · 2 jours ».
UPDATE projects
   SET metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
         'periodes', jsonb_build_object(
           'tournage', jsonb_build_object('ranges', jsonb_build_array(
             jsonb_build_object('start', (CURRENT_DATE + 9)::text, 'end', (CURRENT_DATE + 11)::text)
           ))
         )
       )
 WHERE id = '33333333-3333-3333-3333-333333333333';

-- ── Outils par projet ───────────────────────────────────────────────────────
-- Un préréglage pour « Événement ». Le projet de test garde outils_actifs à
-- NULL (tout afficher), pour que la base locale montre les deux cas.
INSERT INTO public.org_outils_prereglages (org_id, type_projet, outils)
VALUES ('11111111-1111-1111-1111-111111111111', 'Événement',
        ARRAY['devis', 'equipe', 'logistique', 'deroule']);

-- ============================================================================
-- Facturation : un client, un second lot, et des factures dans les quatre
-- statuts.
--
-- Sans ces lignes, l'onglet Factures et la page Comptabilité s'affichent
-- vides, et rien ne se vérifie : ni le reste à répartir, ni le solde
-- prérempli, ni le dépassement, ni la corbeille qui nomme un numéro, ni le
-- cas hors projet, qui exige un client.
--
-- Les montants des lignes suivent la règle du code, pas une saisie à la main :
--   - une globale a une ligne par bloc de catégorie du devis, du montant du
--     bloc, comme `lignesDepuisDevis` les rend ;
--   - un acompte ou un solde n'a qu'une ligne, du montant de la facture,
--     titrée « Acompte N % », comme `ligneAcompte` la rend.
-- ============================================================================

-- ── Le client ───────────────────────────────────────────────────────────────
INSERT INTO public.clients (id, org_id, nom_commercial, raison_sociale, type_client,
                            statut, contact_name, contact_fonction, email,
                            email_facturation, phone, address, code_postal, ville,
                            pays, siret, tva_number)
VALUES ('55555555-0000-0000-0000-000000000001',
        '11111111-1111-1111-1111-111111111111',
        'Ville de Test', 'COMMUNE DE TEST', 'institution', 'actif',
        'Camille Berger', 'Directrice de la culture',
        'culture@ville-test.example', 'factures@ville-test.example',
        '04 00 00 00 00', '1 place de la Mairie', '34000', 'Test', 'France',
        '12345678900011', 'FR12345678900')
ON CONFLICT (id) DO NOTHING;

UPDATE public.projects
   SET client_id = '55555555-0000-0000-0000-000000000001',
       bon_commande = 'BC-2026-TEST-001'
 WHERE id = '33333333-3333-3333-3333-333333333333';

-- ── Un second lot, pour que le sélecteur de lot ait de quoi choisir ─────────
-- Marge et assurance à zéro, et aucune ligne d'équipe : le total du devis
-- vaut alors exactement la somme de ses lignes, 1 600 €, et la globale qui le
-- solde tombe juste, ce qui permet de vérifier `ecartLignes` à zéro. Une
-- ligne au régime intermittent porterait des cotisations, et le total
-- monterait à 2 270 € sans que rien ne le dise dans ce fichier.
INSERT INTO public.devis_lots (id, project_id, title, sort_order)
VALUES ('44444444-0000-0000-0000-000000000002',
        '33333333-3333-3333-3333-333333333333', 'Captation annexe', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis (id, project_id, lot_id, version_number, title, status,
                          tva_rate, acompte_pct, marge_globale_pct, assurance_pct,
                          created_by)
VALUES ('44444444-0000-0000-0000-000000000020',
        '33333333-3333-3333-3333-333333333333',
        '44444444-0000-0000-0000-000000000002',
        1, 'Teaser, montage seul', 'brouillon',
        20, 30, 0, 0,
        '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis_categories (id, devis_id, name, sort_order, dans_marge) VALUES
  ('44444444-0000-0000-0000-000000000201','44444444-0000-0000-0000-000000000020','Montage',  0, true),
  ('44444444-0000-0000-0000-000000000202','44444444-0000-0000-0000-000000000020','Matériel', 1, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis_lines
  (devis_id, category_id, ref, produit, description, regime, use_line, quantite, unite, tarif_ht, cout_ht, nb, sort_order, is_crew)
VALUES
  ('44444444-0000-0000-0000-000000000020','44444444-0000-0000-0000-000000000201','ANX-01','Monteur, prestataire','Deux jours de montage','Prestation facturée', true, 2, 'jour', 500, 340, 1, 0, false),
  ('44444444-0000-0000-0000-000000000020','44444444-0000-0000-0000-000000000202','ANX-02','Station de montage', NULL,                'Location matériel',       true, 2, 'jour', 150, 75,  2, 1, false);

-- ── Les factures ────────────────────────────────────────────────────────────
-- Lot « Principal » : un acompte prévu, un acompte intermédiaire en retard,
-- un solde réglé, un acompte annulé qui ne compte dans aucun total.
INSERT INTO public.factures
  (id, org_id, project_id, lot_id, devis_id, client_id, type, numero, objet,
   montant_ht, tva_pct, statut, date_emission, date_envoi, delai_paiement,
   date_echeance, date_reglement, qonto_url, notes, created_by)
VALUES
  -- Planifiée : prévue dans trois semaines, rien n'est parti.
  ('66666666-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-333333333333','44444444-0000-0000-0000-000000000001',
   '44444444-0000-0000-0000-000000000010','55555555-0000-0000-0000-000000000001',
   'acompte', NULL, 'PROJET TEST-001 : Festival de test',
   12000, 20, 'planifiee', current_date + 21, NULL, 30,
   NULL, NULL, NULL, NULL,
   '22222222-2222-2222-2222-222222222221'),

  -- Émise et échue depuis douze jours : « en retard » est dérivé, pas stocké.
  ('66666666-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-333333333333','44444444-0000-0000-0000-000000000001',
   '44444444-0000-0000-0000-000000000010','55555555-0000-0000-0000-000000000001',
   'acompte_intermediaire', 'F-2026-0042', 'PROJET TEST-001 : Festival de test',
   6000, 20, 'emise', current_date - 42, current_date - 42, 30,
   current_date - 12, NULL, 'https://app.qonto.com/invoices/demo-0042', NULL,
   '22222222-2222-2222-2222-222222222221'),

  -- Réglée : la seule qui porte une date de règlement.
  ('66666666-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-333333333333','44444444-0000-0000-0000-000000000001',
   '44444444-0000-0000-0000-000000000010','55555555-0000-0000-0000-000000000001',
   'solde', 'F-2026-0031', 'PROJET TEST-001 : Festival de test',
   8000, 20, 'reglee', current_date - 70, current_date - 70, 30,
   current_date - 40, current_date - 35, 'https://app.qonto.com/invoices/demo-0031', NULL,
   '22222222-2222-2222-2222-222222222221'),

  -- Annulée : exclue du reste à répartir, et c'est ce qu'il faut vérifier.
  ('66666666-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-333333333333','44444444-0000-0000-0000-000000000001',
   '44444444-0000-0000-0000-000000000010','55555555-0000-0000-0000-000000000001',
   'acompte', 'F-2026-0012', 'PROJET TEST-001 : Festival de test',
   3000, 20, 'annulee', current_date - 90, current_date - 90, 30,
   current_date - 60, NULL, NULL,
   'Doublon saisi deux fois, annulée côté Qonto.',
   '22222222-2222-2222-2222-222222222221'),

  -- Lot « Captation annexe » : une globale qui solde le lot, 1 600 €, dont
  -- les lignes égalent le devis.
  ('66666666-0000-0000-0000-000000000005','11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-333333333333','44444444-0000-0000-0000-000000000002',
   '44444444-0000-0000-0000-000000000020','55555555-0000-0000-0000-000000000001',
   'globale', 'F-2026-0055', 'PROJET TEST-001 : Festival de test',
   1600, 20, 'emise', current_date - 10, current_date - 10, 30,
   current_date + 20, NULL, 'https://app.qonto.com/invoices/demo-0055', NULL,
   '22222222-2222-2222-2222-222222222221'),

  -- Hors lot : le cas que `factures.lot_id` autorise, un acompte posé avant
  -- qu'un devis soit signé. Pas de devis, donc pas de pourcentage.
  ('66666666-0000-0000-0000-000000000006','11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-333333333333', NULL, NULL,
   '55555555-0000-0000-0000-000000000001',
   'acompte', NULL, 'Acompte de réservation, festival de test',
   2000, 20, 'planifiee', current_date + 7, NULL, 30,
   NULL, NULL, NULL,
   'Posée avant signature du devis, donc hors lot.',
   '22222222-2222-2222-2222-222222222221'),

  -- Hors projet : pas de project_id, donc seuls les admins la voient.
  ('66666666-0000-0000-0000-000000000007','11111111-1111-1111-1111-111111111111',
   NULL, NULL, NULL, '55555555-0000-0000-0000-000000000001',
   'globale', 'F-2026-0061', 'Conseil éditorial, décembre',
   4500, 20, 'emise', current_date - 5, current_date - 5, 45,
   current_date + 40, NULL, 'https://app.qonto.com/invoices/demo-0061', NULL,
   '22222222-2222-2222-2222-222222222221')
ON CONFLICT (id) DO NOTHING;

-- ── Les lignes ──────────────────────────────────────────────────────────────
-- La globale du lot annexe : une ligne par bloc de catégorie, du montant du
-- bloc, ce que `lignesDepuisDevis` produit. 1 000 + 600 = 1 600, l'écart est
-- nul.
INSERT INTO public.facture_lignes (facture_id, titre, description, quantite, unite, prix_ht, tva_pct, sort_order)
VALUES
  ('66666666-0000-0000-0000-000000000005','Montage',  'Monteur, prestataire x2 jour', 1, 'F', 1000, 20, 0),
  ('66666666-0000-0000-0000-000000000005','Matériel', 'Station de montage x2 jour',    1, 'F', 600,  20, 1),

  -- Les acomptes et le solde : une seule ligne, du montant de la facture,
  -- titrée comme `ligneAcompte` la titre. Le devis du lot Principal vaut
  -- 39 416,77 € une fois les cotisations et la marge posées : 6 000 en font
  -- 15,2 %, 8 000 en font 20,3 %.
  ('66666666-0000-0000-0000-000000000002','Acompte intermédiaire 15,2 %','Sur devis', 1, 'F', 6000, 20, 0),
  ('66666666-0000-0000-0000-000000000003','Solde 20,3 %','Sur devis', 1, 'F', 8000, 20, 0),

  -- Hors projet : saisies à la main, il n'y a pas de devis à reprendre.
  ('66666666-0000-0000-0000-000000000007','Accompagnement éditorial','Trois demi-journées', 3, 'jour', 1000, 20, 0),
  ('66666666-0000-0000-0000-000000000007','Rédaction des synopsis',  NULL,                  1, 'F',    1500, 20, 1);

-- ════════════════════════════════════════════════════════════════════════════
-- Le budget réel, que cet écran n'avait jamais eu
-- ════════════════════════════════════════════════════════════════════════════
--
-- `budget_reel` était vide dans ce fichier, donc la page Budget réel s'ouvrait
-- sur un devis garni et zéro coût : ni les écarts, ni les régimes, ni le repli
-- des lignes sans coût n'étaient vérifiables à l'écran.
--
-- Les lignes ci-dessous ne sont pas écrites à la main : elles sont produites
-- depuis `devis_lines` par la même règle que le code, celle du payload de
-- `BudgetReelTab.jsx` (project_id, devis_line_id, lot_id, bloc_name = la
-- catégorie, regime = celui de la ligne, description = le produit). Un seed
-- écrit en face de la règle validerait un chemin que personne n'emprunte.
--
-- `valide` suit `withAutoValide` : écrire un montant confirme la ligne.
--
-- Les six catégories couvrent les six cas que les écrans doivent tenir :
--
--   Équipe technique     mixte (Intermittent + Interne)  le badge de régime reste
--   Production interne   tout Interne                    le badge ne disparaît jamais
--   Matériel image       uniforme, tout saisi non nul    le badge se masque, rien ne se replie
--   Son et lumière       uniforme, deux lignes à zéro    le repli s'affiche
--   Frais de tournage    uniforme, tout à zéro           le repli ne doit pas vider le bloc
--   Post-production      aucune ligne saisie             « à faire » n'est pas « sans coût »

-- ── Un bloc entièrement interne ─────────────────────────────────────────────
-- Le devis n'en avait aucun, et c'est le cas qui compte : « Interne » change le
-- calcul de la marge, donc son badge doit rester visible même seul dans son
-- bloc.
INSERT INTO public.devis_categories (id, devis_id, name, sort_order, dans_marge) VALUES
  ('44444444-0000-0000-0000-000000000106','44444444-0000-0000-0000-000000000010','Production interne', 5, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.devis_lines
  (devis_id, category_id, ref, produit, description, regime, use_line, quantite, unite, tarif_ht, cout_ht, nb, sort_order, is_crew)
VALUES
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000106','INT-01','Direction de production', 'Suivi du dossier, 3 semaines', 'Interne', true, 15, 'jour', 420, 280, 1, 26, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000106','INT-02','Régie interne',           NULL,                          'Interne', true,  6, 'jour', 310, 205, 1, 27, true),
  ('44444444-0000-0000-0000-000000000010','44444444-0000-0000-0000-000000000106','INT-03','Matériel maison',         'Parc propre, amorti',         'Interne', true,  3, 'jour', 240, 160, 1, 28, false)
ON CONFLICT DO NOTHING;

-- ── Les coûts réels ─────────────────────────────────────────────────────────
-- Un facteur par catégorie, pour que les écarts tombent des deux côtés : la
-- page doit montrer des économies comme des dépassements, pas seulement l'un.
--
-- Les facteurs sortent du seuil de 10 % au-delà duquel `LineRow` affiche le
-- pourcentage, celui du filtre « écart > 10 % ». À +7 %, le dépassement de
-- l'équipe technique existait en base sans jamais s'afficher, et la branche
-- rouge du composant n'était exercée par aucune ligne.
--
-- La base de chaque montant est le COÛT PRÉVU tel que `calcLine` le calcule,
-- et il n'a pas la même formule selon le régime :
--
--   Intermittent Technicien et Artiste  tarif_ht × quantité × nb × 1,67
--                                       `cout_ht` est IGNORÉ, et le brut est
--                                       chargé à 67 % (TAUX_DEFAUT)
--   tous les autres régimes             cout_ht × quantité × nb
--
-- Prendre `cout_ht` pour tout le monde, comme le faisait la première version
-- de ce seed, donnait des coûts réels valant 40 % du prévu sur l'équipe
-- technique : six économies de 57 % là où le facteur annonçait +7 %.
INSERT INTO public.budget_reel
  (project_id, devis_line_id, lot_id, bloc_name, regime, description,
   montant_ht, tva_rate, valide, paye, is_additif, date)
SELECT
  '33333333-3333-3333-3333-333333333333',
  l.id,
  '44444444-0000-0000-0000-000000000001',
  c.name,
  l.regime,
  l.produit,
  ROUND(
    CASE c.name
      -- tout saisi, avec un écart dans chaque sens
      WHEN 'Matériel image'     THEN coutPrevu.v * 0.88
      WHEN 'Équipe technique'   THEN coutPrevu.v * 1.15
      WHEN 'Production interne' THEN coutPrevu.v * 1.00
      -- deux lignes sur cinq restent à zéro : le repli doit les ramasser
      WHEN 'Son et lumière'     THEN CASE WHEN l.sort_order IN (14, 16) THEN 0
                                          ELSE coutPrevu.v * 0.95 END
      -- tout à zéro : le repli ne doit pas vider le bloc
      WHEN 'Frais de tournage'  THEN 0
    END, 2),
  20,
  -- withAutoValide : un montant écrit confirme la ligne. Une saisie à zéro est
  -- une saisie, donc elle est confirmée elle aussi.
  true,
  false,
  false,
  '2026-12-01'
FROM public.devis_lines l
JOIN public.devis_categories c ON c.id = l.category_id
-- Le coût prévu, par la règle de `calcLine` et non par une formule à soi.
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN l.regime IN ('Intermittent Technicien', 'Intermittent Artiste')
      THEN l.tarif_ht * l.quantite * COALESCE(l.nb, 1) * 1.67
    ELSE COALESCE(l.cout_ht, 0) * l.quantite * COALESCE(l.nb, 1)
  END AS v
) AS coutPrevu
WHERE l.devis_id = '44444444-0000-0000-0000-000000000010'
  -- Post-production est volontairement absente : ses lignes n'ont aucune ligne
  -- de budget reel, donc elles sont « a faire », ce qui n'est pas « sans cout ».
  AND c.name <> 'Post-production'
ON CONFLICT DO NOTHING;

-- ── Un additif sans lot ─────────────────────────────────────────────────────
-- Le cas legacy que l'ecran ramasse dans « Additifs orphelins » : un cout
-- hors devis, pose avant que les lots existent. Ses cibles de rattachement
-- sont les factures du projet SANS lot, et non celles d'un lot.
INSERT INTO public.budget_reel
  (project_id, devis_line_id, lot_id, bloc_name, regime, description,
   montant_ht, tva_rate, valide, paye, is_additif, date)
VALUES
  ('33333333-3333-3333-3333-333333333333', NULL, NULL,
   'Frais de tournage', 'Technique', 'Peage et parking, releve tardif',
   184.50, 20, true, false, true, '2026-12-02')
ON CONFLICT DO NOTHING;

-- ── Les rattachements aux factures ──────────────────────────────────────────
-- Produits par une regle, pas ecrits a la main en face d'elle : un seed pose
-- a la main valide un chemin que personne n'emprunte.
--
-- La regle : chaque bloc part sur une facture du lot, pour que les trois
-- statuts rattachables portent des couts.
--
--   Materiel image      F-2026-0042, emise
--   Equipe technique    la planifiee sans numero, pour verifier qu'une
--                       facture pas encore partie est bien une cible
--   Production interne  F-2026-0031, reglee, et son bloc est entierement
--                       interne : cote Factures il doit compter a part, et
--                       ne pas reduire le reste de la facture
--
-- Son et lumiere et Frais de tournage restent NON RATTACHES : sur un projet
-- en cours c'est l'etat normal, et le compteur de la barre doit le dire.
-- L'additif orphelin aussi, pour que le menu « sans lot » ait un cas.
UPDATE public.budget_reel br
   SET facture_id = f.id
  FROM public.factures f
 WHERE br.project_id = '33333333-3333-3333-3333-333333333333'
   AND br.lot_id = '44444444-0000-0000-0000-000000000001'
   AND f.project_id = br.project_id
   AND f.lot_id = br.lot_id
   AND f.statut <> 'annulee'
   AND br.facture_id IS NULL
   AND br.montant_ht IS NOT NULL
   AND (
        (br.bloc_name = 'Materiel image'     AND f.numero = 'F-2026-0042')
     OR (br.bloc_name = 'Matériel image'     AND f.numero = 'F-2026-0042')
     OR (br.bloc_name = 'Équipe technique'   AND f.statut = 'planifiee')
     OR (br.bloc_name = 'Production interne' AND f.numero = 'F-2026-0031')
   );
