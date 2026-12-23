// ============================================================================
//  Season states for tests, CONSTRUCTED rather than borrowed from the running
//  season.
//
//  The rule these exist to serve (CLAUDE.md): a test on the LIVE season may
//  assert structural things — every provenance is a known one, every fixture is
//  predictable, the page names its league — but never a property that the
//  calendar takes away. „No match played yet" and „every club still shares
//  rank 1" are true in August and false in September.
//
//  That is not a style point. `test.yml` is the deployment gate, so the day the
//  data moves past such an assumption is the day the site stops updating. It
//  has now happened twice:
//    * 2026-08-09  a `carried-forward > 0` assertion emptied when clubelo
//                  resumed publishing — four deploys died.
//    * 2026-08-15  the 2nd BL2 matchday separated the clubs, the shared-place
//                  caption correctly disappeared — three deploys died.
//  Both tests looked like coverage checks and were weather reports.
//
//  The longest-lived such assumption is „2026/27 is the running season": 14 tests
//  held it until the dress rehearsal of the season change (epic #108, 2.4) ran
//  the suite in the state of July 2027. They would have stopped the deployment on
//  the last matchday in May.
//
//  So: take the SHAPE of the committed season — real clubs, real fixture list,
//  real ids — and set the STATE here, where it is ours.
// ============================================================================

import { buildCurrentOutlook, targetsFromConfig, herbstmeisterAnchor } from "../../../../pipeline/src/artefacts.mjs";

/**
 * Every fixture unplayed, whatever the calendar says.
 *
 * Both goals are removed together. A half-defined fixture is its own bug class
 * and would wake the guard that exists for it.
 */
export function preSeason(season) {
  return {
    ...season,
    fixtures: season.fixtures.map(({ gh, ga, ...rest }) => ({ ...rest, finished: false })),
  };
}

/**
 * Matchday 1 played so that NO two clubs are indistinguishable: winner i wins
 * i:0, so goal difference alone separates every club. Everything after
 * matchday 1 is open.
 *
 * This is the state that ended the pre-season's all-share-rank-1 table, and the
 * one whose arrival broke the render tests.
 */
export function separated(season) {
  // Built on `preSeason` so an open fixture OMITS gh/ga rather than carrying
  // them as `undefined` — that is the shape `season.json` actually has, and a
  // constructed state that differs from the real one in shape is a trap for the
  // next reader even where no consumer tests key presence today.
  const open = preSeason(season);
  let n = 0;
  return {
    ...open,
    fixtures: open.fixtures.map((f) => (f.matchday === 1
      ? { ...f, finished: true, gh: ++n, ga: 0 }
      : f)),
  };
}

/**
 * The first `count` fixtures played, the rest open — for tests that need „some
 * results exist" without caring which.
 */
export function withPlayed(season, count, { gh = 1, ga = 0 } = {}) {
  const open = preSeason(season);
  return {
    ...open,
    fixtures: open.fixtures.map((f, i) => (i < count ? { ...f, finished: true, gh, ga } : f)),
  };
}

/**
 * Every fixture up to and including matchday `m` played, everything after it
 * open — the state „the season has reached matchday m, cleanly".
 *
 * Results vary by index so the table separates rather than collapsing into one
 * shared rank, which would make half the assertions vacuous.
 */
export function throughMatchday(season, m) {
  const open = preSeason(season);
  let n = 0;
  return {
    ...open,
    fixtures: open.fixtures.map((f) => (f.matchday <= m
      ? { ...f, finished: true, gh: (n++ % 4), ga: (n % 3) }
      : f)),
  };
}

/**
 * Matchdays 1..m played EXCEPT one fixture of matchday `hole` — a postponement.
 *
 * This is the state the completeness rule exists for (Brief 31): the calendar
 * has long passed matchday m, and the half-season is nonetheless not finished.
 * A view that gates on „current matchday > 17" passes here and is wrong.
 */
export function withPostponed(season, m, hole) {
  const full = throughMatchday(season, m);
  let dropped = false;
  return {
    ...full,
    fixtures: full.fixtures.map((f) => {
      if (dropped || f.matchday !== hole) return f;
      dropped = true;
      const { gh, ga, ...rest } = f;
      return { ...rest, finished: false };
    }),
  };
}

/**
 * The forecast that belongs to a constructed state.
 *
 * The committed outlook describes the committed results: next to a cleared
 * season it contradicts itself, and once the season is over it has no duels and
 * no upcoming match at all. So it is computed here, by the pipeline's own
 * function, on the committed ratings. Few runs: the tests ask what is on the
 * page, not what the fourth digit is.
 */
export function outlookFor(season, { league, ratings, config, params, runs = 2000 }) {
  const leagueConfig = config.leagues[league];
  return buildCurrentOutlook({
    seasonId: `${season.season}-${league}`,
    league,
    clubs: season.clubs.map((c) => ({ clubId: c.clubId, rating: ratings[c.clubId] })),
    fixtures: season.fixtures,
    params: params.params,
    targets: targetsFromConfig(leagueConfig),
    runs,
    rules: {
      pointsForWin: leagueConfig.pointsForWin,
      pointsForDraw: leagueConfig.pointsForDraw,
      criteria: leagueConfig.tiebreakCriteria,
    },
    impactTargets: leagueConfig.impactTargets ?? [],
    herbstmeisterUntilMatchday: herbstmeisterAnchor(leagueConfig),
  });
}
