import type { Stop } from "../years/types";
import type { Anime } from "./anime";
import { type Lang, seasonNames } from "./i18n";
import { groupBySeason, SEASONS } from "./seasons";

/** The line's anime in station order, grouped by the season they sit in. */
export const lineSeasons = (anime: Anime[]) =>
	groupBySeason(anime.map((a) => ({ ...a, season: a.meta.season })));

/** The 3D scene and the HTML stops must stay in the same order: stop i = scroll screen i. */
export function lineStops(anime: Anime[], lang: Lang): Stop[] {
	const seasons = lineSeasons(anime);
	return [
		{ kind: "intro", season: seasons[0]?.season ?? SEASONS[0] },
		...seasons.flatMap(({ season, items }): Stop[] => [
			{ kind: "season", season, label: seasonNames[lang][season] },
			...items.map(
				(a): Stop => ({
					kind: "station",
					season,
					slug: a.slug,
					title: a.info.title,
					titleJapanese: a.info.titleJapanese,
					image: a.info.image,
				}),
			),
		]),
	];
}
