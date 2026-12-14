import { describe, expect, it } from 'vitest';
import { groupEvents } from '../../src/lib/keyword-quality/group-events.js';
import { FakeEmbedder } from '../fakes/fake-embedder.js';
import { ANCHOR_EXTRA_THRESHOLD, EVENT_THRESHOLD } from '../../src/lib/keyword-quality/config.js';

const A = [1, 0, 0];
const A2 = [1, 0.05, 0];
const B = [0, 1, 0];

describe('groupEvents', () => {
  it('groups texts about one event and labels it with the keyword in most members', async () => {
    const e = new FakeEmbedder({ t0: A, t1: A2, t2: A, t3: A2 });
    const r = await groupEvents(
      ['t0', 't1', 't2', 't3'],
      [['ngày của phở', 'khách chọn phở'], ['ngày của phở'], ['triệu tô phở', 'ngày của phở'], ['hội phở 2026', 'triệu tô phở']],
      e,
    );
    expect(r.topicsPerText).toEqual([['ngày của phở'], ['ngày của phở'], ['ngày của phở'], ['ngày của phở']]);
    expect(r.groups).toEqual([{ label: 'ngày của phở', members: [0, 1, 2, 3] }]);
  });

  it('does not link similar texts that share no keyword', async () => {
    const e = new FakeEmbedder({ t0: A, t1: A });
    const topics = [['x'], ['y']];
    const r = await groupEvents(['t0', 't1'], topics, e);
    expect(r.topicsPerText).toEqual(topics);
    expect(r.groups).toEqual([]);
  });

  it('does not link texts sharing a keyword when below threshold', async () => {
    const e = new FakeEmbedder({ t0: A, t1: B });
    const topics = [['x'], ['x']];
    const r = await groupEvents(['t0', 't1'], topics, e);
    expect(r.topicsPerText).toEqual(topics);
    expect(r.groups).toEqual([]);
  });

  it('connects a chain through shared keywords', async () => {
    const e = new FakeEmbedder({ t0: A, t1: A2, t2: A });
    const r = await groupEvents(['t0', 't1', 't2'], [['x'], ['x', 'y'], ['y']], e, { threshold: 0.9 });
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].members).toEqual([0, 1, 2]);
  });

  it('leaves texts outside any group untouched', async () => {
    const e = new FakeEmbedder({ t0: A, t1: A2, t2: B });
    const r = await groupEvents(['t0', 't1', 't2'], [['x'], ['x'], ['z', 'w']], e);
    expect(r.topicsPerText[2]).toEqual(['z', 'w']);
    expect(r.groups).toEqual([{ label: 'x', members: [0, 1] }]);
  });

  it('never groups a text with no topics', async () => {
    const e = new FakeEmbedder({ t0: A, t1: A, t2: A });
    const r = await groupEvents(['t0', 't1', 't2'], [['x'], [], ['x']], e);
    expect(r.topicsPerText[1]).toEqual([]);
    expect(r.groups).toEqual([{ label: 'x', members: [0, 2] }]);
  });

  it('breaks label ties by name-likeness, then length, then first appearance', async () => {
    const mk = () => new FakeEmbedder({ t0: A, t1: A });
    const texts = ['t0', 't1'];
    const topics = [['abc', 'de'], ['abc', 'de']];
    const named = await groupEvents(texts, topics, mk(), { isNameLike: (k) => k === 'abc' });
    expect(named.groups[0].label).toBe('abc');
    const shorter = await groupEvents(texts, topics, mk());
    expect(shorter.groups[0].label).toBe('de');
    const eq = await groupEvents(texts, [['bb', 'aa'], ['aa', 'bb']], mk());
    expect(eq.groups[0].label).toBe('bb');
  });

  it('uses labelFromMembers when it returns a label, falling back to keyword choice otherwise', async () => {
    const topics = [['52 tỷ đồng'], ['52 tỷ đồng']];
    const named = await groupEvents(['t0', 't1'], topics, new FakeEmbedder({ t0: A, t1: A }), {
      labelFromMembers: (members) => (members.length === 2 ? 'trúng vietlott 52 tỷ đồng' : null),
    });
    expect(named.topicsPerText).toEqual([['trúng vietlott 52 tỷ đồng'], ['trúng vietlott 52 tỷ đồng']]);
    expect(named.groups).toEqual([{ label: 'trúng vietlott 52 tỷ đồng', members: [0, 1] }]);

    const fallback = await groupEvents(['t0', 't1'], topics, new FakeEmbedder({ t0: A, t1: A }), {
      labelFromMembers: () => null,
    });
    expect(fallback.groups).toEqual([{ label: '52 tỷ đồng', members: [0, 1] }]);
  });

  it('links similar texts that share a name anchor even without a shared keyword', async () => {
    const r = await groupEvents(['t0', 't1'], [['x'], ['y']], new FakeEmbedder({ t0: A, t1: A }), {
      anchorsPerText: [['tăng duy tân'], ['tăng duy tân']],
    });
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].members).toEqual([0, 1]);
  });

  it('does not link on a shared anchor when below threshold', async () => {
    const r = await groupEvents(['t0', 't1'], [['x'], ['y']], new FakeEmbedder({ t0: A, t1: B }), {
      anchorsPerText: [['tăng duy tân'], ['tăng duy tân']],
    });
    expect(r.groups).toEqual([]);
  });

  // Formulaic headlines naming the same leader are different events; an
  // anchor-only link needs more similarity than a keyword link.
  it('requires a higher similarity for an anchor-only link', async () => {
    const at = (cos: number) => [cos, Math.sqrt(1 - cos * cos), 0];
    const between = EVENT_THRESHOLD + ANCHOR_EXTRA_THRESHOLD / 2;
    const above = EVENT_THRESHOLD + ANCHOR_EXTRA_THRESHOLD + 0.005;
    const anchorsPerText = [['phạm minh chính'], ['phạm minh chính']];
    const low = await groupEvents(['t0', 't1'], [['x'], ['y']], new FakeEmbedder({ t0: A, t1: at(between) }), { anchorsPerText });
    expect(low.groups).toEqual([]);
    const kw = await groupEvents(['t0', 't1'], [['x'], ['x']], new FakeEmbedder({ t0: A, t1: at(between) }), { anchorsPerText });
    expect(kw.groups).toHaveLength(1);
    const high = await groupEvents(['t0', 't1'], [['x'], ['y']], new FakeEmbedder({ t0: A, t1: at(above) }), { anchorsPerText });
    expect(high.groups).toHaveLength(1);
  });

  it('ignores anchors whose length does not match the texts', async () => {
    const r = await groupEvents(['t0', 't1'], [['x'], ['y']], new FakeEmbedder({ t0: A, t1: A }), {
      anchorsPerText: [['tăng duy tân']],
    });
    expect(r.groups).toEqual([]);
  });

  it('embeds texts in one call', async () => {
    const e = new FakeEmbedder({ t0: A, t1: A });
    await groupEvents(['t0', 't1'], [['x'], ['x']], e);
    expect(e.calls.length).toBe(1);
  });

  it('skips embedding when fewer than 2 texts have topics', async () => {
    const e = new FakeEmbedder({});
    const r = await groupEvents(['t0', 't1'], [['x'], []], e);
    expect(e.calls.length).toBe(0);
    expect(r.groups).toEqual([]);
  });
});
