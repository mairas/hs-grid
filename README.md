# hs-grid

A [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon, `Grid`, that places windows on a grid. It ports Hammerspoon 1's `hs.grid`, including the overlay where typing two cell letters places the focused window.

## Using it

```js
hs.spoons.use("Grid", {
    source: "mairas/hs-grid",
    config: {
        grid: { cols: 6, rows: 4 },
        margin: 6,
        screens: [
            { match: "Built-in Retina Display", grid: { cols: 4, rows: 2 } },
            { match: "2560x1440", insets: { top: 30 } },
        ],
    },
    hotkeys: {
        show: [["cmd", "alt", "ctrl"], "g"],
        snap: [["cmd", "alt", "ctrl"], "s"],
        pushLeft: [["cmd", "alt", "ctrl"], "left"],
        pushRight: [["cmd", "alt", "ctrl"], "right"],
    },
})
```

A cell is `{x, y, w, h}` in grid units from the top left of the screen. All methods act on the focused window unless they are given one; passing `null` as the window does nothing.

```js
const Grid = hs.spoons.Grid
Grid.set({ x: 0, y: 0, w: 3, h: 4 })            // left half of a 6×4 grid
Grid.set({ x: 3, y: 0, w: 3, h: 4 }, { window: someWindow, screen: someScreen })
Grid.get()                                       // { cell, screen } or null
Grid.snap()                                      // nearest cells
Grid.push("right")                               // one cell; at the edge, onto the next screen
Grid.resize("wider")                             // "wider", "thinner", "taller", "shorter"
Grid.maximize()
Grid.show().then(placed => console.log(placed?.cell))
```

### Settings

| Setting | Default | Meaning |
|---|---|---|
| `grid` | `{ cols: 3, rows: 3 }` | Grid for screens no `screens` rule gives one |
| `margin` | `5` | Points between a window and the screen edge, and between adjacent windows |
| `screens` | `[]` | Rules `{ match, grid?, insets? }`. `match` is a screen name, UUID, `"WxH"` size in points, or a function given the `HSScreen`. The first rule that matches wins |
| `hints` | hs1's 5×10 table | Keys for the overlay's cells, as rows of `hs.hotkey` key names |
| `style` | hs1's `hs.grid.ui` values | Colours, text size and stroke widths of the overlay |

Settings are read each time they are used, so changing them after loading takes effect on the next call.

### Bindings

`show`, `snap`, `maximize`, `pushLeft`, `pushRight`, `pushUp`, `pushDown`, `wider`, `thinner`, `taller`, `shorter`. There are no default hotkeys.

### The overlay

`Grid.show()` draws the grid over the focused window's screen with a key on each cell. Type the key of one corner cell, then the key of the opposite corner, and the window is placed on that rectangle. `show()` returns a Promise that resolves when the overlay closes, with `{ window, cell }` for the last placement it made, or `null`.

| Key | Effect |
|---|---|
| a cell key | First press selects that cell; a second places the window on both cells and everything between |
| arrows, with a cell selected | Grow or shrink the selection; Return places the window on it |
| arrows, nothing selected | Move the window to the screen in that direction |
| Delete | Clear the selection |
| Space | Place the window on the whole grid; when it is already exactly there, put it back where it was when the overlay picked it |
| Tab, Shift-Tab | Switch to the next or previous window; after that, placing a window moves on to the next one |
| Escape | Close |

`Grid.show({ cycle: true })` starts with window switching on. `Grid.hide()` closes the overlay and `Grid.toggle()` opens or closes it. Fullscreen windows are not placed: leaving fullscreen changes the Space, and a Space or display change closes the overlay.

The overlay lets mouse clicks through. Switching to another app closes it, and so does a key pressed while another window has focus, without acting on the key. Tab switching to a window of another app does not count. After Tab, or a placement that moves on to the next window, a key pressed while the window focused before still has focus acts on the new window, since macOS may not have moved the focus yet; this lasts until a key press finds the new window focused. Clicking back on the window focused before in that time goes unnoticed, and the next key acts on the new window.

Only the hint keys some screen's grid uses are bound while the overlay is open. A hint key another app holds is logged to the Console and its cell is drawn without a label; a control key (Escape, Return, Delete, Space, Tab, the arrows) that can't be bound makes `show()` reject.

## Coming from Hammerspoon 1

| Hammerspoon 1 | Grid |
|---|---|
| `hs.grid.setGrid("6x4")` | `Grid.grid = { cols: 6, rows: 4 }` |
| `hs.grid.setGrid("4x2", "Color LCD")` | `Grid.screens = [{ match: "Color LCD", grid: { cols: 4, rows: 2 } }]` |
| `hs.grid.setGrid(g, scr, frame)` | `insets` in a `screens` rule |
| `hs.grid.setMargins({6, 6})` | `Grid.margin = 6` (one value for both axes) |
| `hs.grid.set(win, "0,0 3x4")` | `Grid.set({ x: 0, y: 0, w: 3, h: 4 }, { window: win })` |
| `hs.grid.get(win)` | `Grid.get(win)?.cell` |
| `hs.grid.snap(win)` | `Grid.snap(win)` |
| `hs.grid.pushWindowLeft()` etc. | `Grid.push("left")` |
| `hs.grid.resizeWindowWider()` etc. | `Grid.resize("wider")` |
| `hs.grid.maximizeWindow()` | `Grid.maximize()` |
| `hs.grid.show(cb, true)` | `Grid.show({ cycle: true }).then(cb)` |
| `hs.grid.toggleShow()` | `Grid.toggle()` |
| `hs.grid.HINTS`, `hs.grid.ui` | `Grid.hints`, `Grid.style` |

Not ported: `GRIDWIDTH`, `GRIDHEIGHT`, `MARGINX`, `MARGINY`, `adjustNumberOfRows`, `adjustNumberOfColumns`, `pushWindowNextScreen`, `pushWindowPrevScreen`, and method chaining.

Behaviour that differs from Hammerspoon 1:

- The overlay and `set()` place windows identically; in hs1 the overlay left a double margin between windows, so a later `snap` moved them.
- Space maximizes to the grid, as hs1's documentation said, rather than toggling macOS fullscreen as its code did.
- Hint keys follow the active keyboard layout: the hint `q` is the key that types Q.
- `show()` returns a Promise and takes an options object instead of `(callback, multipleWindows)`.

## Development

```sh
./run setup   # npm install, link hammerspoon.d.ts from the installed app
./run test    # node --test over test/
./run check   # tsc type check of the Spoon and the tests
```

To work on a checkout, load it with `hs.spoons.use("Grid", { path: "~/path/to/hs-grid/Grid.spoon2" })`.

## License

MIT
