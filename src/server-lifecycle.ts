/**
 * How the process ends (OWASP plan D5, decision 3): on a fault it exits non-zero so Kubernetes restarts the pod, and on
 * SIGTERM it stops taking connections and exits within a hard deadline, rather than waiting on keep-alive sockets
 * until the kubelet kills it.
 */
const SHUTDOWN_DEADLINE_MS = 10_000;
// Only to kill Vite's HMR websocket, which keeps a dev server open.
const DEV_SHUTDOWN_MS = 1_000;

export function installProcessHandlers(proc: ProcessHooks = process, logger: Pick<Console, "error"> = console): void {
  proc.on("unhandledRejection", (reason: unknown) => exitOnFault("Unhandled promise rejection", reason, proc, logger));
  proc.on("uncaughtException", (error: unknown) => exitOnFault("Uncaught exception", error, proc, logger));
}

export function shutdownGracefully(server: ClosableServer, options: ShutdownOptions): () => void {
  const { exit, isProduction, logger = console } = options;
  let isShuttingDown = false;

  return () => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    server.close(() => exit(0));
    server.closeIdleConnections();

    setTimeout(() => {
      logger.error("Shutdown deadline reached with connections still open; exiting");
      exit(1);
    }, SHUTDOWN_DEADLINE_MS).unref();

    if (!isProduction) {
      setTimeout(() => exit(0), DEV_SHUTDOWN_MS).unref();
    }
  };
}

// The name and message only: a stack or a request object could carry an applicant's data into the logs.
function exitOnFault(what: string, fault: unknown, proc: ProcessHooks, logger: Pick<Console, "error">): void {
  const detail = fault instanceof Error ? `${fault.name}: ${fault.message}` : `non-error value of type ${typeof fault}`;
  logger.error(`${what}; exiting. ${detail}`);
  proc.exit(1);
}

interface ProcessHooks {
  on(event: "unhandledRejection" | "uncaughtException", listener: (fault: unknown) => void): unknown;
  exit(code: number): void;
}

interface ClosableServer {
  close(callback: () => void): unknown;
  closeIdleConnections(): void;
}

interface ShutdownOptions {
  exit: (code: number) => void;
  isProduction: boolean;
  logger?: Pick<Console, "error">;
}
