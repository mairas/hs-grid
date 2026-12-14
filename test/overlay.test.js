// @ts-check
// The overlay under a stub `hs`: windows report the screen holding their centre, hotkeys,
// canvases and screen listeners are recorded, and tests "press" a hotkey by calling its callback.
const { test, beforeEach } = require("node:test")
const assert = require("node:assert/strict")
const { cellToFrame } = require("../Grid.spoon2/lib/geometry.js")
const { DEFAULT_HINTS, CONTROL_KEYS } = require("../Grid.spoon2/lib/hints.js")

/** @typedef {import("../Grid.spoon2/lib/geometry.js").Rect} Rect */
/** @typedef {import("../Grid.spoon2/lib/geometry.js").Cell} Cell */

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
        const w = Math.min(this.w, bounds.w)
        const h = Math.min(this.h, bounds.h)
        const x = Math.min(Math.max(this.x, bounds.x), bounds.x + bounds.w - w)
        const y = Math.min(Math.max(this.y, bounds.y), bounds.y + bounds.h - h)
        return new StubRect(x, y, w, h)
    }
}

/** @param {Rect} r */
const plain = r => ({ x: r.x, y: r.y, w: r.w, h: r.h })

/**
 * @typedef {object} StubScreen
 * @property {string} name
 * @property {string} uuid
 * @property {StubRect} frame
 * @property {StubRect} fullFrame
 * @property {{left?: StubScreen, right?: StubScreen}} neighbours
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
        toNorth: () => null,
        toSouth: () => null,
    }
    return screen
}

let nextWindowId = 1
// The application the test windows belong to unless they're given another.
const APP_PID = 100

class StubWindow {
    /** @param {Rect} frame @param {{isStandard?: boolean, isFullscreen?: boolean, pid?: number}} [flags] */
    constructor(frame, { isStandard = true, isFullscreen = false, pid = APP_PID } = {}) {
        this.id = nextWindowId++
        this.pid = pid
        this._frame = new StubRect(frame.x, frame.y, frame.w, frame.h)
        this.isStandard = isStandard
        this.isFullscreen = isFullscreen
        this.closed = false
        /** @type {Rect[]} */
        this.assigned = []
    }

    get frame() { return this.closed ? null : this._frame }

    set frame(f) {
        if (!f) return
        this.assigned.push(plain(f))
        this._frame = new StubRect(f.x, f.y, f.w, f.h)
    }

    // As HSWindow.screen: the screen holding the window, from its frame; null once closed.
    get screen() {
        if (this.closed) return null
        const cx = this._frame.x + this._frame.w / 2
        const cy = this._frame.y + this._frame.h / 2
        return stub.screens.find(s => cx >= s.fullFrame.x && cx < s.fullFrame.x + s.fullFrame.w
            && cy >= s.fullFrame.y && cy < s.fullFrame.y + s.fullFrame.h) ?? null
    }

    focus() {
        if (stub.focusLands) stub.focused = this
        stub.focusLog.push(this)
        return true
    }
}

class StubHotkey {
    /**
     * @param {string[]} mods
     * @param {string} key
     * @param {(() => void) | null} pressed
     * @param {(() => void) | null | undefined} repeat
     */
    constructor(mods, key, pressed, repeat) {
        this.mods = mods
        this.key = key
        this.pressed = pressed
        this.repeat = repeat ?? null
        this.enabled = false
        this.destroyed = false
    }

    enable() {
        if (stub.refuseEnable(this.key, this.mods)) return false
        this.enabled = true
        return true
    }

    disable() { this.enabled = false }

    destroy() {
        this.enabled = false
        this.destroyed = true
    }
}

class StubCanvas {
    /** @param {Rect} frame */
    constructor(frame) {
        this.frame = plain(frame)
        /** @type {HSCanvasElement[]} */
        this.elements = []
        /** @type {string | null} */
        this.levelName = null
        /** @type {string | null} */
        this.behaviorName = null
        this.ignoresMouse = false
        this.shown = false
        this.destroyed = false
        this.replaced = 0
    }

    assertAlive() {
        if (this.destroyed) throw new Error("canvas used after destroy()")
    }

    /** @param {string} name */
    level(name) { this.levelName = name; return this }
    /** @param {string} name */
    behavior(name) { this.behaviorName = name; return this }
    /** @param {boolean} flag */
    ignoreMouseEvents(flag) { this.ignoresMouse = flag; return this }
    show() { this.assertAlive(); this.shown = true; return this }
    destroy() { this.destroyed = true }

    /** @param {HSCanvasElement[]} elements */
    appendElements(elements) {
        this.assertAlive()
        this.elements.push(...elements)
        return this
    }

    /** @param {HSCanvasElement[]} elements */
    replaceElements(elements) {
        this.assertAlive()
        this.elements = [...elements]
        this.replaced++
        return this
    }
}

