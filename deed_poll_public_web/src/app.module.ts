import { Module } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { JourneyModule } from './journey/journey.module';

@Module({
  imports: [
    // Rate limiting: a public form is an abuse target.
    //
    // The limit must clear automated traffic as well as human traffic. The conformance
    // harness issues ~200 requests in a few seconds and was returning 429 at 100/min,
    // which looked like missing pages rather than throttling. A human completing a
    // 15-page journey (with back-links, error re-renders and asset requests) can also
    // exceed 100/min legitimately.
    //
    // 1000/min per IP still stops scripted flooding while leaving real use, and the
    // harness, well clear. Tighten per-route in production if abuse patterns emerge, and
    // note that behind a load balancer this keys on the proxy IP unless trust proxy is set.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
    JourneyModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
