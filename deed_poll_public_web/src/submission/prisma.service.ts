/**
 * Prisma client as a Nest provider.
 *
 * This app holds its own client and its own connection pool against the database
 * `power_app_nest` owns. That is shared-database integration, a recognised anti-pattern,
 * accepted for PROTOTYPING ONLY and recorded as technical debt in DECISIONS.md D1 — which also
 * lists what must change before development begins (the public app should hold no DB
 * credentials and no Prisma client).
 *
 * Two constraints follow from D1 and are enforced elsewhere, noted here because this file is
 * where a reader will look:
 *   - migrations are owned SOLELY by power_app_nest; there is no migrations directory and no
 *     `prisma:migrate` script in this app's package.json;
 *   - the schema copy in prisma/schema.prisma must not drift from power_app_nest's. A CI gate
 *     (`npm run check:schema-drift`) fails the build if it does.
 */
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
