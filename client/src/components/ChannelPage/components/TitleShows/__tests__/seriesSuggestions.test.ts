import { detectSeries } from '../seriesSuggestions';

const EN_DASH = '\u2013';

const FINAL_LIFE = [
  'Final Life: Episode 7 - THE SIEGE!',
  'Final Life: Episode 8 - The Long Night',
  'Final Life: Episode 9 - Endgame',
];
const HERMITCRAFT_10 = [
  'Hermitcraft 10: Episode 43 - The Big Build',
  'Hermitcraft 10: Episode 44 - Moving Day',
];
const HERMITCRAFT_9 = [
  'Hermitcraft 9: Episode 1 - A New Start',
  'Hermitcraft 9: Episode 2 - Base Ideas',
];

describe('detectSeries', () => {
  test('finds a series and writes its pattern with the episode title', () => {
    expect(detectSeries(FINAL_LIFE)).toEqual([{
      name: 'Final Life',
      count: 3,
      example: 'Final Life: Episode 7 - THE SIEGE!',
      pattern: '^Final Life: Episode {episode} - {title}',
      seasonSource: 'fixed',
    }]);
  });

  test('keeps the number of a name that occurs with one number only', () => {
    expect(detectSeries(HERMITCRAFT_10)).toEqual([expect.objectContaining({
      name: 'Hermitcraft 10',
      count: 2,
      pattern: '^Hermitcraft 10: Episode {episode} - {title}',
      seasonSource: 'fixed',
    })]);
  });

  test('reads names that differ only in their number as the seasons of one series', () => {
    expect(detectSeries([...HERMITCRAFT_10, ...HERMITCRAFT_9])).toEqual([expect.objectContaining({
      name: 'Hermitcraft',
      count: 4,
      pattern: '^Hermitcraft {season}: Episode {episode} - {title}',
      seasonSource: 'title',
    })]);
  });

  test('joins a season with a single title to its siblings', () => {
    expect(detectSeries([...HERMITCRAFT_10, HERMITCRAFT_9[0]])).toEqual([expect.objectContaining({
      name: 'Hermitcraft', count: 3, seasonSource: 'title',
    })]);
  });

  test('does not read a number past the highest season as a season', () => {
    const titles = [
      'Minecraft 2024: Episode 1 - Spawn', 'Minecraft 2024: Episode 2 - Farm',
      'Minecraft 2025: Episode 1 - Spawn', 'Minecraft 2025: Episode 2 - Farm',
    ];
    expect(detectSeries(titles).map((series) => series.name)).toEqual(['Minecraft 2024', 'Minecraft 2025']);
  });

  test('finds every series of a channel that mixes several with loose videos, largest first', () => {
    const titles = [
      ...FINAL_LIFE,
      ...HERMITCRAFT_10,
      ...HERMITCRAFT_9,
      'Build Battle #12',
      'Build Battle #13',
      'I built a castle in 24 hours',
      'Q&A with the hermits',
      'Minecraft but every block is lava',
    ];
    expect(detectSeries(titles).map(({ name, count }) => [name, count])).toEqual([
      ['Hermitcraft', 4],
      ['Final Life', 3],
      ['Build Battle', 2],
    ]);
  });

  test('orders series of the same size by name', () => {
    const titles = ['Zoo Tycoon Part 1', 'Zoo Tycoon Part 2', 'Ark Part 1', 'Ark Part 2'];
    expect(detectSeries(titles).map((series) => series.name)).toEqual(['Ark', 'Zoo Tycoon']);
  });

  test('reads season and episode from S2E5', () => {
    expect(detectSeries(['Survival S2E5 - Into the Cave', 'Survival S2E6 - The Nether'])).toEqual([expect.objectContaining({
      name: 'Survival', pattern: '^Survival S{season}E{episode} - {title}', seasonSource: 'title',
    })]);
  });

  test('reads season and episode from Season 2 Episode 5', () => {
    expect(detectSeries(['Life Series Season 2 Episode 5', 'Life Series Season 2, Episode 6', 'Life Series Season 3 Episode 1'])).toEqual([
      expect.objectContaining({
        name: 'Life Series', count: 2, pattern: '^Life Series Season {season} Episode {episode}', seasonSource: 'title',
      }),
    ]);
  });

  test('reads an episode letter right after a season', () => {
    expect(detectSeries(['Skyblock S1 E4', 'Skyblock S1 E5'])).toEqual([expect.objectContaining({
      name: 'Skyblock', pattern: '^Skyblock S{season} E{episode}',
    })]);
  });

  test('does not read a lone E with a number as an episode', () => {
    expect(detectSeries(['Gaming E3 reveal', 'Gaming E4 reveal'])).toEqual([]);
  });

  test('reads Ep. 12', () => {
    expect(detectSeries(['Modded Ep. 12: Rockets', 'Modded Ep. 13: Trains'])).toEqual([expect.objectContaining({
      name: 'Modded', pattern: '^Modded Ep. {episode}: {title}',
    })]);
  });

  test('reads Ep 12', () => {
    expect(detectSeries(['Modded Ep 12', 'Modded Ep 13'])).toEqual([expect.objectContaining({
      name: 'Modded', pattern: '^Modded Ep {episode}',
    })]);
  });

  test('reads #12', () => {
    expect(detectSeries(['Build Battle #12', 'Build Battle #13'])).toEqual([expect.objectContaining({
      name: 'Build Battle', pattern: '^Build Battle #{episode}', seasonSource: 'fixed',
    })]);
  });

  test('reads Part 3 and Pt. 3', () => {
    expect(detectSeries(['The Heist Part 3', 'The Heist Part 4', 'Escape Pt. 1', 'Escape Pt. 2']).map((series) => series.pattern)).toEqual([
      '^Escape Pt. {episode}',
      '^The Heist Part {episode}',
    ]);
  });

  test('keeps an en dash separator as written', () => {
    const titles = [`Final Life ${EN_DASH} Episode 7 ${EN_DASH} THE SIEGE`, `Final Life ${EN_DASH} Episode 8 ${EN_DASH} Night`];
    expect(detectSeries(titles)).toEqual([expect.objectContaining({
      name: 'Final Life', pattern: `^Final Life ${EN_DASH} Episode {episode} ${EN_DASH} {title}`,
    })]);
  });

  test('writes a separator without spaces as written', () => {
    expect(detectSeries(['Vault Episode 1: Open', 'Vault Episode 2: Shut'])).toEqual([expect.objectContaining({
      pattern: '^Vault Episode {episode}: {title}',
    })]);
  });

  test('takes nothing from a title that starts with its episode', () => {
    expect(detectSeries(['Episode 5 of the madness', 'Episode 6 of the madness'])).toEqual([]);
  });

  test('does not read words that only contain a marker as one', () => {
    expect(detectSeries(['Step 5 to fame', 'Step 6 to fame', 'Pepper 2 recipes', 'Pepper 3 recipes', 'Episodes 4 ranked', 'Episodes 5 ranked'])).toEqual([]);
  });

  test('does not read a number glued to letters as an episode', () => {
    expect(detectSeries(['Cave Episode 5x', 'Cave Episode 6x', 'Cave Part 2b', 'Cave Part 3b'])).toEqual([]);
  });

  test('reads ASCII digits only', () => {
    expect(detectSeries(['Saga Episode \u0661', 'Saga Episode \u0662'])).toEqual([]);
  });

  test('groups names that differ in case or spacing, written as most titles write them', () => {
    const titles = ['Final Life: Episode 1', 'final life: episode 2', 'Final  Life: Episode 3', 'Final Life: Episode 4'];
    expect(detectSeries(titles)).toEqual([expect.objectContaining({
      name: 'Final Life', count: 4, pattern: '^Final Life: Episode {episode}',
    })]);
  });

  test('adds no episode title when one title of the series has none', () => {
    expect(detectSeries(['Final Life: Episode 7 - THE SIEGE!', 'Final Life: Episode 8'])).toEqual([expect.objectContaining({
      pattern: '^Final Life: Episode {episode}',
    })]);
  });

  test('adds no episode title when the titles separate it differently', () => {
    expect(detectSeries(['Final Life: Episode 7 - THE SIEGE!', 'Final Life: Episode 8: Night'])).toEqual([expect.objectContaining({
      pattern: '^Final Life: Episode {episode}',
    })]);
  });

  test('counts only the titles the pattern of the most common spelling matches', () => {
    const titles = ['Final Life: Episode 7', 'Final Life: Ep. 8', 'Final Life: Episode 9'];
    expect(detectSeries(titles)).toEqual([expect.objectContaining({
      name: 'Final Life', count: 2, example: 'Final Life: Episode 7', pattern: '^Final Life: Episode {episode}',
    })]);
  });

  test('offers nothing for a name the simple syntax cannot write', () => {
    expect(detectSeries(['Top*Secret Episode 1', 'Top*Secret Episode 2', '{Live} Episode 1', '{Live} Episode 2'])).toEqual([]);
  });

  test('reads names glued to their number as seasons too', () => {
    expect(detectSeries(['Hermitcraft9: Episode 1 - A', 'Hermitcraft10: Episode 2 - B'])).toEqual([expect.objectContaining({
      name: 'Hermitcraft', pattern: '^Hermitcraft{season}: Episode {episode} - {title}', seasonSource: 'title',
    })]);
  });

  test('keeps a version number as part of the name', () => {
    const titles = ['Minecraft 1.20 Episode 3', 'Minecraft 1.20 Episode 4', 'Minecraft 1.21 Episode 1', 'Minecraft 1.21 Episode 2'];
    expect(detectSeries(titles).map((series) => [series.name, series.pattern])).toEqual([
      ['Minecraft 1.20', '^Minecraft 1.20 Episode {episode}'],
      ['Minecraft 1.21', '^Minecraft 1.21 Episode {episode}'],
    ]);
  });

  test('keeps a date as part of the name', () => {
    const titles = ['Stream 12/05 Part 1', 'Stream 12/05 Part 2', 'Stream 12/06 Part 1', 'Stream 12/06 Part 2'];
    expect(detectSeries(titles).map((series) => series.name)).toEqual(['Stream 12/05', 'Stream 12/06']);
  });

  test('joins numbered names after a word whatever follows the number, offering the most common way', () => {
    const titles = ['Hermitcraft 9: Episode 1', 'Hermitcraft 9: Episode 2', 'Hermitcraft 10 - Ep 1', 'Hermitcraft 10 - Ep 2'];
    expect(detectSeries(titles)).toEqual([expect.objectContaining({
      name: 'Hermitcraft', count: 2, pattern: '^Hermitcraft {season}: Episode {episode}', seasonSource: 'title',
    })]);
  });

  test('joins numbered sequels and lists as seasons too: the titles cannot tell them apart', () => {
    const titles = ['Dark Souls 2 Episode 1', 'Dark Souls 2 Episode 2', 'Dark Souls 3 Episode 1', 'Top 5 Episode 1', 'Top 10 Episode 1'];
    expect(detectSeries(titles).map((series) => [series.name, series.pattern])).toEqual([
      ['Dark Souls', '^Dark Souls {season} Episode {episode}'],
      ['Top', '^Top {season} Episode {episode}'],
    ]);
  });

  test('ignores a number in the name when the marker carries its own season', () => {
    const titles = ['Hermitcraft 9 S1E1', 'Hermitcraft 9 S1E2', 'Hermitcraft 10 S1E1', 'Hermitcraft 10 S1E2'];
    expect(detectSeries(titles).map((series) => [series.name, series.pattern])).toEqual([
      ['Hermitcraft 10', '^Hermitcraft 10 S{season}E{episode}'],
      ['Hermitcraft 9', '^Hermitcraft 9 S{season}E{episode}'],
    ]);
  });

  test('drops the leading whitespace of a title from the pattern', () => {
    expect(detectSeries(['  Final Life: Episode 1', '  Final Life: Episode 2'])).toEqual([expect.objectContaining({
      pattern: '^Final Life: Episode {episode}',
    })]);
  });

  test('offers a pattern of up to 500 characters, and none longer', () => {
    const titlesOf = (name: string) => [`${name} Episode 1`, `${name} Episode 2`];
    // '^' + name + ' Episode ' + '{episode}'
    expect(detectSeries(titlesOf('A'.repeat(481))).map((series) => series.pattern.length)).toEqual([500]);
    expect(detectSeries(titlesOf('A'.repeat(482)))).toEqual([]);
  });

  describe('a # between the marker word and its number', () => {
    test.each([
      [['Show Episode #5', 'Show Episode #6'], 'Show', '^Show Episode #{episode}'],
      [['Show Ep. #5', 'Show Ep. #6'], 'Show', '^Show Ep. #{episode}'],
      [['Show Part #2', 'Show Part #3'], 'Show', '^Show Part #{episode}'],
      [['Show Episode#5', 'Show Episode#6'], 'Show', '^Show Episode#{episode}'],
      [['Show Season 2 Episode #5', 'Show Season 2 Episode #6'], 'Show', '^Show Season {season} Episode #{episode}'],
    ])('reads %j as one marker', (titles, name, pattern) => {
      expect(detectSeries(titles)).toEqual([expect.objectContaining({ name, pattern })]);
    });

    test('leaves no series name in "<title> - Episode #N"', () => {
      expect(detectSeries([`A ${EN_DASH} Episode #1`, `B ${EN_DASH} Episode #2`])).toEqual([]);
    });

    test('reads it in a series named after the episode title', () => {
      expect(detectSeries(['Pilot - Some Show Episode #1', 'Second - Some Show Episode #2'])).toEqual([expect.objectContaining({
        name: 'Some Show', pattern: '^{title} - Some Show Episode #{episode}',
      })]);
    });
  });

  test('offers nothing for a single title', () => {
    expect(detectSeries(['Final Life: Episode 7 - THE SIEGE!'])).toEqual([]);
  });

  test('offers nothing for no titles', () => {
    expect(detectSeries([])).toEqual([]);
  });
});

