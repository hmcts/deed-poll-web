# Performance Optimization Guide for HMCTS Monorepo

## Overview
Checklists and practices for optimizing this service: Node.js, Express, Nunjucks and Vite, with Yarn workspaces and Turborepo. **There is no database and no ORM** — the sections the template carried for Prisma and PostgreSQL were removed, because tuning a query plan that does not exist is wasted effort. The latency here is in `deed-poll-api` calls, the Redis session round trip, and the asset bundle.

## Quick Analysis Command
To quickly analyze code for performance issues, provide the specific file or module:

## 🚀 Node.js & Express Optimization Checklist

### Compression & Data Transfer
- [ ] **Enable Gzip compression** - Use `compression` middleware
  ```typescript
  import compression from 'compression';
  app.use(compression({ threshold: 1024 })); // Compress responses > 1KB
  ```
- [ ] **Implement Brotli compression** for static assets (better than gzip)
- [ ] **Use HTTP/2** - Configure via Nginx reverse proxy
- [ ] **Optimize response size** - Send only required fields in API responses

### Middleware Optimization
- [ ] **Audit middleware stack** - Remove unused middleware
- [ ] **Order middleware correctly**:
  1. Lightweight middleware first (e.g., helmet, cors)
  2. Static file serving
  3. Body parsers
  4. Session handling
  5. Authentication
  6. Route handlers
- [ ] **Use route-specific middleware** - Don't apply globally if not needed
- [ ] **Implement conditional middleware loading**
  ```typescript
  if (process.env.NODE_ENV !== 'production') {
    app.use(morgan('dev'));
  }
  ```

### Asynchronous Code Patterns
- [ ] **No synchronous operations** - Replace all sync methods:
  - ❌ `fs.readFileSync()` → ✅ `fs.promises.readFile()`
  - ❌ `crypto.pbkdf2Sync()` → ✅ `crypto.pbkdf2()` with promisify
- [ ] **Use async/await consistently** - Avoid callback hell
- [ ] **Implement proper error handling** - Use try/catch blocks
- [ ] **Use streams for large data** - Process data in chunks
  ```typescript
  import { pipeline } from 'stream/promises';
  await pipeline(readStream, transformStream, writeStream);
  ```

### Caching Strategies
- [ ] **In-memory caching** - Use Redis for session and frequently accessed data
- [ ] **HTTP caching headers** - Set appropriate Cache-Control headers
- [ ] **Static asset caching** - Use CDN or Nginx for static files
- [ ] **API response caching** - Cache expensive computations
  ```typescript
  const cache = new Map();
  const CACHE_TTL = 60000; // 1 minute
  ```

## 🗄️ Data and API Optimization Checklist

**There is no database in this repo**, so there is no ORM, no query plan and no connection pool to tune.
The two things that cost real latency here are `deed-poll-api` calls and the session round trip to Redis.

### `deed-poll-api` calls
- [ ] **Every call has a timeout.** `DEED_POLL_API_TIMEOUT_MS`, and an unparseable value must fall back
      rather than becoming `NaN`
- [ ] **One round trip per page, not several.** If a page needs two things the contract can return
      together, change `openapi.yaml` rather than calling twice
- [ ] **No call in a loop.** A per-item fetch on the request path is the shape to look for
- [ ] **A failed or slow call renders as copy**, not a 500. The adapter returns `ApiResult` and never
      throws, so a page can degrade rather than fail
- [ ] **Nothing applicant-specific is cached.** Caching a fee or a country list is fine; caching an
      application is not

### The session
- [ ] **Store answers, not derived views.** The whole session is serialised to Redis on every request, so a
      cached summary costs on every page, not just the one that shows it
- [ ] **No large blobs.** Uploads go to the API, not into the session
- [ ] **Namespace keys per feature** so two features cannot collide

### Rendering
- [ ] **Derive at render time** from the journey definitions — `/check-answers` is built from the same data
      as the pages, which is why a new field appears there without being added twice
- [ ] **Do no work for a page the applicant will be redirected away from.** Check the branch first

## 📦 Yarn Workspaces & Monorepo Optimization

### Dependency Management
- [ ] **Hoist common dependencies** - Reduce duplication
  ```json
  {
    "workspaces": {
      "packages": ["libs/*", "e2e-tests"],
      "nohoist": ["**/react-native", "**/react-native/**"]
    }
  }
  ```
- [ ] **Use workspace protocol** - For internal dependencies
  ```json
  {
    "dependencies": {
      "@hmcts/auth": "workspace:*"
    }
  }
  ```
