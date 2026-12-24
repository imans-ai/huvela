# 0177 — A demo installation

Status: accepted, 2026-11-19

## Context

Demo data is one fictional story, loaded automatically in development on an empty Organization and kept out of production. Every area adds its own facts to that shared story. A team needs a hosted installation to try the whole product with fictional data and real sign-in.

## Decision

This amends the development-only restriction. A production artifact includes the story loader, persona routes and client card only when built with `HUVELA_DEMO_BUILD=1`. That artifact activates the demo only when started with `NUXT_HUVELA_DEMO=on`. A default artifact has no demo entry points to activate. Development continues to load the story as before.

The same runner loads the same story into an empty Organization in one transaction after reference defaults. It still sets the demo marker that blocks external transmission. The host still requires real sign-in in production; only the original Host session's owner or admin permission can switch personas, and acting as a persona cannot grant new Host Permissions. The standalone shell labels the installation as fictional in every supported language.

In a demonstration installation and in development, an unlinked Host User with the switch Permission starts as the Administrator persona if they have not chosen a persona before. The choice is recorded through the audited switch, so it survives a restart, and an explicit return to oneself is remembered until the user chooses another persona. The demonstration banner identifies the current persona and links to the switcher on Home.

## Consequences

A hosted demo requires a separate build and data store. A runtime-only toggle would be easier to deploy but would ship the story and its entry points to every production installation. Turning the runtime flag off is not a data reset. The default production bundle check continues to reject the story, loader and persona routes.
