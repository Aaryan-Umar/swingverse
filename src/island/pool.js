// The island's workers: count of them, of which start begin at once (grow()
// starts the rest), and the queue of jobs they take, the most pressing
// (lowest priority) first. make: a new worker (tests hand in their own).
export function pool(count,start = count,make = () => new Worker(new URL('./worker.js',import.meta.url),{type:'module'})) {
  const workers = [], queue = [], waiting = new Map()
  // Jobs asked with a gate (gate.js) are counted in it from when a worker
  // takes them until whoever asked has let their answer go, so a gate
  // bounds the answers that wait on the page and those on their way. A
  // job there is no room for stays in the queue, and its turn goes to the
  // one after it: no worker waits on a gate. An answer not yet come is
  // counted as large as the last of its kind were (sized: the largest
  // of them, a quarter less with each smaller one since), and as itself
  // once it is here. Jobs are of a kind by what they were asked as (like),
  // or else by their gate; of a kind none has come of yet, one is built
  // at a time (blind). watched: what ends the pool's watch on each gate,
  // which deals the queue again whenever bytes are given back.
  const sized = new Map(), blind = new Set(), watched = new Map()
  const kind = job => job.like ?? job.gate
  const fits = job => sized.has(kind(job)) ? job.gate.room(sized.get(kind(job))) : !blind.has(kind(job)) && job.gate.room(0)
  function take(job) {
    if (!sized.has(kind(job))) blind.add(kind(job))
    job.gate.take(job.took = sized.get(kind(job)) ?? 0)
  }
  // A job a worker took has ended, with an answer of so many bytes or none.
  function settle(job,bytes = null) {
    blind.delete(kind(job))
    if (bytes != null) sized.set(kind(job),Math.max(bytes,Math.ceil(.75*(sized.get(kind(job)) ?? 0))))
    const took = job.took
    job.took = 0
    job.gate.take(bytes ?? 0)
    job.gate.done(took)
  }
  // Jobs asked ahead of the page (ahead()), by their message, until the
  // page asks for the same message (run()) and takes them over.
  const early = new Map()
  let serial = 0
  // Workers let go as surplus while idle (retire(keep), below) start again
  // on their own when work queues past those kept: a job a fresh worker
  // could take at once (not pinned to one kept, room in its gate) starts
  // one, up to count. Never armed by retire() letting every worker go, so
  // a phone's staggered regrowth (regrowth) is not undone by its queue.
  let respawn = false
  function add() {
    const worker = make()
    worker.busy = null
    worker.onmessage = ({data}) => {
      if (data.ready) { worker.ready = true; return }
      const job = waiting.get(data.id)
      if (!job) return
      if (data.part) {
        // A part with a cost is one its worker counts until the page has
        // taken it (worker.js, paced): told so once whoever it is for has
        // had it, unless they keep it for later and tell it then (ahead).
        const taken = () => { if (data.cost) worker.postMessage({id:data.id,taken:data.cost}) }
        let kept = false
        try { kept = job.part?.(data,taken) === true } finally { if (!kept) taken() }
        return
      }
      waiting.delete(data.id)
      if (data.error) job.reject(new Error(data.error))
      else job.resolve(data)
      if (worker.busy === job) worker.busy = null
      // Asked with a gate, an answer says how to give its bytes back
      // (spent), for whoever asked to call once it holds them no more.
      if (job.gate) {
        const bytes = data.error ? null : data.bytes ?? 0
        if (bytes) data.spent = back(job.gate,bytes)
        settle(job,bytes)
      }
      deal()
    }
    worker.onerror = event => {
      event.preventDefault?.()
      const job = worker.busy
      if (job) { waiting.delete(job.message.id); job.reject(new Error(event.message || 'island worker failed')) }
      worker.busy = null
      if (job?.gate) settle(job)
      deal()
    }
    workers.push(worker)
  }
  for (let k = 0; k < start; k++) add()
  function deal() {
    queue.sort((a,b) => a.priority()-b.priority())
    for (const [k,worker] of workers.entries()) {
      if (worker.busy || !queue.length) continue
      // A pinned job waits for its own worker (which keeps what it needs),
      // one asked with a gate for room in it.
      const at = queue.findIndex(j => (j.pin == null || j.pin === k) && (!j.gate || fits(j)))
      if (at < 0) continue
      const job = queue.splice(at,1)[0]
      if (job.gate) take(job)
      worker.busy = job
      waiting.set(job.message.id,job)
      worker.postMessage(job.message)
    }
    // Work still queued that a fresh worker could take: start one (above).
    if (respawn && workers.length < count &&
        queue.some(j => (j.pin == null || j.pin >= workers.length) && (!j.gate || fits(j)))) {
      add()
      deal()
    }
  }
  function queued(message,{priority = () => 0,part,pin = null,gate = null,like = null} = {}) {
    return new Promise((resolve,reject) => {
      if (gate && !watched.has(gate)) watched.set(gate,gate.watch(deal))
      queue.push({message:{...message,id:serial++},priority,part,pin,gate,like,took:0,resolve,reject})
      deal()
    })
  }
  function run(message,options = {}) {
    const asked = early.size ? early.get(keyOf(message)) : null
    if (asked) {
      early.delete(keyOf(message))
      return asked.take(message,options)
    }
    return queued(message,options)
  }
  return {
    run,
    // Start a job the page will ask for later with the same message: its
    // parts wait for whoever takes it over, and are handed on in the order
    // they came. A job asked ahead that failed (or was dropped) before it
    // sent any part is asked again when it is taken over, as if it had
    // never been asked ahead.
    ahead(message,options = {}) {
      const key = keyOf(message)
      if (early.has(key)) return
      // The parts that wait, each with the word its worker is given once
      // it has been taken (above).
      const parts = []
      let to = null, sent = false, waits = true
      const answer = queued(message,{...options,part:(data,taken) => {
        sent = true
        if (waits) { parts.push([data,taken]); return true }
        to?.(data)
      }})
      answer.catch(() => {})
      // Each part that waited is handed on and told taken, whatever became
      // of the one before it: the first failure is thrown once all are.
      const pass = part => {
        waits = false
        to = part
        const failed = []
        for (const [data,taken] of parts.splice(0)) try { to?.(data) } catch (error) { failed.push(error) } finally { taken() }
        if (failed.length) throw failed[0]
      }
      early.set(key,{take(again,options) {
        pass(options.part ?? null)
        return answer.catch(error => {
          if (sent) throw error
          return queued(again,options)
        })
      },drop:() => pass(null)})
    },
    // Let go of jobs asked ahead that the page never asked for, and of
    // the parts they sent.
    forget() {
      const keys = new Set(early.keys())
      for (const job of early.values()) job.drop()
      early.clear()
      if (keys.size) this.drop(message => keys.has(keyOf(message,'id')))
    },
    // Start the rest, or one more (one: true); whether all have started.
    grow(one = false) {
      while (workers.length < count) { add(); if (one) break }
      deal()
      return workers.length >= count
    },
    // Let every worker go, if none has work; jobs wait for grow(). With
    // keep, the first keep stay (worker 0, which the far jobs are pinned
    // to, stays warm) and the surplus go; they start again on their own
    // when work queues past those kept (respawn, above).
    retire(keep = 0) {
      if (queue.length || workers.some(w => w.busy)) return false
      if (keep > 0) respawn = true
      for (const w of workers.slice(keep)) w.terminate()
      workers.length = Math.min(keep,workers.length)
      return true
    },
    // Let every worker go now, and every job with them.
    close() {
      respawn = false
      early.clear()
      const left = [...waiting.values()]
      for (const job of [...queue.splice(0),...left]) job.reject(new Error('closed'))
      waiting.clear()
      for (const end of watched.values()) end()
      watched.clear()
      for (const job of left) if (job.gate) settle(job)
      for (const w of workers) w.terminate()
      workers.length = 0
    },
    get idle() { return !queue.length && workers.every(w => !w.busy) },
    // Whether a worker has started (its script come and run).
    get started() { return workers.some(w => w.ready) },
    get size() { return workers.length },
    pending:() => queue.length+workers.filter(w => w.busy).length,
    drop(test) {
      for (let k = queue.length-1; k >= 0; k--) if (test(queue[k].message)) {
        queue[k].reject(new Error('dropped'))
        queue.splice(k,1)
      }
    }
  }
}

