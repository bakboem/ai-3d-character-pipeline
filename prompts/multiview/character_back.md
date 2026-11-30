# Character Back View (`back`)

> Important: Pass the **arm-masked** front view (`front_noarms.png` produced by `mask_arms.py`) as the first `--ref`, and optionally an approved back-view fist crop as the second `--ref`.

```text
Reference image 1 is an approved orthographic front view of a 3D game character (with the arms masked to background gray to avoid copying front-facing hands). If a second reference image is provided, use it ONLY for the shape and orientation of the closed fists from behind—ignore its armor, skin tone, and sleeves.

Generate the exact orthographic BACK view of the same character, matching every detail of silhouette, height, proportions, hairstyle, outfit, materials, and color palette consistently with Reference 1.

Pose and Hands (CRITICAL):
- Camera positioned directly behind the character (180 degrees opposite the front view). The character's left arm is on the left side of the image and right arm is on the right side.
- Identical A-pose: arms angled downward at 30-35 degrees with clear gaps from the torso; legs slightly apart.
- Both hands form compact closed fists (holding nothing): palms face inward toward the thighs, backs of hands face outward, and thumbs are on the FRONT side of each fist (pointing away from the camera, completely hidden behind the fists).
- From behind, ONLY the back edge of the hand and the pinky-finger side are visible. The first finger closest to the camera is the pinky. The thumb, thumbnail, and thumb knuckle MUST NOT be visible at all.
- Left and right hands are anatomically correct mirror images with four curled fingers and a hidden thumb.

Composition:
- Solid uniform light-gray background (#CCCCCC), no shadows, orthographic projection, full body centered (~85% height), matching the exact scale and vertical alignment of Reference 1.
- No text, watermarks, borders, or glow effects.
```
