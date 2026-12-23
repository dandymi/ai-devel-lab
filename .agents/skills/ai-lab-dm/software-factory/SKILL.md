---
name: software-factory
description: "Manage a software factory: REQUEST→RELEASE pipeline with AI agents, structured specs, isolated environments, tests, review, release and delivery metrics."
---

# Software Factory - Operational Guide

## Why a factory is needed

A coding agent can finish a feature before you've finished reviewing the previous one. In the end
you find:

- twelve PRs waiting for attention
- three with failing tests
- two touching the same files
- one introducing a dependency nobody approved
- one that looks complete but does not implement the requested behavior

Every agent reports its task as done. Almost nothing is ready to ship.

CircleCI (September 2026) reported a +15% rise in feature-branch activity alongside an almost 7%
decline in mainline throughput: **the team is more active but not better at delivering software.**

A software factory is the system that connects AI workers to the rest of the delivery, so that the
work is defined, the environment is prepared, implementation is supervised, results are verified and
accepted changes are moved toward release — recording what happened and knowing when something
failed.

Three follow-up points from the source:

- The gap is not just "code is slow" — **generating code is not the hard part; managing everything
  that happens *after* is.** Software still needs requirements, architecture, tests, integration,
  security review, deployment controls and feedback from production. Making code generation faster
  does not automatically make those faster, and can make them *worse*.
- The idea **predates modern AI**: software engineering has long used build systems, automated
  testing, release pipelines and production monitoring to make development repeatable. Coding agents
  are a new kind of worker; the factory is what connects them to that existing delivery system.
- The factory has two boundaries: it **begins with an accepted requirement** and **ends with a
  verified outcome**; in between it coordinates the work.

## The production line

```
REQUEST → SPECIFICATION → HUMAN APPROVAL → IMPLEMENTATION → TEST & VALIDATE → CODE REVIEW → MERGE → RELEASE → MONITOR & LEARN
```

Each stage may contain one or more agents or ordinary tools. Not every stage needs an LLM: a test
runner does not need a model to know whether an assertion passed, a branch-protection rule does not
need a model to check whether CI status is green, and a human-approval checkpoint must not be
replaced by a sentence in a prompt when the decision requires real authorization.

## Key principles

- Define the work before implementing (specs, not "an issue and hope")
- Prepare an isolated development environment for each implementation
- Use automated tests to verify results
- Do not confuse an agent finishing its conversation with the engineering task being complete
- Record what happened and know when something failed
- Build gradually: start with one repo and one agent, then add specs, tests, isolation, review, release and measurements

## Suggestions distilled from the source (Sections 1–30)

The core principles and practical steps from the source article (Sections 1–30), combined into
actionable guidelines for building and operating the factory.

### Foundation & Setup
1. **Predictability over model power.** A predictable repository (standard layout, clear entry
   points, automated tests, setup scripts) is more important than the "smartest" model. If a human
   struggles to find where to start, an agent will fail.
2. **One workspace per task.** Provide agents with an isolated development environment (container
   or workspace) per task to prevent file collisions and side effects between parallel runs.
3. **Local verification loops.** The agent should have a fast, local feedback loop (linting, unit
   tests) within its isolated workspace before the code ever reaches the central CI.
4. **Maintenance first.** Start the factory with low-risk, high-volume maintenance work
   (dependency updates, documentation, simple bug fixes) before delegating complex product
   decisions.

### Operation & Verification
5. **Connect Code to Requirement.** Every pull request must be explicitly linked to the
   specification/issue it implements. The factory should reject changes that don't have a
   traceable origin.
6. **Classify Failures.** Distinguish between **logical failures** (code is wrong), **flaky tests**,
   and **environment failures** (network down). Route logical failures back to the agent; route
   environment failures to the human operator.
7. **Runtime visibility.** Give agents the ability to see the application *run* (logs, console
   output, status codes). An agent that only sees static text is "blind" to runtime bugs.
8. **Risk-based automation.** Determine automation depth by risk:
   - *Low risk* (typos, CSS): Fully automated path to merge.
   - *Medium risk* (new feature): Human code review required.
   - *High risk* (DB migrations, auth, security): Manual gates and human approval.

### Reliability & Measurement
9. **Dependable Recovery.** A factory is only as good as its rollback. The system must be able to
   automatically undo a change if production monitoring detects a regression.
