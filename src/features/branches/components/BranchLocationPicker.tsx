import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import './branch-location-picker.css'

type Point = { lat: number; lng: number }
type MapClick = { latLng?: { lat(): number; lng(): number } | null }
type GeocoderResult = {
  formatted_address: string
  address_components?: { long_name: string; short_name: string; types: string[] }[]
  geometry: { location: { lat(): number; lng(): number } }
}
export type MapAddressParts = { locality: string; city: string; state: string; postcode: string; country: string }
function addressParts(result: GeocoderResult): MapAddressParts {
  const get = (...types: string[]) => types.map(type =>
    result.address_components?.find(part => part.types.includes(type))?.long_name,
  ).find(Boolean) ?? ''
  return {
    locality: get('sublocality_level_1', 'sublocality', 'neighborhood', 'locality'),
    city: get('locality', 'postal_town', 'administrative_area_level_2'),
    state: get('administrative_area_level_1'),
    postcode: get('postal_code'),
    country: result.address_components?.find(part => part.types.includes('country'))?.short_name ?? '',
  }
}
type Listener = { remove(): void }
type MapInstance = {
  addListener(name: string, callback: (event?: MapClick) => void): Listener
  panTo(point: Point): void
  setZoom(zoom: number): void
}
type MarkerInstance = {
  addListener(name: string, callback: () => void): Listener
  getPosition(): { lat(): number; lng(): number } | null
  setPosition(point: Point): void
}
type CircleInstance = {
  setCenter(point: Point): void
  setRadius(radius: number): void
}
type GeocoderInstance = {
  geocode(
    request: { address?: string; location?: Point },
    callback: (results: GeocoderResult[] | null, status: string) => void,
  ): void
}
type MapsLibrary = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => MapInstance
  Circle: new (options: Record<string, unknown>) => CircleInstance
}
type MarkerLibrary = { Marker: new (options: Record<string, unknown>) => MarkerInstance }
type GeocodingLibrary = { Geocoder: new () => GeocoderInstance }
type MapsRuntime = {
  maps: {
    importLibrary(name: string): Promise<unknown>
    event: { clearInstanceListeners(target: object): void }
  }
}

type MapsWindow = Window & {
  google?: MapsRuntime
  gm_authFailure?: () => void
  __zippyAdminMapsLoaded?: () => void
}

let mapsScript: Promise<void> | null = null
const mapsScriptTimeoutMs = 15000
const mapsLoadedCallback = '__zippyAdminMapsLoaded'

function getSafeFailureReason(error: unknown, key: string) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unknown error'
  return message
    .replaceAll(key, '[redacted]')
    .replaceAll(encodeURIComponent(key), '[redacted]')
    .replace(/https?:\/\/maps\.googleapis\.com\/[^\s]*/gi, '[Google Maps URL redacted]')
    .trim() || 'Unknown error'
}

function logMapsFailure(stage: string, reason: string) {
  console.error(`[Admin Branch Map] ${stage}: ${reason}`)
}

