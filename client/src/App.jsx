import { useEffect, useRef, useState } from 'react'
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import './App.css'

const DEFAULT_CENTER = [47.5605, -52.7126]

const EARTH_RADIUS_METERS = 6371000

function toRadians(degrees) {
  return degrees * (Math.PI / 180)
}

function haversineMeters([latitudeA, longitudeA], [latitudeB, longitudeB]) {
  const latitudeDelta = toRadians(latitudeB - latitudeA)
  const longitudeDelta = toRadians(longitudeB - longitudeA)
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(latitudeA)) *
      Math.cos(toRadians(latitudeB)) *
      Math.sin(longitudeDelta / 2) ** 2
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a))
}

function pointToSegmentDistanceMeters(point, segmentStart, segmentEnd) {
  const latitude = point[0]
  const longitudeScale = Math.cos(toRadians(latitude))
  const toXY = ([segmentLatitude, segmentLongitude]) => [
    segmentLongitude * longitudeScale * 111320,
    segmentLatitude * 111320,
  ]
  const [pointX, pointY] = toXY(point)
  const [startX, startY] = toXY(segmentStart)
  const [endX, endY] = toXY(segmentEnd)
  const segmentX = endX - startX
  const segmentY = endY - startY
  const segmentLengthSquared = segmentX ** 2 + segmentY ** 2
  if (segmentLengthSquared === 0) return haversineMeters(point, segmentStart)

  const projection = Math.max(
    0,
    Math.min(
      1,
      ((pointX - startX) * segmentX + (pointY - startY) * segmentY) /
        segmentLengthSquared,
    ),
  )
  const projectedPoint = [
    (startY + projection * segmentY) / 111320,
    (startX + projection * segmentX) / (111320 * longitudeScale),
  ]
  return haversineMeters(point, projectedPoint)
}