10. **Measure finished work, not output.** Track **Lead Time** (Request → Release) and **Mainline
    Throughput**. Do not measure lines of code or agent "activity"; a high volume of unmerged
    code is a failure, not a success.
11. **Ownership rules.** When running parallel agents, define clear ownership boundaries
    (e.g., by directory or service) to prevent conflicting changes to the same files.

## Stage by stage

### REQUEST — the requirement is accepted
- A user or product manager requests a change to the application.
- A planning step decides what the change actually means.
- Output: an accepted and trackable requirement (issue on Gitea).

### SPECIFICATION — structured spec
- Write structured specifications for the requirements.
- The agent reads the specs and uses them as the implementation contract.
- Output: a specification document describing behavior, inputs, outputs and edge cases.

### HUMAN APPROVAL — human checkpoint before the work
- A human approves (or rejects) the spec, asking for changes when needed.
- This must not be replaced by a sentence in a prompt when real authorization is required.
- Output: documented go-ahead to implement.

### IMPLEMENTATION — the agent writes the code
- The coding agent inspects the repo, prepares the code and implements according to the spec.
- It works in an isolated environment (container or dedicated workspace).
- Output: implemented code on a separate branch.

### TEST & VALIDATE — automated tests
- Automated tests verify the behavior of the implementation.
- Tests run in controlled, reproducible environments.
- Output: test results (pass/fail), coverage report.

### CODE REVIEW — human or tool review
- A human reviewer or tools check quality, adherence to the spec and dependencies.
- Output: approval, change request or rejection.

### MERGE — landing on mainline
- Branch protection: the merge happens only when CI is green and tests pass.
- The factory verifies that release criteria are met.
- Output: change merged on main.

### RELEASE — release under established controls
- Approved code is released following the team's controls.
- Output: version released to production or staging.

### MONITOR & LEARN — feedback from production
- Production monitoring; the factory records behavior and provides feedback.
- The information feeds the continuous-improvement loop.
- Output: production metrics, feedback for the next iteration.

## How to measure whether the factory works

- Record the time between REQUEST and RELEASE (lead time).
- Measure the pass/fail rate of tests.
- Monitor the number of PRs waiting for review (backlog).
- Track the average time to complete each stage.
- Verify that tests pass before merge.
- Compare feature-branch activity vs mainline throughput (the CircleCI signal).

## Mapping to the lab (VPS srv1619230, /opt/arch)

| Factory component | Tool / location in the lab |
|---|---|
| Requirement / issue tracker | Gitea (`/opt/arch/devel/gitea`, devel+common+agents networks) |
| Coding agents | hermes, opencode, pi, codex (stack `agents`, shared workspace `/workspace`) |
| Isolated environment | dev-box container (`/opt/arch/devel/dev`), SSH on `100.89.99.65:2222` |
| CI / tests | act_runner stack `ci` (`/opt/arch/scripts/11-ci-runner.sh`) |
| Git host | Gitea (source of truth), GitHub `dandymi` as source/showcase |
| LLM access | LiteLLM (`/opt/arch/gateway`), FreeLLMAPI (`/opt/arch/agents/freellmapi`) |
| Secrets | `/opt/arch/secrets` (600) and `.env` (600); never in chat or logs |
| Observability | Prometheus/Grafana/Loki/Alloy/cAdvisor (`/opt/arch/scripts/10-observability.sh`) |
| Shared workspace | `/workspace` mounted in all agent containers |

## Operating notes

- Everything under `/opt/arch`, one stack per group; data only in bind mounts (only named volume `portainer_data`).
- Ports only on `127.0.0.1` or tailnet IP `100.89.99.65`; never `0.0.0.0`.
- Secrets in `/opt/arch/secrets` (600) and `.env` (600); Vaultwarden as the vault (signup closed).
- One Docker network per group (`infra`, `common`, `devel`, `agents`, `gateway`, `ade`).
- After any structural change: update the lab page, ARCHITECTURE.md, INVENTORY-VPS.md and this skill.
- The factory is not ready until it is measurable.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] Each item has a trackable REQUEST -> spec -> impl -> test -> review -> merge artifact, and an agent finishing its conversation is NOT counted as the task being complete.
- [AT2] Tests pass before merge (CI green) and the release meets the declared release criteria.
- [AT3] Effectiveness is observable: lead time REQUEST->RELEASE and the PR backlog are recorded.
