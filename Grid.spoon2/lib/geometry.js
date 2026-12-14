// @ts-check
// Grid cell geometry, following Hammerspoon 1's hs.grid. Pure functions with no hs.* calls,
// so they run under node --test.

/** @typedef {{x: number, y: number, w: number, h: number}} Rect */
/** @typedef {{x: number, y: number, w: number, h: number}} Cell */
/** @typedef {{cols: number, rows: number}} Grid */
/** @typedef {"left" | "right" | "up" | "down"} Direction */
/** @typedef {"wider" | "thinner" | "taller" | "shorter"} Resize */
/** @typedef {{top?: number, left?: number, bottom?: number, right?: number}} Insets */

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max))
}

/**
 * @param {Cell} cell
 * @param {Grid} grid
 * @returns {Cell}
 */
function clampCell(cell, grid) {
    const x = clamp(cell.x, 0, grid.cols - 1)
    const y = clamp(cell.y, 0, grid.rows - 1)
    return {
        x,
        y,
        w: clamp(cell.w, 1, grid.cols - x),
        h: clamp(cell.h, 1, grid.rows - y),
    }
}

/**
 * The window frame for a cell. Edges on the screen border keep the full margin; edges
 * between cells get half of it, so adjacent windows end up one margin apart.
 * @param {Cell} cell
 * @param {Rect} screen The screen's usable frame
 * @param {Grid} grid
 * @param {number} margin
 * @returns {Rect}
 */
function cellToFrame(cell, screen, grid, margin) {
    const c = clampCell(cell, grid)
    const cellW = screen.w / grid.cols
    const cellH = screen.h / grid.rows
    const frame = {
        x: screen.x + c.x * cellW + margin,
        y: screen.y + c.y * cellH + margin,
        w: c.w * cellW - 2 * margin,
        h: c.h * cellH - 2 * margin,
    }
    if (c.w < grid.cols) {
        if (c.x !== 0) {
            frame.x -= margin / 2
            frame.w += margin / 2
        }
        if (c.x + c.w !== grid.cols) frame.w += margin / 2
    }
    if (c.h < grid.rows) {
        if (c.y !== 0) {
            frame.y -= margin / 2
            frame.h += margin / 2
        }
        if (c.y + c.h !== grid.rows) frame.h += margin / 2
    }
    return frame
}

/**
 * The cell nearest to a window frame.
 * @param {Rect} frame
 * @param {Rect} screen The screen's usable frame
 * @param {Grid} grid
 * @returns {Cell}
 */
function frameToCell(frame, screen, grid) {
    const cellW = screen.w / grid.cols
    const cellH = screen.h / grid.rows
    return {
        x: Math.round((frame.x - screen.x) / cellW),
        y: Math.round((frame.y - screen.y) / cellH),
        w: Math.max(1, Math.round(frame.w / cellW)),
        h: Math.max(1, Math.round(frame.h / cellH)),
    }
}

/**
 * The cell moved one step, or null when the cell already touches that edge of the grid.
 * @param {Cell} cell
 * @param {Direction} direction
 * @param {Grid} grid
 * @returns {Cell | null}
 */
function pushCell(cell, direction, grid) {
    switch (direction) {
        case "left":
            return cell.x <= 0 ? null : { ...cell, x: cell.x - 1 }
        case "right":
            return cell.x + cell.w >= grid.cols ? null : { ...cell, x: cell.x + 1 }
        case "up":
            return cell.y <= 0 ? null : { ...cell, y: cell.y - 1 }
        case "down":
            return cell.y + cell.h >= grid.rows ? null : { ...cell, y: cell.y + 1 }
    }
}

/**
 * The cell moved onto the neighbouring screen in a direction, at the edge facing the screen it
 * came from, keeping its size and its position on the other axis.
 * @param {Cell} cell
 * @param {Direction} direction
 * @param {Grid} grid
 * @returns {Cell}
 */
function cellOnNeighbour(cell, direction, grid) {
    switch (direction) {
        case "left": return { ...cell, x: grid.cols - cell.w }
        case "right": return { ...cell, x: 0 }
        case "up": return { ...cell, y: grid.rows - cell.h }
        case "down": return { ...cell, y: 0 }
    }
}

/**
 * The cell grown or shrunk by one. Growing at the right or bottom edge extends the cell
 * left or up instead; shrinking stops at one cell.
 * @param {Cell} cell
 * @param {Resize} resize
 * @param {Grid} grid
 * @returns {Cell}
 */
function resizeCell(cell, resize, grid) {
    switch (resize) {
        case "wider": {
            const x = cell.x + cell.w >= grid.cols && cell.x > 0 ? cell.x - 1 : cell.x
            return { ...cell, x, w: Math.min(cell.w + 1, grid.cols - x) }
        }
        case "taller": {
            const y = cell.y + cell.h >= grid.rows && cell.y > 0 ? cell.y - 1 : cell.y
            return { ...cell, y, h: Math.min(cell.h + 1, grid.rows - y) }
        }
        case "thinner":
            return { ...cell, w: Math.max(cell.w - 1, 1) }
        case "shorter":
            return { ...cell, h: Math.max(cell.h - 1, 1) }
    }
}

/**
 * The smallest cell that covers both cells.
 * @param {Cell} a
 * @param {Cell} b
 * @returns {Cell}
 */
function unionCell(a, b) {
    const x = Math.min(a.x, b.x)
    const y = Math.min(a.y, b.y)
    return {
        x,
        y,
        w: Math.max(a.x + a.w, b.x + b.w) - x,
        h: Math.max(a.y + a.h, b.y + b.h) - y,
    }
}

/**
 * The rect shrunk by the insets on each side.
 * @param {Rect} rect
 * @param {Insets | undefined} insets
 * @returns {Rect}
 */
function insetRect(rect, insets) {
    const top = insets?.top ?? 0
    const left = insets?.left ?? 0
    return {
        x: rect.x + left,
        y: rect.y + top,
        w: rect.w - left - (insets?.right ?? 0),
        h: rect.h - top - (insets?.bottom ?? 0),
    }
}

module.exports = {
    clampCell,
    cellToFrame,
    frameToCell,
    pushCell,
    cellOnNeighbour,
    resizeCell,
    unionCell,
    insetRect,
}
