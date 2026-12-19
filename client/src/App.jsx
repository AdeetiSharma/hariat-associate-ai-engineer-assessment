import { useEffect, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import './App.css'

const DEFAULT_CENTER = [47.5605, -52.7126]

function RecenterMap({ center }) {
  const map = useMap()

  useEffect(() => {
    map.setView(center, 13)
  }, [center, map])

  return null
}

function App() {
  const [locationStatus, setLocationStatus] = useState('idle')
  const [position, setPosition] = useState(null)
  const [statusMessage, setStatusMessage] = useState(
    'Choose whether to share your location.',
  )

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('unavailable')
      setStatusMessage('Location services are unavailable in this browser.')
      return
    }

    setLocationStatus('requesting')
    setStatusMessage('Waiting for browser location permission...')

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPosition([coords.latitude, coords.longitude])
        setLocationStatus('granted')
        setStatusMessage('Current location acquired.')
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          setLocationStatus('denied')
          setStatusMessage('Location permission denied. The map is using a fallback view.')
          return
        }

        setLocationStatus('unavailable')
        setStatusMessage('Current location could not be acquired.')
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    )
  }

  const center = position ?? DEFAULT_CENTER

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Navigation workspace</p>
          <h1>Hariat navigation</h1>
        </div>
        <button type="button" onClick={requestLocation} disabled={locationStatus === 'requesting'}>
          {locationStatus === 'granted' ? 'Refresh location' : 'Use current location'}
        </button>
      </header>

      <section className="location-panel" aria-live="polite">
        <strong>{statusMessage}</strong>
        {locationStatus === 'granted' && (
          <span>Precise coordinates are used only in this browser session.</span>
        )}
      </section>

      <section className="map-panel" aria-label="Map">
        <MapContainer center={center} zoom={13} scrollWheelZoom>
          <TileLayer
            attribution="© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <RecenterMap center={center} />
          {position && (
            <CircleMarker center={position} radius={8} pathOptions={{ color: '#2563eb', fillOpacity: 0.9 }}>
            </CircleMarker>
          )}
        </MapContainer>
        <div className="map-source">OpenStreetMap tiles · {position ? 'Browser location' : 'Fallback map'} · just now</div>
      </section>
    </main>
  )
}

export default App
