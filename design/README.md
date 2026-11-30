# Skill Layer interface

One maintained React interface manages references and collections. New libraries start empty, without presets or demo data. See the root README for startup and storage details.

## Scope and structure

- One library with search, collection filters, and Unsorted.
- Collection bulk selection adds current members once. Selection survives filtering and searching; later membership edits do not silently change it.
- The footer shows the total selected and how many are outside the current view. Add to collections and Get commands include the complete selection. There is no Selected sidebar category.
- Bulk collection additions list the selected skills and preserve existing memberships. Individual row actions name their one skill explicitly; opening one does not change or act on the broader selection.
- Collection headers offer Get collection commands for every member, independent of the current search and selection. Changes in that command dialog affect only its temporary list.
- With no collections, organizing skills offers Create and add in the same dialog. Blank names show a message while retaining native required-field validation.
- Command review allows removal, checks installation-name collisions, and copies commands. The skills CLI chooses harnesses.
- Save skill reads real public GitHub metadata, previews matching references, and detects duplicates before saving.
- Preview and library descriptions show at most two lines, with Show more/Show less available when truncated.
- Collection actions support sharing, rename, and deletion. Deleting a collection keeps skills and selection, removing only memberships. Deleting the active collection returns to All skills and clears search.
- Import collection is a visible sidebar action. Pasted snapshots get a preview with an editable name and new/already-saved references. Existing metadata and memberships stay intact. Identical named collections open instead of duplicating; conflicting names get an editable alternative. Importing opens the collection and preserves command selection. Sharing is one-way, offline, and references-only.
- Each skill has a visible action menu: Manage collections, contextual Remove from collection with Undo, and confirmed Remove from library. Library removal also clears memberships and selection; installed skills remain unaffected.
- Mobile navigation collapses; the list scrolls while selection controls remain accessible.
- Local audit runs in a separate local application, opened with `npx skill-layer` or printed with `npx skill-layer audit`. A scan starts only on request, prefills the folder the command was launched from, and returns read-only findings with paths and coverage limits. A short divider list summarizes expected discovery per tool; every location lists Claude Code, Codex, and Cursor with a state and reason. Conflicts group identical definitions together; the heading counts distinct skill names while preserving both content and precedence findings. Skill checks and scan problems are separate lists. Shared files, matching copies, all skills, and scan locations with the settings read are collapsed. Compare copies expands a finding in place with labeled copies (A, B, …) and one divider row per differing file. Copy fix prompt is a small secondary action on actionable findings; when the clipboard is unavailable, it shows the selected text. Partial results survive limits.

## Visual direction

The user approved retaining this structure, requested a less oversized interface, and asked for the Sitewerk Labs prototype-template stack with the design and Base UI skills.

The refinement uses a 208px sidebar, divider-separated rows, and the Webdigi rebuild's visual identity: navy `#163a5f` for primary actions, lake blue `#3b7396` for focus, pale blue selections, warm paper `#f7f6f1` and panel `#efede6` surfaces, and ink `#141b24`. The interface uses self-hosted Geist Variable; commands use Geist Mono Variable, both matching Webdigi. Desktop body text is 14px with a 20px line height; mobile body text is 16px with a 24px line height. Main headings are 24px, dialog titles 18px, metadata 12px. Buttons have 32px and 38px visual heights, with expanded targets on coarse pointers. Descriptions sit close to their titles, are constrained to a 64ch measure, and use a quiet expansion control beside the metadata when space allows. Rows use 12px vertical padding, straight dividers, and a pale blue fill for selection. The library and selection bar share a left-aligned content grid; sidebar counts share a column. These application sizes follow the design skill’s density guidance.

The frontend uses React 19.3.1, React Router 8.4 in full-stack framework mode, Tailwind 4.3, Base UI 1.9, Lucide, and the template’s Biome/TypeScript checks. Base UI owns dialog focus containment, Escape dismissal, fields, buttons, and checkboxes. Component contracts were checked against the installed package and current official documentation. Styling uses semantic tokens in `app/app.css`.

Keyboard focus uses a visible lake-blue outline. Previewing and saving preserve submit focus while busy; preview results receive focus only when the user remains on the submit action. Toast feedback appears at the bottom, above the measured selection-bar height, including on narrow screens.

Checkboxes are 20px on mobile and 16px from the small breakpoint. Checkboxes and text inputs use `#7e858e` control boundaries (3.73:1 on white); decorative separators retain their softer token. Long pasted references remain intact and receive a specific length error. Installation-name conflicts are marked directly on the affected rows beside their sources. Dialog actions remain visible below a scrolling body. Command review uses one vertical scroll area and a read-only, keyboard-focusable command field; clipboard failure selects its full text and leaves a visible message beside the copy action.

## Try the flows

