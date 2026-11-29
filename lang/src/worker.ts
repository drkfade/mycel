import { parentPort, workerData } from "worker_threads";
import { run } from "./host";
import type { HttpReply, HttpTransport } from "./isv-http";

(async () => {
  const { httpPort, ...options } = workerData;
  const pending = new Map<number, (reply: HttpReply) => void>();
  let id = 0;
  httpPort?.on("message", (m: { id: number; reply: HttpReply }) => {
    pending.get(m.id)?.(m.reply);
    pending.delete(m.id);
  });
  const httpTransport: HttpTransport | undefined = httpPort && ((request) => new Promise((resolve) => {
    pending.set(++id, resolve);
    httpPort.postMessage({ id, request });
  }));
  const r = await run({ ...options, httpTransport, onOutput: (t: string) => parentPort!.postMessage({ out: t }) });
  parentPort!.postMessage({ result: r });
})();
