# Anti AI Slop: Site Building Rules

These rules apply to every page, component and line of copy you build for this project. They exist because the patterns below make a site look machine-generated at a glance. Treat each one as banned by default. Only use one if the user explicitly asks for it by name.

Before you hand over any page, run the checklist at the bottom.

---

## Layout and structure

### 1. No arrows on every button
Do not add `→`, `↗`, chevrons or arrow icons to button labels by default.
- Buttons get a clear verb label and nothing else ("Book a stay", "Download PDF").
- An arrow is allowed only where it carries meaning: a link that leaves the site, or a "next step" in a multi-step flow. Max one per screen.

### 2. Not everything in a card
Do not wrap every block of content in a bordered or shadowed box.
- Default to plain sections separated by whitespace, rules or background shifts.
- Use a card only when the item is a discrete, clickable or repeatable object (a product, a listing, a post).
- Never nest cards inside cards.

### 3. No three icon cards in a row
Do not build the "icon + bold title + two-line blurb" x3 feature grid.
- Vary the layout to fit the content: a list with real detail, a two-column text and image split, a table, a single strong paragraph.
- If there really are three things, give them unequal weight or a different format.

### 4. No numbered sections
Do not label sections "01", "02", "03" or "Step 1 / 2 / 3" unless the content is a genuine ordered process the user must follow.

### 5. No overused eyebrows
An eyebrow is the small uppercase label above a heading ("FEATURES", "HOW IT WORKS").
- Do not put one above every section heading.
- Max one eyebrow on the whole page, and only if it adds information the heading does not.

### 6. No pills above the headline
Do not put a rounded badge above the hero headline ("✨ New: v2.0 is here", "Trusted by 10,000+ teams").
- If there is real news, put it in a plain text line or a slim announcement bar at the top of the page.

### 7. No colored left borders
Do not use a thick colored `border-left` on quotes, callouts, alerts or cards as decoration.
- For quotes, use typography (size, weight, indentation).
- For callouts, use a subtle background or a heading.

---

## Color, type and effects

### 8. No cream backgrounds
Do not default to off-white, beige, sand or cream (`#FAF7F2`, `#F5F0E8` and similar) as the page background.
- Pick a background from the brand. If there is no brand guidance, use plain white or a true neutral and let the content carry the color.

### 9. No Instrument Serif
Do not use Instrument Serif, and do not reach for the trendy editorial serif + grotesk pairing by default.
- Choose fonts that fit the brand and the audience. Check the project for existing fonts first.
- One or two families max. Set a real type scale and stick to it.

### 10. No single italic word in the headline
Do not italicise or recolor one word in the hero headline for emphasis ("Build *faster* websites").
- Let the headline work as plain text. If it needs a trick to land, rewrite it.

### 11. No blurry glows behind the hero
Do not place blurred gradient blobs, radial glows or aurora backgrounds behind the hero or anywhere else.
- Use a real photo, an illustration, a product screenshot, or nothing.

### 12. No dithering
Do not use dithered, halftone, pixel-noise or grain overlays as decoration.

### 13. No sparkle icons
Do not use ✨, sparkle, star-burst or "magic wand" icons, especially to signal AI or newness.

### 14. No pulsing green dots
Do not add animated green "live" or "online" dots unless they show a real, live status pulled from data.

### 15. No little dots between words
Do not separate words or phrases with `·`, `•` or `/` as decoration ("Fast · Simple · Secure").
- Write a sentence, or use a proper list.

---

## Motion

### 16. No sections fading in on scroll
Do not add fade-up, slide-in or reveal-on-scroll animations to sections.
- Content should be visible when the page loads.
- Motion is allowed only where it helps the user understand something (a state change, a menu opening) and must respect `prefers-reduced-motion`.

---

## Copy

### 17. Never use the word "real"
Banned: "real results", "real people", "for real", "the real deal", "built for real teams". Say the specific thing instead.

### 18. Never use the word "quiet"
Banned: "quiet luxury", "quietly powerful", "a quiet confidence". Describe the actual quality.

### 19. No made-up stats
Do not write numbers that the user has not given you ("10,000+ customers", "99.9% uptime", "3x faster", "4.9★ rating").
- Use only figures the user provides or that exist in the project's content.
- If a section needs proof and there is none, leave a clearly marked placeholder like `[ADD REAL FIGURE]` and tell the user.

### 20. No two-word sentences
Do not write punchy fragments for rhythm ("Simple. Fast. Done." / "No fuss. Just results.").
- Write complete, plain sentences that say what the product does and who it is for.

### Also avoid in copy
- Em dashes and long dashes. Use commas, full stops or brackets.
- Filler like "seamless", "elevate", "unlock", "effortless", "game-changer", "in today's fast-paced world".
- Rule-of-three lists used only for rhythm.

---

## Pre-handover checklist

Search the code and copy for each item. If any check fails, fix it before showing the user.

- [ ] No arrow characters or arrow icons in button labels (except external or next-step links)
- [ ] Cards used only for discrete objects, none nested
- [ ] No row of three icon cards
- [ ] No "01 / 02 / 03" section numbers
- [ ] At most one eyebrow label on the page
- [ ] No pill or badge above the hero headline
- [ ] No decorative `border-left` accents
- [ ] Background is not cream or beige
- [ ] Instrument Serif not used anywhere
- [ ] No single italic or highlighted word in the headline
- [ ] No blur, glow, blob or aurora effects (`filter: blur`, large `radial-gradient`)
- [ ] No dithering, halftone or grain textures
- [ ] No sparkle icons or ✨
- [ ] No pulsing dots without live data behind them
- [ ] No `·` or `•` separators between words
- [ ] No scroll-triggered fade or reveal animations
- [ ] The words "real" and "quiet" do not appear in copy
- [ ] Every number comes from the user or is a marked placeholder
- [ ] No two-word sentences
- [ ] No em dashes in copy

Quick grep to help:

```bash
grep -rniE "→|↗|✨|·|•|—|instrument serif|\breal\b|\bquiet|blur\(|border-left|animate-pulse|fade-?(in|up)" src/
```
