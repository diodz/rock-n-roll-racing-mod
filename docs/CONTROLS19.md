# Phase 19 · Family controls on a phone

Use one local driver on the phone. Assign the other seats to your siblings through **Online**. For more room, turn the phone sideways and tap **Fullscreen**. The touch buttons overlay the game in landscape. In portrait the single view sits above them. On browsers without element fullscreen, the display expands to the available viewport.

- Slide across the D-pad to steer while holding an action with the other hand. Lifting one finger leaves other touches in place. Rotating, hiding the buttons or leaving the screen releases touch input.
- With **Auto gas on**, hold **A** to coast. Tap **Auto gas** or click the left stick on a standard controller to switch. Each device remembers its own preferences.
- Pair a gamepad with the phone. Focus the game and press a button so the browser exposes it. Touch controls hide when the game detects a controller and return when it disconnects. **Touch** lets you override that choice until the connection changes.
- A reconnected gamepad can occupy a different browser slot. In a one-seat session, the most recently used controller drives that seat. On the creator's screen, **Start** works from any recognized controller in the lobby. If the browser withholds access, use touch or keyboard.

## Reproduce the checks

From the project root, use the normal private Family build, the local `.local/build/game.rnrlib` and Playwright with Chrome and WebKit installed. The browser test uses loopback, disposable device profiles and a temporary registry. It skips the speed benchmark by setting the matching test build in those profiles.

```powershell
node --test server/input.test.mjs
$env:NODE_PATH = "$env:LOCALAPPDATA/RockNRollRacingMod/qa/node_modules"
node server/check-family-controls.mjs
```

Use `--chrome` or `--webkit` for one engine. The test runs Chrome with the Pixel 7 profile and WebKit with the iPhone 13 profile. It exercises the actual game title, player setup, sparse controller slots, disconnect and reconnect, blocked Gamepad API, L3 toggling, focus changes, pointer cancellation, turning the phone and the fullscreen fallback. It checks button positions and hit tests at nine sizes from 320 × 465 to 844 × 390, including simulated safe areas.

Chrome also hosts one seat and connects a second browser over local WebRTC. It checks synchronization, two simultaneous touches through Chrome's input system, movement without lifting a thumb, cancellation and a remote pause. The Windows WebKit build used for development lacks WebRTC. Its run covers the local interface and simulated controllers.

Both browser profiles check landscape career import with only 165 pixels of viewport height. An invalid passphrase keeps the picker closed. A valid length and **Enter** open the career file picker and release keyboard focus. The [separate Moto check](MOBILE19.md) also exercised Android’s native document picker.

These checks cannot verify physical Bluetooth pairing, phone thermals, iPhone Safari networking or the latency of an actual race between countries. For a device check, drive through several turns, reconnect the controller, rotate during touch input, switch away, return and resume. Verify the controls follow the active device and the car has no stuck steering or coast input.

## Physical Android with a virtual gamepad

The [Moto WebView check](MOBILE19.md) also used a temporary Android input device with a standard 17-button, four-axis gamepad mapping. Android delivered the inputs through the browser Gamepad API. The first batched test events sometimes missed a button or stick motion. Sending distinct updates after a neutral return verified steering while holding A, releasing A, centering the stick, toggling L3 twice and returning to touch on disconnect. These checks passed twice per seat in solo play, as P2 joining the laptop and as P1 hosting from the phone. A physical Xbox pad is still needed to test Bluetooth pairing and the first press after waking the controller.
