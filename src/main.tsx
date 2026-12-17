import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18nReady } from './lib/i18n'
import './index.css'
import { AuthProvider } from './lib/auth'
import App from './App.tsx'
import { applyBackdrop, applyHolder, applyTextStep } from './lib/prefs'
import { startDaylight } from './lib/daylight'

applyTextStep()
applyBackdrop()
applyHolder()
startDaylight()

const queryClient = new QueryClient()

// After the language file, not before: the first frame is drawn in words, not
// in translation keys. A file that fails to arrive still lets the app start.
function render() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

i18nReady.then(render, render)
