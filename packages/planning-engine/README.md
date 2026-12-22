# @syllo/planning-engine

Deterministic, explainable planning logic for Syllo. These are pure TypeScript functions with no I/O, no clock access and no Node-only APIs, so they run on Node, in browsers and on Hermes. Every function takes `now: Date` and the user's IANA `timezone` explicitly. Calendar maths comes from `@syllo/utils`.

The inputs are engine-local interfaces (`EngineTask`, `EngineEvent`, `EngineStudySession`, `StudyPreferences`, `AvailabilityRule`), defined in `src/types.ts`. The API layer maps database rows to these types. User-facing text is never produced here. Every explanation is a `Message` of the form `{ key, params }`, and the keys are listed at the end of this file.

## Priority engine (`priority.ts`)

The score is `100 × Σ(wᵢ·vᵢ) / Σwᵢ`. Each factor `vᵢ ∈ [0,1]`:

| Factor | Default weight | Normalisation curve |
| --- | --- | --- |
| deadlineUrgency | 30 % | `2^(−daysLeft / 3)`: halves every 3 days. It is 1 when the task is due or overdue, and 0 when there is no deadline. |
| timePressure | 25 % | `clamp((remaining / available) / 0.8, 0, 1)`: saturates once the work needs 80 % of the free study time. |
| academicImportance | 20 % | Base value by type: exam 1.0, summative 0.9, test 0.85, research 0.75, presentation/group 0.7, practical 0.6, formative 0.55, assignment 0.5, homework 0.45, revision/custom 0.4, reading 0.35, personal 0.3. If `importance` (1–5) is set, the value is the mean of the base and `(importance−1)/4`. |
| difficulty | 10 % | `(difficulty−1)/4`. An unknown difficulty counts as 0.5. |
| preparationProgress | 10 % | `1 − progress`, where progress comes from progress %, then subtasks, then actual/estimate. |
| personalGoals | 5 % | `goalRelevance`, or 1 if the subject is one of the student's goal subjects. |

**Thresholds** (configurable): critical ≥ 70, high ≥ 45, medium ≥ 25, otherwise low.

**Explicit rules**, applied in this order after the score:
1. A task with no deadline is capped at MEDIUM.
2. An overdue task becomes CRITICAL (`overdue{days}`).
3. If the remaining work does not fit into the free study time before the deadline, the task becomes CRITICAL (`doesNotFit{neededMinutes, availableMinutes}`).
4. A manual override wins over everything, and the explanation says so (`manualOverride{level, computedLevel}`).

Completed and archived tasks return `null`. Unfinished dependencies are reported (`blockedBy{count}`) but do not change the level.

In `computePriorities`, "available time" is the capacity from availability (`min(daily cap, free window minutes)` per day). Work that is due earlier is subtracted from it. Tasks that share a deadline compete with each other symmetrically, so if several tasks due at the same time cannot all fit, every one of them is flagged.

**Recalculation helpers:**
- `nextPriorityChangeAt(task, ctx)` returns the next instant at which the level changes purely because time passes. It is found analytically from the urgency curve, then refined by binary search to 1-minute precision.
- `shouldRecalculate(prev, next)` returns true when the level, the overdue state, the fits state or the blocked state changes, or when the score moves by 5 points or more.

## Availability (`availability.ts`)

The availability for each day is built in five steps:
1. Start from the date override if there is one. Otherwise a free day, a free weekday or a weekend with weekends off gives no windows. Otherwise use the weekday rules. The defaults are Mon–Fri 15:00–21:00 and Sat–Sun 10:00–20:00.
2. Clamp the windows to `latestFinish`.
3. Subtract sleep.
4. Subtract blocking events, including their buffers. All-day events and `deadline` markers do not block unless `blocksStudy` is set. Protected events always block.
5. Subtract extra busy intervals, clip to `now`, and drop windows shorter than the minimum session length.

Windows are built from local wall-clock times, so they stay correct across DST changes.

## Scheduler (`scheduler.ts`)

The scheduler is a greedy, deterministic, earliest-deadline-first (EDF) algorithm. Ties are broken by stable sorts on level, then score, then id.

