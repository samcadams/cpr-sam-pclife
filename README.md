# Sam's CPR PC Lifestyle Mechanics

Life between gigs for Cyberpunk RED characters: Downtime, Lifestyle & Housing, the Tech Workshop, gear
upkeep and Reputation. Requires Foundry VTT v12 and Cyberpunk RED Core v0.92.4.

These features work on the system's own character sheet. CPR HQ adds what an HQ brings to them (crew
housing, the Workshop improvement's bench slots, Training Area practice), and Sam's CPR Sheet shows them
in its own tabs.

**Status:** Reputation (from CPR Sheet Skin 0.4.0), gear upkeep (from CPR HQ 1.3.0) and the Tech Workshop
(from CPR HQ 2.0.0) have moved here. Downtime and Lifestyle & Housing still live in CPR HQ.

- **Tech Workshop:** characters with a Workshop Role (default Tech) propose Fabricate, Invent, Upgrade and Repair
  projects, and the GM approves them. Approved projects go on the bench and use the hours banked from downtime
  Tech work. Every Tech has a one-slot bench; CPR HQ adds a slot per rank of an HQ Workshop the Tech is full crew
  of, and shows that Workshop beside the bench. Rolls use CPR's own Role Ability roll, and the GM decides each
  result. Players without upload permission send project images through the GM.

- **Upkeep (Breaking Your Stuff):** every weapon, armor, cyberdeck, vehicle, gear, clothing, upgrade and
  cyberware item needs maintenance unless the character's Lifestyle covers it. The Upkeep tab lists the gear
  that needs attention (or all tracked gear), with its status, the maintenance check, a check for damage and,
  for the GM, its condition, malfunctions, booked time and exemptions. Natural-1 malfunctions and neglect post
  chat cards. Time is booked with CPR HQ's Downtime **Gear Maintenance** activity.

- **PC Life window:** the system sheet's header gets a button per feature; it opens one window per character
  with a tab per feature. With Sam's CPR Sheet the features sit in its tabs instead, and the window takes the
  sheet's theme.
- **Settings → Table rules:** a GM switch per feature (Tech Workshop, with the work day, which projects get the
  halfway Maker check and the Workshop roles; gear upkeep, with when natural-1 malfunctions count and whether
  neglect damages gear; Reputation system).
- **Migration:** on first load the GM's client copies the old data (CPR Sheet Skin's Reputation, CPR HQ's
  gear upkeep and Workshop flags and settings) into this module once. The old copy is left in place as a rollback.

## License

GPL-3.0, see `LICENSE`.
