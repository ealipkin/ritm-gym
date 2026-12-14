// Only completed records cross devices. UI state and in-progress forms stay local.
const RitmMerge = (() => {
  const kinds = ['sessions', 'archive', 'weights', 'walks'];
  const slot = row => row.date + ':' + row.day;
  const copy = value => JSON.parse(JSON.stringify(value));
  const canonical = value => JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  const equal = (a, b) => a === b || canonical(a) === canonical(b);

  function snapshot(db) {
    return copy(Object.fromEntries(kinds.map(kind => {
      const rows = db?.[kind] ?? [];
      if (!Array.isArray(rows)) throw Error('Некорректный список ' + kind);
      return [kind, rows];
    })));
  }

  function index(rows, identify) {
    const map = new Map();
    for (const row of rows) {
      const key = identify(row);
      if (map.has(key) && !equal(map.get(key), row)) {
        throw Error('Повторяющийся ключ в дневнике. Нужна проверка записей.');
      }
      map.set(key, row);
    }
    return map;
  }

  function identity(kind, rows) {
    if (kind === 'archive') return slot;
    if (kind !== 'sessions') return row => row.date;
    // An old record without an id may be matched by date and day only if unambiguous.
    const bySlot = new Map();
    for (const row of rows) {
      if (!row.id) continue;
      const key = slot(row);
      if (!bySlot.has(key)) bySlot.set(key, row.id);
      else if (bySlot.get(key) !== row.id) bySlot.set(key, null);
    }
    return row => {
      if (!row.id && bySlot.get(slot(row)) === null) {
        throw Error('Неоднозначная дата тренировки без идентификатора.');
      }
      return row.id || bySlot.get(slot(row)) || 'date:' + slot(row);
    };
  }

  // Missing records never mean deletion. Keep a changed morning score even if
  // another device has edited a note or an exercise in the meantime.
  function combine(base, left, right, decide) {
    if (!left || !right) return left || right || base;
    if (equal(left, right) || equal(right, base)) return left;
    if (equal(left, base)) return right;
    if (!base) return decide() === 'remote' ? right : left;
    const fields = new Set([...Object.keys(base), ...Object.keys(left), ...Object.keys(right)]);
    let winner;
    return Object.fromEntries([...fields].map(k => {
      if (!Object.hasOwn(left, k)) return [k, Object.hasOwn(right, k) ? right[k] : base[k]];
      if (!Object.hasOwn(right, k)) return [k, left[k]];
      if (equal(left[k], right[k]) || equal(right[k], base[k])) return [k, left[k]];
      if (equal(left[k], base[k])) return [k, right[k]];
      winner ??= decide();
      return [k, winner === 'remote' ? right[k] : left[k]];
    }));
  }

  function merge(base, local, remote, choices = {}) {
    const states = [base, local, remote].map(snapshot);
    const data = {}, conflicts = [];
    for (const kind of kinds) {
      const lists = states.map(s => s[kind]);
      if (kind === 'sessions') for (const list of lists) index(list, slot);
      const identify = identity(kind, lists.flat());
      const [old, left, right] = lists.map(rows => index(rows, identify));
      const ids = new Set([...old.keys(), ...left.keys(), ...right.keys()]);
      const result = new Map();
      function decide(key, a, b) {
        key = kind + ':' + key;
        if (choices[key] === 'local' || choices[key] === 'remote') return choices[key];
        conflicts.push({key, kind, local: a, remote: b});
        return 'local'; // Preview only. Caller must resolve all conflicts before saving.
      }
      for (const id of ids) {
        const a = left.get(id), b = right.get(id);
        result.set(id, combine(old.get(id), a, b, () => decide(id, a, b)));
      }
      if (kind === 'sessions') {
        // Independent additions, or a date correction on one device, can occupy
        // the same day. Preserve the displaced session if the chosen side moved it.
        const occupied = new Map();
        for (const [id, row] of result) {
          const key = slot(row);
          if (!occupied.has(key)) { occupied.set(key, id); continue; }
          const other = occupied.get(key);
          const first = result.get(other);
          const leftFirst = left.has(other) && slot(left.get(other)) === key;
          const [a, b] = leftFirst ? [first, row] : [row, first];
          const useLeft = decide('slot:' + key, a, b) === 'local';
          const [keep, displaced] = useLeft === leftFirst ? [other, id] : [id, other];
          occupied.set(key, keep);
          const alternate = (useLeft ? left : right).get(displaced);
          if (alternate) result.set(displaced, alternate);
          else result.delete(displaced);
        }
        // Reject malformed or entangled date changes rather than overwrite data.
        index([...result.values()], slot);
      }
      data[kind] = [...result.values()].sort((a, b) =>
        b.date.localeCompare(a.date) || (a.day ?? 0) - (b.day ?? 0));
    }
    return copy({data, conflicts});
  }

  return {snapshot, merge, equal};
})();
