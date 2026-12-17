import { describe, expect, it, vi } from 'vitest';
import { portal } from './portal';

describe('portal action', () => {
  it('moves a node to document.body when enabled', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const node = document.createElement('section');
    host.appendChild(node);

    const action = portal(node, true);
    expect(node.parentNode).toBe(document.body);

    action?.destroy();
  });

  it('keeps the node in place when disabled', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const node = document.createElement('section');
    host.appendChild(node);

    portal(node, false);
    expect(node.parentNode).toBe(host);
  });

  it('restores the node when toggled back off', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const node = document.createElement('section');
    host.appendChild(node);

    const next = document.createElement('p');
    host.appendChild(next);
    const action = portal(node, true);
    expect(node.parentNode).toBe(document.body);

    action?.update(false);
    expect(node.parentNode).toBe(host);
    expect(node.nextSibling).toBe(next);

    action?.update(true);
    expect(node.parentNode).toBe(document.body);

    action?.destroy();
  });

  it('does not throw on the server (no document)', () => {
    vi.stubGlobal('document', undefined);
    try {
      const host = { appendChild: () => {}, remove: () => {} } as unknown as HTMLElement;
      const action = portal(host, true);
      expect(action).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});