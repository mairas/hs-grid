// @ts-check
// The overlay's hs.* glue: draws the hints on a canvas, binds the keys, turns key presses into
// overlay-state events and carries out the effects. All placement goes through the Spoon's set().
// Hint keys are bound for every screen's layout at once, so moving to another screen needs no new
// hotkeys; one that cannot be bound is logged and its cell drawn unlabelled.

const { CONTROL_KEYS, hintLayout, validateHints } = require("./hints.js")
const { initialState, reduce, selectionCell } = require("./overlay-state.js")
const { neighbour } = require("./screens.js")

/** @typedef {import("./geometry.js").Cell} Cell */
/** @typedef {import("./geometry.js").Grid} Grid */
/** @typedef {import("./geometry.js").Rect} Rect */
/** @typedef {import("./geometry.js").Direction} Direction */
/** @typedef {import("./hints.js").Hint} Hint */
/** @typedef {import("./overlay-state.js").Event} Event */
/** @typedef {import("./overlay-state.js").Effect} Effect */

/**
 * How the overlay looks, after Hammerspoon 1's `hs.grid.ui`.
 * @typedef {object} Style
 * @property {HSCanvasColor} textColor Hint labels and the key help
 * @property {number} textSize The hint labels' largest font size; smaller cells get smaller labels
 * @property {HSCanvasColor} cellStrokeColor
 * @property {number} cellStrokeWidth
 * @property {HSCanvasColor} cellColor The fill of a hint cell
 * @property {HSCanvasColor} selectedColor The fill over the selected cells
 * @property {HSCanvasColor} highlightColor The fill over the target window
 * @property {HSCanvasColor} highlightStrokeColor The outline of the target window
 * @property {HSCanvasColor} cyclingHighlightColor `highlightColor` while cycling through windows
 * @property {HSCanvasColor} cyclingHighlightStrokeColor `highlightStrokeColor` while cycling
 * @property {number} highlightStrokeWidth
 * @property {boolean} showExtraKeys Show a box listing the overlay's other keys
 */

/**
 * Hammerspoon 1's `hs.grid.ui` defaults.
 * @type {Style}
 */
const DEFAULT_STYLE = {
    textColor: { red: 1, green: 1, blue: 1, alpha: 1 },
    textSize: 200,
    cellStrokeColor: { red: 0, green: 0, blue: 0, alpha: 1 },
    cellStrokeWidth: 5,
    cellColor: { red: 0, green: 0, blue: 0, alpha: 0.25 },
    selectedColor: { red: 0.2, green: 0.7, blue: 0, alpha: 0.4 },
    highlightColor: { red: 0.8, green: 0.8, blue: 0, alpha: 0.5 },
    highlightStrokeColor: { red: 0.8, green: 0.8, blue: 0, alpha: 1 },
    cyclingHighlightColor: { red: 0, green: 0.8, blue: 0.8, alpha: 0.5 },
    cyclingHighlightStrokeColor: { red: 0, green: 0.8, blue: 0.8, alpha: 1 },
    highlightStrokeWidth: 30,
    showExtraKeys: true,
}

/**
 * Where the overlay last placed a window.
 * @typedef {{window: HSWindow, cell: Cell}} Placement
 */

/**
 * What the overlay uses of the Spoon. `hints` and `style` are read when the overlay opens.
 * @typedef {object} GridApi
 * @property {string[][]} hints
 * @property {Partial<Style>} style
 * @property {(cell: Cell, options: {window: HSWindow, screen: HSScreen | null}) => Cell | null} set
 * @property {(window: HSWindow) => {cell: Cell, screen: HSScreen} | null} get
 * @property {(cell: Cell, screen: HSScreen) => HSRect} cellFrame
 * @property {(screen: HSScreen) => {grid: Grid, frame: Rect}} _layoutFor
 */

/**
 * An overlay, open or already closed.
 * @typedef {object} Session
 * @property {Promise<Placement | null>} promise Settles when the overlay closes
 * @property {() => boolean} isOpen
 * @property {() => void} close Closes the overlay; does nothing once it is closed
 */

const LEVEL = "overlay"
const ARROWS = /** @type {const} */ (["left", "right", "up", "down"])

