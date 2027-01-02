// fr.mjs — the game's French. Each entry is the English exactly as the page or the code has it, and what it is in
// French. Written the way the French pages of sventics.tech are: "vous", « guillemets », the apostrophe ’, numbers as
// the game prints them. Trading words stay the ones French traders use (long, short, stop, range, funding, open
// interest, setup). Sentences avoid a past participle that would have to agree with the player.
//
// The spaces French puts before : ; ? ! % and inside « » are written here as plain spaces and made unbreakable below.

const nb = (s) => s.replace(/ ([:;?!%»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

const WORDS = {
  // ---- the head (the server writes these into /jouer)
  '7tics daily — 3 charts a day. No ticker, no date. Call it.': '7tics daily — 3 graphiques par jour. Sans nom, sans date. À vous.',
  'A daily trading game: three real charts with the name, the date and the price disguised. Go long, short or stay out, manage the trade candle by candle against a ghost, and get rated on how you decided. A new set every day of the year.':
    'Un jeu de trading quotidien : trois vrais graphiques dont le nom, la date et le prix sont masqués. Passez long, short ou passez votre tour, gérez le trade bougie après bougie face à un fantôme, et gagnez un classement qui note votre façon de décider. Trois nouveaux graphiques chaque jour de l’année.',
  '7tics daily — 3 charts a day': '7tics daily — 3 graphiques par jour',
  'Three real charts, disguised. Long, short or stay out. Race your ghost, earn a rating. A new set every day.':
    'Trois vrais graphiques, masqués. Long, short, ou vous passez. Battez votre fantôme, gagnez un classement. Trois nouveaux chaque jour.',
  '3 charts. No ticker. No date. Call it. A chart with a target above and a stop below, and three buttons: go long, go short, stay out.':
    '3 graphiques. Sans nom. Sans date. À vous. Un graphique avec un objectif au-dessus et un stop en dessous, et trois boutons : long, short, passer.',

  // ---- the top bar and the lobby
  '7tics home': 'Accueil 7tics',
  'Sign up': 'S’inscrire',
  Account: 'Compte',
  'Log in': 'Se connecter',
  'Open account': 'Mon compte',
  Sound: 'Son',
  'Change the colours': 'Changer les couleurs',
  'Change the colours (now: {skin})': 'Changer les couleurs (actuelles : {skin})',
  'How it works': 'Comment ça marche',
  Day: 'Jour',
  'of 365': 'sur 365',
  'of {n}': 'sur {n}',
  '3 charts.': '3 graphiques.',
  'No ticker.': 'Sans nom.',
  'No date.': 'Sans date.',
  'Call it.': 'À vous.',
  'Real markets, disguised: Bitcoin, Ethereum, HYPE, gold, oil, the Nasdaq, big stocks. Go long, go short, or stay out. Then work the trade, candle by candle.':
    'De vrais marchés, masqués : Bitcoin, Ethereum, HYPE, l’or, le pétrole, le Nasdaq, de grandes actions. Passez long, passez short, ou passez votre tour. Puis gérez le trade, bougie après bougie.',
  'Loading…': 'Chargement…',
  'Learn to play': 'Apprendre à jouer',
  "Today's three charts": 'Les trois graphiques du jour',
  "Today's three": 'Les trois du jour',
  'A day you missed': 'Un jour manqué',
  'The quick one': 'Le rapide',
  'The middle one': 'Le moyen',
  'The big one': 'Le grand',
  '15m candles': 'bougies 15\u00a0min',
  '1h candles': 'bougies 1\u00a0h',
  '4h candles': 'bougies 4\u00a0h',
  'Up next': 'À suivre',
  'Not filled': 'Non exécuté',
  Passed: 'Passé',
  'See your result': 'Voir votre résultat',
  'Continue chart {n} of 3': 'Continuer le graphique {n} sur 3',
  'Play chart {n} of 3': 'Jouer le graphique {n} sur 3',
  'Play day {n}': 'Jouer le jour {n}',
  "Play today's charts": 'Jouer les graphiques du jour',
  'Play today’s charts': 'Jouer aujourd’hui',   // the button that ends the lesson: half the width of a phone
  'A day played late fills its square, but not your streak.': 'Un jour joué en retard remplit sa case, mais pas votre série.',
  "That day hasn't started yet.": 'Ce jour n’a pas encore commencé.',
  "Couldn't load the charts. Try again in a moment.": 'Impossible de charger les graphiques. Réessayez dans un instant.',
  "Couldn't load the charts.": 'Impossible de charger les graphiques.',
  'Your rating and your ghost': 'Votre classement et votre fantôme',
  'Your rating': 'Votre classement',
  '1200 give or take 500, provisional (0 of 50 rounds)': '1200 à 500 près, provisoire (0 manche sur 50)',
  'Race your ghost.': 'Battez votre fantôme.',
  'It takes your entry and your stop, never adds, never flinches. You are rated on how you decided, not on what the chart did next.':
    'Il prend votre entrée et votre stop, ne renforce jamais, ne bronche jamais. Votre classement note votre façon de décider, pas ce que le graphique a fait ensuite.',
  'The year': 'L’année',
  '{year}, day by day': '{year}, jour par jour',
  '{n} of {of} played': '{n} sur {of} joués',
  'Your record': 'Votre bilan',
  Streak: 'Série',
  'Best streak': 'Meilleure série',
  'All rounds': 'Toutes les manches',
  'Play this day': 'Jouer ce jour',
  'See this day': 'Voir ce jour',
  'Play this day late': 'Jouer ce jour en retard',
  '{day}, today': '{day}, aujourd’hui',
  '{day}, not played yet': '{day}, pas encore joué',
  '{day}: {r}': '{day} : {r}',
  '{day}: not played': '{day} : non joué',
  'Up day': 'Jour gagnant',
  'Down day': 'Jour perdant',
  Flat: 'À zéro',
  Today: 'Aujourd’hui',
  'Played late': 'Joué en retard',
  'How a round goes': 'Le déroulement d’une manche',
  'Read it': 'Lisez',
  '96 candles of a real market. No name, no date, a made-up price.': '96 bougies d’un vrai marché. Pas de nom, pas de date, un prix inventé.',
  'Call it': 'Décidez',
  'Long, short or stay out. Your stop is where you are wrong: it always costs 1R. Name what you see.':
    'Long, short, ou vous passez. Votre stop est l’endroit où vous avez tort : il coûte toujours 1R. Nommez ce que vous voyez.',
  'Work it': 'Gérez',
  '84 candles run. Hold, add, move the stop, or get out and say why. A ghost runs beside you.':
    '84 bougies défilent. Tenez, renforcez, déplacez le stop, ou sortez et dites pourquoi. Un fantôme court à vos côtés.',
  'Get rated': 'Le classement',
  'Three quarters for how you decided, one quarter for how it came out. Then the reveal.':
    'Trois quarts pour votre façon de décider, un quart pour le résultat. Puis la révélation.',
  'Like reading charts?': 'Vous aimez lire les graphiques ?',
  'voldesk is our order-flow desk for crypto.': 'voldesk est notre desk d’order flow pour la crypto.',
  'See voldesk': 'Voir voldesk',
  'The charts are real 15-minute, 1-hour and 4-hour candles of perpetual futures on liquid crypto, stocks, index funds and commodities, picked by a rule that reads only the candles you are shown. Stock and commodity charts are drawn without their weekends. No meme coins. Scores are in R with no fees or slippage. It is a game: nothing here is a signal or financial advice, and a rating here says nothing about results with real money.':
    'Les graphiques sont de vraies bougies de 15 minutes, 1 heure et 4 heures de contrats perpétuels sur des cryptos liquides, des actions, des fonds indiciels et des matières premières, choisies par une règle qui ne lit que les bougies qui vous sont montrées. Les graphiques d’actions et de matières premières sont tracés sans leurs week-ends. Pas de meme coins. Les scores sont en R, sans frais ni slippage. C’est un jeu : rien ici n’est un signal ni un conseil financier, et un classement ici ne dit rien des résultats avec de l’argent réel.',
  'Your record and your rating are kept in this browser only.': 'Votre bilan et votre classement sont conservés uniquement dans ce navigateur.',
  'Your record and your rating are kept with your account, and in this browser.': 'Votre bilan et votre classement sont conservés avec votre compte, et dans ce navigateur.',
  'Your record and your rating are kept in this browser only, unless you make an account.': 'Votre bilan et votre classement sont conservés uniquement dans ce navigateur, sauf si vous créez un compte.',

  // ---- a round: the bar and the chart
  'Back to the lobby': 'Retour à l’accueil',
  'Chart 1 of 3': 'Graphique 1/3',
  'Chart {n} of 3': 'Graphique {n}/3',
  'Chart {n} of 3, {tf}': 'Graphique {n} sur 3, {tf}',
  Practice: 'Entraînement',
  'Same chart again': 'Le même graphique',
  'Practice: not rated': 'Entraînement : non classé',
  'What was known beside the chart (M)': 'Ce qu’on savait à côté du graphique (M)',
  More: 'Plus',
  'Zoom, drag, draw, change timeframe': 'Zoom, tracés, unités de temps',
  'How?': 'Comment ?',
  'The disguised chart: candles, a price axis on the right, and the box of your plan: the entry, the stop and the target':
    'Le graphique masqué : des bougies, une échelle de prix à droite, et le cadre de votre plan : l’entrée, le stop et l’objectif',
  'Timeframe of this chart': 'Unité de temps de ce graphique',
  'The round is played in these candles, whatever is shown': 'La manche se joue dans ces bougies, quoi qui soit affiché',
  'Joined from the candles so far: the last one is still forming': 'Assemblée à partir des bougies déjà passées : la dernière est encore en formation',
  'Drawing tools': 'Outils de tracé',
  'Draw on the chart': 'Tracer sur le graphique',
  'Draw a level': 'Tracer un niveau',
  'Level (V)': 'Niveau (V)',
  'Draw a trend line': 'Tracer une ligne de tendance',
  'Trend line (T)': 'Ligne de tendance (T)',
  'Draw a box': 'Tracer un rectangle',
  'Box (B)': 'Rectangle (B)',
  'Take back the last change to the drawings': 'Annuler le dernier changement des tracés',
  'Take back (Z)': 'Annuler (Z)',
  'Remove this drawing': 'Supprimer ce tracé',
  'Remove this one (Delete)': 'Supprimer celui-ci (Suppr)',
  'Clean every drawing off the chart': 'Effacer tous les tracés du graphique',
  'Clean the chart (E)': 'Tout effacer (E)',
  'Show a longer timeframe under this chart': 'Afficher une unité de temps plus longue sous ce graphique',
  'A second chart': 'Un second graphique',
  'Reset view': 'Recentrer',
  'The same market in longer candles': 'Le même marché en bougies plus longues',
  'What was known beside the chart': 'Ce qu’on savait à côté du graphique',
  'Beside the chart': 'À côté du graphique',
  'Level: tap the chart where it goes.': 'Niveau : touchez le graphique là où il va.',
  'Trend line: drag from one end to the other, or tap both.': 'Ligne de tendance : glissez d’un bout à l’autre, ou touchez les deux.',
  'Box: drag across it, or tap two corners.': 'Rectangle : glissez en travers, ou touchez deux coins.',
  'The chart holds {n} drawings. Take one off first.': 'Le graphique contient {n} tracés. Retirez-en un d’abord.',
  'In a trade the round slows near what you draw, and stops to ask when the price gets there.':
    'En trade, la manche ralentit près de ce que vous tracez, et s’arrête pour demander quand le prix y arrive.',
  'A longer timeframe is under the chart. Its buttons change which one.': 'Une unité de temps plus longue est sous le graphique. Ses boutons changent laquelle.',
  // what the chart writes on itself
  'First stop': 'Premier stop',
  In: 'Entrée',
  'Waits here': 'Attend ici',
  'In here': 'Entrée ici',
  'Stop keeps +{r}R': 'Le stop garde +{r}R',
  'Stop at your entry': 'Stop à votre entrée',
  'Stop costs {r}R': 'Le stop coûte {r}R',
  'Wrong here: costs {r}': 'Tort ici : coûte {r}',
  'Target +{r}R': 'Objectif +{r}R',
  'Ghost out': 'Sortie du fantôme',
  'You out': 'Votre sortie',
  start: 'départ',
  now: 'présent',

  // ---- choosing
  'Long, short, or stay out?': 'Long, short, ou vous passez ?',
  'Go short': 'Short',
  'Stay out': 'Passer',
  'Go long': 'Long',
  long: 'long',
  short: 'short',
  'stay out': 'passer',
  timeframe: 'unité de temps',
  draw: 'tracer',
  more: 'plus',
  '{ghost} runs beside you.': '{ghost} court à vos côtés.',

  // ---- the plan
  Entry: 'Entrée',
  Stop: 'Stop',
  ', costs 1R': ', coûte 1R',
  'Stop closer to the entry': 'Stop plus près de l’entrée',
  'Stop further from the entry': 'Stop plus loin de l’entrée',
  Target: 'Objectif',
  None: 'Aucun',
  'at the price now': 'au prix actuel',
  'waits for the price': 'attend le prix',
  '{n} candles away': 'à {n} bougies',
  '{n} candles: inside the noise': '{n} bougies : dans le bruit',
  '{n} candles: too far to be wrong': '{n} bougies : trop loin pour avoir tort',
  'out by hand': 'sortie à la main',
  'Go in, naming what you see on the chart': 'Entrer en nommant ce que vous voyez sur le graphique',
  Breakout: 'Cassure',
  Pullback: 'Repli',
  'Range edge': 'Bord de range',
  'False break': 'Fausse cassure',
  breakout: 'cassure',
  pullback: 'repli',
  'range edge': 'bord de range',
  'false break': 'fausse cassure',
  ' and ': ' et ',
  '{side} because of {list}': '{side} sur {list}',
  '{side} because…': '{side} parce que…',
  'One more tap goes in with these; hold a reason, or shift and click, to add or take one out. Three at most.':
    'Un appui de plus et vous entrez avec celles-ci ; maintenez une raison, ou Maj et clic, pour en ajouter ou en retirer une. Trois au plus.',
  'Drag your entry, stop and target first: that is the plan. One tap on a reason goes in with it; hold it to name more than one.':
    'Faites d’abord glisser votre entrée, votre stop et votre objectif : c’est le plan. Un appui sur une raison et vous entrez avec ; maintenez-la pour en nommer plusieurs.',
  'Go back': 'Retour',
  'Go in': 'Entrer',
  'Go in, no reason': 'Sans raison',
  'go in with a reason': 'entrer avec une raison',
  'Shift 1–4': 'Maj 1–4',
  'name it only': 'la nommer seulement',
  Enter: 'Entrée',
  'go in': 'entrer',
  Esc: 'Échap',
  'go back': 'retour',
  'move the stop': 'déplacer le stop',
  'Three reasons at most': 'Trois raisons au plus',
  'Three reasons at most: Enter goes in with those': 'Trois raisons au plus : Entrée part avec celles-là',
  'The stop has to be on the losing side of the entry': 'Le stop doit être du côté perdant de l’entrée',
  'Your order waits at {px}': 'Votre ordre attend à {px}',
  'One tap on a reason goes in with it. Hold a reason down to name more than one, up to three.':
    'Un appui sur une raison et vous entrez avec. Maintenez une raison appuyée pour en nommer plusieurs, trois au plus.',
  'Drag a line to change the plan, or the inside of the box to move all of it. Red is where you are wrong: it always costs 1R.':
    'Faites glisser une ligne pour changer le plan, ou l’intérieur du cadre pour tout déplacer. Le rouge est l’endroit où vous avez tort : il coûte toujours 1R.',

  // ---- in the trade
  Speed: 'Vitesse',
  Auto: 'Auto',
  '0 of 84 candles': 'Bougie 0 sur 84',
  '{n} of {of} candles': 'Bougie {n} sur {of}',
  Pause: 'Pause',
  Hold: 'Tenir',
  'Get out': 'Sortir',
  'Add to it': 'Renforcer',
  'Take the order off': 'Retirer l’ordre',
  'Try short': 'Retenter short',
  'See the result': 'Voir le résultat',
  'Try long': 'Retenter long',
  Space: 'Espace',
  pause: 'pause',
  'get out': 'sortir',
  add: 'renforcer',
  'move the stop, or drag it on the chart': 'déplacer le stop, ou le faire glisser sur le graphique',
  'The stop stays on the losing side of the price': 'Le stop reste du côté perdant du prix',
  'In at {px}': 'Entrée à {px}',
  You: 'Vous',
  Ghost: 'Fantôme',
  'Ghost {r}': 'Fantôme {r}',

  // ---- why out
  'At the target': 'À l’objectif',
  'The trend broke': 'La tendance a cassé',
  'It took too long': 'C’était trop long',
  'For comfort': 'Par confort',
  'Skip this': 'Ne pas répondre',
  'pick an answer': 'choisir une réponse',

  // ---- the reveal
  'Target hit': 'Objectif atteint',
  'Stopped out': 'Stop touché',
  "Time's up": 'Temps écoulé',
  'Out: trend broke': 'Sortie : tendance cassée',
  'Out by hand': 'Sortie à la main',
  'Stayed out': 'Tour passé',
  'Stop kept it': 'Gain gardé par le stop',
  Out: 'Sortie',
  'Practice: this chart is not rated.': 'Entraînement : ce graphique n’est pas classé.',
  'Practice: the same chart again is not rated.': 'Entraînement : rejouer le même graphique n’est pas classé.',
  'It was': 'C’était',
  'Plot twist: you saw it upside down.': 'Coup de théâtre : vous l’avez vu à l’envers.',
  'TradFi: the weekend is not drawn.': 'TradFi : le week-end n’est pas tracé.',
  'This was during {note}.': 'À ce moment-là : {note}.',
  'Replay this chart': 'Rejouer',
  'Next chart': 'Suivant',
  'See your day': 'Votre journée',

  // ---- the day's result
  'Rating before': 'Classement avant',
  'Rating now': 'Classement actuel',
  'no change': 'inchangé',
  W: 'G',
  L: 'P',
  'Played late: it fills the square, not the streak.': 'Joué en retard : cela remplit la case, pas la série.',
  '{n} days in a row': '{n} jours d’affilée',
  'Day one of a streak': 'Premier jour d’une série',
  'Take one thing along': 'Une chose à retenir',
  'shown upside down': 'montré à l’envers',
  'Next 3 charts in {time}': 'Les 3 prochains graphiques dans {time}',
  "That was a late one. Today's three are waiting.": 'C’était un jour en retard. Les trois du jour vous attendent.',
  'Share result': 'Partager le résultat',
  'Save picture': 'Enregistrer l’image',
  'Copied. Go post it.': 'Copié. Allez le publier.',
  "You're playing as a guest, so this rating lives in this browser only.": 'Vous jouez en invité : ce classement n’existe donc que dans ce navigateur.',
  'Sign up to keep it': 'Inscrivez-vous pour le garder',
  'See the year': 'Voir l’année',
  // the picture to post
  'Rating {move}': 'Classement {move}',
  '3 charts a day. No ticker, no date.': '3 graphiques par jour. Sans nom, sans date.',
  '7tics.com/play': '7tics.com/jouer',

  // ---- learn to play (learn.mjs)
  'Skip the lesson': 'Passer la leçon',
  Next: 'Suivant',
  'Got it': 'Compris',
  Done: 'Terminé',
  'Couldn’t load the practice chart. Try again in a moment.': 'Impossible de charger le graphique d’entraînement. Réessayez dans un instant.',
  'This is a price chart': 'Ceci est un graphique de prix',
  'Each bar is a candle: what the price did in one stretch of time, here 15 minutes. One in the colour of the “Go long” button ended higher than it began; one in the colour of “Go short” ended lower. The thin lines show how far the price reached on the way.':
    'Chaque barre est une bougie : ce que le prix a fait pendant un laps de temps, ici 15 minutes. Une bougie de la couleur du bouton « Long » a fini plus haut qu’elle n’a commencé ; une bougie de la couleur de « Short » a fini plus bas. Les traits fins montrent jusqu’où le prix est allé en chemin.',
  'The chart stops at now': 'Le graphique s’arrête au présent',
  'It is a real market, but you are not told which, or when. The right edge is the present: what comes after it, nobody at the time knew either. You decide with what you can see.':
    'C’est un vrai marché, mais on ne vous dit ni lequel, ni quand. Le bord droit est le présent : ce qui vient après, personne ne le savait non plus à l’époque. Vous décidez avec ce que vous voyez.',
  'Your first decision': 'Votre première décision',
  'Go long if you think the price will rise from here. Go short if you think it will fall. Stay out is a real answer too: nobody has to trade every chart. Pick one to go on.':
    'Passez long si vous pensez que le prix va monter à partir d’ici. Passez short si vous pensez qu’il va baisser. Passer est aussi une vraie réponse : personne n’est obligé de trader chaque graphique. Choisissez pour continuer.',
  'A trade is a plan of three lines': 'Un trade est un plan en trois lignes',
  '“In here” is your entry: where you get in. “Wrong here” is your stop: the price at which you admit you were wrong and get out. “Target” is where you take the win. Drag any of them on the chart.':
    '« Entrée ici » est votre entrée : là où vous entrez. « Tort ici » est votre stop : le prix auquel vous admettez avoir eu tort et sortez. « Objectif » est l’endroit où vous prenez le gain. Faites glisser chacune sur le graphique.',
  'What 1R means': 'Ce que veut dire 1R',
  'R is how this game counts. 1R is what you lose when the stop is hit, however far away you put it. A target at 2R pays twice what you risked. You are scored in R, never in money.':
    'R est l’unité de compte de ce jeu. 1R est ce que vous perdez quand le stop est touché, quelle que soit sa distance. Un objectif à 2R rapporte deux fois ce que vous avez risqué. Votre score est en R, jamais en argent.',
  'Say why, and you are in': 'Dites pourquoi, et vous êtes en position',
  'Tap what you see. Breakout: the price pushes through a level. Pullback: a dip inside a move. Range edge: the price is at the edge of a sideways stretch. False break: it broke a level and came straight back. A reason the chart does not show is marked down; “Go in, no reason” is allowed.':
    'Touchez ce que vous voyez. Cassure : le prix franchit un niveau. Repli : un creux à l’intérieur d’un mouvement. Bord de range : le prix est au bord d’une zone sans direction. Fausse cassure : il a cassé un niveau et est revenu aussitôt. Une raison que le graphique ne montre pas est pénalisée ; « Sans raison » est permis.',
  'Your order waits': 'Votre ordre attend',
  'Your entry is away from the price, so the order waits for the price to come to it. If it never does, nothing is lost and nothing is judged.':
    'Votre entrée est éloignée du prix, donc l’ordre attend que le prix vienne à lui. S’il ne vient jamais, rien n’est perdu et rien n’est jugé.',
  'You are in': 'Vous êtes en position',
  'The candles now run on their own. The number on the left is your result so far, in R: it moves with every candle. The round slows down when the price comes near one of your lines.':
    'Les bougies défilent maintenant toutes seules. Le nombre à gauche est votre résultat pour l’instant, en R : il bouge à chaque bougie. La manche ralentit quand le prix approche d’une de vos lignes.',
  'The ghost': 'Le fantôme',
  'A ghost took the same trade and follows one fixed rule. You are compared with it, so a lucky chart does not make you look good and an unlucky one does not make you look bad.':
    'Un fantôme a pris le même trade et suit une seule règle fixe. On vous compare à lui : un graphique chanceux ne vous avantage donc pas, et un graphique malchanceux ne vous pénalise pas.',
  'You can act at any time': 'Vous pouvez agir à tout moment',
  'Pause to think. Get out ends the trade now. Add to it puts more on, which only makes sense while the trade is working. You can also drag the stop on the chart: closer to keep a gain is fine, further away is marked down.':
    '« Pause » pour réfléchir. « Sortir » termine le trade tout de suite. « Renforcer » ajoute à la position, ce qui n’a de sens que si le trade fonctionne. Vous pouvez aussi faire glisser le stop sur le graphique : le rapprocher pour garder un gain est très bien, l’éloigner est pénalisé.',
  'The round stops and asks': 'La manche s’arrête et demande',
  'A few times the round stops: still the plan? Hold keeps everything as it is. It is a moment to think, not a sign that something is wrong.':
    'Quelques fois, la manche s’arrête : toujours le plan ? « Tenir » garde tout en l’état. C’est un moment pour réfléchir, pas le signe que quelque chose ne va pas.',
  'You are out': 'Vous êtes dehors',
  'That trade is over. You can try again on this chart or see the result. A third try at the same idea is marked down.':
    'Ce trade est terminé. Vous pouvez retenter sur ce graphique ou voir le résultat. Un troisième essai sur la même idée est pénalisé.',
  'Why did you get out?': 'Pourquoi cette sortie ?',
  'You left by hand, so say why. The chart is checked for it: “at the target” with the price nowhere near it is marked down. “For comfort” is honest, and costs a little.':
    'Vous avez coupé à la main, alors dites pourquoi. Le graphique est vérifié : « À l’objectif » avec le prix loin de celui-ci est pénalisé. « Par confort » est honnête, et coûte un peu.',
  'You stayed out': 'Vous avez passé',
  'That is a real decision, and the game says whether there was something to take. To see the rest of the lesson, replay this chart and take a trade.':
    'C’est une vraie décision, et le jeu dit s’il y avait quelque chose à prendre. Pour voir la suite de la leçon, rejouez ce graphique et prenez un trade.',
  'The result': 'Le résultat',
  'This is what your trade made, in R, and under it what the ghost made from the same entry. “What mattered most” is about your decisions, not about the money.':
    'Voici ce que votre trade a fait, en R, et en dessous ce que le fantôme a fait avec la même entrée. « Ce qui a le plus compté » parle de vos décisions, pas de l’argent.',
  'You start at 1200. The rating goes up for sound decisions and down for the mistakes the game names, whether or not the trade made money. This practice chart is not rated.':
    'Vous commencez à 1200. Le classement monte pour les décisions saines et baisse pour les erreurs que le jeu nomme, que le trade ait gagné ou non. Ce graphique d’entraînement n’est pas classé.',
  'What it was': 'Ce que c’était',
  'Only now are you told the market and the dates. Every day has three new charts, the same for everyone who plays.':
    'Ce n’est que maintenant qu’on vous dit le marché et les dates. Chaque jour a trois nouveaux graphiques, les mêmes pour tous ceux qui jouent.',
  'That is the game': 'Voilà le jeu',
  'The timeframe buttons, the drawing tools and More are there when you want them, and “How?” explains each. You do not need them to start.':
    'Les boutons d’unité de temps, les outils de tracé et « Plus » sont là quand vous les voulez, et « Comment ? » explique chacun. Vous n’en avez pas besoin pour commencer.',

  // ---- beside the chart (more.mjs)
  Close: 'Fermer',
  "Real figures from this chart's own dates, in general words until the reveal. They change as the candles run. Context, not a signal, and no part of your rating. The round waits while this is open.":
    'De vrais chiffres aux dates mêmes de ce graphique, en termes généraux jusqu’à la révélation. Ils changent au fil des bougies. Du contexte, pas un signal, et rien qui compte pour votre classement. La manche attend tant que ceci est ouvert.',
  Stocks: 'Actions',
  Indexes: 'Indices',
  Metals: 'Métaux',
  Energy: 'Énergie',
  '{name}: {why}': '{name} : {why}',
  'Not stored for this stretch.': 'Non conservé pour cette période.',
  Market: 'Marché',
  Funding: 'Funding',
  Positions: 'Positions',
  Flow: 'Flux',
  Options: 'Options',
  Reports: 'Publications',
  ' Its company’s report dates are not stored.': ' Les dates de résultats de l’entreprise ne sont pas conservées.',
  'Neither side is paying the other.': 'Aucun côté ne paie l’autre.',
  'less than usual': 'moins que d’habitude',
  'about as much as usual': 'à peu près comme d’habitude',
  'more than usual': 'plus que d’habitude',
  'far more than usual': 'bien plus que d’habitude',
  'Longs are paying shorts': 'Les longs paient les shorts',
  'Shorts are paying longs': 'Les shorts paient les longs',
  '{who}, {much} for this market.': '{who}, {much} pour ce marché.',
  'They price in {what} for this market.': 'Elles anticipent {what} pour ce marché.',
  'a bigger move than usual': 'un mouvement plus grand que d’habitude',
  'a smaller move than usual': 'un mouvement plus petit que d’habitude',
  'about the usual move': 'à peu près le mouvement habituel',
  'open interest {oi}, price {px}': 'open interest {oi}, prix {px}',
  up: 'en hausse',
  down: 'en baisse',
  flat: 'stable',
  'more accounts long than usual': 'plus de comptes longs que d’habitude',
  'fewer accounts long than usual': 'moins de comptes longs que d’habitude',
  'about as many accounts long as usual': 'à peu près autant de comptes longs que d’habitude',
  '; ': ' ; ',
  'Over the last hour {what} at the market.': 'Sur la dernière heure, {what} au marché.',
  'more was bought than sold': 'il s’est acheté plus qu’il ne s’est vendu',
  'more was sold than bought': 'il s’est vendu plus qu’il ne s’est acheté',
  'about as much was bought as sold': 'il s’est acheté à peu près autant qu’il s’est vendu',
  'No funding fell due while you were in.': 'Aucun funding n’est arrivé à échéance pendant que vous étiez en position.',
  'The funding due while you were in was under 0.05R: it did not matter.': 'Le funding dû pendant que vous étiez en position était inférieur à 0.05R : il n’a pas compté.',
  'The funding due while you were in would have cost you {r}R; your result leaves it out.': 'Le funding dû pendant que vous étiez en position vous aurait coûté {r}R ; votre résultat n’en tient pas compte.',
  'The funding due while you were in would have earned you {r}R; your result leaves it out.': 'Le funding dû pendant que vous étiez en position vous aurait rapporté {r}R ; votre résultat n’en tient pas compte.',
  // whether the market behind a share, a fund, a metal or an energy contract is open (tools/daily/lib/hours.mjs)
  'its stock exchange is closed for the weekend': 'sa bourse est fermée pour le week-end',
  'its stock exchange is closed for a US holiday': 'sa bourse est fermée pour un jour férié américain',
  'its stock exchange is not open yet: thin early trading only': 'sa bourse n’est pas encore ouverte, peu d’échanges avant l’ouverture',
  'its stock exchange is shut early today: thin late trading only': 'sa bourse a fermé plus tôt aujourd’hui, peu d’échanges après la clôture',
  'its stock exchange is shut: thin late trading only': 'sa bourse est fermée, peu d’échanges après la clôture',
  'its stock exchange is closed for the night': 'sa bourse est fermée pour la nuit',
  'the shares in it are closed for the weekend': 'ses actions sont fermées pour le week-end',
  'the shares in it are closed for a US holiday': 'ses actions sont fermées pour un jour férié américain',
  'the shares in it are not open yet: thin early trading only': 'ses actions ne sont pas encore ouvertes, peu d’échanges avant l’ouverture',
  'the shares in it are shut early today: thin late trading only': 'ses actions ont fermé plus tôt aujourd’hui, peu d’échanges après la clôture',
  'the shares in it are shut: thin late trading only': 'ses actions sont fermées, peu d’échanges après la clôture',
  'the shares in it are closed for the night': 'ses actions sont fermées pour la nuit',
  'its futures market is closed for the weekend': 'son marché à terme est fermé pour le week-end',
  'its futures market is closed for a holiday': 'son marché à terme est fermé pour un jour férié',
  'its futures market has its daily pause': 'son marché à terme fait sa pause quotidienne',
  'a US holiday: thin trading': 'jour férié américain, peu d’échanges',
  'the eve of a US holiday: thin trading': 'veille d’un jour férié américain, peu d’échanges',

  // ---- what a market is called at the reveal, where the name is a word (tools/daily/lib/lore.mjs)
  Gold: 'Or',
  Silver: 'Argent',
  Copper: 'Cuivre',
  'Crude oil': 'Pétrole brut',
  'Natural gas': 'Gaz naturel',
  // and the days the whole market remembers
  'the covid crash of march 2020': 'le krach du covid de mars 2020',
  "bitcoin's third halving": 'le troisième halving de bitcoin',
  'the day tesla said it had bought bitcoin': 'le jour où tesla a annoncé avoir acheté du bitcoin',
  'the day coinbase went public': 'le jour de l’entrée en bourse de coinbase',
  'the may 19, 2021 crash': 'le krach du 19 mai 2021',
  'the day bitcoin became legal tender in el salvador': 'le jour où le bitcoin a eu cours légal au salvador',
  "the day of bitcoin's 2021 high": 'le jour du sommet 2021 du bitcoin',
  'the december 4, 2021 flash crash': 'le krach éclair du 4 décembre 2021',
  'the terra / luna collapse': 'l’effondrement de terra / luna',
  'the day celsius froze withdrawals': 'le jour où celsius a gelé les retraits',
  'the ethereum merge': 'le merge d’ethereum',
  'the week ftx collapsed': 'la semaine de l’effondrement de ftx',
  'the silicon valley bank weekend': 'le week-end de la silicon valley bank',
  'the day of the false etf-approval headline': 'le jour de la fausse annonce d’approbation des etf',
  'the spot bitcoin etf approval': 'l’approbation des etf bitcoin spot',
  "bitcoin's fourth halving": 'le quatrième halving de bitcoin',
  'the august 5, 2024 global sell-off': 'le décrochage mondial du 5 août 2024',
  'the 2024 US election': 'l’élection américaine de 2024',
  'the day bitcoin first crossed $100k': 'le jour où le bitcoin a franchi 100 000 $ pour la première fois',
  'the day of the bybit hack': 'le jour du piratage de bybit',
  'the april 2025 tariff shock': 'le choc des droits de douane d’avril 2025',
  'the october 10, 2025 liquidation cascade': 'la cascade de liquidations du 10 octobre 2025',

  // ---- how it works (the sheet)
  'New to trading?': 'Vous débutez en trading ?',
  // the link is kept short: a button's words do not break across lines with the sentence around it
  'Learn to play on a practice chart': 'Apprenez à jouer',
  ': every piece is explained as it comes up, and nothing is rated.': ' sur un graphique d’entraînement : chaque élément est expliqué quand il apparaît, et rien n’est classé.',
  'Three charts a day.': 'Trois graphiques par jour.',
  'Real candles from real markets: Bitcoin, Ethereum, HYPE and other liquid crypto, and TradFi such as gold, oil, the Nasdaq and big stocks. The name, the date and the price are disguised, and some charts are shown upside down.':
    'De vraies bougies de vrais marchés : Bitcoin, Ethereum, HYPE et d’autres cryptos liquides, et de la TradFi comme l’or, le pétrole, le Nasdaq et de grandes actions. Le nom, la date et le prix sont masqués, et certains graphiques sont montrés à l’envers.',
  'Long, short, or stay out.': 'Long, short, ou vous passez.',
  'Pick a side and three lines appear: your entry, your stop behind the last swing, and a target at 2R. Drag them. The stop is where you are wrong, and it always costs 1R: the whole risk of the round. Drag the entry away from the price and your order waits for the price to come to it.':
    'Choisissez un sens et trois lignes apparaissent : votre entrée, votre stop derrière le dernier creux ou sommet, et un objectif à 2R. Faites-les glisser. Le stop est l’endroit où vous avez tort, et il coûte toujours 1R : tout le risque de la manche. Éloignez l’entrée du prix et votre ordre attend que le prix vienne à lui.',
  'Say why.': 'Dites pourquoi.',
  'One tap on what you see (a breakout, a pullback, a range edge, a false break) goes in with it. The chart is checked for it. Naming nothing is allowed.':
    'Un appui sur ce que vous voyez (une cassure, un repli, un bord de range, une fausse cassure) et vous entrez avec. Le graphique est vérifié. Ne rien nommer est permis.',
  'Work the trade.': 'Gérez le trade.',
  '84 candles run, slower when the price is near one of your lines. At any time you can hold, get out, move the stop, or add. The round also stops and asks a few times: still the plan?':
    '84 bougies défilent, plus lentement quand le prix approche d’une de vos lignes. À tout moment vous pouvez tenir, sortir, déplacer le stop ou renforcer. La manche s’arrête aussi quelques fois pour demander : toujours le plan ?',
  'Out by hand? Say why.': 'Sortie à la main ? Dites pourquoi.',
  'At the target, the trend broke, it took too long, or for comfort. The reason is checked against the chart.':
    'À l’objectif, la tendance a cassé, c’était trop long, ou par confort. La raison est vérifiée sur le graphique.',
  'The reveal.': 'La révélation.',
  'What mattered most, what the ghost made, how your rating moved, and only then what the chart was.':
    'Ce qui a le plus compté, ce que le fantôme a fait, comment votre classement a bougé, et seulement ensuite ce qu’était le graphique.',
  'A ghost takes your entry and your stop and then follows one fixed rule, named before the round starts. The no-add ghost holds to the stop or the end of the round. The patient ghost gets out at 2R. After enough clean rounds, your best self gets out where your own clean rounds did. You race it in R.':
    'Un fantôme prend votre entrée et votre stop, puis suit une seule règle fixe, annoncée avant le début de la manche. Le fantôme sans renfort tient jusqu’au stop ou jusqu’à la fin de la manche. Le fantôme patient sort à 2R. Après assez de manches propres, le meilleur de vous-même sort là où vos manches propres sont sorties. Vous faites la course en R.',
  'The rating': 'Le classement',
  'The rating is three quarters how you decided and one quarter how it came out. A clean loss can still lift it; a lucky win cannot carry a broken rule. It starts at 1200 and is provisional for your first 50 rounds. Staying out with nothing on the chart changes nothing; staying out of a setup is one small step down.':
    'Le classement tient pour trois quarts à votre façon de décider et pour un quart au résultat. Une perte propre peut quand même le faire monter ; un gain chanceux ne rattrape pas une règle enfreinte. Il commence à 1200 et reste provisoire pendant vos 50 premières manches. Passer quand il n’y a rien sur le graphique ne change rien ; passer alors qu’il y avait un setup coûte un petit cran.',
  "What marks a round down: adding while the trade is losing, an add outside the plan, more at risk than the round allows, moving the stop further away, getting out with nothing on the chart for it, a third try at the same idea, a stop inside the market's own noise or too far away to be wrong, going against the move with nothing there, and naming a reason the chart did not show.":
    'Ce qui pénalise une manche : renforcer quand le trade perd, un renfort hors plan, plus de risque que la manche ne le permet, éloigner le stop, sortir sans rien sur le graphique pour le justifier, un troisième essai sur la même idée, un stop dans le bruit du marché ou trop loin pour avoir tort, aller contre le mouvement sans rien pour l’appuyer, et nommer une raison que le graphique ne montrait pas.',
  'An add is sound when the trade is already working, it is made at a level, the stop has been moved up behind it, all the open risk stays inside 1R, and the 2R line is not already close.':
    'Un renfort est sain quand le trade fonctionne déjà, qu’il est fait à un niveau, que le stop a été rapproché derrière lui, que tout le risque ouvert reste dans 1R, et que la ligne des 2R n’est pas déjà proche.',
  'What can I do with the chart?': 'Que puis-je faire avec le graphique ?',
  'The plan is one box: green to the target, red to the stop. Drag a line to change it, or the inside of the box to move the whole plan. In a trade only the stop still moves.':
    'Le plan est un seul cadre : vert jusqu’à l’objectif, rouge jusqu’au stop. Faites glisser une ligne pour la changer, ou l’intérieur du cadre pour déplacer tout le plan. Une fois en trade, seul le stop bouge encore.',
  'Before a trade you say why: one tap on a reason goes in with it. To name more than one, up to three, hold a reason down (or shift and click, or shift with its number key): it joins the sentence without going in, and Enter or Go in then goes with all of them. Each reason you name is checked against the chart.':
    'Avant un trade, vous dites pourquoi : un appui sur une raison et vous entrez avec. Pour en nommer plusieurs, trois au plus, maintenez une raison appuyée (ou Maj et clic, ou Maj avec sa touche chiffre) : elle rejoint la phrase sans entrer, et Entrée ou « Entrer » part alors avec toutes. Chaque raison nommée est vérifiée sur le graphique.',
  "What you cannot do is look past now, or look anything up: there is no ticker, no date and no news beyond what More says, and the candles are the same for everyone who plays today. A longer candle that is still forming is made only of the candles that have ended. Some rounds have fewer timeframes: that market's history did not reach back far enough.":
    'Ce que vous ne pouvez pas faire, c’est regarder au-delà du présent, ni chercher quoi que ce soit : il n’y a ni nom, ni date, ni actualité en dehors de ce que dit « Plus », et les bougies sont les mêmes pour tous ceux qui jouent aujourd’hui. Une bougie longue encore en formation n’est faite que des bougies déjà terminées. Certaines manches ont moins d’unités de temps : l’historique de ce marché ne remontait pas assez loin.',
  'The small print': 'Les petites lignes',
  "Scores are in R, with no fees and no slippage. A stop fills at the stop, or at the candle's open when price jumped past it. When one candle touches both your stop and your target, the stop counts. An order that waits for the price is taken off after 24 candles, and a round that never traded is not rated.":
    'Les scores sont en R, sans frais ni slippage. Un stop est exécuté au stop, ou à l’ouverture de la bougie quand le prix a sauté par-dessus. Quand une même bougie touche votre stop et votre objectif, c’est le stop qui compte. Un ordre qui attend le prix est retiré après 24 bougies, et une manche sans trade n’est pas classée.',
  'Your record and your rating live in this browser only.': 'Votre bilan et votre classement n’existent que dans ce navigateur.',
  'It is a game, not advice.': 'C’est un jeu, pas un conseil.',

  // ---- the account
  'Your account': 'Votre compte',
  'Keep your rating': 'Gardez votre classement',
  'Welcome back': 'Bon retour',
  'Play as a guest for as long as you like. An account keeps your rounds, your rating and your streak, and has them ready on every device you log in on.':
    'Jouez en invité aussi longtemps que vous voulez. Un compte garde vos manches, votre classement et votre série, et les tient prêts sur chaque appareil où vous vous connectez.',
  'Sign up or log in': 'S’inscrire ou se connecter',
  Email: 'E-mail',
  Username: 'Nom d’utilisateur',
  'Username or email': 'Nom d’utilisateur ou e-mail',
  Password: 'Mot de passe',
  Show: 'Afficher',
  Hide: 'Masquer',
  'Forgot your password?': 'Mot de passe oublié ?',
  "Your email is how you reset a forgotten password. Your username is the name on your rating. The rounds you've played here as a guest come with you.":
    'Votre e-mail sert à réinitialiser un mot de passe oublié. Votre nom d’utilisateur est le nom de votre classement. Les manches jouées ici en invité vous suivent.',
  'Rounds played in this browser as a guest are added to your record. Where a chart was played twice, the earlier play stands.':
    'Les manches jouées dans ce navigateur en invité sont ajoutées à votre bilan. Quand un graphique a été joué deux fois, la première partie compte.',
  'Reset your password': 'Réinitialiser votre mot de passe',
  'Type the email of your account. A link to choose a new password is mailed to it.': 'Saisissez l’e-mail de votre compte. Un lien pour choisir un nouveau mot de passe lui est envoyé.',
  'Email me a link': 'Envoyez-moi un lien',
  'If an account uses that email, a link is on its way to it. It works once, for one hour. Look in spam too.':
    'Si un compte utilise cet e-mail, un lien est en route. Il fonctionne une fois, pendant une heure. Regardez aussi dans les spams.',
  'Back to log in': 'Retour à la connexion',
  'Choose a new password': 'Choisissez un nouveau mot de passe',
  'Saving it logs you in here and logs every other device out.': 'L’enregistrer vous connecte ici et déconnecte tous vos autres appareils.',
  'A new password for {name}. Saving it logs you in here and logs every other device out.': 'Un nouveau mot de passe pour {name}. L’enregistrer vous connecte ici et déconnecte tous vos autres appareils.',
  'New password': 'Nouveau mot de passe',
  'Save and log in': 'Enregistrer et se connecter',
  'That link has been used, or is more than an hour old.': 'Ce lien a déjà servi, ou date de plus d’une heure.',
  'Send me a new link': 'Envoyez-moi un nouveau lien',
  "You're": 'Vous êtes',
  'Email:': 'E-mail :',
  'none yet': 'aucun pour l’instant',
  'Log in with your username or your email on any device and your rounds, rating and streak are there.':
    'Connectez-vous avec votre nom d’utilisateur ou votre e-mail sur n’importe quel appareil : vos manches, votre classement et votre série y sont.',
  'Log out': 'Se déconnecter',
  'Change my password': 'Changer mon mot de passe',
  'Current password': 'Mot de passe actuel',
  'Change password': 'Changer le mot de passe',
  'Change my email': 'Changer mon e-mail',
  'Add my email': 'Ajouter mon e-mail',
  'New email': 'Nouvel e-mail',
  'Your password': 'Votre mot de passe',
  'Change email': 'Changer l’e-mail',
  'Delete my account': 'Supprimer mon compte',
  "This removes your email, your name, your password and your record from 7tics for good. The rounds already in this browser stay here, as a guest's.":
    'Cela supprime définitivement votre e-mail, votre nom, votre mot de passe et votre bilan de 7tics. Les manches déjà dans ce navigateur restent ici, comme celles d’un invité.',
  'Your password, to be sure': 'Votre mot de passe, pour confirmer',
  'Your account is your email, your username, your password as a one-way hash, and your finished rounds. The email is how a forgotten password is reset.':
    'Votre compte, c’est votre e-mail, votre nom d’utilisateur, votre mot de passe sous forme de hachage à sens unique, et vos manches terminées. L’e-mail sert à réinitialiser un mot de passe oublié.',
  'Logged out on this device': 'Déconnecté sur cet appareil',
  'Not saved yet: offline': 'Pas encore enregistré : hors ligne',
  'Not saved yet: will try again': 'Pas encore enregistré : nouvel essai à venir',
  'Saving…': 'Enregistrement…',
  'Saved to your account': 'Enregistré sur votre compte',
  'You are playing as a guest. Your rating is kept in this browser.': 'Vous jouez en invité. Votre classement est conservé dans ce navigateur.',
  "Your latest rounds aren't saved to your account yet. They will be, once 7tics can be reached.":
    'Vos dernières manches ne sont pas encore enregistrées sur votre compte. Elles le seront dès que 7tics sera joignable.',
  '{n} round saved to your account.': '{n} manche enregistrée sur votre compte.',
  '{n} rounds saved to your account.': '{n} manches enregistrées sur votre compte.',
  "You're in, {name}": 'C’est parti, {name}',
  'Welcome back, {name}': 'Bon retour, {name}',
  'New password saved, {name}': 'Nouveau mot de passe enregistré, {name}',
  'Logged out': 'Déconnexion faite',
  'Account deleted': 'Compte supprimé',
  'Type your username or email, and your password.': 'Saisissez votre nom d’utilisateur ou votre e-mail, et votre mot de passe.',
  'Type your current password.': 'Saisissez votre mot de passe actuel.',
  'Type your password.': 'Saisissez votre mot de passe.',
  'Changed. Your other devices were logged out.': 'Changé. Vos autres appareils ont été déconnectés.',
  'Changed.': 'Changé.',
  "That's not your current password.": 'Ce n’est pas votre mot de passe actuel.',
  "That's not your password.": 'Ce n’est pas votre mot de passe.',
  'Another account uses that email.': 'Un autre compte utilise cet e-mail.',
  "Can't reach 7tics, so your latest rounds can't be saved first. Try again when you're back online.":
    'Impossible de joindre 7tics : vos dernières manches ne peuvent donc pas être enregistrées d’abord. Réessayez une fois de nouveau en ligne.',
  'Type your email.': 'Saisissez votre e-mail.',
  'That email is too long.': 'Cet e-mail est trop long.',
  "That doesn't look like an email address.": 'Cela ne ressemble pas à une adresse e-mail.',
  'A name is at least {n} characters.': 'Un nom fait au moins {n} caractères.',
  'A name is at most {n} characters.': 'Un nom fait au plus {n} caractères.',
  'Letters, digits, - and _ only.': 'Lettres, chiffres, - et _ uniquement.',
  "That name isn't available.": 'Ce nom n’est pas disponible.',
  'A password is at least {n} characters.': 'Un mot de passe fait au moins {n} caractères.',
  'That password is too long.': 'Ce mot de passe est trop long.',
  "Your password can't be your name or your email.": 'Votre mot de passe ne peut pas être votre nom ni votre e-mail.',
  'That password is too easy to guess.': 'Ce mot de passe est trop facile à deviner.',
  'That name is taken.': 'Ce nom est déjà pris.',
  'That email already has an account. Log in with it instead.': 'Cet e-mail a déjà un compte. Connectez-vous avec.',
  "That login and password don't match.": 'Cet identifiant et ce mot de passe ne correspondent pas.',
  "Resetting by email isn't switched on yet.": 'La réinitialisation par e-mail n’est pas encore activée.',
  'Too many tries. Wait a few minutes.': 'Trop d’essais. Attendez quelques minutes.',
  "Can't reach 7tics. Check your connection.": 'Impossible de joindre 7tics. Vérifiez votre connexion.',
  'You are logged out here. Log in again.': 'Vous êtes déconnecté ici. Reconnectez-vous.',
  "That didn't work. Try again in a moment.": 'Cela n’a pas marché. Réessayez dans un instant.',

  'The daily needs JavaScript to draw its charts.': 'Le daily a besoin de JavaScript pour tracer ses graphiques.',
};

// A paragraph whose sentence runs through its <b>s is marked data-t in play.html and replaced whole.
const BLOCKS = {
  'how.look': 'Regardez-le comme vous regarderiez le vôtre. Zoomez avec la molette ou deux doigts, faites glisser le graphique vide pour remonter dans le temps, et touchez-le deux fois pour revenir au présent. Les boutons d’unité de temps dans son coin, ou les touches <b>,</b> et <b>.</b>, montrent le même marché en bougies plus longues, avec 48 de plus d’avant la manche. Sur un grand écran, ces graphiques se tiennent aussi à côté de celui que vous jouez ; sur un téléphone, le bouton à deux volets en place un dessous.',
  'how.more': '<b>Plus</b> (ou la touche <b>M</b>) montre ce qu’un desk saurait à côté du graphique, d’après les vrais chiffres aux dates mêmes du graphique : qui paie le funding et si c’est plus que d’habitude pour ce marché, si l’open interest monte ou baisse face au prix et combien de comptes sont longs, qui a acheté au marché sur la dernière heure, et pour Bitcoin et Ethereum si les options anticipent un mouvement plus grand que d’habitude. Pour une action, un fonds indiciel, un métal ou un contrat d’énergie, il dit aussi de quel type de marché il s’agit et si le marché derrière est ouvert. Le tout en termes généraux, pour ne trahir ni le nom ni la date ; les chiffres viennent à la révélation. Cela change au fil des bougies. Les publications programmées ne sont pas conservées : une annonce peut donc tomber au milieu d’un graphique sans prévenir. Rien de tout cela ne compte pour le classement.',
  'how.draw': 'Vous pouvez tracer dessus : un niveau, une ligne de tendance ou un rectangle, avec les boutons à côté des unités de temps ou les touches <b>V</b>, <b>T</b> et <b>B</b>. Faites glisser un tracé pour le déplacer, une extrémité pour le modifier ; <b>Z</b> annule le dernier changement et <b>E</b> efface le graphique. Ce que vous tracez est à vous pour la manche et reste en place dans chaque unité de temps. En trade, la manche ralentit près de vos tracés et s’arrête pour demander quand le prix en atteint un, comme à votre stop et à votre objectif. Une ligne de tendance compte aussi dans son prolongement, et un rectangle vers la droite : c’est pourquoi les deux sont prolongés, en plus pâle.',
};

export const FR = Object.fromEntries(Object.entries(WORDS).map(([en, fr]) => [en, nb(fr)]));
export const FR_HTML = Object.fromEntries(Object.entries(BLOCKS).map(([k, fr]) => [k, nb(fr)]));

// The head of /jouer: the English of play.html's head, and the French put in its place by the server. The picture a
// link shows has its own French version.
export const FR_HEAD = [
  '7tics daily — 3 charts a day. No ticker, no date. Call it.',
  'A daily trading game: three real charts with the name, the date and the price disguised. Go long, short or stay out, manage the trade candle by candle against a ghost, and get rated on how you decided. A new set every day of the year.',
  '7tics daily — 3 charts a day',
  'Three real charts, disguised. Long, short or stay out. Race your ghost, earn a rating. A new set every day.',
  '3 charts. No ticker. No date. Call it. A chart with a target above and a stop below, and three buttons: go long, go short, stay out.',
  'The daily needs JavaScript to draw its charts.',
].map((en) => [en, FR[en]]);

// ---- the numbers behind More, which the year's files carry as English sentences (tools/daily/lib/background.mjs).
// null: not a sentence of theirs.
const POS = [
  [/^open interest (\S+) (\S+), (\S+)% in (\d+) candles$/, (m) => `open interest ${m[1]} ${m[2]}, ${m[3]} % en ${m[4]} bougies`],
  [/^(\S+) accounts long for each one short(?:, more than at (\d+)% of the (\d+) days before)?$/,
    (m) => `${m[1]} compte long pour un compte short${m[2] === undefined ? '' : `, plus qu’à ${m[2]} % des ${m[3]} jours précédents`}`],
  [/^bought (\S+) times what was sold in the last hour$/, (m) => `des achats de ${m[1]} fois les ventes sur la dernière heure`],
];
export function frFact(en) {
  let m;
  if (en === 'Funding at the start: nobody paid.') return nb('Funding au départ : personne ne payait.');
  if ((m = /^Funding at the start: (longs paid shorts|shorts paid longs) (\S+)% an hour, more than at (\d+)% of the settlements of the (\d+) days before\.$/.exec(en))) {
    return nb(`Funding au départ : ${m[1] === 'longs paid shorts' ? 'les longs payaient les shorts' : 'les shorts payaient les longs'} ${m[2]} % par heure, plus qu’à ${m[3]} % des règlements des ${m[4]} jours précédents.`);
  }
  if ((m = /^Volatility priced in \(Deribit DVOL\): (\d+)% a year(?:, more than at (\d+)% of the (\d+) days before)?\.$/.exec(en))) {
    return nb(`Volatilité anticipée par les options (Deribit DVOL) : ${m[1]} % par an${m[2] === undefined ? '' : `, plus qu’à ${m[2]} % des ${m[3]} jours précédents`}.`);
  }
  if ((m = /^Positions at the start \(Binance\): (.+)\.$/.exec(en))) {
    const said = [];
    for (const part of m[1].split('; ')) {
      const hit = POS.map(([re, fr]) => [re.exec(part), fr]).find(([got]) => got);
      if (!hit) return null;
      said.push(hit[1](hit[0]));
    }
    return nb(`Positions au départ (Binance) : ${said.join(' ; ')}.`);
  }
  return null;
}
