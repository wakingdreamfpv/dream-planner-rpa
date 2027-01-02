// v8.28: which copy of a job counts as "the flight logs are uploaded"
import assert from 'node:assert';
import { addRows, onSending, onSynced, summary, carries } from '../src/cloud/logUpload.js';
const plan = (starts, savedAt) => ({ savedAt: new Date(savedAt).toISOString(), log: { rpaLogs: { Quad: { flights: starts.map((x) => ({ telemetry: { startMs: x } })) } } } });
const at = 1e12, row = { uid: 'a', title: 'A', n: 2, starts: [1, 2], at, st: 'wait', from: at };
let n = 0; const t = (name, f) => { f(); n++; console.log('PASS ' + name); };
t('an earlier save finishing is not the upload', () => { assert.equal(onSynced([row], { uid: 'a', ok: true, plan: plan([9], at - 50) }, at)[0].st, 'wait'); });
t('the save with the flights is', () => { const s = onSending([row], { uid: 'a', plan: plan([1, 2], at) }, at + 1); assert.equal(s[0].st, 'sending'); const d = onSynced(s, { uid: 'a', ok: true, plan: plan([1, 2], at) }, at + 2); assert.equal(d[0].st, 'done'); assert.equal(d[0].doneAt, at + 2); });
t('another job finishing changes nothing', () => assert.equal(onSynced([row], { uid: 'b', ok: true, plan: plan([1, 2], at) }, at)[0], row));
t('a failure says why', () => { const r = onSynced([{ ...row, st: 'sending' }], { uid: 'a', ok: false, error: 'No reply', plan: plan([1], at) }, at)[0]; assert.equal(r.st, 'error'); assert.equal(r.error, 'No reply'); });
t('a clash goes back to waiting, then finishes', () => { const r = onSynced([{ ...row, st: 'sending' }], { uid: 'a', ok: false, conflict: true }, at); assert.equal(r[0].st, 'wait'); assert.equal(onSynced(r, { uid: 'a', ok: true, plan: plan([1, 2, 7], at) }, at)[0].st, 'done'); });
t('re-timed flights still finish on a newer save', () => assert.ok(carries(row, 'a', plan([100], at + 9000))));
t('a second import on the same job adds up; finished ones go', () => { const r = addRows([row, { ...row, uid: 'b', st: 'done' }], [{ ...row, n: 3, starts: [5] }]); assert.equal(r.length, 1); assert.equal(r[0].n, 5); });
t('the worst state is the headline', () => { assert.equal(summary(['done', 'error']), 'error'); assert.equal(summary(['done', 'sending']), 'sending'); assert.equal(summary(['done', 'done']), 'done'); });
console.log(n + ' ok');
