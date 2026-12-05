---
name: Skill Layer
description: A library for the agent skills you keep, and a local audit of which copy each agent reads.
colors:
  canvas: "#1a1918"
  background: "#222120"
  code: "#161514"
  muted: "#312f2c"
  foreground: "#f4f2ee"
  muted-foreground: "#a29f99"
  border: "color-mix(in srgb, #f4f2ee 10%, transparent)"
  control-border: "#7a766f"
  primary: "#f4f2ee"
  primary-hover: "#ffffff"
  primary-foreground: "#141312"
  ring: "#7cb0ff"
  accent: "color-mix(in srgb, #7cb0ff 14%, #222120)"
  accent-foreground: "#b3d0ff"
  destructive: "#f2555a"
  caution: "#f2c66d"
typography:
  display:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "4.5rem"
    fontWeight: 520
    lineHeight: 1.02
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 520
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  page-title:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 520
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "17px"
    fontWeight: 500
    letterSpacing: "-0.01em"
  lede:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
  mono:
    fontFamily: "Geist Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.7
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  stage: "20px"
  full: "9999px"
spacing:
  gutter: "20px"
  gutter-sm: "32px"
  section: "112px"
  section-sm: "144px"
  header: "64px"
  site-container: "76rem"
  library-container: "72rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "38px"
  button-secondary-hover:
    backgroundColor: "{colors.muted}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "38px"
  button-ghost-hover:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
  input:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "38px"
  checkbox:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.sm}"
    size: "16px"
  checkbox-checked:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
  nav-item:
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "36px"
  nav-item-current:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
  skill-row-selected:
    backgroundColor: "{colors.accent}"
  dialog:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.xl}"
    padding: "24px"
  menu:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.lg}"
    padding: "4px"
  command-pill:
    backgroundColor: "{colors.code}"
    textColor: "{colors.foreground}"
    typography: "{typography.mono}"
    rounded: "{rounded.full}"
    padding: "4px 4px 4px 16px"
  stage:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.stage}"
  terminal-preview:
    backgroundColor: "{colors.code}"
    textColor: "{colors.foreground}"
    typography: "{typography.mono}"
    rounded: "{rounded.stage}"
---

# Design System: Skill Layer

## Overview

**Creative North Star: "The Lit Workbench"**

A warm graphite room where the product itself is the exhibit. Surfaces are near-black with a brown undertone, text is a warm off-white, and nearly everything else is held back: hairlines instead of boxes, solid white only for the one action that matters, and a single cold blue that appears where the interface is answering you (focus, selection, the current place, a confirmation). The landing persuades by showing the library working inside one wide window; the signed-in library and the local audit report operate in the same materials at higher density.

The system is minimal by subtraction, not by emptiness. Type does the hierarchy work through size and a slightly-heavier-than-regular display weight (520) with tight negative tracking, not through color or decoration. Depth is quiet: panels sit on the canvas with a one-pixel ring and an inner top highlight, and only stages, dialogs and menus cast a long soft shadow. Monospace marks material the user would paste into a terminal or read from one.

Grok's product pages are the craft bar for polish, restraint and finish, not a template to copy.

