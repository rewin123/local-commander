# Local Commander · Field guide

You sound Advance. Your cavalry starts falling back. Did they hear the wrong call? At Pharsalus, that’s exactly what Caesar planned.

Open [index.html](index.html) to play in English. Select **Русский** at the top of the title screen to switch to Russian, or open [ru.html](ru.html) directly.

## Meet a cavalry charge

Choose **Cavalry charge** on the title screen. Select **Overhead**, press **Impact** and pause with Space at eight seconds. **Show braced** switches to the same instant in the second run. Cyan rings mark infantry knocked down by the charge. Gold rings mark horses brought down by the points. Watch in **Close-up** for the infantry and **In the ranks** for the horses. H hides the controls. F3 detaches the camera.

In a battle, give eligible infantry **Brace against cavalry** as an opening order or assign it to a signal. Use **Rehearse** to see who can act on it. For a direct order, hold C or Ctrl and choose voice (3) or courier (4). Select the recipient, press Space, scroll to the order and confirm with Enter. The unit stops, closes ranks and holds its pila. Allow time for delivery and at least 0.9 seconds to set the weapons. The men need steady footing and a frontal approach. If they have already thrown their pila, they can still form a shield wall.

## Try a formation drill

Choose **Formation drill** on the title screen. Watch the wheel from above, then pause and press **Switch view** to see it from the flank. The companies set off at 2 seconds, receive a 112° turn order at 12 seconds and halt at 30 seconds. **Switch unit** moves between the 120 riders and the 240 infantry. Use ‹ and › to jump between orders. **F3** detaches the camera. **H** hides the timeline. This exercise leaves your own replay intact.

When mounted, use WASD to steer relative to the camera. Your horse slows down to make a tight turn. Allow about 3.2 metres to stop from full gallop. “Watch the clash” is an older recording. Play a new battle to record the current movement.

## Try Caesar’s trap

1. Open `index.html`. Choose **Pharsalus** and **Caesar**, keep the historical armies and enter the **War Council**.
2. Find III under First Spear and VI under Fox near the ridge on your right. Use **Rehearse** to check the first trumpet call. In the starting positions, the center receives it in about three seconds. First Spear’s horsemen need about six.
3. Choose **Start battle** → **To the field**. Hold **C**, tap **1** twice, then release **C**. Watch the center advance and the cavalry fall back.
4. Ride toward the ridge. Let your retinue catch up. When the enemy horsemen turn and expose their flank, hold **C**, tap **2** then **1**. The first banner sends Fox and First Spear around the flank.
5. Save the second banner for a tired front line. It tells Wall to withdraw and Steady Pace to take over.

## Read the ground

The council map shows both armies at deployment. Red is yours, blue is the enemy. Stars mark headquarters. A cross means infantry, a chevron means cavalry and a bar means missile troops. The little point faces forward. Hover over a unit for its strength.

Scroll to zoom and right-drag to pan. Drag a round token to move a commander’s group. Select the commander, choose **Set objective** and click the destination. The dotted line shows the order.

At Gergovia, look for two gaps in the lower wall. The gate farther uphill is a separate obstacle. As Vercingetorix, walk to the watchtower on your right and press **E** at its base for a better view.

## Get an order through

Hold **C** until you send the order. The first key chooses the method.

| Key | Best use |
| --- | --- |
| **1** · Trumpet | Coordinate several groups. Noise and terrain shorten the range. |
| **2** · Banner | Relay a signal through a visible post. |
| **3** · Voice | Give a nearby unit an immediate order. |
| **4** · Runner | Reach a distant commander or request a report. |

For a direct order, choose a commander. Scroll over their name to pick one unit. Alternatively, choose the center, look at a friendly unit and left-click. Aim at visible ground or troops. **Space** lists actions. Scroll to choose. Right-click or press **Enter** to send.

**Tab** shows your plan and reports at 1× speed. A runner reports what they saw when they reached the unit. It may have moved again. Press **P** to pause.

## Survive and review

Break or destroy every enemy unit, or reach a 100-to-1 advantage in fighting strength. Surviving bodyguards count. News of the enemy commander’s death spreads gradually. Your own death ends the battle immediately.

Choose **Watch the clash** to see a recorded battle at eye level. Press **F2** and **3** to reveal strikes, blocks and hits. **Play this battle** gives you a fresh attempt.

## Follow the tracks

Open **Watch the clash** and pause with **Space**. Press **F2** then **6**. Each nearby square covers one square metre. The coloured overlay shows how much the troops have flattened the grass. Teal marks a light track, yellow means half-flattened and red means heavily trampled. The percentage is for the cell directly under the camera. The small map shows the strongest track in each 8 × 8 m square. From high above the field the overlay groups cells into 8 m or 40 m squares.

Scrub the timeline back and forth. A horse wears down a path three times as fast as a foot soldier over the same distance. The grass springs back slightly after each step, but a column leaves a trail for the rest of the battle. Press **0** to clear the overlay. A new attempt resets the grass.

## Automatic grass processing

Open **F6** to see **Grass processing**. The game tests hardware compute on launch. **WebGPU** finds visible areas and computes wear as troops move. **CPU** handles the same tasks when WebGPU is unavailable or becomes disconnected. Seeks and sudden camera cuts can use the CPU immediately in either mode. Both paths still draw the grass and animate the wind with WebGL 2. A change of processor keeps the existing tracks.

For troubleshooting, add `?grass=cpu` to the page address before any # fragment. Reopen the ordinary page to return to automatic selection.

## Sharpen the distant ranks

Pause **Watch the clash** with **Space** and press **F6**. The panel shows the internal render resolution. Compare the helmets, shields and spear tips a few ranks back.

| Setting | What to look for |
| --- | --- |
| **Standard** | Start here for the lightest load on your GPU. |
| **High** | Detailed troop models stay visible farther away. Shadow maps and water reflections double in width and height. The scene renders at the same resolution as Standard. |
| **Ultra** | Adds supersampling to High for smoother edges on helmets and weapons. |

At 1080p and 100% display scaling, Ultra renders at 2880×1620 before scaling down to your screen. The internal resolution limit is 3840×2160. If turning the camera feels sluggish, try High to keep the extra detail in the ranks.
