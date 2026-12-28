import { canvasSizeFor, clamp, NO_CROP } from '../lib/geometry';
import { useStudioStore } from '../store/useStudioStore';
import type { Crop, Source, Transform } from '../types';
import { Button, Field, Modal, Switch } from './ui';

interface NumberFieldProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

function NumberField({ label, value, min = -10_000, max = 10_000, disabled, onChange }: NumberFieldProps) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          className="field"
          disabled={disabled}
          value={Math.round(value)}
          onChange={(event) => {
            const next = event.target.valueAsNumber;
            if (Number.isFinite(next)) onChange(clamp(next, min, max));
          }}
        />
      )}
    </Field>
  );
}

export function TransformDialog({ source, onClose }: { source: Source; onClose: () => void }) {
  const resolution = useStudioStore((state) => state.settings.video.resolution);
  const canvasSize = canvasSizeFor(resolution);
  const { checkpoint, setTransform } = useStudioStore.getState();
  const { transform, locked } = source;
  const change = (patch: Partial<Transform>) => {
    checkpoint();
    setTransform(source.id, patch);
  };
  const crop = (side: keyof Crop, percent: number) => {
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
    const value = clamp(percent / 100, 0, 0.95 - transform.crop[opposite[side]]);
    const next = { ...transform.crop, [side]: value };
    // Shrink the box with the crop, so that the picture keeps its scale.
    const visible = (c: Crop) => ({ x: 1 - c.left - c.right, y: 1 - c.top - c.bottom });
    change({
      crop: next,
      width: (transform.width * visible(next).x) / visible(transform.crop).x,
      height: (transform.height * visible(next).y) / visible(transform.crop).y,
    });
  };
  const box = (['x', 'y', 'width', 'height'] as const).map((key) => (
    <NumberField key={key} label={{ x: 'X', y: 'Y', width: 'Width', height: 'Height' }[key]} value={transform[key]} min={key === 'width' || key === 'height' ? 24 : undefined} disabled={locked} onChange={(value) => change({ [key]: value })} />
  ));
  return (
    <Modal
      title={`Transform: ${source.name}`}
      onClose={onClose}
      footer={
        <>
          <Button disabled={locked} onClick={() => change({ crop: { ...NO_CROP }, opacity: 1, flipH: false, radius: 0 })}>
            Reset crop and effects
          </Button>
          <Button disabled={locked} onClick={() => change({ x: (canvasSize.width - transform.width) / 2, y: (canvasSize.height - transform.height) / 2 })}>
            Center
          </Button>
          <Button tone="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {locked && <p className="text-amber-300">This source is locked. Unlock it to make changes.</p>}
        <div className="grid grid-cols-4 gap-3">{box}</div>
        <div className="grid grid-cols-4 gap-3">
          {(['left', 'top', 'right', 'bottom'] as const).map((side) => (
            <NumberField key={side} label={`Crop ${side} (%)`} min={0} max={95} value={transform.crop[side] * 100} disabled={locked} onChange={(value) => crop(side, value)} />
          ))}
        </div>
        <div className="grid grid-cols-4 items-end gap-3">
          <NumberField label="Opacity (%)" min={0} max={100} value={transform.opacity * 100} disabled={locked} onChange={(value) => change({ opacity: value / 100 })} />
          <NumberField label="Rounded corners" min={0} max={540} value={transform.radius} disabled={locked} onChange={(radius) => change({ radius })} />
          <div className="flex h-8 items-center">
            <Switch compact label="Mirror" checked={transform.flipH} disabled={locked} onChange={(flipH) => change({ flipH })} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
