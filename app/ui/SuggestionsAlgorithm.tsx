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

const TO_SEE = `Sert à : rien dans l'app pour l'instant (film de la semaine et carte de l'accueil à venir).
Calculée seulement ici, dans l'aperçu.

ENTRÉE  compte, réglages
SORTIE  liste ordonnée de films (20 par défaut dans l'aperçu, 300 au plus)

──── ÉTAPE 0 : le compte (DynamoDB) ────────────────────────────────────────
aimés    ← coups de cœur
vus      ← films vus
àVoir    ← films « à voir »
exclus   ← aimés ∪ vus ∪ àVoir ∪ passés dans le Swipeur     # jamais proposés

──── ÉTAPE 1 : lectures, en parallèle ──────────────────────────────────────
# (a) films de départ, tirés au hasard (tirage fixe dans le dashboard)
départs ← 30 parmi aimés                     (sorte = coup de cœur)
        + 15 parmi (vus − aimés)             (sorte = vu)
        + 15 parmi àVoir                     (sorte = à voir)

EN PARALLÈLE (8 appels TMDB à la fois, réponses gardées 24 h) :
  populaires ← TMDB /discover tri « plus votés », pages 1 à 50       # ≤ 1 000 films, mêmes pour tous
  mieuxNotés ← TMDB /discover tri « mieux notés », ≥ 2 000 votes,
               pages 1 à 10                                           # ≤ 200 films, mêmes pour tous
  POUR chaque départ :
    recos[départ] ← TMDB /movie/{départ}/recommendations page 1       # ≤ 20 films, dans l'ordre TMDB
  manquants ← SAGAS_COMMENCÉES()                                      # voir plus bas
  profil    ← fiches TMDB de 150 films tirés parmi (aimés ∪ vus)
              part de chaque genre, ramenée à 1 pour le genre le plus rangé

# (b) quand (a) est fini, en parallèle
fiches des manquants ← TMDB (fiche de chaque film)
goûtsProches ← GOÛTS_PROCHES(aimés, exclus)                 # voir plus bas
              # pas avant : sur une Lambda neuve, le chargement du modèle
              # ralentissait les lectures TMDB (pages perdues au-delà de 5 s)
suiteDeSaga ← POUR chaque saga : le manquant SORTI le plus ancien     # 1 film par saga

──── ÉTAPE 2 : candidats (sans doublon, un film peut venir de plusieurs sources) ────
candidats ← populaires ∪ mieuxNotés ∪ tous les recos[*] ∪ suiteDeSaga
SI {tasteWeight} > 0 :
  candidats ← candidats ∪ les {tasteCandidates} premiers de goûtsProches

POUR chaque film de recos[départ] au rang r (1 = premier) :
  poidsSorte ← coup de cœur {likedWeight} | vu {seenWeight} | à voir {toWatchWeight}
  film.reco += poidsSorte / (1 + (r − 1) × 0,15)

──── ÉTAPE 3 : filtres, dans cet ordre (le premier qui s'applique est le motif) ────
retirer SI film ∈ exclus                       « déjà rangé ou passé »
retirer SI pas de date de sortie               « sans date »
retirer SI date de sortie > aujourd'hui        « pas encore sorti »
retirer SI pas d'affiche                       « sans affiche »
retirer SI votes TMDB < {minVotes}             « pas assez de votes »

──── ÉTAPE 4 : score de chaque film restant (chaque critère entre 0 et 1) ────
reco         ← film.reco / plus grand film.reco parmi les restants
note         ← borne01((noteTMDB − {qualityFloor}) / ({qualityFull} − {qualityFloor}))
               × borne01(votes / {qualityVotesFull})
âge          ← années depuis la sortie
récence      ← borne01(1 − âge / {recencyYears})
genre        ← plus grande part du profil parmi les genres du film
suite        ← 1 SI film ∈ suiteDeSaga SINON 0
proche       ← score goûts proches du film (0 s'il n'y est pas)
notoriété    ← min(1, log10(votes + 1) / log10(30 001))
déjàVuProb   ← notoriété^{likelySeenPower} × borne01(âge / {likelySeenYears})

score ← {recoWeight} × reco
      + {qualityWeight} × note
      + {recencyWeight} × récence
      + {genreWeight} × genre
      + {sagaNextWeight} × suite
      + {tasteWeight} × proche
      − {likelySeenWeight} × déjàVuProb

trier par score décroissant (égalité : plus petit identifiant TMDB d'abord)

──── ÉTAPE 5 : un seul film par saga ───────────────────────────────────────
liste ← []
POUR chaque film trié, TANT QUE liste n'est pas pleine :
  saga ← SAGA_DE(film)             # lue par lots de 100, voir plus bas
  SI saga déjà dans liste : écarter le film (« écarté pour sa saga »)
  SINON : ajouter le film

──── ÉTAPE 6 : finitions ───────────────────────────────────────────────────
fiches TMDB des films gardés qui viennent de goûtsProches (titre, affiche)
POUR chaque film gardé qui a une saga :
  premier ← le film de la saga ni rangé ni passé, sorti, avec affiche, le plus ancien
  SI premier sort avant le film : remplacer le film par premier (même score)

══════════════════════════════════════════════════════════════════════════════
GOÛTS_PROCHES(aimés, exclus)                     # modèle chargé une fois par Lambda (S3, 4,4 Mo)
  connus ← aimés présents dans le modèle (15 789 films, sortis jusqu'à fin 2023)
  SI connus est vide : rien
  x ← vecteur de la personne (64 nombres) calculé à partir de connus
      # x = (YᵀY + λI + Σ (c−1)·y·yᵀ)⁻¹ · Σ c·y, y = vecteur de chaque film connu
  POUR chaque film du modèle hors exclus : s ← x · vecteur(film)
  garder les 200 meilleurs ; score ← s / s du premier          # 1 = le plus proche
  date, note, votes, genres, affiche oui/non : lus dans le fichier du modèle

SAGAS_COMMENCÉES()
  POUR chaque badge de saga du compte pas complet :
    SI au moins un film de la saga est rangé :
      manquants += films de la saga ni rangés ni passés

SAGA_DE(film)
  table des badges de film → sinon cache des sagas (60 à 120 jours)
  → sinon fiche TMDB (belongs_to_collection), mise en cache`;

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