function loadGoogleMaps(key: string) {
  const current = (window as MapsWindow).google
  if (current?.maps) return Promise.resolve()
  if (mapsScript) return mapsScript
  mapsScript = new Promise<void>((resolve, reject) => {
    const mapsWindow = window as MapsWindow
    const script = document.createElement('script')
    const params = new URLSearchParams({ key, v: 'weekly', loading: 'async', callback: mapsLoadedCallback })
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`
    script.async = true
    script.dataset['branchMaps'] = 'true'
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      delete mapsWindow[mapsLoadedCallback]
      if (error) {
        mapsScript = null
        script.remove()
        reject(error)
      } else {
        resolve()
      }
    }
    const timeout = window.setTimeout(() => {
      finish(new Error(`Google Maps API callback timed out after ${mapsScriptTimeoutMs} ms.`))
    }, mapsScriptTimeoutMs)
    mapsWindow[mapsLoadedCallback] = () => {
      if (!mapsWindow.google?.maps) {
        finish(new Error('Google Maps callback ran but window.google.maps was not created.'))
        return
      }
      finish()
    }
    script.onerror = () => {
      // Do not log the event: its target contains the API key in the script URL.
      finish(new Error('Google Maps script failed to load.'))
    }
    document.head.append(script)
  })
  return mapsScript
}

const defaultCenter: Point = { lat: 12.9716, lng: 77.5946 }

export function BranchLocationPicker({
  latitude,
  longitude,
  address,
  serviceRadiusKm,
  onCoordinatesChange,
  onAddressChange,
  onServiceRadiusChange,
  onAddressPartsChange,
  customerAddress = false,
}: {
  latitude?: number | undefined
  longitude?: number | undefined
  address: string
  serviceRadiusKm: number
  onCoordinatesChange: (latitude: number, longitude: number) => void
  onAddressChange: (address: string) => void
  onServiceRadiusChange?: (radiusKm: number) => void
  onAddressPartsChange?: (parts: MapAddressParts) => void
  customerAddress?: boolean
}) {
  const mapElement = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapInstance | null>(null)
  const markerRef = useRef<MarkerInstance | null>(null)
  const circleRef = useRef<CircleInstance | null>(null)
  const geocoderRef = useRef<GeocoderInstance | null>(null)
  const listenersRef = useRef<Listener[]>([])
  const locationHandler = useRef(onCoordinatesChange)
  const addressHandler = useRef(onAddressChange)
  const partsHandler = useRef(onAddressPartsChange)
  const radiusRef = useRef(serviceRadiusKm)
  const requestId = useRef(0)
  const [search, setSearch] = useState(address)
  const [mapStatus, setMapStatus] = useState<'loading' | 'ready' | 'missing-key' | 'error'>(
    'loading',
  )
  const [searching, setSearching] = useState(false)
  const [feedback, setFeedback] = useState('')
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? ''
  const hasLocation = Number.isFinite(latitude) && Number.isFinite(longitude)

  useEffect(() => {
    locationHandler.current = onCoordinatesChange
    addressHandler.current = onAddressChange
    partsHandler.current = onAddressPartsChange
    radiusRef.current = serviceRadiusKm
  }, [onAddressChange, onAddressPartsChange, onCoordinatesChange, serviceRadiusKm])

  useEffect(() => {
    if (!address) return
    setSearch(address)
  }, [address])

  useEffect(() => {
    let cancelled = false
    if (!apiKey) {
      logMapsFailure('Configuration failed', 'VITE_GOOGLE_MAPS_API_KEY is missing.')
      setMapStatus('missing-key')
      return
    }
    setMapStatus('loading')
    const mapsWindow = window as MapsWindow
    const previousAuthFailure = mapsWindow.gm_authFailure
    let authenticationFailed = false
    const authFailureHandler = () => {
      authenticationFailed = true
      logMapsFailure(
        'Authentication failed',
        'Google Maps rejected this page’s authentication. Check the Google Maps error code in the console for the specific cause; API key omitted.',
      )
      if (!cancelled) setMapStatus('error')
      previousAuthFailure?.()
    }
    mapsWindow.gm_authFailure = authFailureHandler

    void loadGoogleMaps(apiKey)
      .then(async () => {
        if (cancelled || authenticationFailed || !mapElement.current) return
        const maps = mapsWindow.google?.maps
        if (!maps) throw new Error('window.google.maps is unavailable after script load.')
        const [mapsValue, markerValue, geocodingValue] = await Promise.all([
          maps.importLibrary('maps'),
          maps.importLibrary('marker'),
          maps.importLibrary('geocoding'),
        ])
        const mapLibrary = mapsValue as MapsLibrary
        const markerLibrary = markerValue as MarkerLibrary
        const geocodingLibrary = geocodingValue as GeocodingLibrary
        if (cancelled || authenticationFailed || !mapElement.current) return
        const point =
          hasLocation && Number.isFinite(latitude) && Number.isFinite(longitude)
            ? { lat: latitude!, lng: longitude! }
            : defaultCenter
        const map = new mapLibrary.Map(mapElement.current, {
          center: point,
          zoom: hasLocation ? 15 : 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          clickableIcons: false,
          gestureHandling: 'cooperative',
          backgroundColor: '#eef4f8',
          styles: [
            { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
            { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
          ],
        })
        const marker = new markerLibrary.Marker({
          map,
          position: point,
          draggable: true,
          title: customerAddress ? 'Customer address' : 'Branch service location',
          animation: null,
        })
        const circle = new mapLibrary.Circle({
          map,
          center: point,
          radius: radiusRef.current * 1000,
          strokeColor: '#0084b8',
          strokeOpacity: 0.82,
          strokeWeight: 2,
          fillColor: '#1599c7',
          fillOpacity: 0.12,
          clickable: false,
          visible: !customerAddress,
        })
        const geocoder = new geocodingLibrary.Geocoder()
        mapRef.current = map
        markerRef.current = marker
        circleRef.current = circle
        geocoderRef.current = geocoder

        listenersRef.current = [
          map.addListener('click', (event) => {
            const selected = event?.latLng
            if (selected) selectPoint({ lat: selected.lat(), lng: selected.lng() })
          }),
          marker.addListener('dragend', () => {
            const selected = marker.getPosition()
            if (selected) selectPoint({ lat: selected.lat(), lng: selected.lng() })
          }),
        ]
        setMapStatus('ready')
      })
      .catch((error: unknown) => {
        logMapsFailure('Load or initialization failed', getSafeFailureReason(error, apiKey))
        if (!cancelled) setMapStatus('error')
      })
    return () => {
      cancelled = true
      requestId.current += 1
      if (mapsWindow.gm_authFailure === authFailureHandler) {
        if (previousAuthFailure) mapsWindow.gm_authFailure = previousAuthFailure
        else delete mapsWindow.gm_authFailure
      }
      listenersRef.current.forEach((listener) => listener.remove())
      listenersRef.current = []
      const maps = (window as MapsWindow).google?.maps
      if (maps) {
        if (mapRef.current) maps.event.clearInstanceListeners(mapRef.current)
        if (markerRef.current) maps.event.clearInstanceListeners(markerRef.current)
      }
      markerRef.current = null
      circleRef.current = null
      mapRef.current = null
      geocoderRef.current = null
    }
    // The map is created once; coordinate and radius updates are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey])

  useEffect(() => {
    if (!hasLocation || !mapRef.current || !markerRef.current || !circleRef.current) return
    const point = { lat: latitude!, lng: longitude! }
    markerRef.current.setPosition(point)
    circleRef.current.setCenter(point)
  }, [latitude, longitude, hasLocation])

  useEffect(() => {
    circleRef.current?.setRadius(serviceRadiusKm * 1000)
  }, [serviceRadiusKm])

  function selectPoint(point: Point, resolvedAddress?: GeocoderResult) {
    const currentRequest = ++requestId.current
    mapRef.current?.panTo(point)
    mapRef.current?.setZoom(15)
    markerRef.current?.setPosition(point)
    circleRef.current?.setCenter(point)
    locationHandler.current(point.lat, point.lng)
    if (resolvedAddress) {
      setSearch(resolvedAddress.formatted_address)
      addressHandler.current(resolvedAddress.formatted_address)
      partsHandler.current?.(addressParts(resolvedAddress))
      setFeedback('')
      return
    }
    const geocoder = geocoderRef.current
    if (!geocoder) return
    geocoder.geocode({ location: point }, (results, status) => {
      if (currentRequest !== requestId.current) return
      const result = status === 'OK' ? results?.[0] : undefined
      const formatted = result?.formatted_address
      if (formatted) {
        setSearch(formatted)
        addressHandler.current(formatted)
        if (result) partsHandler.current?.(addressParts(result))
        setFeedback('Address updated from the pin location.')
      } else {
        setFeedback('Address lookup failed. You can enter the address manually.')
      }
    })
  }

  function searchLocation() {
    const text = search.trim()
    const geocoder = geocoderRef.current
    if (!text || !geocoder || searching) return
    setSearching(true)
    setFeedback('')
    const currentRequest = ++requestId.current
    geocoder.geocode({ address: text }, (results, status) => {
      setSearching(false)
      if (currentRequest !== requestId.current) return
      const result = status === 'OK' ? results?.[0] : null
      if (!result) {
        setFeedback('No matching address found. Try a nearby landmark or full address.')
        return
      }
      selectPoint(
        { lat: result.geometry.location.lat(), lng: result.geometry.location.lng() },
        result,
      )
    })
  }

  function centerOnCurrentLocation() {
    if (!navigator.geolocation) {
      setFeedback('This browser does not support location access.')
      return
    }
    setFeedback('Requesting location permission…')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFeedback('')
        selectPoint(
          { lat: position.coords.latitude, lng: position.coords.longitude },
        )
      },
      (error) => {
        setFeedback(
          error.code === 1
            ? 'Location permission was denied. Search for the branch address instead.'
            : 'Could not read your location. Try searching for the branch address.',
        )
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    )
  }

  return (
    <section className="branch-location-picker" aria-label={customerAddress ? 'Customer address map' : 'Branch location and service radius'}>
      <div className="branch-location-heading">
        <div>
          <strong>{customerAddress ? 'Pin customer address' : 'Pin branch location'}</strong>
          <span>Search an address, drag the pin, or select a point on the map.</span>
        </div>
        <button
          className="branch-location-current"
          type="button"
          disabled={mapStatus !== 'ready' || searching}
          onClick={centerOnCurrentLocation}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v2m0 12v2M2 10h2m12 0h2M10 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" /></svg>
          Use my location
        </button>
      </div>
      <div className="branch-location-search" role="search">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.8" cy="8.8" r="5.8" /><path d="m13.2 13.2 4 4" /></svg>
        <input
          aria-label={customerAddress ? 'Search customer address or landmark' : 'Search branch address or landmark'}
          value={search}
          onChange={(event) => {
            requestId.current++
            setSearch(event.target.value)
          }}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'Escape') event.currentTarget.blur()
            if (event.key === 'Enter') {
              event.preventDefault()
              searchLocation()
            }
          }}
          placeholder="Search address or nearby landmark"
          disabled={mapStatus !== 'ready' || searching}
          maxLength={180}
        />
        <button type="button" onClick={searchLocation} disabled={mapStatus !== 'ready' || searching || !search.trim()}>
          {searching ? 'Searching…' : 'Search'}
        </button>
      </div>
      <div className={`branch-map-frame ${mapStatus === 'ready' ? 'is-ready' : ''}`}>
        <div ref={mapElement} className="branch-map-canvas" aria-label="Google map with draggable pin" />
        {mapStatus !== 'ready' && (
          <div className="branch-map-state" role={mapStatus === 'error' ? 'alert' : 'status'}>
            {mapStatus === 'loading' ? (
              <><span className="branch-map-spinner" /><strong>Loading map</strong></>
            ) : mapStatus === 'missing-key' ? (
              <><strong>Map key not configured</strong><span>Add a web-restricted VITE_GOOGLE_MAPS_API_KEY to the Admin Panel environment.</span></>
            ) : (
              <><strong>Map couldn’t load</strong><span>Check the web key restrictions and Maps JavaScript / Geocoding API access.</span></>
            )}
          </div>
        )}
      </div>
      <div className="branch-location-bottom">
        <div className="branch-location-coordinates" aria-live="polite">
          <span className={`branch-location-dot ${hasLocation ? 'is-set' : ''}`} />
          <span>
            {hasLocation
              ? `${latitude!.toFixed(5)}, ${longitude!.toFixed(5)}`
              : 'Choose a map point to set coordinates'}
          </span>
        </div>
        {!customerAddress && <label className="branch-radius-control">
          <span><strong>Service radius</strong><b>{serviceRadiusKm} km</b></span>
          <input
            type="range"
            min={1}
            max={50}
            step={1}
            value={serviceRadiusKm}
            aria-label="Branch service radius in kilometers"
            onChange={(event) => onServiceRadiusChange?.(Number(event.target.value))}
          />
          <small>Customers within this distance can select the branch.</small>
        </label>}
      </div>
      {feedback && <p className="branch-location-feedback" role="status">{feedback}</p>}
    </section>
  )
}
