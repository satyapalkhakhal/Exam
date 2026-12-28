// modules/security/index.ts
// Barrel: the security report on the Prisma repositories and the exam module's review flags.

import { exam } from '../exam/index.js';
import { resultsRepository } from '../results/results.repository.js';
import { securityRepository } from './security.repository.js';
import { createSecurityService } from './security.service.js';

export { createSecurityRouter } from './security.routes.js';

export const security = createSecurityService({ repo: securityRepository, results: resultsRepository, getFlagsBatch: exam.getFlagsBatch });