const stub = {
    /** @type {StubScreen[]} */
    screens: [],
    /** @type {StubWindow | null} */
    focused: null,
    /** @type {StubWindow[]} */
    ordered: [],
    /** @type {StubWindow[]} */
    focusLog: [],
    // Whether focus() moves focus at once; macOS may take a while.
    focusLands: true,
    /** @type {StubHotkey[]} */
    hotkeys: [],
    /** @type {(key: string, mods: string[]) => boolean} */
    refuseCreate: () => false,
    /** @type {(key: string, mods: string[]) => boolean} */
    refuseEnable: () => false,
    canvasFails: false,
    /** @type {string | null} An event whose listener registration throws */
    listenFails: null,
    /** @type {StubCanvas[]} */
    canvases: [],
    /** @type {Record<string, Set<Function>>} */
    listeners: { change: new Set(), spaceChange: new Set() },
    /** @type {Set<(app: {pid: number} | null) => void>} hs.application "didActivate" listeners */
    activateListeners: new Set(),
    /** @type {[string, Function][]} */
    offCalls: [],
    /** @type {string[]} */
    errors: [],
}

Object.assign(globalThis, {
    hs: {
        window: {
            focusedWindow: () => stub.focused,
            orderedWindows: () => [...stub.ordered],
        },
        hotkey: {
            /**
             * @param {string[]} mods @param {string} key @param {(() => void) | null} pressed
             * @param {(() => void) | null} [_released] @param {(() => void) | null} [repeat]
             */
            create: (mods, key, pressed, _released, repeat) => {
                if (stub.refuseCreate(key, mods)) return null
                const hotkey = new StubHotkey(mods, key, pressed, repeat)
                stub.hotkeys.push(hotkey)
                return hotkey
            },
        },
        canvas: {
            /** @param {Rect} frame */
            create: frame => {
                if (stub.canvasFails) throw new Error("no canvas")
                const canvas = new StubCanvas(frame)
                stub.canvases.push(canvas)
                return canvas
            },
        },
        application: {
            /** @param {string} event @param {(app: {pid: number} | null) => void} fn */
            on: (event, fn) => {
                assert.equal(event, "didActivate")
                stub.activateListeners.add(fn)
            },
            /** @param {string} event @param {(app: {pid: number} | null) => void} fn */
            off: (event, fn) => {
                assert.equal(event, "didActivate")
                stub.activateListeners.delete(fn)
            },
        },
        screen: {
            all: () => [...stub.screens],
            /** @param {string} event @param {Function} fn */
            on: (event, fn) => {
                if (stub.listenFails === event) throw new Error(`cannot listen to ${event}`)
                stub.listeners[event].add(fn)
            },
            /** @param {string} event @param {Function} fn */
            off: (event, fn) => {
                stub.offCalls.push([event, fn])
                stub.listeners[event].delete(fn)
            },
        },
    },
    HSRect: StubRect,
})

// The overlay logs handler failures with console.error; keep them for assertions.
console.error = (/** @type {unknown[]} */ ...args) => { stub.errors.push(args.join(" ")) }

const Grid = require("../Grid.spoon2/init.js")
const { DEFAULT_STYLE } = require("../Grid.spoon2/lib/overlay.js")

const grid3 = { cols: 3, rows: 3 }

/**
 * The frame set() gives a window on a cell, with the default margin.
 * @param {Cell} cell
 * @param {StubScreen} on
 * @param {{cols: number, rows: number}} grid
 */
function frameOf(cell, on, grid = grid3) {
    return cellToFrame(cell, on.frame, grid, 5)
}

/** @type {StubScreen} */
let screen
/** @type {StubWindow} */
let win

/**
 * A focused window exactly on a cell of a screen.
 * @param {Cell} cell
 * @param {StubScreen} on
 * @param {{cols: number, rows: number}} grid
 */
function windowAt(cell, on = screen, grid = grid3) {
    const w = new StubWindow(frameOf(cell, on, grid))
    stub.ordered.push(w)
    return w
}

const liveHotkeys = () => stub.hotkeys.filter(h => !h.destroyed)
const liveCanvases = () => stub.canvases.filter(c => !c.destroyed)
const listenerCount = () => stub.listeners.change.size + stub.listeners.spaceChange.size + stub.activateListeners.size

/**
 * Tells the overlay an application became frontmost, as hs.application's "didActivate" does.
 * @param {number} pid
 */
function activate(pid) {
    for (const listener of [...stub.activateListeners]) listener({ pid })
}

/** @param {string[]} mods */
const modsKey = mods => [...mods].sort().join("+")

/**
 * The enabled hotkey for a key and modifiers.
 * @param {string} key
 * @param {string[]} mods
 */
function hotkey(key, mods = []) {
    const found = liveHotkeys().filter(h => h.key === key && modsKey(h.mods) === modsKey(mods))
    assert.equal(found.length, 1, `one live hotkey for ${modsKey(mods)}+${key}`)
    assert.ok(found[0].enabled, `${key} is enabled`)
    return found[0]
}

/** @param {string} key @param {string[]} mods */
function press(key, mods = []) {
    const pressed = hotkey(key, mods).pressed
    assert.ok(pressed)
    pressed()
}

/** @param {string} key */
function holdRepeat(key) {
    const repeat = hotkey(key).repeat
    assert.ok(repeat, `${key} has a repeat callback`)
    repeat()
}

/**
 * A screen east of the default one, with its own grid.
 * @param {{cols: number, rows: number}} [grid]
 */
function addEast(grid) {
    const east = makeScreen("East", 1200)
    screen.neighbours.right = east
    east.neighbours.left = screen
    stub.screens.push(east)
    if (grid) Grid.screens = [{ match: "East", grid }]
    return east
}

/** The one canvas showing. */
function canvas() {
    const live = liveCanvases()
    assert.equal(live.length, 1)
    return live[0]
}