const EM_DASH = '\u2014';
const BLARK = [
  'Chimpy\u2019s Revenge - Blark and Son (Season 2, Ep. 8)',
  'Meet Mr. Pockets - Blark and Son (Season 2, Ep. 7)',
  'Keep Blark Out - Blark and Son (Season 2, Ep. 5)',
  'Son Swap - Blark and Son (Season 2, Ep. 4)',
  'Date Night - Blark and Son (Season 2, Ep. 3)',
  'Chimpy Strikes Back - Blark and Son (Season 2, Ep. 8)',
  'Behind the Scenes of Blark and Son Season 2',
];

// The simple syntax as the server compiles it (server/modules/tvShows/patternCompiler.js), for these tests only.
function patternRegex(pattern: string): RegExp {
  const body = pattern.replace(/^\^/, '');
  const tokens = body.split(/(\{[a-z_]+\}|\s+)/).filter(Boolean);
  const source = tokens.map((token, index) => {
    if (/^\s+$/.test(token)) return '\\s+';
    if (token === '{title}') return index === tokens.length - 1 ? '(.+)$' : '(.+?)';
    if (/^\{[a-z_]+\}$/.test(token)) return '([0-9]+)';
    return token.replace(/[\\.^$*+?{}[\]|()]/g, '\\$&');
  }).join('');
  return new RegExp(`^${source}`, 'i');
}

