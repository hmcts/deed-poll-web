import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPropertiesVolumeSecrets, hc, healthcheck, monitoringMiddleware } from "@hmcts-cft/cloud-native-platform";
import { configureCookieManager, configureGovuk, configureHelmet, configureNonce, errorHandler, notFoundHandler } from "@hmcts-cft/express-govuk-starter";
import { createSimpleRouter } from "@hmcts-cft/simple-router";
import cookieParser from "cookie-parser";
import type { Express } from "express";
import express from "express";
import session from "express-session";
import { createClient } from "redis";
import { isGoogleTagManagerOn } from "./analytics/google-tag-manager.js";
import { GuardedSessionStore } from "./auth/guarded-session-store.js";
import { readIdamSettings } from "./auth/idam-settings.js";
import { requireCitizen } from "./auth/require-citizen.js";
import { serviceNavigation } from "./auth/service-navigation.js";
import { sessionLifetime, sessionStoreTtl } from "./auth/session-lifetime.js";
import { sessionWriteRefusals } from "./auth/session-write-refusals.js";
import { assertDeployedConfiguration } from "./deployed-configuration.js";
import { draftContentNotKept } from "./journey/draft-session.js";
import { paymentRedirectOrigins } from "./payment/payment-origins.js";
import { csrfProtection } from "./security/csrf.js";
import { noStore } from "./security/no-store.js";
import { parseMultipart } from "./security/parse-multipart.js";
import { rateLimitPageViews, rateLimitPosts } from "./security/rate-limit.js";
import { redisClientOptions } from "./security/redis-client.js";
import { sessionSettings } from "./security/session.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const chartPath = path.join(__dirname, "../charts/deed-poll-web/values.yaml");
const SESSION_KEY_PREFIX = "web-sess:";
const isDev = process.env.NODE_ENV !== "production" && process.env.VITE_MIDDLEWARE !== "false";

