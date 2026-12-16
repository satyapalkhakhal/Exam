// src/components/candidate/FeedbackCard.tsx
// Why: the optional "How was your exam?" form on the submission screen (BRD 2.0). It never
// blocks anything else on the page: Skip just hides it for this visit, a failed send keeps the
// answers and shows an error, and once sent (or already sent) it becomes a thank-you line.
// Radio groups are native inputs (keyboard and screen-reader friendly) styled as buttons.

import { useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Star } from 'lucide-react';
import {
  ExamFeedbackSchema,
  FEEDBACK_COMMENTS_MAX,
  FEEDBACK_DETAILS_MAX,
  FEEDBACK_DIFFICULTIES,
  FEEDBACK_DIFFICULTY_LABELS,
  FEEDBACK_RATING_LABELS,
} from '@exam/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useSubmitFeedback } from '@/api/candidate/feedback';
import { feedbackDefaults, toFeedbackPayload, type FeedbackFormValues } from '@/lib/feedback';

const RATINGS = [1, 2, 3, 4, 5] as const;
const CHOICE = 'Please choose an option';

const pill = 'cursor-pointer rounded-lg border border-input bg-background px-3 py-1.5 text-sm transition-colors hover:bg-muted peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:font-medium peer-focus-visible:ring-2 peer-focus-visible:ring-ring';

export function FeedbackCard({ applicationId, feedbackGiven }: { applicationId: string; feedbackGiven: boolean }) {
  const [skipped, setSkipped] = useState(false);
  const [sent, setSent] = useState(false);
  const submit = useSubmitFeedback(applicationId);
  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<FeedbackFormValues>({
    // Validation is the shared schema; the unset radios (undefined) are what it rejects.
    resolver: zodResolver(ExamFeedbackSchema) as unknown as Resolver<FeedbackFormValues>,
    defaultValues: feedbackDefaults(),
  });
  const rating = Number(watch('overallRating') ?? 0);
  const issues = watch('technicalIssues');
  const comments = watch('comments') ?? '';
  const details = watch('technicalIssueDetails') ?? '';

  if (feedbackGiven || sent) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Thanks for your feedback.
      </p>
    );
  }
  if (skipped) return null;

  const onSubmit = handleSubmit((v) =>
    submit.mutate(toFeedbackPayload(v), { onSuccess: () => setSent(true) }),
  );
  const yesNo = (name: 'timeEnough' | 'technicalIssues', label: string) => (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium text-foreground">{label}</legend>
      <div className="flex gap-2">
        {[true, false].map((val) => (
          <label key={String(val)} className="relative">
            <input
              type="radio"
              className="peer sr-only"
              name={name}
              checked={watch(name) === val}
              onChange={() => setValue(name, val, { shouldValidate: true })}
            />
            <span className={pill + ' inline-block'}>{val ? 'Yes' : 'No'}</span>
          </label>
        ))}
      </div>
      {errors[name] && <p className="text-xs text-destructive" role="alert">{CHOICE}</p>}
    </fieldset>
  );

  return (
    <section aria-label="Exam feedback" className="rounded-lg border border-border bg-card p-4 text-left print:hidden">
      <h2 className="text-sm font-semibold text-foreground">How was your exam?</h2>
      <p className="mb-3 text-xs text-muted-foreground">Optional. It takes under a minute and helps us improve.</p>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium text-foreground">Overall experience</legend>
          <div className="flex items-center gap-1">
            {RATINGS.map((n) => (
              <label key={n} className="relative">
                <input
                  type="radio"
                  className="peer sr-only"
                  name="overallRating"
                  checked={rating === n}
                  onChange={() => setValue('overallRating', n, { shouldValidate: true })}
                />
                <span className="block cursor-pointer rounded p-1 peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                  <Star className={`h-7 w-7 ${n <= rating ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground/50'}`} aria-hidden="true" />
                  <span className="sr-only">{n} of 5, {FEEDBACK_RATING_LABELS[n]}</span>
                </span>
              </label>
            ))}
            <span className="ml-2 text-sm text-muted-foreground" aria-live="polite">
              {rating > 0 ? FEEDBACK_RATING_LABELS[rating as 1 | 2 | 3 | 4 | 5] : ''}
            </span>
          </div>
          {errors.overallRating && <p className="text-xs text-destructive" role="alert">Choose a rating</p>}
        </fieldset>

        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium text-foreground">How difficult was the exam?</legend>
          <div className="flex flex-wrap gap-2">
            {FEEDBACK_DIFFICULTIES.map((d) => (
              <label key={d} className="relative">
                <input type="radio" className="peer sr-only" value={d} {...register('difficulty')} />
                <span className={pill + ' inline-block'}>{FEEDBACK_DIFFICULTY_LABELS[d]}</span>
              </label>
            ))}
          </div>
          {errors.difficulty && <p className="text-xs text-destructive" role="alert">{CHOICE}</p>}
        </fieldset>

        {yesNo('timeEnough', 'Was the time enough?')}
        {yesNo('technicalIssues', 'Did you face any technical issues?')}

        {issues === true && (
          <div className="space-y-1.5">
            <label htmlFor="fb-details" className="text-sm font-medium text-foreground">What went wrong?</label>
            <Textarea id="fb-details" rows={3} maxLength={FEEDBACK_DETAILS_MAX} {...register('technicalIssueDetails')} />
            <p className="text-right text-xs text-muted-foreground">{details.length} / {FEEDBACK_DETAILS_MAX}</p>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="fb-comments" className="text-sm font-medium text-foreground">Anything else? (optional)</label>
          <Textarea id="fb-comments" rows={3} maxLength={FEEDBACK_COMMENTS_MAX} {...register('comments')} />
          <p className="text-right text-xs text-muted-foreground">{comments.length} / {FEEDBACK_COMMENTS_MAX}</p>
        </div>

        {submit.isError && (
          <p className="text-sm text-destructive" role="alert">Could not send your feedback. Please try again, or skip.</p>
        )}
        <div className="flex gap-2">
          <Button type="submit" loading={submit.isPending}>Send feedback</Button>
          <Button type="button" variant="ghost" onClick={() => setSkipped(true)} disabled={submit.isPending}>Skip</Button>
        </div>
      </form>
    </section>
  );
}
