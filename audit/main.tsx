import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { LocalAudit } from '../app/routes/home/audit'
import './audit.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing audit root.')
createRoot(root).render(
  <>
    <LocalAudit />
    <Toaster position="bottom-right" />
  </>,
)
