/**
 * The OpenStreetMap view of Drops nearby, loaded as its own chunk (Leaflet
 * stays out of the main bundle). It mirrors the list, which remains the
 * primary way to read the page: each drop is a marker that is a keyboard
 * button named like its list item, and selecting either highlights both.
 * Clicking or long-pressing the map picks a new point; the page offers
 * "Use map centre" for the keyboard.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { useT } from '../../i18n';
import { declutter } from './declutter';
import { DEFAULT_ZOOM, OSM_ATTRIBUTION } from './nearbyConfig';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface MapDrop extends LatLng {
  id: string;
  /** Accessible name of the marker, e.g. "tidewhisk, 120 m north, 12 min left". */
  label: string;
}

export interface NearbyMapProps {
  center: LatLng;
  drops: MapDrop[];
  /** Changes with every newly loaded list: the view refits to the point and its drops. */
  fitKey: number;
  selectedId?: string;
  onSelect: (id: string) => void;
  /** A point picked on the map (click, or long-press on touch screens). */
  onPick: (at: LatLng) => void;
  /** The map's centre after each move, for "Use map centre". */
  onCentre: (at: LatLng) => void;
  /** Tile template, or null for no tiles. */
  tileUrl: string | null;
}

export const CATCH_RADIUS_M = 40;

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
  );

/** Each drop marker is a square keyboard button of this many CSS px. */
const MARKER_SIZE = 32;

const dropIcon = (label: string) =>
  L.divIcon({
    className: 'nearby-marker',
    html: `<span class="nearby-marker__dot" aria-hidden="true"></span><span class="visually-hidden">${escapeHtml(label)}</span>`,
    iconSize: [MARKER_SIZE, MARKER_SIZE],
    iconAnchor: [MARKER_SIZE / 2, MARKER_SIZE / 2]
  });

const HERE_ICON = L.divIcon({ className: 'nearby-here', html: '', iconSize: [18, 18], iconAnchor: [9, 9] });

