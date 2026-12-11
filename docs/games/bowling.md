# 🎳 Bowling

> Swing your phone like a ball – strike!

| Players | Teams | Audience | Pause         |
| ------- | ----- | -------- | ------------- |
| 1–8     | –     | –        | ✘ (real time) |

Needs the phones' **motion sensors** – browsers only deliver them on secure pages, see
[HTTPS](../../README.md#https-microphone--motion-sensors).

## How to play

The phone is the ball (motion-controller bowling, without an IR camera – gyroscope and accelerometer only).

1. Hold the phone upright in your throwing hand and press and hold the **red circle**. Hold still
   until it turns green.
2. Swing back, swing forward and **let go when the arm points straight down**. Twist the wrist
   for a hook; ◀ ▶ on the phone set the start position.
3. The TV (PixiJS, neon pixel alley) shows your avatar from behind with a live red aiming line
   while you swing, the run-up and throw, then follows the rolling (and spinning) ball into the
   pins – hook, gutters, flying pins – with pixel celebrations (strike, double, turkey, hambone,
   spare, split converted, split, gutter, miss, so close), reactions of the avatar and a
   scoreboard at the ceiling.

Letting go before the swing cancels the throw; a swing without letting go is a practice swing.
Standard 10-pin scoring. Every phone probes its sensors when it joins; the TV lobby marks players
without them (📵) while Bowling is selected, and those players throw by **swiping**. iPhones ask
for permission – the phone shows a button. Offline players throw automatically.

### How a throw is measured

Pressing the red circle and holding still sets the start point X0 (filtered rotation rate and
acceleration below thresholds). The phone integrates the hand position (with a zero-velocity
correction whenever the hand stops: at rest and at the top of the backswing X1); the direction is
the angle between X1→X0 and X1→X2 (X2 = the hand at the release). The red line on the TV shows it
live from X1 on. Details: [`shared/bowling-swing.ts`](../../shared/bowling-swing.ts).

Browsers disagree which `rotationRate` value belongs to which phone axis (the spec: alpha = z;
Chrome on Android: alpha = x). The phone starts with a guess per browser, checks every throw –
only the right order gives a level swing axis – and keeps a better fit for the next throws.

## Settings

| Setting        | Default | Range   |
| -------------- | ------- | ------- |
| Frames         | 5       | 1–10    |
| Zeit pro Wurf  | 40 s    | 15–90 s |
| Trainingsmodus | off     |         |

**Trainingsmodus:** every throw gets a target, the phones save their raw sensor data per throw
(in `/data/bowling-training/`) and the players tell how it went. The admin page lists the throws
and downloads them all at once – to tune the throw detection.

---

Developers: [how Bowling is built](../dev/games/bowling.md).