// Workers hired before the build that needs them: staff(low) makes them.
// take(low,wanted) hands them over if they were hired for that tier and
// the build wants them; any others are let go, as are those dismissed
// (a build that never began). Hired once.
export function hiring(staff) {
  let hired = null
  return {
    hire(low) { hired ??= {low:!!low,shop:staff(!!low)} },
    take(low,wanted) {
      const was = hired
      hired = null
      if (was && wanted && was.low === !!low) return was.shop
      was?.shop.close()
      return null
    },
    dismiss() {
      hired?.shop.close()
      hired = null
    }
  }
}

// What gives an answer's bytes back to its gate, once. (It keeps nothing
// of the answer.)
function back(gate,bytes) {
  let gone = false
  return () => {
    if (gone) return
    gone = true
    gate.done(bytes)
  }
}

// A message as text, the same whatever order its keys were written in
// (an array keeps its order); skip: a key of the message itself left out.
export function keyOf(message,skip = null) {
  const sorted = value => Array.isArray(value) ? value.map(sorted) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k,sorted(value[k])])) : value
  const top = Object.fromEntries(Object.entries(message).filter(([k]) => k !== skip))
  return JSON.stringify(sorted(top))
}

// A pool that let its workers go (retire) starts them again one at a time,
// after ms apart, counted from the first call, and no more than most of
// them. The step it returns is called each frame with the time: true once
// every worker it will start has started. late: the pool had work when
// it was to let them go, and kept them: they are let go at the first
// step that finds it with none, and the wait counted from then; with
// work at every step of a whole wait, they are kept after all. act: given
// with the time, it is told `grow` just before a worker is started or the
// workers are let go (alive.js, acts).
export function regrowth(shop,after,most = Infinity,late = false) {
  let at = null
  return (now,act = null) => {
    at ??= now+after
    if (late) {
      if (shop.idle) act?.('grow')
      if (shop.retire()) at = now+after
      else if (now < at) return false
      late = false
    }
    if (now < at) return false
    at = now+after
    if (shop.size >= most) return true
    act?.('grow')
    return shop.grow(true) || shop.size >= most
  }
}
