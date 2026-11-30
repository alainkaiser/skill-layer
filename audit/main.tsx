import { createRoot } from 'react-dom/client'
import { Toaster } from '../app/components/ui/toaster'
import { LocalAudit } from '../app/routes/home/audit'
import './audit.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing audit root.')
createRoot(root).render(
  <>
    <LocalAudit />
    <Toaster />
  </>,
)