// Label sizing for the system font: line height and bold capital width, in ems.
const LINE_HEIGHT_EM = 1.2
const CHAR_WIDTH_EM = 0.7
const LABEL_MAX_FILL = 0.8

// How far, in points, each edge of a window may be from the full-grid frame for Space to count
// it as maximized; macOS may round a frame it was given.
const MAXIMIZED_TOLERANCE = 1

const HELP_LINES = [
    "←→↑↓   select screen / extend selection",
    "⇥ / ⇧⇥   next / previous window",
    "space   maximize / restore",
    "esc   exit",
]
const HELP_TEXT_SIZE = 20
const HELP_WIDTH = 460
const HELP_PADDING = 20
const HELP_ALPHA = 0.75
const HELP_CORNER_RADIUS = 10

/**
 * @param {HSWindow | null} win
 * @returns {win is HSWindow}
 */
function alive(win) {
    return win !== null && win.frame !== null && win.screen !== null
}

/**
 * A window the overlay can act on.
 * @param {HSWindow | null} win
 * @returns {win is HSWindow}
 */
function eligible(win) {
    return alive(win) && win.isStandard && !win.isFullscreen
}

/**
 * @param {Rect | null} a
 * @param {Rect | null} b
 */
function sameRect(a, b) {
    return a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}

/**
 * Whether each edge of `a` is within `tolerance` points of the same edge of `b`.
 * @param {Rect} a
 * @param {Rect} b
 * @param {number} tolerance
 */
function nearRect(a, b, tolerance) {
    return Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance
        && Math.abs(a.x + a.w - (b.x + b.w)) <= tolerance && Math.abs(a.y + a.h - (b.y + b.h)) <= tolerance
}

/**
 * A key as hs.hotkey users write it, e.g. "shift+tab".
 * @param {string[]} mods
 * @param {string} key
 */
function keyName(mods, key) {
    return [...mods, key].join("+")
}

/** @param {unknown} error */
function describe(error) {
    return error instanceof Error ? error.message : String(error)
}

/**
 * The canvas elements for the overlay on one screen. The selection is drawn over the hint cells
 * in grid cells, so on a grid larger than the hint table it shows what Return would place.
 * @param {Style} style
 * @param {{grid: Grid, frame: Rect}} layout
 * @param {Hint[]} hints The layout's hints
 * @param {Cell | null} selected
 * @param {Rect} windowFrame
 * @param {boolean} cycling
 * @param {Set<string>} unbound keyName()s of hints whose keys could not be bound; drawn unlabelled
 * @returns {HSCanvasElement[]}
 */
