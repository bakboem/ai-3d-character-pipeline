# Unified 4-View Clean Fist Redraw Prompts

Use these anchored prompts (`prompts/hands/clear_fist.md#front`, `#back`, `#left`, `#right`) when a character's 4 views are approved except for malformed or inconsistent hands.

## Geometry Lock (All 4 Views Must Agree)

- Arms hang in A-pose; **palms face inward toward the thighs**, **backs of hands face outward**, **thumbs point forward** (character's facing direction).
- **Front**: Thumb pressed over index/middle fingers; small indentation at the front of the fist.
- **Back**: Pinky side and bottom edge of the fist face the camera; **thumb is completely hidden behind the fist**.
- **Left / Right**: Back of hand and four distinct knuckles face the camera; thumb sits on the forward (facing) edge.

Before running `#back`, mask the hands out of the existing back view with `stage1-concept/mask_poly.py` so the model does not copy old thumbs.

## Front View `front`

```text
Reference image 1 is an approved full-body orthographic front view of a game character. If a second reference image is provided, use it ONLY as a shape reference for the closed fist—ignore its skin tone and clothing.

Redraw Reference 1 identically, modifying ONLY the two hands. Everything else (face, body, clothing, colors, pose, arm positions/angles/thickness, sleeves/wristbands, background, art style, framing, and scale) must remain pixel-consistent with Reference 1.

Hand orientation: arms hang naturally in A-pose, palms face inward toward the thighs, backs of hands face outward, thumbs face forward toward the camera.
Hand rendering: clean bare hands (or smooth fitted gloves matching Reference 1) with no messy stitching or noise. Natural closed fists: from the front, the thumb presses over the index and middle fingers with a slight hollow dimple at the front; fingers are three-dimensionally sculpted, not flat lines. Fists are slightly wider than the wrists, empty (holding nothing).

No text, logos, watermarks, or borders. Preserve exact dimensions and aspect ratio.
```

## Back View `back`

```text
Reference image 1 is an approved full-body orthographic back view of a game character whose two hands have been masked to background gray. If a second reference image is provided, use it ONLY as a shape and orientation reference for back-facing closed fists—ignore its gloves, cuffs, and skin tone.

Redraw Reference 1 identically, restoring ONLY the two hands. Everything else (back of head, clothing, details, colors, pose, arm positions/angles/thickness, wristbands, background, art style, framing, and scale) must remain identical to Reference 1.

Closed fists (CRITICAL): both hands are firmly closed fists. Palms face inward toward the thighs, four fingers curl into the palm, and the thumb wraps across the FRONT side of the fist (facing away from the camera, hidden behind the fist). From behind, only the rear edge of the back of the hand and the pinky side are visible; the closest finger to the camera is the pinky. The thumb, thumbnail, and thumb joint MUST NOT be visible. Left and right hands are anatomically correct mirror images with four fingers and one hidden thumb.

Hands are slightly wider than the wrists, empty (holding nothing), seamlessly connected to the wrists/cuffs.
View: orthographic directly behind the character (left hand on left, right hand on right). No text, logos, watermarks, or borders.
```

## Left View `left`

```text
Reference image 1 is an approved full-body orthographic left side view of a game character (facing LEFT). If a second reference image is provided, use it ONLY as a shape reference for a side-view closed fist.

Redraw Reference 1 identically, modifying ONLY the near hand. Everything else (body, face, clothing, colors, pose, arm angle/thickness, cuffs, background, art style, framing, and scale) must remain identical to Reference 1.

Hand orientation: arm hangs naturally, palm faces inward toward the thigh, back of hand faces outward toward the camera, thumb is on the forward side (toward the LEFT edge of the image, the direction the character faces).
Hand rendering: clean three-dimensional closed fist showing the back of the hand and four distinct curled knuckles with clear finger grooves; no messy stitching. Slightly wider than the wrist, empty (holding nothing).

No text, logos, watermarks, or borders. Preserve exact dimensions and aspect ratio.
```

## Right View `right`

```text
Reference image 1 is an approved full-body orthographic right side view of a game character (facing RIGHT). If a second reference image is provided, use it ONLY as a shape reference for a side-view closed fist.

Redraw Reference 1 identically, modifying ONLY the near hand. Everything else (body, face, clothing, colors, pose, arm angle/thickness, cuffs, background, art style, framing, and scale) must remain identical to Reference 1.

Hand orientation: arm hangs naturally, palm faces inward toward the thigh, back of hand faces outward toward the camera, thumb is on the forward side (toward the RIGHT edge of the image, the direction the character faces).
Hand rendering: clean three-dimensional closed fist showing the back of the hand and four distinct curled knuckles with clear finger grooves; no messy stitching. Slightly wider than the wrist, empty (holding nothing).

No text, logos, watermarks, or borders. Preserve exact dimensions and aspect ratio.
```
