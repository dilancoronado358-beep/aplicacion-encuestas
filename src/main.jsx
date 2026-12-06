import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { NotifyHost } from './components/NotifyProvider.jsx'
import '@fontsource-variable/inter'
import 'leaflet/dist/leaflet.css'
import './index.css'
import { registerSW } from 'virtual:pwa-register'
import { initPwaInstallListener } from './services/pwaInstall'

initPwaInstallListener()

// Register PWA service worker for full offline capability
registerSW({
  immediate: true,
  onOfflineReady() {
    try {
      localStorage.setItem('ensing_pwa_cached', '1')
      window.dispatchEvent(new Event('ensing-offline-ready'))
    } catch {}
  },
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <NotifyHost />
    <App />
  </React.StrictMode>,
)
