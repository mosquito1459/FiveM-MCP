# Make an MLO that looks like the photos

Follow the steps in order. You write one file, `plan.json`; the scripts do the Blender work, the room ids, portals, collision and manifest. Do not write Blender code for a normal room.

`MLO` below means `node "<repo>/scripts/mlo/mlo.mjs"` (with the plugin: `${CLAUDE_PLUGIN_ROOT}/scripts/mlo/mlo.mjs`). A full worked example, a 34 x 22 m garage read from seven photos, is `scripts/mlo/examples/bennys_plan.py`; it writes a plan and is the best thing to copy from.

## 1. Read the photos before touching anything

Write these down first:

1. **Where each camera stood.** Find two things that appear in more than one photo (a sign, a door) and use them to agree on north. Draw the floor plan in metres: x = east, y = north, z = up, the south-west corner of the main room at 0,0.
2. **Sizes, from things you know:** a door is 2.1 m high, a person 1.8, a table 0.75, a car 4.5 long, a brick course about 0.075.
3. **Every surface:** material, colour, where it changes (for example olive up to 2.15 m, grey above).
4. **Every object**, per area. Count repeats.
5. **The light:** where the lamps are, warm or cold, how dark the corners are.

Use the photos for layout and mood. Do not copy artwork out of them (posters, murals, logos drawn by someone else): use GTA's own.

## 2. Choose assets by eye, never by name

```bash
MLO catalog                                                       # once per PC, about 3 minutes
MLO sheet props   sheet1.png "toolchest" "^prop_.*neon" "sofa|couch"
MLO sheet texture sheet2.png "brick" "conc.*clean" "graf"
MLO find  props "striplight" 20                                   # exact names and sizes
```

Open the sheet and look. Anchor patterns (`^prop_`, `^v_ind_`) or the first hits will be junk. Order of preference:

1. a GTA prop as it is (neon signs, tool chests, shelves, tyres: many photos of FiveM interiors use GTA props, so expect exact matches);
2. new simple geometry with a GTA texture (walls, floors, beams, stairs, railings);
3. new geometry in a plain colour, when GTA has nothing with that shape (in the example: blue folding chairs, cream lockers, white shelves).

## 3. Write the plan

```json
{
  "name": "my_garage", "ambient": 0.3,
  "materials": {
    "brick": {"tex": "gz_rsd_dr_brick01a", "scale": [1.6, 1.6], "col": "BRICK"},
    "floor": {"tex": "im_concrete27_grey", "scale": [6, 6]},
    "roof":  {"tex": "im_concrete27_grey", "scale": [5, 5]},
    "olive": {"tex": "dlc21_int_floor_paintedconc_01", "scale": [3, 3], "col": "PLASTER_SOLID"},
    "navy":  {"color": [0.05, 0.08, 0.15], "col": "METAL_SOLID_SMALL"},
    "sign":  {"color": [1, 0.1, 0.08], "kind": "emissive"}
  },
  "rooms": {
    "hall": {"min": [0, 0, 0], "max": [20, 12, 5], "floor": "floor", "ceiling": "roof", "walls": {"n": "brick", "s": "brick", "e": "brick", "w": [[2.1, "olive"], [5, "brick"]]}, "timecycle": "v_recycle_dark"},
    "office": {"min": [-6, 0, 0], "max": [-0.2, 5, 3], "floor": "floor", "ceiling": "roof", "walls": "olive"}
  },
  "openings": [
    {"rooms": ["hall", "office"], "side": "w", "at": [2, 3.1], "z": [0, 2.2], "frame": "navy"},
    {"rooms": ["hall", "limbo"], "side": "s", "at": [8, 12], "z": [0, 4], "open": false}
  ],
  "props":  [{"m": "prop_toolchest_05", "p": [5, 11.5, 0], "yaw": 0, "room": "hall"}],
  "lights": [{"room": "hall", "p": [10, 6, 4.6], "intensity": 7, "falloff": 11, "color": [0.9, 0.97, 1]}],
  "cameras": [{"name": "p1", "p": [18, 1, 1.8], "target": [3, 10, 2], "fov": 85}]
}
```

