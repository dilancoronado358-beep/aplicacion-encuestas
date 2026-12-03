import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { NotifyHost } from './components/NotifyProvider.jsx'
import '@fontsource-variable/inter'
import './index.css'
import { registerSW } from 'virtual:pwa-register'

// Register PWA service worker
registerSW({ immediate: true })

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <NotifyHost />
    <App />
  </React.StrictMode>,
)
