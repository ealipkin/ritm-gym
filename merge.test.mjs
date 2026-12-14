import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = readFileSync(new URL('./merge.js', import.meta.url), 'utf8');
const {snapshot, merge, equal} = vm.runInNewContext(source + '\nRitmMerge');
const plain = x => JSON.parse(JSON.stringify(x));
const date = '2024-01-03';
const session = {id: 'demo', date, day: 0, morning: null, note: '', sets: {x: [{r: '3'}]}};
const pack = (...sessions) => ({sessions});
const weight = value => ({weights: [{date, value}]});
const base = pack(session);

test('snapshot copies only completed records and does not alias the original', () => {
  const snap = snapshot({...base, drafts: {0: session}, edit: session, secret: 'private'});
  assert.deepEqual(plain(snap), {...base, archive: [], weights: [], walks: []});
  snap.sessions[0].sets.x[0].r = '9';
  assert.equal(session.sets.x[0].r, '3');
  assert.deepEqual(plain(snapshot()), {sessions: [], archive: [], weights: [], walks: []});
  assert.throws(() => snapshot({walks: {}}));
});

test('jsonb object key order is irrelevant, array order is significant', () => {
  assert.ok(equal({a: [{x: 1, y: 2}], b: 2}, {b: 2, a: [{y: 2, x: 1}]}));
  assert.ok(!equal([1, 2], [2, 1]));
  assert.ok(!equal(null, undefined));
  assert.ok(equal([, 3], [null, 3]));
});

test('offline union preserves records even if a side is missing', () => {
  for (const args of [[base], [null, base], [null, null, base]]) {
    const r = merge(...args);
    assert.ok(equal(r.data, snapshot(base)));
    assert.equal(r.conflicts.length, 0);
  }
  const local = {...base, ...weight(71)};
  const remote = {archive: [{date, day: 0}], walks: [{date, value: 20}]};
  const {data} = merge(null, local, remote);
  assert.ok(equal(data, {...local, ...remote}));
  assert.ok(equal(merge(null, remote, local).data, data));
  assert.ok(equal(merge(data, data, data).data, data));
});

test('session id survives date corrections and disjoint morning edits', () => {
  const a = pack({...session, date: '2024-01-04', note: 'ok', sets: {x: [{r: '4'}]}});
  const b = pack({...session, morning: 2});
  const r = merge(base, a, b);
  assert.equal(r.conflicts.length, 0);
  assert.ok(equal(r.data.sessions, [{...a.sessions[0], morning: 2}]));
  assert.ok(equal(r, merge(base, b, a)));
  const previous = {...session};
  delete previous.id;
  assert.ok(equal(merge(pack(previous), pack(previous), base).data, snapshot(base)));
});

test('overlapping edits require an explicit choice and preserve disjoint fields', () => {
  const a = pack({...session, note: 'left', morning: 1});
  const b = pack({...session, note: 'right'});
  const {conflicts} = merge(base, a, b);
  assert.equal(conflicts.length, 1);
  const [{key, kind, local, remote}] = conflicts;
  assert.equal(kind, 'sessions');
  assert.equal(local.note, 'left');
  assert.equal(remote.note, 'right');
  for (const choice of ['local', 'remote']) {
    const r = merge(base, a, b, {[key]: choice});
    assert.equal(r.conflicts.length, 0);
    assert.equal(r.data.sessions[0].morning, 1);
    assert.equal(r.data.sessions[0].note, choice === 'local' ? 'left' : 'right');
  }
});

test('two independent sessions on the same day do not silently replace each other', () => {
  const second = pack({...session, id: 'other', note: 'other'});
  const r = merge({}, base, second);
  assert.equal(r.conflicts.length, 1);
  const [c] = r.conflicts;
  assert.equal(c.local.id, 'demo');
  assert.equal(c.remote.id, 'other');
  assert.ok(equal(merge({}, base, second, {[c.key]: 'remote'}).data.sessions, second.sessions));
  assert.ok(equal(merge({}, base, second, {[c.key]: 'local'}).data.sessions, base.sessions));
  assert.equal(merge({}, base, pack({...session, day: 1, id: 'other'})).data.sessions.length, 2);
});

test('choosing a device that retained the old date also retains its new session', () => {
  const moved = {...session, date: '2024-01-04'};
  const other = {...moved, id: 'other'};
  const left = pack(moved), right = pack(session, other);
  for (const [a, b, keep] of [[left, right, 'remote'], [right, left, 'local']]) {
    const r = merge(base, a, b);
    assert.equal(r.conflicts.length, 1);
    const choice = {[r.conflicts[0].key]: keep};
    assert.ok(equal(merge(base, a, b, choice).data.sessions, [other, session]));
  }
});

test('weights and walking minutes use one key per date, independently of archive', () => {
  const both = x => ({...weight(x), walks: [{date, value: x}], archive: [{date, day: 1, note: String(x)}]});
  const r = merge(both(70), both(71), both(72));
  assert.equal(r.conflicts.length, 3);
  assert.equal(new Set(r.conflicts.map(c => c.key)).size, 3);
  const choices = Object.fromEntries(r.conflicts.map(c => [c.key, 'remote']));
  assert.ok(equal(merge(both(70), both(71), both(72), choices).data, snapshot(both(72))));
  assert.ok(equal(merge(weight(70), weight(71), weight(70)).data, snapshot(weight(71))));
  assert.ok(equal(merge(weight(70), weight(70), weight(72)).data, snapshot(weight(72))));
  assert.throws(() => merge({}, {weights: [{date, value: 70}, {date, value: 71}]}, {}));
});