export async function createApp(): Promise<Express> {
  // `REDIS_URL` is omitted so the local `config/default.json` value wins over whatever the vault holds
  // for AAT. The database connection string that used to sit alongside it is gone with the chart's
  // secret list — this service has no database.
  await getPropertiesVolumeSecrets({ chartPath, omit: ["REDIS_URL"] });

  // Immediately after the secrets are mounted and before anything connects to anything: `S2S_SECRET` does
  // not exist in the environment until the line above has run, and failing here rather than at the Redis
  // connection below means the error names the actual fault instead of the first thing it broke.
  assertDeployedConfiguration();

  const { default: config } = await import("config");
  const redisConnection = await getRedisClient(config);
  const app = express();

  app.set("trust proxy", 1);
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(monitoringMiddleware(config.get("applicationInsights")));
  app.use(noStore());
  app.use(configureNonce());
  // The card page is on another origin and is reached by a redirect from a POST, so it has to be named
  // in `form-action` or the browser refuses the hand-over — see `payment/payment-origins.ts`.
  //
  // `isDevelopment` is this app's own `isDev`, which means "the Vite middleware is serving assets", not
  // "NODE_ENV is not production". The only relaxation in the policy exists for Vite's injected `<style>`
  // elements, so keying it this way means `yarn dev:nowatch` — and so the end-to-end suite — runs under
  // the same strict CSP a deployed environment does, in a real browser.
  // IDAM's origin as well as the payment provider's: signing out, and a timed-out form, end with a redirect to IDAM's
  // end-session address, and `form-action` governs where a form's redirects may go.
  // Google's origins only when a container actually loads; see `analytics/google-tag-manager.ts`.
  app.use(
    configureHelmet({
      enableGoogleTagManager: isGoogleTagManagerOn(config.get("gtm")),
      formActionSources: [...paymentRedirectOrigins(), new URL(readIdamSettings().issuerUrl).origin],
      isDevelopment: isDev
    })
  );
  // The guarded store (deed-poll-admin's E01 fix), so a request still in flight cannot write a session back after it
  // was signed out or timed out. Its own key prefix: the records are hashes, not `connect-redis`'s strings, and a
  // pod of either version reading the other's would fail rather than start a fresh session.
  app.use(
    session({
      ...sessionSettings(config.get("session.secret")),
      store: new GuardedSessionStore({ client: redisConnection, prefix: SESSION_KEY_PREFIX, ttl: sessionStoreTtl })
    })
  );
  app.use(sessionWriteRefusals());
  app.use(sessionLifetime());
  // The citizen's answers are read from their draft per request; this keeps them from being written back to the session.
  app.use(draftContentNotKept());
  // Redis is a readiness check and deliberately not a liveness one. Now that the middleware answers 503
  // rather than 200 for a DOWN result, a check on `checks` reaches the liveness probe too — and a cache
  // blip would then restart a process that is perfectly alive, instead of taking it out of the load
  // balancer until the cache is back. `checks` is empty on purpose: liveness asks whether this process
  // can still answer, which is what answering at all demonstrates.
  app.use(
    healthcheck({
      checks: {},
      readinessChecks: {
        redis: hc.raw(() => redisConnection.ping())
      }
    })
  );

  const assetOptions = isDev
    ? {
        entries: {
          index_js: "/src/assets/js/index.ts",
          index_css: "/src/assets/css/index.scss",
          footer_js: "/src/assets/js/footer.ts",
          footer_css: "/src/assets/css/footer.scss"
        },
        viteConfigFile: path.join(__dirname, "../vite.build.ts")
      }
    : { distPath: path.join(__dirname, "../dist") };

  await configureGovuk(app, [__dirname], {
    nunjucksGlobals: {
      gtm: config.get("gtm"),
      dynatrace: config.get("dynatrace")
    },
    assetOptions
  });

  // Everything that guards a state-changing request, mounted here for one reason each:
  //
  //   - after `configureGovuk`, so a refusal can be rendered as a page in the applicant's language, and
  //     so the page-view limit counts page views rather than the stylesheet and scripts each one pulls;
  //   - before `configureCookieManager`, which registers a POST route of its own that must be covered;
  //   - rate limit before the multipart parser and the CSRF check, so a flood of uploads is turned away
  //     before 7MB per request is buffered into memory and before a token is compared. Not before EVERY
  //     body parser: `express.urlencoded` is mounted at the top of this function, so a refused ordinary
  //     form post has already had its body read — which is cheap, and bounded by that parser's own limit;
  //   - the page-view limit before `csrfProtection`, because that is what makes a GET expensive: it mints
  //     a token on the session, and so writes a Redis record, for every visitor;
  //   - multipart parsing before the CSRF check, because the token is a field of that body.
  //
  // The one thing mounted earlier that answers a POST is `healthcheck`, which matches on path and ignores
  // the method. It is left outside the gate on purpose: it changes nothing, and a Kubernetes probe must
  // not depend on a session — nor be counted against the limit of whatever address the probe comes from.
  app.use(rateLimitPosts());
  app.use(rateLimitPageViews());
  // After the rate limiters, so sign-in attempts are limited too, and before the multipart parser, so nobody
  // without a session can make this pod parse an upload (plan `docs/plans/20261201-citizen-sign-in.md`,
  // decision 3).
  app.use(requireCitizen());
  app.use(serviceNavigation());
  app.use(parseMultipart());
  app.use(csrfProtection());

  configureCookieManager(app, {
    categories: {
      essential: ["connect.sid", "__Host-connect.sid"],
      analytics: ["_ga", "_gid", "dtCookie", "dtSa", "rxVisitor", "rxvt"],
      preferences: ["language"]
    }
  });

  app.use(await createSimpleRouter({ path: `${__dirname}/pages` }));
  app.use(notFoundHandler());
  app.use(errorHandler());

  return app;
}

const getRedisClient = async (config: any) => {
  const redisClient = createClient(redisClientOptions(config.get("redis.url")));
  redisClient.on("error", (err) => console.error("Redis Client Error", err));

  await redisClient.connect();
  return redisClient;
};
