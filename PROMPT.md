# Build: KORI CLUB - Haunted House

Build a 3D browser horror game that promotes my clothing brand, Kori Club. I have no coding background, so run the commands yourself and explain anything I need to do in plain English.

## Assets (in public/assets/)
Look at every image before you start. Use these files as they are; never redraw, distort or recolour the logos beyond what is listed.

| File | Use |
|---|---|
| intro_logo_red_metal.png | Intro animation only (red black metal logo) |
| kori_logo_white.png | Main Kori logo: house facade, banners, HUD, menus |
| kori_logo_black.png | Main logo on light surfaces |
| vest_black.png | Collectible: distressed sleeveless hoodie |
| zip_hoodie_grey_wash.png | Collectible: grey wash zip hoodie |
| sweatpants_black_flared.png | Collectible: black flared sweatpants |
| sweatpants_grey_wash.png | Collectible: grey wash sweatpants |

## Tech
- Vite + TypeScript + Three.js, runs with `npm run dev`, deployable to Vercel as a static site
- No backend. All sounds made with the Web Audio API or from CC0 sources, listed in CREDITS.md
- Use CC0 or properly licensed 3D assets (see Art direction). Target 60fps on a MacBook

## Art direction
Match the rendering quality of reference/style_reference.jpg (style reference only: never ship it, and do not copy its character, models, textures, signs or any Rockstar asset). It must NOT look like Roblox.
- Smooth, properly proportioned adult humans with rounded limbs, real faces, hands with fingers and shoes. No boxes, capsules or stacked primitives
- Hand-painted, photo-based textures with fabric folds, skin detail and baked shading
- Skinned rigged meshes with natural walk, run, idle and attack animations
- Use CC0 or properly licensed rigged characters, trees and props (glTF) instead of building them from code. Propose sources and ask me before downloading; list them in CREDITS.md
- Render at full resolution with antialiasing and texture filtering. Remove pixelation and low-resolution upscaling
- Enemies and clothing must meet the same standard
- Original or licensed assets only

