// modules/analytics/index.ts
// Barrel: HR analytics on the Prisma repositories.

import { resultsRepository } from '../results/results.repository.js';
import { analyticsRepository } from './analytics.repository.js';
import { createAnalyticsService } from './analytics.service.js';
import { createCandidateReportService } from './candidateReport.service.js';

export { createAnalyticsRouter, download } from './analytics.routes.js';
export { testDrivesOf } from './analytics.service.js';

export const candidateReports = createCandidateReportService({ repo: analyticsRepository, results: resultsRepository, now: () => new Date() });

export const analytics = createAnalyticsService({ repo: analyticsRepository, results: resultsRepository, now: () => new Date() });
