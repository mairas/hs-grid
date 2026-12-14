// @ts-check
const test = require("node:test")
const assert = require("node:assert/strict")
const { initialState, reduce, selectionCell } = require("../Grid.spoon2/lib/overlay-state.js")

/** @typedef {import("../Grid.spoon2/lib/overlay-state.js").State} State */
/** @typedef {import("../Grid.spoon2/lib/overlay-state.js").Event} Event */
/** @typedef {import("../Grid.spoon2/lib/overlay-state.js").Context} Context */
/** @typedef {import("../Grid.spoon2/lib/overlay-state.js").Effect} Effect */
/** @typedef {import("../Grid.spoon2/lib/geometry.js").Cell} Cell */
/** @typedef {import("../Grid.spoon2/lib/geometry.js").Grid} Grid */

/**
 * @param {number} x
 * @param {number} y
 * @param {number} [w]
 * @param {number} [h]
 * @returns {Cell}
 */
function cell(x, y, w = 1, h = 1) {
    return { x, y, w, h }
}

/**
 * @param {Partial<Context>} [overrides]
 * @returns {Context}
 */
function ctx(overrides = {}) {
    return { grid: { cols: 3, rows: 3 }, isMaximized: false, canRestore: true, ...overrides }
}

/**
 * Runs events from a state, returning the final state and every event's effects.
 * @param {State} state
 * @param {Event[]} events
 * @param {Context} [context]
 */
function run(state, events, context = ctx()) {
    /** @type {Effect[][]} */
    const effects = []
    for (const event of events) {
        const result = reduce(state, event, context)
        state = result.state
        effects.push(result.effects)
    }
    return { state, effects, last: effects[effects.length - 1] }
}

/** @param {Cell} c @returns {Event} */
const hint = (c) => ({ type: "hint", cell: c })
/** @param {"left" | "right" | "up" | "down"} dir @param {boolean} [repeat] @returns {Event} */
const arrow = (dir, repeat) => (repeat === undefined ? { type: "arrow", dir } : { type: "arrow", dir, repeat })
/** @type {Event} */
const RETURN = { type: "return" }
/** @type {Event} */
const DELETE = { type: "delete" }
/** @type {Event} */
const SPACE = { type: "space" }
/** @type {Event} */
const ESCAPE = { type: "escape" }

test("initialState: no selection, cycling as given", () => {
    assert.deepEqual(initialState(false), { selection: null, cycling: false })
    assert.deepEqual(initialState(true), { selection: null, cycling: true })
    assert.equal(selectionCell(initialState(false)), null)
})

test("hint: the first hint anchors the selection and renders", () => {
    const { state, last } = run(initialState(false), [hint(cell(1, 1))])
    assert.deepEqual(selectionCell(state), cell(1, 1))
    assert.deepEqual(last, [{ type: "render" }])
})

test("hint: a second hint places the union of the two and finishes", () => {
    const { state, last } = run(initialState(false), [hint(cell(0, 0)), hint(cell(2, 1))])
    assert.deepEqual(last, [{ type: "place", cell: cell(0, 0, 3, 2) }, { type: "finish" }])
    assert.equal(state.selection, null)
})

test("hint: the second hint is unioned with the anchor, whichever corner it is", () => {
    const { last } = run(initialState(false), [hint(cell(2, 2)), hint(cell(1, 0))])
    assert.deepEqual(last[0], { type: "place", cell: cell(1, 0, 2, 3) })
})

test("hint: the same hint twice places the window in that cell", () => {
    const { last } = run(initialState(false), [hint(cell(1, 2)), hint(cell(1, 2))])
    assert.deepEqual(last, [{ type: "place", cell: cell(1, 2) }, { type: "finish" }])
})

test("hint: after arrows, a second hint is unioned with the anchor, not the arrow selection", () => {
    const { last } = run(initialState(false), [hint(cell(0, 0)), arrow("right"), hint(cell(0, 2))])
    assert.deepEqual(last[0], { type: "place", cell: cell(0, 0, 1, 3) })
})

test("hint: placing while cycling advances to the next window instead of finishing", () => {
    const { state, last } = run(initialState(true), [hint(cell(0, 0)), hint(cell(1, 0))])
    assert.deepEqual(last, [
        { type: "place", cell: cell(0, 0, 2, 1) },
        { type: "cycle", step: 1 },
        { type: "render" },
    ])
    assert.deepEqual(state, { selection: null, cycling: true })
})