1. Take incomplete tasks only.
2. Remaining work = estimate × (1 − progress) − minutes already in fixed future sessions.
3. Compute availability.
4. Treat protected commitments as fixed: events, plus sessions that are locked, manual, in progress or completed. These are never moved.
5. Build free windows per day.
6. Order the tasks. Overdue tasks come first, then tasks by work cut-off (EDF), with ties broken by priority level, then score, then id. Tasks without a deadline go last. Prerequisites are placed before their dependants.
7. Split the work into sessions of `minSessionMinutes`…`maxSessionMinutes`, balanced so that 110 → 40/40/30. No session is longer than `breakFrequencyMinutes`.
8. Keep at least `minBreakMinutes` between any two study sessions.
9. Never create overlaps. Placement only uses free windows minus every placed session.
10. Stay within `maxDailyStudyMinutes`, with a separate weekend cap if one is set. Fixed sessions count towards the cap.
11. Leave a buffer before deadlines. A date-only school deadline means "hand it in that school day", so the work is finished by the evening before. With a time, the work finishes `deadlineBufferMinutes` early. If neither leaves room, the deadline itself is used (`bufferSkipped`).
12. Give tests time to prepare. Assessments are spread over `assessmentLeadDays`: one revision session per day, evenly spaced, with the last one the day before the test. If needed, revision spills to earlier days.
13. Report work that does not fit in `unschedulable` with `shortfallMinutes` and a reason (`noTimeBeforeDeadline` / `dailyLimit` / `noTimeInHorizon`). Work that does fit comes with explanations of the key decisions.

**Flexible sessions:** only sessions that are auto, unlocked, planned and in the future are movable. With the default `stability: true`, an existing flexible slot is kept when it is still valid, so a re-plan moves only the affected sessions. Ids are reused, and new ids are `auto:<taskId>:<n>`.

**Preferences:**
- Preferred study periods are tried first within each day.
- `taskOrder` (`hard_first` / `easy_first`) re-orders a day's new sessions, but only when every constraint still holds afterwards.

The invariants are covered by a seeded property test: no overlaps, breaks kept, no study during sleep or events, daily caps respected, deadlines met and fixed sessions preserved.

## Other modules

- **reschedule:**
  - `proposeReschedule` applies changes to the state: a missed session, a session that overran, a task completed early, a new task or a new event. It then re-runs the stable scheduler and diffs the result into `{moves, creates, removals, unchanged, conflicts, explanation, impact}`.
  - `applyProposal` applies a proposal and `invertProposal` undoes it. Neither ever touches fixed sessions.
- **conflicts:** finds overlapping events and sessions, sessions during sleep, sessions after their deadline, and days over the daily limit.
- **workload:** planned minutes per day and per week, broken down by subject.
  - Day pressure: above 100 % of the cap is overloaded, at least 85 % is high, at least 40 % is normal. Two assessments due the next day also make a day high.
  - It suggests moving flexible sessions to lighter days before the deadline.
- **freeTime:** simulates working from `now` through today's windows in break-separated blocks and answers "finish by HH:mm".
- **quickAvailability:** fills N free minutes in priority order. It picks a whole task if one fits, otherwise subtasks that fit, otherwise partial progress of at least 15 minutes.
- **grades:**
  - Supports the LV 1–10 scale and percentages, using the band table 95/87/77/67/58/47/34/21/11 %.
  - Averages can be weighted per grade or per category. Formative grades are excluded by default, excluded grades never count, and averages can be filtered by term.
  - The term grade rounds half up by default (the usual practice in Latvian schools). The rounding mode is configurable.
  - Simulator functions: `simulateAverage`, `requiredGradeForTarget` (returns `null` when even the maximum grade is not enough) and `assessmentImpact`.
- **spacedRepetition:** an SM-2 variant. The algorithm is documented in the file header.
- **duplicates:**
  - Normalises text (diacritics, numerals, ranges, abbreviations) and combines token Jaccard similarity with trigram Dice similarity.
  - A different set of exercise numbers halves the similarity.
  - The final score is 0.7·text + 0.15·subject + 0.15·date.
  - A matching source id or content hash is a definite duplicate.
  - `contentHash` uses a pure-JS SHA-256.
- **durations:**
  - Default estimates by type × difficulty.
  - Personalised estimates use the geometric mean of the actual/estimate ratio with shrinkage toward 1 (prior strength 3, at least 3 samples). The most specific pool with enough samples is used: subject+type, then subject, then type.
- **insights:** produced only when there is enough data (at least 4 samples in the last 28 days). Covers underestimated or overestimated subjects, productive periods, frequently postponed subjects, average time per type, and subjects that need more preparation.
- **recovery:**
  - Triages work into do_now / schedule / ask_teacher / defer, and builds a realistic plan with the scheduler.
  - `needsClarification` lists the items to raise with the teacher.
- **backpack:** a LV/EN keyword lexicon plus defaults per subject, recurring items (filtered by weekday and subject), and subject materials for each lesson.
- **daily:** completed and remaining counts, minutes, progress %, predicted finish, the next action, and a recommendation card such as "45 minutes before training → do X".

## i18n message keys (key → params)

