import { useRef } from 'react';
import { useT } from '../lang';
import { ANIMATION_TYPES, DEFAULT_EFFECTS, EFFECT_PRESETS, hasActiveEffects, presetEffects } from '../lib/effects';
import { useStudioStore } from '../store/useStudioStore';
import type { EffectPreset, Source, SourceEffects } from '../types';
import { Button, cx, Field, Modal, Switch } from './ui';

interface SliderRowProps {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}

function SliderRow({ label, value, unit, min, max, step = 1, onChange }: SliderRowProps) {
  return (
    <Field label={`${label}: ${value}${unit}`}>
      {(id) => (
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          className="w-full accent-accent"
          onChange={(event) => onChange(Number(event.target.value))}
        />
      )}
    </Field>
  );
}

export function EffectsDialog({ source, onClose }: { source: Source; onClose: () => void }) {
  const t = useT('effects');
  const tCommon = useT('common');
  const { checkpoint, setEffects, resetEffects } = useStudioStore.getState();
  const savedCheckpoint = useRef(false);
  const effects: SourceEffects = { ...DEFAULT_EFFECTS, ...source.effects };

  const change = (patch: Partial<SourceEffects>) => {
    if (!savedCheckpoint.current) {
      checkpoint();
      savedCheckpoint.current = true;
    }
    setEffects(source.id, { preset: 'none', ...patch });
  };

  const applyPreset = (id: EffectPreset) => {
    if (!savedCheckpoint.current) {
      checkpoint();
      savedCheckpoint.current = true;
    }
    setEffects(source.id, presetEffects(id));
  };

  return (
    <Modal
      title={t('title', { name: source.name })}
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <Button disabled={!hasActiveEffects(effects)} onClick={() => resetEffects(source.id)}>
            {t('resetEffects')}
          </Button>
          <Button tone="primary" onClick={onClose}>
            {tCommon('done')}
          </Button>
        </>
      }
    >
      <div className="grid max-h-[65vh] gap-5 overflow-y-auto pr-1">
        <section>
          <div className="mb-2 text-xs font-medium text-muted">{t('presets')}</div>
          <div className="flex flex-wrap gap-1.5">
            {EFFECT_PRESETS.map((preset) => {
              const active = effects.preset === preset.id && (preset.id !== 'none' || !hasActiveEffects(effects));
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  className={cx(
                    'h-7 rounded-md border px-2.5 text-xs font-medium',
                    active ? 'border-accent bg-accent/20 text-white' : 'border-line bg-well text-muted hover:bg-raised hover:text-ink',
                  )}
                  onClick={() => applyPreset(preset.id)}
                >
                  {t(`preset_${preset.id}`)}
                </button>
              );
            })}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-x-5 gap-y-3">
          <SliderRow label={t('brightness')} value={effects.brightness} unit="%" min={0} max={200} onChange={(brightness) => change({ brightness })} />
          <SliderRow label={t('contrast')} value={effects.contrast} unit="%" min={0} max={200} onChange={(contrast) => change({ contrast })} />
          <SliderRow label={t('saturation')} value={effects.saturate} unit="%" min={0} max={200} onChange={(saturate) => change({ saturate })} />
          <SliderRow label={t('hueShift')} value={effects.hueRotate} unit="°" min={-180} max={180} onChange={(hueRotate) => change({ hueRotate })} />
        </section>

        <section className="grid grid-cols-2 gap-x-5 gap-y-3 border-t border-line pt-4">
          <SliderRow label={t('blur')} value={effects.blur} unit="px" min={0} max={30} onChange={(blur) => change({ blur })} />
          <SliderRow label={t('vignette')} value={effects.vignette} unit="%" min={0} max={100} onChange={(vignette) => change({ vignette })} />
          <SliderRow label={t('grayscale')} value={effects.grayscale} unit="%" min={0} max={100} onChange={(grayscale) => change({ grayscale })} />
          <SliderRow label={t('sepia')} value={effects.sepia} unit="%" min={0} max={100} onChange={(sepia) => change({ sepia })} />
          <SliderRow label={t('invert')} value={effects.invert} unit="%" min={0} max={100} onChange={(invert) => change({ invert })} />
        </section>

        <section className="grid grid-cols-3 items-end gap-4 border-t border-line pt-4">
          <SliderRow label={t('border')} value={effects.borderWidth} unit="px" min={0} max={24} onChange={(borderWidth) => change({ borderWidth })} />
          <Field label={t('borderColor')}>
            {(id) => (
              <div className="flex items-center gap-2">
                <input
                  id={id}
                  type="color"
                  value={effects.borderColor}
                  className="h-8 w-10 cursor-pointer rounded border border-line bg-well p-0.5"
                  onChange={(event) => change({ borderColor: event.target.value })}
                />
                <span className="font-mono text-xs text-muted">{effects.borderColor}</span>
              </div>
            )}
          </Field>
          <div className="flex h-8 items-center">
            <Switch compact label={t('dropShadow')} checked={effects.shadow} onChange={(shadow) => change({ shadow })} />
          </div>
        </section>

        <section className="grid gap-3 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-3">
            <Switch compact label={t('lightSweep')} checked={effects.lightSweep} onChange={(lightSweep) => change({ lightSweep })} />
            {effects.lightSweep && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">{t('sweepColor')}</span>
                <input
                  type="color"
                  aria-label={t('sweepColor')}
                  value={effects.lightSweepColor}
                  className="h-7 w-9 cursor-pointer rounded border border-line bg-well p-0.5"
                  onChange={(event) => change({ lightSweepColor: event.target.value })}
                />
                <span className="font-mono text-xs text-muted">{effects.lightSweepColor}</span>
              </div>
            )}
          </div>
          {effects.lightSweep && (
            <div className="grid grid-cols-2 gap-x-5 gap-y-3">
              <SliderRow label={t('sweepAngle')} value={effects.lightSweepAngle} unit="°" min={-90} max={90} onChange={(lightSweepAngle) => change({ lightSweepAngle })} />
              <SliderRow label={t('sweepWidth')} value={effects.lightSweepWidth} unit="%" min={5} max={60} onChange={(lightSweepWidth) => change({ lightSweepWidth })} />
              <SliderRow label={t('sweepIntensity')} value={effects.lightSweepIntensity} unit="%" min={10} max={100} onChange={(lightSweepIntensity) => change({ lightSweepIntensity })} />
              <SliderRow label={t('sweepSpeed')} value={effects.lightSweepSpeed} unit="×" min={0.2} max={3} step={0.1} onChange={(lightSweepSpeed) => change({ lightSweepSpeed })} />
            </div>
          )}
        </section>

        <section className="grid gap-3 border-t border-line pt-4">
          <div className="text-xs font-medium text-muted">{t('animation')}</div>
          <div className="flex flex-wrap gap-1.5">
            {ANIMATION_TYPES.map((kind) => {
              const active = (effects.animation ?? 'none') === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={active}
                  className={cx(
                    'h-7 rounded-md border px-2.5 text-xs font-medium',
                    active ? 'border-accent bg-accent/20 text-white' : 'border-line bg-well text-muted hover:bg-raised hover:text-ink',
                  )}
                  onClick={() => change({ animation: kind })}
                >
                  {t(`anim_${kind}`)}
                </button>
              );
            })}
          </div>
          {effects.animation && effects.animation !== 'none' && (
            <div className="grid grid-cols-2 gap-x-5 gap-y-3">
              <SliderRow label={t('animationSpeed')} value={effects.animationSpeed ?? 1} unit="×" min={0.2} max={3} step={0.1} onChange={(animationSpeed) => change({ animationSpeed })} />
              <SliderRow label={t('animationIntensity')} value={effects.animationIntensity ?? 50} unit="%" min={10} max={100} onChange={(animationIntensity) => change({ animationIntensity })} />
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