- [ ] **Dedupe dependencies regularly** - `yarn dedupe`

### Build Optimization
- [ ] **Implement selective builds** - Only build changed packages
  ```bash
  yarn workspaces focus --production
  ```
- [ ] **Use Turborepo or Nx** for build caching
- [ ] **Parallelize builds** - Configure concurrent builds
- [ ] **Implement incremental TypeScript builds**
  ```json
  {
    "compilerOptions": {
      "incremental": true,
      "tsBuildInfoFile": ".tsbuildinfo"
    }
  }
  ```

## 🔍 General Performance Monitoring

### Application Monitoring
- [ ] **Implement APM** - Use tools like New Relic, DataDog, or Raygun
- [ ] **Track key metrics**:
  - Response time (p50, p95, p99)
  - Throughput (requests/second)
  - Error rate
  - CPU and memory usage
- [ ] **Set up alerting** - For performance degradation
- [ ] **Implement custom metrics** - Business-specific KPIs

### Profiling & Debugging
- [ ] **Use Node.js built-in profiler**
  ```bash
  node --inspect-brk dist/index.js
  ```
- [ ] **Memory leak detection** - Use heapdump and Chrome DevTools
- [ ] **CPU profiling** - Identify hot paths with clinic.js
- [ ] **Trace slow requests** - Implement request ID tracking

## 🎯 Quick Wins (Implement First)

1. **Give every `deed-poll-api` call a timeout** - and make sure an unparseable value falls back
2. **Keep the session small** - it is serialised to Redis on every request
3. **Remove synchronous operations** - Prevent blocking
4. **Optimize middleware order** - Reduce processing overhead
5. **Cache the fee and the country list, never an application**
6. **Check the asset bundle size** - Vite reports it; unstyled pages usually mean a missing manifest
7. **Enable HTTP/2** - Improve loading times

## 🔧 Debugging Slow Performance

When analyzing performance issues:

1. **Profile the application** - Identify bottlenecks
2. **Count the `deed-poll-api` calls per page** - one is usually enough
3. **Review network calls** - Look for waterfall effects
4. **Analyze memory usage** - Check for leaks
5. **Monitor CPU usage** - Identify hot paths
6. **Review logs** - Look for errors and warnings
7. **Load test** - Simulate production traffic
8. **Compare metrics** - Before and after changes

## 📝 Code Review Checklist

Before merging performance-related changes:

- [ ] No synchronous I/O operations
- [ ] Proper error handling with try/catch
- [ ] No `deed-poll-api` call in a loop, and every call has a timeout
- [ ] Appropriate caching implemented, and nothing applicant-specific is cached
- [ ] Memory leaks prevented (cleanup listeners/timers)
- [ ] Nothing derived stored in the session
- [ ] Load tested with realistic data
- [ ] Monitoring/metrics added
- [ ] Documentation updated

## 🏃 Runtime Optimization Tips

### Memory Management
- [ ] **Avoid memory leaks** - Clean up event listeners, timers, closures
- [ ] **Use WeakMap/WeakSet** - For object references that can be garbage collected
- [ ] **Monitor heap usage** - Set --max-old-space-size appropriately
- [ ] **Stream large datasets** - Don't load everything into memory

### CPU Optimization
- [ ] **Avoid blocking the event loop** - Move heavy computation to workers
- [ ] **Use native methods** - They're optimized in C++
- [ ] **Minimize JSON parsing** - Cache parsed results
- [ ] **Optimize loops** - Use for loops over array methods for performance-critical code

### Network Optimization
- [ ] **Use keep-alive connections** - Reduce TCP handshake overhead
- [ ] **Implement request batching** - Combine multiple API calls
- [ ] **Use WebSockets** - For real-time bidirectional communication
- [ ] **Optimize DNS lookups** - Use DNS caching

## 🔒 Security & Performance Balance

- [ ] **Rate limiting** - Prevent abuse without impacting legitimate users
- [ ] **Input validation** - Fast-fail on invalid input
- [ ] **Authentication caching** - Cache JWT validation results
- [ ] **HTTPS optimization** - Use session resumption and OCSP stapling

## 📈 Continuous Improvement

1. **Establish baseline metrics** - Know your current performance
2. **Set performance budgets** - Define acceptable thresholds
3. **Automate performance testing** - Include in CI/CD pipeline
4. **Regular performance audits** - Monthly or quarterly reviews
5. **Track improvements** - Document what worked and what didn't