'use client';

// Algorithme de chaque liste en pseudo-code (demande d'Arthur du 2026-12-06 : « comprendre ce qu'il
// se passe techniquement et éventuellement trouver des améliorations »). Écrit à la main d'après
// movietime-api : src/handlers/toSee.js (« À voir ») et src/handlers/recommendations.js
// (« Déjà vus ? ») ; à mettre à jour quand ces fichiers changent. Les {réglages} sont remplacés par
// les valeurs du réglage en service.

import Accordion from '@mui/material/Accordion';
import AccordionSummary from '@mui/material/AccordionSummary';
import AccordionDetails from '@mui/material/AccordionDetails';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

const TO_SEE = `Sert à : la carte « À voir » de l'accueil (film du jour) ; le film de la semaine à venir.
Algorithme retenu le 2026-12-06 avec le pas à pas.

ENTRÉE  compte, réglages
SORTIE  liste ordonnée de films (20 par défaut dans l'aperçu, 300 au plus)
APPELS TMDB pour le calcul : aucun

──── ÉTAPE 0 : le compte (DynamoDB) ────────────────────────────────────────
aimés    ← coups de cœur
exclus   ← aimés ∪ vus ∪ àVoir ∪ passés dans le Swipeur     # jamais proposés

──── ÉTAPE 1 : goûts proches (seule source) ────────────────────────────────
candidats ← GOÛTS_PROCHES(aimés, exclus)          # jusqu'à 300 films
            # date, note, votes, affiche oui/non : lus dans le fichier du modèle
            # liste du jour : les filtres de l'étape 2 sont appliqués pendant la
            # sélection (300 films valables) ; aperçu : après (pour le pas à pas)

──── ÉTAPE 2 : filtres, dans cet ordre ─────────────────────────────────────
retirer SI pas de date de sortie               « sans date »
retirer SI date de sortie > aujourd'hui        « pas encore sorti »
retirer SI pas d'affiche                       « sans affiche »
retirer SI votes TMDB < {minVotes}             « pas assez de votes »

──── ÉTAPE 3 : score (chaque critère entre 0 et 1) ─────────────────────────
proche   ← score goûts proches du film (1 = le plus proche)
note     ← borne01((noteTMDB − {qualityFloor}) / ({qualityFull} − {qualityFloor}))
           × borne01(votes / {qualityVotesFull})
récence  ← borne01(1 − années depuis la sortie / {recencyYears})

score ← 1 × proche                  # le socle, poids fixe
      + {qualityWeight} × note
      + {recencyWeight} × récence
trier par score décroissant (égalité : plus petit identifiant TMDB d'abord)

──── CARTE DE L'ACCUEIL (GET /movies/to-see/today) ─────────────────────────
SI la liste gardée du compte date d'un autre jour (Paris) :
  recalculer, l'écraser (les croix de la veille sont oubliées)
film du jour ← premier de la liste ni passé à la croix aujourd'hui,
               ni rangé ou passé dans le Swipeur depuis le calcul
fiche TMDB (titre, images) du seul film renvoyé
croix (POST …/skip) : film passé pour la journée, renvoie le suivant

──── TROUS ACCEPTÉS (pour le moment) ───────────────────────────────────────
aucun film sorti après la fin des données du modèle (fin 2023)
liste vide si aucun coup de cœur n'est connu du modèle

══════════════════════════════════════════════════════════════════════════════
GOÛTS_PROCHES(aimés, exclus)                     # modèle chargé une fois par Lambda (S3, 4,4 Mo)
  connus ← aimés présents dans le modèle (15 789 films, sortis jusqu'à fin 2023)
  SI connus est vide : rien
  x ← vecteur de la personne (64 nombres) calculé à partir de connus
      # x = (YᵀY + λI + Σ (c−1)·y·yᵀ)⁻¹ · Σ c·y, y = vecteur de chaque film connu
  POUR chaque film du modèle hors exclus : s ← x · vecteur(film)
  garder les 300 meilleurs ; score ← s / s du premier          # 1 = le plus proche

Écartés le 2026-12-06 (encore dans le code, coupés) : recommandations TMDB,
populaires et mieux notés TMDB, suites de sagas, genres préférés,
« probablement déjà vu », un seul film par saga.`;

