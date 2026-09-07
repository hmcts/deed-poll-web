import { Module } from '@nestjs/common';

import { PrismaService } from './prisma.service';
import { ReferenceNumberService } from './reference-number.service';
import { SubmissionService } from './submission.service';

@Module({
  providers: [PrismaService, ReferenceNumberService, SubmissionService],
  exports: [SubmissionService, PrismaService],
})
export class SubmissionModule {}
