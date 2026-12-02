import { useEffect, useMemo, useRef, useState } from 'react'
import { onSnapshot } from 'firebase/firestore'

const EMPTY_LIST = []

const withId = (snapshot) => ({ id: snapshot.id, ...snapshot.data() })

// Shared realtime subscription; `fallback` is the value used when there is no reference or no document
function useSnapshot(reference, fallback, toData) {
  // Ref keeps inline fallbacks (e.g. `{}` or `[]`) from re-subscribing on every render
  const fallbackRef = useRef(fallback)
  fallbackRef.current = fallback

  const [data, setData] = useState(fallback)
  const [loading, setLoading] = useState(Boolean(reference))
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!reference) {
      setData(fallbackRef.current)
      setLoading(false)
      return undefined
    }
    setLoading(true)
    return onSnapshot(reference, (snapshot) => {
      setData(toData(snapshot, fallbackRef.current))
      setError(null)
      setLoading(false)
    }, (nextError) => {
      setError(nextError)
      setLoading(false)
    })
  }, [reference, toData])

  return useMemo(() => ({ data, loading, error }), [data, loading, error])
}

const documentToData = (snapshot, fallback) => (snapshot.exists() ? withId(snapshot) : fallback)
const collectionToData = (snapshot) => snapshot.docs.map(withId)

export function useDocument(reference, initialValue = null) {
  return useSnapshot(reference, initialValue, documentToData)
}

export function useCollection(reference) {
  return useSnapshot(reference, EMPTY_LIST, collectionToData)
}