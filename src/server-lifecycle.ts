/**
 * How the process ends (OWASP plan D5, decision 3): on a fault it exits non-zero so Kubernetes restarts the pod, and on
 * SIGTERM it stops taking connections and exits within a hard deadline, rather than waiting on keep-alive sockets
 * until the kubelet kills it.
 */
const SHUTDOWN_DEADLINE_MS = 10_000;
// Only to kill Vite's HMR websocket, which keeps a dev server open.
const DEV_SHUTDOWN_MS = 1_000;
// A flush that hangs must not keep a faulted process alive.
const FAULT_FLUSH_DEADLINE_MS = 2_000;

/**
 * Install after App Insights has started: listeners run in the order they were added, so its own listener records the
 * fault first, and the `flush` here sends that record before the exit drops it.
 */
export function installProcessHandlers(options: FaultOptions, proc: ProcessHooks = process): void {
  const { flush, logger = console } = options;
  let isExiting = false;

  const exitOnFault = (what: string) => (fault: unknown) => {
    if (isExiting) return;
    isExiting = true;

    logger.error(`${what}; exiting. ${describeFault(fault)}`);
    const deadline = new Promise<void>((resolve) => setTimeout(resolve, FAULT_FLUSH_DEADLINE_MS));
    // Cannot reject: the flush's rejection is caught and the deadline only resolves.
    void Promise.race([flush().catch(() => undefined), deadline]).finally(() => proc.exit(1));
  };

  proc.on("unhandledRejection", exitOnFault("Unhandled promise rejection"));
  proc.on("uncaughtException", exitOnFault("Uncaught exception"));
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
function describeFault(fault: unknown): string {
  return fault instanceof Error ? `${fault.name}: ${fault.message}` : `non-error value of type ${typeof fault}`;
}

interface ProcessHooks {
  on(event: "unhandledRejection" | "uncaughtException", listener: (fault: unknown) => void): unknown;
  exit(code: number): void;
}

interface FaultOptions {
  flush: () => Promise<void>;
  logger?: Pick<Console, "error">;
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
