// @ts-check
// Which grid and insets apply to a screen, from the ordered `screens` rules, and which screen
// lies next to it. Pure, with no hs.* calls, so it runs under node --test.

/** @typedef {import("./geometry.js").Grid} Grid */
/** @typedef {import("./geometry.js").Insets} Insets */

/**
 * What a string rule is matched against: the screen's name, its UUID, and its full size in
 * points, as `"WxH"` after rounding.
 * @typedef {{name: string, uuid: string, w: number, h: number}} ScreenInfo
 */

/**
 * @template S The screen object a predicate receives
 * @typedef {object} ScreenRule
 * @property {string | ((screen: S) => boolean)} match A screen name, UUID or `"WxH"`
 *   resolution, or a predicate
 * @property {Grid} [grid] The grid for matching screens; the default grid if left out
 * @property {Insets} [insets] Space to leave free at the screen's edges
 */

/**
 * @template S
 * @param {ScreenRule<S>["match"]} match
 * @param {ScreenInfo} info
 * @param {S} screen
 */
function matches(match, info, screen) {
    if (typeof match === "function") return match(screen)
    return match === info.name
        || match === info.uuid
        || match === `${Math.round(info.w)}x${Math.round(info.h)}`
}

/**
 * The grid and insets of the first rule that matches the screen.
 * @template S
 * @param {ScreenRule<S>[]} rules
 * @param {Grid} defaultGrid Used when no rule matches, or the matching rule has no grid
 * @param {ScreenInfo} info
 * @param {S} screen Passed to predicate rules
 * @returns {{grid: Grid, insets: Insets | undefined}}
 */
function resolveLayout(rules, defaultGrid, info, screen) {
    const rule = rules.find(r => matches(r.match, info, screen))
    return { grid: rule?.grid ?? defaultGrid, insets: rule?.insets }
}

/**
 * The screen next to a screen in a direction.
 * @param {HSScreen} screen
 * @param {import("./geometry.js").Direction} direction
 * @returns {HSScreen | null}
 */
function neighbour(screen, direction) {
    switch (direction) {
        case "left": return screen.toWest()
        case "right": return screen.toEast()
        case "up": return screen.toNorth()
        case "down": return screen.toSouth()
    }
}

module.exports = { resolveLayout, neighbour }
