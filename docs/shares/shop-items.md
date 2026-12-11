# Own shop items (`/content/shop/`)

Add your own pixel art to the accessory shop of every profile: PNG images with a transparent
background in one sub folder per slot of `/content/shop/`. The file name is the item name.

| Folder      | Slot                          | Max. size (art pixels) |
| ----------- | ----------------------------- | ---------------------- |
| `hut/`      | hat                           | 48×20                  |
| `frisur/`   | hair                          | 56×44                  |
| `brille/`   | glasses                       | 36×12                  |
| `kleidung/` | outfit (drawn over the torso) | 36×30                  |
| `hose/`     | pants                         | 36×16                  |
| `arme/`     | arms                          | 12×10                  |
| `umhang/`   | cape                          | 52×48                  |
| `schuhe/`   | boots                         | 18×12                  |

- Images are scaled down to pixel size on start. One image pixel is one art pixel of the 16-bit
  avatar (head 40×40, torso 24×28) – draw them that small for crisp results.
- **18+ items:** put them into a sub folder `ab18/` of the slot (e.g. `/content/shop/kleidung/ab18/`).
  They are hidden in [SFW lobbies](../features.md#18-and-sfw-lobbies) and taken off there.
- **Boots** are drawn for the left foot (toe pointing left) and mirrored for the right one.
- **Back sides:** avatars can be seen from behind (the bowler in [Bowling](../games/bowling.md)).
  Put a `<name>.back.png` next to `<name>.png` (seen from behind, left/right as on screen); without
  one the front is mirrored and glasses disappear.
- Own items cost the normal item price in gold (see [Features → Gold](../features.md#gold)).

Built-in items are pixel art in [`shared/items.ts`](../../shared/items.ts) – there an item can
also get its own price (`price: n`) or be made an achievement reward
(`unlock: { achievement: '<game>:<id>' }`).
