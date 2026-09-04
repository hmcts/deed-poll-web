import { Module } from '@nestjs/common';
import { JourneyController } from './journey.controller';
import { SubmissionModule } from '../submission/submission.module';

@Module({ imports: [SubmissionModule], controllers: [JourneyController] })
export class JourneyModule {}
