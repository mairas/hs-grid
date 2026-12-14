// @ts-check
const test = require("node:test")
const assert = require("node:assert/strict")
const { DEFAULT_HINTS, CONTROL_KEYS, hintLayout, validateHints } = require("../Grid.spoon2/lib/hints.js")

/** @typedef {import("../Grid.spoon2/lib/hints.js").Hint} Hint */

/**
 * The hint labels as rows, top to bottom, left to right.
 * @param {Hint[]} hints
 */
function labelRows(hints) {
    /** @type {Map<number, Hint[]>} */
    const rows = new Map()
    for (const hint of hints) {
        rows.set(hint.cell.y, [...(rows.get(hint.cell.y) ?? []), hint])
    }
    return [...rows.keys()]
        .sort((a, b) => a - b)
        .map((y) => (rows.get(y) ?? []).sort((a, b) => a.cell.x - b.cell.x).map((h) => h.label))
}

/**
 * Asserts that the hint cells tile the grid exactly: every grid cell is covered by one hint.
 * @param {Hint[]} hints
 * @param {{cols: number, rows: number}} grid
 */
function assertTiles(hints, grid) {
    /** @type {number[][]} */
    const cover = Array.from({ length: grid.rows }, () => Array(grid.cols).fill(0))
    for (const { cell } of hints) {
        for (let y = cell.y; y < cell.y + cell.h; y++) {
            for (let x = cell.x; x < cell.x + cell.w; x++) cover[y][x]++
        }
    }
    assert.deepEqual(cover, Array.from({ length: grid.rows }, () => Array(grid.cols).fill(1)))
}

test("DEFAULT_HINTS: hs1's 5x10 table in hs2 key names", () => {
    assert.deepEqual(DEFAULT_HINTS, [
        ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10"],
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
        ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
        ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";"],
        ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
    ])
})

test("hintLayout: a 3x3 grid uses the Q, A and Z rows", () => {
    const hints = hintLayout({ cols: 3, rows: 3 }, DEFAULT_HINTS)
    assert.deepEqual(labelRows(hints), [["Q", "W", "E"], ["A", "S", "D"], ["Z", "X", "C"]])
    assert.deepEqual(hints.find((h) => h.key === "s"), {
        key: "s", mods: [], label: "S", cell: { x: 1, y: 1, w: 1, h: 1 },
    })
    assertTiles(hints, { cols: 3, rows: 3 })
})

test("hintLayout: a 6x4 grid uses the digit, Q, A and Z rows with six columns", () => {
    const hints = hintLayout({ cols: 6, rows: 4 }, DEFAULT_HINTS)
    assert.deepEqual(labelRows(hints), [
        ["1", "2", "3", "4", "5", "6"],
        ["Q", "W", "E", "R", "T", "Y"],
        ["A", "S", "D", "F", "G", "H"],
        ["Z", "X", "C", "V", "B", "N"],
    ])
    assert.ok(hints.every((h) => h.mods.length === 0))
})

test("hintLayout: function key labels are uppercase", () => {
    const hints = hintLayout({ cols: 2, rows: 5 }, DEFAULT_HINTS)
    assert.deepEqual(labelRows(hints)[0], ["F1", "F2"])
})

