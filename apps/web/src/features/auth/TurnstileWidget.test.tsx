import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { appEnv } = vi.hoisted(() => ({ appEnv: { turnstileSiteKey: 'site-key' } }));
vi.mock('../../config/env', () => ({ appEnv }));

type Options = Record<'callback' | 'expired-callback' | 'error-callback', (token?: string) => void>;

const getScript = () => document.querySelector<HTMLScriptElement>('script[src*="turnstile"]');

function makeTurnstile() {
  return { render: vi.fn<(container: HTMLElement, options: unknown) => string>(() => 'widget-1'), reset: vi.fn(), remove: vi.fn() };
}

describe('TurnstileWidget', () => {
  // A fresh module each time, because it remembers the script download.
  async function loadWidget() {
    vi.resetModules();
    return (await import('./TurnstileWidget')).TurnstileWidget;
  }

  beforeEach(() => {
    appEnv.turnstileSiteKey = 'site-key';
  });

  afterEach(() => {
    delete window.turnstile;
    getScript()?.remove();
  });

  test('shows nothing without a site key', async () => {
    appEnv.turnstileSiteKey = '';
    const TurnstileWidget = await loadWidget();
    const { container } = render(<TurnstileWidget onTokenChange={vi.fn()} resetSignal={0} />);
    expect(container).toBeEmptyDOMElement();
    expect(getScript()).toBeNull();
  });

  test('passes tokens on, drops them when they expire or fail, and resets and removes the widget', async () => {
    const turnstile = makeTurnstile();
    window.turnstile = turnstile;
    const TurnstileWidget = await loadWidget();
    const onTokenChange = vi.fn();
    const view = render(<TurnstileWidget onTokenChange={onTokenChange} resetSignal={0} />);
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled());
    const options = turnstile.render.mock.calls[0][1] as Options;

    act(() => options.callback('token'));
    expect(onTokenChange).toHaveBeenLastCalledWith('token');
    act(() => options['expired-callback']());
    expect(onTokenChange).toHaveBeenLastCalledWith('');
    act(() => options['error-callback']());
    expect(screen.getByRole('alert')).toHaveTextContent('Human verification failed. Please try again.');
    act(() => options.callback('token-2'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    view.rerender(<TurnstileWidget onTokenChange={onTokenChange} resetSignal={1} />);
    expect(turnstile.reset).toHaveBeenCalledWith('widget-1');
    expect(onTokenChange).toHaveBeenLastCalledWith('');

    view.unmount();
    expect(turnstile.remove).toHaveBeenCalledWith('widget-1');
  });

  test('downloads the script once and does not render after it was closed', async () => {
    const TurnstileWidget = await loadWidget();
    const closed = render(<TurnstileWidget onTokenChange={vi.fn()} resetSignal={0} />);
    closed.unmount();
    render(<TurnstileWidget onTokenChange={vi.fn()} resetSignal={0} />);
    expect(document.querySelectorAll('script[src*="turnstile"]')).toHaveLength(1);

    const turnstile = makeTurnstile();
    window.turnstile = turnstile;
    getScript()!.onload?.(new Event('load'));
    await waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(1));
  });

  test('tries the download again after it failed', async () => {
    const TurnstileWidget = await loadWidget();
    const failed = render(<TurnstileWidget onTokenChange={vi.fn()} resetSignal={0} />);
    (getScript()!.onerror as (event: Event) => void)(new Event('error'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load human verification.');
    failed.unmount();
    expect(getScript()).toBeNull();

    render(<TurnstileWidget onTokenChange={vi.fn()} resetSignal={0} />);
    expect(getScript()).not.toBeNull();
  });
});
