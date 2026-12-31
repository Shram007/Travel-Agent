/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Plus, Minus, Maximize2 } from 'lucide-react';
import { Destination } from '../data/destinations';
import type { AgentRun, AtlasSettings, TripParams } from '../services/travelService';
import { AvatarSVG, NarrationBubble } from './AICursor';
import { AvatarChat } from './AvatarChat';

type AppMode = 'explore' | 'build' | 'flight';

export interface AICursorState {
  destination: Destination;
  narration: string;
  isNarrating: boolean;
  stopIndex: number;
  totalStops: number;
}

interface MapProps {
  destinations: Destination[];
  selectedIds: string[];
  suggestedIds: string[];
  suggestedPrices: Record<string, number>;
  /** The place whose details are open. The camera goes there. */
  openDestination: Destination | null;
  /** Pixels at each side that panels cover */
  insetLeft: number;
  insetRight: number;
  insetBottom: number;
  avatarDestination: Destination | null;
  isAvatarChatOpen: boolean;
  mode: AppMode;
  origin: string;
  originCoords: [number, number];
  tripParams: TripParams;
  aiCursor: AICursorState | null;
  onSkipTourStop: () => void;
  onStopTour: () => void;
  onAvatarChatToggle: () => void;
  onSelectDestination: (dest: Destination) => void;
  settings: AtlasSettings;
  onRun: (run: AgentRun) => void;
}

interface ZoomState {
  x: number;
  y: number;
  k: number;
}

// Natural Earth borders from the world-atlas package, served with the app.
const WORLD_TOPO_URL = `${import.meta.env.BASE_URL}countries-110m.json`;

function greatCircleArc(
  from: [number, number],
  to: [number, number],
  projection: d3.GeoProjection,
  steps = 60
): string | null {
  const interpolate = d3.geoInterpolate(
    [from[0], from[1]] as [number, number],
    [to[0], to[1]] as [number, number]
  );
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const pt = projection(interpolate(i / steps));
    if (pt) points.push(pt);
  }
  if (points.length < 2) return null;
  return d3.line()(points);
}

function buildRoutePath(projected: Array<[number, number] | null>): string | null {
  const valid = projected.filter((p): p is [number, number] => p !== null);
  if (valid.length < 2) return null;
  return d3.line().curve(d3.curveCatmullRom)(valid);
}

const REGION_LABELS: Array<{ label: string; lon: number; lat: number }> = [
  { label: 'EUROPE', lon: 15, lat: 55 },
  { label: 'NORTH AMERICA', lon: -100, lat: 45 },
  { label: 'SOUTH AMERICA', lon: -60, lat: -15 },
  { label: 'AFRICA', lon: 20, lat: 5 },
  { label: 'ASIA', lon: 90, lat: 35 },
  { label: 'OCEANIA', lon: 145, lat: -30 },
];

type Box = [x0: number, y0: number, x1: number, y1: number];
type LabelSpot = { dx: number; dy: number; anchor: 'middle' | 'start' | 'end' };

const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Sides of a dot a label can go on, best first, in screen pixels.
const LABEL_SPOTS: LabelSpot[] = [
  { dx: 0, dy: -12, anchor: 'middle' },
  { dx: 0, dy: 23, anchor: 'middle' },
  { dx: 16, dy: 4, anchor: 'start' },
  { dx: -16, dy: 4, anchor: 'end' },
  { dx: 0, dy: -26, anchor: 'middle' },
  { dx: 0, dy: -40, anchor: 'middle' },
];

/** Gives each label the first side of its dot that nothing else covers. */
function placeLabels(labels: Array<{ id: string; x: number; y: number; text: string }>, taken: Box[]) {
  const boxes = [...taken];
  const spots: Record<string, LabelSpot> = {};
  for (const { id, x, y, text } of labels) {
    const w = text.length * 6.7; // 11px monospace
    const boxAt = ({ dx, dy, anchor }: LabelSpot): Box => {
      const left = x + dx - (anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0);
      return [left - 3, y + dy - 10, left + w + 3, y + dy + 2];
    };
    const spot = LABEL_SPOTS.find((s) => !boxes.some((b) => overlaps(b, boxAt(s)))) ?? LABEL_SPOTS[0];
    spots[id] = spot;
    boxes.push(boxAt(spot));
  }
  return spots;
}

