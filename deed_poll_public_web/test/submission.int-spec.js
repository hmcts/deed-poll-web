"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Integration — the real Postgres `power_app_nest` owns.
 *
 *   npm run test:int          (requires the DB up and migrated)
 *
 * The unit specs prove the MAPPING (build-record.spec.ts) and the reference FORMAT
 * (reference-number.service.spec.ts) with no database at all. Neither can prove that a row
 * actually lands: a column Prisma rejects, a VarChar the journey can overflow, or a transaction
 * that silently rolls back would pass every unit test and lose the applicant's application.
 * That gap is what this file closes.
 *
 * Everything created here is deleted in afterAll, and the counter row used is a far-future year
 * so a run cannot disturb the sequence a caseworker sees.
 */
const client_1 = require("@prisma/client");
const client_2 = require("@prisma/client");
const reference_number_service_1 = require("../src/submission/reference-number.service");
const submission_service_1 = require("../src/submission/submission.service");
/** Far future, so this never collides with real or seeded data. */
const TEST_YEAR = 2998;
const SUBMITTED_AT = new Date(`${TEST_YEAR}-06-01T09:30:00Z`);
const ADULT = {
    answers: {
        journeytype_radios_1: 'Adult',
        ajyourself_radios_1: 'Yes, I am changing my own name',
        ajnewname_text_1: 'Alexandra',
        ajnewname_text_2: 'Jane',
        ajnewname_text_3: 'Okonkwo',
        ajoldname_text_1: 'Alexander',
        ajoldname_text_3: 'Smith',
        applicantsaddress_address_1: {
            address_line_one: '12 Cedar Road',
            address_line_two: 'Flat 4',
            city: 'Leeds',
            county: 'West Yorkshire',
            postcode: 'LS1 4AB',
            country: 'England',
        },
        ajcurrentstatus_radios_1: 'Married/civil partnership',
        ajnationality_radios_1: 'British citizen',
        ajnationalityact_radios_1: 'Section 1 (1)',
        ajconsent_checkboxes_1: ['agreed'],
        submittersemailaddress_email_1: 'a.okonkwo@example.com',
        contacttelephonenumber_number_1: '+44 7700 900123',
    },
    visited: [],
    uploads: {
        ajuploadsupporting_multiupload_1: [
            { originalName: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: 51234 },
            { originalName: 'utility-bill.jpg', mimeType: 'image/jpeg', sizeBytes: 204800 },
        ],
    },
};
describe('SubmissionService (integration, real DB)', () => {
    const prisma = new client_1.PrismaClient();
    const service = new submission_service_1.SubmissionService(prisma, new reference_number_service_1.ReferenceNumberService());
    const createdIds = [];
    async function reset() {
        // Notes cascade on delete, so removing the case is enough.
        if (createdIds.length) {
            await prisma.deedPoll.deleteMany({ where: { id: { in: createdIds } } });
            createdIds.length = 0;
        }
        await prisma.referenceCounter.deleteMany({ where: { year: TEST_YEAR } });
    }
    beforeAll(async () => {
        await reset();
    });
    afterAll(async () => {
        await reset();
        await prisma.$disconnect();
    });
    it('writes a case and allocates the first reference of the year', async () => {
        const result = await service.submit(ADULT, SUBMITTED_AT);
        createdIds.push(result.id);
        expect(result.displayReference).toBe(`KBDP${TEST_YEAR}-00001`);
        const row = await prisma.deedPoll.findUniqueOrThrow({
            where: { id: result.id },
            include: { notes: true },
        });
        // The four things a caseworker needs to see a new online application at all.
        expect(row.state).toBe(client_2.DeedPollState.Received);
        expect(row.type).toBe(client_2.DeedPollType.Adult);
        expect(row.postCounter).toBe(client_2.PostCounter.Online);
        expect(row.referencenumber).toBe(1);
        // A representative sample of the mapping, surviving a real round-trip through Postgres.
        expect(row.newForename).toBe('Alexandra');
        expect(row.oldSurname).toBe('Smith');
        expect(row.applicantAddress2).toBe('Flat 4, West Yorkshire');
        expect(row.applicantEmail).toBe('a.okonkwo@example.com');
        expect(row.nationalitySubject).toBe('applicant');
        expect(row.nationalitySectionProvenance).toBe('applicant-asserted');
        expect(row.dateReceived).toEqual(SUBMITTED_AT);
        // Upload metadata as one note, not as document rows the journey cannot type.
        expect(row.notes).toHaveLength(1);
        expect(row.notes[0]?.note).toContain('passport.pdf');
        expect(row.notes[0]?.note).toContain('utility-bill.jpg');
    });
    it('gives the next submission the next serial, not a duplicate', async () => {
        const second = await service.submit(ADULT, SUBMITTED_AT);
        createdIds.push(second.id);
        expect(second.displayReference).toBe(`KBDP${TEST_YEAR}-00002`);
    });
});