/** @param {StubCanvas} c */
const labels = c => c.elements.filter(e => e.type === "text").map(e => e.text)

/**
 * The rectangle drawn for a grid cell, in canvas coordinates.
 * @param {StubCanvas} c
 * @param {Cell} cell
 * @param {{cols: number, rows: number}} grid
 */
function cellRect(c, cell, grid = grid3) {
    const cw = c.frame.w / grid.cols
    const ch = c.frame.h / grid.rows
    const frame = { x: cell.x * cw, y: cell.y * ch, w: cell.w * cw, h: cell.h * ch }
    const found = c.elements.find(e => e.type === "rectangle" && e.frame
        && e.frame.x === frame.x && e.frame.y === frame.y && e.frame.w === frame.w && e.frame.h === frame.h)
    assert.ok(found, `a rectangle for cell ${JSON.stringify(cell)}`)
    return found
}

/**
 * The cells drawn as selected, read back from the one rectangle in the selected colour, or null
 * when none is drawn.
 * @param {StubCanvas} c
 * @param {{cols: number, rows: number}} grid
 * @returns {Cell | null}
 */
function selectedCells(c, grid = grid3) {
    const found = c.elements.filter(e => e.type === "rectangle" && e.fillColor === DEFAULT_STYLE.selectedColor)
    assert.ok(found.length <= 1, "at most one selection rectangle")
    // The overlay draws frames in points, never as percentages.
    const frame = /** @type {Rect | undefined} */ (found[0]?.frame)
    if (!frame) return null
    const cw = c.frame.w / grid.cols
    const ch = c.frame.h / grid.rows
    return { x: frame.x / cw, y: frame.y / ch, w: frame.w / cw, h: frame.h / ch }
}

/**
 * Whether a promise has settled, after pending callbacks have run.
 * @param {Promise<unknown>} promise
 */
async function isSettled(promise) {
    const pending = Symbol("pending")
    const result = await Promise.race([
        promise.then(() => true, () => true),
        new Promise(resolve => setImmediate(() => resolve(pending))),
    ])
    return result !== pending
}

beforeEach(() => {
    Grid.hide()
    Grid.grid = { cols: 3, rows: 3 }
    Grid.margin = 5
    Grid.screens = []
    Grid.hints = DEFAULT_HINTS
    Grid.style = { ...DEFAULT_STYLE }
    screen = makeScreen("Built-in")
    stub.screens = [screen]
    stub.ordered = []
    stub.focusLog = []
    stub.focusLands = true
    stub.hotkeys = []
    stub.refuseCreate = () => false
    stub.refuseEnable = () => false
    stub.canvasFails = false
    stub.listenFails = null
    stub.canvases = []
    stub.listeners = { change: new Set(), spaceChange: new Set() }
    stub.activateListeners = new Set()
    stub.offCalls = []
    stub.errors = []
    win = windowAt({ x: 1, y: 1, w: 1, h: 1 })
    stub.focused = win
})

const controlKeys = ["escape", "return", "delete", "space", "tab", "shift+tab", "left", "right", "up", "down"]

test("show: creates one canvas over the focused window's screen layout", () => {
    Grid.show()
    const c = canvas()
    assert.deepEqual(c.frame, plain(screen.frame))
    assert.equal(c.levelName, "overlay")
    assert.equal(c.behaviorName, "canJoinAllSpaces")
    assert.equal(c.ignoresMouse, true)
    assert.equal(c.shown, true)
})

test("show: canvas sits inside the screen's insets", () => {
    Grid.screens = [{ match: "Built-in", insets: { top: 20, left: 10 } }]
    Grid.show()
    assert.deepEqual(canvas().frame, { x: 10, y: 45, w: 1190, h: 780 })
})

/** The live hotkeys, as "mods+key". */
const boundKeys = () => liveHotkeys().map(h => (h.mods.length ? `${modsKey(h.mods)}+` : "") + h.key).sort()

test("show: binds the hint keys of the screen's layout, plus the controls, all enabled", () => {
    Grid.show()
    assert.deepEqual(boundKeys(), ["q", "w", "e", "a", "s", "d", "z", "x", "c", ...controlKeys].sort())
    assert.ok(liveHotkeys().every(h => h.enabled))
})

test("show: binds the hint keys every screen's layout uses, once each", () => {
    Grid.grid = { cols: 6, rows: 4 }
    addEast({ cols: 3, rows: 6 })
    Grid.show()
    const wide = ["1", "2", "3", "4", "5", "6", "q", "w", "e", "r", "t", "y",
        "a", "s", "d", "f", "g", "h", "z", "x", "c", "v", "b", "n"]
    const tall = ["f1", "f2", "f3", "shift+a", "shift+s", "shift+d"]
    assert.deepEqual(boundKeys(), [...wide, ...tall, ...controlKeys].sort())
})

test("show: only the arrows repeat", () => {
    Grid.show()
    const repeating = liveHotkeys().filter(h => h.repeat).map(h => h.key).sort()
    assert.deepEqual(repeating, ["down", "left", "right", "up"])
})

