/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { costOfCall, formatUsd } from '../../shared/cost';
import { findModel, MODELS, PRICES_CHECKED_ON } from '../../shared/models';
import type { RequestCost } from '../../shared/types';

interface CostLogProps {
  requests: RequestCost[];
  isOpen: boolean;
  onClose: () => void;
}

export const CostLog: React.FC<CostLogProps> = ({ requests, isOpen, onClose }) => {
  const total = requests.reduce((sum, r) => sum + r.totalUsd, 0);
  const promptTokens = requests.reduce((sum, r) => sum + r.promptTokens, 0);
  const completionTokens = requests.reduce((sum, r) => sum + r.completionTokens, 0);
  const hasEstimates = requests.some((r) => r.estimated);

  // The same tokens at every model's price. Prices are per call, so size tiers don't apply to the sum.
  const comparison = MODELS.map((m) => ({
    model: m,
    usd: costOfCall({ ...m, longPrompt: undefined }, { promptTokens, completionTokens, estimated: true }),
  }));
  const highest = Math.max(...comparison.map((c) => c.usd), 0);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="cost-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-ink/10 z-40 md:hidden"
            onClick={onClose}
          />
          <motion.div
            key="cost-panel"
            initial={{ x: 320, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 320, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 32 }}
            role="dialog"
            aria-label="Cost log"
            className="fixed right-0 top-0 h-full z-50 w-80 max-w-[88vw] bg-parchment border-l border-ink/10 shadow-2xl flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-5 border-b border-ink/[0.06]">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink/70">Cost Log</p>
                <h2 className="text-lg font-serif font-semibold text-ink mt-0.5">
                  {requests.length === 0
                    ? 'No Requests Yet'
                    : `${hasEstimates ? 'About ' : ''}${formatUsd(total)} for ${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`}
                </h2>
              </div>
              <button
                onClick={onClose}
                aria-label="Close cost log"
                className="w-8 h-8 rounded-full bg-ink/[0.04] hover:bg-ink/[0.08] flex items-center justify-center transition-colors"
              >
                <X size={15} className="text-ink/60" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {requests.length === 0 ? (
                <p className="font-sans text-sm text-ink/75 leading-relaxed">
                  Ask Atlas something. Every request is priced here: each model call, its tokens and each search.
                </p>
              ) : (
                <>
                  <ol className="space-y-2">
                    {requests.map((r, i) => (
                      <li key={i} className="rounded-xl bg-ink/[0.03] border border-ink/[0.06] p-3">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-sans text-[13px] text-ink truncate">{findModel(r.model)?.label ?? r.model}</span>
                          <span className="font-mono text-[12px] font-semibold text-ink">
                            {r.estimated ? '~' : ''}
                            {formatUsd(r.totalUsd)}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-ink/70 mt-1">
                          {r.promptTokens.toLocaleString('en-US')} in, {r.completionTokens.toLocaleString('en-US')} out
                        </p>
                        <p className="font-mono text-[11px] text-ink/70">
                          {r.modelCalls} model {r.modelCalls === 1 ? 'call' : 'calls'}, {r.searches} {r.searches === 1 ? 'search' : 'searches'}
                          {r.searchUsd > 0 && ` (${formatUsd(r.searchUsd)})`}
                        </p>
                      </li>
                    ))}
                  </ol>

                  <div className="space-y-3">
                    <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink/70">
                      Same tokens, other models
                    </p>
                    {comparison.map(({ model, usd }) => (
                      <div key={model.id} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-sans text-[12px] text-ink/80 truncate">{model.label}</span>
                          <span className="font-mono text-[11px] text-ink">{formatUsd(usd)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-ink/[0.07]">
                          <div
                            className="h-full rounded-full bg-emerald"
                            style={{ width: `${highest > 0 ? Math.max(2, (usd / highest) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <p className="font-sans text-[12px] text-ink/70 leading-relaxed">
                List prices from Google and GMI Cloud, read {PRICES_CHECKED_ON}.
                {hasEstimates &&
                  ' Sample requests cost nothing. Their figures are what a real run of this size would cost, with tokens estimated from text length and no thinking tokens counted.'}
              </p>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
