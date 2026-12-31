/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, FlaskConical, Lightbulb, Loader2, Radio, Send, Sparkles } from 'lucide-react';
import { findModel, MODELS, PROVIDER_LABEL } from '../../shared/models';
import {
  askAtlas,
  fetchServerStatus,
  getQuickSuggestions,
  toHistory,
  type AgentRun,
  type AgentStep,
  type AtlasSettings,
  type ChatMessage,
  type ServerStatus,
  type TripParams,
} from '../services/travelService';
import { RunReceipt, StepList } from './RunReceipt';

interface ChatDockProps {
  tripParams: TripParams;
  settings: AtlasSettings;
  onSettingsChange: (partial: Partial<AtlasSettings>) => void;
  onRun: (run: AgentRun) => void;
  isOpen: boolean;
  onToggle: () => void;
}

const WELCOME: ChatMessage = {
  role: 'assistant',
  content:
    "Welcome to **Atlas**. Tell me where you dream of going or what you can spend, and I'll look things up and show my picks on the map.",
  timestamp: new Date(),
};

/** Turns **text** into bold. */
function formatContent(text: string): React.ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-semibold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  );
}

const plain = (text: string) => text.replace(/\*\*/g, '');

/** Names the trip settings a reply changed, so the change is not a surprise. */
function describeUpdates(run: AgentRun, before: TripParams): string {
  const { origin, budget, duration, season } = run.answer.updatedParams;
  return [
    origin && origin !== before.origin && `from ${origin}`,
    budget && budget !== before.budget && `$${budget.toLocaleString('en-US')}`,
    duration && duration !== before.duration && `${duration} ${duration === 1 ? 'day' : 'days'}`,
    season !== before.season && season,
  ]
    .filter(Boolean)
    .join(', ');
}