test("show: draws a labelled cell per hint, the window highlight and the key help", () => {
    Grid.show()
    const c = canvas()
    for (const label of ["Q", "W", "E", "A", "S", "D", "Z", "X", "C"]) assert.ok(labels(c).includes(label), label)
    assert.equal(cellRect(c, { x: 0, y: 0, w: 1, h: 1 }).fillColor, Grid.style.cellColor)
    const highlight = c.elements.find(e => e.strokeColor === DEFAULT_STYLE.highlightStrokeColor)
    const f = frameOf({ x: 1, y: 1, w: 1, h: 1 }, screen)
    assert.deepEqual(highlight?.frame, { x: f.x - screen.frame.x, y: f.y - screen.frame.y, w: f.w, h: f.h })
    assert.ok(labels(c).some(t => t?.includes("esc")), "help lists esc")
})

test("show: style.showExtraKeys false leaves out the key help", () => {
    Grid.style = { ...DEFAULT_STYLE, showExtraKeys: false }
    Grid.show()
    assert.ok(!labels(canvas()).some(t => t?.includes("esc")))
})

test("show: a partial style keeps the defaults for the keys it leaves out", () => {
    Grid.style = { cellColor: { red: 1, alpha: 0.5 } }
    Grid.show()
    const c = canvas()
    assert.deepEqual(cellRect(c, { x: 0, y: 0, w: 1, h: 1 }).fillColor, { red: 1, alpha: 0.5 })
    assert.ok(c.elements.some(e => e.strokeColor === DEFAULT_STYLE.highlightStrokeColor))
})

test("two hints place the window on their union and close the overlay", async () => {
    const shown = Grid.show()
    press("q")
    press("d")
    const cell = { x: 0, y: 0, w: 3, h: 2 }
    assert.deepEqual(win.assigned, [frameOf(cell, screen)])
    assert.deepEqual(liveCanvases(), [])
    assert.deepEqual(liveHotkeys(), [])
    const placed = await shown
    assert.equal(placed?.window, win)
    assert.deepEqual(placed?.cell, cell)
})

test("the first hint marks the cells it selects and keeps the same canvas", () => {
    Grid.show()
    const c = canvas()
    press("s")
    assert.equal(canvas(), c)
    assert.deepEqual(selectedCells(c), { x: 1, y: 1, w: 1, h: 1 })
    assert.equal(cellRect(c, { x: 1, y: 1, w: 1, h: 1 }).fillColor, DEFAULT_STYLE.cellColor)
    assert.equal(cellRect(c, { x: 0, y: 0, w: 1, h: 1 }).fillColor, DEFAULT_STYLE.cellColor)
})

test("on a grid wider than the hints, the selection is drawn at grid-cell resolution", async () => {
    const wide = { cols: 16, rows: 3 }
    Grid.grid = wide
    const shown = Grid.show()
    press("q")
    press("right")
    press("right")
    const c = canvas()
    assert.deepEqual(selectedCells(c, wide), { x: 0, y: 0, w: 4, h: 1 })
    // The hint cells under the selection keep their own colour.
    assert.equal(cellRect(c, { x: 3, y: 0, w: 2, h: 1 }, wide).fillColor, DEFAULT_STYLE.cellColor)
    press("return")
    assert.deepEqual((await shown)?.cell, { x: 0, y: 0, w: 4, h: 1 })
})

/** @type {[string, string[], number][]} */
const tallGridRows = [["shift-A", ["shift"], 3], ["A", [], 4]]

for (const [name, mods, row] of tallGridRows) {
    test(`on a grid taller than the hints, ${name} twice places the window on row ${row}`, async () => {
        Grid.grid = { cols: 3, rows: 6 }
        const shown = Grid.show()
        press("a", mods)
        press("a", mods)
        assert.deepEqual((await shown)?.cell, { x: 0, y: row, w: 1, h: 1 })
    })
}

test("hint, arrow, Return places the extended selection", async () => {
    const shown = Grid.show()
    press("q")
    press("right")
    holdRepeat("down")
    press("return")
    assert.deepEqual((await shown)?.cell, { x: 0, y: 0, w: 2, h: 2 })
})

test("Delete clears the selection", async () => {
    const shown = Grid.show()
    press("q")
    press("delete")
    assert.equal(selectedCells(canvas()), null)
    press("c")
    press("c")
    assert.deepEqual((await shown)?.cell, { x: 2, y: 2, w: 1, h: 1 })
})

test("a hint key only another screen's layout uses does nothing on this one", async () => {
    addEast({ cols: 6, rows: 2 })
    const shown = Grid.show()
    press("y")
    assert.ok(!(await isSettled(shown)))
    assert.equal(selectedCells(canvas()), null)
    assert.deepEqual(win.assigned, [])
})

test("Space on a window that doesn't fill the grid maximizes it and closes", async () => {
    const shown = Grid.show()
    press("space")
    assert.deepEqual((await shown)?.cell, { x: 0, y: 0, w: 3, h: 3 })
    assert.deepEqual(win.assigned, [frameOf({ x: 0, y: 0, w: 3, h: 3 }, screen)])
})

/** @type {[string, Rect][]} */
const nearlyFull = [
    ["rounds to the whole grid", { x: 80, y: 105, w: 1040, h: 700 }],
    ["fills the screen with no margins", { x: 0, y: 25, w: 1200, h: 800 }],
]

for (const [name, frame] of nearlyFull) {
    test(`Space on a window that ${name} places it on the full grid and closes`, async () => {
        win = new StubWindow(frame)
        stub.focused = win
        const shown = Grid.show()
        press("space")
        assert.deepEqual(win.assigned, [frameOf({ x: 0, y: 0, w: 3, h: 3 }, screen)])
        assert.deepEqual((await shown)?.cell, { x: 0, y: 0, w: 3, h: 3 })
    })
}

