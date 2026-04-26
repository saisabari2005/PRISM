## Plan: PRISM Project Analysis Baseline

Establish a cross-module architecture and risk baseline for PRISM by mapping system boundaries, identifying duplicated capabilities, and prioritizing remediation work. Recommended approach: treat prism-ui + prism-lambda as the institutional production track, evaluate prism-engine as either legacy or specialized standalone, then execute consolidation and hardening in phased increments.

**Steps**
1. Phase 1 - Baseline Inventory
2. Build a canonical module map for prism-ui, prism-lambda, and prism-engine with ownership, entrypoints, runtime dependencies, and deployment targets. Output: one-source architecture snapshot for engineering alignment.
3. Extract endpoint inventories from all API surfaces and group by domain capability (auth, profile, assessment, analytics, feed, interview, resume, scoring).
4. Phase 2 - Contract and Duplication Audit (depends on Phase 1)
5. Compare overlapping features implemented in multiple modules: resume analysis, interview orchestration, aptitude/technical assessment generation, and scoring logic.
6. Define canonical source of truth for each duplicated capability and mark the non-canonical path as migrate/deprecate/retain-with-boundary.
7. Document API and data contracts that must remain stable during migration (request/response schemas, score scale normalization, identity fields, session lifecycle).
8. Phase 3 - Risk Prioritization (depends on Phase 2)
9. Prioritize technical risks by production impact and effort: security (checked-in env), scalability (scan-based queries), reliability (broad exceptions/retry gaps), maintainability (duplicated logic), and quality (missing test coverage).
10. Convert risks into a ranked action backlog with must-fix-now, next-sprint, and backlog tiers.
11. Phase 4 - Validation Strategy (parallel with Phase 3 backlog shaping)
12. Define minimal verification gates per module: API smoke tests, score consistency tests, auth/RBAC checks, and critical user-flow manual checks.
13. Define regression checks for shared capabilities where duplication exists (resume scoring parity, interview token/session flow parity, score formula parity).
14. Phase 5 - Decision and Handoff (depends on Phases 3-4)
15. Produce a decision record for target architecture: consolidated single-platform vs dual-platform with strict boundaries.
16. Publish implementation-ready work packages with file-level scope, owner suggestions, and dependency ordering.

**Relevant files**
- c:/Users/acer/OneDrive - ELCOT/PRISM/README.md — root architecture intent and module positioning
- c:/Users/acer/OneDrive - ELCOT/PRISM/project_summary_for_continuation.md.resolved — current continuity notes and historical context
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-engine/backend/main.py — FastAPI backend entrypoint for standalone assessment flow
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-engine/backend/routers/score.py — standalone score assembly and weighting logic
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-engine/backend/services/score_engine.py — standalone score engine functions
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-lambda/prism-score-service.py — institutional score persistence path
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-lambda/aptitude-service.py — lambda assessment question generation path
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-lambda/technical-service.py — duplicated lambda assessment generation logic
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-lambda/resume-analyzer/main.py — institutional resume analysis implementation
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-lambda/interview-agent/db_based.py — institutional interview agent runtime
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-ui/src/App.tsx — role-based route shell and app composition
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-ui/src/pages/StudentDashboard.tsx — high-complexity student workflow aggregation
- c:/Users/acer/OneDrive - ELCOT/PRISM/prism-ui/src/api/client.ts — shared API client auth and interceptor behavior

**Verification**
1. Confirm endpoint catalogs by static inspection and compare against runtime docs where available (FastAPI docs endpoints, lambda handler paths).
2. Create a capability-to-module matrix and verify each capability has one declared source of truth.
3. Run score parity checks with fixed synthetic inputs across engines/services to detect formula drift.
4. Validate role-based route and API alignment: STUDENT/HOD/ADMIN route access in frontend vs backend authorization assumptions.
5. Validate security baseline: ensure no active secret-bearing env files are tracked; confirm remediation plan for leaked values.
6. Validate testability baseline: enumerate absent tests and define minimum target tests for each critical flow.

**Decisions**
- Included scope: architecture, integration, risk, and readiness analysis across prism-ui, prism-lambda, and prism-engine.
- Excluded scope: direct code edits, deployment changes, and runtime infrastructure changes in this planning pass.
- Working assumption: prism-ui + prism-lambda is the primary institutional track; prism-engine may be parallel/legacy until explicitly confirmed.

**Further Considerations**
1. Product direction decision needed: Option A consolidate into prism-ui + prism-lambda and retire prism-engine overlap; Option B retain both with strict capability boundaries and synchronization contracts.
2. Scoring authority decision needed: Option A lambda scoring is canonical; Option B engine scoring is canonical; Option C introduce shared scoring package consumed by both.
3. Migration risk strategy: Option A quick deprecation with feature freeze; Option B staged migration with dual-write and parity monitoring.
