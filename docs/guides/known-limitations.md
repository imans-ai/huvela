# Known limitations

What does not work yet, or not the way you might expect, in Huvela 0.1. We would rather you read it here
than find it out later.

## Interface

- Many screens are rough: spacing, density, wording and empty states differ between areas.
- Some pages only say that they are not available yet.
- Small screens work in self-service, less so in administration. Many touch targets are too small.
- Accessibility is incomplete: there is no skip link, page changes are not announced to screen readers, and
  some avatars have low contrast in dark mode.

## Security and privacy

- **Survey answers and your logs.** Climate surveys and other anonymous questionnaires store no link to
  the person. A proxy that logs request bodies would still record who sent what. Turn that off before you
  run an anonymous survey.
- **There is no second factor**, and sensitive changes such as a bank account do not ask for the password
  again.
- **Uploaded files are not scanned** for malware.
- **An external payroll provider** needs a regular account with limited access. There is no narrower kind
  of account yet.

## Not there yet

- **E-mail.** Huvela sends none. Notifications appear only in the app, and you hand an invitation over
  yourself.
- **Access without an account.** Candidates, new hires and former employees cannot open a link of their
  own. Recruiters enter the candidates, and there is no public careers page.
- **People without an e-mail address** cannot sign in.
- **Dedicated devices.** The screens for a shared time clock or kiosk exist, but a device cannot sign in by
  itself.
- **Qualified digital signatures** (ICP-Brasil), and PDF output: documents are generated as HTML.

## Payroll and law

- Huvela prepares payroll and imports its results. It does not calculate the full payroll.
- It does not transmit eSocial, FGTS Digital or any other filing.
- The time clock is not a certified recorder (REP-P).
- The Brazil pack has points waiting for a specialist's review. The app shows them where they apply, and
  they are listed in the `needs-validation` files of `packages/huvela/server/packs/br`.
- Collective agreements are yours to enter. None is included.