test("Space on a window already maximized at show does nothing", async () => {
    win = windowAt({ x: 0, y: 0, w: 3, h: 3 })
    stub.focused = win
    const shown = Grid.show()
    press("space")
    assert.deepEqual(win.assigned, [])
    assert.ok(!(await isSettled(shown)))
})

test("Space counts a window within a point of the full-grid frame as maximized", async () => {
    const full = frameOf({ x: 0, y: 0, w: 3, h: 3 }, screen)
    win = new StubWindow({ x: full.x + 1, y: full.y - 1, w: full.w - 1, h: full.h + 2 })
    stub.focused = win
    const shown = Grid.show()
    press("space")
    assert.deepEqual(win.assigned, [])
    assert.ok(!(await isSettled(shown)))
})

test("Escape resolves null", async () => {
    const shown = Grid.show()
    press("escape")
    assert.equal(await shown, null)
    assert.deepEqual(liveCanvases(), [])
    assert.deepEqual(liveHotkeys(), [])
})

test("hide: closes the overlay and resolves null", async () => {
    const shown = Grid.show()
    Grid.hide()
    assert.equal(await shown, null)
    assert.deepEqual(liveCanvases(), [])
    assert.deepEqual(liveHotkeys(), [])
    assert.equal(listenerCount(), 0)
})

test("hide: when closed does nothing", () => {
    Grid.hide()
    assert.equal(stub.offCalls.length, 0)
})

test("show: while open returns the open Promise and ignores its options", async () => {
    const first = Grid.show()
    const second = Grid.show({ cycle: true })
    assert.equal(second, first)
    assert.equal(stub.canvases.length, 1)
    press("q")
    press("q")
    assert.deepEqual((await first)?.cell, { x: 0, y: 0, w: 1, h: 1 })
})

test("show: after the overlay closes opens a new one", async () => {
    const first = Grid.show()
    press("escape")
    const second = Grid.show()
    assert.notEqual(second, first)
    assert.equal(liveCanvases().length, 1)
})

test("toggle: opens when closed and closes when open, returning a Promise both times", async () => {
    const opened = Grid.toggle()
    assert.ok(opened instanceof Promise)
    assert.equal(liveCanvases().length, 1)
    const closed = Grid.toggle()
    assert.ok(closed instanceof Promise)
    assert.deepEqual(liveCanvases(), [])
    assert.equal(await opened, null)
    assert.equal(await closed, null)
})

test("a screen change closes the overlay and removes both listeners", async () => {
    const shown = Grid.show()
    assert.equal(stub.listeners.change.size, 1)
    assert.equal(stub.listeners.spaceChange.size, 1)
    const [onChange] = stub.listeners.change
    const [onSpace] = stub.listeners.spaceChange
    onChange()
    assert.equal(await shown, null)
    assert.deepEqual(liveCanvases(), [])
    assert.deepEqual(stub.offCalls.map(([event]) => event).sort(), ["change", "spaceChange"])
    assert.deepEqual(stub.offCalls.map(([, fn]) => fn), stub.offCalls[0][0] === "change"
        ? [onChange, onSpace] : [onSpace, onChange])
    assert.equal(listenerCount(), 0)
})

test("spaceChange fired twice finishes once", async () => {
    const shown = Grid.show()
    const [onSpace] = stub.listeners.spaceChange
    onSpace()
    onSpace()
    assert.equal(await shown, null)
    assert.equal(stub.offCalls.length, 2)
    assert.equal(stub.canvases.length, 1)
})

test("ten show/hide cycles leave no listeners, hotkeys or canvases", () => {
    for (let i = 0; i < 10; i++) {
        Grid.show()
        Grid.hide()
    }
    assert.equal(listenerCount(), 0)
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(liveCanvases(), [])
    assert.equal(stub.canvases.length, 10)
})

/** @type {[string, () => void][]} */
const refusedTargets = [
    ["no focused window", () => { stub.focused = null }],
    ["a fullscreen window", () => { win.isFullscreen = true }],
    ["a non-standard window", () => { win.isStandard = false }],
    ["a closed window", () => { win.closed = true }],
]

for (const [name, arrange] of refusedTargets) {
    test(`show: with ${name} resolves null and creates nothing`, async () => {
        arrange()
        assert.equal(await Grid.show(), null)
        assert.equal(stub.hotkeys.length, 0)
        assert.equal(stub.canvases.length, 0)
        assert.equal(listenerCount(), 0)
    })
}

test("show: reads hints at each show", () => {
    Grid.show()
    Grid.hide()
    Grid.hints = [["u", "i", "o"], ["j", "k", "l"]]
    stub.hotkeys = []
    Grid.show()
    const keys = new Set(liveHotkeys().map(h => h.key))
    assert.ok(keys.has("u") && keys.has("l"))
    assert.ok(!keys.has("q"))
    // A 3×3 grid labelled from two rows uses both and the shifted copy of the first.
    assert.deepEqual(labels(canvas()).filter(t => t?.length && t.length <= 2).sort(),
        ["I", "J", "K", "L", "O", "U", "⇧I", "⇧O", "⇧U"].sort())
})

