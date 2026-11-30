# Hollow Fist Through-Hole Redraw Prompts

When a weapon-holding character's fist hole is painted too small or dark, 3D reconstruction seals it shut. Use these prompts (`#front` and `#back`) to redraw ONLY the hands with a clean, background-colored through-hole so Tripo reconstructs an open grip bore that `stage3-refine/glb/fist_socket.ts` can automatically detect.

## Front View `front`

```text
Reference image 1 is an approved full-body orthographic front view of a game character. Redraw this image identically, modifying ONLY the two hands—do not shift or alter the body, face, outfit, colors, pose, arm angle, background, art style, or framing by even a single pixel.

Hand modification: each hand curls into a hollow tubular fist with a clean circular through-hole running front-to-back through the center of the fist. The hole diameter is roughly one-third of the fist width, with crisp round edges. Looking from the front, the uniform light-gray background behind the character is directly visible through the hole (the interior of the hole MUST be the exact light-gray background color, NOT black and NOT dark shadow). Four fingers curl neatly around the hole; the thumb wraps over the outside of the index finger. Hands hold nothing and remain slightly wider than the wrists.

No text, logos, watermarks, or borders. Preserve exact dimensions and aspect ratio.
```

## Back View `back`

```text
Reference image 1 is an approved full-body orthographic back view of a game character. Redraw this image identically, modifying ONLY the two hands—do not shift or alter the body, head, outfit, colors, pose, arm angle, background, art style, or framing by even a single pixel.

Hand modification: each hand curls into a hollow tubular fist with a clean circular through-hole running front-to-back through the center of the fist. The hole diameter is roughly one-third of the fist width, with crisp round edges. Looking from behind, the uniform light-gray background in front of the character is directly visible through the hole (the interior of the hole MUST be the exact light-gray background color, NOT black and NOT dark shadow). The thumb is NOT visible from behind. Hands hold nothing and remain slightly wider than the wrists.

No text, logos, watermarks, or borders. Preserve exact dimensions and aspect ratio.
```
