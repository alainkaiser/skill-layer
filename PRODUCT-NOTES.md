# Skill Layer — product notes

Updated: 2026-11-05. Status: hosted personal-library implementation with GitHub sign-in and Supabase persistence, plus a separately launched read-only local audit. Deployment and live acceptance remain separate verification steps. The user chose the MIT license. Registry publication is a separate release step and is not completed.

These notes combine the user's decisions with an assessment of the [Opus 5.5 review](t3-thread://v1/mcp:b7c78b1e-da57-43b3-a69f-63171bc21610). Review suggestions are not automatically requirements.

## Agreed direction

- A personal library of skill references, organized into reusable collections. Saving a reference does not install a skill.
- New users start with an empty library and no collections, preset sets, or automatically imported skills. Collections and saved references are created by the user. There is no demo-data action in the application.
- The first version covers skills only. Plugin references and their harness-specific installation instructions are deferred.
- For a project, select collections and individual skills, adjust the selection, and generate commands for the existing skills CLI. The user copies and runs the commands.
- Use `npx skills add` and its documented options for generated installation commands. The existing CLI owns installation behavior and harness-specific file placement; Skill Layer must not recreate installers, directory mappings, or linking behavior.
- Skill Layer does not execute installations or manage their state, updates, removal, or synchronization.
- A separate, explicitly started Local audit can inspect documented user, project, parent, nested, and system skill folders. Its purpose is understanding: which copies are on disk, which tools are documented to discover them, how copies differ, and what was not checked. It reports shared files, matching definitions, possible name conflicts, documented precedence or coexistence, compatibility warnings, missing linked files, and scan problems, and can compare complete folders on request. It separates presence on disk, documented discoverability, and explicit enabled/disabled settings, and never claims what a running session loaded. This is read-only diagnosis, not installation management or automatic cleanup; audit results are not saved to the reference library.
- The user decided that fixing belongs to the AI agent of their choice, because agents handle cleanup well and skill infrastructure keeps changing. Actionable findings offer Copy fix prompt: text describing the finding, paths, tools, evidence, coverage, and uncertainty, asking the agent to re-check current files and rules and to confirm before changing anything. Skill Layer does not run agents, apply fixes, or maintain repair recipes for each installer or tool.
- Host the personal library for cross-device use. Launch the filesystem audit separately on the user's computer; the hosted app does not connect to it.
- Simplicity is a core screen-design constraint: keep navigation, controls, and steps focused on the two accepted workflows. Screen design uses the [design skill](/Users/alainkaiser/.agents/skills/design/SKILL.md). The user authorized beginning that phase after agreeing the workflows.
- The user approved keeping the first screen structure and refining its details. The first refinement makes the empty starting state explicit.
- Selection is a temporary set for organizing skills and preparing commands across collections and searches. It has no permanent sidebar category. The bottom bar shows its total and hidden-item count, with “Add to collections…”, “Get commands”, and “Clear selection”. Bulk collection additions preserve existing memberships; row actions always affect only that row’s skill. Both bulk organization and command review include every selected skill.
- A collection also has a direct Get collection commands action. It reviews a temporary copy of every member, independently of search or the broader selection. Removing an item from that command list changes neither memberships nor the broader selection.
- When no collections exist, organizing one or more skills offers a name field and Create and add. Creation and membership changes save together; cancellation leaves the library untouched.
- The user requested the frontend stack from the Sitewerk Labs prototype template, with the `design` and `base-ui` skills. The prototype now uses React, React Router full-stack framework mode, Tailwind, Base UI, and self-hosted Geist. Keep the interface compact: 14px desktop body text, 16px mobile body text, smaller controls, and tighter spacing between related content.
- Colors and typography follow the user's Webdigi rebuild at `/Users/alainkaiser/Documents/dev/personal/webdigi/webdigi.ch`: navy `#163a5f`, lake blue `#3b7396`, warm paper `#f7f6f1`, Geist Variable for UI text, and Geist Mono Variable for commands. The compact application sizing stays intact.
- Once this workflow is useful, the user intends to manually reduce global installations. Automatic cleanup is not part of the product.
- The user knows Packs and other managers exist. The proposed value is easier capture, curation, selection, and command preparation.

## Accepted workflow

When discovering a skill: open the hosted library, paste a skills.sh link, GitHub link, or skills installation command, review the detected skill or choose from a multi-skill source, optionally assign collections, and save. Saving initially happens through the UI; unsorted entries remain available in the library.

