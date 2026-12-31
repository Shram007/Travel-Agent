/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { SlidersHorizontal, List, Receipt, X } from 'lucide-react';

import { Map } from './components/Map';
import type { AICursorState } from './components/Map';
import { ChatDock } from './components/ChatDock';
import { TravelControls } from './components/TravelControls';
import { TripSummary } from './components/TripSummary';
import { DetailPanel } from './components/DetailPanel';
import { CostLog } from './components/CostLog';

import { originCoords } from '../shared/geo';
import { DEFAULT_MODEL_ID } from '../shared/models';
import { destinations, Destination } from './data/destinations';
import { useIsWide } from './hooks';
import type { AgentRun, AtlasSettings, TourStop, TripParams } from './services/travelService';

type AppMode = 'explore' | 'build' | 'flight';
type SidePanel = 'controls' | 'itinerary' | 'costs' | null;

const CHAT_WIDTH = 440; // the chat column and its margins on a wide screen
const DETAIL_WIDTH = 384;

const DEFAULT_PARAMS: TripParams = {
  origin: 'New York',
  budget: 3000,
  duration: 10,
  season: 'summer',
};

const byId = (id: string) => destinations.find((d) => d.id === id);
const isDestination = (d: Destination | undefined): d is Destination => !!d;

interface ActionButtonProps {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  badge?: number;
  onClick: () => void;
}

function ActionButton({ icon, label, active = false, badge, onClick }: ActionButtonProps) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={badge ? `${label}, ${badge}` : label}
      aria-pressed={active}
      className={`relative h-10 min-w-10 lg:px-3 rounded-xl flex items-center justify-center lg:justify-start gap-2 shadow-lg transition-all border ${
        active
          ? 'bg-ink text-parchment border-ink'
          : 'bg-parchment text-ink/75 border-ink/10 hover:text-ink hover:border-ink/30'
      }`}
    >
      {icon}
      <span className="hidden lg:inline font-mono text-[11px]">{label}</span>
      {badge !== undefined && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-emerald text-parchment rounded-full font-mono text-[10px] flex items-center justify-center font-bold">
          {badge}
        </span>
      )}
    </button>
  );
}

function StatBadge({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      className={`px-4 py-2.5 shadow-lg text-right ${className}`}
    >
      <p className="font-mono text-[10px] uppercase tracking-wider opacity-80">{label}</p>
      <p className="font-mono text-lg font-bold leading-none mt-0.5">{value}</p>
    </motion.div>
  );
}

