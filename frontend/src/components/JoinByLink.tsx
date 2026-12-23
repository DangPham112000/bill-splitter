import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { btn, cardClass, inputClass } from '../lib/styles';

/**
 * For the Home Screen app: a link tapped in a chat opens in Safari, never here, so someone who is
 * not signed in needs another way to bring their invite link in.
 */
export function JoinByLink() {
  const navigate = useNavigate();
  const [link, setLink] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const token = /\/join\/([A-Za-z0-9_-]{1,64})/.exec(link)?.[1];
    if (token) navigate(`/join/${token}`);
    else setInvalid(true);
  };

  return (
    <form onSubmit={submit} className={`${cardClass} flex flex-col gap-3 p-4`}>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Have an invite link?</span>
        <span className="text-sm text-muted-foreground">
          Copy it from your chat and paste it here to open the splitter in this app.
        </span>
        <input
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setInvalid(false);
          }}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          placeholder={`${window.location.host}/join/…`}
          aria-invalid={invalid}
          className={inputClass}
        />
      </label>
      {invalid && (
        <p role="alert" className="text-sm text-destructive">
          This is not an invite link. It looks like {window.location.host}/join/…
        </p>
      )}
      <button type="submit" className={`${btn.secondary} w-full`}>
        Open
      </button>
    </form>
  );
}
