// Node.js 標準機能だけの Chrome DevTools Protocol クライアント。接続先は 127.0.0.1 のデバッグ用ポート。
const CONNECT_TIMEOUT_MS = 10000;
const COMMAND_TIMEOUT_MS = 30000;

export async function listPages(port, timeoutMs = 2000) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`debug port ${port} answered ${res.status}`);
  const targets = await res.json();
  return targets.filter((target) => target.type === "page" && target.webSocketDebuggerUrl);
}

export function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    const handlers = new Map();
    let seq = 0;
    let settled = false;
    const failPending = (message) => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(message));
      }
      pending.clear();
    };
    const timer = setTimeout(() => {
      settled = true;
      ws.close();
      reject(new Error("CDP connection timed out"));
    }, CONNECT_TIMEOUT_MS);
    const api = {
      send(method, params = {}, timeoutMs = COMMAND_TIMEOUT_MS) {
        return new Promise((resolveSend, rejectSend) => {
          const id = ++seq;
          const entry = { resolve: resolveSend, reject: rejectSend, timer: null };
          entry.timer = setTimeout(() => {
            pending.delete(id);
            rejectSend(new Error(`${method} timed out`));
          }, timeoutMs);
          pending.set(id, entry);
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
      on(method, fn) {
        if (!handlers.has(method)) handlers.set(method, new Set());
        handlers.get(method).add(fn);
        return () => handlers.get(method)?.delete(fn);
      },
      close() {
        ws.close();
      },
    };
    ws.onopen = () => {
      if (settled) return ws.close();
      clearTimeout(timer);
      resolve(api);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      if (!settled) reject(new Error("CDP connection failed"));
      failPending("CDP connection failed");
    };
    ws.onclose = () => {
      clearTimeout(timer);
      if (!settled) reject(new Error("CDP connection closed"));
      failPending("CDP connection closed");
    };
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const entry = pending.get(message.id);
        if (!entry) return;
        pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) entry.reject(new Error(message.error.message));
        else entry.resolve(message.result);
        return;
      }
      for (const fn of handlers.get(message.method) ?? []) fn(message.params);
    };
  });
}

export async function evaluate(conn, expression) {
  const { result, exceptionDetails } = await conn.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) {
    const description = exceptionDetails.exception?.description || exceptionDetails.text;
    throw new Error(Array.isArray(description) ? description[0] : String(description));
  }
  return result?.value;
}
