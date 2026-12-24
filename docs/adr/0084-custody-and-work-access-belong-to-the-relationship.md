# 0084 — Custody and Work Access belong to an Employment Relationship, never to the Person

Status: accepted, 2026-11-14

## Context

A Person may hold two Employment Relationships at once, in two Legal Entities, and may move between entities through a new relationship (ADR 0014). If equipment and access hung on the Person, ending one relationship would take back the notebook and the login the other one needs, and a group transfer would look like nothing happened although the employer changed.

## Decision

- The holder of a Custody is one Employment Relationship, or a Work Location for shared equipment. A Work Access belongs to one relationship. Holdings, returns and revocations are computed per relationship.
- Ending one of two relationships touches only its own rows. Where one account serves both, the entitlement of the ended relationship is removed and the account is only disabled when no other entitlement needs it; the Person-user Link and the Host User are never touched because one relationship ended.
- A transfer between Legal Entities proposes a carry-over: the old Custody closes with reason `transferred` (no physical return) and a new one opens under the new relationship with a new Term of Responsibility. It is never silent.
- A reinstatement issues new Custodies and new Work Access through a `return` Journey; nothing is "un-returned".

## Consequences

- The same thing can appear twice in a person's history under two relationships; reads that want "what this human holds" join through the Person and say so.