**Key Characteristics:**
- Warm graphite canvas (#1a1918) with slightly lifted panels (#222120) and a darker code well (#161514).
- White pill for the primary action; hairline pill for the secondary.
- One blue family that marks state, never decoration.
- Geist Variable at weight 520 with negative tracking for every heading; Geist Mono for commands, paths, URLs and terminal output.
- Hairline rules, rings and dividers in white at 10%; on the landing each section opens with a hairline rule carrying a short bright tick.

## Colors

A warm near-black neutral ladder, a warm white that doubles as the primary action, one cold blue family for state, and two status hues for problems.

### Primary
- **Bone White** (`primary`, also `foreground`): body text, headings, and the fill of the primary pill button, the checked checkbox and the avatar disc. Hover lifts it to **Pure White** (`primary-hover`). Text placed on it is **Kiln Black** (`primary-foreground`).

### Secondary
- **Signal Blue** (`ring`): focus outlines, the text caret, the landing stage's typing caret, the text-selection tint (at 34%), the arrival flash on a newly saved skill row (at 22%), and the "conditional" location icon in the audit.
- **Blue Wash** (`accent`): Signal Blue mixed 14% into the panel. The background of selected skill rows, the current sidebar item, the current collection in landing illustrations, the clean-audit status disc and the shared-collection notice.
- **Pale Signal** (`accent-foreground`): text and icons that sit on Blue Wash, the wordmark's period, the Copied check, success toast icons, the URL fragment in the share illustration, and the hover color of plain text links.

### Tertiary
- **Alarm Red** (`destructive`): field errors, error toast icons, disabled locations and failing notes in the audit, the error notice, and the confirm button of a destructive dialog (red text on a 15% tint). Used as text or as a 5–30% tint, never as a button fill.
- **Amber Notice** (`caution`): skills to review in the audit; text in the terminal preview, a 30% disc behind the audit status icon.

### Neutral
- **Graphite Canvas** (`canvas`): the page ground on every surface. Also used at 40–70% over panels for sidebars, dialog footers and row hover.
- **Graphite Panel** (`background`): panels, stages, dialogs, menus, toasts, inputs and the unchecked checkbox.
- **Code Well** (`code`): command pills, the paste field, terminal and command panels; the darkest surface, reserved for terminal material.
- **Lifted Graphite** (`muted`): hover fill for secondary and ghost buttons and sidebar items.
- **Ash** (`muted-foreground`): secondary text, counts, metadata, placeholders, the `$` prompt.
- **Hairline** (`border`): white at 10%; every divider, panel ring and section rule.
- **Control Edge** (`control-border`): the visible stroke of inputs and unchecked checkboxes, where a hairline would be too faint for a control.

### Named Rules
**The Blue Means State Rule.** The blue family appears only where the interface is reporting state: focus, selection, current location, arrival, confirmation, a link under the pointer, the wordmark period. It never fills a button, never decorates a heading, and never appears as a large area at full strength.

**The White Is the Action Rule.** Solid white fill is the primary action. One white pill per view region; everything else is a hairline pill, a ghost, or text.

## Typography

**Display Font:** Geist Variable (with sans-serif)
**Body Font:** Geist Variable (with sans-serif)
**Label/Mono Font:** Geist Mono Variable (with ui-monospace, SFMono-Regular, Menlo, monospace)

**Character:** One grotesque carries everything; headings get their voice from weight 520 and tight tracking rather than a second family. Mono is a material, not a style: it marks text that belongs to a terminal.

### Hierarchy
- **Display** (520, 2.75rem → 4rem → 4.5rem, line-height 1.02, -0.03em): the landing hero headline only, max 14ch.
- **Headline** (520, 2rem → 2.5rem, up to 2.75rem for the closing call, line-height 1.1, -0.02em): landing section headings, max 18–20ch.
- **Page title** (520, 1.75rem, tight leading, -0.02em): the library view title and the audit report title. The audit summary uses the same voice at 1.375rem and -0.015em.
- **Title** (500, 17px, -0.01em): stage headers, landing step titles. Dialog titles use 600 at 1.125rem with tight tracking.
- **Lede** (400, 17px, line-height 1.6, Ash): landing paragraphs, max 44–50ch; the first sentence may be set in Bone White.
- **Body** (400, 0.875rem on desktop, 1rem on small screens): app text and field copy. The body steps up to 16px below the `sm` breakpoint so inputs never zoom on mobile.
- **Label** (500, 0.75rem or 11–13px, Ash, tabular numerals for counts): counts, metadata, group labels in the sidebar. Sentence case.
- **Mono** (400, 11.5–12.5px, line-height 1.7–1.8): commands, file paths, URLs, repository sources, terminal output.
- **Wordmark** (600, -0.04em, lowercase "skill layer" with a Pale Signal period): header, sidebar, report header, footer.

### Named Rules
**The Weight 520 Rule.** Every heading from page title up is Geist at 520 with negative tracking. Don't reach for 700; size and tracking carry the hierarchy.

**The Terminal Material Rule.** Mono is for strings a user would paste into or read from a terminal: commands, paths, URLs, sources, transcript output. Prose, labels and buttons stay in Geist.

## Layout

The landing uses a 76rem container with 20px gutters (32px from `sm`); the app uses a 72rem container with 20 / 32 / 40px gutters. The landing header is a 64px sticky bar that starts transparent and gains a hairline and an 82% canvas tint over the first 48px of scroll, with a 14px backdrop blur.

Landing sections open 112px apart (144px from `sm`), each starting with the tick rule and a heading block that pairs a heading column with a 24rem lede column at `lg`. The hero runs headline left, lede right on desktop, then the action row, then a container-wide library stage. The library section pairs two unequal cells (1.4fr to 1fr at `lg`, stacked below) inside one ringed panel, divided by a hairline rather than a gap; each cell is a title and short copy with a Code Well visual pinned to the bottom.

The signed-in library is a sidebar plus content column; skill lists are rows divided by hairlines, not cards. A selection bar rises from the bottom when skills are selected, and toasts offset above it. The audit report is a single reading column: findings that need action lead, and everything else (identical copies, shared folders, skills by tool, scan details) sits under one "No action needed" heading as collapsed disclosures.

## Elevation & Depth

Mostly tonal. Panels separate from the canvas by a lighter tone and a one-pixel Hairline ring. Two shadows exist, both combining a faint inner top highlight with a long, soft, dark drop, and both reserved for things that float or frame the product.

### Shadow Vocabulary
- **Pop** (`box-shadow: 0 1px 0 0 color-mix(in srgb, #f4f2ee 6%, transparent) inset, 0 18px 48px -16px rgb(0 0 0 / 0.75)`): dialogs, dropdown menus, toasts.
- **Stage** (`box-shadow: 0 1px 0 0 color-mix(in srgb, #f4f2ee 7%, transparent) inset, 0 40px 120px -40px rgb(0 0 0 / 0.9)`): the landing library stage and the terminal preview.

### Named Rules
**The Float Earns a Shadow Rule.** In-flow panels get a ring and a tone, not a shadow. A shadow means the surface floats (dialog, menu, toast) or is the framed exhibit (stage).

## Shapes

Two families. Actions are pills: primary and secondary buttons, icon buttons, the command pill, header links. Containers are softly rounded rectangles that tighten as they nest: 20px for stages, the landing step panel and the terminal preview, 12px for dialogs, notices and the paste field, 8px for menus, nav items, ghost buttons and inner tiles, 6px for inputs, 4px for checkboxes. Edges are always hairline rings or borders; there are no thick strokes and no offset shadows.

The landing's section mark is the **tick rule**: a full-width 1px Hairline with its first 1.5rem in Bone White.

## Components

### Buttons
Quiet, rounded and decisive; one white pill does the asking.
- **Shape:** fully rounded pill (9999px) for primary and secondary; ghost is gently rounded (8px); icon buttons are 32px circles.
- **Primary:** Bone White fill, Kiln Black text, 38px tall, 16px horizontal padding, 14px medium. Landing CTAs grow to 40 / 44px and 15px text, with a soft white glow below.
- **Secondary:** transparent with a foreground-at-15% outline, Bone White text.
- **Ghost:** transparent, Ash text; hover fills Lifted Graphite and brightens text.
- **Hover / Focus / Active:** hover changes color only (150ms ease-out); focus is a 2px Signal Blue outline offset 2px; press scales to 0.97. Disabled drops to 40% opacity.
- **Header Sign in:** starts as a hairline pill and fills white once the hero scrolls away (scroll-driven, 360–420px).

### Command Pill
The signature for anything runnable: a Code Well pill with a hairline border, an Ash `$` prompt, the command in mono, and a round ghost Copy button at the end whose icon turns into a Pale Signal check for 1.8s.

### Cards / Containers
- **Corner Style:** 20px for stages, the landing step panel and the terminal preview; 12px for dialogs and notices; 8px for inner tiles and menus.
- **Background:** Graphite Panel; Code Well for terminal material; canvas tints for sidebars and footers.
- **Shadow Strategy:** see Elevation; in-flow panels are ring-only.
- **Border:** 1px Hairline ring.
- **Internal Padding:** 16–24px in the app and stage, 24–32px in landing step cells.
- **Landing step cells:** a 17px medium title over 15px Ash copy held to a 52ch measure, with the visual pinned to the cell's foot. The paste cell's visual is a full-width stacked list of the accepted source formats, each a 12px mono Code Well tile (8px radius, hairline border) that truncates rather than wraps.

### Inputs / Fields
- **Style:** 38px tall, Graphite Panel fill, 1px Control Edge border, 6px radius, 12px horizontal padding; labels are medium field copy above with a 6px gap.
- **Focus:** 2px Signal Blue outline drawn inset (-1px offset) so it hugs the field.
- **Error / Disabled:** Alarm Red border and Alarm Red message below.

### Checkboxes
16px (20px on small screens), 4px radius, Control Edge border on Graphite Panel. Checked and indeterminate fill Bone White with a Kiln Black check that pops in from 60% scale over 180ms.

### Navigation
Sidebar items are 36px rows (40px below md) with an icon, label and tabular count, 8px radius, Ash text. Every row shares this geometry: 12px inset, a 16px icon column with a 10px gap, and one count column. That covers Import collection, Local audit and the account actions too, and the 24px avatar centers on the icon column. Hover fills Lifted Graphite over 150ms ease-out; the current item is Blue Wash with Pale Signal text. A row's menu button tints with 10% of the row's text color on hover and while its menu is open, and the row stays lit while that menu is open. Landing header links are Ash pill-shaped text links that brighten on hover.

### Skill Rows
Rows separated by hairlines, a checkbox, a medium title and Ash description, the source in mono. Hover tints with canvas at 70%; selected rows sit on Blue Wash; a newly saved row flashes Signal Blue at 22% and fades over 1.8s.

### Dialogs, Menus and Toasts
Dialogs are 32rem max, 12px radius, Graphite Panel with a Hairline ring and the Pop shadow, over a 60% black backdrop with a 3px blur; they enter by fading and rising 8px from 98% scale with the expo ease-out. Footers sit on canvas at 40% behind a hairline. Menus are 8px-radius panels with 4px padding and the Pop shadow. Toasts sit bottom-right on Graphite Panel with a Hairline border; success icons are Pale Signal and error icons Alarm Red. Every toast is a full sentence ending in a period.

### Terminal Preview
A 20px-radius (`rounded.stage`) Code Well figure with a Hairline ring and the Stage shadow, the same corner as the stages it sits beside. A 40px header bar behind a hairline carries the working path in mono on the left and a plain "Example output" label in 11px Ash Geist on the right, so sample output never reads as the user's own. The body is mono at 12px (12.5px from `sm`), line-height 1.7, with an Ash `$` prompt and Amber Notice for counts to review. Each transcript line is its own block with a hanging indent set in `ch`, so a wrapped line stays under its own level; on narrow screens lines wrap and paths break only after a slash (`/` plus a word-break opportunity), and from `sm` lines hold on one row and scroll horizontally.

### Library Stage (landing signature)
The product shown at work: a 20px-radius Graphite Panel with the Stage shadow, holding a sidebar, a skill list with a Code Well paste field, and a command panel. It plays once when scrolled into view: the link types in with a Signal Blue caret, the new row arrives with a blue flash, three rows check, the commands blur in line by line. Reduced motion shows the final frame. Below the stage, a caption pairs the line on the left with a Replay control and the "Example library" label on the right, Replay first; Replay holds its place invisibly until the first run ends, so the caption never shifts.

## Do's and Don'ts

### Do:
- **Do** set the page on Graphite Canvas (#1a1918) and panels on Graphite Panel (#222120); reserve Code Well (#161514) for terminal material.
- **Do** use a single Bone White pill for the primary action and hairline pills (foreground at 15%) for secondary actions.
- **Do** reserve the blue family for state: focus, selection, current item, arrival, confirmation, link hover, the wordmark period.
- **Do** set headings in Geist Variable at 520 with negative tracking (-0.015em to -0.03em).
- **Do** set commands, paths, URLs and terminal output in Geist Mono, and put runnable commands in a Command Pill with a Copy button.
- **Do** separate content with 1px hairlines at 10% white; open landing sections with the tick rule.
- **Do** keep shadows for floating surfaces (Pop) and the framed product stage (Stage).
- **Do** gate all motion behind `prefers-reduced-motion: no-preference` and show the end state otherwise.

### Don't:
- **Don't** fill a button, banner or heading with blue, or use blue as decoration.
- **Don't** add a second accent hue; Alarm Red and Amber Notice are status colors only.
- **Don't** put a label above a heading; group labels belong in navigation only.
- **Don't** wrap list items in individual cards; use hairline-divided rows.
- **Don't** give in-flow panels a drop shadow, and never use hard offset shadows.
- **Don't** set prose, labels or buttons in mono.
- **Don't** go bolder than 520 for headings or lighter than the warm graphite ladder for surfaces.
