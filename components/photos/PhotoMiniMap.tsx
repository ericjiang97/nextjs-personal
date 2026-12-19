'use client'

import React, { useEffect, useRef } from 'react'
import 'leaflet/dist/leaflet.css'

interface PhotoMiniMapProps {
  lat: number
  lng: number
  label?: string
}

const TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OSM</a>'

export default function PhotoMiniMap({ lat, lng, label }: PhotoMiniMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    let cancelled = false
    let cleanup: (() => void) | undefined

    void import('leaflet').then((mod) => {
      if (cancelled || !containerRef.current) return
      const L = mod.default ?? mod

      const map = L.map(containerRef.current, {
        center: [lat, lng],
        zoom: 12,
        zoomControl: false,
        dragging: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
        keyboard: false,
        touchZoom: false,
        attributionControl: true,
      })

      map.attributionControl.setPrefix(false)

      L.tileLayer(TILE_URL, {
        attribution: TILE_ATTRIBUTION,
        maxZoom: 16,
      }).addTo(map)

      // Show a soft ~800 m radius ring to reflect 2-decimal (~1.1 km) privacy rounding.
      L.circle([lat, lng], {
        radius: 800,
        color: '#38bdf8',
        weight: 1.25,
        opacity: 0.75,
        fillColor: '#38bdf8',
        fillOpacity: 0.2,
        interactive: false,
      }).addTo(map)

      L.circleMarker([lat, lng], {
        radius: 3.5,
        color: '#ffffff',
        weight: 1.5,
        fillColor: '#38bdf8',
        fillOpacity: 1,
        interactive: false,
      }).addTo(map)

      const frame = requestAnimationFrame(() => {
        if (!cancelled) map.invalidateSize({ animate: false })
      })

      cleanup = () => {
        cancelAnimationFrame(frame)
        map.remove()
      }
    })

    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [lat, lng])

  return (
    <div
      className="xplore-map-dark photowall-minimap relative mt-[10px] h-[132px] w-full overflow-hidden rounded-[12px] border border-white/15 bg-neutral-950"
      aria-label={
        label
          ? `Approximate map preview near ${label}`
          : 'Approximate map preview'
      }
      role="region"
    >
      <div ref={containerRef} className="h-full w-full" />
    </div>
  )
}
