// modules/ats/ats.synonyms.ts
// Spellings that mean the same skill, so a resume is not marked down for writing
// "Postgres" where the JD says "PostgreSQL". Each group is matched both ways: a
// JD keyword from a group matches any entry of that group in the resume, as
// whole words, ignoring case. Only add a variant that cannot mean anything else
// in a resume (no bare "Go", "Node" or "R").

export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  // Languages and runtimes
  ['JavaScript', 'JS', 'ECMAScript'],
  ['TypeScript', 'TS'],
  ['Node.js', 'NodeJS', 'Node js'],
  ['Golang', 'Go lang'],
  ['C#', 'C Sharp'],
  ['C++', 'CPP'],
  ['.NET', 'dotnet', 'dot net', 'ASP.NET'],
  // Frameworks and libraries
  ['React', 'React.js', 'ReactJS', 'React js'],
  ['Next.js', 'NextJS', 'Next js'],
  ['Vue', 'Vue.js', 'VueJS'],
  ['Angular', 'AngularJS', 'Angular.js'],
  ['Express', 'Express.js', 'ExpressJS'],
  ['NestJS', 'Nest.js'],
  ['Spring Boot', 'SpringBoot'],
  ['Django REST Framework', 'DRF'],
  // Data stores
  ['PostgreSQL', 'Postgres', 'Postgre SQL', 'PSQL'],
  ['MongoDB', 'Mongo', 'Mongo DB'],
  ['MySQL', 'My SQL'],
  ['MS SQL', 'MSSQL', 'SQL Server', 'Microsoft SQL Server'],
  ['Elasticsearch', 'Elastic Search'],
  // Cloud and ops
  ['AWS', 'Amazon Web Services'],
  ['GCP', 'Google Cloud', 'Google Cloud Platform'],
  ['Azure', 'Microsoft Azure'],
  ['Kubernetes', 'K8s'],
  ['CI/CD', 'CI CD', 'CICD', 'continuous integration'],
  ['REST', 'RESTful', 'REST API', 'REST APIs'],
  ['microservices', 'micro services', 'microservice architecture'],
  // Concepts
  ['OOP', 'OOPs', 'object oriented programming', 'object oriented design'],
  ['DSA', 'data structures and algorithms', 'data structures'],
  ['machine learning', 'ML'],
  ['artificial intelligence', 'AI'],
  ['natural language processing', 'NLP'],
  ['large language models', 'LLM', 'LLMs'],
  ['UI/UX', 'UI UX', 'UX/UI', 'user experience'],
  // Office and analytics tools
  ['Excel', 'MS Excel', 'Microsoft Excel', 'Advanced Excel'],
  ['PowerPoint', 'PPT', 'MS PowerPoint'],
  ['MS Office', 'Microsoft Office'],
  ['Power BI', 'PowerBI'],
  // Finance (broking / research)
  ['DCF', 'discounted cash flow'],
  ['P&L', 'PnL', 'profit and loss'],
  ['CFA', 'Chartered Financial Analyst'],
  ['CA', 'Chartered Accountant'],
  ['CMT', 'Chartered Market Technician'],
  ['NISM', 'NISM certified', 'NISM certification'],
  ['F&O', 'FnO', 'futures and options', 'derivatives'],
  ['KYC', 'know your customer'],
  ['AML', 'anti money laundering'],
  ['equity research', 'equities research'],
  // Marketing / sales
  ['SEO', 'search engine optimization'],
  ['SEM', 'search engine marketing'],
  ['CRM', 'customer relationship management'],
  ['B2B', 'business to business'],
  ['B2C', 'business to consumer'],
  ['Google Ads', 'Google AdWords', 'AdWords'],
];

/** Lower case, hyphens and runs of spaces as one space: the key a term is looked up by. */
export const synonymKey = (term: string): string => term.trim().toLowerCase().replace(/[\s-]+/g, ' ');

const BY_KEY = new Map<string, readonly string[]>();
for (const g of SYNONYM_GROUPS) for (const t of g) BY_KEY.set(synonymKey(t), g);

/** The term and every spelling of it that counts as the same skill (the term first). */
export function variantsOf(term: string): string[] {
  const g = BY_KEY.get(synonymKey(term));
  if (!g) return [term];
  return [term, ...g.filter((t) => synonymKey(t) !== synonymKey(term))];
}

/** One key per skill: two JD spellings of the same skill count once. */
export const canonicalKey = (term: string): string => synonymKey(BY_KEY.get(synonymKey(term))?.[0] ?? term);