/** Names the map for assistive technology and follows the point and the list. */
const Behaviour: React.FC<Pick<NearbyMapProps, 'center' | 'drops' | 'fitKey' | 'onPick' | 'onCentre'>> = ({
  center,
  drops,
  fitKey,
  onPick,
  onCentre
}) => {
  const t = useT();
  const map = useMapEvents({
    click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }),
    contextmenu: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }),
    moveend: () => {
      const c = map.getCenter();
      onCentre({ lat: c.lat, lng: c.lng });
    }
  });

  useEffect(() => {
    const el = map.getContainer();
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', t('nearby.mapLabel'));
  }, [map, t]);

  // A new point: go there (a jump instead of a flight when motion is reduced).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const target = L.latLng(center.lat, center.lng);
    const zoom = Math.max(map.getZoom(), DEFAULT_ZOOM - 1);
    if (reducedMotion()) map.setView(target, zoom, { animate: false });
    else map.flyTo(target, zoom, { duration: 0.6 });
  }, [map, center.lat, center.lng]);

  // A new list: show the point and its drops.
  const dropsRef = useRef(drops);
  dropsRef.current = drops;
  useEffect(() => {
    if (!fitKey) return;
    const points = [L.latLng(center.lat, center.lng), ...dropsRef.current.map((d) => L.latLng(d.lat, d.lng))];
    if (points.length < 2) return;
    const bounds = L.latLngBounds(points);
    const options = { padding: L.point(40, 40), maxZoom: 17 };
    if (reducedMotion()) map.fitBounds(bounds, { ...options, animate: false });
    else map.flyToBounds(bounds, { ...options, duration: 0.6 });
    // Only a new list refits; moving the point alone is handled above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey]);

  return null;
};

/** Selected from the list: bring its marker into view. */
const FollowSelection: React.FC<{ selectedId?: string; markers: Map<string, L.Marker> }> = ({
  selectedId,
  markers
}) => {
  const map = useMap();
  useEffect(() => {
    const marker = selectedId ? markers.get(selectedId) : undefined;
    if (!marker) return;
    if (!map.getBounds().pad(-0.1).contains(marker.getLatLng())) {
      map.panTo(marker.getLatLng(), { animate: !reducedMotion() });
    }
  }, [map, markers, selectedId]);
  return null;
};

/**
 * Drops a few metres apart overlap at street zoom, and an overlapped marker
 * leaves less than 24 x 24 px to tap (WCAG 2.2, 2.5.8). At every zoom step,
 * crowded markers are drawn spread just far enough apart that none overlap;
 * the rest stay on their points. Leaflet sets an icon's margins only when it
 * creates the icon, so the offset lives there.
 */
const Declutter: React.FC<{ drops: MapDrop[]; markers: Map<string, L.Marker> }> = ({ drops, markers }) => {
  const map = useMap();
  useEffect(() => {
    const spread = () => {
      const shown = drops.flatMap((drop) => {
        const marker = markers.get(drop.id);
        const el = marker?.getElement();
        return marker && el ? [{ marker, el }] : [];
      });
      const offsets = declutter(
        shown.map(({ marker }) => map.latLngToLayerPoint(marker.getLatLng())),
        MARKER_SIZE
      );
      shown.forEach(({ el }, i) => {
        el.style.marginLeft = `${offsets[i].x - MARKER_SIZE / 2}px`;
        el.style.marginTop = `${offsets[i].y - MARKER_SIZE / 2}px`;
      });
    };
    spread();
    // 'zoom' fires on every frame of a flight too, so markers stay apart while the map moves.
    map.on('zoom zoomend viewreset', spread);
    return () => {
      map.off('zoom zoomend viewreset', spread);
    };
  }, [map, markers, drops]);
  return null;
};

const NearbyMap: React.FC<NearbyMapProps> = ({
  center,
  drops,
  fitKey,
  selectedId,
  onSelect,
  onPick,
  onCentre,
  tileUrl
}) => {
  const markers = useRef(new Map<string, L.Marker>());
  const icons = useMemo(() => new Map(drops.map((d) => [d.id, dropIcon(d.label)])), [drops]);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Leaflet makes keyboard markers role=button with tabindex 0 but Enter only
  // opens popups: make Enter and Space select, and mirror the selection.
  useEffect(() => {
    markers.current.forEach((marker, id) => {
      const el = marker.getElement();
      if (!el) return;
      const selected = id === selectedId;
      el.setAttribute('aria-pressed', String(selected));
      el.classList.toggle('is-selected', selected);
      if (selected) marker.setZIndexOffset(1000);
      else marker.setZIndexOffset(0);
      el.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onSelectRef.current(id);
      };
    });
  });

  return (
    <MapContainer
      className="nearby-map__canvas"
      center={[center.lat, center.lng]}
      zoom={DEFAULT_ZOOM}
      scrollWheelZoom={false}
      zoomSnap={0.5}
    >
      {tileUrl && <TileLayer url={tileUrl} attribution={OSM_ATTRIBUTION} maxZoom={19} />}
      <Behaviour center={center} drops={drops} fitKey={fitKey} onPick={onPick} onCentre={onCentre} />
      <FollowSelection selectedId={selectedId} markers={markers.current} />
      <Circle
        center={[center.lat, center.lng]}
        radius={CATCH_RADIUS_M}
        // Construction options: react-leaflet's pathOptions go through setStyle, which ignores these.
        className="nearby-range"
        interactive={false}
      />
      <Marker position={[center.lat, center.lng]} icon={HERE_ICON} interactive={false} keyboard={false} />
      {drops.map((drop) => (
        <Marker
          key={drop.id}
          position={[drop.lat, drop.lng]}
          icon={icons.get(drop.id) as L.DivIcon}
          keyboard
          eventHandlers={{ click: () => onSelect(drop.id) }}
          ref={(marker) => {
            if (marker) markers.current.set(drop.id, marker);
            else markers.current.delete(drop.id);
          }}
        />
      ))}
      {/* After the markers, so they are on the map when it measures them. */}
      <Declutter drops={drops} markers={markers.current} />
    </MapContainer>
  );
};

export default NearbyMap;
