// @ts-check
// init.js under a stub `hs`: windows and screens are plain objects, a window records every frame
// assigned to it, and HSRect.fit records the bounds it was asked to fit into.
const { test, beforeEach } = require("node:test")
const assert = require("node:assert/strict")
const { cellToFrame } = require("../Grid.spoon2/lib/geometry.js")

/** @typedef {import("../Grid.spoon2/lib/geometry.js").Rect} Rect */
/** @typedef {import("../Grid.spoon2/lib/geometry.js").Cell} Cell */

/** @type {Rect[]} */
let fitBounds = []

class StubRect {
    /** @param {number} x @param {number} y @param {number} w @param {number} h */
    constructor(x, y, w, h) {
        this.x = x
        this.y = y
        this.w = w
        this.h = h
    }

    /** @param {Rect} bounds */
    fit(bounds) {
        fitBounds.push(bounds)
        const w = Math.min(this.w, bounds.w)
        const h = Math.min(this.h, bounds.h)
        const x = Math.min(Math.max(this.x, bounds.x), bounds.x + bounds.w - w)
        const y = Math.min(Math.max(this.y, bounds.y), bounds.y + bounds.h - h)
        return new StubRect(x, y, w, h)
    }
}

/**
 * @typedef {object} StubScreen
 * @property {string} name
 * @property {string} uuid
 * @property {StubRect} frame
 * @property {StubRect} fullFrame
 * @property {{left?: StubScreen, right?: StubScreen, up?: StubScreen, down?: StubScreen}} neighbours
 * @property {() => StubScreen | null} toWest
 * @property {() => StubScreen | null} toEast
 * @property {() => StubScreen | null} toNorth
 * @property {() => StubScreen | null} toSouth
 */

/**
 * A screen with a 25-point menu bar above its usable frame.
 * @param {string} name
 * @param {number} x
 * @returns {StubScreen}
 */
function makeScreen(name, x = 0) {
    /** @type {StubScreen} */
    const screen = {
        name,
        uuid: `UUID-${name}`,
        frame: new StubRect(x, 25, 1200, 800),
        fullFrame: new StubRect(x, 0, 1200, 825),
        neighbours: {},
        toWest: () => screen.neighbours.left ?? null,
        toEast: () => screen.neighbours.right ?? null,
        toNorth: () => screen.neighbours.up ?? null,
        toSouth: () => screen.neighbours.down ?? null,
    }
    return screen
}

class StubWindow {
    /** @param {Rect} frame @param {StubScreen | null} screen @param {boolean} isStandard */
    constructor(frame, screen, isStandard = true) {
        this._frame = new StubRect(frame.x, frame.y, frame.w, frame.h)
        this.screen = screen
        this.isStandard = isStandard
        /** @type {Rect[]} */
        this.assigned = []
    }

    get frame() { return this._frame }

    set frame(f) {
        this.assigned.push({ x: f.x, y: f.y, w: f.w, h: f.h })
        this._frame = f
    }
}

const stub = {
    /** @type {StubWindow | null} */
    focused: null,
}

Object.assign(globalThis, {
    hs: { window: { focusedWindow: () => stub.focused } },
    HSRect: StubRect,
})

const Grid = require("../Grid.spoon2/init.js")

/** @param {StubWindow} win */
const asWindow = win => /** @type {HSWindow} */ (/** @type {unknown} */ (win))
/** @param {StubScreen} screen */
const asScreen = screen => /** @type {HSScreen} */ (/** @type {unknown} */ (screen))

const grid3 = { cols: 3, rows: 3 }

/**
 * The frame cellToFrame gives for a cell on a screen, with the default margin.
 * @param {Cell} cell
 * @param {StubScreen} screen
 * @param {{cols: number, rows: number}} grid
 * @param {Rect} [area] The layout frame, if it is not the screen's frame
 */
function expected(cell, screen, grid = grid3, area = screen.frame) {
    return cellToFrame(cell, area, grid, 5)
}

/** @type {StubScreen} */
let screen
/** @type {StubWindow} */
let win

/**
 * Puts the focused window exactly on a cell of its screen.
 * @param {Cell} cell
 */
function focusAt(cell, on = screen) {
    win = new StubWindow(expected(cell, on), on)
    stub.focused = win
}

beforeEach(() => {
    Grid.grid = { cols: 3, rows: 3 }
    Grid.margin = 5
    Grid.screens = []
    fitBounds = []
    screen = makeScreen("Built-in")
    focusAt({ x: 1, y: 1, w: 1, h: 1 })
})

test("set: places the focused window on the cell's frame and returns the cell", () => {
    const cell = { x: 0, y: 0, w: 1, h: 1 }
    assert.deepEqual(Grid.set(cell), cell)
    assert.deepEqual(win.assigned, [expected(cell, screen)])
})

test("set: clamps the cell to the grid", () => {
    assert.deepEqual(Grid.set({ x: 2, y: 2, w: 3, h: 3 }), { x: 2, y: 2, w: 1, h: 1 })
    assert.deepEqual(win.assigned, [expected({ x: 2, y: 2, w: 1, h: 1 }, screen)])
})

