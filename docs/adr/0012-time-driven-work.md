# 0012 — Time-driven work without a scheduler seam

Status: accepted, 2026-11-14

## Context

Reminders, escalation, expiry alerts, retention disposal, outbox delivery and digests are driven by time. The App Kit jobs seam offers only `enqueue(name, payload, { delaySeconds, idempotencyKey })`; there is no recurring schedule, and Huvela may not bring its own.

## Decision

The `scheduler` kernel module is the only place that deals with time-driven work; no area enqueues timed jobs itself.

- **Read-time evaluation first.** Current state is an as-of read (ADR 0006), and "due", "overdue" and "expiring" are computed when read. Future-dated changes need no activation job.
- **Durable due-work rows are the truth** for anything that must happen while nobody is looking: kind, subject, due instant, status, attempt, idempotency key. A delayed job is only a wake-up for a row; its handler re-reads state and does nothing if the work is already done or no longer relevant.
- **An hourly per-Organization tick** (`huvela.scheduler.tick`, idempotency key per Organization and hour) sweeps every row with `due <= now`, drains the outbox as a backstop and re-enqueues itself. It is bootstrapped idempotently at boot and on the first request of an Organization in each hour, so a broken chain heals. After downtime it does not replay missed ticks: stale reminders are collapsed, missed deadlines are shown as missed, and disposal re-checks Legal Holds. "Due" is evaluated in the time zone of the Legal Entity or Establishment concerned.
- The outbox is also nudged by a job enqueued after commit, so reactions are not delayed until the next tick.

A recurring-schedule seam with missed-run reconciliation is requested upstream; when it exists it replaces the tick inside this module and nothing else changes.

## Consequences

- A Host that runs no job worker runs no time-driven work; unattended deadlines are only as reliable as the Host's runner. Features with legal deadlines must also show overdue state at read time.
- Many Organizations inside Imans need jitter on the tick.
