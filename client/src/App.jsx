import { useEffect, useRef, useState } from 'react'
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import { countVisitedStops, distanceFromRouteMeters } from './routeDistance.js'
import 'leaflet/dist/leaflet.css'
import './App.css'

const DEFAULT_CENTER = [47.5605, -52.7126]

function requestsFeasibility(text) {
  return /\b(deadline|by|before|within|arrive)\b/i.test(text) ||
    /\bin\s+\d+\s*(?:minutes?|mins?|hours?|hrs?)\b/i.test(text) ||
    /\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(text) ||
    /\b(gas|pharmacy|coffee|stop|stops)\b/i.test(text)
}

function describePlanError(error) {
  if (error?.name === 'AbortError') {
    return 'Planning took too long. Try again, or enter an address below.'
  }
  if (error instanceof TypeError) {
    return 'The server could not be reached. Check that it is running.'
  }
  return error instanceof Error ? error.message : 'Planning failed. Enter an address below.'
}

function PlaceOptions({ places, onChoose, disabled }) {
  return (
    <ul className="place-options">
      {places.map((place) => (
        <li key={place.providerPlaceId ?? place.name}>
          <button type="button" onClick={() => onChoose(place)} disabled={disabled}>{place.name}</button>
        </li>
      ))}
    </ul>
  )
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
  const [requestText, setRequestText] = useState('')
  const [plan, setPlan] = useState(null)
  const [planStatus, setPlanStatus] = useState('idle')
  const [confirmationMessage, setConfirmationMessage] = useState('')
  const [history, setHistory] = useState([])
  const [confirming, setConfirming] = useState(false)
  const [manualMode, setManualMode] = useState(false)
  const [manualAddress, setManualAddress] = useState('')
  const [manualOptions, setManualOptions] = useState([])
  const [offRouteStatus, setOffRouteStatus] = useState('Waiting for route')
  const [isSimulated, setIsSimulated] = useState(false)
  const [statusMessage, setStatusMessage] = useState(
    'Choose whether to share your location.',
  )
  const watchIdRef = useRef(null)
  const offRouteCountRef = useRef(0)
  const recalculatingRef = useRef(false)
  const simulationIndexRef = useRef(0)
  const visitedStopsRef = useRef(0)
  const lastOnRouteRef = useRef(null)
  const planRef = useRef(plan)

  useEffect(() => {
    planRef.current = plan
  }, [plan])

  const resetProgress = () => {
    visitedStopsRef.current = 0
    lastOnRouteRef.current = null
    simulationIndexRef.current = 0
  }

  const requestPlan = async (text, destination) => {
    setPlanStatus('loading')
    setConfirmationMessage('')
    setManualMode(false)
    setManualOptions([])

    const body = { text }
    if (destination) {
      const { name, latitude, longitude, source } = destination
      body.destination = { name, latitude, longitude, source }
    }

    if (position) {
      body.origin = {
        latitude: position[0],
        longitude: position[1],
      }
    }

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 12000)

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

      resetProgress()
      setPlan({ ...data, requestText: text })
      setPlanStatus('ready')
      sessionStorage.setItem('hariat-confirm-key', crypto.randomUUID())
    } catch (error) {
      setPlan(null)
      setPlanStatus('error')
      setManualAddress(text)
      setManualMode(true)
      setConfirmationMessage(describePlanError(error))
    } finally {
      window.clearTimeout(timeoutId)
    }
  }

  const submitPlan = (event) => {
    event.preventDefault()
    void requestPlan(requestText)
  }

  const submitManualAddress = async (event) => {
    event.preventDefault()
    setPlanStatus('loading')
    setConfirmationMessage('')
    setManualOptions([])

    try {
      const geocodeResponse = await fetch('http://localhost:3001/api/maps/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: manualAddress }),
      })
      const destination = await geocodeResponse.json()
      if (!geocodeResponse.ok) {
        setManualOptions(destination.candidates ?? [])
        throw new Error(destination.message || destination.error || 'Address geocoding failed')
      }
      await planToPlace(destination)
    } catch (error) {
      setPlanStatus('error')
      setConfirmationMessage(error instanceof Error ? error.message : 'Manual planning failed')
    }
  }

  const planToPlace = async (destination) => {
    setPlanStatus('loading')
    setConfirmationMessage('')
    setManualOptions([])

    try {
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
      resetProgress()
      setPlan({
        type: 'plan',
        requestText: `Go to ${destination.name}`,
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
          requestText: plan.requestText,
          destination: {
            name: plan.destination.name,
            latitude: plan.destination.coordinates.latitude,
            longitude: plan.destination.coordinates.longitude,
            source: plan.destination.source,
          },
          stops: (plan.stops ?? []).map(({ name, source }) => ({ name, source })),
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
            ...(currentPlan.stops ?? [])
              .slice(visitedStopsRef.current)
              .map(({ coordinates }) => [coordinates.longitude, coordinates.latitude]),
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
      visitedStopsRef.current = countVisitedStops(
        planRef.current.stops ?? [],
        visitedStopsRef.current,
        lastOnRouteRef.current,
        nextPosition,
      )
      lastOnRouteRef.current = nextPosition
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
      {manualOptions.length > 0 && (
        <PlaceOptions places={manualOptions} onChoose={planToPlace} disabled={planStatus === 'loading'} />
      )}

      {plan?.type === 'question' && (
        <section className="plan-result" aria-live="polite">
          <h2>Clarification needed</h2>
          <p>{plan.question}</p>
          {plan.options?.length > 0 && (
            <PlaceOptions
              places={plan.options}
              onChoose={(place) => requestPlan(plan.requestText, place)}
              disabled={planStatus === 'loading'}
            />
          )}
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
          {plan.stops?.length > 0 && (
            <>
              <h3>Stops</h3>
              <ol>
                {plan.stops.map((stop, index) => (
                  <li key={index}>
                    <strong>{stop.name}</strong> ({stop.type}, {stop.priority}) · {stop.source}
                  </li>
                ))}
              </ol>
              {plan.stopOrder?.reason && <p>{plan.stopOrder.reason}</p>}
            </>
          )}
          {plan.stopsUnresolvedReason && (
            <p>
              {plan.stopsUnresolvedReason} The route shown goes straight to the destination,
              and any time check is a lower-bound estimate.
            </p>
          )}
          {plan.feasibility && (
            <section className="constraint-result" aria-live="polite">
              {plan.feasibility.status === 'DEFINITIVELY_INFEASIBLE' && (
                <>
                  <h3>Definitively infeasible</h3>
                  <p>{plan.feasibility.explanation}</p>
                  <p>{Math.ceil(plan.feasibility.minutesOver)} minutes over the deadline for the mandatory lower bound.</p>
                </>
              )}
              {plan.feasibility.status === 'REQUESTED_ITINERARY_EXCEEDS_LOWER_BOUND' && (
                <>
                  <h3>Requested itinerary exceeds lower bound; preferred stops could be dropped</h3>
                  <p>{plan.feasibility.explanation}</p>
                  <p>{plan.feasibility.alternatives?.join('. ')}</p>
                  <p>All-stop lower-bound duration: {plan.feasibility.allStopTotal} min.</p>
                  <p>Available time: {plan.feasibility.availableMinutes} min.</p>
                  <p>Minutes over: {Math.ceil(plan.feasibility.minutesOver)} min.</p>
                  <p>Adjusted lower-bound total: {plan.feasibility.adjustedLowerBoundTotal} min; feasibility is not confirmed.</p>
                </>
              )}
              {plan.feasibility.status === 'FEASIBILITY_UNCONFIRMED' && (
                <>
                  <h3>Feasibility unconfirmed</h3>
                  <p>{plan.feasibility.explanation}</p>
                  <p>All-stop lower bound: {Math.ceil(plan.feasibility.allStopTotal)} min; remaining available: {Math.floor(plan.feasibility.remainingMinutes)} min.</p>
                </>
              )}
              {!plan.feasibility.status && (
                <>
                  <h3>{plan.feasibility.feasible ? 'Deadline feasible' : 'Deadline infeasible'}</h3>
                  <p>{plan.feasibility.feasible
                    ? `${Math.max(0, plan.feasibility.minutesSpare ?? 0)} spare minutes.`
                    : `${plan.feasibility.minutesOver} minutes over the deadline.`}</p>
                  {plan.feasibility.dropSuggestion && <p>{plan.feasibility.dropSuggestion.message}</p>}
                  {plan.feasibility.alternatives?.length > 0 && (
                    <p>{plan.feasibility.alternatives.join('. ')}.</p>
                  )}
                </>
              )}
              {plan.constraints?.stops?.length > 0 && !plan.stops?.length && (
                <p>
                  Requested stops: {plan.constraints.stops.map((stop) => `${stop.type} (${stop.priority})`).join(', ')}.
                </p>
              )}
            </section>
          )}
          {((plan.feasibilityUnavailable && requestsFeasibility(plan.requestText)) ||
            plan.unknownStops?.length > 0 ||
            plan.constraintNote) && (
            <section className="constraint-result" aria-live="polite">
              <h3>Constraint check unavailable</h3>
              {plan.constraintNote && <p>{plan.constraintNote}</p>}
              {plan.feasibilityUnavailable && requestsFeasibility(plan.requestText) &&
                <p>Feasibility could not be calculated from available inputs.</p>}
              {plan.unknownStops?.length > 0 && (
                <p>Unknown stop types with no duration: {plan.unknownStops.join(', ')}.</p>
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
                  <span>{trip.stops
                    ?.map((stop) => (stop.source ? `${stop.place_name} (${stop.source})` : stop.place_name))
                    .join(' → ')}</span>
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
          {plan?.stops?.map((stop, index) => (
            <CircleMarker
              key={index}
              center={[stop.coordinates.latitude, stop.coordinates.longitude]}
              radius={8}
              pathOptions={{ color: '#ea580c', fillOpacity: 0.9 }}
            >
              <Tooltip permanent direction="top" offset={[0, -8]}>
                {index + 1}. {stop.name}
              </Tooltip>
            </CircleMarker>
          ))}
          {plan?.route?.geometry?.coordinates && (
            <Polyline
              positions={plan.route.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude])}
              pathOptions={{ color: '#2563eb', weight: 5 }}
            />
          )}
        </MapContainer>
        <div className="map-source">
          OpenStreetMap tiles · {isSimulated ? 'Simulated position' : position ? 'Browser location' : 'Fallback map'}
          {plan?.route && ` · Route: ${plan.route.source}`}
          {plan?.stops?.length > 0 && ` · Stops: ${plan.stops[0].source}`} · just now
        </div>
      </section>
    </main>
  )
}

export default App
