# BRD 2.0 status

As of 2026-12-28. Replaces the status columns of `BRD2_Remaining_Tasks.xlsx` (15 Dec), which are out of date.

## Done

| Area | Item | Where |
|---|---|---|
| Exam engine | OTP login, instructions, timer with 10-minute alert | Live |
| Exam engine | MCQ and written questions, auto-submit, AI evaluation | Live |
| Security | One active session; tab, copy, paste, right-click and focus tracking | Live |
| Security | Shared IP / nearby location flags, shown to admins only (Q19) | Live |
| HOD module | HOD login, departments, own-department access, qualifying for rounds 2 and 3, interview round | Live |
| Reports | Time per question, question difficulty, logout history, CSV exports | Live |
| Candidate | Post-exam feedback and its report | Live |
| Candidate | Instant MCQ score after submission | Live |
| Email | Shortlist email with interview details and delivery status | Live |
| Proctoring | Camera check, face / looking away / phone / second person / camera lost | UAT |
| Proctoring | Automatic pause, HOD alert, Paused exams page (resume / end) | UAT |
| Proctoring | Camera snapshots: start, every 90 s and each violation; review on the candidate page and Paused exams | Branch `feature/brd2-hr-analytics` |
| Security | Live warning when a candidate leaves the exam tab or window, with a running count (paste already warned) | Branch `feature/brd2-hr-analytics` |
| Security | Security reports page: suspicious activity, shared networks, nearby starts, device and IP changes; Excel | Branch `feature/brd2-hr-analytics` |
| Reports | HR analytics: attendance, completion times, scores, question accuracy and time | Branch `feature/brd2-hr-analytics` |
| Reports | Top N per job profile round across colleges, academics alongside, CSV | Branch `feature/brd2-hr-analytics` |
| Reports | Consolidated candidate report: everyone in a round, and one page per candidate with every question; Excel, CSV, print | Branch `feature/brd2-hr-analytics` |

## Remaining, can be built now

| # | Area | Item | What is left | Priority |
|---|---|---|---|---|
| 1 | Security | Admin alerts | Repeated logins, exam opened on another device. Who is alerted, and how, is still open (Q21) | Medium |
| 2 | Candidate | Final result | Marks and accuracy including written answers (Q12) | Medium |

## Remaining, needs an answer first

| # | Area | Item | Question |
|---|---|---|---|
| 3 | Reports | PDF reports | Which reports, and is there a sample format? (Q18) The candidate report can already be saved as PDF from the browser's print dialog |
| 4 | Sessions | Recovery after a network drop | Does it need approval, and is lost time given back? (Q20) |
| 5 | Candidate | Arihant branding section | Is it more than the current banner? (Q23) |
| 6 | Proctoring | Pause and snapshot rules | What if nobody resumes a paused exam? How long are snapshots kept? |

## Rules used in analytics

- **Absent**: could take the exam, never started, and the drive is over (its window ended, or it was closed after someone sat it). Otherwise "not yet appeared". Candidates who are not eligible or have not passed resume screening are left out (while ATS is switched off, resume screening is ignored).
- **MCQ accuracy**: correct answers out of those who answered.
- **Scores and ranking**: submitted evaluations only. Ranked by exam marks with no tie-break (Q15): equal marks share a rank and a tie at the cut stays in. N defaults to 50 and can be set up to 500 (Q14).
- **Rank on the candidate report** is always across the whole round, even when one college is picked.
- **AI and examiner marks** on the report are for written questions: AI once every one is scored, examiner once the evaluation is submitted.
- **Time** leaves out camera pauses, here and in the results export.

## Rules used in the live warnings

- Leaving the tab warns at once; losing focus with the exam still visible warns after 1 second, so a browser prompt or notification does not count.
- A tab switch also takes the focus: the two together count as one. The activity log still records each raw event, so its totals can be higher than the count the candidate sees.
- The warning stays until the candidate presses Continue exam. The timer keeps running. It never pauses or ends the exam, whatever the count.
- No warning while the exam is paused.

## Rules used in the security report

- One test round, or one of its drives. Only candidates who started count, and a reset attempt does not.
- **Suspicious activity** lists anyone with a review flag, a camera pause, or an exam that was reopened or signed in to again while running. One or two tab switches, or lost focus alone, are not listed.
- **Shared network**: 3 or more candidates started from one IP. **Nearby start**: within 100 m and 2 hours. Both are the same rules as the flags on the other admin lists, and both are normal in a campus lab.
- Candidates outside the chosen round or drive are counted but not named, so an HOD never sees another department's candidates.
- The page is its own feature in Feature Control ("Security reports"), on for HODs by default. The Excel file also needs "Result exports".
