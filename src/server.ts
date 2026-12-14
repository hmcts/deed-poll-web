import { flushTelemetry } from "@hmcts-cft/cloud-native-platform";
import { createApp } from "./app.js";
import { installProcessHandlers, shutdownGracefully } from "./server-lifecycle.js";

const PORT = process.env.PORT || 3000;

const app = await createApp();
installProcessHandlers({ flush: flushTelemetry });

const server = app.listen(PORT, () => {
  console.log(`🌐 Web server running on http://localhost:${PORT}`);
});

const shutdown = shutdownGracefully(server, {
  exit: (code) => process.exit(code),
  isProduction: process.env.NODE_ENV === "production"
});

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
