import { useEffect, useState } from 'react'

const MIN_CHARACTERS = 3
const DEBOUNCE_MS = 300

// `query` is what suggestions are looked up for. It is cleared once an address is
// submitted or chosen, so a late response cannot reopen the dropdown.
function AddressForm({ onSubmit, onChoose, disabled }) {
  const [address, setAddress] = useState('')
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])

  const close = () => {
    setQuery('')
    setSuggestions([])
  }

  useEffect(() => {
    if (query.length < MIN_CHARACTERS) return undefined

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `http://localhost:3001/api/maps/autocomplete?text=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        )
        const data = response.ok ? await response.json() : { suggestions: [] }
        if (!controller.signal.aborted) setSuggestions(data.suggestions)
      } catch {
        // Suggestions are optional: the address can still be submitted as typed.
        if (!controller.signal.aborted) setSuggestions([])
      }
    }, DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  const change = (value) => {
    const text = value.trim()
    setAddress(value)
    setQuery(text)
    if (text.length < MIN_CHARACTERS) setSuggestions([])
  }

  return (
    <form
      className="plan-form"
      onSubmit={(event) => {
        event.preventDefault()
        close()
        onSubmit(address)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close()
      }}
    >
      <label htmlFor="manual-address">Destination address</label>
      <div className="plan-form-row">
        <div className="address-field">
          <input
            id="manual-address"
            value={address}
            onChange={(event) => change(event.target.value)}
            placeholder="Start typing an address or place"
            autoComplete="off"
          />
          {suggestions.length > 0 && (
            // Keeps focus in the form on click, so the blur handler does not close the list first.
            <ul
              className="address-suggestions"
              aria-label="Address suggestions"
              onMouseDown={(event) => event.preventDefault()}
            >
              {suggestions.map((place) => (
                <li key={place.providerPlaceId ?? place.name}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setAddress(place.name)
                      close()
                      onChoose(place)
                    }}
                  >
                    {place.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="submit" disabled={disabled}>Plan address</button>
      </div>
    </form>
  )
}

export default AddressForm
