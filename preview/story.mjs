// Who does what next in one case, worked out from the chain alone. Pure: no network, no memory. The same place on the chain
// always gives the same next step, so a runner that starts again goes on where the chain is.
export const H = 3600, DAY = 86400, STAGE = ['waiting', 'answered', 'disputed', 'reviewed'], ANSWER = ['none', 'met', 'notMet', 'unproven'], POT = ['waiting', 'funded', 'paid', 'refunded'];
export const CASES = { paid: { judge: 1 }, flipped: { judge: 1, disputes: true, reviewer: 2 }, nobody: {} };   // what each of the three people does. nobody: no judge ever comes
export const EDGE = 60, LATE = 240;   // wait this long after a date before acting on it; don't start something that has less than this left
/** f: { stage, said, state } as numbers, t: { answerBy, disputeBy, reviewBy } in seconds, now: the chain's clock */
export function next(plan, f, t, now) {
  const until = (s) => ({ do: 'wait', until: s + EDGE }), miss = (why) => ({ do: 'stuck', why });
  if (POT[f.state] === 'paid' || POT[f.state] === 'refunded') return { do: 'done' };
  if (POT[f.state] === 'waiting') return f.stage === 0 && now < t.answerBy - LATE ? { do: 'fund' } : miss('no money went in while the question was open');
  const s = STAGE[f.stage], over = (d) => now >= d + EDGE;
  if (s === 'waiting') { if (over(t.answerBy)) return { do: 'refund' }; return plan.judge && now < t.answerBy - LATE ? { do: 'decide', answer: plan.judge } : until(t.answerBy); }
  if (s === 'answered') { if (over(t.disputeBy)) return { do: f.said === 1 ? 'release' : 'refund' }; return plan.disputes && now < t.disputeBy - LATE ? { do: 'dispute' } : until(t.disputeBy); }
  if (s === 'disputed') { if (over(t.reviewBy)) return { do: 'refund' }; return plan.reviewer && now < t.reviewBy - LATE ? { do: 'review', answer: plan.reviewer } : until(t.reviewBy); }
  return { do: f.said === 1 ? 'release' : 'refund' };
}
