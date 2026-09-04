#!/usr/bin/env node
/**
 * Exit non-zero if the app's port is already bound.
 *
 * Complements check-build-fresh.js. An orphaned process holding port 4000 makes the new one die
 * with EADDRINUSE while the OLD build keeps serving — indistinguishable from a stale build, and
 * it produced a false test result during adversarial review of Phase 2. The freshness guard
 * cannot see this, because dist/ really is fresh; it is simply not what is running.
 */
const net = require('node:net');

const port = Number(process.env.PORT ?? 4000);
const socket = net.createConnection({ host: 'localhost', port });

socket.on('connect', () => {
  console.error(
    `\n✗ Port ${port} is already in use. An orphaned server may be serving a STALE build.\n` +
      `  Run: pkill -f 'dist/main.js' && sleep 2\n`,
  );
  socket.destroy();
  process.exit(1);
});
socket.on('error', () => process.exit(0));
