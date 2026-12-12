# Design System: SpotScore

## 1. Visual Theme & Atmosphere

A bath-toy submarine scouting a neighbourhood. The interface is airy, chunky and friendly: big rounded shapes, thick soft outlines, one cheerful colour, and things that bob, pop and wiggle. A ten-year-old should be able to tap the map and understand what came back; an adult about to sign a lease should still find every number and its source one tap away.

- **Density: 3 of 10 (Art Gallery Airy).** One idea per card. Detail lives behind a "How we got this" toggle, never on the surface.
- **Variance: 5 of 10 (Offset Asymmetric).** A narrow stack of cards on the left, a large map on the right. Cards differ in size by importance; the score card is the biggest thing on screen.
- **Motion: 8 of 10 (Cinematic Choreography).** A slow sonar sweep is the centrepiece. Everything else answers it: shops pop up as the sweep passes, cards arrive in a staggered cascade, the score counts up.

## 2. Color Palette & Roles

A dark theme: deep water at night, with the sonar glowing on it.

- **Deep Water** (#0B1A22) — Page background behind the cards
- **Hull** (#13262F) — Card, input and popup fill
- **Foam** (#E6F1F2) — Primary text and icon strokes. Never pure white
- **Mist** (#9DB4BD) — Secondary text, captions, helper lines
- **Slate** (#6A838D) — Placeholder text, inactive steps
- **Seam** (#25424E) — 2px card and input borders, meter tracks
- **Lagoon Teal** (#2CB5AC) — The single accent: primary button, sonar sweep, focus rings, meters
- **Lagoon Edge** (#17756F) — The button's bottom edge (a shade of the accent, not a second accent)
- **Lagoon Light** (#7FDAD3) — Links and icons that sit on a tinted badge
- **Lagoon Shade** (#173A3E) — Soft accent tint: icon badges, selected rows, chips

Status colours, used only to mean something about a rival or a piece of news, never as decoration:

- **Coral** (#F0695E) — Tough rival, bad news
- **Honey** (#F0B548) — Medium rival, a risk
- **Kelp** (#5FBF7F) — Easy rival, good news

The map tiles are inverted and muted so they read as a night chart. Shop buildings stay white with dark outlines so they stand out on it. Button text is Deep Water on Lagoon Teal for contrast.

One accent only. No purple, no neon, no gradients as decoration.

## 3. Typography Rules

- **Display and body:** Outfit. One family for everything, so the page feels like a single friendly voice. Headlines at weight 700 with tight tracking (-0.02em); body at 400 to 500 with relaxed leading (1.5); the score numeral at weight 800.
- **Scale:** 13px captions, 15px body, 18px card titles, 28px wordmark, 72px score. Hierarchy comes from weight and size together, not colour alone.
- **Numbers:** tabular figures wherever numbers line up or count up.
- **Line length:** the panel is 400px wide, so body copy never passes 50 characters per line.
- **Sentence case everywhere.** No all-caps labels, no letter-spaced eyebrows.
- **Banned:** Inter, system-default stacks, any serif, any monospace.

## 4. Component Stylings

- **Buttons:** A fat pill (16px radius, 48px tall) in Lagoon Teal with Deep Water 700-weight text and a 4px Lagoon Edge bottom edge, like a toy button. On press it drops 3px and the edge shrinks. No glow, no shadow blur.
- **Chips:** Small rounded pills with an icon and a word, for picking a business type in one tap. Selected chip fills with Lagoon Shade and a teal border.
- **Cards:** Hull fill, 28px radius, 2px Seam border, no drop shadow. Each card opens with a round Lagoon Shade badge holding an icon, then a plain-language title ("Who's nearby", "How busy is it?").
- **Inputs:** Label above, 14px radius, 2px Seam border that turns teal on focus. Error text sits below in Coral.
- **Icons:** One hand-drawn set, 2px rounded strokes in Foam, sometimes with one flat colour fill. No emoji anywhere.
- **Map markers:** Competitors are small shop buildings with a striped awning. The awning colour is the status colour; the building is bigger when the rival is tougher. A grey building with a question mark means there was not enough information.
- **Score:** A thick ring that fills to the score, the number counting up inside it, and a simple drawn face whose mood matches the label.
- **Loaders:** No spinners. Waiting is shown by the sonar itself, by grey shops that wiggle while they are being read, and by step badges that fill in.
- **Empty state:** A bouncing pin and one sentence: tap the map to drop your pin.
- **Disclosure:** "How we got this number" opens the full arithmetic. The work is always shown, never forced on the reader.

## 5. Layout Principles

- Two zones: a 400 to 440px card column on the left, the map filling the rest. Below 768px they stack, map first.
- Cards sit 12px apart with 16px page padding and 20px inside each card.
- Nothing overlaps content except the competitor popup, which floats over the map it describes.
- Every tap target is at least 44px tall.
- Full-height layout uses `100dvh`, never `100vh`.

## 6. Motion & Interaction

- **Sonar:** A soft teal wedge turns once every 7 seconds around the pin. A shop appears only when the sweep line passes over it, popping up with an overshoot and a spreading ring, in silence. The sweep stops as soon as every shop has been found; the only sound is two notes when the answer is ready.
- **Spring feel:** Entrances use an overshoot curve (`cubic-bezier(0.2, 1.7, 0.4, 1)`), never linear.
- **Cascade:** Cards and list rows arrive one after another, 60ms apart.
- **Perpetual loops:** The submarine logo bobs. Shops still being read wiggle. The idle pin bounces.
- **Count-up:** The score and its ring fill over about a second.
- **Press feedback:** Buttons and chips sink when pressed.
- **Performance:** Animate transform and opacity only (the score ring's stroke is the one exception).
- **Reduced motion:** With the system setting on, nothing loops, nothing sweeps, and everything simply appears.

## 7. Anti-Patterns (Banned)

- No emoji
- No Inter, no serif, no monospace
- No pure black (#000000) or pure white text
- No glows, neon or blurred drop shadows
- No second accent colour; status colours are never used as decoration
- No gradient text or gradient backgrounds
- No all-caps labels or `LABEL // YEAR` formatting
- No circular spinners
- No invented numbers: every figure on screen is computed from live data, and a missing one says "Not enough info"
- No jargon on the surface ("sub-score", "weighting", "confidence interval"); plain words first, arithmetic behind a toggle
- No marketing words ("elevate", "seamless", "unleash", "next-gen")
- No overlapping text, and no element that hides the pin the user just dropped