function elements(style, layout, hints, selected, windowFrame, cycling, unbound) {
    const { grid, frame } = layout
    const cw = frame.w / grid.cols
    const ch = frame.h / grid.rows
    /** @type {HSCanvasElement[]} */
    const out = [{
        type: "rectangle",
        action: "strokeAndFill",
        frame: { x: windowFrame.x - frame.x, y: windowFrame.y - frame.y, w: windowFrame.w, h: windowFrame.h },
        fillColor: cycling ? style.cyclingHighlightColor : style.highlightColor,
        strokeColor: cycling ? style.cyclingHighlightStrokeColor : style.highlightStrokeColor,
        strokeWidth: style.highlightStrokeWidth,
    }]
    /** @param {Cell} cell */
    const toRect = cell => ({ x: cell.x * cw, y: cell.y * ch, w: cell.w * cw, h: cell.h * ch })
    for (const hint of hints) {
        out.push({
            type: "rectangle",
            action: "strokeAndFill",
            frame: toRect(hint.cell),
            fillColor: style.cellColor,
            strokeColor: style.cellStrokeColor,
            strokeWidth: style.cellStrokeWidth,
        })
    }
    if (selected) {
        out.push({
            type: "rectangle",
            action: "strokeAndFill",
            frame: toRect(selected),
            fillColor: style.selectedColor,
            strokeColor: style.cellStrokeColor,
            strokeWidth: style.cellStrokeWidth,
        })
    }
    for (const hint of hints) {
        if (unbound.has(keyName(hint.mods, hint.key))) continue
        const rect = toRect(hint.cell)
        const size = Math.min(
            style.textSize,
            (rect.h * LABEL_MAX_FILL) / LINE_HEIGHT_EM,
            (rect.w * LABEL_MAX_FILL) / (CHAR_WIDTH_EM * hint.label.length),
        )
        const lineHeight = size * LINE_HEIGHT_EM
        out.push({
            type: "text",
            text: hint.label,
            frame: { x: rect.x, y: rect.y + (rect.h - lineHeight) / 2, w: rect.w, h: lineHeight },
            textSize: size,
            textWeight: "bold",
            textColor: style.textColor,
            textAlignment: "center",
            textLineBreak: "clip",
        })
    }
    if (style.showExtraKeys) {
        const h = HELP_LINES.length * HELP_TEXT_SIZE * LINE_HEIGHT_EM + 2 * HELP_PADDING
        const box = { x: (frame.w - HELP_WIDTH) / 2, y: (frame.h - h) / 2, w: HELP_WIDTH, h }
        out.push({
            type: "rectangle",
            action: "fill",
            frame: box,
            fillColor: { ...style.cellStrokeColor, alpha: HELP_ALPHA },
            roundedRectRadii: HELP_CORNER_RADIUS,
        }, {
            type: "text",
            text: HELP_LINES.join("\n"),
            frame: { x: box.x + HELP_PADDING, y: box.y + HELP_PADDING, w: box.w - 2 * HELP_PADDING, h: box.h - 2 * HELP_PADDING },
            textSize: HELP_TEXT_SIZE,
            textColor: style.textColor,
        })
    }
    return out
}

/**
 * @param {Promise<Placement | null>} promise
 * @returns {Session}
 */
function closed(promise) {
    return { promise, isOpen: () => false, close: () => {} }
}

/**
 * Opens the overlay on the focused window.
 * @param {GridApi} spoon
 * @param {{cycle?: boolean}} [options] `cycle`: placing a window moves on to the next one
 *   instead of closing
 * @returns {Session} Already closed, with a Promise resolving null, when there is no focused
 *   standard window or it is fullscreen; with a rejected Promise, never a throw, when the hints
 *   are invalid, a control key cannot be bound, no hint key can, or anything else in opening the
 *   overlay fails, such as a `screens` rule that throws
 */