export default function App() {
  const isWide = useIsWide();

  // The trip
  const [tripParams, setTripParams] = useState<TripParams>(DEFAULT_PARAMS);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<AppMode>('explore');

  // What Atlas suggested last
  const [suggestedIds, setSuggestedIds] = useState<string[]>([]);
  const [revealedIds, setRevealedIds] = useState<string[]>([]); // marked on the map so far
  const [suggestedPrices, setSuggestedPrices] = useState<Record<string, number>>({});
  const [fareNote, setFareNote] = useState('');

  // What is open or in focus
  const [isChatOpen, setIsChatOpen] = useState(true);
  const [sidePanel, setSidePanel] = useState<SidePanel>(null);
  const [detailDestination, setDetailDestination] = useState<Destination | null>(null);
  const [avatarDestination, setAvatarDestination] = useState<Destination | null>(null);
  const [isAvatarChatOpen, setIsAvatarChatOpen] = useState(false);

  // Who answers, and what every answer cost
  const [settings, setSettings] = useState<AtlasSettings>({ mode: 'sample', modelId: DEFAULT_MODEL_ID });
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const costs = useMemo(() => runs.map((r) => r.cost), [runs]);

  // The guided tour
  const [aiCursor, setAiCursor] = useState<AICursorState | null>(null);
  const tourIdRef = useRef(0); // only the newest tour may touch the screen
  const skipRef = useRef<(() => void) | null>(null);

  const selectedDestinations = useMemo(() => selectedIds.map(byId).filter(isDestination), [selectedIds]);
  const suggestedDestinations = useMemo(() => suggestedIds.map(byId).filter(isDestination), [suggestedIds]);

  const closeDetail = useCallback(() => setDetailDestination(null), []);

  const handleSkipTourStop = useCallback(() => {
    skipRef.current?.();
    skipRef.current = null;
  }, []);

  const stopTour = useCallback(() => {
    tourIdRef.current++;
    handleSkipTourStop();
    setAiCursor(null);
    setRevealedIds(suggestedIds);
  }, [handleSkipTourStop, suggestedIds]);

  const runTour = useCallback(
    async (script: TourStop[]) => {
      const tourId = ++tourIdRef.current;
      handleSkipTourStop();
      const isStopped = () => tourIdRef.current !== tourId;

      /** Waits, unless the person skips ahead. */
      const pause = (ms: number) =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, ms);
          skipRef.current = () => {
            clearTimeout(timer);
            resolve();
          };
        });

      for (const [i, stop] of script.entries()) {
        const destination = byId(stop.destinationId);
        if (!destination) continue;
        const cursor = { destination, narration: stop.narration, stopIndex: i, totalStops: script.length };

        // Travel first, then mark the place, then talk about it.
        setAiCursor({ ...cursor, isNarrating: false });
        await pause(1400);
        if (isStopped()) return;

        setRevealedIds((prev) => [...prev, destination.id]);
        setAvatarDestination(destination);
        setAiCursor({ ...cursor, isNarrating: true });
        await pause(Math.max(3200, stop.narration.length * 45));
        if (isStopped()) return;
      }

      skipRef.current = null;
      setAiCursor(null);
    },
    [handleSkipTourStop]
  );

  const handleRun = useCallback(
    (run: AgentRun) => {
      const { answer } = run;
      setRuns((prev) => [...prev, run]);
      if (Object.keys(answer.updatedParams).length > 0) {
        setTripParams((prev) => ({ ...prev, ...answer.updatedParams }));
      }
      if (answer.suggestedDestinationIds.length === 0) return;

      setSuggestedIds(answer.suggestedDestinationIds);
      setRevealedIds([]);
      setSuggestedPrices(answer.suggestedPrices);
      setFareNote(
        run.cost.estimated
          ? 'A sample fare worked out from distance. Not a real quote.'
          : 'Estimated by the model from its web search. Check it before you book.'
      );
      setDetailDestination(null);
      setAvatarDestination(null);
      setIsAvatarChatOpen(false);
      setSidePanel(null);
      if (!isWide) setIsChatOpen(false); // the chat covers a phone's map

      void runTour(
        answer.suggestedDestinationIds.map((destinationId) => ({
          destinationId,
          narration:
            answer.tourScript.find((s) => s.destinationId === destinationId)?.narration ??
            'One of my picks for this trip.',
        }))
      );
    },
    [runTour, isWide]
  );

  const handleSelectDestination = useCallback(
    (dest: Destination) => {
      setDetailDestination(dest);
      setSidePanel(null);
      setIsAvatarChatOpen(false);
      if (suggestedIds.includes(dest.id)) {
        stopTour();
        setAvatarDestination(dest);
      }
    },
    [stopTour, suggestedIds]
  );

  const handleAddToTrip = useCallback((dest: Destination) => {
    setSelectedIds((prev) => (prev.includes(dest.id) ? prev : [...prev, dest.id]));
  }, []);

  const handleRemoveFromTrip = useCallback((id: string) => {
    setSelectedIds((prev) => (id === '__clear_all__' ? [] : prev.filter((i) => i !== id)));
  }, []);

  const handleParamsChange = useCallback((partial: Partial<TripParams>) => {
    setTripParams((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleSettingsChange = useCallback((partial: Partial<AtlasSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleModeChange = useCallback((newMode: AppMode) => {
    setMode(newMode);
    if (newMode !== 'explore') {
      setDetailDestination(null);
      setSidePanel('itinerary');
    }
  }, []);

  const togglePanel = useCallback((panel: Exclude<SidePanel, null>) => {
    setDetailDestination(null);
    setSidePanel((prev) => (prev === panel ? null : panel));
  }, []);

  // Escape closes whatever is on top.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isAvatarChatOpen) setIsAvatarChatOpen(false);
      else if (detailDestination) setDetailDestination(null);
      else setSidePanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAvatarChatOpen, detailDestination]);

  const chatInset = isWide && isChatOpen ? CHAT_WIDTH : 0;

  return (
    <MotionConfig reducedMotion="user">
      <main className="relative w-full h-dvh overflow-hidden font-sans">
        {/* Map layer */}
        <Map
          destinations={destinations}
          selectedIds={selectedIds}
          suggestedIds={revealedIds}
          suggestedPrices={suggestedPrices}
          openDestination={detailDestination}
          insetLeft={chatInset}
          insetRight={isWide ? DETAIL_WIDTH : 0}
          insetBottom={isWide ? 0 : 72}
          avatarDestination={avatarDestination}
          isAvatarChatOpen={isAvatarChatOpen}
          tripParams={tripParams}
          mode={mode}
          origin={tripParams.origin}
          originCoords={originCoords(tripParams.origin)}
          aiCursor={aiCursor}
          onSkipTourStop={handleSkipTourStop}
          onAvatarChatToggle={() => setIsAvatarChatOpen((o) => !o)}
          onSelectDestination={handleSelectDestination}
          settings={settings}
          onRun={handleRun}
        />

        {/* Global archival grain */}
        <div className="fixed inset-0 pointer-events-none z-[200] archival-grain opacity-35" />

        {/* ── Title card ──────────────────────────────────────────────────── */}
        <header className="fixed top-3 left-1/2 -translate-x-1/2 lg:translate-x-0 lg:top-6 lg:left-6 z-20 w-max">
          <div className="relative bg-parchment border border-ink/10 shadow-2xl px-5 py-3.5 lg:px-6 lg:py-4">
            {/* Corner marks */}
            {[
              'top-0 left-0 border-t-2 border-l-2',
              'top-0 right-0 border-t-2 border-r-2',
              'bottom-0 left-0 border-b-2 border-l-2',
              'bottom-0 right-0 border-b-2 border-r-2',
            ].map((cls) => (
              <div key={cls} className={`absolute w-3 h-3 border-ink/20 ${cls}`} />
            ))}

            <div className="text-center space-y-0.5">
              <div className="flex items-center justify-center gap-2.5">
                <div className="w-1 h-1 bg-ink/30 rotate-45" />
                <h1 className="font-serif text-xl font-bold tracking-tight text-ink uppercase">Atlas</h1>
                <div className="w-1 h-1 bg-ink/30 rotate-45" />
              </div>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink/70">
                The Modern Traveler's Companion
              </p>
            </div>

            {/* Mode pills */}
            <div role="group" aria-label="Map mode" className="mt-2.5 flex items-center justify-center gap-1.5">
              {(['explore', 'build', 'flight'] as AppMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => handleModeChange(m)}
                  aria-pressed={mode === m}
                  className={`font-mono text-[11px] uppercase tracking-wider px-3 py-1.5 rounded transition-all border ${
                    mode === m
                      ? 'bg-ink text-parchment border-ink'
                      : 'border-ink/20 text-ink/70 hover:text-ink hover:border-ink/40'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* ── Stat badges (top-right, wide screens) ───────────────────────── */}
        <div className="fixed top-6 right-6 z-20 hidden lg:flex flex-col gap-2">
          <StatBadge
            label="World Destinations"
            value={destinations.length}
            className="bg-parchment text-ink border border-ink/10"
          />
          <AnimatePresence>
            {selectedIds.length > 0 && (
              <StatBadge key="stops" label="Trip Stops" value={selectedIds.length} className="bg-ink text-parchment" />
            )}
            {suggestedIds.length > 0 && (
              <StatBadge
                key="suggests"
                label="Atlas Suggests"
                value={suggestedIds.length}
                className="bg-emerald text-parchment"
              />
            )}
          </AnimatePresence>
        </div>

        {/* ── Action buttons ──────────────────────────────────────────────── */}
        <div className="fixed left-4 bottom-32 lg:left-auto lg:right-6 lg:bottom-44 z-20 flex flex-col gap-2 items-stretch">
          {aiCursor && (
            <button
              onClick={stopTour}
              title="Stop tour"
              aria-label="Stop tour"
              className="h-10 min-w-10 lg:px-3 rounded-xl flex items-center justify-center lg:justify-start gap-2 shadow-lg border bg-red-50 text-red-700 border-red-200 hover:bg-red-100 transition-all"
            >
              <X size={15} />
              <span className="hidden lg:inline font-mono text-[11px]">Stop tour</span>
            </button>
          )}
          <ActionButton
            icon={<SlidersHorizontal size={15} />}
            label="Trip settings"
            active={sidePanel === 'controls'}
            onClick={() => togglePanel('controls')}
          />
          <ActionButton
            icon={<List size={15} />}
            label="Itinerary"
            active={sidePanel === 'itinerary'}
            badge={selectedIds.length || undefined}
            onClick={() => togglePanel('itinerary')}
          />
          <ActionButton
            icon={<Receipt size={15} />}
            label="Cost log"
            active={sidePanel === 'costs'}
            badge={runs.length || undefined}
            onClick={() => togglePanel('costs')}
          />
        </div>

        {/* ── Suggested destinations ──────────────────────────────────────── */}
        <AnimatePresence>
          {suggestedDestinations.length > 0 && !aiCursor && (isWide || !isChatOpen) && (
            <motion.div
              key="destination-chips"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="fixed inset-x-0 bottom-[72px] lg:bottom-6 z-[25] px-3 pointer-events-none"
              style={isWide ? { left: chatInset, right: 180 } : undefined}
            >
              <div
                role="group"
                aria-label="Suggested destinations"
                className="flex items-center gap-2 overflow-x-auto pb-1 w-max max-w-full mx-auto pointer-events-auto"
              >
                {suggestedDestinations.map((dest) => {
                  const isActive = detailDestination?.id === dest.id;
                  const price = suggestedPrices[dest.id];
                  return (
                    <button
                      key={dest.id}
                      onClick={() => handleSelectDestination(dest)}
                      aria-pressed={isActive}
                      className={`shrink-0 rounded-full border px-3.5 py-2 font-mono text-[12px] shadow-md transition-all ${
                        isActive
                          ? 'bg-emerald text-parchment border-emerald'
                          : 'bg-parchment text-ink/80 border-ink/20 hover:border-emerald hover:text-ink'
                      }`}
                    >
                      {dest.name}
                      {typeof price === 'number' ? ` · $${price.toLocaleString('en-US')}` : ''}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Chat ────────────────────────────────────────────────────────── */}
        <ChatDock
          tripParams={tripParams}
          settings={settings}
          onSettingsChange={handleSettingsChange}
          onRun={handleRun}
          isOpen={isChatOpen}
          onToggle={() => setIsChatOpen((o) => !o)}
        />

        {/* ── Panels ──────────────────────────────────────────────────────── */}
        <TravelControls
          params={tripParams}
          mode={mode}
          isOpen={sidePanel === 'controls'}
          onClose={() => setSidePanel(null)}
          onParamsChange={handleParamsChange}
          onModeChange={handleModeChange}
        />
        <TripSummary
          selectedDestinations={selectedDestinations}
          params={tripParams}
          isOpen={sidePanel === 'itinerary'}
          onClose={() => setSidePanel(null)}
          onRemove={handleRemoveFromTrip}
          onSelectDestination={handleSelectDestination}
        />
        <CostLog requests={costs} isOpen={sidePanel === 'costs'} onClose={() => setSidePanel(null)} />
        <DetailPanel
          destination={detailDestination}
          isSelected={!!detailDestination && selectedIds.includes(detailDestination.id)}
          origin={tripParams.origin}
          fare={detailDestination ? suggestedPrices[detailDestination.id] : undefined}
          fareNote={fareNote}
          onClose={closeDetail}
          onAddToTrip={handleAddToTrip}
          onRemoveFromTrip={handleRemoveFromTrip}
        />
      </main>
    </MotionConfig>
  );
}
