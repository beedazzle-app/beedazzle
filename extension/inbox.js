// Messages sent into a request while it runs (API mode). Both loops (agent.js, providers.js) take them as soon as that
// loses nothing the person could see: a call to the model that hasn't answered anything yet is stopped and asked again
// with them; a step that runs and an answer that has begun are finished first.

const TOGETHER = 250; // messages this close to each other go into one call

export class Inbox {
  #waiting = [];
  #last = 0;
  #closed = false;
  wake = null; // told about each new message

  /** False once the request is over: the message then needs a request of its own. */
  add(text) {
    if (this.#closed) return false;
    this.#waiting.push(String(text));
    this.#last = Date.now();
    this.wake?.();
    return true;
  }

  get size() { return this.#waiting.length; }

  /** All that wait, once no more follow at once. */
  async take(signal) {
    while (this.size && !signal?.aborted) {
      const more = this.#last + TOGETHER - Date.now();
      if (more <= 0) break;
      await new Promise((r) => setTimeout(r, more));
    }
    return this.#waiting.splice(0);
  }

  /** The request ends here, unless something still waits: nothing is added between the look and the end. */
  close() {
    if (this.size) return false;
    this.#closed = true;
    return true;
  }

  /** The request ends whatever waits; gives that. */
  end() {
    this.#closed = true;
    return this.#waiting.splice(0);
  }
}

/** A message as the model gets it. */
export const added = (text) => `The user sent this while you were working. Where it differs from what they asked before, this counts:\n<request>\n${text}\n</request>`;

/**
 * One call to the model, which a message may stop. `signal` is the call's own; everything it reports goes through
 * `report`; `dropped()`: a message stopped it, so ask again; `over()`: it is finished.
 */
export function openCall(inbox, signal, onEvent) {
  const stop = new AbortController();
  let answering = false;
  const heed = () => { if (inbox.size && !answering) stop.abort(); };
  inbox.wake = heed;
  heed();
  return {
    signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal,
    report(ev) {
      if (ev.type === 'text' && ev.delta.trim()) answering = true;
      // Words before a step weren't the answer: what comes now can still be changed.
      if (ev.type === 'writing') { answering = false; heed(); }
      if (!stop.signal.aborted) onEvent(ev);
    },
    dropped: () => stop.signal.aborted && !signal?.aborted,
    over() { inbox.wake = null; },
  };
}