function openOverlay(spoon, { cycle = false } = {}) {
    const first = hs.window.focusedWindow()
    if (!eligible(first)) return closed(Promise.resolve(null))
    const hints = spoon.hints
    const style = { ...DEFAULT_STYLE, ...spoon.style }

    let target = first
    /** @type {HSRect | null} */
    let recordedFrame = target.frame
    let state = initialState(cycle)
    /** @type {Placement | null} */
    let last = null
    /**
     * The windows Tab steps through, taken at the first step, and the target's place in them.
     * @type {HSWindow[] | null}
     */
    let cycleList = null
    let cycleIndex = -1
    /**
     * The id of the window that had focus when cycling focused the target, until a key press
     * finds the target focused: macOS may still report this window focused, so a key pressed with
     * it focused is meant for the target. A click back on it in that time looks the same.
     * @type {number | null}
     */
    let focusedBeforeCycle = null
    /** @type {HSHotkey[]} */
    const hotkeys = []
    /** @type {Set<string>} */
    const unbound = new Set()
    /** @type {HSCanvas | null} */
    let canvas = null
    /** @type {Rect | null} */
    let canvasFrame = null
    let open = true
    /** @type {(value: Placement | null) => void} */
    let resolve = () => {}
    /** @type {Promise<Placement | null>} */
    const promise = new Promise(r => { resolve = r })
    /**
     * Removes the listeners registered so far.
     * @type {(() => void)[]}
     */
    const unlisteners = []
    const onScreenEvent = () => finish()
    // The canvas lets clicks through, so the user can switch to another app while it is open.
    /** @param {HSApplication | null} app */
    const onActivate = app => {
        if (app && app.pid !== target.pid) finish()
    }

    function teardown() {
        for (const hotkey of hotkeys) hotkey.destroy()
        for (const unlisten of unlisteners) unlisten()
        destroyCanvas()
    }

    function finish() {
        if (!open) return
        open = false
        try {
            teardown()
        } finally {
            resolve(last)
        }
    }

    function destroyCanvas() {
        canvas?.destroy()
        canvas = null
    }

    /** @param {HSWindow} win */
    function liveScreen(win) {
        const screen = win.screen
        if (!screen) throw new Error("the target window has no screen")
        return screen
    }

    function render() {
        const layout = spoon._layoutFor(liveScreen(target))
        const frame = target.frame
        if (!frame) throw new Error("the target window has no frame")
        const drawn = elements(style, layout, hintLayout(layout.grid, hints), selectionCell(state), frame, state.cycling, unbound)
        if (canvas && sameRect(canvasFrame, layout.frame)) {
            canvas.replaceElements(drawn)
            return
        }
        destroyCanvas()
        canvasFrame = layout.frame
        canvas = hs.canvas.create(layout.frame)
        canvas.level(LEVEL)
        canvas.behavior("canJoinAllSpaces")
        canvas.ignoreMouseEvents(true)
        canvas.appendElements(drawn)
        canvas.show()
    }

    /** @param {Cell} cell */
    function place(cell) {
        const placed = spoon.set(cell, { window: target, screen: target.screen })
        if (placed) last = { window: target, cell: placed }
    }

    /** @param {Direction} dir */
    function moveToScreen(dir) {
        const next = neighbour(liveScreen(target), dir)
        const at = next && spoon.get(target)
        if (!next || !at) return
        const placed = spoon.set(at.cell, { window: target, screen: next })
        if (placed) last = { window: target, cell: placed }
    }

    /**
     * Makes the next live window in the cycle list the target.
     * @param {1 | -1} step
     * @returns {boolean} false when no window in the list is left to target
     */
    function cycleTarget(step) {
        if (!cycleList) {
            cycleList = hs.window.orderedWindows().filter(eligible)
            cycleIndex = cycleList.findIndex(w => w.id === target.id)
        }
        const count = cycleList.length
        // A target missing from the list counts as just before its first window.
        const from = cycleIndex < 0 && step < 0 ? 0 : cycleIndex
        for (let i = 1; i <= count; i++) {
            const index = (((from + step * i) % count) + count) % count
            const win = cycleList[index]
            if (!eligible(win)) continue
            cycleIndex = index
            target = win
            recordedFrame = win.frame
            focusedBeforeCycle = hs.window.focusedWindow()?.id ?? null
            win.focus()
            return true
        }
        return false
    }

    /** @param {Effect[]} effects */
    function run(effects) {
        for (const effect of effects) {
            switch (effect.type) {
                case "place": place(effect.cell); break
                case "moveToScreen": moveToScreen(effect.dir); break
                case "restore": if (recordedFrame) target.frame = recordedFrame; break
                case "cycle":
                    if (!cycleTarget(effect.step)) {
                        finish()
                        return
                    }
                    break
                case "finish": finish(); return
                case "render": render(); break
            }
        }
    }

    /**
     * Runs a key press, unless the overlay has closed. Any failure closes the overlay, so its
     * hotkeys cannot stay registered.
     * @param {() => Event | null} toEvent The event for the press, or null to ignore it
     */
    function handle(toEvent) {
        if (!open) return
        try {
            if (!alive(target)) {
                if (!state.cycling) {
                    finish()
                    return
                }
                // A selection made on the closed window would join the next window's first hint.
                state = { ...state, selection: null }
                run([{ type: "cycle", step: 1 }, { type: "render" }])
                return
            }
            // The user has moved on to another window; a key meant for it must not move the target.
            const focused = hs.window.focusedWindow()
            if (focused?.id === target.id) focusedBeforeCycle = null
            else if (focused && focused.id !== focusedBeforeCycle) {
                finish()
                return
            }
            const event = toEvent()
            if (!event) return
            const screen = liveScreen(target)
            const { grid } = spoon._layoutFor(screen)
            // The frame set() gives a window on the whole grid.
            const maximized = spoon.cellFrame({ x: 0, y: 0, w: grid.cols, h: grid.rows }, screen).fit(screen.frame)
            const ctx = {
                grid,
                isMaximized: target.frame !== null && nearRect(target.frame, maximized, MAXIMIZED_TOLERANCE),
                canRestore: recordedFrame !== null && !sameRect(recordedFrame, target.frame),
            }
            const result = reduce(state, event, ctx)
            state = result.state
            run(result.effects)
        } catch (error) {
            console.error(`[Grid] overlay key handler failed: ${describe(error)}`)
            finish()
        }
    }

    /**
     * The hint a key press selects on the target window's screen now.
     * @param {string} key
     * @param {string[]} mods
     * @returns {Event | null}
     */
    function hintEvent(key, mods) {
        const { grid } = spoon._layoutFor(liveScreen(target))
        const hint = hintLayout(grid, hints).find(h => h.key === key && h.mods.join() === mods.join())
        return hint ? { type: "hint", cell: hint.cell } : null
    }

    /** @type {{mods: string[], key: string, pressed: () => void, repeat?: () => void}[]} */
    const controls = [
        { mods: [], key: "escape", pressed: () => handle(() => ({ type: "escape" })) },
        { mods: [], key: "return", pressed: () => handle(() => ({ type: "return" })) },
        { mods: [], key: "delete", pressed: () => handle(() => ({ type: "delete" })) },
        { mods: [], key: "space", pressed: () => handle(() => ({ type: "space" })) },
        { mods: [], key: "tab", pressed: () => handle(() => ({ type: "tab", step: 1 })) },
        { mods: ["shift"], key: "tab", pressed: () => handle(() => ({ type: "tab", step: -1 })) },
        ...ARROWS.map(dir => ({
            mods: [],
            key: dir,
            pressed: () => handle(() => ({ type: "arrow", dir })),
            repeat: () => handle(() => ({ type: "arrow", dir, repeat: true })),
        })),
    ]

    /** @param {string} message */
    function setupError(message) {
        return new Error(`Grid: ${message}`)
    }

    // Anything here can throw (a screens rule is user code): tear down what was made and reject,
    // so no hotkey stays registered with no overlay to remove it.
    try {
        const invalid = validateHints(hints, CONTROL_KEYS)
        if (invalid) throw setupError(invalid)

        // Every hint of every screen's layout, so a move to another screen finds its keys bound.
        /** @type {Map<string, Hint>} */
        const hintKeys = new Map()
        for (const screen of hs.screen.all()) {
            for (const hint of hintLayout(spoon._layoutFor(screen).grid, hints)) hintKeys.set(keyName(hint.mods, hint.key), hint)
        }

        for (const { mods, key, pressed, repeat } of controls) {
            const hotkey = hs.hotkey.create(mods, key, pressed, null, repeat ?? null)
            if (hotkey) hotkeys.push(hotkey)
            if (!hotkey?.enable()) {
                throw setupError(`the control key "${keyName(mods, key)}" cannot be bound as a hotkey; another app may hold it`)
            }
        }
        for (const [name, { mods, key }] of hintKeys) {
            const hotkey = hs.hotkey.create(mods, key, () => handle(() => hintEvent(key, mods)), null, null)
            if (hotkey?.enable()) {
                hotkeys.push(hotkey)
                continue
            }
            hotkey?.destroy()
            unbound.add(name)
            console.error(`[Grid] could not bind hint key "${name}"; its cell has no label`)
        }
        if (unbound.size === hintKeys.size) throw setupError("no hint key could be bound as a hotkey")

        render()
        hs.screen.on("change", onScreenEvent)
        unlisteners.push(() => hs.screen.off("change", onScreenEvent))
        hs.screen.on("spaceChange", onScreenEvent)
        unlisteners.push(() => hs.screen.off("spaceChange", onScreenEvent))
        hs.application.on("didActivate", onActivate)
        unlisteners.push(() => hs.application.off("didActivate", onActivate))
    } catch (error) {
        open = false
        teardown()
        return closed(Promise.reject(error))
    }

    return { promise, isOpen: () => open, close: finish }
}

module.exports = { DEFAULT_STYLE, openOverlay }