## Intro sequence (skippable)
1. "Click to enter" screen (also unlocks audio)
2. Black screen, low drone, lightning flash
3. intro_logo_red_metal.png reveals itself with a flickering, scratchy wipe
4. Blood drips from the lower edges of the actual letters (find drip points from the PNG's alpha channel). Drips only: the blood must NEVER fill or cover the screen
5. Logo and drips fade out and the game loads into the main menu: Start, Customise, Controls, Shop
6. On Start, a cinematic camera walkthrough of about 8 seconds: glide through the rainy woods, past the iron gate and graves, up to the mansion and its glowing logo, then settle behind the player. The character is hidden until this final move

## Environment: rainy woods
Replace the sunset, neon sky and palm trees completely.
- Dense dark forest around the mansion: tall pines and bare trees, undergrowth, a muddy path
- Heavy overcast night sky, constant rain with splashes and puddle reflections, drifting fog, wind in the branches, lightning followed by thunder
- Rain stops at roofs; indoors it is heard muffled and seen running down windows
- Keep the outdoors readable and the frame rate near 60fps

## The house
- Exterior: gothic mansion in a forest clearing, iron gate, graveyard, fog. A huge glowing kori_logo_white.png above the front door
- Inside, two floors plus basement: foyer, living room, kitchen, library, bedroom, walk-in wardrobe, attic, basement crypt
- Kori Club branding as banners, framed posters, a neon sign and a rug
- Each clothing item hangs on a hanger, mannequin or glass case under a spotlight, using its PNG on a two-sided cutout plane

## Gameplay
- Goal: find all 4 clothing pieces, then escape through the front door
- Collecting an item opens a card with its image, name and a "Shop this piece" button
- Controls: WASD move, mouse look, Shift sprint, E interact, F flashlight, left click attack, M full map, Esc pause
- Locked doors and keys so the player explores
- Health, stamina and flashlight battery; game over and restart

## Enemies
- Zombies: slow, groaning, come in small groups, get up from the floor and graves
- Vampires: fast, teleport in a burst of bats, back away from the flashlight beam
- Original designs, simple state machine (idle, patrol, chase, attack), pathfinding that respects walls

## Jump scares (at least 8, each different)
Examples: coffin bursts open; face in the bathroom mirror; vampire drops from the ceiling; hands through a wall; a mannequin that moves when you look away; lights cut out and something is closer; portrait eyes follow then lunge; wardrobe zombie.
- Trigger once per run, with randomised timing and spacing between them
- Include a photosensitivity and loud-noise warning, a volume slider and a "reduce flashing" toggle

## HUD
- Circular radar-style minimap, bottom left: rotates with the player, shows walls of the current floor, player arrow, clothing icons, nearby enemies as red dots, north marker
- Top right: clock, health, stamina, items found (0/4), in a clean retro style with a free font
- Full map on M
- Short mission text pop-ups, e.g. "FIND THE LOST COLLECTION"

## Config
Put the shop URL, item names, product links and difficulty in `src/config.ts`.
- Shop URL: https://koriclub.com (main menu "Shop" and the default for every "Shop this piece" button, opening in a new tab)
- vest_black.png: link to https://koriclub.com/products/kori-distressed-hooded-tank-top (I need to confirm this is the same piece)
- Other three items: link to https://koriclub.com and leave a TODO for their exact product pages
- Do not show prices in the game, and do not invent product names or links

## Character creator
A "Customise" screen sits between the main menu and Start, with a rotating, zoomable 3D preview.

Characters: adult female and adult male punk models, in the style of the art direction, both with equal options.
- Body: skin tone, face, eye colour, build
- Hair: liberty spikes, mohawk, spiked crop, shaved, long dyed; any hair colour
- Piercings (toggle each): septum, nose stud, eyebrow, lip, ear stretchers, ear chains
- Tattoos (toggle by area): arms, neck, chest, hands, face; original designs drawn for this game
- Extras: eyeliner, black nails, studded belt, chains, combat boots
- Randomise button, and save the look in localStorage

Wardrobe: my real products, from https://koriclub.com/collections/frontpage and https://koriclub.com/collections/runway

| Product | Slot | Page |
|---|---|---|
| Leopard Print Zip Up | top | https://koriclub.com/products/leopard-print-waffle-hoodie |
| Music Denim | bottom | https://koriclub.com/products/kori-music-jeans |
| Kori Henley | top | https://koriclub.com/products/kori-henley |
| Black Zip Up | top | https://koriclub.com/products/black-zip-up |
| Kori Joggers | bottom | https://koriclub.com/products/fleece-drawstring-straight-leg-sweatpants |
| Yellow Studded Beanie | hat | https://koriclub.com/products/yellow-studded-beanie |
| Kori Punk Long Sleeve | top | https://koriclub.com/products/kori-punk-long-sleeve |
| Kori Distressed Hooded Tank Top | top | https://koriclub.com/products/kori-distressed-hooded-tank-top |
| Kori Punk Denim | bottom | https://koriclub.com/products/kori-punk-denim |
| Kori Flared Distressed Denim | bottom | https://koriclub.com/products/kori-flared-distressed-denim |
| Distressed Blazer | outerwear | https://koriclub.com/products/distressed-blazer |

- These are my own store's products. Download each product's photos into public/assets/products/<slug>/ and look at them before modelling. Tell me which ones you could not get so I can add them by hand
- Model each garment in 3D to match its photos (cut, colour, wash, distressing, studs, prints), using crops of the photos as textures where it works. It must fit both bodies and move with the animations, not float as a flat image
- Show a side-by-side of each garment and its photo so I can approve it
- The 4 clothing pieces found in the house unlock as extra wardrobe options
- Each wardrobe item has a "Shop this piece" button using its page above
- The in-game player wears exactly what was chosen

## How to work
Build in stages. After each one, run it, fix console errors, tell me what to test, and wait for my OK:
1. Project setup, intro animation, main menu
2. Mansion layout, movement, camera, collisions
3. Minimap and HUD
4. Clothing collectibles and branding
5. Zombies, vampires, combat
6. Jump scares and sound
7. Visual polish, performance, win and lose screens
8. Vercel deployment steps

After stage 2, build stage 2B: the character creator and wardrobe (see "Character creator").

Start with stage 1.

## Update: after the first demo (overrides anything above that conflicts)
I like the demo. Keep what works and change only this:

1. Remove the player's jump completely (key, animation and any on-screen control hint).
2. Character creator: remove the "Build" option. One main build each for the female and male character; all clothes must fit it. Old saved looks must still load.
3. Weapons found around the house:
   - Pistol (first find), shotgun, SMG, and a melee weapon (bat or axe)
   - E to pick up, left click to attack, right click to aim, R to reload, 1-4 or scroll to switch
   - Limited ammo scattered in drawers, cupboards and rooms; health pickups
   - Crosshair, muzzle flash, recoil, reload animation, hit reactions, impact effects, gun sounds
   - HUD shows current weapon and ammo
   - Licensed assets only, listed in CREDITS.md
4. Make the inside of the house genuinely scary; it is too clean and polished now:
   - Peeling wallpaper, rot, mould, stains, cracked floorboards, cobwebs, broken furniture, boarded windows, blood smears
   - Much darker: flickering bulbs, candles, hard moving shadows, flashlight as the main light, dust and low mist
   - Audio: creaks, footsteps overhead, whispers, doors slamming, a heartbeat when enemies are near
   - Kori Club logos and clothing stay clearly visible, lit as eerie focal points
5. Ambush jump scares that become fights:
   - Ghosts, zombies and vampires burst suddenly from walls, floors, wardrobes, ceilings, mirrors and darkness, with a sharp sound sting
   - Every one is a live enemy the player must shoot or kill; ghosts are vulnerable to bullets once they appear
   - Randomise place and timing so each run differs, with quiet gaps between them
   - Never spawn without a fair chance to react, and never leave the player with no way to fight
   - Keep the reduce-flashing toggle and volume slider

## Update: winner's discount code
- Winning means collecting all 4 clothing pieces and escaping the house
- Win screen: Kori Club logo, "You survived", the discount code, a "Copy code" button and a "Use it now" button opening https://koriclub.com/discount/<CODE> in a new tab
- Keep the code and offer text in one clearly labelled config setting, left blank for me to fill in. Never invent a code. If blank, show the win screen without the reward
- Do not show the code anywhere before winning, and do not commit it to a public repository (use an environment variable, set in Vercel)
- Show a short terms line taken from config (discount, expiry, one use per customer)
- Main menu and intro text: "Survive the house to win a discount"
- Add a developer-only way to preview the win screen locally, excluded from the live build

## Update: collectibles and back accessories (overrides anything above that conflicts)
### Collecting Kori items
- The main objective is collecting Kori items, replacing "enter a room to tick it off"
- Items: the Distressed Hooded Tank Top, grey wash zip hoodie, black flared sweatpants and grey wash sweatpants (add more from the wardrobe via config)
- Each is a real 3D garment model in the game's art style with volume and fabric detail, matching the product photos in colour, wash, cut and logo placement. NOT a flat PNG or cutout plane
- It hovers, slowly rotates and bobs, with an eerie glow, floating particles and a hum that gets louder nearby
- Hidden in different rooms, some behind keys or ambushes
- E to collect: pickup animation, card with a rotating 3D preview, name and "Shop this piece" button; the item unlocks in the wardrobe
- HUD counter (0/4), minimap and full-map icons, mission text updated
- Win by collecting all items and escaping through the front door; this triggers the discount win screen

### Back accessories (character creator)
- New "Back" slot, one at a time, with a "None" option, for both characters:
  - Punk backpack: black, studs, patches, pins, chains, Kori logo patch
  - Guitar worn on the back with a strap, original design, stickers
  - Skateboard strapped to the back, deck underside facing out with kori_logo_white.png large and clear
- Fits every outfit and hairstyle without clipping, moves with the character, shows in the preview (rotate to the back) and in game, and is saved with the look
