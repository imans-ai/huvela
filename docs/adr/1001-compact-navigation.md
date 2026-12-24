# 1001 — Compact navigation for everyday and specialist work

Status: accepted, 2026-11-18

## Context

The sidebar needed to be smaller and better organized. The first navigation design kept specialist work behind drill-downs, but left For me and My team open at the root. As areas shipped, those two sections grew to 64 root rows for an owner.

## Decision

- Keep the Home shortcuts first (Home, Inbox, Directory, feed), followed by For me and My team as single drill-down rows. Within each, the overview stays first and related destinations share collapsible rows. The For me landing still offers large action links and applies Actor Stage rules; My team still opens the team overview.
- Merge Talent and Engagement into **Talent and culture**. Climate, recognition, the HR service desk and intranet administration retain their destinations there; the worker-facing Wellbeing page belongs in For me. This updates the earlier placements of these destinations, not their access rules.
- Group secondary time-tracking tools under Personnel administration. Keep configuration under Settings with a link to its existing landing; group the Settings rows by topic. Keep Governance separate so audit, privacy and ethics remain easy to locate.
- Leave each destination's URL, Permission, and disabled state intact. A shared accordion row has no additional Permission: the App Shell hides it when none of its children is visible. Navigation search continues to include the authorized child destinations.

## Consequences

Infrequent pages take another step from the sidebar but remain searchable and directly linkable. The current App Shell already provides single-open accordion rows and drill-downs with a Back control on desktop and phones, so this needs no App Shell release or re-vendoring.