test("show: rejects invalid hints, naming the key, and creates nothing", async () => {
    Grid.hints = [["q", "w"], ["a", "q"]]
    await assert.rejects(Grid.show(), /"q"/)
    assert.equal(stub.hotkeys.length, 0)
    assert.equal(stub.canvases.length, 0)
    assert.equal(listenerCount(), 0)
})

test("a hint key that cannot be bound is logged and left unlabelled; the other hints work", async () => {
    stub.refuseCreate = key => key === "q"
    stub.refuseEnable = key => key === "w"
    const shown = Grid.show()
    const c = canvas()
    assert.ok(!labels(c).includes("Q"))
    assert.ok(!labels(c).includes("W"))
    assert.ok(labels(c).includes("E"))
    cellRect(c, { x: 0, y: 0, w: 1, h: 1 })
    assert.deepEqual(stub.errors, [
        '[Grid] could not bind hint key "q"; its cell has no label',
        '[Grid] could not bind hint key "w"; its cell has no label',
    ])
    assert.ok(!liveHotkeys().some(h => h.key === "q" || h.key === "w"))
    press("e")
    press("c")
    assert.deepEqual((await shown)?.cell, { x: 2, y: 0, w: 1, h: 3 })
})

test("show: rejects when no hint key can be bound, leaving nothing", async () => {
    stub.refuseEnable = key => !CONTROL_KEYS.includes(key)
    await assert.rejects(Grid.show(), /no hint key/)
    assert.ok(stub.hotkeys.length > 0)
    assert.deepEqual(liveHotkeys(), [])
    assert.equal(stub.canvases.length, 0)
    assert.equal(listenerCount(), 0)
})

/** @type {[string, () => void][]} */
const refusedControls = [
    ["created", () => { stub.refuseCreate = key => key === "escape" }],
    ["enabled", () => { stub.refuseEnable = key => key === "escape" }],
]

for (const [how, arrange] of refusedControls) {
    test(`show: a control key that cannot be ${how} rejects naming it, leaving nothing`, async () => {
        arrange()
        await assert.rejects(Grid.show(), /"escape"/)
        assert.deepEqual(liveHotkeys(), [])
        assert.equal(stub.canvases.length, 0)
        assert.equal(listenerCount(), 0)
    })
}

test("show: shift-Tab failing to bind rejects naming it", async () => {
    stub.refuseCreate = (key, mods) => key === "tab" && mods.includes("shift")
    await assert.rejects(Grid.show(), /"shift\+tab"/)
    assert.deepEqual(liveHotkeys(), [])
})

test("show: a canvas that fails to open rejects and deletes every hotkey", async () => {
    stub.canvasFails = true
    await assert.rejects(Grid.show(), /no canvas/)
    assert.deepEqual(liveHotkeys(), [])
    assert.equal(listenerCount(), 0)
    stub.canvasFails = false
    Grid.show()
    assert.equal(liveCanvases().length, 1)
})

test("another application activating closes the overlay without placing and removes its listener", async () => {
    const shown = Grid.show()
    assert.equal(stub.activateListeners.size, 1)
    activate(APP_PID + 1)
    assert.equal(await shown, null)
    assert.deepEqual(win.assigned, [])
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(liveCanvases(), [])
    assert.equal(listenerCount(), 0)
})

test("the target's own application activating keeps the overlay open", async () => {
    const shown = Grid.show()
    activate(APP_PID)
    assert.ok(!(await isSettled(shown)))
    assert.equal(liveCanvases().length, 1)
})

test("a hint pressed while another window has focus closes the overlay without placing", async () => {
    const shown = Grid.show()
    stub.focused = windowAt({ x: 0, y: 0, w: 1, h: 1 })
    press("q")
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(win.assigned, [])
    assert.equal(await shown, null)
})

test("show: a screens rule that throws for another screen rejects without throwing, leaving nothing", async () => {
    const east = addEast()
    Grid.screens = [{ match: s => /** @type {HSScreen} */ (s.toWest()).name === "Built-in", grid: { cols: 2, rows: 2 } }]
    win = windowAt({ x: 1, y: 1, w: 1, h: 1 }, east)
    stub.focused = win
    /** @type {Promise<unknown> | undefined} */
    let shown
    assert.doesNotThrow(() => { shown = Grid.show() })
    await assert.rejects(/** @type {Promise<unknown>} */ (shown), TypeError)
    assert.deepEqual(liveHotkeys(), [])
    assert.equal(stub.canvases.length, 0)
    assert.equal(listenerCount(), 0)
})

test("show: a listener that cannot be registered rejects, removing the ones that were", async () => {
    stub.listenFails = "spaceChange"
    await assert.rejects(Grid.show(), /cannot listen to spaceChange/)
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(liveCanvases(), [])
    assert.equal(listenerCount(), 0)
})

test("show: rejects a hint key that is not a string, creating nothing", async () => {
    Grid.hints = /** @type {string[][]} */ (/** @type {unknown} */ ([["q", 1]]))
    await assert.rejects(Grid.show(), /"1"/)
    assert.equal(stub.hotkeys.length, 0)
    assert.equal(stub.canvases.length, 0)
})

test("a screens rule that throws while the overlay is open tears it down", async () => {
    let broken = false
    Grid.screens = [{ match: () => { if (broken) throw new Error("bad rule"); return false } }]
    const shown = Grid.show()
    broken = true
    press("left")
    assert.equal(await shown, null)
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(liveCanvases(), [])
    assert.equal(listenerCount(), 0)
    assert.ok(stub.errors.some(e => e.startsWith("[Grid]") && e.includes("bad rule")), stub.errors.join("\n"))
})

