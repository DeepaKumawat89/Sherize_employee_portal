import { importLibrary, setOptions } from '@googlemaps/js-api-loader'

let geocoderPromise
let loaderConfigured = false

function loadGeocoder() {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
  if (!apiKey) {
    return Promise.reject(new Error('The Google Maps API key is missing from this build. Add VITE_GOOGLE_MAPS_API_KEY to frontend/.env and restart the app.'))
  }

  if (!loaderConfigured) {
    setOptions({ key: apiKey, v: 'weekly' })
    loaderConfigured = true
  }

  if (!geocoderPromise) {
    geocoderPromise = importLibrary('geocoding')
      .then(({ Geocoder }) => {
        if (!Geocoder) throw new Error('Google did not provide its geocoding service. Check the Geocoding API configuration.')
        return new Geocoder()
      })
      .catch((error) => {
        geocoderPromise = null
        throw error
      })
  }

  return geocoderPromise
}

export async function reverseGeocodeCoordinates({ latitude, longitude }) {
  const geocoder = await loadGeocoder()

  return new Promise((resolve, reject) => {
    geocoder.geocode({ location: { lat: latitude, lng: longitude } }, (results, status) => {
      if (status === 'OK' && results?.[0]?.formatted_address) {
        resolve(results[0].formatted_address)
      } else if (status === 'ZERO_RESULTS') {
        reject(new Error('No place name was found for your location. Move to a nearby open area and try again.'))
      } else if (status === 'OVER_QUERY_LIMIT') {
        reject(new Error('The place-name service is busy. Wait a moment and try again.'))
      } else if (status === 'REQUEST_DENIED') {
        reject(new Error('Google rejected the place-name request. Check the API key restrictions and enabled APIs.'))
      } else {
        reject(new Error('Could not identify your location. Try again in a moment.'))
      }
    })
  })
}
