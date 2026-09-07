/**
 * Writes a completed journey to the database.
 *
 * One transaction covers reference allocation and the case insert, so a failure cannot leave a
 * consumed serial with no case attached to it — the reference sequence would then have a hole
 * that looks like a lost application.
 *
 * DURABILITY, stated plainly: if this write fails, the applicant's ~15 pages of input are still
 * in their session and the error page invites them to try again — but a session expiry or a
 * closed browser loses it. That is accepted for a prototype and is item 4 on D1's list of what
 * must change before development begins (an outbox, a queue, or a resumable draft).
 */
import { Injectable, Logger } from '@nestjs/common';

import { JourneyState } from '../journey/journey-session';
import { getUploads } from '../journey/journey-session';
import { buildRecord, INITIAL_STATE } from './build-record';
import { PrismaService } from './prisma.service';
import { ReferenceNumberService } from './reference-number.service';

export interface SubmissionResult {
  id: string;
  displayReference: string;
}

/** Upload fields whose file metadata is worth recording as a note. */
const UPLOAD_FIELDS = [
  'ajuploadsupporting_multiupload_1',
  'consentlettertolodgeonbehalfofanadult_multiupload_1',
  'minorsconsentletter_multiupload_1',
] as const;

@Injectable()
export class SubmissionService {
  private readonly logger = new Logger(SubmissionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly referenceNumbers: ReferenceNumberService,
  ) {}

  /**
   * Persist a journey. Returns the new case's id and display reference.
   *
   * `submittedAt` is injected rather than read from the clock here so a test can assert the
   * exact dates written, and so every date column on one record carries the same instant.
   */
  async submit(
    state: JourneyState,
    submittedAt: Date = new Date(),
  ): Promise<SubmissionResult> {
    const data = buildRecord(state, submittedAt);
    const documentNote = this.describeUploads(state);

    const created = await this.prisma.$transaction(async (tx) => {
      const ref = await this.referenceNumbers.allocateForSubmission(
        tx,
        submittedAt,
      );
      return tx.deedPoll.create({
        data: {
          ...data,
          referencenumber: ref.referencenumber,
          displayReference: ref.displayReference,
          state: INITIAL_STATE,
          // Uploaded file metadata is recorded as a note rather than as
          // DeedPollSupportingDocument rows. Those rows require a documentTypeId, and the
          // journey never asks which TYPE a file is — inventing a type would put a guess in
          // the caseworker's evidence list. A note is honest about what is known.
          //
          // METADATA ONLY, never bytes: Steve's decision for Phase 3, consistent with the
          // session (see journey-session.ts). So an abandoned or rejected application leaves
          // no file behind, and `virus_scan` stays theoretical rather than becoming a live
          // exposure — see DECISIONS.md D9.3.
          ...(documentNote
            ? { notes: { create: [{ note: documentNote }] } }
            : {}),
        },
        select: { id: true, displayReference: true },
      });
    });

    // Reference, not personal data. D1 and the plan both forbid PII in logs.
    this.logger.log(`Submission stored: ${created.displayReference}`);

    return {
      id: created.id,
      displayReference: created.displayReference ?? '',
    };
  }

  /**
   * One note summarising every file the applicant attached.
   *
   * Bounded to the note column's 2000 characters. Truncation names how many were omitted rather
   * than silently dropping them, so a caseworker knows to ask.
   */
  private describeUploads(state: JourneyState): string | null {
    const lines: string[] = [];
    for (const field of UPLOAD_FIELDS) {
      for (const file of getUploads(state, field)) {
        lines.push(
          `${file.originalName} (${file.mimeType}, ${file.sizeBytes} bytes)`,
        );
      }
    }
    if (lines.length === 0) return null;

    const header = `Files attached online (metadata only, no file stored): ${lines.length}`;
    let note = [header, ...lines].join('\n');
    if (note.length > 2000) {
      const kept: string[] = [];
      let length = header.length;
      for (const line of lines) {
        if (length + line.length + 40 > 2000) break;
        kept.push(line);
        length += line.length + 1;
      }
      note = [
        header,
        ...kept,
        `… and ${lines.length - kept.length} more not listed`,
      ].join('\n');
    }
    return note;
  }
}
