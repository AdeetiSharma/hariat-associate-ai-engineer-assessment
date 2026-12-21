import { useEffect, useState } from 'react'
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from 'react-leaflet'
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
  const [requestText, setRequestText] = useState('Take me to Avalon Mall')
  const [plan, setPlan] = useState(null)
  const [planStatus, setPlanStatus] = useState('idle')
  const [confirmationMessage, setConfirmationMessage] = useState('')
  const [statusMessage, setStatusMessage] = useState(
    'Choose whether to share your location.',
  )

  const submitPlan = async (event) => {
    event.preventDefault()
    setPlanStatus('loading')
    setConfirmationMessage('')

    const body = {
      text: requestText,
    }

    if (position) {
      body.origin = {
        latitude: position[0],
        longitude: position[1],
      }
    }

    try {
      const response = await fetch('http://localhost:3001/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Planning failed')
      }

      setPlan(data)
      setPlanStatus('ready')
    } catch (error) {
      setPlan(null)
      setPlanStatus('error')
      setConfirmationMessage(error instanceof Error ? error.message : 'Planning failed')
    }
  }

  const confirmPlan = () => {
    if (!plan) return

    const savedTrips = JSON.parse(localStorage.getItem('hariat-confirmed-trips') ?? '[]')
    savedTrips.push({ ...plan, confirmedAt: new Date().toISOString() })
    localStorage.setItem('hariat-confirmed-trips', JSON.stringify(savedTrips))
    setConfirmationMessage('Trip confirmed and saved locally.')
  }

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

      <form className="plan-form" onSubmit={submitPlan}>
        <label htmlFor="trip-request">Trip request</label>
        <div className="plan-form-row">
          <input
            id="trip-request"
            value={requestText}
            onChange={(event) => setRequestText(event.target.value)}
            placeholder="Take me to Avalon Mall"
          />
          <button type="submit" disabled={planStatus === 'loading'}>
            {planStatus === 'loading' ? 'Planning...' : 'Plan trip'}
          </button>
        </div>
      </form>

      {planStatus === 'error' && <p className="plan-error">{confirmationMessage}</p>}

      {plan?.type === 'question' && (
        <section className="plan-result" aria-live="polite">
          <h2>Clarification needed</h2>
          <p>{plan.question}</p>
        </section>
      )}

      {plan?.destination && (
        <section className="plan-result" aria-live="polite">
          <h2>{plan.destination.name}</h2>
          <dl>
            <dt>Destination source</dt>
            <dd>{plan.destination.source} · {new Date(plan.destination.timestamp).toLocaleTimeString()}</dd>
            {plan.route && (
              <>
                <dt>Distance</dt>
                <dd>{(plan.route.distanceMeters / 1000).toFixed(1)} km</dd>
                <dt>ETA</dt>
                <dd>{Math.ceil(plan.route.durationSeconds / 60)} min</dd>
                <dt>Route source</dt>
                <dd>{plan.route.source} · {new Date(plan.route.timestamp).toLocaleTimeString()}</dd>
              </>
            )}
          </dl>
          <button type="button" onClick={confirmPlan}>Confirm</button>
          {confirmationMessage && <p>{confirmationMessage}</p>}
        </section>
      )}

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
          {plan?.destination && (
            <CircleMarker
              center={[plan.destination.coordinates.latitude, plan.destination.coordinates.longitude]}
              radius={8}
              pathOptions={{ color: '#16a34a', fillOpacity: 0.9 }}
            />
          )}
          {plan?.route?.geometry?.coordinates && (
            <Polyline
              positions={plan.route.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude])}
              pathOptions={{ color: '#2563eb', weight: 5 }}
            />
          )}
        </MapContainer>
        <div className="map-source">OpenStreetMap tiles · {position ? 'Browser location' : 'Fallback map'} · just now</div>
      </section>
    </main>
  )
}

export default App
