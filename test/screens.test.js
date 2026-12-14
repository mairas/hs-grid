// @ts-check
const test = require("node:test")
const assert = require("node:assert/strict")
const { resolveLayout } = require("../Grid.spoon2/lib/screens.js")

const defaultGrid = { cols: 3, rows: 3 }
const info = { name: "LG HDR 4K", uuid: "37D8832A-2D66-02CA-B9F7-8F30A301B230", w: 2560, h: 1440 }
const screen = { id: 7 }
const wide = { cols: 6, rows: 4 }
const insets = { top: 20, left: 10 }

/** @param {import("../Grid.spoon2/lib/screens.js").ScreenRule<typeof screen>[]} rules */
const resolve = rules => resolveLayout(rules, defaultGrid, info, screen)

test("resolveLayout: matches a rule by screen name", () => {
    assert.deepEqual(resolve([{ match: "LG HDR 4K", grid: wide }]), { grid: wide, insets: undefined })
})

test("resolveLayout: matches a rule by WxH resolution", () => {
    assert.deepEqual(resolve([{ match: "2560x1440", grid: wide }]).grid, wide)
})

test("resolveLayout: rounds a fractional size before matching the resolution", () => {
    const scaled = { ...info, w: 1511.5, h: 944.4 }
    assert.deepEqual(resolveLayout([{ match: "1512x944", grid: wide }], defaultGrid, scaled, screen).grid, wide)
})

test("resolveLayout: matches a rule by UUID", () => {
    assert.deepEqual(resolve([{ match: info.uuid, grid: wide }]).grid, wide)
})

test("resolveLayout: matches a rule by predicate, which receives the screen object", () => {
    /** @type {unknown[]} */
    const seen = []
    const layout = resolve([{ match: s => { seen.push(s); return s.id === 7 }, grid: wide }])
    assert.deepEqual(layout.grid, wide)
    assert.deepEqual(seen, [screen])
})

test("resolveLayout: a predicate that returns false does not match", () => {
    assert.deepEqual(resolve([{ match: () => false, grid: wide }]).grid, defaultGrid)
})

test("resolveLayout: a string matching nothing does not match", () => {
    assert.deepEqual(resolve([{ match: "1920x1080", grid: wide }]).grid, defaultGrid)
})

test("resolveLayout: the first matching rule wins", () => {
    const tall = { cols: 2, rows: 5 }
    assert.deepEqual(
        resolve([
            { match: "1920x1080", grid: { cols: 1, rows: 1 } },
            { match: "LG HDR 4K", grid: wide, insets },
            { match: info.uuid, grid: tall },
        ]),
        { grid: wide, insets },
    )
})

test("resolveLayout: no matching rule gives the default grid and no insets", () => {
    assert.deepEqual(resolve([]), { grid: defaultGrid, insets: undefined })
})

test("resolveLayout: a rule with only insets keeps the default grid", () => {
    assert.deepEqual(resolve([{ match: "LG HDR 4K", insets }]), { grid: defaultGrid, insets })
})
