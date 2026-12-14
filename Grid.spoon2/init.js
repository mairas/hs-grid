// @ts-check
/**
 * Places windows on a grid, as Hammerspoon 1's `hs.grid` did.
 *
 * Each screen is divided into `grid.cols` × `grid.rows` cells, and a window is placed on a
 * rectangle of cells, `{x, y, w, h}` in cell units from the top left. Windows keep `margin`
 * points from the screen's edges, and adjacent windows sit one `margin` apart. `screens` gives
 * particular screens their own grid, or space to leave free at their edges.
 *
 * The methods act on the focused window unless they're given one. The `bindings` let you put
 * the common moves on hotkeys; there are no default hotkeys.
 *
 * `show()` opens an overlay on the focused window's screen with a hint key in each cell: press
 * two hints to place the window on the cells between them. Arrows extend the selection after the
 * first hint, or move the window to the next screen before it; Return places the selection,
 * Delete clears it, Space maximizes the window or restores it, Tab and shift-Tab move on to the
 * next or previous window, and Escape closes the overlay. Switching to another app closes it too.
 *
 * @example
 * hs.spoons.use("Grid", {
 *     config: {
 *         grid: { cols: 6, rows: 4 },
 *         margin: 6,
 *         screens: [
 *             { match: "Built-in Retina Display", grid: { cols: 4, rows: 2 } },
 *             { match: "2560x1440", insets: { top: 30 } },
 *         ],
 *     },
 *     hotkeys: {
 *         show: [["cmd", "alt", "ctrl"], "g"],
 *         snap: [["cmd", "alt", "ctrl"], "s"],
 *         pushLeft: [["cmd", "alt", "ctrl"], "left"],
 *         pushRight: [["cmd", "alt", "ctrl"], "right"],
 *     },
 * })
 *
 * // or, from code:
 * hs.spoons.Grid.set({ x: 0, y: 0, w: 3, h: 4 })
 * const placed = await hs.spoons.Grid.show({ cycle: true })
 */

const {
    clampCell, cellToFrame, frameToCell, pushCell, cellOnNeighbour, resizeCell, insetRect,
} = require("./lib/geometry.js")
const { resolveLayout, neighbour } = require("./lib/screens.js")
const { DEFAULT_HINTS } = require("./lib/hints.js")
const { DEFAULT_STYLE, openOverlay } = require("./lib/overlay.js")

/** @typedef {import("./lib/geometry.js").Cell} Cell */
/** @typedef {import("./lib/geometry.js").Grid} GridSize */
/** @typedef {import("./lib/geometry.js").Rect} Rect */
/** @typedef {import("./lib/geometry.js").Direction} Direction */
/** @typedef {import("./lib/geometry.js").Resize} Resize */
/** @typedef {import("./lib/screens.js").ScreenRule<HSScreen>} ScreenRule */
/** @typedef {import("./lib/overlay.js").Style} Style */
/** @typedef {import("./lib/overlay.js").Placement} Placement */
/** @typedef {import("./lib/overlay.js").Session} Session */

/**
 * The overlay, if `show()` has opened one.
 * @type {Session | null}
 */
let overlay = null

