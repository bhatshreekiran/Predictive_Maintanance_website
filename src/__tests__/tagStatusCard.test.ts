import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TagStatusCard } from '../features/dashboard/TagStatusCard';

describe('TagStatusCard component states', () => {
  it('renders active tag state with bits, decimal, hex, and placeholders', () => {
    const html = renderToStaticMarkup(
      TagStatusCard({
        tag: {
          value: 10,
          ts: '2026-11-13T12:00:00Z',
          is_last_known: false,
        },
        isStoppedOrOffline: false,
      }),
    );

    expect(html).toContain('Analog Physical AI Tag');
    expect(html).toContain('Tag 10');
    expect(html).toContain('1010'); // bits
    expect(html).toContain('0xA');  // hex
    expect(html).toContain('Meaning not yet defined');
    expect(html).not.toContain('Last known tag');
    expect(html).not.toContain('dimmed');
    expect(html).toContain('bit-set'); // for 1s
    expect(html).toContain('bit-clear'); // for 0s
  });

  it('renders "Last known tag" pill and dimmed appearance when machine is stopped/offline', () => {
    const html = renderToStaticMarkup(
      TagStatusCard({
        tag: {
          value: 5,
          ts: '2026-11-13T11:45:00Z',
          is_last_known: true,
        },
        isStoppedOrOffline: true,
      }),
    );

    expect(html).toContain('dimmed');
    expect(html).toContain('Last known tag');
    expect(html).toContain('Tag 5');
    expect(html).toContain('0101');
    expect(html).toContain('0x5');
  });

  it('renders "No tag data" empty state when tag is null', () => {
    const html = renderToStaticMarkup(
      TagStatusCard({
        tag: null,
        isStoppedOrOffline: false,
      }),
    );

    expect(html).toContain('No tag data');
    expect(html).toContain('No tag transmitted by sensor in lookback window.');
    expect(html).toContain('Meaning not yet defined');
    expect(html).not.toContain('bit-boxes-row');
  });
});
