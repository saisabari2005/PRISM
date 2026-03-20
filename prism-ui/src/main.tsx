import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './games.css'
import './dashboard.css'
import App from './App.tsx'


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
