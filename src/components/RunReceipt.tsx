/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatUsd } from '../../shared/cost';
import { findModel } from '../../shared/models';
import type { AgentRun, AgentStep } from '../services/travelService';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : /(s|sh|ch)$/.test(word) ? 'es' : 's'}`;

export function describeStep(step: AgentStep): string {
  if (step.kind === 'answer') return 'Wrote the answer';
  if (step.kind === 'retry') return `Asked the model again. ${step.reason}`;
  const together = step.searches > 1 ? ' at the same time' : '';
  return `Ran ${plural(step.searches, 'search')}${together}`;
}

export const StepList: React.FC<{ steps: AgentStep[]; showTiming?: boolean }> = ({ steps, showTiming }) => (
  <ol className="space-y-1.5">
    {steps.map((step, i) => (
      <li key={i} className="flex gap-2 text-[12px] font-sans text-ink/75 leading-snug">
        <span className="font-mono text-[11px] text-emerald flex-shrink-0">{i + 1}</span>
        <span>
          {describeStep(step)}
          {showTiming && step.kind === 'tools' && ` in ${(step.ms / 1000).toFixed(1)}s`}
          {step.kind === 'tools' && (
            <span className="block text-ink/70">
              {step.calls.map((c) => (
                <span key={c.label} className={`block ${c.ok ? '' : 'text-red-700'}`}>
                  {c.label}
                  {!c.ok && ' (failed)'}
                </span>
              ))}
            </span>
          )}
        </span>
      </li>
    ))}
  </ol>
);

/** One line on what a reply took, with the steps behind it. */
export const RunReceipt: React.FC<{ run: AgentRun; compact?: boolean }> = ({ run, compact }) => {
  const [isOpen, setIsOpen] = useState(false);
  const detailsId = useId();
  const detailsRef = useRef<HTMLDivElement>(null);
  const { cost } = run;
  const tokens = (cost.promptTokens + cost.completionTokens).toLocaleString('en-US');

  useEffect(() => {
    if (isOpen) detailsRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);

  return (
    <div className="mt-2 border-t border-ink/10 pt-1.5" data-testid="receipt">
      <button
        onClick={() => setIsOpen((o) => !o)}
        aria-expanded={isOpen}
        aria-controls={detailsId}
        className="w-full flex items-center justify-between gap-2 text-left font-mono text-[11px] text-ink/70 hover:text-ink transition-colors"
      >
        <span>
          {cost.estimated ? '~' : ''}
          {formatUsd(cost.totalUsd)}
          {!compact && ` · ${findModel(cost.model)?.label ?? cost.model}`}
          {cost.searches > 0 && ` · ${plural(cost.searches, 'search')}`}
        </span>
        <ChevronDown size={13} className={`flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && (
        <div id={detailsId} ref={detailsRef} className="pt-2 space-y-2">
          <StepList steps={run.steps} showTiming={!cost.estimated} />
          <p className="text-[12px] font-sans text-ink/70 leading-snug">
            {plural(cost.modelCalls, 'model call')}, {cost.estimated ? 'about ' : ''}
            {tokens} tokens.
          </p>
          {run.sources.length > 0 && (
            <ul className="space-y-1">
              {run.sources.map((s) => (
                <li key={s.url} className="text-[12px] leading-snug truncate">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-emerald underline underline-offset-2">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
