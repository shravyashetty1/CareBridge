# AI Usage Log

| Date | Who | Tool | What for | Checked by |
| --- | --- | --- | --- | --- |
| 2026-11-08 | Shravya | Claude | Repo setup steps | Shravya |
| 2026-11-08 | Shravya | Claude | Wrote seed generator (data.ts, generate.ts) | Shravya ran it and checked the JSON |
| 2026-11-26 | Shravya | Claude | Repo setup, Docker, Supabase and pgTAP help | Shravya ran and checked each step |
| 2026-11-27 | Shravya | Claude | React app, Supabase client and Vercel deploy steps | Shravya ran it; build passes, live site checked |


| Date | Who | Tool | What for | Checked by |
|2026-11-04| shalini | Claude | Scoring function v1:scoring.py, test_scoring.py(16 tests),make_vectors.py ad scoring_test_vectors.json | shalini ran pytest (16 passed),checked,read every function;merged in PR#3 |
|2026-11-04| Shalini | Claude | greedy_vs_hungarian.py(greedy 100 vs Hungarian 165 example)and CONTRACTS_scoring.md | ran it and checked the totals |
|2026-11-26| Shalini |Claude|matching.py(randon,greedy,hungarian matching),test_matching.py (15 test) and run_matching_demo.py| ran pytest (56 passed ),checked the 2x2 example (greedy 100 hungarian 165)and a 3x3 example |
|2026-11-27 | Shalini |Claude and chat gpt | generate.py(data generator),metrics.py,experiment.py(20 runs),plots.py(3 charts),their tests and ASSUMPTIONS .md |ran pytest(56 passed),checked the metrics on example,checked 60 rows in experiment.csv |
| 2026-11-28 | Shravya | Claude | Seed insert script, Browse and Login pages, Vercel setup, merge fixes | Shravya ran and tested each on local Supabase; build passes |