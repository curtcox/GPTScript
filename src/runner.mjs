/* Runs a script, one at a time, and keeps its chat going. Shows the run in the output pane. */
import { recordStep } from './kit.mjs';

/** onState(name, message): what the page now does. onRunning(running): whether Stop can end anything.
 * onFail(error, doing): the script failed while it was `doing`. */
export function createRunner({ output, onState, onRunning, onFail }) {
  let controller = null;
  let session = null; // The chat that goes on, if the script has one.

  function showRunning(running) {
    onRunning(running);
    output.setChatActive(Boolean(session?.isChat), running);
  }

  /** Asks the run to stop. It then says that it did. */
  function stop() { controller?.abort(new Error('Stopped by user.')); }

  /** Stops the run and forgets it: whatever it still does, it no longer says so. */
  function abandon() {
    stop();
    controller = null;
    showRunning(false);
  }

  /** Forgets the chat, and clears what the last run showed. */
  function clear() {
    session = null;
    output.clearRun();
  }

  function showFailed(error, { stopped, step, doing, ms }) {
    if (stopped) {
      onState('idle', 'Stopped');
      recordStep('stopped the script');
      output.appendEvent({ type: 'note', text: 'Execution stopped.' });
      return;
    }
    onState('error');
    recordStep(step, { finished: false, ms });
    onFail(error, doing);
    output.appendEvent({ type: 'error', message: error.message, offerSettings: error.needs === 'model' });
  }

  /** Does work that Stop can end, showing that it runs and how it failed. `step` and `doing` name it in a problem report.
   * Resolves with its result and duration, or null if it failed, was stopped, or something newer took its place. */
  async function whileRunning({ message, step, doing }, work) {
    const own = controller = new AbortController();
    const current = () => controller === own;
    showRunning(true);
    onState('running', message);
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    try {
      const result = await work(own.signal);
      if (!current()) return null;
      const ms = elapsed();
      recordStep(step, { finished: true, ms });
      onState('done');
      return { result, ms };
    } catch (error) {
      if (current()) showFailed(error, { stopped: own.signal.aborted, step, doing, ms: elapsed() });
      return null;
    } finally {
      if (current()) abandon();
    }
  }

  return {
    get running() { return Boolean(controller); },
    stop,
    abandon,
    clear,
    /** Runs a script from its start. `options` are the runtime's. */
    run(options) {
      const runtime = GPTScriptRuntime.createRuntime({
        ...options,
        onEvent: event => output.appendEvent(event),
        onPrompt: ({ message, signal }) => output.requestInlinePrompt(message, signal),
      });
      session = runtime.isChat ? runtime : null;
      return whileRunning({ message: 'Running GPTScript…', step: 'ran the script', doing: 'Running the script' }, signal => runtime.run(signal));
    },
    /** Sends a message in the chat, unless there is none or it has not answered yet. */
    async chat(text) {
      if (!session || controller) return;
      const chatting = session;
      const done = await whileRunning({ message: 'Waiting for reply…', step: 'chatted with the script', doing: 'Chatting with the script' }, signal => chatting.sendChat(text, signal));
      if (done) onState('done', 'Chat ready');
    },
  };
}
