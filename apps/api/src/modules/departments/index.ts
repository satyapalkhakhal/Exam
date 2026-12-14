// modules/departments/index.ts
// Barrel: departments on the Prisma repository.

import { departmentsRepository } from './departments.repository.js';
import { createDepartmentsService } from './departments.service.js';

export { createDepartmentsRouter } from './departments.routes.js';
export { createDepartmentsService } from './departments.service.js';
export type { DepartmentsService, DepartmentsRepository } from './departments.service.js';
export { departmentsRepository };

export const departments = createDepartmentsService(departmentsRepository);
