import { Blend, Scissors } from 'lucide-react';
import { useT } from '../lang';
import { clamp } from '../lib/geometry';
import { useStudioStore } from '../store/useStudioStore';
import type { TransitionType } from '../types';
import { cx, Field, Panel } from './ui';

export function TransitionsPanel() {
  const t = useT('controls');
  const { transition, studioMode, setTransition, takePreview } = useStudioStore();
  const choose = (type: TransitionType) => {
    setTransition({ type });
    if (studioMode) takePreview(type);
  };
  const button = (type: TransitionType) =>
    cx('flex h-9 items-center justify-center gap-2 rounded-md border font-medium', transition.type === type ? 'border-accent bg-accent/20 text-white' : 'border-line bg-raised hover:border-edge');
  return (
    <Panel title={studioMode ? t('sendPreviewLive') : t('transitionsTitle')} className="w-56 shrink-0">
      <div className="grid content-start gap-2 p-3">
        <button type="button" aria-pressed={transition.type === 'cut'} className={button('cut')} onClick={() => choose('cut')}>
          <Scissors size={14} /> {t('quickCut')}
        </button>
        <button type="button" aria-pressed={transition.type === 'fade'} className={button('fade')} onClick={() => choose('fade')}>
          <Blend size={14} /> {t('fade', { ms: transition.duration })}
        </button>
        <Field label={t('fadeDuration')}>
          {(id) => (
            <input
              id={id}
              key={transition.duration}
              type="number"
              min={50}
              max={5000}
              step={50}
              className="field"
              defaultValue={transition.duration}
              onBlur={(event) => setTransition({ duration: clamp(Math.round(Number(event.target.value)) || 300, 50, 5000) })}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            />
          )}
        </Field>
      </div>
    </Panel>
  );
}