const Grid = module.exports = {
    /**
     * The number of columns and rows on screens no `screens` rule gives a grid.
     * @type {GridSize}
     */
    grid: { cols: 3, rows: 3 },

    /**
     * Points between a window and the screen's edge, and between adjacent windows.
     * @type {number}
     */
    margin: 5,

    /**
     * Rules giving matching screens their own grid, or insets: space at the screen's edges that
     * windows are kept out of. `match` is a screen's name, its UUID, its full size in points as
     * `"WxH"`, or a function that receives the `HSScreen` and returns whether it matches. The
     * first rule that matches a screen is used; a rule without `grid` uses the default `grid`.
     * @type {ScreenRule[]}
     */
    screens: [],

    /**
     * The overlay's hint keys, as hs.hotkey key names, in rows from the top. A grid row is labelled
     * from one of these rows, or from a row's shifted copy when the grid has more rows than this.
     * Read at each `show()`, which binds the keys the screens' grids use.
     * @type {string[][]}
     */
    hints: DEFAULT_HINTS,

    /**
     * Colours, sizes and whether to show the key help on the overlay. Keys left out keep the
     * defaults, which are Hammerspoon 1's. Read at each `show()`.
     * @type {Partial<Style>}
     */
    style: { ...DEFAULT_STYLE },

    bindings: {
        /** Opens the overlay on the focused window. */
        show: { pressed: () => { showLogged() }, message: "Show window grid" },
        /** Snaps the focused window to the nearest cells. */
        snap: { pressed: () => snap(), message: "Snap window to grid" },
        /** Places the focused window on the whole grid. */
        maximize: { pressed: () => maximize(), message: "Maximize window to grid" },
        /** Moves the focused window one cell left, or onto the screen to the left. */
        pushLeft: { pressed: () => push("left"), message: "Move window left" },
        /** Moves the focused window one cell right, or onto the screen to the right. */
        pushRight: { pressed: () => push("right"), message: "Move window right" },
        /** Moves the focused window one cell up, or onto the screen above. */
        pushUp: { pressed: () => push("up"), message: "Move window up" },
        /** Moves the focused window one cell down, or onto the screen below. */
        pushDown: { pressed: () => push("down"), message: "Move window down" },
        /** Makes the focused window one cell wider. */
        wider: { pressed: () => resize("wider"), message: "Make window wider" },
        /** Makes the focused window one cell narrower. */
        thinner: { pressed: () => resize("thinner"), message: "Make window thinner" },
        /** Makes the focused window one cell taller. */
        taller: { pressed: () => resize("taller"), message: "Make window taller" },
        /** Makes the focused window one cell shorter. */
        shorter: { pressed: () => resize("shorter"), message: "Make window shorter" },
    },

    get, set, snap, push, resize, maximize, cellFrame, show, hide, toggle, _layoutFor,
}

/**
 * Opens the overlay on the focused window. While it is open, calling `show()` again returns the
 * same Promise and ignores its options.
 * @param {{cycle?: boolean}} [options] `cycle`: placing a window moves on to the next window
 *   instead of closing the overlay, as Tab does
 * @returns {Promise<Placement | null>} Resolves when the overlay closes, with the window and
 *   cells it last placed, or `null` if it placed none. It closes on Escape, `hide()`, a display or
 *   Space change, another app becoming active, or a key pressed while another window has focus,
 *   which then does nothing else. After Tab, or a placement that moves on, the window focused
 *   before does not count until a key press finds the new window focused, since macOS may not
 *   have moved the focus yet: a key pressed with it focused, even after a click back on it, acts
 *   on the new window. Resolves `null` straight away when there's no focused standard
 *   window, or it's fullscreen. Rejects, and never throws, when `hints` is invalid, one of the
 *   overlay's control keys can't be bound as a hotkey, none of the hint keys can, or opening it
 *   fails otherwise, say because a `screens` rule's `match` function throws. A hint key that can't
 *   be bound, say because another app holds it, is logged and its cell left unlabelled.
 */
function show(options) {
    if (overlay?.isOpen()) return overlay.promise
    overlay = openOverlay(Grid, options)
    return overlay.promise
}

/** Shows the overlay from a hotkey, where a rejection has nobody to catch it. */
function showLogged() {
    show().catch(error => console.error(`[Grid] ${error instanceof Error ? error.message : String(error)}`))
}

/**
 * Closes the overlay, resolving the Promise `show()` returned. Does nothing when it's closed.
 */
function hide() {
    overlay?.close()
}

/**
 * Opens the overlay, or closes it if it's open.
 * @param {{cycle?: boolean}} [options] As for `show()`, when it opens the overlay
 * @returns {Promise<Placement | null>} The Promise `show()` returns for this overlay
 */
function toggle(options) {
    if (!overlay?.isOpen()) return show(options)
    const open = overlay.promise
    hide()
    return open
}

/**
 * The window a method acts on: the focused one only when the caller left the window out, so a
 * window lookup that found nothing moves nothing.
 * @param {HSWindow | null | undefined} window
 * @returns {HSWindow | null}
 */
function targetWindow(window) {
    return window === undefined ? hs.window.focusedWindow() : window
}

/**
 * The cells a window is on.
 * @param {HSWindow | null} [window] The focused window if left out
 * @returns {{cell: Cell, screen: HSScreen} | null} The cells nearest to the window's frame,
 *   clamped to the grid, and its screen; `null` if there's no window or it has no screen
 */
