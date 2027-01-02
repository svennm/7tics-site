// match-fr.mjs — what the round says, in French. match.mjs is the rules and their English sentences, word for word
// the practice match's; it is not touched. Here are the same sentences in French, chosen by the same conditions from
// the same round, so that the rules have one home. tests/daily-french.test.mjs plays rounds through both and checks
// that each says something exactly when the other does, with the same numbers.
//
// Every export has the name and the arguments of the one in match.mjs it stands in for.
import * as M from './match.mjs';

const nb = (s) => s.replace(/ ([:;?!%»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const pl = (n, one, many) => (n < 2 ? one : many);

export const fmtR = M.fmtR;   // numbers are written as the game prints them
export const setupName = (k) => ({ breakout: 'Cassure', pullback: 'Repli', range_edge: 'Bord de range', sweep: 'Fausse cassure' })[k] ?? '';

export const faultWords = (f) => ({
  doubled_down: 'un renfort sur un trade perdant',
  add_off_plan: 'un renfort hors plan',
  over_risk: 'plus de risque que la manche ne le permet',
  widened_stop: 'un stop déplacé plus loin',
  no_reason: 'une sortie sans rien sur le graphique pour la justifier',
  too_many_tries: 'un troisième essai sur la même idée',
  stop_too_tight: 'un stop dans le bruit du marché',
  stop_too_wide: 'un stop trop loin pour dire que vous aviez tort',
  against_chart: 'un trade contre le mouvement, sans rien sur le graphique pour l’appuyer',
  wrong_setup: 'une raison que le graphique ne montrait pas',
})[f] ?? '';
export const faultFix = (f) => ({
  doubled_down: 'ne renforcez jamais un trade perdant',
  add_off_plan: 'ne renforcez qu’un trade qui fonctionne, à un niveau, avec le stop rapproché derrière',
  over_risk: 'gardez toute la position dans le risque de la manche',
  widened_stop: 'laissez le stop où vous l’avez mis, ou rapprochez-le',
  no_reason: 'sortez au stop, à l’objectif, sur une tendance cassée ou au temps',
  too_many_tries: 'deux essais sur une idée, puis laissez-la',
  stop_too_tight: 'placez le stop derrière le dernier creux ou sommet, hors du bruit',
  stop_too_wide: 'placez le stop là où l’idée est fausse, pas plus loin',
  against_chart: 'trouvez d’abord quelque chose sur le graphique, ou passez',
  wrong_setup: 'nommez ce qui est là, ou dites qu’il n’y a rien',
})[f] ?? '';
export function addWhy(a) {
  if (!a.working) return 'le trade ne fonctionnait pas encore';
  if (!a.inRisk) return 'il mettait plus en risque que la manche ne le permet';
  if (!a.ownStop) return 'le stop n’avait pas été rapproché derrière lui';
  if (!a.level) return 'il n’y avait pas de niveau à cet endroit';
  if (!a.room) return 'la ligne des 2R était déjà proche';
  return '';
}
export const exitWords = (e) => ({
  none: 'encore en position', stop: 'au stop', target: 'à l’objectif', trend_break: 'sur une tendance cassée', time: 'au temps',
  comfort: 'par confort', skipped: 'sans raison',
})[e] ?? '';
export const momentWords = (m) => ({ near_stop: 'Le prix est proche de votre stop.', near_target: 'Le prix est proche de votre objectif.', at_mark: 'Le prix est sur votre tracé.' })[m] ?? '';

export const ghostName = (g) => (g === 'no_add' ? 'le fantôme sans renfort' : g === 'patient' ? 'le fantôme patient' : 'le meilleur de vous-même');
export function ghostRule(g, h = { takeR: 1, hold: 40, rounds: 0 }) {
  if (g === 'no_add') return nb('Votre entrée et votre stop, jamais de renfort ; sortie au stop ou à la fin de la manche.');
  if (g === 'patient') return nb('Votre entrée et votre stop, jamais de renfort ; sortie à 2R ou au stop.');
  return nb(`Votre entrée et votre stop ; sortie à ${h.takeR.toFixed(1)}R, au stop, ou après ${h.hold} bougies, comme vos ${h.rounds} manches propres.`);
}

export function ratingText(m) {
  const s = `${m.r.toFixed(0)} à ${(2 * m.rd).toFixed(0)} près`;
  return M.provisional(m) ? `${s}, provisoire (${m.rounds} ${pl(m.rounds, 'manche', 'manches')} sur ${M.PROVISIONAL})` : s;
}

export function focus(entries) {
  const f = M.focus(entries);
  if (!f.fault) return { ...f, text: 'marquez où vous avez tort avant d’entrer', why: '' };
  return { ...f, text: faultFix(f.fault), why: nb(`${f.times} de vos ${f.of} dernières manches : ${faultWords(f.fault)}.`) };
}

// ---- what the reveal says

export function race(r) {
  const o = r.result;
  if (!o) return '';
  if (o.unfilled) return 'Votre ordre n’a pas été exécuté';
  if (o.passed) return 'Vous avez passé';
  return `Vous ${fmtR(o.youR)}, ${ghostName(r.ghost)} ${fmtR(o.ghostR)}`;
}

function large(r) {
  const small = r.tries.some((t) => t.stopBars < M.MIN_STOP), made = fmtR(r.result.youR);
  return nb(small ? `${made} : le stop était bien trop serré pour ce marché.` : `${made} : un seul mouvement rare l’a fait. Ce n’est pas un résultat habituel.`);
}
const CLAIMS = ['target', 'trend_break', 'time'];
const MOST = 'Ce qui a le plus compté : ';
export function mattered(r) {
  const o = r.result;
  if (!o) return '';
  let s;
  if (o.left && o.passed) s = 'Vous avez quitté avant de choisir. La manche ne compte pas.';
  else if (o.unfilled) s = 'Le prix n’est jamais venu à votre entrée. Rien de perdu, rien à juger.';
  else if (o.passed) s = o.setupThere ? 'Vous avez passé, et le graphique contenait bien un setup. Un petit cran en moins.' : 'Vous avez passé, et il n’y avait rien à prendre. Bien vu.';
  else if (o.score.faults.length) {
    const f = o.score.faults[0];
    s = `${o.youR >= 1 ? `Le trade a fait ${fmtR(o.youR)}. Pénalisé quand même pour ` : MOST}${faultWords(f)}`;
    const off = r.tries.flatMap((t) => t.adds).find((a) => !M.addSound(a));
    if (f === 'add_off_plan' && off) s += ` ; ${addWhy(off)}.`;
    else if (f === 'no_reason' && o.youR < 1) {
      const t = r.tries.find((x) => !x.paid && (x.out === 'comfort' || x.out === 'skipped' || (CLAIMS.includes(x.out) && !x.outHolds)));
      const out = t ? t.out : o.out;
      if (out === 'comfort' || out === 'skipped') s += '.';
      else s = out === 'time' ? `${MOST}vous avez dit que c’était trop long, alors qu’il était encore tôt.` : `${MOST}vous avez dit sortir ${exitWords(out)}, et le graphique ne le montrait pas.`;
    } else s += '.';
  } else if (o.soundAdds > 0) s = `${MOST}un renfort sain. Le trade fonctionnait, le stop était derrière, le risque est resté dans la limite.`;
  else if (o.out === 'stop') s = o.firstR > 0 ? `${MOST}le stop que vous avez rapproché a gardé le gain.` : `${MOST}vous avez laissé le stop faire son travail. Cela a coûté ce que vous aviez prévu.`;
  else if (o.out === 'target') s = `${MOST}vous avez pris l’objectif, comme prévu.`;
  else if (o.out === 'trend_break') s = `${MOST}vous avez coupé quand la tendance a cassé.`;
  else if (o.out === 'time') s = `${MOST}vous avez laissé son temps au trade.`;
  else s = 'Vous avez tenu le plan.';
  return nb(!o.passed && Math.abs(o.youR) >= M.LARGE_R ? `${large(r)} ${s}` : s);
}
export function well(r) {
  const o = r.result;
  if (!o || o.passed || !o.score.faults.length || !r.tries.length) return '';
  const first = r.tries[0];
  if (o.soundAdds > 0 && o.offAdds === 0) return nb('Bien joué : votre renfort. Le trade fonctionnait, et le stop était derrière.');
  if (first.named && !first.wrongSetup) return nb('Bien joué : le setup que vous avez nommé était sur le graphique.');
  if (o.out === 'target' && o.outHolds) return nb('Bien joué : vous avez pris l’objectif, comme prévu.');
  if (o.out === 'trend_break' && o.outHolds) return nb('Bien joué : vous avez coupé quand la tendance a cassé, et elle avait bien cassé.');
  if (o.out === 'stop' && !r.tries.some((t) => t.widened) && !o.score.faults.includes('over_risk')) return nb('Bien joué : vous avez laissé le stop faire son travail.');
  return '';
}
export function ratingLine(r, before, now) {
  const o = r.result;
  if (!o) return '';
  if (o.left && o.passed) return 'Manche non classée.';
  if (o.unfilled) return nb('Manche non classée : il n’y a pas eu de trade.');
  const moved = Math.round(now.r) - Math.round(before.r);
  const why = o.passed ? (o.setupThere ? 'passer sur un setup coûte un petit cran' : 'passer quand il n’y a rien ne change rien')
    : o.score.faults.length ? `${moved > 0 ? 'en hausse, mais freiné par ' : 'pour '}${faultWords(o.score.faults[0])}` : 'toutes les règles tenues';
  if (moved === 0) return nb(`Le classement reste à ${Math.round(now.r)} : ${why}.`);
  return nb(`Classement de ${before.r.toFixed(0)} à ${now.r.toFixed(0)} (${moved > 0 ? '+' : '−'}${Math.abs(moved)}) : ${why}.`);
}
export const after = (r) => (r.result?.frozen && r.played < r.total ? 'Ce que le prix a fait après votre sortie ne compte pas.' : '');
export function wonAnyway(r) {
  const o = r.result;
  if (!o || o.passed || !o.score.faults.length || o.youR < 0.25) return '';
  return nb(`Le trade a fait ${o.youR.toFixed(1)}R, et c’est à vous. Une seule manche ne peut pas montrer si la règle compte : le score note la manière.`);
}

// ---- the reason that was named. The check is match.mjs's (reasonSaid); what it found is said here in French.
const high = (w) => (w === 'high' ? 'sommet' : 'creux');
const candles = (n) => `${n} ${pl(Number(n), 'bougie', 'bougies')}`;
const FACTS = [
  [/^Kept as you said it\. It has no fixed definition, so nothing is checked\.$/, () => 'Gardée telle que vous l’avez dite. Elle n’a pas de définition fixe, donc rien n’est vérifié.'],
  [/^Too few candles before the entry to check it\.$/, () => 'Trop peu de bougies avant l’entrée pour la vérifier.'],
  [/^The chart did not meet its definition at the entry\.$/, () => 'Le graphique ne répondait pas à sa définition à l’entrée.'],
  [/^It was on the chart; the trade ended before a candle did\.$/, () => 'Elle était sur le graphique ; le trade s’est terminé avant la fin d’une bougie.'],
  [/^The price closed back inside the range after (\d+) candles?\.$/, (m) => `Le prix a clôturé de nouveau dans le range après ${candles(m[1])}.`],
  [/^No candle closed back inside the range\.$/, () => 'Aucune bougie n’a clôturé de nouveau dans le range.'],
  [/^The move went on past its old (high|low)\.$/, (m) => `Le mouvement a dépassé son ancien ${high(m[1])}.`],
  [/^The price closed past where the move began after (\d+) candles?\.$/, (m) => `Le prix a clôturé au-delà du départ du mouvement après ${candles(m[1])}.`],
  [/^The move did not pass its old (high|low) while you were in\.$/, (m) => `Le mouvement n’a pas dépassé son ancien ${high(m[1])} pendant que vous étiez en position.`],
  [/^The price closed outside the range after (\d+) candles?\.$/, (m) => `Le prix a clôturé hors du range après ${candles(m[1])}.`],
  [/^The edge of the range was not closed through\.$/, () => 'Aucune clôture n’a traversé le bord du range.'],
  [/^The price closed past the swept (high|low) after (\d+) candles?\.$/, (m) => `Le prix a clôturé au-delà du ${high(m[1])} balayé après ${candles(m[2])}.`],
  [/^The swept (high|low) was not closed through\.$/, (m) => `Aucune clôture n’a traversé le ${high(m[1])} balayé.`],
];
// null: a sentence this file does not know (the tests make sure there is none).
export function reasonFact(en) {
  for (const [re, fr] of FACTS) {
    const m = re.exec(en);
    if (m) return nb(fr(m));
  }
  return null;
}
export const reasonSaid = (r) => M.reasonSaid(r).map((s) => ({ ...s, fact: reasonFact(s.fact) ?? s.fact }));
export function reasonLines(said, r) {
  const v = said.map((s) => nb(`${setupName(s.reason) || s.reason}${s.mark === 'held' ? ' : a tenu. ' : s.mark === 'not' ? ' : n’a pas tenu. ' : ' : invérifiable. '}`) + (reasonFact(s.fact) ?? s.fact));
  const held = said.filter((s) => s.mark === 'held').length, not = said.filter((s) => s.mark === 'not').length;
  if (held > 0 && not === 0 && r < -0.1) v.push(nb('Ce qui pouvait être vérifié a tenu, et le trade a quand même perdu. Cela arrive : une bonne raison peut perdre.'));
  if (not > 0 && held === 0 && r > 0.1) v.push('Ce qui pouvait être vérifié n’a pas tenu, et le trade a quand même gagné. Le résultat ne rend pas la raison juste.');
  return v;
}

// ---- the one line over the buttons
export function prompt(r) {
  const side = r.aimed ?? r.side;
  if (r.stage === 'choose' && !r.aimed) return { title: nb('Long, short, ou vous passez ?'), detail: 'Passer est aussi une réponse.' };
  if (r.aimed) return { title: nb(`Pourquoi ${side} ?`), detail: nb('Faites d’abord glisser votre entrée, votre stop et votre objectif : c’est le plan. Un appui sur une raison et vous entrez avec.') };
  if (r.stage === 'paused') return { title: nb('Toujours le plan ?'), detail: `${momentWords(r.moment)} Tenez, sortez ou déplacez le stop.`.trim() };
  if (r.stage === 'why') return { title: nb('Pourquoi sortir ?'), detail: 'Un appui. La raison est vérifiée sur le graphique.' };
  if (r.stage === 'playing') {
    if (r.waiting) return { title: `En attente pour passer ${side}`, detail: 'Vous entrez quand le prix vient à votre ligne. S’il ne vient pas à temps, la manche se termine et ne coûte rien.' };
    if (r.in) {
      const risk = nb(`En risque : ${r.openRisk().toFixed(1)} sur 1. Avec un renfort : ${r.riskWithAdd().toFixed(1)}.`);
      return r.openRisk() > M.RISK_SLACK ? { title: 'Vous risquez plus que le plan', detail: risk } : { title: `Vous êtes ${side}`, detail: risk };
    }
    return { title: 'Vous êtes dehors', detail: r.canAim() ? 'Retentez, ou allez droit au résultat.' : 'La manche se termine.' };
  }
  return { title: '', detail: '' };
}

// ---- the day
export function roundLine(e, i) {
  const n = `Manche ${i + 1} : `;
  if (e.unfilled) return nb(`${n}votre ordre n’a pas été exécuté.`);
  if (e.passed) return nb(`${n}vous avez passé${e.left ? '' : e.setupThere ? ', et le graphique contenait un setup' : ', et il n’y avait rien à prendre'}.`);
  return nb(`${n}vous ${fmtR(e.youR)}, fantôme ${fmtR(e.ghostR)}. ${e.faults.length ? `À surveiller : ${faultWords(e.faults[0])}.` : 'Propre.'}`);
}
export const ratingMove = M.ratingMove;
export function shareText({ n, rounds, streak, from, to }) {
  const sq = { win: '🟩', loss: '🟥', flat: '🟨', skip: '⬜' };
  const lines = [`7tics daily · jour ${String(n).padStart(3, '0')}`, `${rounds.map((e) => sq[M.markOf(e)]).join('')} ${fmtR(M.dayR(rounds))}`, `classement ${M.ratingMove(from, to)}`];
  if (streak > 1) lines.push(`🔥 ${streak} jours`);
  lines.push('7tics.com/jouer');
  return lines.join('\n');
}
