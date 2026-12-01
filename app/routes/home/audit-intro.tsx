import { AuditPreview, CopyCommand } from './welcome'

export function AuditIntro() {
  return (
    <div className="library-container pt-6 pb-12 sm:pt-8">
      <h1 className="font-semibold text-2xl tracking-tight">Local audit</h1>
      <p className="field-copy mt-1 max-w-[64ch] text-muted-foreground">
        The audit runs on your computer so it can read your skill folders.
        Nothing it finds is sent to this library.
      </p>
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
        <ol className="max-w-xl space-y-6">
          <li>
            <h2 className="font-semibold">Open the interactive report</h2>
            <p className="field-copy mt-1 text-muted-foreground">
              In a terminal, go to the project folder where you start Claude
              Code, Codex or Grok Build, then run:
            </p>
            <div className="mt-3">
              <CopyCommand command="npx skill-layer" />
            </div>
            <p className="field-copy mt-3 text-muted-foreground">
              It opens in your browser with that folder filled in. Compare
              copies and copy fix prompts for your agent from there.
            </p>
          </li>
          <li>
            <h2 className="font-semibold">Or stay in the terminal</h2>
            <p className="field-copy mt-1 text-muted-foreground">
              Print the same findings, or hand the complete report to a coding
              agent as JSON.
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