function get(window) {
    const win = targetWindow(window)
    const screen = win?.screen
    const frame = win?.frame
    if (!screen || !frame) return null
    const layout = _layoutFor(screen)
    return { cell: clampCell(frameToCell(frame, layout.frame, layout.grid), layout.grid), screen }
}

/**
 * Places a window on cells.
 * @param {Cell} cell The cells, clamped to the screen's grid
 * @param {{window?: HSWindow | null, screen?: HSScreen | null}} [options] The window (the
 *   focused window if left out) and the screen to place it on (the window's own if left out)
 * @returns {Cell | null} The cells the window was placed on, or `null` if there's no window or
 *   screen
 */
function set(cell, options = {}) {
    const win = targetWindow(options.window)
    const screen = options.screen ?? win?.screen
    if (!win || !screen) return null
    const clamped = clampCell(cell, _layoutFor(screen).grid)
    win.frame = cellFrame(clamped, screen).fit(screen.frame)
    return clamped
}

/**
 * Moves and resizes a window onto the cells nearest to its frame. Windows that aren't standard
 * windows, such as panels and dialogs, are left alone.
 * @param {HSWindow | null} [window] The focused window if left out
 * @returns {Cell | null} The cells the window was placed on, or `null` if it wasn't moved
 */
function snap(window) {
    const win = targetWindow(window)
    if (!win?.isStandard) return null
    const at = get(win)
    return at && set(at.cell, { window: win, screen: at.screen })
}

/**
 * Moves a window one cell. A window already at that edge of the grid moves onto the facing
 * edge of the neighbouring screen, keeping its size; with no screen there, nothing happens.
 * @param {Direction} direction `"left"`, `"right"`, `"up"` or `"down"`
 * @param {HSWindow | null} [window] The focused window if left out
 * @returns {Cell | null} The cells the window was placed on, or `null` if it wasn't moved
 */
function push(direction, window) {
    const win = targetWindow(window)
    const at = win && get(win)
    if (!at) return null
    const moved = pushCell(at.cell, direction, _layoutFor(at.screen).grid)
    if (moved) return set(moved, { window: win, screen: at.screen })
    const next = neighbour(at.screen, direction)
    if (!next) return null
    // The neighbour's own grid decides where its facing edge is; set() clamps the rest.
    return set(cellOnNeighbour(at.cell, direction, _layoutFor(next).grid), { window: win, screen: next })
}

/**
 * Grows or shrinks a window by one cell. Growing a window at the right or bottom edge of the
 * grid extends it left or up instead; shrinking stops at one cell.
 * @param {Resize} kind `"wider"`, `"thinner"`, `"taller"` or `"shorter"`
 * @param {HSWindow | null} [window] The focused window if left out
 * @returns {Cell | null} The cells the window was placed on, or `null` if there's no window
 */
function resize(kind, window) {
    const win = targetWindow(window)
    const at = win && get(win)
    if (!at) return null
    return set(resizeCell(at.cell, kind, _layoutFor(at.screen).grid), { window: win, screen: at.screen })
}

/**
 * Places a window on the whole grid of its screen.
 * @param {HSWindow | null} [window] The focused window if left out
 * @returns {Cell | null} The cells the window was placed on, or `null` if there's no window
 */
function maximize(window) {
    const win = targetWindow(window)
    const screen = win?.screen
    if (!screen) return null
    const { grid } = _layoutFor(screen)
    return set({ x: 0, y: 0, w: grid.cols, h: grid.rows }, { window: win, screen })
}

/**
 * The frame a window placed on cells gets, with the margins applied.
 * @param {Cell} cell The cells, clamped to the screen's grid
 * @param {HSScreen} screen
 * @returns {HSRect}
 */
function cellFrame(cell, screen) {
    const layout = _layoutFor(screen)
    const f = cellToFrame(cell, layout.frame, layout.grid, Grid.margin)
    return new HSRect(f.x, f.y, f.w, f.h)
}

/**
 * The grid that applies to a screen, and the part of its frame the grid covers.
 * @param {HSScreen} screen
 * @returns {{grid: GridSize, frame: Rect}}
 */
function _layoutFor(screen) {
    const { w, h } = screen.fullFrame
    const info = { name: screen.name, uuid: screen.uuid, w, h }
    const { grid, insets } = resolveLayout(Grid.screens, Grid.grid, info, screen)
    return { grid, frame: insetRect(screen.frame, insets) }
}
