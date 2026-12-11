// v8.2: live sync merge (src/cloud/liveSync.js)
import { mergePlans, applyChoices, samePlan, planDiffLabels } from '../src/cloud/liveSync.js';
let fails = 0; const ok = (n, c, info) => { if (!c) { fails++; console.log('FAIL', n, info === undefined ? '' : JSON.stringify(info)); } else console.log('PASS', n); };
const base = { savedAt: '1', overview: { location: 'Park', operationName: 'Gardens', startTime: '09:00' }, jsa: { airspaceClass: 'G', operationTypes: ['VLOS'] },
  risks: [{ id: 1, hazard: 'Wind', control: 'Limit' }, { id: 2, hazard: 'Birds', control: 'Watch' }], approval: { crpName: 'Mike' } };
const J = (o) => JSON.parse(JSON.stringify(o));
// different parts → merged
{ const mine = J(base); mine.overview.location = 'City Park'; mine.risks.push({ id: 3, hazard: 'Rain', control: 'Stop' });
  const th = J(base); th.jsa.airspaceClass = 'C'; th.risks[1].control = 'Spotter watches'; th.savedAt = '2';
  const r = mergePlans(base, mine, th);
  ok('no clashes when different parts change', r.clashes.length === 0, r.clashes);
  ok('my change kept', r.merged.overview.location === 'City Park');
  ok('their change brought in', r.merged.jsa.airspaceClass === 'C' && r.merged.risks.find(x => x.id === 2).control === 'Spotter watches');
  ok('my new risk kept', r.merged.risks.length === 3 && r.merged.risks.some(x => x.id === 3));
  ok('summary names what came from them', r.theirs.includes('JSA') && r.theirs.some(l => l.startsWith('Risk register')), r.theirs);
  ok('summary names what was kept from here', r.mine.includes('Operation details'), r.mine); }
// same field → clash
{ const mine = J(base); mine.overview.startTime = '08:00'; const th = J(base); th.overview.startTime = '10:00';
  const r = mergePlans(base, mine, th);
  ok('same field changed both sides is a clash', r.clashes.length === 1 && r.clashes[0].label === 'Operation details › start time' && r.clashes[0].mine === '08:00' && r.clashes[0].theirs === '10:00', r.clashes);
  ok('pick theirs', applyChoices(r.merged, r.clashes, { [r.clashes[0].key]: 'theirs' }).overview.startTime === '10:00');
  ok('pick mine', applyChoices(r.merged, r.clashes, { [r.clashes[0].key]: 'mine' }).overview.startTime === '08:00'); }
// same change both sides → no clash
{ const mine = J(base); mine.jsa.airspaceClass = 'D'; const th = J(base); th.jsa.airspaceClass = 'D';
  ok('same change both sides: no clash', mergePlans(base, mine, th).clashes.length === 0); }
// removed there, untouched here → removed; removed there, edited here → clash
{ const th = J(base); th.risks = th.risks.filter(x => x.id !== 2);
  const r1 = mergePlans(base, J(base), th); ok('removed on the other device: removed', r1.merged.risks.length === 1 && !r1.clashes.length);
  const mine = J(base); mine.risks[1].control = 'Net'; const r2 = mergePlans(base, mine, th);
  ok('removed there but edited here: clash', r2.clashes.length === 1 && r2.clashes[0].theirs === undefined && r2.clashes[0].label.includes('Birds'), r2.clashes);
  ok('keep mine keeps the risk', applyChoices(r2.merged, r2.clashes, { [r2.clashes[0].key]: 'mine' }).risks.length === 2);
  ok('take theirs removes it', applyChoices(r2.merged, r2.clashes, { [r2.clashes[0].key]: 'theirs' }).risks.length === 1); }
// no base: every difference is a clash
{ const mine = J(base); mine.overview.location = 'A'; const th = J(base); th.jsa.airspaceClass = 'C';
  const r = mergePlans(null, mine, th); ok('no base copy: each difference to pick', r.clashes.length === 2, r.clashes.map(c => c.label)); }
ok('savedAt and title ignored when comparing', samePlan({ ...base, savedAt: 'x', title: 'a' }, { ...base, savedAt: 'y', title: 'b' }));
ok('diff labels', JSON.stringify(planDiffLabels(base, { ...J(base), jsa: { ...base.jsa, airspaceClass: 'C' } })) === JSON.stringify(['JSA › airspace class']));
console.log(fails ? 'FAILED ' + fails : 'ALL PASS'); if (fails) process.exit(1);