const TO_RANK = `Sert à : la liste « Déjà vus ? » du Swipeur. Le but n'est pas « ça va te plaire »
mais « tu l'as sûrement déjà vu » : des films très connus pas encore rangés.

ENTRÉE  compte, réglages
SORTIE  liste ordonnée de films (300 au plus)

──── ÉTAPE 0 : le compte (DynamoDB) ────────────────────────────────────────
aimés, vus, àVoir
exclus ← aimés ∪ vus ∪ àVoir ∪ passés dans le Swipeur       # jamais proposés

──── ÉTAPE 1 : lectures, en parallèle ──────────────────────────────────────
départs ← 20 parmi aimés (sorte = coup de cœur) + 20 parmi (vus − aimés) (sorte = vu)
EN PARALLÈLE (8 appels TMDB à la fois, réponses gardées 24 h) :
  populaires ← TMDB /discover tri « plus votés », pages 1 à 50        # ≤ 1 000 films
  POUR chaque départ : recos[départ] ← TMDB /movie/{départ}/recommendations page 1
  manquants ← SAGAS_COMMENCÉES() avec part = (films rangés de la saga) / (films de la saga)
  profil    ← fiches TMDB de 150 films tirés parmi (aimés ∪ vus)
              part de chaque genre et de chaque décennie, ramenée à 1 pour la plus rangée
PUIS fiches TMDB de tous les manquants

──── ÉTAPE 2 : candidats ───────────────────────────────────────────────────
candidats ← populaires ∪ tous les recos[*] ∪ tous les manquants
POUR chaque film de recos[départ] au rang r (1 = premier) :
  film.reco += (coup de cœur {likedWeight} | vu {seenWeight}) / (1 + (r − 1) × 0,15)
POUR chaque manquant : film.saga ← part de sa saga déjà rangée

──── ÉTAPE 3 : filtres ─────────────────────────────────────────────────────
retirer SI film ∈ exclus
retirer SI pas d'affiche, pas de date, ou pas encore sorti
retirer SI votes TMDB < {minVotes}

──── ÉTAPE 4 : score ───────────────────────────────────────────────────────
notoriété ← min(1, log10(votes + 1) / log10({notorietyFullVotes} + 1))
base      ← notoriété^{notorietyPower}
genre     ← plus grande part du profil parmi les genres du film
décennie  ← part du profil pour la décennie du film
score ← base × (1 + {genreBoost} × genre + {decadeBoost} × décennie)
      + {sagaWeight} × film.saga
      + {recoWeight} × film.reco                  # film.reco n'est pas ramené à 1
trier par score décroissant

──── ÉTAPE 5 : un seul film par saga ───────────────────────────────────────
le mieux placé de chaque saga est gardé, les suivants sont écartés
(pas de remplacement par le premier film manquant, contrairement à « À voir »)

──── SERVICE (app) ─────────────────────────────────────────────────────────
liste calculée gardée 24 h par compte
à chaque lecture : on retire les films rangés ou passés depuis le calcul
Swipeur « Déjà vus ? » : les 300 premiers, en une seule page`;

const fmt = (value: number) => (Number.isInteger(value) ? String(value) : String(value).replace('.', ','));

export function AlgorithmPanel({ list, settings }: { list: 'toSee' | 'toRank'; settings?: Record<string, number> }) {
  const text = (list === 'toSee' ? TO_SEE : TO_RANK).replace(/\{(\w+)\}/g, (match, key: string) =>
    settings && typeof settings[key] === 'number' ? fmt(settings[key]) : match,
  );
  return (
    <Accordion disableGutters>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <b>Algorithme de la liste « {list === 'toSee' ? 'À voir' : 'Déjà vus ?'} »</b>
        <span className="ml-2 text-slate-500">(pseudo-code, valeurs du réglage en service)</span>
      </AccordionSummary>
      <AccordionDetails>
        <pre className="overflow-x-auto whitespace-pre text-xs leading-5">{text}</pre>
      </AccordionDetails>
    </Accordion>
  );
}
