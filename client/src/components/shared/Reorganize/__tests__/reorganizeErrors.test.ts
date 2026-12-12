import { ReorganizeRequiredError, toReorganizeRequired } from '../reorganizeErrors';

const CHANGE = { kind: 'channel' as const, channelId: 'UC1', subFolder: 'TV Shows' };
const axiosError = (status: number, data: unknown) => ({ isAxiosError: true, message: 'Request failed', response: { status, data } });

describe('reorganizeErrors', () => {
  test('turns a 409 REORGANIZE_REQUIRED refusal into a ReorganizeRequiredError with its change', () => {
    const err = toReorganizeRequired(axiosError(409, {
      error: 'This channel has downloaded videos. Review the move to switch it.', code: 'REORGANIZE_REQUIRED', change: CHANGE,
    }));

    expect(err).toBeInstanceOf(ReorganizeRequiredError);
    expect(err).toBeInstanceOf(Error);
    expect(err?.change).toEqual(CHANGE);
    expect(err?.message).toBe('This channel has downloaded videos. Review the move to switch it.');
  });

  test("carries a change to a channel's shows as the server sent it", () => {
    const titleChange = {
      kind: 'titleShows' as const,
      channelId: 'UC2',
      shows: [{ id: 4, name: 'Recaps', patterns: [{ text: 'Recap {episode}', kind: 'simple' as const, seasonSource: 'fixed' as const, seasonFixed: 1, episodeSource: 'title' as const }] }],
      overrides: [{ youtubeId: 'abc123def45', showId: 4, season: 1, episode: 3 }],
    };
    const err = toReorganizeRequired(axiosError(409, {
      error: 'Downloaded videos of this channel move with this change. Review the move first.', code: 'REORGANIZE_REQUIRED', change: titleChange,
    }));

    expect(err?.change).toEqual(titleChange);
    expect(err?.message).toBe('Downloaded videos of this channel move with this change. Review the move first.');
  });

  test('finds nothing in a 409 with another code', () => {
    expect(toReorganizeRequired(axiosError(409, { error: 'Busy', code: 'REORGANIZE_RUNNING' }))).toBeNull();
  });

  test('finds nothing in a REORGANIZE_REQUIRED body without a change', () => {
    expect(toReorganizeRequired(axiosError(409, { error: 'Review', code: 'REORGANIZE_REQUIRED' }))).toBeNull();
  });

  test('finds nothing in another status', () => {
    expect(toReorganizeRequired(axiosError(400, { error: 'Review', code: 'REORGANIZE_REQUIRED', change: CHANGE }))).toBeNull();
  });

  test('finds nothing in an error that is not a request error', () => {
    expect(toReorganizeRequired(new Error('network'))).toBeNull();
    expect(toReorganizeRequired(null)).toBeNull();
    expect(toReorganizeRequired('409')).toBeNull();
  });

  test('keeps a fallback message when the body has no text', () => {
    const err = toReorganizeRequired(axiosError(409, { code: 'REORGANIZE_REQUIRED', change: CHANGE }));

    expect(err?.message).toBe('This change moves downloaded videos. Review the move first.');
  });
});