1. Create a collection and save a real skills.sh or GitHub reference into it.
2. Save another reference without a collection; find it in Unsorted.
3. Select across collection and search views. Search for an absent term and review the complete selection from the footer.
4. Remove a selected skill from its collection. Its selection remains; Undo restores membership. Manage collections uses the checkbox dialog.
5. Rename or delete a collection. Remove a library reference using its action menu and confirmation.
6. Reload and restart the server: references and collections remain, while temporary selection clears.
7. Review and copy commands without executing them.
8. Copy a collection from its menu, import it into a separate library, and preview existing references and name conflicts. Repeating an unchanged import opens the collection without saving another copy.

## Boundaries

Source resolution supports public GitHub repositories and checked-in SKILL.md metadata, not private sources, local paths, other Git hosts, or plugin manifest semantics. Capture and browsing the hosted library are online. There are no installation-state controls, harness preferences, automatic imports, or synchronization.

Local audit reads only documented skill directories and the tool settings that can disable them, and never captures local references into the library. Expected discovery is documentation-based, not observed session state. It does not inspect plugins, bundled skills, managed settings, custom locations, or active harness sessions. A possible name conflict does not imply an override; Claude Code folder collisions use the documented precedence rule, and Codex same-name copies coexist. Fix prompts are copyable text for the user's own agent; the app does not edit, remove, or install skills.

Commands use POSIX shell syntax and preserve exact names. Distinct sources can still collide at an installation destination, so review prevents copying those selections. The app never executes installation commands.

## Historical verification — 2026-10-23

`npm run check` passed: Biome, route types, frontend/server TypeScript, 54 Node tests, and the production build. Resolver and storage/HTTP suites cover bounded discovery, malformed metadata, request rejection, corruption protection, concurrent writes, and restarts. The storage/HTTP suites were also checked on Node 24.22.1; the full app check ran on Node 26.12.1.

The built browser UI was exercised with real skills.sh and copied multiline-command inputs, duplicate detection across source forms, saved collections, reload/restart persistence, mixed selection across views, searches with no results, actual clipboard copying, membership removal and Undo, confirmed library removal, and a rejected stale-tab save. Selection controls and review fit at 320px; menu/dialog focus and focus return after a disappearing row were checked. An isolated npm package launched through its installed bin and served an empty, functioning UI. No skill installation command was executed. Windows execution remains untested.

The keyboard refinement was checked in the development browser with real capture results: Tab/Shift+Tab containment, Space selection, Enter submission, Escape and focus return, visible focus, and focus retained after a deliberately failed save. Both Clear search actions return focus to Search. Description expansion preserves selection. Toasts clear the selection bar at 320px, 390px, and 1280px; clearing selection removes the extra offset. Screen-reader and external Safari behavior have not been exercised.

Bulk organization was checked in the built browser UI with overlapping memberships, a selected skill hidden by a filter, cancellation, a rejected concurrent save, reload persistence, and single-row edits while multiple skills remain selected. Selection controls fit at 320px, 390px, and 1280px. The earlier local HTTP implementation verified distinct input errors and the 4,096-character boundary. Empty and unsupported-character errors were also exercised through the Save dialog.

After the Opus review, `CLI releases its lock and preserves the library after a terminal hangup` was observed failing before the signal fix and passing afterwards. Browser checks verified that a 4,142-character paste is retained, collection commands ignore unrelated selections and search filters, conflict resolution copies the intended source, and creating the first collection targets only the intended skills. Empty-name messages and focus return after a row leaves Unsorted were reproduced and corrected. Layout bounds were checked at 320px, 390px, and 1280px; final screenshot capture was unavailable because T3 capture timed out and the native-browser fallback could not access a window. Windows signal handling and screen-reader execution remain unverified.

The UI polish received two Opus 5.5 xhigh reviews. Production-browser checks covered 320px, 390px, 768px, and 1280px layouts plus a 740×343 landscape viewport. Command review kept one vertical scroll area and a visible Copy action, copied the exact generated text, and exposed a visible clipboard-denial message with the full text selected. In-row collision labels blocked copying until resolved. Native footer form submission, empty-name validation, Enter submission for create/rename, Save-dialog Tab containment, bulk membership preservation, and focus return were exercised with disposable data. A real `find-skills` reference was captured and saved. Desktop visuals were inspected in a native browser after T3 screenshot capture timed out; mobile layout measurements were checked through the browser DOM. The final repository check again passed all 54 tests, lint, types, and build. No installation command was run; real iOS and screen-reader behavior remain unverified.

Two review findings are covered by the passing resolver cases `generated commands preserve quoted literal skill names when captured again` and `ambiguous repository paths cannot produce commands targeting another source`. Safely quoted names round-trip through capture; paths the upstream parser could misinterpret are rejected before a reference is saved. Canonical ordinary path/ref forms were checked with the current upstream source parser, without running its CLI.