test("a key pressed after the window closed finishes the overlay", async () => {
    const shown = Grid.show()
    win.closed = true
    press("q")
    assert.equal(await shown, null)
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(liveCanvases(), [])
})

test("a handler that throws logs the error and tears the overlay down", async t => {
    t.mock.method(Grid, "set", () => { throw new Error("boom") })
    const shown = Grid.show()
    press("q")
    press("q")
    assert.equal(await shown, null)
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(liveCanvases(), [])
    assert.equal(listenerCount(), 0)
    assert.ok(stub.errors.some(e => e.startsWith("[Grid]") && e.includes("boom")), stub.errors.join("\n"))
})

test("bindings.show logs why the overlay could not open", async () => {
    Grid.hints = [["q", "q"]]
    Grid.bindings.show.pressed()
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(stub.errors.some(e => e.startsWith("[Grid]") && e.includes('"q"')), stub.errors.join("\n"))
    assert.deepEqual(liveHotkeys(), [])
})

test("bindings.show opens the overlay on the focused window", () => {
    assert.ok(Grid.bindings.show.message)
    Grid.bindings.show.pressed()
    assert.equal(liveCanvases().length, 1)
})

test("an arrow with no selection moves the window to the next screen, onto its grid", async () => {
    const wide = { cols: 6, rows: 2 }
    const east = addEast(wide)
    win = windowAt({ x: 0, y: 2, w: 1, h: 1 })
    stub.focused = win
    const shown = Grid.show()
    const before = canvas()
    press("right")
    assert.deepEqual(win.assigned, [frameOf({ x: 0, y: 1, w: 1, h: 1 }, east, wide)])
    assert.ok(before.destroyed)
    assert.deepEqual(canvas().frame, plain(east.frame))
    // "y" and "h" label cells only on the six-column grid.
    press("y")
    press("h")
    const placed = await shown
    assert.equal(placed?.window, win)
    assert.deepEqual(placed?.cell, { x: 5, y: 0, w: 1, h: 2 })
    assert.deepEqual(win.assigned.at(-1), frameOf({ x: 5, y: 0, w: 1, h: 2 }, east, wide))
})

test("an arrow with no screen in that direction moves nothing", async () => {
    const shown = Grid.show()
    press("left")
    press("up")
    assert.deepEqual(win.assigned, [])
    assert.equal(liveCanvases().length, 1)
    press("escape")
    assert.equal(await shown, null)
})

test("a screen move is the placement Escape resolves with", async () => {
    addEast()
    const shown = Grid.show()
    press("right")
    press("escape")
    assert.deepEqual((await shown)?.cell, { x: 1, y: 1, w: 1, h: 1 })
})

test("a key pressed after the window closed resolves with the last placement", async () => {
    addEast()
    const shown = Grid.show()
    press("right")
    win.closed = true
    press("q")
    assert.deepEqual((await shown)?.cell, { x: 1, y: 1, w: 1, h: 1 })
    assert.deepEqual(liveHotkeys(), [])
})

test("Space on a maximized window restores the frame it had at show and stays open", async () => {
    const east = addEast()
    win = windowAt({ x: 0, y: 0, w: 3, h: 3 })
    stub.focused = win
    const atShow = plain(/** @type {StubRect} */ (win.frame))
    const shown = Grid.show()
    press("right")
    assert.deepEqual(win.assigned, [frameOf({ x: 0, y: 0, w: 3, h: 3 }, east)])
    press("space")
    assert.deepEqual(win.assigned.at(-1), atShow)
    assert.deepEqual(canvas().frame, plain(screen.frame))
    assert.ok(!(await isSettled(shown)))
})

/** Three windows, front to back, with the first focused. */
function threeWindows() {
    stub.ordered = []
    const a = windowAt({ x: 0, y: 0, w: 1, h: 1 })
    const b = windowAt({ x: 1, y: 0, w: 1, h: 1 })
    const c = windowAt({ x: 2, y: 0, w: 1, h: 1 })
    stub.focused = a
    return [a, b, c]
}

/** The target highlight: the rectangle outlined in a highlight colour. */
function highlight() {
    return canvas().elements.find(e => e.strokeColor === DEFAULT_STYLE.highlightStrokeColor
        || e.strokeColor === DEFAULT_STYLE.cyclingHighlightStrokeColor)
}

test("Tab visits each window once, in order, and highlights it in the cycling colours", async () => {
    const [a, b, c] = threeWindows()
    const shown = Grid.show()
    press("tab")
    press("tab")
    assert.deepEqual(stub.focusLog, [b, c])
    const f = /** @type {StubRect} */ (c.frame)
    assert.deepEqual(highlight()?.frame, { x: f.x - screen.frame.x, y: f.y - screen.frame.y, w: f.w, h: f.h })
    assert.equal(highlight()?.strokeColor, DEFAULT_STYLE.cyclingHighlightStrokeColor)
    press("tab")
    assert.deepEqual(stub.focusLog, [b, c, a])
    press("escape")
    assert.equal(await shown, null)
})

test("shift-Tab goes to the previous window", () => {
    const [, , c] = threeWindows()
    Grid.show()
    press("tab", ["shift"])
    assert.deepEqual(stub.focusLog, [c])
})

