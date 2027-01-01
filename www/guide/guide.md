# How to Use CheeseSim

CheeseSim runs **your own robot code** on a simulated robot, on this season's field. Nothing in your code changes, and
CheeseSim doesn't know what any button does: only your code does. If your code doesn't map a button, nothing happens, just
like on the real robot.

**In this guide:** [Start](#start) · [The main menu](#menu) · [Play a match](#match) · [Drive](#drive) · [Dashboards](#dashboards) ·
[Replay, ghost and report](#replay) · [Test it harder](#test) · [Set up your robot](#hardware) · [Your robot's CAD](#cad) · [Limelight](#limelight) ·
[What isn't simulated](#limits) · [Something looks wrong](#help)

<a id="start"></a>

## Start

**You need** your robot project on this computer, and **Android Studio**: CheeseSim uses its Java to build your code.

1. On the main menu, press **Choose project…** and pick the folder you open in Android Studio (the one with `gradlew` in
   it). You can also drop the folder on the window. CheeseSim picks a project by itself if it finds one.
2. Press **Build**. The first time takes a few minutes. If there is a mistake in your code, press **See why**: the side panel shows it, with a
   button that opens the file.
3. Press **Robot** and check the **Hardware** page. The robot there has to be yours, or your code won't find its motors.
   [How to set it up](#hardware).

**To see that it all works,** copy [SimTestTeleOp.java](examples/SimTestTeleOp.java) into your TeamCode. It is a small TeleOp for the robot
that the Hardware page starts with.

With **Build again when I save my code** ticked, saving in Android Studio is enough from then on, and your code loads by itself when
you open CheeseSim. While an OpMode runs, new code waits until it ends.

<a id="menu"></a>

## The main menu

CheeseSim starts with it, and with your robot on a wheel of cheese: **Play a match**, **Practice** with one OpMode, **Play an event**, your
**Robot**, **Tools** for your autonomous and your shooter, and **Settings**. At the bottom it always says whether your robot code is
loaded. Move through it with the mouse, the arrow keys and Enter, or a controller (D-pad and A, B goes back). The field appears as soon as
you pick something to play.

**To come back,** press **Menu** in the top left, or **Esc** when nothing runs. The field stays as you left it. If you'd rather start on
the field, untick **Start with this menu** in the menu's **Settings**.

Everything you can play with is in the side panel too, on four pages: **Drive**, **Hardware**, **Angles** and **Log**. The rest of this guide
says what is where. Green is always what to press next.

<a id="match"></a>

## Play a match

**A full match:** under **Driver Station** pick your autonomous and your TeleOp, then press **▶ Play match**. Your autonomous gets
INIT, a 3 second countdown and its 30 seconds. Then you have 8 seconds to pick up the controller, and your TeleOp runs for
two minutes. **■ STOP** ends it early.

**To practice driving,** set **Start at** to **TeleOp** or **The last minute**. The match begins there after a 3 second countdown, on a field that looks
played on: balls all over the tiles, FLOWERs half empty, the HIVEs partly loaded. It is different every time.

**One OpMode:** press **INIT**, **▶ START** and **■ STOP** yourself, like on the real Driver Station.

**An event:** pick **Event** to play a small competition against eleven teams made of cheese. Choose how good they are and press **Start the
event**.

- You get five qualification matches, on red and on blue, each with another partner. Pick an autonomous for each side: it changes with it.
- Ranking points work like at a real event: 3 for a win, 1 for a tie, and 1 each for 16 LEAVE and PARK points, 4 TIPs and 7 TIPs.
- The best four teams lead an alliance and invite a partner. Then come a semifinal and a final. (Real playoffs give you a second chance
  after a loss; these don't.)
- A match you stop early is played again. The event waits for you when you close the app.

**The match clock** sounds as at an event, from the cavalry charge to the long buzzer. You also hear when your robot shoots and when it picks
up a ball. The slider in the top bar sets how loud it is.

**To use another recording** of a match (an .mp3), drop it on the window. It has to be a whole match, quiet between the sounds: CheeseSim finds
each sound in it. To go back, or to use single sounds, choose gear → **Match Sounds Folder**. The README in there has the names.

Your telemetry shows under the buttons. Messages and errors from your code are on the **Log** page: click a line to copy it, or press
**Copy all**, for example to ask somebody for help.

**The Angles page** shows where every moving part is right now: its angle, how fast it moves, and where it is between its hard stops. Under each
part you see the position your code gives its servos (0 to 1) and the power of its motors. At the top it says at what angle the ball leaves and which way.
Wheels, rollers and flywheels start over each turn; everything else shows its real angle, below 0 and past 360 too.

**The scoreboard** shows points that are made (the big number) and points that aren't sure yet (**+ pending**): balls in a CELL,
GARDEN or FLOWER, LEAVE and PARK. Click it for the details, drag it somewhere else, or hide it.

**The referee's notes** point out rules your robot breaks: a bad start spot, moving after INIT, a fifth POLLEN, ramming. They don't change
the score, because that is a real referee's call.

**NECTAR:** if your robot takes NECTAR (Hardware page, **Balls**), the human player brings it to the LOADING ZONE after each TIP and in the
last minute. Then it may go into FLOWERs, from the top: the highest NECTAR owns the FLOWER and earns 2 points for every ball in it,
and the lowest one earns 5. Earlier than that it is a foul.

**Other robots** (on the Drive page) puts a partner, two opponents or a full field next to you. They collect, shoot, get in your way, fight
over FLOWERs in the last minute and go home to park. **They play** sets how good they are. They need nothing from your code.

**Reset field** puts every ball back, starts the score over and puts the robot on its start spot, loaded. **Put robot back** only moves the
robot. Your code isn't told, like when you pick up the real one. **Start spot** picks the alliance side, or **My spot**: type in where your
robot stands.

**To tune your shooter,** press **Refill POLLEN**: the robot is full again, without driving around for balls. With **by itself when empty**
ticked it reloads half a second after the last shot, so you can keep shooting while you change numbers. Neither works during a match. When a
lot of balls lie around, the oldest ones disappear.

<a id="drive"></a>

## Drive

**With a controller:** plug it in, click the window and press any button on it. With two, press **Start + A** for gamepad1 or
**Start + B** for gamepad2, like on the Driver Station. The small controller in the corner of the field shows what arrives.

**Without one,** click the field and use the keyboard as gamepad1. Keys are all or nothing, so there is no slow, fine driving.

| Key                   | Counts as                   |
| --------------------- | --------------------------- |
| **W A S D**           | left stick                  |
| **← → ↑ ↓**           | right stick                 |
| **J K L I**           | A, B, X, Y                  |
| **Q E**               | left and right bumper       |
| **Z C**               | left and right trigger      |
| **1 2 3 4**           | D-pad up, down, left, right |
| **Enter / Backspace** | Start, Back                 |
| **M**                 | marks a spot, not a button  |

Two keys belong to the Driver Station: **F5** is Play match (or INIT, then START) and **Esc** is STOP. They also work with the panel folded
away (**Ctrl+B**, **⌘B**), when your telemetry shows over the field.

**Cameras** are in the top bar: **Field** (drag to look around, scroll to zoom), your **Driver** station, **Behind** the robot, from
**Above**, and **TV**. Right-click the field for more.

<a id="dashboards"></a>

## Dashboards

If your code uses **FTC Dashboard** or **Panels**, it really starts, as on the robot. After Build, **Sim · Both · Dashboard** appears in the
top bar:

- **Both** puts the dashboard beside the field. Drag the line between them.
- Everything works: telemetry, graphs, drawings on its field, and INIT, START and STOP.
- **Change your numbers while the robot drives.** Values marked `@Config` (FTC Dashboard) or `@Configurable` (Panels) act at once. Copy the
  ones you like into your code: they are gone after the next Build, like on the robot.
- **What your code draws on the dashboard's field also appears on the floor of the 3D field:** a planned path, or where your code thinks the
  robot is. If that drifts away from the real robot, you see it at once. **Drawing** in the top bar turns it off and on.
- With both libraries in your code, switch between them at the top. **Open in browser** gives a dashboard its own window.

Camera pictures stay empty, because there is no camera. To drive with the keyboard, click the field again: a dashboard you clicked in keeps the keys.

<a id="replay"></a>

## Replay, ghost and report

- **Replay** shows the last run again. Drag along it, or slow it down to see why a ball missed.
- **Report** opens when a match ends. First comes what to work on next, with about how many points each thing could bring: shots that missed, slow
  trips for more balls, a LEAVE or PARK you didn't get. Under it are where every shot was taken from and whether it went in, HIVE TIPs, driving and
  the battery. The bars at the top are your last matches.
- **Ghost** races you against your best match: a see-through robot shows where it was at this moment.

**Esc** closes a replay or a report.

<a id="test"></a>

## Test it harder

These three are under **Tools**, on the Drive page and on the main menu.

**Test an autonomous** runs it 5, 10 or 20 times. The robot is put down a little differently each time and the battery is a
little emptier, so you see how often it really works.

**Mark spots:** drive to where your autonomous should stop and press **M**. Each spot gets a ring on the field and a line in
the list, where you can name it. **Copy for red** and **Copy for blue** give you the poses as Java, in Pedro Pathing's coordinates or in FTC's and
Road Runner's. A spot you marked on one side is turned around for the other. **Go** puts the robot back on a spot.

**Find shots** tries thousands of shots with your robot's own flywheel and hood, and lists the best speed and hood position for each
distance. **Copy as Java** gives you the table for your code. Check a few of them on the real robot before you trust it.

<a id="hardware"></a>

## Set up your robot (Hardware page)

The simulator has to know how your robot is built. It starts with a ready-made robot, designed by FTC 23511
Seattle Solvers. To start from something else, use the
**Copy settings…** list: a configuration in your project, a file, or **An empty robot**.

**The quickest way:** pick your project's configuration there. Wheels find their motors by name ("leftFront", "BR"), and the box at the
top asks the rest: what turns each part, which motor models you have, and which sensors to set up. **My robot doesn't have these**
removes the parts you don't have. **Show** next to a line takes you to where you can change it. When the box is green, your robot is
ready to drive.

**To find something,** type it at the top: a name from your code (`BR`), a part (`hood`), a setting (`friction`), or both (`hood friction`).
**Remove** can be undone right where the thing was. A robot you replaced by accident comes back with **Bring the old one back**.

To check or change the numbers, work down the page:

1. **Ports:** every motor, servo and sensor, its name in your code, and the port it's plugged into. For each motor and
   servo, pick its **model**. That fills in its RPM, gearbox, encoder counts, torque and current. If yours isn't listed or a
   number is different, type over it. The configuration file doesn't say which motor or servo you have, so an imported one
   won't turn until you pick it. **Use this motor for every drive wheel** copies one drive motor to the others.
2. **Motors, gears and moving parts:** each thing that moves, which motor or servo turns it, the **gear ratio**, which way
   it turns, and its hard stops. Drive wheels, turret, hood, flywheel, intake and arms all go here.
   The **Top speed** line shows how fast each part ends up. If it isn't close to your real robot, a motor or gear
   ratio is wrong.
3. **Encoders:** only the encoder ports that are wired to something other than their own motor, and which encoder it is.
4. **Sensors:** where each sensor is, what it watches and its numbers, such as the odometry pods' model.
5. **Balls:** the intake, the path through the robot, stoppers and the shooter. **The hood sets the launch angle and the direction:** at 0° the
   hood is flat and the ball goes straight up. At 25° it leaves at 90 - 25 = 65° toward the front, at -25° toward the back. If your robot
   counts the other way, press **Shoot the other way** on the Angles page. Under the hood's servo, type in the tilt for one pulse. Only a
   shooter without a hood has a launch angle of its own. **Shoots up to** is how many balls a second your robot shoots when it empties itself.
   It starts at 6, an estimate: film your robot shooting, count, and type in the real number. After every burst the **Log** page says how
   far apart the balls came, and what a late one waited for. From 12 a second up a short pause of
   the stopper or the rollers doesn't split a row that is already moving: on a real robot the balls are too close together and too fast for that.
6. **Weight and power:** weight, size and battery.

You can't change the hardware while an OpMode is running. If you change the ports, press **Build** again.

**Test one motor or servo:** stop the OpMode, open the device under **Ports** and drag its **Test** slider. A motor runs
until you let go and shows its power, current and speed. A servo stays where you put it until you press **Off**. If a
part turns the wrong way here, fix its **Direction** or your code before you drive.

**Save setup…** saves this whole page to share with a teammate. **Save configuration…** saves just the robot
configuration file.

<a id="cad"></a>

## Your robot's CAD

Without your CAD the ready-made robot is drawn, whatever your code does. To use yours, press **Import robot CAD…** on the Drive page, or drop
a **`.glb`** file on the window.

**Export it from Onshape:**

1. Right-click your main assembly → **Export…**, choose **STEP** and wait for the download.
2. Open the STEP file in **CAD Assistant** (free, from opencascade.com).
3. Press **Save**, choose **glb**, press the **gear** and turn on **Merge faces within the same part**. That keeps the file small.

Don't use Onshape's own glTF export: its files are far too large. Fusion 360 and SolidWorks can do the same through STEP. Leave out
screws, nuts and wires if you can.

**It lies on its side, or floats?** Press the gear in the top right → **Show Robot CAD Folder**, open your robot's folder and change
`rotations` and `position` in `config.json`. Get the rotation right first, then the position, and choose **Reload Robot CAD** in the
same menu after each change.

### Make its parts move

A CAD you import is drawn in one piece until you say what moves:

1. On the **Hardware** page open **Motors, gears and moving parts** and press **Choose moving parts in the CAD…**.
2. Name a part (for example _Turret_), then click its pieces on the robot. Click a piece again to take it out.
3. Press **+ Another moving part** for the next one, and **Save moving parts** when you're done. Your original CAD is kept.
4. Open each mechanism's **In the CAD** section and check its **Moving part**, its pivot and what it turns about. A hood
   should **ride on** the turret.

Flywheels and rollers are drawn turning slower than they really do. At thousands of RPM you'd only see them flicker. The
Angles page has the real speed.

If it says the CAD is one solid piece, export it from your CAD program again as an assembly.

<a id="field-cad"></a>

## The field's CAD

CheeseSim draws the field itself. If you have FIRST's own model of it, use that: press **Import field CAD…** on the Drive page and
choose **`config.json`** and **all the `.glb` files** together. You can also drop them on the window. You do this once per computer.
The HIVEs tip in it like the real ones.

The model stays on your computer. It is FIRST's, so don't post it anywhere.

<a id="limelight"></a>

## Limelight

If your robot's configuration has a Limelight, it finds the AprilTags under the HIVEs' CELLs, and your code reads them as on the robot.

1. On the **Hardware** page open the Limelight under the sensors. Type in where it is mounted and how far it tilts up.
2. If it sits on your turret, pick the turret at **Rides on**.
3. Drive in front of a HIVE. The readouts over the field say which tags it sees.

- While your code runs, open **http://127.0.0.1:5801/** for the Limelight's web page: its video, ten pipelines, a tag ID
  filter, crosshair offset, area limits and which tag is the main one. The settings last until the code stops. The video is a
  drawing of the tags, not a camera view. Only AprilTag pipelines are simulated: no color, neural or Python ones.
- You get **tx**, **ty**, **ta** and every tag's place (`getFiducialResults()`), a moment late and with a little jitter, like the real one.
- It loses a tag that is too far away, too flat, cut off by the picture's edge, or behind part of a HIVE.
- The tags move when a HIVE tips, so aim at what the camera sees now, not at where a tag was. For the same reason there is **no botpose**.
- Every pipeline finds AprilTags. Color and neural network pipelines find nothing.

<a id="limits"></a>

## What isn't simulated

- **Camera pictures,** radio delay and Wi-Fi. Test those on the real robot. A **Limelight** does find the AprilTags (see
  [Limelight](#limelight)); a webcam has no picture.
- Wheels slip, the battery sags, motors stall, and the hub cuts the motors if the battery drops too low. The simulator is only
  as good as the numbers on the Hardware page, and some smaller ones (friction, sensor noise) are estimates. Measure your
  robot and check that it matches.
- **A flywheel that slows down in a fast burst.** Each ball takes some of its speed, but only up to 6 balls a second. If you type in more,
  the wheel keeps its speed.

<a id="help"></a>

## Something looks wrong

| What you see                             | What to do                                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Android Studio wasn't found"            | Install Android Studio, start it once, then press Build again.                                                                                        |
| "Your robot code didn't build"           | The mistake is below the message, with a button that opens the file. Fix it and press Build.                                                          |
| "… stopped with an error"                | Your code ended by itself. The error and the line in your code are below the message, the rest is on the **Log** page.                                |
| Your code can't find a motor or servo    | The names and ports on the **Hardware** page have to match your code. Press **Use …** under the error to take them from your project's configuration. |
| A motor doesn't turn                     | Pick its model under **Ports**, and check that something in **Motors, gears and moving parts** is driven by it.                                       |
| Balls come out unevenly                  | After a burst the **Log** page says what a late ball waited for. Often the code closes the stopper or stops the rollers for a moment.                 |
| Keys do nothing                          | Click the field. Is an OpMode running? Does your code use that button?                                                                                |
| The controller does nothing              | Click the window and press a button on it. It works only while the window is in front.                                                                |
| No dashboard after Build                 | See the **Log** page. Another program may be using its port (8080 and 8000 for FTC Dashboard, 8001 and 8002 for Panels).                              |
| The field looks simpler than in pictures | FIRST's field model isn't on this computer. See [the field's CAD](#field-cad).                                                                        |
| It stutters                              | Gear → **Graphics** → **Low power**. **Show or Hide Frame Rate** there says how fast it draws, and on what.                                           |
| Something else                           | Ask in the software channel, with a screenshot and the text of the Log page (**Copy all**).                                                           |
