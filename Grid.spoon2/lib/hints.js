// @ts-check
// Hint keys for the overlay, following Hammerspoon 1's hs.grid. Pure functions with no hs.*
// calls, so they run under node --test.

/** @typedef {import("./geometry.js").Cell} Cell */
/** @typedef {import("./geometry.js").Grid} Grid */

/**
 * A hint shown on the overlay: the hotkey that selects it, its on-screen label, and the grid
 * cells it covers.
 * @typedef {{key: string, mods: string[], label: string, cell: Cell}} Hint
 */

/**
 * hs1's hint table in hs.hotkey key names. Rows top to bottom; each grid row is labelled from
 * one row of this table or of its shifted copy.
 * @type {string[][]}
 */
const DEFAULT_HINTS = [
    ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10"],
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";"],
    ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
]

/**
 * Keys the overlay binds for its own controls, so they cannot be hints.
 * @type {string[]}
 */
const CONTROL_KEYS = ["tab", "escape", "return", "delete", "space", "left", "right", "up", "down"]

// hs.hotkey's word names for punctuation; a word and its character are the same key.
/** @type {Record<string, string>} */
const CHARACTER_ALIASES = {
    minus: "-",
    equal: "=",
    leftbracket: "[",
    rightbracket: "]",
    backslash: "\\",
    semicolon: ";",
    quote: "'",
    comma: ",",
    period: ".",
    slash: "/",
    grave: "`",
}

// hs1's _HINTROWS, 0-based: for a grid of N rows (N = index + 1), which rows of the doubled
// five-row table label the grid rows, top to bottom. Rows 5-9 are the shifted copies of 0-4.
const HS1_HINT_ROWS = [
    [3],
    [2, 3],
    [2, 3, 4],
    [1, 2, 3, 4],
    [0, 1, 2, 3, 4],
    [0, 1, 2, 8, 3, 4],
    [0, 1, 7, 2, 8, 3, 4],
    [0, 1, 7, 2, 8, 3, 9, 4],
    [0, 6, 1, 7, 2, 8, 3, 9, 4],
    [0, 5, 1, 6, 2, 7, 8, 3, 9, 4],
]

const SHIFT_MARK = "⇧"

/**
 * The key a name resolves to in hs.hotkey, which matches names case-insensitively and treats a
 * punctuation word as its character.
 * @param {string} key
 */
function canonicalKey(key) {
    const lowered = key.toLowerCase()
    return CHARACTER_ALIASES[lowered] ?? lowered
}

/**
 * Which rows of the doubled table (base rows, then their shifted copies) label a grid with
 * `count` hint rows.
 * @param {number} count
 * @param {number} baseRows
 * @returns {number[]}
 */
function hintRowIndices(count, baseRows) {
    if (baseRows === HS1_HINT_ROWS[4].length) return HS1_HINT_ROWS[count - 1]
    if (count <= baseRows) return Array.from({ length: count }, (_, i) => baseRows - count + i)
    return Array.from({ length: count }, (_, i) => i)
}

/**
 * Splits `total` grid units into `parts` contiguous spans of near-equal size, the way hs1 did.
 * @param {number} part
 * @param {number} parts
 * @param {number} total
 */
function span(part, parts, total) {
    const start = Math.round((part / parts) * total)
    return { start, size: Math.round(((part + 1) / parts) * total) - start }
}

/**
 * The hints for a grid. A grid of up to the table's width and twice its height gets one hint per
 * grid cell; a larger grid gets hint cells covering several grid cells each, tiling the grid with
 * no gaps or overlaps.
 * @param {Grid} grid
 * @param {string[][]} hints A table accepted by validateHints
 * @returns {Hint[]}
 */
function hintLayout(grid, hints) {
    const baseRows = hints.length
    const hintCols = Math.min(grid.cols, hints[0].length)
    const hintRows = Math.min(grid.rows, 2 * baseRows)
    const rowIndices = hintRowIndices(hintRows, baseRows)
    /** @type {Hint[]} */
    const layout = []
    for (let hy = 0; hy < hintRows; hy++) {
        const row = rowIndices[hy]
        const shifted = row >= baseRows
        const ys = span(hy, hintRows, grid.rows)
        for (let hx = 0; hx < hintCols; hx++) {
            const key = hints[shifted ? row - baseRows : row][hx]
            const xs = span(hx, hintCols, grid.cols)
            layout.push({
                key,
                mods: shifted ? ["shift"] : [],
                label: (shifted ? SHIFT_MARK : "") + canonicalKey(key).toUpperCase(),
                cell: { x: xs.start, y: ys.start, w: xs.size, h: ys.size },
            })
        }
    }
    return layout
}

/**
 * Checks a hint table: non-empty rows of equal length of string keys, no key twice, no reserved
 * key. Whether hs.hotkey can bind each key is for the caller to check.
 * @param {string[][]} hints
 * @param {string[]} reserved Keys the overlay binds itself, such as CONTROL_KEYS
 * @returns {string | null} An error message naming the offending key, or null when valid
 */
function validateHints(hints, reserved) {
    if (hints.length === 0 || hints[0].length === 0) return "hints must have at least one row and column"
    if (hints.some((row) => row.length !== hints[0].length)) return "hints rows must all have the same length"
    const reservedKeys = new Set(reserved.map(canonicalKey))
    const seen = new Set()
    for (const key of hints.flat()) {
        if (typeof key !== "string") return `hint "${String(key)}" is not a key name`
        const canonical = canonicalKey(key)
        if (reservedKeys.has(canonical)) return `hint "${key}" is a control key of the overlay`
        if (seen.has(canonical)) return `hint "${key}" appears more than once`
        seen.add(canonical)
    }
    return null
}

module.exports = {
    DEFAULT_HINTS,
    CONTROL_KEYS,
    hintLayout,
    validateHints,
}
