// @ts-check
// The overlay's keyboard interaction as a pure reducer, so it runs under node --test. The glue
// (lib/overlay.js) turns key presses into events, keeps the state, and carries out the effects.

const { clampCell, unionCell } = require("./geometry.js")

/** @typedef {import("./geometry.js").Cell} Cell */
/** @typedef {import("./geometry.js").Grid} Grid */
/** @typedef {import("./geometry.js").Direction} Direction */

/**
 * The selection is the union of `anchor`, the hint cell pressed first (several grid cells when
 * the grid is larger than the hint table), and `current`, a single grid cell the arrows move.
 * @typedef {{anchor: Cell, current: Cell}} Selection
 */

/**
 * @typedef {object} State
 * @property {Selection | null} selection
 * @property {boolean} cycling Placements advance to the next window instead of closing
 */

/**
 * What the reducer needs to know about the target window, read by the glue before each event.
 * @typedef {object} Context
 * @property {Grid} grid The grid of the target window's screen
 * @property {boolean} isMaximized The target window's frame is the one set() gives it on the whole
 *   grid. A window whose cell merely rounds to the whole grid, such as one macOS zoomed to fill
 *   the screen, is not maximized
 * @property {boolean} canRestore A frame was recorded when this window became the target
 */

/**
 * Key presses. For `hint`, the glue has already looked the key up in the current screen's hint
 * layout; keys that are not in it send no event. `repeat` marks an arrow's key repeat.
 * @typedef {{type: "hint", cell: Cell}
 *   | {type: "arrow", dir: Direction, repeat?: boolean}
 *   | {type: "return"}
 *   | {type: "delete"}
 *   | {type: "space"}
 *   | {type: "escape"}
 *   | {type: "tab", step: 1 | -1}} Event
 */

/**
 * What the glue does, in order:
 * - `place`: set() the target window to the cell, on its current screen.
 * - `moveToScreen`: move the target window to the adjacent screen in `dir`; no-op without one.
 * - `restore`: give the target window back the frame recorded when it became the target.
 * - `cycle`: make the next (`step` 1) or previous (-1) window the target.
 * - `finish`: close the overlay. Always the last effect; never followed by `render`.
 * - `render`: redraw the overlay from the new state: the selection, the target window and its
 *   screen. Always last, emitted when the overlay stays open and any of those changed.
 * @typedef {{type: "place", cell: Cell}
 *   | {type: "moveToScreen", dir: Direction}
 *   | {type: "restore"}
 *   | {type: "cycle", step: 1 | -1}
 *   | {type: "finish"}
 *   | {type: "render"}} Effect
 */

/** @type {Effect} */
const RENDER = { type: "render" }

/**
 * @param {boolean} cycling Whether show() was asked to cycle through windows
 * @returns {State}
 */
function initialState(cycling) {
    return { selection: null, cycling }
}

/**
 * The selected cell, or null when nothing is selected.
 * @param {State} state
 * @returns {Cell | null}
 */
function selectionCell(state) {
    return state.selection && unionCell(state.selection.anchor, state.selection.current)
}

/**
 * @param {Cell | null} a
 * @param {Cell | null} b
 */
function sameCell(a, b) {
    return a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)
}

/**
 * Places the window and closes, or advances to the next window when cycling.
 * @param {State} state
 * @param {Cell} cell
 * @returns {{state: State, effects: Effect[]}}
 */
function place(state, cell) {
    const next = { ...state, selection: null }
    if (state.cycling) return { state: next, effects: [{ type: "place", cell }, { type: "cycle", step: 1 }, RENDER] }
    return { state: next, effects: [{ type: "place", cell }, { type: "finish" }] }
}

/**
 * Moves `current` one grid cell. While `current` lies within the anchor's span on the axis of
 * movement, it first jumps to the anchor's edge in that direction, so that each press changes
 * the selection unless it is already at the grid edge.
 * @param {Selection} selection
 * @param {Direction} dir
 * @param {Grid} grid
 * @returns {Cell}
 */
function step(selection, dir, grid) {
    const { anchor, current } = selection
    const horizontal = dir === "left" || dir === "right"
    const forward = dir === "right" || dir === "down"
    const pos = horizontal ? current.x : current.y
    const start = horizontal ? anchor.x : anchor.y
    const size = horizontal ? anchor.w : anchor.h
    const from = pos >= start && pos < start + size ? (forward ? start + size - 1 : start) : pos
    const to = from + (forward ? 1 : -1)
    return clampCell(horizontal ? { ...current, x: to } : { ...current, y: to }, grid)
}

/**
 * The overlay's response to a key press.
 * @param {State} state Not modified
 * @param {Event} event
 * @param {Context} ctx
 * @returns {{state: State, effects: Effect[]}}
 */
function reduce(state, event, ctx) {
    const unchanged = { state, effects: [] }
    switch (event.type) {
        case "hint": {
            if (!state.selection) {
                const anchor = event.cell
                const current = { x: anchor.x, y: anchor.y, w: 1, h: 1 }
                return { state: { ...state, selection: { anchor, current } }, effects: [RENDER] }
            }
            return place(state, unionCell(state.selection.anchor, event.cell))
        }
        case "arrow": {
            if (!state.selection) {
                if (event.repeat) return unchanged
                return { state, effects: [{ type: "moveToScreen", dir: event.dir }, RENDER] }
            }
            const selection = { ...state.selection, current: step(state.selection, event.dir, ctx.grid) }
            const next = { ...state, selection }
            const changed = !sameCell(selectionCell(state), selectionCell(next))
            return { state: next, effects: changed ? [RENDER] : [] }
        }
        case "return": {
            const cell = selectionCell(state)
            return cell ? place(state, cell) : unchanged
        }
        case "delete":
            return state.selection ? { state: { ...state, selection: null }, effects: [RENDER] } : unchanged
        case "space": {
            const full = { x: 0, y: 0, w: ctx.grid.cols, h: ctx.grid.rows }
            if (!ctx.isMaximized) return place(state, full)
            return ctx.canRestore ? { state, effects: [{ type: "restore" }, RENDER] } : unchanged
        }
        case "escape":
            return { state, effects: [{ type: "finish" }] }
        case "tab":
            return {
                state: { selection: null, cycling: true },
                effects: [{ type: "cycle", step: event.step }, RENDER],
            }
    }
}

module.exports = {
    initialState,
    reduce,
    selectionCell,
}