test("arrow: hint, right twice, Return places a three-wide cell from the anchor", () => {
    const { effects, last } = run(initialState(false), [hint(cell(0, 1)), arrow("right"), arrow("right"), RETURN])
    assert.deepEqual(effects[1], [{ type: "render" }])
    assert.deepEqual(effects[2], [{ type: "render" }])
    assert.deepEqual(last, [{ type: "place", cell: cell(0, 1, 3, 1) }, { type: "finish" }])
})

test("arrow: each press moves the selection's free corner by one grid cell", () => {
    const steps = run(initialState(false), [hint(cell(1, 1)), arrow("left"), arrow("up")])
    assert.deepEqual(selectionCell(steps.state), cell(0, 0, 2, 2))
})

test("arrow: moving back past the anchor shrinks then grows on the other side", () => {
    let { state } = run(initialState(false), [hint(cell(1, 1)), arrow("right")])
    assert.deepEqual(selectionCell(state), cell(1, 1, 2, 1))
    ;({ state } = run(state, [arrow("left")]))
    assert.deepEqual(selectionCell(state), cell(1, 1))
    ;({ state } = run(state, [arrow("left")]))
    assert.deepEqual(selectionCell(state), cell(0, 1, 2, 1))
})

test("arrow: a press at the grid edge changes nothing, and later presses still work", () => {
    let { state, last } = run(initialState(false), [hint(cell(1, 0)), arrow("up")])
    assert.deepEqual(last, [])
    assert.deepEqual(selectionCell(state), cell(1, 0))
    ;({ state, last } = run(state, [arrow("down")]))
    assert.deepEqual(last, [{ type: "render" }])
    assert.deepEqual(selectionCell(state), cell(1, 0, 1, 2))
})

test("arrow: repeated presses past the edge do not delay the way back", () => {
    const { state } = run(initialState(false), [hint(cell(2, 1)), arrow("right"), arrow("right"), arrow("left")])
    assert.deepEqual(selectionCell(state), cell(1, 1, 2, 1))
})

test("arrow: with a multi-cell anchor, the first press grows the selection by one grid cell", () => {
    const grid = { cols: 6, rows: 4 }
    const anchor = cell(2, 0, 2, 2)
    const right = run(initialState(false), [hint(anchor), arrow("right")], ctx({ grid }))
    assert.deepEqual(right.last, [{ type: "render" }])
    assert.deepEqual(selectionCell(right.state), cell(2, 0, 3, 2))
    const down = run(right.state, [arrow("down")], ctx({ grid }))
    assert.deepEqual(selectionCell(down.state), cell(2, 0, 3, 3))
    const left = run(initialState(false), [hint(anchor), arrow("left")], ctx({ grid }))
    assert.deepEqual(selectionCell(left.state), cell(1, 0, 3, 2))
})

test("arrow: a multi-cell anchor is the selection's minimum size", () => {
    const context = ctx({ grid: { cols: 6, rows: 4 } })
    const { state, effects } = run(initialState(false), [hint(cell(2, 0, 2, 1)), arrow("right"), arrow("left"), arrow("left")], context)
    assert.deepEqual(effects.slice(1), [[{ type: "render" }], [{ type: "render" }], [{ type: "render" }]])
    assert.deepEqual(selectionCell(state), cell(1, 0, 3, 1))
})

test("arrow: a multi-cell anchor at the grid edge does not grow past it", () => {
    const context = ctx({ grid: { cols: 6, rows: 4 } })
    const { state, effects } = run(initialState(false), [hint(cell(4, 0, 2, 1)), arrow("right"), arrow("left")], context)
    assert.deepEqual(effects[1], [])
    assert.deepEqual(selectionCell(state), cell(3, 0, 3, 1))
})

test("arrow: on a 1x1 grid, arrows with a selection do nothing and the same hint places it", () => {
    const context = ctx({ grid: { cols: 1, rows: 1 } })
    const only = cell(0, 0)
    const { effects, last } = run(initialState(false), [hint(only), arrow("left"), arrow("right"), arrow("up"), arrow("down"), hint(only)], context)
    assert.deepEqual(effects.slice(1, 5), [[], [], [], []])
    assert.deepEqual(last, [{ type: "place", cell: only }, { type: "finish" }])
})

test("arrow: with no selection, moves the window to the adjacent screen", () => {
    const { state, last } = run(initialState(false), [arrow("left")])
    assert.deepEqual(last, [{ type: "moveToScreen", dir: "left" }, { type: "render" }])
    assert.deepEqual(state, initialState(false))
})

test("arrow: a key repeat with no selection does nothing", () => {
    const { last } = run(initialState(false), [arrow("right", true)])
    assert.deepEqual(last, [])
})