test("hintLayout: a grid wider than the hints merges grid columns into hint cells", () => {
    const grid = { cols: 16, rows: 4 }
    const hints = hintLayout(grid, DEFAULT_HINTS)
    const topRow = hints.filter((h) => h.cell.y === 0).sort((a, b) => a.cell.x - b.cell.x)
    assert.equal(topRow.length, 10)
    assert.deepEqual(topRow.map((h) => h.label), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"])
    assert.ok(topRow.every((h) => h.cell.w === 1 || h.cell.w === 2))
    assert.equal(topRow.reduce((sum, h) => sum + h.cell.w, 0), 16)
    assertTiles(hints, grid)
})

test("hintLayout: a 12-row grid uses ten hint rows, the shifted half carrying shift", () => {
    const grid = { cols: 2, rows: 12 }
    const hints = hintLayout(grid, DEFAULT_HINTS)
    // hs1's _HINTROWS[10] = {1,6,2,7,3,8,9,4,10,5}; rows 6-10 are shifted copies of 1-5.
    assert.deepEqual(labelRows(hints).map((row) => row[0]), [
        "F1", "⇧F1", "1", "⇧1", "Q", "⇧Q", "⇧A", "A", "⇧Z", "Z",
    ])
    const shifted = hints.find((h) => h.label === "⇧Q")
    assert.equal(shifted?.key, "q")
    assert.deepEqual(shifted?.mods, ["shift"])
    assert.deepEqual(hints.find((h) => h.label === "Q")?.mods, [])
    assertTiles(hints, grid)
})

test("hintLayout: a 7-row grid follows hs1's row order", () => {
    // hs1's _HINTROWS[7] = {1,2,8,3,9,4,5}
    const hints = hintLayout({ cols: 1, rows: 7 }, DEFAULT_HINTS)
    assert.deepEqual(labelRows(hints).map((row) => row[0]), ["F1", "1", "⇧Q", "Q", "⇧A", "A", "Z"])
})

test("hintLayout: every grid height up to ten follows hs1's _HINTROWS", () => {
    // hs1 grid.lua _HINTROWS with braces as brackets (1-based; 6-10 are the shifted copies of 1-5).
    const hs1 = [[4], [3, 4], [3, 4, 5], [2, 3, 4, 5], [1, 2, 3, 4, 5], [1, 2, 3, 9, 4, 5], [1, 2, 8, 3, 9, 4, 5],
        [1, 2, 8, 3, 9, 4, 10, 5], [1, 7, 2, 8, 3, 9, 4, 10, 5], [1, 6, 2, 7, 3, 8, 9, 4, 10, 5]]
    const firstColumn = ["F1", "1", "Q", "A", "Z", "⇧F1", "⇧1", "⇧Q", "⇧A", "⇧Z"]
    hs1.forEach((rows, i) => {
        const hints = hintLayout({ cols: 1, rows: i + 1 }, DEFAULT_HINTS)
        assert.deepEqual(labelRows(hints).map((row) => row[0]), rows.map((r) => firstColumn[r - 1]))
    })
})

test("hintLayout: a 1x1 grid has one hint covering the grid", () => {
    assert.deepEqual(hintLayout({ cols: 1, rows: 1 }, DEFAULT_HINTS), [
        { key: "a", mods: [], label: "A", cell: { x: 0, y: 0, w: 1, h: 1 } },
    ])
})

test("hintLayout: a table of other than five rows uses the bottom rows, then shifted ones", () => {
    const hints = DEFAULT_HINTS.slice(1)
    const grid = { cols: 3, rows: 8 }
    const layout = hintLayout(grid, hints)
    assert.deepEqual(labelRows(layout).map((row) => row[0]), ["1", "Q", "A", "Z", "⇧1", "⇧Q", "⇧A", "⇧Z"])
    assertTiles(layout, grid)
    const short = hintLayout({ cols: 3, rows: 3 }, hints)
    assert.deepEqual(labelRows(short).map((row) => row[0]), ["Q", "A", "Z"])
})

test("hintLayout: word aliases get the character as label", () => {
    const layout = hintLayout({ cols: 2, rows: 1 }, [["semicolon", "comma"]])
    assert.deepEqual(layout.map((h) => h.label), [";", ","])
    assert.deepEqual(layout.map((h) => h.key), ["semicolon", "comma"])
})

test("validateHints: accepts the default table", () => {
    assert.equal(validateHints(DEFAULT_HINTS, CONTROL_KEYS), null)
})

test("validateHints: rejects a duplicate key, naming it", () => {
    const hints = [["q", "w"], ["e", "q"]]
    assert.match(validateHints(hints, CONTROL_KEYS) ?? "", /"q"/)
})

test("validateHints: duplicates are found case-insensitively and through aliases", () => {
    assert.match(validateHints([["q", "Q"]], CONTROL_KEYS) ?? "", /"Q"/)
    assert.match(validateHints([[";", "semicolon"]], CONTROL_KEYS) ?? "", /"semicolon"/)
})

test("validateHints: rejects a reserved control key, naming it", () => {
    for (const key of ["tab", "escape", "return", "delete", "space", "left", "right", "up", "down"]) {
        assert.match(validateHints([["q", key]], CONTROL_KEYS) ?? "", new RegExp(`"${key}"`))
    }
    assert.match(validateHints([["Escape"]], CONTROL_KEYS) ?? "", /"Escape"/)
})

test("validateHints: rejects a key that is not a string, naming it", () => {
    const hints = /** @type {string[][]} */ (/** @type {unknown} */ ([["q", 1]]))
    assert.match(validateHints(hints, CONTROL_KEYS) ?? "", /hint "1" is not a key name/)
})

test("validateHints: rejects an empty or ragged table", () => {
    assert.notEqual(validateHints([], CONTROL_KEYS), null)
    assert.notEqual(validateHints([[]], CONTROL_KEYS), null)
    assert.notEqual(validateHints([["q", "w"], ["e"]], CONTROL_KEYS), null)
})