describe('detectSeries, series named after each episode\'s title', () => {
  const matchedBy = (titles: string[]) => detectSeries(titles).map((series) => [
    series.name, series.count, titles.filter((title) => patternRegex(series.pattern).test(title)).length,
  ]);

  test('finds the series after the episode title and writes its pattern', () => {
    expect(detectSeries(BLARK)).toEqual([{
      name: 'Blark and Son',
      count: 6,
      example: BLARK[0],
      pattern: '^{title} - Blark and Son (Season {season}, Ep. {episode})',
      seasonSource: 'title',
    }]);
  });

  test('offers patterns that match exactly the titles they count', () => {
    const titles = [...BLARK, ...FINAL_LIFE, 'Pilot | Some Show Ep. 1', 'Second | Some Show Ep. 2', 'Build Battle #12', 'Build Battle #13'];
    expect(matchedBy(titles)).toEqual([
      ['Blark and Son', 6, 6],
      ['Final Life', 3, 3],
      ['Build Battle', 2, 2],
      ['Some Show', 2, 2],
    ]);
  });

  test('reads a series with an episode number only', () => {
    expect(detectSeries(['Pilot | Some Show Ep. 1', 'Second | Some Show Ep. 2'])).toEqual([expect.objectContaining({
      name: 'Some Show', count: 2, pattern: '^{title} | Some Show Ep. {episode}', seasonSource: 'fixed',
    })]);
  });

  test('reads a colon as the separator', () => {
    expect(detectSeries(['The Heist: Crime Time Part 1', 'Getaway: Crime Time Part 2'])).toEqual([expect.objectContaining({
      name: 'Crime Time', pattern: '^{title}: Crime Time Part {episode}',
    })]);
  });

  test.each([EN_DASH, EM_DASH])('keeps a %p separator as written', (dash) => {
    expect(detectSeries([`Pilot ${dash} Some Show Ep. 1`, `Second ${dash} Some Show Ep. 2`])).toEqual([expect.objectContaining({
      name: 'Some Show', pattern: `^{title} ${dash} Some Show Ep. {episode}`,
    })]);
  });

  test('splits at the last separator before the marker', () => {
    expect(detectSeries(['Foo - Bar - Some Show Ep. 1', 'Baz: Qux - Some Show Ep. 2'])).toEqual([expect.objectContaining({
      name: 'Some Show', count: 2, pattern: '^{title} - Some Show Ep. {episode}',
    })]);
  });

  test('needs two different numbers: first parts of different games are no series', () => {
    expect(detectSeries(['Dark Souls - Blind Run Part 1', 'Elden Ring - Blind Run Part 1', 'Sekiro - Blind Run Part 1'])).toEqual([]);
  });

  test.each([' (2023)', ' | Full Episode | Channel'])('appends no text after the episode but closing brackets (%p)', (after) => {
    expect(detectSeries([`A - Show Ep. 1${after}`, `B - Show Ep. 2${after}`])).toEqual([expect.objectContaining({
      pattern: '^{title} - Show Ep. {episode}',
    })]);
  });

  test.each([
    [['A - Pt #1', 'B - Pt #2']],
    [['A - Season #1', 'B - Season #2']],
    [['A - ep. #1', 'B - ep. #2']],
  ])('offers no series named only by a marker word (%j)', (titles) => {
    expect(detectSeries(titles)).toEqual([]);
  });

  test('offers a series whose name only starts with a marker word', () => {
    expect(detectSeries(['A - Season Finale Part 1', 'B - Season Finale Part 2'])).toEqual([expect.objectContaining({
      name: 'Season Finale', pattern: '^{title} - Season Finale Part {episode}',
    })]);
  });

  test('does not split at a hyphen inside a word', () => {
    expect(detectSeries(['Peter Spider-Man Ep. 1', 'Miles Spider-Man Ep. 2'])).toEqual([]);
  });

  test('needs two different episode titles', () => {
    expect(detectSeries(['Top*Pilot - Some Show Ep. 1', 'top*pilot - Some Show Ep. 2'])).toEqual([]);
    expect(detectSeries(['Top*Pilot - Some Show Ep. 1', 'Other - Some Show Ep. 2'])).toEqual([expect.objectContaining({
      name: 'Some Show', count: 2,
    })]);
  });

  test('adds no text after the episode when the titles write it differently', () => {
    expect(detectSeries(['Pilot - Some Show (Ep. 1)', 'Second - Some Show (Ep. 2) extra'])).toEqual([expect.objectContaining({
      pattern: '^{title} - Some Show (Ep. {episode}',
    })]);
  });

  test('does not offer a title a series before the marker already takes', () => {
    const titles = ['Recap - Final Life Episode 1', 'Recap - Final Life Episode 2', 'Intro - Final Life Episode 3'];
    expect(detectSeries(titles).map(({ name, count }) => [name, count])).toEqual([['Recap - Final Life', 2]]);
  });

  test('keeps the series before the marker when both forms find one name', () => {
    const titles = ['Some Show Ep. 1', 'Some Show Ep. 2', 'Pilot - Some Show Ep. 3', 'Second - Some Show Ep. 4'];
    expect(detectSeries(titles)).toEqual([expect.objectContaining({ name: 'Some Show', count: 2, pattern: '^Some Show Ep. {episode}' })]);
  });

  test('orders both forms together, largest first', () => {
    const titles = [...FINAL_LIFE, ...BLARK, 'Build Battle #12', 'Build Battle #13'];
    expect(detectSeries(titles).map(({ name, count }) => [name, count])).toEqual([
      ['Blark and Son', 6], ['Final Life', 3], ['Build Battle', 2],
    ]);
  });

  test('offers nothing for a series name the simple syntax cannot write', () => {
    expect(detectSeries(['Pilot - Some*Show Ep. 1', 'Second - Some*Show Ep. 2', 'Pilot - {Live} Ep. 1', 'Second - {Live} Ep. 2'])).toEqual([]);
  });

  test('offers a pattern of up to 500 characters, and none longer', () => {
    const titlesOf = (name: string) => [`Pilot - ${name} Ep. 1`, `Second - ${name} Ep. 2`];
    // '^{title} - ' + name + ' Ep. ' + '{episode}'
    expect(detectSeries(titlesOf('A'.repeat(475))).map((series) => series.pattern.length)).toEqual([500]);
    expect(detectSeries(titlesOf('A'.repeat(476)))).toEqual([]);
  });
});