test("arrow: a key repeat with a selection moves it like a press", () => {
    const { state, last } = run(initialState(false), [hint(cell(0, 0)), arrow("down", true)])
    assert.deepEqual(last, [{ type: "render" }])
    assert.deepEqual(selectionCell(state), cell(0, 0, 1, 2))
})

test("return: with no selection does nothing", () => {
    assert.deepEqual(run(initialState(false), [RETURN]).last, [])
})

test("return: with a single selected cell places the window in it", () => {
    const { last } = run(initialState(false), [hint(cell(2, 0)), RETURN])
    assert.deepEqual(last, [{ type: "place", cell: cell(2, 0) }, { type: "finish" }])
})

test("return: while cycling advances instead of finishing", () => {
    const { state, last } = run(initialState(true), [hint(cell(0, 0)), arrow("down"), RETURN])
    assert.deepEqual(last, [{ type: "place", cell: cell(0, 0, 1, 2) }, { type: "cycle", step: 1 }, { type: "render" }])
    assert.equal(state.selection, null)
})

test("delete: clears the selection and renders", () => {
    const { state, last } = run(initialState(false), [hint(cell(0, 0)), arrow("right"), DELETE])
    assert.deepEqual(last, [{ type: "render" }])
    assert.equal(state.selection, null)
})

test("delete: with no selection does nothing", () => {
    assert.deepEqual(run(initialState(false), [DELETE]).last, [])
})

test("delete: the next arrow moves screens again", () => {
    const { last } = run(initialState(false), [hint(cell(0, 0)), DELETE, arrow("up")])
    assert.deepEqual(last, [{ type: "moveToScreen", dir: "up" }, { type: "render" }])
})

test("escape: finishes with or without a selection, cycling or not", () => {
    assert.deepEqual(run(initialState(false), [ESCAPE]).last, [{ type: "finish" }])
    assert.deepEqual(run(initialState(true), [hint(cell(0, 0)), ESCAPE]).last, [{ type: "finish" }])
})

test("space: a window that is not maximized is placed on the full grid, then finish", () => {
    const { last } = run(initialState(false), [SPACE], ctx({ isMaximized: false, canRestore: true }))
    assert.deepEqual(last, [{ type: "place", cell: cell(0, 0, 3, 3) }, { type: "finish" }])
})

test("space: placing on the full grid while cycling advances and clears the selection", () => {
    const { state, last } = run(initialState(true), [hint(cell(0, 0)), SPACE], ctx({ isMaximized: false }))
    assert.deepEqual(last, [{ type: "place", cell: cell(0, 0, 3, 3) }, { type: "cycle", step: 1 }, { type: "render" }])
    assert.deepEqual(state, { selection: null, cycling: true })
})

test("space: a maximized window is restored and the overlay stays open", () => {
    const start = run(initialState(false), [hint(cell(1, 1))]).state
    const { state, last } = run(start, [SPACE], ctx({ isMaximized: true, canRestore: true }))
    assert.deepEqual(last, [{ type: "restore" }, { type: "render" }])
    assert.deepEqual(state, start)
})

test("space: a maximized window with nothing to restore does nothing", () => {
    const { last } = run(initialState(false), [SPACE], ctx({ isMaximized: true, canRestore: false }))
    assert.deepEqual(last, [])
})

test("tab: turns cycling on and cycles forward", () => {
    const { state, last } = run(initialState(false), [{ type: "tab", step: 1 }])
    assert.deepEqual(last, [{ type: "cycle", step: 1 }, { type: "render" }])
    assert.equal(state.cycling, true)
})

test("tab: shift-tab cycles backward and clears the selection", () => {
    const { state, last } = run(initialState(true), [hint(cell(0, 0)), { type: "tab", step: -1 }])
    assert.deepEqual(last, [{ type: "cycle", step: -1 }, { type: "render" }])
    assert.deepEqual(state, { selection: null, cycling: true })
})

test("tab: after cycling on, a placement advances instead of finishing", () => {
    const { last } = run(initialState(false), [{ type: "tab", step: 1 }, hint(cell(0, 0)), hint(cell(0, 0))])
    assert.deepEqual(last, [{ type: "place", cell: cell(0, 0) }, { type: "cycle", step: 1 }, { type: "render" }])
})

test("reduce: does not mutate the state it is given", () => {
    const anchored = run(initialState(false), [hint(cell(0, 0))]).state
    const snapshot = structuredClone(anchored)
    for (const event of [arrow("right"), arrow("down"), RETURN, DELETE, SPACE, ESCAPE, hint(cell(1, 1)), { type: "tab", step: 1 }]) {
        reduce(anchored, /** @type {Event} */ (event), ctx())
    }
    assert.deepEqual(anchored, snapshot)
})