/** Countries, borders and grid. Kept apart so that zooming never redraws them. */
const Land = React.memo(function Land({ world, pathGen }: { world: any; pathGen: d3.GeoPath }) {
  if (!world) return null;
  const countries = (topojson.feature(world, world.objects.countries) as any).features as any[];
  return (
    <g>
      {countries.map((feature, i) => (
        <path key={feature.id ?? `country-${i}`} d={pathGen(feature) ?? ''} fill="#E8D5A8" />
      ))}
      <path
        d={pathGen(topojson.mesh(world, world.objects.countries)) ?? ''}
        fill="none"
        stroke="#2C2C2C"
        strokeWidth={0.5}
        strokeOpacity={0.55}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={pathGen(d3.geoGraticule()()) ?? ''}
        fill="none"
        stroke="#8B7455"
        strokeWidth={0.25}
        strokeOpacity={0.18}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
});

export const Map: React.FC<MapProps> = ({
  destinations,
  selectedIds,
  suggestedIds,
  suggestedPrices,
  openDestination,
  insetLeft,
  insetRight,
  insetBottom,
  mode,
  origin,
  originCoords,
  avatarDestination,
  isAvatarChatOpen,
  tripParams,
  aiCursor,
  onSkipTourStop,
  onStopTour,
  onAvatarChatToggle,
  onSelectDestination,
  settings,
  onRun,
}) => {
  const reduceMotion = useReducedMotion();
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [worldData, setWorldData] = useState<any>(null);
  const [dims, setDims] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [zoom, setZoom] = useState<ZoomState>({ x: 0, y: 0, k: 1 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    d3.json(WORLD_TOPO_URL)
      .then((data) => {
        setWorldData(data);
        setIsLoading(false);
      })
      .catch(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    const ro = new ResizeObserver(() => {
      setDims({ w: window.innerWidth, h: window.innerHeight });
    });
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);

  const projection = useMemo(
    () =>
      d3
        .geoNaturalEarth1()
        .scale(Math.max((dims.w - insetLeft) / 6.3, Math.min(dims.h / 7.5, 110)))
        .translate([insetLeft + (dims.w - insetLeft) / 2, dims.h / 2]),
    [dims, insetLeft]
  );

  const pathGen = useMemo(() => d3.geoPath().projection(projection), [projection]);

  const sphere = useMemo(() => pathGen({ type: 'Sphere' } as any) ?? '', [pathGen]);

  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;
    const svg = d3.select(svgRef.current);

    const z = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.9, 10])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        const { x, y, k } = event.transform;
        if (gRef.current) {
          gRef.current.setAttribute('transform', `translate(${x},${y}) scale(${k})`);
        }
        setZoom({ x, y, k });
      });

    svg.call(z);
    zoomRef.current = z;

    return () => {
      svg.on('.zoom', null);
    };
  }, []);

  const handleZoomIn = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(350).call(zoomRef.current.scaleBy, 1.6);
  }, []);

  const handleZoomOut = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(350).call(zoomRef.current.scaleBy, 0.625);
  }, []);

  const handleReset = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(500).call(zoomRef.current.transform, d3.zoomIdentity);
  }, []);

  const project = useCallback(
    (dest: Destination): [number, number] | null =>
      projection([dest.longitude, dest.latitude]),
    [projection]
  );

  const selectedDestinations = useMemo(
    () =>
      selectedIds
        .map((id) => destinations.find((d) => d.id === id))
        .filter((d): d is Destination => !!d),
    [selectedIds, destinations]
  );

  const routePathD = useMemo(() => {
    if (selectedDestinations.length < 2 || mode === 'flight') return null;
    return buildRoutePath(selectedDestinations.map((d) => project(d)));
  }, [selectedDestinations, project, mode]);

  const flightArcs = useMemo(() => {
    if (mode !== 'flight') return [];
    return selectedDestinations.map((dest) => ({
      id: dest.id,
      path: greatCircleArc(originCoords, [dest.longitude, dest.latitude], projection),
    }));
  }, [mode, selectedDestinations, projection, originCoords]);

  /** Moves the camera so these places fill the uncovered part of the map. */
  const frame = useCallback(
    (places: [number, number][], maxScale: number) => {
      const points = places.map((p) => projection(p)).filter((p): p is [number, number] => p !== null);
      if (points.length === 0 || !svgRef.current || !zoomRef.current) return;

      const isPhone = dims.w < 1024;
      const top = isPhone ? 150 : 90;
      const width = dims.w - insetLeft - insetRight;
      const height = dims.h - top - insetBottom - 90;
      const [x0, x1] = d3.extent(points, (p) => p[0]) as [number, number];
      const [y0, y1] = d3.extent(points, (p) => p[1]) as [number, number];
      const room = isPhone ? 0.6 : 0.65; // the rest is for labels
      const scale = Math.max(1, Math.min(maxScale, (width * room) / (x1 - x0 || 1), (height * room) / (y1 - y0 || 1)));
      const target = d3.zoomIdentity
        .translate(insetLeft + width / 2 - ((x0 + x1) / 2) * scale, top + height * 0.45 - ((y0 + y1) / 2) * scale)
        .scale(scale);

      const svg = d3.select(svgRef.current);
      if (reduceMotion) svg.call(zoomRef.current.transform, target);
      else svg.transition().duration(1200).ease(d3.easeCubicInOut).call(zoomRef.current.transform, target);
    },
    [projection, dims, insetLeft, insetRight, insetBottom, reduceMotion]
  );

  const lonLat = (d: Destination): [number, number] => [d.longitude, d.latitude];
  const isTouring = aiCursor !== null;

  // The camera moves only when there is something new to show, so the map
  // stays where the person drags it. That is why these leave out `frame`.
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    if (openDestination) frame([lonLat(openDestination)], 3);
  }, [openDestination?.id]);

  useEffect(() => {
    // A phone shows too little of the world at once, so follow the tour there.
    if (aiCursor) frame(dims.w < 1024 ? [lonLat(aiCursor.destination)] : destinations.map(lonLat), 2.6);
  }, [aiCursor?.destination.id]);

  useEffect(() => {
    if (!isTouring && !openDestination && suggestedIds.length > 0) {
      frame(destinations.filter((d) => suggestedIds.includes(d.id)).map(lonLat), 3);
    }
  }, [isTouring, suggestedIds.join()]);

  useEffect(() => {
    if (mode === 'explore' || selectedDestinations.length === 0) return;
    frame([...(mode === 'flight' ? [originCoords] : []), ...selectedDestinations.map(lonLat)], 3);
  }, [mode]);
  /* eslint-enable react-hooks/exhaustive-deps */

  // Safety check for zoom scale k to prevent NaN/Infinity in calculations.
  const k = (typeof zoom.k === 'number' && zoom.k > 0) ? zoom.k : 1;

  // Avatar position — during tour use aiCursor.destination, else avatarDestination, else origin
  const avatarActiveDest = aiCursor?.destination ?? avatarDestination ?? null;

  const avatarProjPos = useMemo(() => {
    if (avatarActiveDest) {
      return projection([avatarActiveDest.longitude, avatarActiveDest.latitude]);
    }
    return projection(originCoords);
  }, [avatarActiveDest?.id, originCoords, projection]);

  const avatarScreenPos = useMemo(() => {
    if (!avatarProjPos) return null;
    return {
      x: avatarProjPos[0] * zoom.k + zoom.x,
      y: avatarProjPos[1] * zoom.k + zoom.y,
    };
  }, [avatarProjPos, zoom]);

  // Narration screen pos (same as avatar during tour)
  const cursorScreenPos = avatarScreenPos;

  // Named places last, so other dots don't cover their labels.
  const isNamed = (d: Destination) => suggestedIds.includes(d.id) || selectedIds.includes(d.id);
  const drawOrder = [...destinations.filter((d) => !isNamed(d)), ...destinations.filter(isNamed)];

  const priceOf = (d: Destination) => {
    const price = suggestedPrices[d.id];
    return suggestedIds.includes(d.id) && typeof price === 'number' ? `$${price.toLocaleString('en-US')}` : '';
  };
  const toScreen = (pt: [number, number]) => ({ x: pt[0] * k, y: pt[1] * k });
  // Named places choose first, so pointing at another dot doesn't move their labels.
  const labels = [...destinations.filter(isNamed), ...destinations.filter((d) => !isNamed(d))].flatMap((d) => {
    const pt = project(d);
    if (!pt || !(isNamed(d) || d.id === hoveredId || d.id === openDestination?.id)) return [];
    return [{ id: d.id, ...toScreen(pt), text: `${d.name} ${priceOf(d)}`.trim() }];
  });
  const guide = avatarProjPos && toScreen(avatarProjPos);
  const labelSpots = placeLabels(labels, [
    ...labels.map(({ x, y }): Box => [x - 9, y - 9, x + 9, y + 9]),
    ...(guide
      ? ([
          [guide.x - 12, guide.y - 9, guide.x + 12, guide.y + 12],
          [guide.x - 20, guide.y + 14, guide.x + 20, guide.y + 28], // the name under it
        ] as Box[])
      : []),
  ]);

  function markerFill(dest: Destination): string {
    if (selectedIds.includes(dest.id)) return '#C9A84C';
    if (suggestedIds.includes(dest.id)) return '#2D7A5F';
    return '#8B7B5C';
  }

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: '#F4E4BC' }}>
      <AnimatePresence>
        {isLoading && (
          <motion.div
            key="map-loader"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.8 } }}
            className="absolute inset-0 z-10 flex items-center justify-center"
            style={{ background: '#F4E4BC' }}
          >
            <div className="text-center space-y-3">
              <div className="w-10 h-10 border-2 border-[#8B7B5C]/30 border-t-[#8B7B5C] animate-spin rounded-full mx-auto" />
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5C5C]/60">
                Charting the world...
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <svg
        ref={svgRef}
        width={dims.w}
        height={dims.h}
        role="group"
        aria-label="World map of destinations"
        className="cursor-grab active:cursor-grabbing select-none"
        style={{ display: 'block', touchAction: 'none' }}
      >
        {/* Ocean — same parchment as background */}
        <path d={sphere} fill="#F4E4BC" />

        <g ref={gRef}>
          <Land world={worldData} pathGen={pathGen} />

          {/* Region labels */}
          {REGION_LABELS.map((r) => {
            const pt = projection([r.lon, r.lat]);
            if (!pt) return null;
            return (
              <text
                key={r.label}
                x={pt[0]}
                y={pt[1]}
                textAnchor="middle"
                fill="#8B7B5C"
                fillOpacity={0.6}
                fontSize={11 / k}
                fontFamily="'JetBrains Mono', monospace"
                letterSpacing={2 / k}
                style={{ userSelect: 'none', pointerEvents: 'none' }}
              >
                {r.label}
              </text>
            );
          })}

          {/* Route path */}
          {routePathD && (
            <path
              d={routePathD}
              fill="none"
              stroke="#C9A84C"
              strokeWidth={1.8 / k}
              strokeDasharray={`${7 / k} ${4 / k}`}
              strokeLinecap="round"
              opacity={0.85}
            />
          )}

          {/* Flight arcs */}
          {flightArcs.map((arc) =>
            arc.path ? (
              <path
                key={arc.id}
                d={arc.path}
                fill="none"
                stroke="#2D7A5F"
                strokeWidth={1.5 / k}
                strokeDasharray={`${5 / k} ${3 / k}`}
                strokeLinecap="round"
                opacity={0.7}
              />
            ) : null
          )}
          {/* Atlas avatar — always visible, moves to destinations */}
          {avatarProjPos && (
            <AvatarSVG
              projX={avatarProjPos[0]}
              projY={avatarProjPos[1]}
              k={k}
              isNarrating={aiCursor?.isNarrating ?? false}
              isChatOpen={isAvatarChatOpen}
              onChatToggle={onAvatarChatToggle}
            />
          )}

          {/* Destination markers */}
          {drawOrder.map((dest) => {
            const pt = project(dest);
            if (!pt) return null;
            const [x, y] = pt;
            const isSelected = selectedIds.includes(dest.id);
            const isSuggested = suggestedIds.includes(dest.id);
            const isHovered = hoveredId === dest.id;
            const isFocused = openDestination?.id === dest.id;
            const isSuggestedFocus = isSuggested && isFocused;
            const labelSpot = labelSpots[dest.id];
            const price = priceOf(dest);

            const rVal = (isHovered || isFocused ? 6 : isSelected || isSuggestedFocus ? 5.8 : isSuggested ? 5.2 : 4);
            const r = (typeof rVal === 'number' && isFinite(rVal)) ? rVal / k : 4 / k;

            return (
              <g
                key={dest.id}
                transform={`translate(${x}, ${y})`}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectDestination(dest)}
                {...(isSuggested || isSelected
                  ? {
                      role: 'button',
                      tabIndex: 0,
                      'aria-label': `Open ${dest.name}`,
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectDestination(dest);
                        }
                      },
                    }
                  : {})}
                onMouseEnter={() => setHoveredId(dest.id)}
                onMouseLeave={() => setHoveredId(null)}
              >
                {/* Bigger target for fingers */}
                <circle r={14 / k} fill="transparent" />

                {/* Suggested pulse ring */}
                {isSuggested && !isSelected && (
                  <circle
                    r={isSuggestedFocus ? 12.5 / k : 11 / k}
                    fill="none"
                    stroke={isSuggestedFocus ? '#C9A84C' : '#2D7A5F'}
                    strokeWidth={isSuggestedFocus ? 1.4 / k : 1 / k}
                    opacity={isSuggestedFocus ? 0.65 : 0.35}
                    className={isSuggestedFocus ? undefined : 'animate-pulse'}
                  />
                )}

                {/* Selected outer ring */}
                {isSelected && (
                  <circle r={9 / k} fill="none" stroke="#C9A84C" strokeWidth={1.5 / k} opacity={0.6} />
                )}

                {/* Suggested focus ring */}
                {isSuggestedFocus && (
                  <circle r={10.5 / k} fill="none" stroke="#C9A84C" strokeWidth={1.2 / k} opacity={0.72} />
                )}

                {/* Focus ring */}
                {isFocused && !isSelected && !isSuggestedFocus && (
                  <circle r={9 / k} fill="none" stroke="#C9A84C" strokeWidth={1 / k} opacity={0.5} />
                )}

                {/* Main dot */}
                <circle
                  r={r}
                  fill={isSuggestedFocus ? '#C9A84C' : markerFill(dest)}
                  stroke="#F4E4BC"
                  strokeWidth={1 / k}
                />

                {/* Label */}
                {labelSpot && (
                  <text
                    x={labelSpot.dx / k}
                    y={labelSpot.dy / k}
                    textAnchor={labelSpot.anchor}
                    fill="#1A1A1A"
                    stroke="#F4E4BC"
                    strokeWidth={3 / k}
                    paintOrder="stroke"
                    fontSize={11 / k}
                    fontFamily="'JetBrains Mono', monospace"
                    fontWeight={isSelected || isSuggested ? '700' : '500'}
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {dest.name}
                    {price && <tspan fill="#235F4A"> {price}</tspan>}
                  </text>
                )}

                {/* Order number */}
                {isSelected && (
                  <text
                    x={0}
                    y={r * 0.38}
                    textAnchor="middle"
                    fill="#1A1A1A"
                    fontSize={r * 1.15}
                    fontFamily="'JetBrains Mono', monospace"
                    fontWeight="700"
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {selectedIds.indexOf(dest.id) + 1}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* AI narration bubble — shown during tour */}
      {aiCursor && cursorScreenPos && (
        <NarrationBubble
          narration={aiCursor.narration}
          isVisible={aiCursor.isNarrating}
          screenX={cursorScreenPos.x}
          screenY={cursorScreenPos.y}
          screenW={dims.w}
          screenH={dims.h}
          insetBottom={insetBottom}
          onStop={onStopTour}
          stopIndex={aiCursor.stopIndex}
          totalStops={aiCursor.totalStops}
          destinationName={aiCursor.destination.name}
          onSkip={onSkipTourStop}
        />
      )}

      {/* Avatar contextual chat — anchored to avatar screen position */}
      {avatarScreenPos && (
        <AvatarChat
          isOpen={isAvatarChatOpen}
          onClose={onAvatarChatToggle}
          screenX={avatarScreenPos.x}
          screenY={avatarScreenPos.y}
          screenW={dims.w}
          screenH={dims.h}
          currentDestination={avatarActiveDest}
          originName={origin}
          tripParams={tripParams}
          settings={settings}
          onRun={onRun}
        />
      )}

      {/* Zoom controls */}
      <div className={`absolute bottom-32 right-4 lg:bottom-6 lg:right-6 z-20 flex-col gap-1.5 ${isTouring ? 'hidden lg:flex' : 'flex'}`}>
        {[
          { icon: <Plus size={15} />, fn: handleZoomIn, title: 'Zoom in' },
          { icon: <Minus size={15} />, fn: handleZoomOut, title: 'Zoom out' },
          { icon: <Maximize2 size={13} />, fn: handleReset, title: 'Reset view' },
        ].map(({ icon, fn, title }) => (
          <button
            key={title}
            onClick={fn}
            title={title}
            aria-label={title}
            className="w-10 h-10 bg-parchment/90 backdrop-blur-sm border border-ink/10 shadow-md flex items-center justify-center text-ink/70 hover:text-ink hover:bg-parchment transition-all rounded"
          >
            {icon}
          </button>
        ))}
      </div>

      {/* Coordinate tooltip */}
      <AnimatePresence>
        {hoveredId && (() => {
          const dest = destinations.find((d) => d.id === hoveredId);
          if (!dest) return null;
          return (
            <motion.div
              key="coord-tip"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.15 }}
              className="absolute bottom-28 lg:bottom-6 pointer-events-none z-20 hidden lg:block -translate-x-1/2"
              style={{ left: insetLeft + (dims.w - insetLeft) / 2 }}
            >
              <div className="bg-ink/85 backdrop-blur-sm text-parchment px-4 py-2 rounded text-center shadow-xl">
                <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-parchment/75">
                  {dest.country} · {dest.region}
                </p>
                <p className="font-mono text-[11px] tracking-wider mt-0.5">{dest.coordinates}</p>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Flight mode badge */}
      <AnimatePresence>
        {mode === 'flight' && (
          <motion.div
            key="flight-badge"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="absolute top-36 lg:top-6 -translate-x-1/2 z-20 pointer-events-none w-max"
            style={{ left: insetLeft + (dims.w - insetLeft - insetRight) / 2 }}
          >
            <div className="bg-emerald text-parchment px-5 py-2 rounded-full shadow-lg border border-emerald/20">
              <span className="font-mono text-[11px] uppercase tracking-[0.12em]">
                Flight Discovery · Routes from {origin || 'New York'}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
