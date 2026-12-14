// modules/feedback/index.ts
// Barrel: the post-exam feedback report on the Prisma repository.

import { feedbackRepository } from './feedback.repository.js';
import { createFeedbackService } from './feedback.service.js';

export { createFeedbackRouter } from './feedback.routes.js';
export { createFeedbackService } from './feedback.service.js';
export type { FeedbackService } from './feedback.service.js';

export const feedback = createFeedbackService({ repo: feedbackRepository });
