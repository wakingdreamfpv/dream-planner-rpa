// v8.9: job history never clashes; differences are shown, not cut off (node tests/unit_own_saves.mjs)
import { mergePlans, clashDiff, samePlan } from '../src/cloud/liveSync.js';
let fails = 0; const ok = (n, c, i) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' :: ' + JSON.stringify(i))); if (!c) fails++; };
const ed = (at, sections) => ({ id: 'h2', at, kind: 'edit', who: 'M', sections, text: 'Changed ' + sections.join(', ') });
const h1 = { id: 'h1', at: '2026-12-17T00:00:00Z', kind: 'created', text: 'Job created' };
const base = { overview: { a: 1 }, history: [h1, ed('2026-12-17T00:50:00Z', ['x'])] };
const mine = { appVersion: '8.9', overview: { a: 2 }, history: [h1, ed('2026-12-17T01:01:12Z', ['x', 'y']), { id: 'h3', at: '2026-12-17T01:02:00Z', kind: 'email', text: 'E' }] };
const theirs = { appVersion: '8.8', overview: { a: 1 }, history: [h1, ed('2026-12-17T00:59:19Z', ['x', 'z']), { id: 'h4', at: '2026-12-17T01:01:30Z', kind: 'approval', text: 'A' }] };
for (const b of [base, null]) { const r = mergePlans(b, mine, theirs), h = r.merged.history;
  ok('history and app version are never a question' + (b ? '' : ' (no base copy)'), r.clashes.every(c => !/history|version/i.test(c.label)) && r.clashes.length === (b ? 0 : 1), r.clashes);
  ok('every entry kept, oldest first', h.map(e => e.id).join() === 'h1,h2,h4,h3', h);
  ok('the shared line lists both sides at the later time', h[1].sections.slice().sort().join() === 'x,y,z' && h[1].at === '2026-12-17T01:01:12Z' && /^Changed x, /.test(h[1].text), h[1]); }
ok('same either way round', samePlan({ history: mergePlans(base, mine, theirs).merged.history.map(e => ({ ...e, sections: (e.sections || []).slice().sort(), text: '' })) }, { history: mergePlans(base, theirs, mine).merged.history.map(e => ({ ...e, sections: (e.sections || []).slice().sort(), text: '' })) }));
const marked = (l) => l.filter(x => x.d).map(x => x.t.trim()).join('|');
let d = clashDiff('Same long start that used to fill the whole box and hide the rest. Max height 60 m today', 'Same long start that used to fill the whole box and hide the rest. Max height 90 m today');
ok('long text: only the difference is marked', marked(d.mine) === '60' && marked(d.theirs) === '90', d);
d = clashDiff(['a', 'b', 'c'], ['a', 'b']); ok('lists: what only one side has', marked(d.mine) === 'Only here: c' && !marked(d.theirs), d);
d = clashDiff([{ lat: 1, name: 'Zone A' }, { lat: 2, name: 'Zone B' }], [{ lat: 1, name: 'Zone A' }, { lat: 3, name: 'Zone B' }]);
ok('things: the field that differs', marked(d.mine) === 'Zone B › lat: 2' && marked(d.theirs) === 'Zone B › lat: 3', d);
ok('dates are readable', !/T\d\d:/.test(clashDiff('2026-12-17T01:01:12.996Z', '2026-12-17T00:59:19.948Z').mine[0].t));
ok('removed / blank', clashDiff(undefined, '').mine[0].t === '(removed)' && clashDiff(undefined, '').theirs[0].t === '(blank)');
console.log('fails=' + fails);