When preparing a project: browse or search the library, select collections and individual skills, adjust the combined selection, and copy the generated commands to run in the project directory. Collections may overlap; repeated selections of the same skill appear once.

Command generation uses the existing installer's source and skill-selection options. There is no harness selector or stored harness preference: commands omit --agent and leave that interaction to the CLI. Metadata discovery uses bounded public GitHub reads and YAML frontmatter parsing; the upstream package does not expose a suitable read-only resolver API.

## Useful input from the review

**Clarify which skill references can produce commands.** The review found several distribution paths in the user's setup. The user subsequently settled the skills-versus-plugins question: skills first, plugins deferred. The first implementation supports public GitHub shorthand, repository/tree/SKILL.md URLs, skills.sh links, and copied npx skills add commands. Private sources, local paths, other hosts, and plugin manifest discovery remain outside the scope. A skill found inside a plugin repository should not automatically be assumed usable independently of that plugin.

**Capture friction matters as much as project setup.** Discovering and saving a skill is a separate occasion from assembling a project selection. The accepted initial flow uses the web UI. Observe whether launching it causes friction before adding a companion command or another capture mechanism.

**Command correctness is a core feature.** A useful reference must identify the intended skill and its source, not merely retain a display label or repository URL. Selection needs to distinguish repeated references from different skills with colliding install names. Preserve exact frontmatter names, canonical repository paths, and explicit refs; validate command syntax against upstream. Commands use POSIX shell quoting.

A later scoped review confirmed the prototype’s `--skill` and `--agent` syntax against upstream documentation. It also identified a production requirement: two sources, or names that sanitize to the same destination, can overwrite each other during installation. Command review now blocks copying until only one reference remains for each normalized installation name.

**Collections must save work in practice.** Try a few real project selections and observe how much the collections need adjusting. Also consider the value of browsing and remembering saved skills between project setups. Project creation frequency alone does not establish whether the app is worthwhile.

**A portable library fits the direction.** The versioned JSON document is stored per account with revision checks. Export and confirmed restore use the same portable format, including files from the former local library.

## Assessment and scope discipline

Keep the hosted library, references-only model, collections, and command-copy boundary. Opus found no contradiction in that combination. Its strongest contribution is exposing source-coverage and capture questions, rather than a reason to abandon the UI.

Do not adopt the review's arbitrary monthly-use threshold as a build gate. A small personal tool can be worthwhile at lower frequency, and its value includes discovery and curation. Equally, do not assume the intended audience is only its creator; distribution to others has not been settled.

The following remain suggestions, not agreed features: importing the existing skills lock file, storing arbitrary installation commands, a global-install switch, generating one-off skill execution commands, and adding a separate capture CLI. They should not silently expand the first version. Plugin support is explicitly deferred.

A small evaluation using representative skills and two or three real project selections would help test collection reuse, capture effort, and command usefulness. It does not require uninstalling anything or building a separate throwaway product first.

## Evidence limits and corrections

- The full review and its relevant supporting tool output were read. Its installation counts describe a partial local/session snapshot, not an audited inventory across all harnesses. They do not establish which part of the user's setup causes the most friction.
- The review claimed the copied animation skills were visible only to Claude Code. A direct check found `animate/SKILL.md` in `.claude/skills`, `.codex/skills`, and `.cursor/skills`. File presence does not prove runtime discovery, but the exclusivity claim should not be carried forward.
- The review inspected cached skills CLI 1.7.4 documentation. Its exact compatibility claims, T3 behavior, and conclusions about competing products need targeted verification if a product decision depends on them. No generated installation command was executed during this synthesis.
- Subsequently checked the live [CLI reference](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) and [supported agents](https://github.com/vercel-labs/skills/blob/main/docs/agents.md). They document specific skill selection, multiple target agents, and project installation as the default. This supports command generation through the existing installer; it is not an end-to-end installation test or verification of T3 discovery behavior.
- Saving an unpinned reference preserves a source choice, not a fixed version or a security approval. Explicit source refs are preserved; an unpinned source follows its default branch when the user later installs it.

## Next product work

Use a few real project selections to assess capture effort, collection reuse, and command usefulness. Evaluate the Local audit on representative setups. Its discovery rules are dated documentation, not observed sessions; recheck them when the tools change. It compares complete folders only on request and never inspects running harness state. Shared symlinks are expected; matching definitions are not sufficient evidence to delete a copy. Broader source coverage, a capture CLI, and registry publication require separate decisions.