export const ChatDock: React.FC<ChatDockProps> = ({
  tripParams,
  settings,
  onSettingsChange,
  onRun,
  isOpen,
  onToggle,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [server, setServer] = useState<ServerStatus | 'checking' | 'none' | undefined>();
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const isLive = settings.mode === 'live';
  const ready = typeof server === 'object' ? server.readyModels : [];
  const canUseModel = (id: string) => !isLive || ready.includes(id);
  const lastReply = messages.length > 1 ? [...messages].reverse().find((m) => m.role === 'assistant') : undefined;

  useEffect(() => {
    const el = messagesRef.current;
    if (el && messages.length > 1) el.scrollTo({ top: el.scrollHeight });
  }, [messages, isThinking, steps, isOpen]);

  const switchToLive = useCallback(async () => {
    setServer('checking');
    const status = await fetchServerStatus();
    if (!status || status.readyModels.length === 0) {
      setServer('none');
      return;
    }
    setServer(status);
    onSettingsChange({
      mode: 'live',
      ...(status.readyModels.includes(settings.modelId) ? {} : { modelId: status.readyModels[0] }),
    });
  }, [onSettingsChange, settings.modelId]);

  const handleSend = useCallback(
    async (text?: string) => {
      const msg = (text ?? input).trim();
      if (!msg || isThinking) return;

      setMessages((prev) => [...prev, { role: 'user', content: msg, timestamp: new Date() }]);
      setInput('');
      if (inputRef.current) inputRef.current.style.height = 'auto';
      setSteps([]);
      setIsThinking(true);

      try {
        const run = await askAtlas(
          { message: msg, history: toHistory(messages.slice(1)), params: tripParams },
          settings,
          (step) => setSteps((prev) => [...prev, step])
        );
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', content: run.answer.assistantResponse, timestamp: new Date(), run, updates: describeUpdates(run, tripParams) },
        ]);
        onRun(run);
      } catch (error) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: error instanceof Error ? error.message : 'The map signal was lost. Try again in a moment.',
            timestamp: new Date(),
            isError: true,
          },
        ]);
      } finally {
        setIsThinking(false);
      }
    },
    [input, messages, isThinking, tripParams, settings, onRun]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  return (
    <>
      {isOpen && (
        <div aria-hidden="true" className="fixed inset-0 bg-ink/20 z-30 lg:hidden" onClick={onToggle} />
      )}

      <section
        aria-label="Chat with Atlas"
        className={`fixed z-40 bottom-0 inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[600px] lg:left-6 lg:translate-x-0 lg:bottom-6 lg:w-[400px] flex flex-col bg-parchment border border-ink/10 rounded-t-2xl lg:rounded-2xl overflow-hidden ${
          isOpen ? 'h-[80dvh] lg:h-auto lg:top-[176px]' : ''
        }`}
        style={{ boxShadow: '0 -4px 40px rgba(26,26,26,0.12), 0 -1px 0 rgba(26,26,26,0.06)' }}
      >
        {/* Header / collapsed bar */}
        <button
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Hide the chat' : 'Open the chat'}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-ink/[0.02] transition-colors group flex-shrink-0"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-7 h-7 bg-ink rounded-full flex items-center justify-center flex-shrink-0">
              <Sparkles size={13} className="text-parchment" />
            </div>
            <div className="text-left min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/70">Atlas AI</p>
              {!isOpen && (
                <p className="text-sm text-ink/75 font-sans leading-tight mt-0.5 truncate">
                  {lastReply ? plain(lastReply.content) : 'Ask me to plan your next adventure'}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {isThinking && <Loader2 size={14} className="animate-spin text-emerald" />}
            <ChevronDown
              size={16}
              className={`text-ink/60 group-hover:text-ink transition-transform ${isOpen ? '' : 'rotate-180'}`}
            />
          </div>
        </button>

        {isOpen && (
          <>
            {/* What is answering right now */}
            <div className="mx-4 mb-1 flex-shrink-0">
              <div role="group" aria-label="Who answers" className="grid grid-cols-2 gap-1 p-1 bg-ink/[0.05] rounded-lg">
                {[
                  { mode: 'sample' as const, label: 'Sample', icon: <FlaskConical size={12} />, onClick: () => onSettingsChange({ mode: 'sample' }) },
                  { mode: 'live' as const, label: 'Live models', icon: <Radio size={12} />, onClick: switchToLive },
                ].map((o) => (
                  <button
                    key={o.mode}
                    onClick={o.onClick}
                    disabled={isThinking || server === 'checking'}
                    aria-pressed={settings.mode === o.mode}
                    className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 font-mono text-[11px] transition-colors ${
                      settings.mode === o.mode ? 'bg-ink text-parchment' : 'text-ink/70 hover:text-ink'
                    }`}
                  >
                    {o.icon}
                    {o.label}
                  </button>
                ))}
              </div>
              <p role="status" className="mt-1.5 text-[12px] font-sans text-ink/70 leading-snug">
                {isLive
                  ? `Live replies through this server.${typeof server === 'object' && !server.search ? ' Web search is not set up on it.' : ''}`
                  : server === 'checking'
                    ? 'Looking for a server with API keys...'
                    : server === 'none'
                      ? 'No server with API keys behind this page, so replies stay scripted. The README shows how to run one.'
                      : 'Scripted replies, made-up fares. No AI model is called.'}
              </p>
            </div>

            {/* Messages */}
            <div
              ref={messagesRef}
              role="log"
              aria-live="polite"
              aria-label="Messages"
              tabIndex={0}
              className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3"
            >
              {messages.map((msg, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25 }}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed font-sans ${
                        msg.role === 'user'
                          ? 'max-w-[85%] bg-ink text-parchment rounded-tr-sm'
                          : msg.isError
                            ? 'max-w-[92%] bg-red-50 text-red-800 border border-red-200 rounded-tl-sm'
                            : 'max-w-[92%] bg-ink/[0.04] text-ink border border-ink/[0.06] rounded-tl-sm'
                      }`}
                    >
                      {msg.role === 'assistant' ? formatContent(msg.content) : msg.content}
                      {msg.updates && <p className="mt-1.5 text-[12px] text-ink/70">Trip settings now: {msg.updates}</p>}
                      {msg.run && <RunReceipt run={msg.run} />}
                    </div>
                  </motion.div>
              ))}

              {isThinking && (
                <div className="max-w-[92%] bg-ink/[0.04] border border-ink/[0.06] rounded-2xl rounded-tl-sm px-4 py-3 space-y-2">
                  {steps.length > 0 && <StepList steps={steps} />}
                  <p className="flex items-center gap-2 text-[12px] font-sans text-ink/70">
                    <Loader2 size={12} className="animate-spin" />
                    {steps.length > 0 ? 'Reading what came back' : 'Working out what to look up'}
                  </p>
                </div>
              )}
            </div>

            {/* Quick suggestions */}
            {messages.length === 1 && !isThinking && (
              <div className="px-4 pt-3 pb-3 flex-shrink-0">
                <div className="flex items-center gap-1.5 mb-2">
                  <Lightbulb size={12} className="text-ink/60" />
                  <span className="font-mono text-[11px] uppercase tracking-widest text-ink/70">Try asking</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {getQuickSuggestions().map((s) => (
                    <button
                      key={s}
                      onClick={() => handleSend(s)}
                      className="max-lg:last:hidden text-[13px] font-sans text-ink/80 bg-ink/[0.04] hover:bg-ink/[0.08] border border-ink/[0.12] rounded-full px-3 py-1.5 transition-colors text-left leading-tight"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Input area */}
            <div className="mx-4 border-t border-ink/[0.08] py-3 space-y-2 flex-shrink-0">
              <label className="flex items-center gap-2 text-[12px] font-sans text-ink/70">
                Model
                <select
                  aria-label="Model"
                  value={settings.modelId}
                  onChange={(e) => onSettingsChange({ modelId: e.target.value })}
                  disabled={isThinking}
                  className="flex-1 min-w-0 bg-ink/[0.04] border border-ink/[0.12] rounded-md px-2 py-1.5 text-base sm:text-[12px] font-mono text-ink disabled:opacity-50"
                >
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id} disabled={!canUseModel(m.id)}>
                      {m.label} ({PROVIDER_LABEL[m.provider]}){canUseModel(m.id) ? '' : ', no key'}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-end gap-3">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  aria-label="Message to Atlas"
                  placeholder="Ask about a place, theme or budget"
                  rows={1}
                  maxLength={2000}
                  className="flex-1 resize-none bg-transparent font-sans text-base sm:text-sm text-ink placeholder-ink/60 leading-relaxed py-1.5 rounded"
                  style={{ minHeight: '36px', maxHeight: '120px' }}
                />
                <button
                  onClick={() => handleSend()}
                  disabled={!input.trim() || isThinking}
                  aria-label={`Send to ${findModel(settings.modelId)?.label ?? 'Atlas'}`}
                  className="w-10 h-10 bg-ink rounded-full flex items-center justify-center flex-shrink-0 disabled:opacity-30 hover:bg-ink/80 transition-all active:scale-95"
                >
                  <Send size={14} className="text-parchment" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
};
