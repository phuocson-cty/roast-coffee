# The web app is the only screen

Accepted 2026-12-11.

The terminal screen (`apps/roast-coffee`, opened over SSH as the `roast` login) is retired; operators use the web app, and
`roastd`'s own command line stays for the person who looks after the Pi. Keeping two screens meant writing screen, setup
and button rules twice, the copies had drifted apart, and the web app already did everything the terminal did.

Consequences: the Pi has no `roast` password login. If `roast-web` is down, a roast is still recorded, but buttons can
only be pressed with `roastd ctl` over the admin's SSH login. A second screen would be a new decision, not a missing
feature.