test("Tab skips a window that closed since the first Tab", () => {
    const [a, b, c] = threeWindows()
    Grid.show()
    press("tab")
    c.closed = true
    press("tab")
    assert.deepEqual(stub.focusLog, [b, a])
})

test("Tab skips fullscreen and non-standard windows", () => {
    const [a, b, c] = threeWindows()
    b.isFullscreen = true
    c.isStandard = false
    const d = windowAt({ x: 0, y: 1, w: 1, h: 1 })
    Grid.show()
    press("tab")
    press("tab")
    assert.deepEqual(stub.focusLog, [d, a])
})

test("with one window, Tab keeps it as the target", () => {
    stub.ordered = [win]
    Grid.show()
    press("tab")
    assert.deepEqual(stub.focusLog, [win])
    assert.equal(liveCanvases().length, 1)
})

test("Tab to a window of another application keeps the overlay open when that application activates", async () => {
    const [a] = threeWindows()
    const other = windowAt({ x: 2, y: 2, w: 1, h: 1 })
    other.pid = APP_PID + 1
    stub.ordered = [a, other]
    const shown = Grid.show()
    press("tab")
    activate(APP_PID + 1)
    assert.ok(!(await isSettled(shown)))
    press("q")
    press("q")
    assert.deepEqual(other.assigned, [frameOf({ x: 0, y: 0, w: 1, h: 1 }, screen)])
})

test("keys pressed after Tab, before macOS has moved the focus, act on the new target", () => {
    const [a, b] = threeWindows()
    stub.focusLands = false
    Grid.show()
    press("tab")
    assert.equal(stub.focused, a)
    press("q")
    press("q")
    assert.deepEqual(b.assigned, [frameOf({ x: 0, y: 0, w: 1, h: 1 }, screen)])
})

test("once Tab's focus has landed, a key pressed with another window focused closes the overlay", () => {
    const [, b, c] = threeWindows()
    stub.focusLands = false
    Grid.show()
    press("tab")
    stub.focused = b
    press("q")
    stub.focused = c
    press("w")
    assert.deepEqual(liveHotkeys(), [])
    assert.deepEqual(b.assigned, [])
})

test("after Tab, a key pressed with neither the target nor the window Tab left focused closes the overlay", async () => {
    const [, b, c] = threeWindows()
    const shown = Grid.show()
    press("tab")
    stub.focused = c
    press("q")
    assert.deepEqual(b.assigned, [])
    assert.deepEqual(liveHotkeys(), [])
    assert.equal(await shown, null)
})

test("cycling: after a placement moves on, a key pressed with a third window focused closes the overlay", async () => {
    const [a, b, c] = threeWindows()
    const shown = Grid.show({ cycle: true })
    press("q")
    press("q")
    assert.deepEqual(stub.focusLog, [b])
    stub.focused = c
    press("s")
    assert.deepEqual(b.assigned, [])
    assert.deepEqual(liveHotkeys(), [])
    assert.equal((await shown)?.window, a)
})

test("cycling: a placement moves on to the next window and stays open", async () => {
    const [a, b] = threeWindows()
    const shown = Grid.show({ cycle: true })
    press("s")
    press("s")
    assert.deepEqual(a.assigned, [frameOf({ x: 1, y: 1, w: 1, h: 1 }, screen)])
    assert.deepEqual(stub.focusLog, [b])
    assert.equal(liveCanvases().length, 1)
    press("escape")
    const placed = await shown
    assert.equal(placed?.window, a)
    assert.deepEqual(placed?.cell, { x: 1, y: 1, w: 1, h: 1 })
})

test("cycling: a key pressed after the target closed moves on to the next window", async () => {
    const [a, b] = threeWindows()
    const shown = Grid.show({ cycle: true })
    a.closed = true
    press("q")
    assert.deepEqual(stub.focusLog, [b])
    assert.ok(!(await isSettled(shown)))
    // The press only moved on; it did not start a selection on the new target.
    assert.equal(selectedCells(canvas()), null)
})

test("cycling: a selection made on a target that closed does not carry over to the next", () => {
    const [a, b] = threeWindows()
    Grid.show({ cycle: true })
    press("q")
    a.closed = true
    press("c")
    assert.deepEqual(stub.focusLog, [b])
    press("w")
    press("w")
    assert.deepEqual(b.assigned, [frameOf({ x: 1, y: 0, w: 1, h: 1 }, screen)])
})

test("cycling: with no live window left the overlay closes", async () => {
    stub.ordered = [win]
    const shown = Grid.show({ cycle: true })
    win.closed = true
    press("q")
    assert.equal(await shown, null)
    assert.deepEqual(liveHotkeys(), [])
})

test("Space restores the frame a window had when Tab made it the target", () => {
    const east = addEast()
    stub.ordered = []
    const a = windowAt({ x: 0, y: 0, w: 1, h: 1 })
    const b = windowAt({ x: 0, y: 0, w: 3, h: 3 })
    stub.focused = a
    Grid.show()
    press("tab")
    const atTab = plain(/** @type {StubRect} */ (b.frame))
    press("right")
    assert.deepEqual(b.assigned, [frameOf({ x: 0, y: 0, w: 3, h: 3 }, east)])
    press("space")
    assert.deepEqual(b.assigned.at(-1), atTab)
    assert.deepEqual(a.assigned, [])
})
