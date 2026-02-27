<!--
Sync Impact Report
- Version change: N/A → 1.0.0
- Modified principles: N/A (initial creation)
- Added sections:
  - Core Principles (4 principles)
  - Quality Gates
  - Development Workflow
  - Governance
- Removed sections: N/A
- Templates requiring updates:
  - .specify/templates/plan-template.md ✅ compatible (Constitution Check section present)
  - .specify/templates/spec-template.md ✅ compatible (Success Criteria aligns with principles)
  - .specify/templates/tasks-template.md ✅ compatible (test-first and polish phases align)
- Follow-up TODOs: None
-->

# Cloud Manager Constitution

## Core Principles

### I. Code Quality

All code MUST be clear, maintainable, and consistent. The following
rules are non-negotiable:

- Every module, function, and component MUST have a single, well-defined
  responsibility.
- Code MUST follow the project's established style guide and linting
  rules. No warnings or errors permitted in CI.
- Dead code, unused imports, and commented-out blocks MUST be removed
  before merge.
- All public interfaces MUST be self-documenting through descriptive
  naming. Comments are reserved for non-obvious intent or rationale.
- Cyclomatic complexity per function MUST NOT exceed 10. Functions
  exceeding this limit MUST be decomposed.
- Duplicated logic MUST be extracted only when used in three or more
  locations (Rule of Three). Premature abstraction is prohibited.

**Rationale**: Predictable, readable code reduces onboarding time,
review burden, and defect rates. Strict limits on complexity prevent
technical debt accumulation.

### II. Testing Standards

Every code change MUST be accompanied by tests that verify correctness.
Testing is a prerequisite, not an afterthought:

- New features MUST include unit tests covering all acceptance criteria.
- Bug fixes MUST include a regression test that reproduces the defect
  before the fix is applied.
- All tests MUST pass before a branch is eligible for merge. Failing
  tests block the pipeline unconditionally.
- Tests MUST be deterministic: no reliance on wall-clock time, random
  seeds, network calls, or shared mutable state.
- Integration tests MUST be written for any cross-boundary interaction
  (API calls, database queries, third-party services).
- Test coverage MUST NOT decrease with any commit. Coverage regressions
  block merge.

**Rationale**: Tests are the executable specification of the system.
Without them, refactoring is unsafe and regressions are inevitable.

### III. User Experience Consistency

The user interface MUST present a unified, predictable experience across
all features and surfaces:

- All user-facing components MUST use the project's design system
  (tokens, spacing, typography, color palette). Ad-hoc styling is
  prohibited.
- Interaction patterns (navigation, forms, feedback, error states) MUST
  be consistent across all views. A user who learns one flow MUST be
  able to predict others.
- Error messages MUST be actionable: state what went wrong, why, and
  what the user can do next.
- Loading and empty states MUST be explicitly designed and implemented
  for every asynchronous operation.
- Accessibility MUST meet WCAG 2.1 AA compliance. Interactive elements
  MUST be keyboard-navigable and screen-reader compatible.

**Rationale**: Inconsistent UX erodes user trust and increases support
burden. A design system enforced at the code level prevents drift.

### IV. Performance Requirements

The system MUST meet defined performance targets under expected load.
Performance is a feature, not an optimization pass:

- Page load (Largest Contentful Paint) MUST be under 2.5 seconds on a
  median connection.
- API responses MUST complete within 200ms at p95 under normal load.
- Client-side interactions MUST render within 100ms (no perceptible
  delay).
- Memory usage MUST remain stable over extended sessions; memory leaks
  are treated as P1 defects.
- Database queries MUST use indexed lookups for all user-facing paths.
  Full table scans on production data are prohibited without explicit
  justification.
- Bundle size MUST be tracked per release. Increases exceeding 5% MUST
  be justified and approved.

**Rationale**: Users abandon slow applications. Defined, measurable
targets prevent performance regressions from shipping unnoticed.

## Quality Gates

All pull requests and code reviews MUST verify compliance with every
principle above. The following gates are enforced:

- **Lint gate**: Zero warnings, zero errors from the configured linter.
- **Test gate**: All tests pass; coverage does not decrease.
- **Performance gate**: Lighthouse or equivalent benchmark does not
  regress beyond defined thresholds.
- **Accessibility gate**: Automated a11y checks pass (axe-core or
  equivalent).
- **Review gate**: At least one reviewer confirms adherence to UX
  consistency and code quality standards.

Failure of any gate blocks merge. No exceptions without documented
justification approved by the project lead.

## Development Workflow

The development process MUST follow these steps for every change:

1. **Branch**: Create a feature, hotfix, or release branch per Gitflow
   conventions.
2. **Specify**: Define acceptance criteria before writing code. Link to
   the relevant spec or user story.
3. **Test first**: Write or update tests that describe the expected
   behavior. Confirm they fail.
4. **Implement**: Write the minimum code to pass all tests.
5. **Validate**: Run the full test suite, linter, and performance checks
   locally.
6. **Review**: Submit a pull request. All quality gates MUST pass before
   review begins.
7. **Merge**: Squash or merge commit into the target branch. Tag
   releases per SemVer.

Skipping steps is prohibited. If a step cannot be completed (e.g., no
test infrastructure exists yet), the first task is to build that
infrastructure.

## Governance

This constitution is the authoritative source of project standards. In
case of conflict between this document and any other guide, template, or
convention, this constitution takes precedence.

### Amendment Procedure

1. Propose the change as a pull request modifying this file.
2. Include rationale for the change and its impact on existing
   principles.
3. At least one project maintainer MUST approve.
4. Update the version number per SemVer rules:
   - MAJOR: Principle removed or redefined incompatibly.
   - MINOR: New principle or section added.
   - PATCH: Clarification or wording improvement.
5. Update `Last Amended` date.
6. Propagate changes to dependent templates (plan, spec, tasks).

### Compliance Review

Every sprint retrospective (or equivalent review cycle) MUST include a
constitution compliance check. Systemic violations MUST result in either
a process fix or a constitution amendment — not silent tolerance.

**Version**: 1.0.0 | **Ratified**: 2026-02-23 | **Last Amended**: 2026-02-23
