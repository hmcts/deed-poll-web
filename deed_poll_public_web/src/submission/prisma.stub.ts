/**
 * A PrismaService stand-in for specs that render pages but never submit.
 *
 * Wiring SubmissionModule into JourneyModule made every full-app spec depend on a reachable
 * Postgres: Nest instantiates all of an imported module's providers eagerly, so PrismaService's
 * `onModuleInit` ran — and `$connect()` threw — in specs that only ever issue a GET. They appeared
 * to pass because a container happened to be running locally. On CI, or on a laptop with the
 * container down, four suites would have failed for a reason unrelated to what they test.
 *
 * Overriding PrismaService (not SubmissionService) is what fixes it: overriding the service would
 * leave PrismaService in the graph and still connect.
 *
 * `$transaction` throws rather than returning a fake result. A spec that reaches a real submission
 * has outgrown this stub and should say so loudly — a silent no-op would let a broken write pass.
 */
export function prismaStub(): Record<string, unknown> {
  return {
    onModuleInit: async (): Promise<void> => {},
    onModuleDestroy: async (): Promise<void> => {},
    $connect: async (): Promise<void> => {},
    $disconnect: async (): Promise<void> => {},
    $transaction: (): never => {
      throw new Error(
        'prismaStub cannot run a transaction. This spec reached a real submission — ' +
          'use the integration spec (test/submission.int-spec.ts) instead.',
      );
    },
  };
}
