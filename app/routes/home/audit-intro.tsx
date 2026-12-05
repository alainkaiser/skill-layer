import { AuditPreview, CopyCommand } from './welcome'

const commands = [
  {
    command: 'npx skill-layer',
    purpose:
      'Opens the audit in your browser with your project folder filled in. Review the findings, compare copies, and copy fix prompts there.',
  },
  {
    command: 'npx skill-layer audit',
    purpose: 'Prints the same report in your terminal.',
  },
  {
    command: 'npx skill-layer audit --json',
    purpose: 'Writes the full report as JSON, for scripts and agents.',
  },
]

export function AuditIntro() {
  return (
    <div className="library-container pt-6 pb-12 sm:pt-8">
      <div className="max-w-3xl">
        <h1 className="font-[520] text-[1.75rem] leading-tight tracking-[-0.02em]">
          Local audit
        </h1>
        <p className="field-copy mt-1 max-w-[64ch] text-muted-foreground">
          The audit runs on your computer. It reads your skill folders and keeps
          the results local.
        </p>
        <h2 className="mt-8 font-medium">
          Run it in the project folder where you start your coding agent
        </h2>
        <ul className="mt-3 border-border border-b sm:grid sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-x-8">
          {commands.map(({ command, purpose }) => (
            <li
              key={command}
              className="grid gap-y-2 border-border border-t py-3 sm:col-span-2 sm:grid-cols-subgrid sm:items-center"
            >
              <div>
                <CopyCommand command={command} />
              </div>
              <p className="field-copy text-muted-foreground">{purpose}</p>
            </li>
          ))}
        </ul>
        <p className="field-copy mt-3 text-muted-foreground">
          Needs Node.js 22.22 or later, 24 or 26. The audit never edits, moves
          or installs a skill.
        </p>
        <AuditPreview className="mt-10" />
      </div>
    </div>
  )
}
