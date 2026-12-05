import { AuditPreview, CopyCommand } from './welcome'

export function AuditIntro() {
  return (
    <div className="library-container pt-6 pb-12 sm:pt-8">
      <h1 className="font-semibold text-2xl tracking-tight">Local audit</h1>
      <p className="field-copy mt-1 max-w-[64ch] text-muted-foreground">
        The audit runs on your computer. It reads your skill folders and keeps
        the results local.
      </p>
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
        <ol className="max-w-xl space-y-6">
          <li>
            <h2 className="font-semibold">Open the audit in your browser</h2>
            <p className="field-copy mt-1 text-muted-foreground">
              Run this in the project folder where you start your coding agent.
            </p>
            <div className="mt-3">
              <CopyCommand command="npx skill-layer" />
            </div>
            <p className="field-copy mt-3 text-muted-foreground">
              The audit opens with your project folder filled in. Run the scan
              to review the findings, compare copies, and copy fix prompts.
            </p>
          </li>
          <li>
            <h2 className="font-semibold">Run the audit in your terminal</h2>
            <p className="field-copy mt-1 text-muted-foreground">
              Print a summary or get the full report as JSON.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyCommand command="npx skill-layer audit" />
              <CopyCommand command="npx skill-layer audit --json" />
            </div>
          </li>
        </ol>
        <AuditPreview />
      </div>
    </div>
  )
}
