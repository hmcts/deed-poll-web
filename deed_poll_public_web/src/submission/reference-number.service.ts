/**
 * Reference-number allocation for a public submission.
 *
 * PORTED from power_app_nest/src/deed-poll/reference-number.service.ts, deliberately narrowed
 * to the create path — a public applicant never re-prefixes or renumbers an existing case, so
 * `parse()` and `reprefixForUpdate()` are not carried over.
 *
 * D1 permits two implementations of the atomic increment because the counter row is locked, so
 * both apps serialise on it. It does NOT permit two FORMATS. `KBDP{year}-{serial}` with a
 * 5-digit zero-padded serial is asserted in reference-number.service.spec.ts against the same
 * expectations as the caseworker app, so a drift breaks a test here rather than producing two
 * incompatible reference schemes in one database.
 *
 * Every public submission is `KBDP`: the `KBDR` prefix belongs to a Deed of Relinquishment,
 * which this journey does not collect. The prefix is still a parameter rather than a literal,
 * so the shape stays comparable to the caseworker app's.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Prefix for every case this journey creates. Relinquishment (KBDR) is out of scope. */
export const PUBLIC_PREFIX = 'KBDP';

@Injectable()
export class ReferenceNumberService {
  /** 5-digit zero-padded serial, matching the source flow's `formatNumber(…, '00000')`. */
  formatSerial(serial: number): string {
    return String(serial).padStart(5, '0');
  }

  /** Build the composite display reference from its three parts. */
  compose(prefix: string, year: number, serial: number): string {
    return `${prefix}${year}-${this.formatSerial(serial)}`;
  }

  /**
   * Allocate the next serial for a year, atomically, inside the caller's transaction.
   *
   * `increment` compiles to `lastSerial = lastSerial + 1` in a single UPDATE, so concurrent
   * transactions serialise on the row lock and a serial is never skipped or duplicated. The
   * upsert seeds the year's counter at 1 on the first record of that year.
   *
   * The counter is keyed by year alone because the serial is shared across KBDP and KBDR — so
   * this app's allocations and the caseworker app's cannot collide.
   */
  async allocateSerial(
    tx: Prisma.TransactionClient,
    year: number,
  ): Promise<number> {
    const counter = await tx.referenceCounter.upsert({
      where: { year },
      create: { year, lastSerial: 1 },
      update: { lastSerial: { increment: 1 } },
    });
    return counter.lastSerial;
  }

  /**
   * Allocate a reference for a new submission. Must be called inside a transaction.
   *
   * The year comes from Date Received, which for a public submission is the moment of
   * submission. The caseworker app throws when Date Received is absent rather than guessing a
   * year; here it is always supplied by the caller, so that branch cannot arise — but the
   * argument is still required rather than defaulted, so it cannot silently become "now" if a
   * caller forgets it.
   */
  async allocateForSubmission(
    tx: Prisma.TransactionClient,
    dateReceived: Date,
  ): Promise<{ referencenumber: number; displayReference: string }> {
    if (!(dateReceived instanceof Date) || Number.isNaN(dateReceived.getTime())) {
      throw new Error(
        'Cannot allocate a reference number without a valid Date Received to derive the year',
      );
    }
    const year = dateReceived.getUTCFullYear();
    const serial = await this.allocateSerial(tx, year);
    return {
      referencenumber: serial,
      displayReference: this.compose(PUBLIC_PREFIX, year, serial),
    };
  }
}