test("set: fits the frame into the screen's frame", () => {
    Grid.set({ x: 0, y: 0, w: 1, h: 1 })
    assert.deepEqual(fitBounds, [screen.frame])
})

test("set: reads the grid and margin settings on each call", () => {
    Grid.grid = { cols: 6, rows: 4 }
    Grid.margin = 8
    Grid.set({ x: 0, y: 0, w: 1, h: 1 })
    assert.deepEqual(win.assigned, [cellToFrame({ x: 0, y: 0, w: 1, h: 1 }, screen.frame, Grid.grid, 8)])
})

test("set: a screens rule for the screen's name applies its grid and insets", () => {
    const insets = { top: 20, left: 10 }
    const grid = { cols: 2, rows: 2 }
    Grid.screens = [{ match: "Built-in", grid, insets }]
    Grid.set({ x: 0, y: 0, w: 1, h: 1 })
    const area = { x: 10, y: 45, w: 1190, h: 780 }
    assert.deepEqual(win.assigned, [expected({ x: 0, y: 0, w: 1, h: 1 }, screen, grid, area)])
    assert.deepEqual(fitBounds, [screen.frame])
})

test("set: a screens rule matches the full frame's resolution", () => {
    Grid.screens = [{ match: "1200x825", grid: { cols: 2, rows: 2 } }]
    assert.deepEqual(Grid.set({ x: 1, y: 1, w: 2, h: 2 }), { x: 1, y: 1, w: 1, h: 1 })
})

test("set: places a given window on a given screen", () => {
    const other = makeScreen("Other", 1200)
    const unfocused = new StubWindow({ x: 0, y: 0, w: 10, h: 10 }, screen)
    const cell = { x: 1, y: 0, w: 1, h: 1 }
    Grid.set(cell, { window: asWindow(unfocused), screen: asScreen(other) })
    assert.deepEqual(unfocused.assigned, [expected(cell, other)])
    assert.deepEqual(win.assigned, [])
})

test("set: with no focused window returns null", () => {
    stub.focused = null
    assert.equal(Grid.set({ x: 0, y: 0, w: 1, h: 1 }), null)
    assert.deepEqual(win.assigned, [])
})

test("an explicit null window moves nothing, not the focused window", () => {
    assert.equal(Grid.set({ x: 0, y: 0, w: 1, h: 1 }, { window: null }), null)
    assert.equal(Grid.get(null), null)
    assert.equal(Grid.snap(null), null)
    assert.equal(Grid.push("right", null), null)
    assert.equal(Grid.resize("wider", null), null)
    assert.equal(Grid.maximize(null), null)
    assert.deepEqual(win.assigned, [])
})

test("set: a window with no screen is left alone", () => {
    win.screen = null
    assert.equal(Grid.set({ x: 0, y: 0, w: 1, h: 1 }), null)
    assert.deepEqual(win.assigned, [])
})

test("get: returns the focused window's cell and screen", () => {
    focusAt({ x: 1, y: 0, w: 2, h: 3 })
    const at = Grid.get()
    assert.deepEqual(at?.cell, { x: 1, y: 0, w: 2, h: 3 })
    assert.equal(at?.screen, screen)
})

test("get: clamps a window hanging off the screen to the grid", () => {
    win = new StubWindow({ x: -500, y: 25, w: 3000, h: 300 }, screen)
    assert.deepEqual(Grid.get(asWindow(win))?.cell, { x: 0, y: 0, w: 3, h: 1 })
})

test("get: with no focused window returns null", () => {
    stub.focused = null
    assert.equal(Grid.get(), null)
})

test("snap: moves a misaligned window to the nearest cell's frame", () => {
    win = new StubWindow({ x: 390, y: 300, w: 420, h: 250 }, screen)
    stub.focused = win
    assert.deepEqual(Grid.snap(), { x: 1, y: 1, w: 1, h: 1 })
    assert.deepEqual(win.assigned, [expected({ x: 1, y: 1, w: 1, h: 1 }, screen)])
})

test("snap: ignores a non-standard window", () => {
    win = new StubWindow({ x: 390, y: 300, w: 420, h: 250 }, screen, false)
    stub.focused = win
    assert.equal(Grid.snap(), null)
    assert.deepEqual(win.assigned, [])
})

test("push: moves the window one cell within the grid", () => {
    assert.deepEqual(Grid.push("right"), { x: 2, y: 1, w: 1, h: 1 })
    assert.deepEqual(win.assigned, [expected({ x: 2, y: 1, w: 1, h: 1 }, screen)])
})

test("push: at the right edge lands on the east neighbour's left edge", () => {
    const east = makeScreen("East", 1200)
    screen.neighbours.right = east
    focusAt({ x: 2, y: 1, w: 1, h: 2 })
    assert.deepEqual(Grid.push("right"), { x: 0, y: 1, w: 1, h: 2 })
    assert.deepEqual(win.assigned, [expected({ x: 0, y: 1, w: 1, h: 2 }, east)])
})

test("push: at the edge with no neighbour does nothing", () => {
    focusAt({ x: 2, y: 1, w: 1, h: 1 })
    assert.equal(Grid.push("right"), null)
    assert.deepEqual(win.assigned, [])
})

