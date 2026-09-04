/**
 * The reference FORMAT is a cross-application contract (DECISIONS.md D1): two implementations
 * of the atomic increment are safe because the counter row is locked, but two formats are not.
 * These expectations are deliberately written as literals rather than derived from the service,
 * so a change to the format fails here instead of silently producing a second reference scheme
 * in a database the caseworker app also reads.
 */
import { Prisma } from '@prisma/client';

import {
  PUBLIC_PREFIX,
  ReferenceNumberService,
} from './reference-number.service';

describe('ReferenceNumberService', () => {
  const service = new ReferenceNumberService();

  /** Minimal transaction client: only referenceCounter.upsert is used. */
  function txWith(lastSerial: number): {
    tx: Prisma.TransactionClient;
    calls: unknown[];
  } {
    const calls: unknown[] = [];
    const tx = {
      referenceCounter: {
        upsert: (args: unknown) => {
          calls.push(args);
          return Promise.resolve({ year: 2026, lastSerial });
        },
      },
    } as unknown as Prisma.TransactionClient;
    return { tx, calls };
  }

  describe('format', () => {
    it('pads the serial to 5 digits', () => {
      expect(service.formatSerial(1)).toBe('00001');
      expect(service.formatSerial(42)).toBe('00042');
      expect(service.formatSerial(99999)).toBe('99999');
    });

    it('does not truncate a serial past 5 digits', () => {
      // Better a 6-digit reference than a silently duplicated one. 100000 applications in a
      // year is not a real scenario, but losing a digit would collide with 00000.
      expect(service.formatSerial(100000)).toBe('100000');
    });

    it('composes prefix, year and serial as KBDP2026-00001', () => {
      expect(service.compose('KBDP', 2026, 1)).toBe('KBDP2026-00001');
    });

    it('uses the KBDP prefix for public submissions', () => {
      // KBDR belongs to a Deed of Relinquishment, which this journey does not collect.
      expect(PUBLIC_PREFIX).toBe('KBDP');
    });
  });

  describe('allocateSerial', () => {
    it('upserts the year counter, seeding at 1 and otherwise incrementing', async () => {
      const { tx, calls } = txWith(8);
      const serial = await service.allocateSerial(tx, 2026);

      expect(serial).toBe(8);
      // The atomic shape matters more than the return: `increment` compiles to a single UPDATE,
      // so concurrent submissions serialise on the row lock rather than reading-then-writing.
      expect(calls[0]).toEqual({
        where: { year: 2026 },
        create: { year: 2026, lastSerial: 1 },
        update: { lastSerial: { increment: 1 } },
      });
    });
  });

  describe('allocateForSubmission', () => {
    it('derives the year from Date Received in UTC', async () => {
      const { tx, calls } = txWith(8);
      const result = await service.allocateForSubmission(
        tx,
        new Date('2026-08-05T10:00:00Z'),
      );

      expect(result).toEqual({
        referencenumber: 8,
        displayReference: 'KBDP2026-00008',
      });
      expect((calls[0] as { where: { year: number } }).where.year).toBe(2026);
    });

    it('uses UTC, not local time, at a year boundary', async () => {
      // 1 January 2027 00:30 UTC is still 2026 in any timezone behind UTC. Reading the local
      // year would allocate this record into the wrong year's sequence — and the counter is
      // shared with the caseworker app, so the two would disagree about the year in use.
      const { tx } = txWith(1);
      const result = await service.allocateForSubmission(
        tx,
        new Date('2027-01-01T00:30:00Z'),
      );
      expect(result.displayReference).toBe('KBDP2027-00001');
    });

    it('throws rather than guessing a year when the date is invalid', async () => {
      const { tx } = txWith(1);
      await expect(
        service.allocateForSubmission(tx, new Date('not a date')),
      ).rejects.toThrow(/without a valid Date Received/);
    });
  });
});
