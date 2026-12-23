// src/lib/proctor/phone.ts
// Why: decides from the object detector's boxes whether a phone is in view. Pure, unit
// tested. A phone held up close is often labelled "laptop" or "remote", so those count too,
// but only when held in front of the candidate: inside their outline and clear of the
// bottom edge (which is where the candidate's own laptop would be). Screens on desks behind
// are ignored.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface SeenObject {
  name: string;
  score: number;
  box: Box;
}

const PHONE_SCORE = 0.35;
const LOOKALIKE_SCORE = 0.5;
const LOOKALIKES = ['laptop', 'remote'];
export const PHONE_CATEGORIES = ['cell phone', 'person', ...LOOKALIKES];

const area = (b: Box) => b.w * b.h;

function insideShare(inner: Box, outer: Box): number {
  const w = Math.min(inner.x + inner.w, outer.x + outer.w) - Math.max(inner.x, outer.x);
  const h = Math.min(inner.y + inner.h, outer.y + outer.h) - Math.max(inner.y, outer.y);
  return w > 0 && h > 0 ? (w * h) / area(inner) : 0;
}

export function phoneInView(objects: SeenObject[], frame: { width: number; height: number }): boolean {
  if (objects.some((o) => o.name === 'cell phone' && o.score >= PHONE_SCORE)) return true;
  const people = objects.filter((o) => o.name === 'person' && o.score >= 0.5).sort((a, b) => area(b.box) - area(a.box));
  const candidate = people[0];
  if (!candidate) return false;
  return objects.some(
    (o) =>
      LOOKALIKES.includes(o.name) &&
      o.score >= LOOKALIKE_SCORE &&
      area(o.box) < 0.25 * frame.width * frame.height &&
      o.box.y + o.box.h < 0.95 * frame.height &&
      insideShare(o.box, candidate.box) >= 0.9,
  );
}
