# Prompt Templates (Stage 1)

These templates encode the orthographic 4-view and hand-geometry specifications required for clean multi-view 3D reconstruction in Tripo Studio.

## Key Engineering Rules

1. **A-Pose Silhouette**: Arms clearly separated from torso; legs slightly apart; hair, beards, and capes must leave visible background gaps against the arms.
2. **Orthographic 2:3 Framing**: Solid light-gray background, no cast shadows, centered full body (~85% of image height), no perspective distortion, no glow or floating bits.
3. **Front → Approve → Left / Back / Right**: Always approve `front.png` before spending quota on the remaining three views.
4. **Never Show Thumbs on Back View**:
   - Before generating `back.png`, mask out the arms/fists on `front.png` using `stage1-concept/mask_arms.py` (otherwise image generators copy front-facing thumbs onto the back view).
   - Optionally supply a cropped back-view fist reference image from an already-approved character.
5. **Hollow Fists for Weapon-Holding Characters**:
   - Palms face inward toward the thighs, backs of hands face outward, thumbs point forward (character's facing direction).
   - For weapon-holding characters, a visible through-hole showing the light-gray background color (not black shadow) lets Tripo reconstruct an actual hole that `fist_socket.ts` can auto-detect.

## Files

- `multiview/character_front.md` — Front orthographic template
- `multiview/character_back.md` — Anti-thumb back orthographic template
- `multiview/character_left.md` — 90° left profile template
- `multiview/character_right.md` — 90° right profile template
- `hands/clear_fist.md` — Unified 4-view solid/clean fist redraw prompts (`#front`, `#back`, `#left`, `#right`)
- `hands/through_hole.md` — Hollow fist through-hole redraw prompts (`#front`, `#back`)