test("push: onto a neighbour with a different grid lands at the edge of its grid", () => {
    const west = makeScreen("West", -1200)
    screen.neighbours.left = west
    Grid.screens = [{ match: "West", grid: { cols: 6, rows: 2 } }]
    focusAt({ x: 0, y: 2, w: 2, h: 1 })
    assert.deepEqual(Grid.push("left"), { x: 4, y: 1, w: 2, h: 1 })
    assert.deepEqual(win.assigned, [expected({ x: 4, y: 1, w: 2, h: 1 }, west, { cols: 6, rows: 2 })])
})

test("push: a cell wider than the neighbour's grid is narrowed to it", () => {
    const west = makeScreen("West", -1200)
    screen.neighbours.left = west
    Grid.screens = [{ match: "West", grid: { cols: 1, rows: 3 } }]
    focusAt({ x: 0, y: 0, w: 2, h: 1 })
    assert.deepEqual(Grid.push("left"), { x: 0, y: 0, w: 1, h: 1 })
})

test("resize: grows and shrinks the window by one cell", () => {
    assert.deepEqual(Grid.resize("wider"), { x: 1, y: 1, w: 2, h: 1 })
    assert.deepEqual(Grid.resize("shorter"), { x: 1, y: 1, w: 2, h: 1 })
    assert.deepEqual(Grid.resize("taller"), { x: 1, y: 1, w: 2, h: 2 })
    assert.deepEqual(Grid.resize("thinner"), { x: 1, y: 1, w: 1, h: 2 })
    assert.deepEqual(win.assigned.at(-1), expected({ x: 1, y: 1, w: 1, h: 2 }, screen))
})

test("maximize: places the window on the full grid", () => {
    assert.deepEqual(Grid.maximize(), { x: 0, y: 0, w: 3, h: 3 })
    assert.deepEqual(win.assigned, [expected({ x: 0, y: 0, w: 3, h: 3 }, screen)])
})

test("cellFrame: returns the frame of a cell on a screen", () => {
    const cell = { x: 0, y: 1, w: 2, h: 1 }
    const frame = Grid.cellFrame(cell, asScreen(screen))
    assert.deepEqual({ x: frame.x, y: frame.y, w: frame.w, h: frame.h }, expected(cell, screen))
})

test("_layoutFor: returns the screen's grid and its frame inside the insets", () => {
    Grid.screens = [{ match: "UUID-Built-in", grid: { cols: 4, rows: 2 }, insets: { bottom: 50, right: 20 } }]
    assert.deepEqual(Grid._layoutFor(asScreen(screen)), {
        grid: { cols: 4, rows: 2 },
        frame: { x: 0, y: 25, w: 1180, h: 750 },
    })
})

/** @type {[string, Cell, Cell][]} binding, starting cell, cell it places the window on */
const bindingCases = [
    ["maximize", { x: 1, y: 1, w: 1, h: 1 }, { x: 0, y: 0, w: 3, h: 3 }],
    ["pushLeft", { x: 1, y: 1, w: 1, h: 1 }, { x: 0, y: 1, w: 1, h: 1 }],
    ["pushRight", { x: 1, y: 1, w: 1, h: 1 }, { x: 2, y: 1, w: 1, h: 1 }],
    ["pushUp", { x: 1, y: 1, w: 1, h: 1 }, { x: 1, y: 0, w: 1, h: 1 }],
    ["pushDown", { x: 1, y: 1, w: 1, h: 1 }, { x: 1, y: 2, w: 1, h: 1 }],
    ["wider", { x: 1, y: 1, w: 1, h: 1 }, { x: 1, y: 1, w: 2, h: 1 }],
    ["thinner", { x: 0, y: 0, w: 2, h: 2 }, { x: 0, y: 0, w: 1, h: 2 }],
    ["taller", { x: 1, y: 1, w: 1, h: 1 }, { x: 1, y: 1, w: 1, h: 2 }],
    ["shorter", { x: 0, y: 0, w: 2, h: 2 }, { x: 0, y: 0, w: 2, h: 1 }],
]

for (const [name, from, to] of bindingCases) {
    test(`bindings.${name}: acts on the focused window`, () => {
        focusAt(from)
        const binding = Grid.bindings[/** @type {keyof typeof Grid.bindings} */ (name)]
        assert.ok(binding.message)
        binding.pressed()
        assert.deepEqual(win.assigned, [expected(to, screen)])
    })
}

test("bindings.snap: snaps the focused window", () => {
    win = new StubWindow({ x: 390, y: 300, w: 420, h: 250 }, screen)
    stub.focused = win
    assert.ok(Grid.bindings.snap.message)
    Grid.bindings.snap.pressed()
    assert.deepEqual(win.assigned, [expected({ x: 1, y: 1, w: 1, h: 1 }, screen)])
})

test("bindings: has exactly the placement actions and the overlay", () => {
    assert.deepEqual(Object.keys(Grid.bindings).sort(), [
        "maximize", "pushDown", "pushLeft", "pushRight", "pushUp",
        "shorter", "show", "snap", "taller", "thinner", "wider",
    ])
})
