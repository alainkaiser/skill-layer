import type { CSSProperties } from 'react'
import { Toaster as Sonner } from 'sonner'

const theme = {
  '--normal-bg': 'var(--color-background)',
  '--normal-border': 'var(--color-border)',
  '--normal-text': 'var(--color-foreground)',
  '--border-radius': '0.625rem',
} as CSSProperties

export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      style={theme}
      offset={{
        bottom:
          'calc(var(--selection-bar-height, 0px) + 24px + env(safe-area-inset-bottom, 0px))',
      }}
      mobileOffset={{
        bottom:
          'calc(var(--selection-bar-height, 0px) + 16px + env(safe-area-inset-bottom, 0px))',
      }}
      toastOptions={{
        className:
          'font-sans shadow-[0_12px_32px_-12px_color-mix(in_srgb,var(--color-foreground)_28%,transparent)] [&_[data-icon]]:text-primary',
      }}
    />
  )
}
