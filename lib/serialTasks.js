// Bounded single-process ordering: an awaited archive write must not let a
// later sample overtake an earlier one or allow unbounded request queuing.
function serialTasks(task, maxPending = 32) {
  let tail = Promise.resolve();
  let pending = 0;
  return (...args) => {
    if (pending >= maxPending) return Promise.reject(Object.assign(new Error('Telemetry queue is busy; retry later'), { statusCode: 503 }));
    pending++;
    const result = tail.then(() => task(...args));
    tail = result.then(() => {}, () => {}).finally(() => { pending--; });
    return result;
  };
}
module.exports = { serialTasks };
