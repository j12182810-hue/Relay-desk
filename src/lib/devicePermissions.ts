import type {
  ActionParams,
  BrowserActionType,
  DevicePermissionItem,
  PermissionKey,
  PermissionStatusValue,
} from '../types.ts';

async function queryBrowserPermissionName(name: string): Promise<PermissionStatusValue> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unsupported';
  }
  try {
    const result = await navigator.permissions.query({
      name: name as PermissionName,
    });
    if (result.state === 'granted' || result.state === 'denied' || result.state === 'prompt') {
      return result.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function queryDevicePermissions(): Promise<DevicePermissionItem[]> {
  const notifStatus: PermissionStatusValue =
    typeof Notification === 'undefined'
      ? 'unsupported'
      : Notification.permission === 'granted'
        ? 'granted'
        : Notification.permission === 'denied'
          ? 'denied'
          : 'prompt';

  const [clipRead, clipWrite, geo, mic, cam] = await Promise.all([
    typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'
      ? queryBrowserPermissionName('clipboard-read')
      : Promise.resolve<PermissionStatusValue>('unsupported'),
    typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function'
      ? queryBrowserPermissionName('clipboard-write')
      : Promise.resolve<PermissionStatusValue>('unsupported'),
    typeof navigator !== 'undefined' && 'geolocation' in navigator
      ? queryBrowserPermissionName('geolocation')
      : Promise.resolve<PermissionStatusValue>('unsupported'),
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? queryBrowserPermissionName('microphone')
      : Promise.resolve<PermissionStatusValue>('unsupported'),
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? queryBrowserPermissionName('camera')
      : Promise.resolve<PermissionStatusValue>('unsupported'),
  ]);

  const filePickerStatus: PermissionStatusValue =
    typeof document !== 'undefined' ? 'granted' : 'unsupported';

  return [
    {
      key: 'notifications',
      label: 'Notifications',
      apiName: 'Notification API',
      status: notifStatus,
      note: 'Desktop alerts when tasks finish',
    },
    {
      key: 'clipboard_read',
      label: 'Clipboard Read',
      apiName: 'Clipboard API',
      status: clipRead,
      note: 'Read copied text on demand',
    },
    {
      key: 'clipboard_write',
      label: 'Clipboard Write',
      apiName: 'Clipboard API',
      status: clipWrite,
      note: 'Copy summaries or outputs',
    },
    {
      key: 'geolocation',
      label: 'Location',
      apiName: 'Geolocation API',
      status: geo,
      note: 'Approximate coordinates when requested',
    },
    {
      key: 'microphone',
      label: 'Microphone',
      apiName: 'MediaDevices API',
      status: mic,
      note: 'Audio device check and capture',
    },
    {
      key: 'camera',
      label: 'Camera',
      apiName: 'MediaDevices API',
      status: cam,
      note: 'Video device check',
    },
    {
      key: 'file_picker',
      label: 'Local File Picker',
      apiName: 'File System / Picker',
      status: filePickerStatus,
      note: 'User-selected local file import',
    },
  ];
}

export async function requestSinglePermission(
  key: PermissionKey
): Promise<{ status: PermissionStatusValue; message: string }> {
  try {
    switch (key) {
      case 'notifications': {
        if (typeof Notification === 'undefined') {
          return { status: 'unsupported', message: 'Notifications are not supported in this browser.' };
        }
        const perm = await Notification.requestPermission();
        return {
          status: perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'prompt',
          message: `Notifications permission is ${perm}.`,
        };
      }
      case 'clipboard_read': {
        if (!navigator.clipboard?.readText) {
          return { status: 'unsupported', message: 'Clipboard read is unavailable in this context.' };
        }
        await navigator.clipboard.readText();
        return { status: 'granted', message: 'Clipboard read access granted.' };
      }
      case 'clipboard_write': {
        if (!navigator.clipboard?.writeText) {
          return { status: 'unsupported', message: 'Clipboard write is unavailable in this context.' };
        }
        await navigator.clipboard.writeText('');
        return { status: 'granted', message: 'Clipboard write access verified.' };
      }
      case 'geolocation': {
        if (!('geolocation' in navigator)) {
          return { status: 'unsupported', message: 'Geolocation is not supported.' };
        }
        await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
        });
        return { status: 'granted', message: 'Location access granted.' };
      }
      case 'microphone': {
        if (!navigator.mediaDevices?.getUserMedia) {
          return { status: 'unsupported', message: 'MediaDevices API is unavailable.' };
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        return { status: 'granted', message: 'Microphone access granted.' };
      }
      case 'camera': {
        if (!navigator.mediaDevices?.getUserMedia) {
          return { status: 'unsupported', message: 'MediaDevices API is unavailable.' };
        }
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        return { status: 'granted', message: 'Camera access granted.' };
      }
      case 'file_picker': {
        return { status: 'granted', message: 'Local file picker is ready whenever a step requests a file.' };
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: msg.toLowerCase().includes('denied') ? 'denied' : 'prompt',
      message: msg || 'Permission request was dismissed or blocked by browser policy.',
    };
  }
}

export async function executeBrowserAction(
  actionType: BrowserActionType,
  params: ActionParams,
  pickFileFallback?: () => Promise<{ name: string; content: string; sizeBytes: number } | null>
): Promise<{ output: string; data?: unknown; durationMs: number }> {
  const started = performance.now();

  switch (actionType) {
    case 'browser.clipboard_read': {
      if (!navigator.clipboard?.readText) {
        throw new Error('Clipboard read API is not supported in this browser context.');
      }
      const text = await navigator.clipboard.readText();
      return {
        output: text ? text : '(clipboard is empty)',
        data: { text },
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.clipboard_write': {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard write API is not supported in this browser context.');
      }
      const text = String(params.text ?? params.content ?? '');
      await navigator.clipboard.writeText(text);
      return {
        output: `Copied ${text.length} characters to clipboard.`,
        data: { length: text.length },
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.notify': {
      if (typeof Notification === 'undefined') {
        throw new Error('Browser notifications are unavailable here.');
      }
      let perm = Notification.permission;
      if (perm === 'default') {
        perm = await Notification.requestPermission();
      }
      if (perm !== 'granted') {
        throw new Error(`Notification permission was ${perm}.`);
      }
      const title = String(params.title || 'Relay Desk');
      const body = String(params.body || params.text || 'Automation step completed.');
      new Notification(title, { body });
      return {
        output: `Dispatched notification: "${title}" — ${body}`,
        data: { title, body },
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.geolocation': {
      if (!('geolocation' in navigator)) {
        throw new Error('Geolocation is not supported in this browser.');
      }
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 10000,
        });
      });
      const coords = {
        latitude: Number(pos.coords.latitude.toFixed(5)),
        longitude: Number(pos.coords.longitude.toFixed(5)),
        accuracyMeters: Math.round(pos.coords.accuracy),
      };
      return {
        output: `Latitude: ${coords.latitude}\nLongitude: ${coords.longitude}\nAccuracy: ±${coords.accuracyMeters} m`,
        data: coords,
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.device_info': {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      let batterySummary = 'unavailable';
      const nav = navigator as Navigator & {
        getBattery?: () => Promise<{ level: number; charging: boolean }>;
      };
      if (typeof nav.getBattery === 'function') {
        try {
          const b = await nav.getBattery();
          batterySummary = `${Math.round(b.level * 100)}% (${b.charging ? 'charging' : 'on battery'})`;
        } catch {
          batterySummary = 'unavailable';
        }
      }
      const info = {
        userAgent: navigator.userAgent,
        language: navigator.language,
        timezone: tz,
        screen: `${window.screen.width}×${window.screen.height} (dpr ${window.devicePixelRatio})`,
        viewport: `${window.innerWidth}×${window.innerHeight}`,
        cores: navigator.hardwareConcurrency ?? 'unknown',
        online: navigator.onLine,
        battery: batterySummary,
      };
      return {
        output: Object.entries(info)
          .map(([k, v]) => `${k}: ${String(v)}`)
          .join('\n'),
        data: info,
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.speak': {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        throw new Error('Speech synthesis is unavailable in this browser.');
      }
      const text = String(params.text ?? params.content ?? '').trim();
      if (!text) {
        throw new Error('No text provided to speak.');
      }
      const rate = typeof params.rate === 'number' && params.rate >= 0.5 && params.rate <= 2 ? params.rate : 1;
      await new Promise<void>((resolve, reject) => {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = rate;
        const timer = window.setTimeout(() => resolve(), 12000);
        utter.onend = () => {
          window.clearTimeout(timer);
          resolve();
        };
        utter.onerror = (ev) => {
          window.clearTimeout(timer);
          reject(new Error(`Speech synthesis error: ${ev.error}`));
        };
        window.speechSynthesis.speak(utter);
      });
      return {
        output: `Spoke ${text.length} characters at ${rate}x rate.`,
        data: { text, rate },
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.pick_local_file': {
      let picked: { name: string; content: string; sizeBytes: number } | null = null;
      const win = window as Window & {
        showOpenFilePicker?: (opts?: { multiple?: boolean }) => Promise<Array<{ getFile: () => Promise<File> }>>;
      };

      if (typeof win.showOpenFilePicker === 'function') {
        try {
          const [handle] = await win.showOpenFilePicker({ multiple: false });
          const file = await handle.getFile();
          const content = await file.text();
          picked = { name: file.name, content, sizeBytes: file.size };
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw new Error('File selection cancelled by user.');
          }
          // Fall back to standard <input type="file"> when blocked by iframe policy
        }
      }

      if (!picked && pickFileFallback) {
        picked = await pickFileFallback();
      }
      if (!picked) {
        throw new Error('No local file was selected.');
      }

      const preview =
        picked.content.length > 2000
          ? `${picked.content.slice(0, 2000)}\n... (${picked.content.length - 2000} more characters)`
          : picked.content;

      return {
        output: `Selected "${picked.name}" (${picked.sizeBytes} bytes):\n\n${preview}`,
        data: picked,
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.download_file': {
      const filename = String(params.filename || params.path || 'relay-output.txt').replace(
        /[/\\]/g,
        '_'
      );
      const content = String(params.content ?? params.text ?? '');
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return {
        output: `Triggered download for "${filename}" (${blob.size} bytes).`,
        data: { filename, sizeBytes: blob.size },
        durationMs: Math.round(performance.now() - started),
      };
    }

    case 'browser.open_media_check': {
      if (!navigator.mediaDevices) {
        throw new Error('MediaDevices API is unavailable in this browser.');
      }
      const kind = params.kind === 'video' || params.kind === 'devices' ? params.kind : 'audio';
      if (kind === 'audio' || kind === 'video') {
        const stream = await navigator.mediaDevices.getUserMedia(
          kind === 'audio' ? { audio: true } : { video: true }
        );
        const tracks = stream.getTracks().map((t) => `${t.kind}: ${t.label || 'Default device'}`);
        stream.getTracks().forEach((t) => t.stop());
        return {
          output: `Verified ${kind} permission.\nActive tracks:\n${tracks.join('\n')}`,
          data: { kind, tracks },
          durationMs: Math.round(performance.now() - started),
        };
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const summary = devices.map(
        (d, idx) => `${idx + 1}. [${d.kind}] ${d.label || '(label hidden until permission granted)'}`
      );
      return {
        output: summary.length ? summary.join('\n') : 'No media devices reported.',
        data: { count: devices.length },
        durationMs: Math.round(performance.now() - started),
      };
    }
  }
}
