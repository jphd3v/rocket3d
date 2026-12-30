// Things of one kind, such as projectiles, reused forever. `active` keeps the
// order in which they were taken.
export function createPool(limit, create) {
  const active = [];
  const idle = [];
  for (let i = 0; i < limit; i++) idle.push(create());
  return {
    active: active,
    // Returns null when all are in use.
    acquire: function () {
      const item = idle.pop() || null;
      if (item) active.push(item);
      return item;
    },
    release: function (index) {
      idle.push(active[index]);
      active.splice(index, 1);
    },
    clear: function () {
      idle.push(...active);
      active.length = 0;
    },
    // The one with this `id`, or null.
    find: function (id) {
      return (
        active.find(function (item) {
          return item.id === id;
        }) || null
      );
    },
  };
}