**priority**
- `priority.reason.overdue{days}`
- `doesNotFit{neededMinutes,availableMinutes}`
- `dueToday` / `dueTomorrow` / `dueInDays{days}`
- `assessmentToday` / `assessmentTomorrow` / `assessmentInDays{days}`
- `noDeadline`
- `needsMinutes{minutes}`
- `tightOnTime{percent}`
- `highImportance`
- `difficult`
- `notStarted`
- `partlyDone{percent}`
- `personalGoal`
- `cappedNoDeadline{level}`
- `blockedBy{count}`
- `manualOverride{level,computedLevel}`
- `priority.headline.{critical|high|medium|low}`
- `priority.headline.manual{level}`
- `priority.factor.{deadlineUrgency|timePressure|academicImportance|difficulty|preparationProgress|personalGoals}`

**availability**
- `availability.reason.freeDay`
- `weekendOff`
- `noFreeTime`

**scheduler**
- `scheduler.reason.readyBeforeSchoolDay`
- `finishBeforeDeadline{bufferMinutes}`
- `bufferSkipped`
- `overdueAsap`
- `alreadyPlanned{minutes}`
- `afterDependency{count}`
- `splitIntoSessions{count,minutes}`
- `spreadBeforeAssessment{days}`
- `continuesLater{minutes}`
- `scheduler.session.preferredPeriod`
- `revision{index,total}`
- `beforeDeadline`
- `fixed`
- `taskOrder{order}`
- `scheduler.unschedulable.noTimeBeforeDeadline{shortfallMinutes}`
- `dailyLimit{shortfallMinutes}`
- `noTimeInHorizon{shortfallMinutes}`

**reschedule**
- `reschedule.explanation.missedSession{taskId,minutes}`
- `sessionOverran{minutes,taskId}`
- `taskCompleted{taskId}`
- `newTask{taskId}`
- `newEvent{eventId,eventType}`
- `deadlinesAtRisk{count}`
- `reschedule.summary{moves,creates,removals}`

**conflict**
- `conflict.eventsOverlap{minutes}`
- `sessionsOverlap{minutes}`
- `sessionOverlapsEvent{minutes,eventType}`
- `sessionInSleep{minutes}`
- `sessionAfterDeadline{taskId}`
- `dailyLimitExceeded{date,minutes,limit}`

**workload**
- `workload.day.overloaded{minutes,limit}`
- `highPressure{minutes,assessments}`
- `free`
- `workload.suggestion.moveSession{fromDate,toDate,minutes,taskId}`

**freeTime**
- `freeTime.finishBy{time,minutes,freeAfterMinutes}`
- `notToday{minutes,overflowMinutes}`
- `nothingLeft{freeMinutes}`

**quick**
- `quick.reason.fitsCompletely{minutes}`
- `subtasksFit{count,minutes}`
- `partialProgress{minutes,remainingAfter}`

**duplicate**
- `duplicate.reason.sameSource`
- `identicalContent`
- `sameSubjectAndDate{percent}`
- `similarText{percent}`

**insights**
- `insights.underestimatedSubject{subjectId,percent,weeks}`
- `overestimatedSubject{subjectId,percent,weeks}`
- `productivePeriod{period,percent}`
- `frequentlyPostponed{subjectId,count}`
- `averageTime{type,minutes}`
- `subjectNeedsMorePrep{subjectId}`

**recovery**
- `recovery.reason.longOverdue{days}`
- `askForExtension{shortfallMinutes}`
- `overdueQuickWin{minutes}`
- `overdueSchedule{days}`
- `upcoming{days}`
- `deferNoDeadline`
- `recovery.summary{overdueCount,upcomingCount,totalMinutes,days}`

**backpack**
- `backpack.item.{calculator|sportsClothes|sportsShoes|workbook|textbook|printedWorksheet|laptop|artSupplies|ruler|compass|headphones|atlas|dictionary|swimwear|usbDrive|signedForm|money|indoorShoes}`
- `backpack.item.subjectMaterials{subjectId}`
- `backpack.item.custom{label}`
- `backpack.reason.lesson{subjectId}`
- `task{taskId}`
- `recurring`

**daily**
- `daily.next.continueSession{taskId}`
- `startSession{taskId,time}`
- `doTask{taskId,minutes}`
- `allDone`
- `daily.recommendation.beforeEvent{minutes,taskId,eventType,eventId}`
- `freeNow{minutes,taskId}`
- `daily.headline.nothingDue`
- `allDone{count}`
- `progress{completed,total,remainingMinutes}`

Params such as `subjectId`, `taskId` and `eventId` are ids. The UI resolves them to names before formatting the message. `period` is one of morning, afternoon, evening or night. `type` and `eventType` are enum values.
