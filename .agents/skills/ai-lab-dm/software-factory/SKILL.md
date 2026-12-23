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

## Suggestions distilled from the source (¶1–30)

The intro (paragraphs 1–30) and section 1 of the source article, plus the overlapping principles from
the different published implementations (specification writing, autonomous coding, continuous
integration, recurring maintenance), combine into these concrete suggestions. Use them to design a
practical factory a developer or small team can build gradually.

1. **Build a system around the whole job, not an issue-throw.** Don't hand the agent an issue and
   hope; define the work, prepare the environment, supervise implementation, check the results and
   move accepted changes toward release.
2. **Cover the full delivery scope, not just code.** Requirements, architecture, tests, integration,
   security review, deployment controls and production feedback — all of it, or the faster code
   generation just shifts the bottleneck (and can make it worse).
3. **Watch the delivery metric, not just activity.** Track feature-branch activity vs mainline
   throughput; a team can get more active without delivering better (CircleCI 2026: +15% branch
   activity, −7% mainline throughput).
4. **Never conflate "the agent finished talking" with "the task is complete."** The engineering task
   is done only when the outcome is verified: tests green, reviewed, merged under the team's controls.
5. **Record what happened and detect failures.** The factory logs outcomes and knows when something
   failed, so failures are routed back for correction instead of shipping.
6. **Build gradually, in this order.** Start with one repository and one coding agent, then add the
   missing pieces: specifications → automated tests → work isolation → code review → automation/CI →
   recovery/rollback → measurements.
7. **Pick the right tool per stage.** Some stages run several agents; others use ordinary software
   (a test runner, a branch-protection rule, a release control). Reserve LLMs for stages that truly
   need judgment, and keep authorization checkpoints human rather than a sentence in a prompt.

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
