# 0045 — Location, photo and biometrics at the punch

Status: accepted, 2026-11-14

Some products sell geofences, photos and facial recognition at the punch. Location reveals habits; biometrics used to identify a person is sensitive data; consent is weak in employment; a recorder may never prevent a punch because location or identification failed. The same products keep coordinates, device data and photos with unclear retention and show them widely.

- Location is read only at the instant of a punch, only when the Establishment's Punch Policy enables it, off by default. The preferred mode, `zone_only`, compares the position with named zones and stores only inside, outside or unknown and a distance band; the coordinates are discarded.
- When a policy asks for coordinates or a photo, they are **Capture Evidence**: a row apart from the punch, Data Class `protected`, with the IP address. The punch's hash covers only a commitment to that row, so the evidence can be disposed of earlier than the punch without breaking a chain.
- A manager sees annotations only. Coordinates and photos are read by a holder of the `protected` Permission with a logged reason, and by the worker for their own punches.
- Enabling coordinates or photos requires a recorded impact assessment and a notice shown before capture; the policy is versioned and the punch pins its version. Refusing location or photo never prevents a punch.
- Huvela stores no biometric template and has no built-in facial recognition. A provider port may come later, always with a non-biometric method available.
- There is no continuous or background location, and no capture of screens, keyboard or mouse activity, in any mode.

## Considered options

- **Coordinates on every punch, visible to managers.** A common practice; the largest privacy exposure for the least evidence.
- **Keep Capture Evidence as long as the punch, always.** Preserves the justification of an "outside the zone" annotation, at the cost of years of location history; left as the ceiling an Organization may choose.
- **Hash the IP address.** The address space is small enough to enumerate; it is stored with the protected evidence or not at all.
- **Built-in facial recognition.** Takes on sensitive-data duties before the recorder itself can be formally claimed.

## Consequences

- Against products that lead with facial recognition, Huvela competes on the integrity of the record and on kiosk, offline and geofence annotations.
- An "outside the zone" annotation may outlive the coordinates that produced it; the statement shows the annotation, and a Contest or Legal Hold suspends disposal.