function distanceFromRouteMeters(point, routeCoordinates) {
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) return null

  let closestDistance = Infinity
  for (let index = 1; index < routeCoordinates.length; index += 1) {
    const segmentStart = [routeCoordinates[index - 1][1], routeCoordinates[index - 1][0]]
    const segmentEnd = [routeCoordinates[index][1], routeCoordinates[index][0]]
    closestDistance = Math.min(
      closestDistance,
      pointToSegmentDistanceMeters(point, segmentStart, segmentEnd),
    )
  }
  return closestDistance
}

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
  const [history, setHistory] = useState([])
  const [confirming, setConfirming] = useState(false)
  const [manualMode, setManualMode] = useState(false)
  const [manualAddress, setManualAddress] = useState('')
  const [offRouteStatus, setOffRouteStatus] = useState('Waiting for route')
  const [isSimulated, setIsSimulated] = useState(false)
  const [statusMessage, setStatusMessage] = useState(
    'Choose whether to share your location.',
  )
  const watchIdRef = useRef(null)
  const offRouteCountRef = useRef(0)
  const recalculatingRef = useRef(false)
  const simulationIndexRef = useRef(0)
  const planRef = useRef(plan)

  useEffect(() => {
    planRef.current = plan
  }, [plan])

  const submitPlan = async (event) => {
    event.preventDefault()
    setPlanStatus('loading')
    setConfirmationMessage('')
    setManualMode(false)

    const body = {
      text: requestText,
    }

    if (position) {
      body.origin = {
        latitude: position[0],
        longitude: position[1],
      }
    }

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 10000)

    try {
      const response = await fetch('http://localhost:3001/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Planning failed')
      }

      setPlan(data)
      setPlanStatus('ready')
      sessionStorage.setItem('hariat-confirm-key', crypto.randomUUID())
    } catch {
      setPlan(null)
      setPlanStatus('error')
      setManualAddress(requestText)
      setManualMode(true)
      setConfirmationMessage('AI planning timed out or failed. Enter a destination address manually.')
    } finally {
      window.clearTimeout(timeoutId)
    }
  }

  const submitManualAddress = async (event) => {
    event.preventDefault()
    setPlanStatus('loading')
    setConfirmationMessage('')

    try {
      const geocodeResponse = await fetch('http://localhost:3001/api/maps/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: manualAddress }),
      })
      const destination = await geocodeResponse.json()
      if (!geocodeResponse.ok) throw new Error(destination.error || 'Address geocoding failed')

      let route = null
      if (position) {
        const routeResponse = await fetch('http://localhost:3001/api/maps/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            coordinates: [
              [position[1], position[0]],
              [destination.longitude, destination.latitude],
            ],
            profile: 'driving-car',
          }),
        })
        const routeData = await routeResponse.json()
        if (!routeResponse.ok) throw new Error(routeData.error || 'Route calculation failed')
        route = {
          distanceMeters: routeData.distanceMeters,
          durationSeconds: routeData.durationSeconds,
          geometry: routeData.geometry,
          source: routeData.source,
          timestamp: new Date().toISOString(),
        }
      }

      const timestamp = new Date().toISOString()
      setPlan({
        type: 'plan',
        destination: {
          name: destination.name,
          coordinates: {
            latitude: destination.latitude,
            longitude: destination.longitude,
          },
          source: destination.source,
          timestamp,
        },
        route,
      })
      setPlanStatus('ready')
      setManualMode(false)
      sessionStorage.setItem('hariat-confirm-key', crypto.randomUUID())
    } catch (error) {
      setPlanStatus('error')
      setConfirmationMessage(error instanceof Error ? error.message : 'Manual planning failed')
    }
  }

  const loadHistory = async () => {
    try {
      const response = await fetch('http://localhost:3001/api/trips')
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load trip history')
      setHistory(data.trips)
    } catch (error) {
      setConfirmationMessage(error instanceof Error ? error.message : 'Could not load trip history')
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadHistory()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const confirmPlan = async () => {
    if (!plan) return

    setConfirming(true)
    setConfirmationMessage('')
    const idempotencyKey = sessionStorage.getItem('hariat-confirm-key') || crypto.randomUUID()
    sessionStorage.setItem('hariat-confirm-key', idempotencyKey)

    try {
      const response = await fetch('http://localhost:3001/api/trips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          requestText: requestText,
          destination: {
            name: plan.destination.name,
            latitude: plan.destination.coordinates.latitude,
            longitude: plan.destination.coordinates.longitude,
          },
          route: plan.route ? {
            distanceMeters: plan.route.distanceMeters,
            durationSeconds: plan.route.durationSeconds,
          } : null,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not save trip')
      setConfirmationMessage(data.idempotentReplay ? 'Trip already saved.' : 'Trip saved.')
      await loadHistory()
    } catch (error) {
      setConfirmationMessage(error instanceof Error ? error.message : 'Could not save trip')
    } finally {
      setConfirming(false)
    }
  }

  const deleteTrip = async (id) => {
    try {
      const response = await fetch(`http://localhost:3001/api/trips/${id}`, { method: 'DELETE' })
      if (!response.ok) throw new Error('Could not delete trip')
      await loadHistory()
    } catch (error) {
      setConfirmationMessage(error instanceof Error ? error.message : 'Could not delete trip')
    }
  }

  const recalculateRoute = async (fromPosition) => {
    const currentPlan = planRef.current
    if (!currentPlan?.destination || recalculatingRef.current) return

    recalculatingRef.current = true
    setOffRouteStatus('Off-route confirmed; recalculating...')

    try {
      const response = await fetch('http://localhost:3001/api/maps/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coordinates: [
            [fromPosition[1], fromPosition[0]],
            [
              currentPlan.destination.coordinates.longitude,
              currentPlan.destination.coordinates.latitude,
            ],
          ],
          profile: 'driving-car',
        }),
      })
      const route = await response.json()
      if (!response.ok) throw new Error(route.error || 'Route recalculation failed')

      const updatedPlan = {
        ...currentPlan,
        route: {
          distanceMeters: route.distanceMeters,
          durationSeconds: route.durationSeconds,
          geometry: route.geometry,
          source: route.source,
          timestamp: new Date().toISOString(),
        },
      }
      planRef.current = updatedPlan
      setPlan(updatedPlan)
      setOffRouteStatus('Route recalculated')
    } catch (error) {
      setOffRouteStatus(error instanceof Error ? error.message : 'Route recalculation failed')
    } finally {
      recalculatingRef.current = false
    }
  }

  const processLocation = (nextPosition) => {
    setPosition(nextPosition)
    const routeCoordinates = planRef.current?.route?.geometry?.coordinates
    const distance = distanceFromRouteMeters(nextPosition, routeCoordinates)
    if (distance === null) {
      setOffRouteStatus('Waiting for route')
      offRouteCountRef.current = 0
      return
    }

    if (distance > 50) {
      offRouteCountRef.current += 1
      setOffRouteStatus(`Off route (${offRouteCountRef.current}/3 readings)`)
      if (offRouteCountRef.current >= 3) {
        offRouteCountRef.current = 0
        void recalculateRoute(nextPosition)
      }
    } else {
      offRouteCountRef.current = 0
      setOffRouteStatus(`On route (${Math.round(distance)} m from line)`)
    }
  }

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('unavailable')
      setStatusMessage('Location services are unavailable in this browser.')
      return
    }

    setLocationStatus('requesting')
    setStatusMessage('Waiting for browser location permission...')

    const handleLocationError = (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          setLocationStatus('denied')
          setStatusMessage('Location permission denied. The map is using a fallback view.')
          return
        }

        setLocationStatus('unavailable')
        setStatusMessage('Current location could not be acquired.')
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        processLocation([coords.latitude, coords.longitude])
        setLocationStatus('granted')
        setStatusMessage('Current location acquired.')
      },
      handleLocationError,
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    )

    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current)
    watchIdRef.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        processLocation([coords.latitude, coords.longitude])
        setLocationStatus('granted')
        setStatusMessage('Live location updates active.')
      },
      handleLocationError,
      { enableHighAccuracy: false, maximumAge: 5000, timeout: 10000 },
    )
  }

  useEffect(() => () => {
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current)
  }, [])

  const moveSimulated = () => {
    const routeCoordinates = planRef.current?.route?.geometry?.coordinates
    if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) return

    setIsSimulated(true)
    const step = Math.max(1, Math.floor(routeCoordinates.length / 20))
    simulationIndexRef.current = (simulationIndexRef.current + step) % routeCoordinates.length
    const [longitude, latitude] = routeCoordinates[simulationIndexRef.current]
    processLocation([latitude, longitude])
  }

  const simulateOffRoute = () => {
    const routeCoordinates = planRef.current?.route?.geometry?.coordinates
    if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) return

    setIsSimulated(true)
    const [longitude, latitude] = routeCoordinates[Math.floor(routeCoordinates.length / 2)]
    const offRoutePoint = [latitude + 0.006, longitude + 0.008]
    for (let reading = 0; reading < 3; reading += 1) {
      processLocation(offRoutePoint)
    }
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
        {plan?.route && <span>Off-route status: {offRouteStatus}</span>}
      </section>

      {plan?.route && (
        <section className="demo-controls" aria-label="Movement simulation">
          <strong>Demo movement</strong>
          <button type="button" onClick={moveSimulated}>Move simulated position along route</button>
          <button type="button" onClick={simulateOffRoute}>Simulate 3 off-route readings</button>
          {isSimulated && <span>Simulated position — not GPS</span>}
        </section>
      )}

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

      {manualMode && (
        <form className="plan-form" onSubmit={submitManualAddress}>
          <label htmlFor="manual-address">Manual destination address</label>
          <div className="plan-form-row">
            <input
              id="manual-address"
              value={manualAddress}
              onChange={(event) => setManualAddress(event.target.value)}
            />
            <button type="submit" disabled={planStatus === 'loading'}>Plan address</button>
          </div>
        </form>
      )}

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
          {plan.feasibility && (
            <section className="constraint-result" aria-live="polite">
              <h3>{plan.feasibility.feasible ? 'Deadline feasible' : 'Deadline infeasible'}</h3>
              {plan.feasibility.feasible ? (
                <p>
                  {Math.max(0, plan.feasibility.minutesSpare ?? 0)} spare minutes.
                </p>
              ) : (
                <p>{plan.feasibility.minutesOver} minutes over the deadline.</p>
              )}
              <dl>
                <dt>Route driving</dt>
                <dd>{plan.route ? Math.ceil(plan.route.durationSeconds / 60) : 'Unavailable'} min</dd>
                <dt>Stop time</dt>
                <dd>
                  {plan.feasibility.stopDetails
                    ?.reduce((total, stop) => total + stop.minutes, 0) ?? 0} min
                </dd>
                <dt>Buffer</dt>
                <dd>5 min</dd>
                <dt>Total</dt>
                <dd>{plan.feasibility.totalMinutes} min</dd>
              </dl>
              {plan.feasibility.alternatives?.length > 0 && (
                <p>Suggested first drop: {plan.feasibility.alternatives[0]}</p>
              )}
              {plan.constraints?.stops?.length > 0 && (
                <p>
                  Stops: {plan.constraints.stops.map((stop) => `${stop.type} (${stop.priority})`).join(', ')}.
                  {' '}Nearby places: <strong>Simulated</strong> in mock/demo mode.
                </p>
              )}
            </section>
          )}
          <button type="button" onClick={confirmPlan} disabled={confirming}>
            {confirming ? 'Saving...' : 'Confirm'}
          </button>
          {confirmationMessage && <p>{confirmationMessage}</p>}
        </section>
      )}

      <section className="history-panel">
        <h2>Trip history</h2>
        {history.length === 0 ? (
          <p>No saved trips.</p>
        ) : (
          <ul>
            {history.map((trip) => (
              <li key={trip.id}>
                <div>
                  <strong>{trip.request_text}</strong>
                  <span>{trip.stops?.map((stop) => stop.place_name).join(' → ')}</span>
                </div>
                <button type="button" onClick={() => deleteTrip(trip.id)}>Delete</button>
              </li>
            ))}
          </ul>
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
        <div className="map-source">
          OpenStreetMap tiles · {isSimulated ? 'Simulated position' : position ? 'Browser location' : 'Fallback map'} · just now
        </div>
      </section>
    </main>
  )
}

export default App