| Key | Use |
| :-- | :-- |
| `rooms` | Boxes with floor, ceiling and walls. Leave 0.2 m between two rooms for the wall. A wall can be one material or bands `[[top, material], ...]`. Leave out `ceiling` for a sloped roof made of `quads`. |
| `openings` | Doorways. `side` is the wall of the first room, `at` the range along it. Every room needs one, and one must lead to `limbo` (outside). `"open": false` = a closed door or shutter. |
| `boxes` | `min`, `max`, `mat`, optional `yaw`. Columns, slabs, steps, doors. |
| `beams` | A bar through `pts`, width `w`, optional `h`. Rafters, railings, hoses, painted lines. No collision unless `"collide": true`. |
| `quads` | Four points and a `normal`: roof slopes, wall panels. |
| `decals` | A flat picture on a wall (`yaw`) or `"floor": true`. `uv` cuts one piece out of a sheet of graffiti. The material needs `"kind": "decal"`. |
| `texts`, `discs` | Raised letters and round signs. |
| `props` | `p` is where the base stands; the script adds the model's own offset. |
| `repeat` | `{"n": 5, "step": [1, 0, 0]}` on boxes, beams, props and lights. |

Yaw of a thing standing against a wall and facing the room: north wall 0, west 90, south 180, east -90. Stairs: steps of at most 0.19 m. Doorways at least 1.0 m wide. For many objects write the plan with a small script, as the example does.

## 4. Match the photo, camera by camera

Give every photo a camera with the same name, put the photos in `outDir/photos/p1.png` and so on, then:

```bash
MLO render plan.json outDir          # writes outDir/compare_p1.png: photo left, render right
```

Fix every `MLO PROBLEM` line (a prop through a wall, a room without a door, a missing texture). Then look at each pair and fix the biggest difference first, in this order:

1. camera and room size, 2. big shapes (roof, floors, columns, stairs), 3. colour of wall and floor, 4. signs and other eye-catchers, 5. amount of clutter, 6. light.

Expect three or four rounds. A room that looks empty needs more shelves with things on them, not a new layout.

## 5. Check the light in the game, not in Blender

Blender only shows shapes and colours. In the game the mood comes from three things:

- `ambient` in the plan: 1.0 looks flat and white, 0.3 suits a dim garage.
- the room's `timecycle`. Try several live with `SetTimecycleModifier` from one camera and compare pictures before choosing. Known good: `v_recycle_dark` (dim), `int_smshop`, `int_chopshop` (bright), `int_motelroom`.
- the lights' `intensity` (5 to 9) and `falloff` in metres.

A game texture that looks fine in Blender can be too bright here: pick darker walls and floors for a dark room.

## 6. Build and install

```bash
MLO build plan.json outDir --at -2600,-2600,60 --heading 0       # -> outDir/<name>/ , a finished resource
```

1. `game_session stop`, then confirm the server lists **no players**. Only then copy the resource in and `ensure` it.
2. `game_session start`, then `wait` until `in_game`.
3. While still far away, check that the interior is registered: loop over ids `(i << 8) | g` for i 0..9059 and g 0..127 and compare `GetInteriorInfo`'s hash with `joaat(name)`. Not there = do not go near, the game would crash.
4. Teleport in frozen, wait for `IsInteriorReady`, unfreeze. Some props show as missing from outside and appear once the interior loads; check again inside.
5. Walk through every door and up the stairs with `TaskGoStraightToCoord`, and check the room name after each door.
6. Take the same camera views as the photos and compare once more.

To replace an existing interior, also remove its collision (see the main skill file) and place yours at its position and heading.

## Mistakes that cost time

- Choosing props by name. `v_ind_cfemlight` is an emergency light, not a tube light.
- Trusting Blender's light. The first version looked right in Blender and flat white in the game.
- Decals from a sheet without `uv`: the whole sheet is printed on the wall.
- Starting or stopping the map resource while the game was loading. It hung.
- Calling it done after the render. Only the pictures from the game count.
