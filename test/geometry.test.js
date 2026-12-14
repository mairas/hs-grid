// @ts-check
const test = require("node:test")
const assert = require("node:assert/strict")
const {
    cellToFrame,
    frameToCell,
    pushCell,
    cellOnNeighbour,
    resizeCell,
    clampCell,
    unionCell,
    insetRect,
} = require("../Grid.spoon2/lib/geometry.js")

const grid = { cols: 6, rows: 4 }
const margin = 6
const screen = { x: 0, y: 25, w: 1200, h: 800 }

test("cellToFrame: full-screen cell keeps the full margin on every edge", () => {
    assert.deepEqual(cellToFrame({ x: 0, y: 0, w: 6, h: 4 }, screen, grid, margin), {
        x: 6, y: 31, w: 1188, h: 788,
    })
})

test("cellToFrame: interior edges get half a margin so neighbours are one margin apart", () => {
    const left = cellToFrame({ x: 0, y: 0, w: 3, h: 4 }, screen, grid, margin)
    const right = cellToFrame({ x: 3, y: 0, w: 3, h: 4 }, screen, grid, margin)
    assert.deepEqual(left, { x: 6, y: 31, w: 591, h: 788 })
    assert.deepEqual(right, { x: 603, y: 31, w: 591, h: 788 })
    assert.equal(right.x - (left.x + left.w), margin)
})

test("cellToFrame: an interior cell gets half margins on all sides", () => {
    assert.deepEqual(cellToFrame({ x: 2, y: 1, w: 2, h: 2 }, screen, grid, margin), {
        x: 403, y: 228, w: 394, h: 394,
    })
})

test("cellToFrame: offsets by the screen origin", () => {
    const second = { x: 1200, y: -200, w: 1200, h: 800 }
    const frame = cellToFrame({ x: 0, y: 0, w: 6, h: 4 }, second, grid, margin)
    assert.equal(frame.x, 1206)
    assert.equal(frame.y, -194)
})

test("cellToFrame: clamps a cell that extends past the grid", () => {
    assert.deepEqual(
        cellToFrame({ x: 5, y: 3, w: 4, h: 4 }, screen, grid, margin),
        cellToFrame({ x: 5, y: 3, w: 1, h: 1 }, screen, grid, margin),
    )
    assert.deepEqual(
        cellToFrame({ x: -2, y: -1, w: 0, h: 0 }, screen, grid, margin),
        cellToFrame({ x: 0, y: 0, w: 1, h: 1 }, screen, grid, margin),
    )
})

test("frameToCell: inverts cellToFrame", () => {
    for (const cell of [
        { x: 0, y: 0, w: 6, h: 4 },
        { x: 3, y: 2, w: 3, h: 2 },
        { x: 2, y: 1, w: 2, h: 2 },
    ]) {
        assert.deepEqual(frameToCell(cellToFrame(cell, screen, grid, margin), screen, grid), cell)
    }
})

test("frameToCell: rounds an unaligned frame to the nearest cell, at least 1x1", () => {
    assert.deepEqual(frameToCell({ x: 130, y: 240, w: 30, h: 10 }, screen, grid), {
        x: 1, y: 1, w: 1, h: 1,
    })
})

test("pushCell: moves one cell inside the grid", () => {
    assert.deepEqual(pushCell({ x: 1, y: 1, w: 2, h: 2 }, "right", grid), { x: 2, y: 1, w: 2, h: 2 })
    assert.deepEqual(pushCell({ x: 1, y: 1, w: 2, h: 2 }, "left", grid), { x: 0, y: 1, w: 2, h: 2 })
    assert.deepEqual(pushCell({ x: 1, y: 1, w: 2, h: 2 }, "down", grid), { x: 1, y: 2, w: 2, h: 2 })
    assert.deepEqual(pushCell({ x: 1, y: 1, w: 2, h: 2 }, "up", grid), { x: 1, y: 0, w: 2, h: 2 })
})

test("pushCell: returns null at the grid edge, where the window moves to the next screen", () => {
    assert.equal(pushCell({ x: 4, y: 0, w: 2, h: 2 }, "right", grid), null)
    assert.equal(pushCell({ x: 0, y: 0, w: 2, h: 2 }, "left", grid), null)
    assert.equal(pushCell({ x: 0, y: 2, w: 2, h: 2 }, "down", grid), null)
    assert.equal(pushCell({ x: 0, y: 0, w: 2, h: 2 }, "up", grid), null)
})

