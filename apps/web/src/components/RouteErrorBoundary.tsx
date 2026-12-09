import { Component, lazy, type ComponentType, type ReactNode } from 'react';
import { Button } from './ui/button';

/** Set before the one automatic reload, cleared once a page chunk loads again. */
export const RELOAD_KEY = 'sd_chunk_reload';

// Chrome / Firefox / Safari wording for a lazy chunk that is no longer on the server.
const CHUNK_ERROR =
  /dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

function isChunkError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERROR.test(error.message);
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** `lazy()` for a named page export; a successful load re-arms the automatic reload. */
export function lazyPage<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(() =>
    load().then((m) => {
      storage()?.removeItem(RELOAD_KEY);
      return { default: m[name] as ComponentType };
    }),
  );
}

interface Props {
  children: ReactNode;
  reload?: () => void;
}

/**
 * Around lazy routes. After a redeploy an open tab asks for a chunk that is
 * gone: reload once to pick up the new build; if that did not help (or the
 * error is something else), say so instead of a blank app.
 */
export class RouteErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  private reload = () => (this.props.reload ?? (() => window.location.reload()))();

  override componentDidCatch(error: unknown): void {
    const store = storage();
    if (isChunkError(error) && store && !store.getItem(RELOAD_KEY)) {
      store.setItem(RELOAD_KEY, String(Date.now()));
      this.reload();
    }
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-col items-start gap-3 px-4 py-6 md:px-[26px]">
        <p>Не вдалося завантажити сторінку</p>
        <p className="text-[13px] text-mute">
          Мабуть, панель щойно оновилась. Онови сторінку, щоб отримати нову версію.
        </p>
        <Button onClick={this.reload}>Оновити сторінку</Button>
      </div>
    );
  }
}
