import { createPortal } from 'react-dom';
import { useState, type FormEvent } from 'react';
import { useDevice } from '../lib/deviceContext';
import { btn, inputClass } from '../lib/styles';

type Props = {
  onClose: () => void;
  /**
   * "join": asked right after someone first joins a splitter on this device (DAN-41), with a Skip
   * button. "settings": opened from the footer to change the nickname later.
   */
  reason: 'join' | 'settings';
};

/** Name this device, e.g. "Dang's phone". Shown when someone tries to edit its entries elsewhere. */
export function DeviceNicknameDialog({ onClose, reason }: Props) {
  const { device, setNickname } = useDevice();
  const [value, setValue] = useState(device?.nickname ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await setNickname(value);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  // A portal, so a sticky parent (the desktop side column) cannot trap it under other parts.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center backdrop-dim p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-nickname-title"
    >
      <form
        onSubmit={submit}
        className="flex w-full max-w-md flex-col gap-4 glass-popup rounded-3xl p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id="device-nickname-title" className="text-lg font-semibold">
            {reason === 'join' ? 'Name this device' : 'This device'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {device ? <strong>{device.label}</strong> : 'This browser'}. Unless your name is linked
            to your account, what you add here can only be edited from this device, so give it a
            name your group will recognise.
          </p>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Nickname</span>
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={50}
            placeholder="e.g. Dang's phone"
            className={inputClass}
          />
        </label>

        <p className="text-xs text-muted-foreground">
          Private browsing, clearing this site&apos;s data, or opening the link in another app (such
          as Zalo or Facebook) counts as a new device. Entries from the old one become read-only
          there; a treasurer or the admin can still change them.
        </p>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.ghost}>
            {reason === 'join' ? 'Skip' : 'Cancel'}
          </button>
          <button type="submit" disabled={saving || !device} className={btn.primary}>
            Save
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