test("cellOnNeighbour: lands on the edge facing the old screen, keeping size and the other axis", () => {
    const cell = { x: 0, y: 1, w: 2, h: 2 }
    assert.deepEqual(cellOnNeighbour(cell, "left", grid), { x: 4, y: 1, w: 2, h: 2 })
    assert.deepEqual(cellOnNeighbour({ x: 4, y: 1, w: 2, h: 2 }, "right", grid), { x: 0, y: 1, w: 2, h: 2 })
    assert.deepEqual(cellOnNeighbour({ x: 3, y: 0, w: 3, h: 2 }, "up", grid), { x: 3, y: 2, w: 3, h: 2 })
    assert.deepEqual(cellOnNeighbour({ x: 3, y: 2, w: 3, h: 2 }, "down", grid), { x: 3, y: 0, w: 3, h: 2 })
})

test("resizeCell: wider grows rightwards, and leftwards once at the right edge", () => {
    assert.deepEqual(resizeCell({ x: 1, y: 0, w: 2, h: 2 }, "wider", grid), { x: 1, y: 0, w: 3, h: 2 })
    assert.deepEqual(resizeCell({ x: 3, y: 0, w: 3, h: 2 }, "wider", grid), { x: 2, y: 0, w: 4, h: 2 })
    assert.deepEqual(resizeCell({ x: 0, y: 0, w: 6, h: 2 }, "wider", grid), { x: 0, y: 0, w: 6, h: 2 })
})

test("resizeCell: taller grows downwards, and upwards once at the bottom edge", () => {
    assert.deepEqual(resizeCell({ x: 0, y: 0, w: 2, h: 2 }, "taller", grid), { x: 0, y: 0, w: 2, h: 3 })
    assert.deepEqual(resizeCell({ x: 0, y: 2, w: 2, h: 2 }, "taller", grid), { x: 0, y: 1, w: 2, h: 3 })
    assert.deepEqual(resizeCell({ x: 0, y: 0, w: 2, h: 4 }, "taller", grid), { x: 0, y: 0, w: 2, h: 4 })
})

test("resizeCell: thinner and shorter stop at one cell", () => {
    assert.deepEqual(resizeCell({ x: 1, y: 1, w: 2, h: 2 }, "thinner", grid), { x: 1, y: 1, w: 1, h: 2 })
    assert.deepEqual(resizeCell({ x: 1, y: 1, w: 1, h: 2 }, "thinner", grid), { x: 1, y: 1, w: 1, h: 2 })
    assert.deepEqual(resizeCell({ x: 1, y: 1, w: 2, h: 2 }, "shorter", grid), { x: 1, y: 1, w: 2, h: 1 })
    assert.deepEqual(resizeCell({ x: 1, y: 1, w: 2, h: 1 }, "shorter", grid), { x: 1, y: 1, w: 2, h: 1 })
})

test("clampCell: keeps a cell inside the grid with at least 1x1", () => {
    assert.deepEqual(clampCell({ x: 5, y: 3, w: 4, h: 4 }, grid), { x: 5, y: 3, w: 1, h: 1 })
    assert.deepEqual(clampCell({ x: -1, y: -1, w: 0, h: 0 }, grid), { x: 0, y: 0, w: 1, h: 1 })
})

test("unionCell: the smallest cell covering both, whatever the order", () => {
    const a = { x: 0, y: 0, w: 1, h: 1 }
    const b = { x: 2, y: 1, w: 1, h: 1 }
    assert.deepEqual(unionCell(a, b), { x: 0, y: 0, w: 3, h: 2 })
    assert.deepEqual(unionCell(b, a), { x: 0, y: 0, w: 3, h: 2 })
    assert.deepEqual(unionCell(a, a), a)
    assert.deepEqual(unionCell({ x: 1, y: 0, w: 2, h: 3 }, { x: 0, y: 1, w: 1, h: 1 }), { x: 0, y: 0, w: 3, h: 3 })
})

test("insetRect: shrinks by each given side, missing sides are 0", () => {
    assert.deepEqual(insetRect(screen, { top: 20, left: 10 }), { x: 10, y: 45, w: 1190, h: 780 })
    assert.deepEqual(insetRect(screen, { right: 5, bottom: 15 }), { x: 0, y: 25, w: 1195, h: 785 })
    assert.deepEqual(insetRect(screen, undefined), screen)
})
