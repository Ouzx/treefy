```diff
-Legend: ① round 1 (fixes #12, #13)
+Legend: ① round 1 (fixes #12, #13) · ② round 2 (fix #15)
 Nightly backup: copy every volume offsite before its retention window closes (W)
 │
 ├── 1. Who starts a backup → backup(volume)
 │   ├── scheduled_run .... the nightly timer, per region
 │   ├── manual_run ....... someone presses "Back up now"
-│   ├── catch-up ........ per region at catchUpHours (default 4 hours)
+│   ├── catch-up timer ... per region at catchUpHours (default 4 hours)
 │   │   ├── first copy: last run before the volume's deadline (D)
 │   │   │   └── missed → copied on a later run while W is open
 │   │   ├── retry: every run, for volumes still marked PENDING
 │   │   │     (W open, spare slots allowed) ← everything parked below lands here
 │   │   └── from D+3 days (or the last run before W): the slow tier when slots run out
 │   └── restore_check .... volumes a restore test found stale
 │
 ├── 2. backup() picks a target
 │   ├── not a volume / read-only / past W / backups disabled → skip
 │   ├── its own bucket → use it
-│   ├── legacy bucket → use it until moved
-│   │     (read-only after the move)
 │   ├── spare slot: fast pool → shared pool → slow tier (in its window)
 │   │     claimed atomically, never a slot already holding a copy;
 │   │     ① regions compared as 2-letter codes
 │   ├── nothing → empty run (placeholder), unless empty runs are off
 │   └── copy row written → batched per region for 10 min → one upload job
+│         ② once batched, nothing fails the run: a failed log or schedule error
+│         no longer frees the slot while the batch still sends it
 │
 ├── 3. Uploader: sends the batch to storage (≤ 5 uploads per job)
 │   ├── a retry of the same job starts from its saved progress
+│   │   ├── ② died mid-send → look in the upload log for our upload
+│   │   │     (newer than the mark, same file count)
+│   │   │     → landed: read its result │ not landed: send it again
 │   │   ├── nothing sent yet → fresh run
 │   │   ├── ① replacements fetched but not sent → upload them first
 │   │   └── otherwise → already copied, skip
 │   ├── reading the result, per rejected file
 │   │   ├── 4040 / 4100 (volume gone) → dropped, not fatal
 │   │   ├── 4290 on a spare slot → storage gives a replacement
 │   │   │     (old row marked [STALE], fresh slot) → next upload
 │   │   │   └── ① no replacement left → dropped; the other files keep going
 │   │   │       └── all files dropped → the run ends early
 │   │   │           └── the batch is logged as "empty" ← see step 5
+│   │   └── any other error → held back; ② saved as a drop right away
 │   └── a failure before the result is read (network, timeout)
 │         → queue retry, resuming as above
+│
 ├── 4. Backend reads the outcome (src/jobs/outcome.ts:42)
 │   ├── success → per file
 │   │   ├── real copy ....... VERIFIED
-│   │   └── spare / empty ... no action
+│   │   └── spare / empty ... log line only
 │   ├── failed → alert ← `alerts.ts#notify`
+│   │   └── ② nothing reached storage → every slot handed back
+│   │         (spare → placeholder + slot freed; real → requeued)
 │   └── retry by hand
 │       ├── refused when the failure freed slots
 │       └── allowed after a mid-send death
 │
 └── 5. Next nightly run: every placeholder is retried while W is open
       the newest copy wins by id when two rows tie,
-      so a parked placeholder beats the row before it
+      so a parked placeholder beats the stale row before it
```
