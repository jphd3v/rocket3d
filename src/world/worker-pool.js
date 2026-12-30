// Promise-based pool over identical workers. Jobs start in the order they were
// queued, on whichever worker is idle. A job fails when its worker does.
export function createWorkerPool(size) {
  // Those that still run.
  const workers = [];
  const idle = [];
  const queue = [];
  const pending = new Map();
  let nextId = 1;

  function pump() {
    while (idle.length > 0 && queue.length > 0) {
      const worker = idle.pop();
      const job = queue.shift();
      pending.set(job.message.id, { job: job, worker: worker });
      worker.postMessage(job.message, job.transfer);
    }
  }

  function handleMessage(event) {
    const { id, result, error } = event.data;
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.job.pooled) idle.push(entry.worker);
    if (error) entry.job.reject(new Error(error));
    else entry.job.resolve(result);
    pump();
  }

  // A worker whose script did not load or that has crashed. It never answers.
  function giveUp(worker) {
    const error = new Error('a part of the game did not load.');
    worker.terminate();
    for (const list of [workers, idle]) {
      const index = list.indexOf(worker);
      if (index >= 0) list.splice(index, 1);
    }
    for (const [id, entry] of pending) {
      if (entry.worker !== worker) continue;
      pending.delete(id);
      entry.job.reject(error);
    }
    if (workers.length > 0) return;
    for (const job of queue) job.reject(error);
    queue.length = 0;
  }

  for (let i = 0; i < size; i++) {
    const worker = new Worker(new URL('./world-worker.js', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = handleMessage;
    worker.onerror = function () {
      worker.onerror = null;
      giveUp(worker);
    };
    workers.push(worker);
    idle.push(worker);
  }

  function run(message, transfer) {
    return new Promise(function (resolve, reject) {
      if (workers.length === 0) {
        reject(new Error('no worker is left.'));
        return;
      }
      message.id = nextId++;
      queue.push({
        message: message,
        transfer: transfer || [],
        resolve: resolve,
        reject: reject,
        pooled: true,
      });
      pump();
    });
  }

  // Sends the same message to every worker, bypassing the queue.
  function broadcast(message) {
    return Promise.all(
      workers.map(function (worker) {
        return new Promise(function (resolve, reject) {
          const copy = Object.assign({}, message, { id: nextId++ });
          pending.set(copy.id, {
            job: { resolve: resolve, reject: reject, pooled: false },
            worker: worker,
          });
          worker.postMessage(copy);
        });
      })
    );
  }

  return {
    run: run,
    broadcast: broadcast,
    getBacklog: function () {
      return queue.length;
    },
  };
}
