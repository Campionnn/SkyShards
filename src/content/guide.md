# Guide

<!-- updated: 2026-12-15 -->
<!-- Read in pieces: InfoHints link to the {#ids} below ("More in the Guide", src/content/guideLinks.test.ts checks them),
     so keep the ids when you reword a heading. UI labels in bold on their first mention in a section, in the casing the
     DOM has (CSS uppercases some group heads). -->

SkyShards works out the fastest or cheapest way to fuse the attribute shards you want in Hypixel SkyBlock. Jump to the part you need.

## Getting started {#start}

Open the [Calculator](/) and pick a shard under **Add a shard**: the plan appears and updates whenever you change something. There is no Calculate button. Set your profile type and import your stats so the numbers match your game.

### Ironman or Normal {#profile}

- **Ironman Profile**: no Bazaar. Every shard is hunted, so results are in time, from each shard's base rate and your Hunting Fortune and shard levels.
- **Normal Profile**: shards are bought on the Bazaar, so results are in coins, at Buy Order prices (or Instant Buy with **Use Instant Buy Prices**). Most stats only change hunting speed, so Normal has fewer settings.

Switch with the profile chip at the top right of every page, or in the calculator's settings. **Craft Penalty** follows the profile's default (0.8 s or 1,000 coins) unless you changed it. On your first visit, the **Choose Profile** card asks once. Stranded and Bingo have no Bazaar either: use Ironman.

> The Shards page's Ironman Rates / Bazaar Prices switch only picks what you edit there. It doesn't change your profile.

### Import from Hypixel {#import}

An import fills in your stats and shards. Its card is at the top of the calculator's settings, in the profile chip's panel and in Manage Inventory.

1. Type your Minecraft username and press **Import**. Your active SkyBlock profile comes first; pick another under **Profile**.
2. Check the preview: your value and Hypixel's for Profile type, Hunting Fortune, Safari Hunting Fortune, Shard Levels, Kuudra Tier, Attributes and Inventory. Untick what you want to keep. Kuudra Tier starts unticked: the tier you completed isn't always the one you farm.
3. Press **Apply**. **Undo import** takes it back until the next import or a reload.

Set what Hypixel can't see (Century Cake, Hunting Hotspot, Eagle pets) under **Things Hypixel doesn't share**. Lines under **Couldn't be read** usually mean an API setting is off in game (SkyBlock Settings → API Settings).

Imported settings show **imported**; change one and it shows **edited**, with **Use Hypixel's** value one click away. **Import again** refreshes the same profile.

> Only the shards in your Hunting Box are counted. Shards you carry as items aren't read yet.

### Auto Save and what is remembered {#auto-save}

The switch at the bottom of the calculator's settings keeps your settings and targets in this browser. With it off they reset on a reload, except the values from your last import.

Kept either way: your inventory and attributes, Use Inventory and Value of spare shards, your own rates and prices, pinned recipes, your last import, view choices and the Profits settings. All of it is saved in this browser only: another browser or device starts fresh.

**Reset Everything**, next to Auto Save, clears all of it and reloads the page. It asks first and can't be undone.

## Calculator {#calculator}

The [Calculator](/) plans every fusion from the shards you hunt or buy up to the shards you want. Settings are on the left, results in the middle; a wide screen adds a panel on the right for comparing recipes. On a phone the settings come first, and the bar at the bottom jumps between **Targets** and the **Fusion Tree**.

### Targets {#targets}

- **Add a shard**: type a name and pick it. The amount starts at what you still need to max its attribute (the full amount without an import); **Max** sets the full amount.
- Click a target's name to swap the shard. The ✕ removes it, with Undo.
- Add more shards to plan them together. **Clear all** empties the list; **Add all unfinished** adds every attribute you own that isn't maxed.
- The button next to Add a shard opens **Select Shards**: tick shards, set amounts (**Select Missing** picks everything unmaxed), then **Show Materials**.

Chameleon is always calculated alone.

Plans can be linked: `/?shard=tiamat&qty=24`, or `/?targets=tiamat:24,ghost:10` for several. A link, a shard's Calculate button or an optimizer step replaces your list; the Undo toast brings yours back.

### Settings {#settings}

Click a row to open or close it; on a phone they fold into one **Settings** line. **Max Stats** fills in maxed stats (Hunting Fortune 181, Safari Hunting Fortune 34, every level 10, Kuudra T5); **Reset Stats** sets them back to 0 and Kraken, Craft Penalty and Exclude to their defaults. Your targets and profile stay.

- **Hunting Fortune** (Ironman): your total without karma, which the calculator adds per rarity from your levels. **Sources** lists where fortune comes from.
- **Safari Hunting Fortune** (Ironman): the only fortune Critter Safari shards get.
- **Shard Levels**: Newt, Salamander, Lizard King and Leviathan add fortune to shards of their rarity (karma). Python speeds up black-hole hunting and King Cobra multiplies black-hole fortune; Sea Serpent boosts both, and Tiamat boosts Sea Serpent. Crocodile, the only level on Normal, doubles some reptile fusions.
- **Kraken Shard** (Ironman): the **Kuudra Tier** you run, and the coins you make per hour (`2.5m`), which turns each key's cost into time. Leave it empty to leave the key cost out. **Custom Kuudra Completion Time** sets your **Time per Run**.
- **Craft Penalty**: seconds (Ironman) or coins (Normal) added per fusion. Higher values favour fewer fusions.
- **Exclude** (Ironman): **Exclude Chameleon** and **Exclude Wooden Bait** plan without them.
- **Custom rates** / **Custom prices**: how many shards use your numbers from the [Shards page](/shards).
- **Use Instant Buy Prices** (Normal): Instant Buy prices instead of Buy Order.

### Results {#results}

The strip at the top sums up the plan: **Time per Shard**, **Total Time**, **Shards Produced** and **Total Fusions** on Ironman. Normal swaps the first two for **Cost per Shard** and **Total Cost**, adds **Total Coins Saved** (buying your targets minus making them) and shows how old the Bazaar prices are. With several targets the strip starts with the total and **Targets**; from four targets, "Most of the time" names the biggest. Click one to see its tree.

**Materials Needed** lists every shard to farm (Normal: buy). Sort it by **Time** (Normal: **Cost**), **Amount** or **Method** (how you get them). With several targets, icons show which targets need a shard; click a row for the split. Plans that fish with Wooden Bait add a Forest Essence estimate.

A suggestion may appear, such as using shards you own; its ✕ hides it. **Calculation failed** on Normal usually means the Bazaar didn't load: press **Try again**.

### Fusion Tree {#fusion-tree}

The tree goes from your target down to the shards you hunt or buy. Each row is one fusion: the shard made, its inputs, and how many fusions.

- Bottom rows are farmed (**Direct**, with your rate) or bought (**Bazaar**, with the price).
- **Cycle** is a loop that makes its own input, run in numbered **Step** rows; **Cycle Fodder** is what each run uses up.
- **Pure Reptile ×N** counts Crocodile's doubled fusions; **pinned** marks your own pick.

Fold rows with their chevron, or all at once with **Expand All** / **Collapse All**. With the keyboard, ↑ ↓ move, → ← open and fold, and <kbd>Enter</kbd> opens the row's other ways.

**Steps** (beside **Tree**) lists the plan in order: farm (or buy) the Materials Needed, then each fusion from the bottom up.

With 2–4 targets, tabs show **All targets** and each target's time. From five targets a picker replaces them, with a search, ‹ › and a sort.

### Other ways and pinned recipes {#other-ways}

The calculator picks the fastest (cheapest) way for each shard, but you can choose another. A row's chip, like "68 other ways +7 sec total", counts the other ways and says what the best one does to the whole plan. It turns green when that's better: the calculator chooses shard by shard, so a gain for the whole plan can slip past it.

Click the chip or the row to compare:

- **In this plan**: the recipe in use.
- **Other ways**: the alternatives grouped by the input they share, best first. Pick another partner from a group's list.
- **Use this**: pins that way and recalculates, with Undo.
- **Farm instead** (Normal: **Buy instead**): skip fusing that shard.
- **Don't use my inventory for this** (with Use Inventory): farm or buy it even though you own some.
- **All groups**: every alternative, with a search.

Pins apply to every plan, the shard sheet and Recipes until you remove them. The **Pinned** bar above the tree lists them: ✕ removes one, **Reset all** removes all. **Alternatives** in the card's header lists them too.

Right-click a row (or <kbd>Shift</kbd> + <kbd>F10</kbd>) for its menu, including **Copy name** and **Open in Recipes**.

### Inventory {#inventory}

Your inventory is the shards you own and your attribute levels. Import it, or edit it in **Manage Inventory**:

- **Shards**: type how many you own of any shard. The eye turns one off for planning.
- **Attributes**: your levels from the last import (read-only here). Click one to make it your target, at what's left to max it.

**Use Inventory** plans with what you own: an owned shard replaces farming or buying it, or the calculator switches to a recipe that uses it, when that saves more than the shard is worth keeping (below). The tree marks shards "from inventory", and **Inventory Shards Used** lists what the plan takes, with an eye to stop using one.

The same inventory appears on Profits' Inventory tab and in the shard sheet.

### Value of spare shards {#spare-value}

Shown while Use Inventory is on. It is what a shard you own is worth keeping, as a share of what it costs to get one (Ironman, default 25%):

- At 0% the calculator uses anything you own; at 100% only where that saves a shard's full cost.
- Example, at 25%: if a shard takes 4 seconds to hunt, one you own is worth 1 second. The calculator spends it only where using it saves more than that second, and keeps it otherwise.
- Shards whose fusion line you've maxed are always used.
- On Normal, a spare shard counts at its instant-sell price after tax.

Recipes ranks "What can you make with" by the same value.

### Optimize Inventory {#optimize}

The optimizer shows which unfinished attributes your spare shards can max, and in what order. Import first: it needs your shards and attribute levels.

- **Fuse into their own attributes**: free.
- **Complete from your spare shards**: nothing to farm or buy.
- **Complete with a few farmed shards** (Normal: bought): your spares cover most of it.

Drag rarities into **Max in this order:**, or onto **Ignore:** to skip them, then **Apply order**. An attribute that needs extra shards is only planned when your spares save at least the share set in **Min. time/coin saving vs. farming or buying**. Click a step for its tree; its calculator button makes it your target. Each step assumes the ones above it are done. After changing settings, press **Recalculate**.

### Copy Tree and Copy Materials {#copy-tree}

From the Fusion Tree's header, copy the plan for a mod: pick **SkyOcean format** (one target's tree only), **NoFrills format** or **SkyHanni format** and paste it into that mod. Each has a download link for its mod. SkyHanni tracks only the shards you hunt or buy.

With several targets, **Copy Materials** on Materials Needed copies the combined list. With Use Inventory on, turn on **My NoFrills reads my Hunting Box** if NoFrills' "Apply From Box" is on. SkyOcean and SkyHanni always count your Hunting Box.

## Shards {#shards}

[Shards](/shards) lists the number the calculator uses for every shard. Pick what you edit: **Ironman Rates** (shards per hour) or **Bazaar Prices**, with **Buy Order** or **Instant Buy**.

- Type your own number in a row. It saves when you leave the field or press <kbd>Enter</kbd>; the Calculator and Profits use it at once. `2.5k` and `1.5m` work.
- <kbd>Escape</kbd> undoes the edit. An empty field goes back to the default rate or live price.
- Changed rows show **custom** and the default; ↺ resets the row, with Undo.

Base rates are before your Hunting Fortune, which the calculator adds. **Fuse** shards come only from fusion; give one a rate and the calculator can farm it. Your prices replace the Bazaar's when buying and don't follow the market.

Search by name, perk or description, or filter with **All Rarities** and **All Types**. **Changed** shows only your numbers; **Reset all** clears them for this mode, with Undo. A row's chevron opens its lore and the **Details**, **Shard page** and **Calculate** buttons.

## Shard pages and the shard sheet {#shard-sheet}

Every shard name with an icon opens that shard's sheet. A click shows a quick look beside the name (on a phone, the whole sheet): how to get it, your rate or price, and **Calculate**, **Recipes**, **Fusion line** and **Market**. Calculate asks for what you still need to max it.

**All details** opens every section:

- **Overview**: the description and how to get it.
- **Your rate** (Ironman): your rate worked out step by step; set your own base rate here. **Price** on Normal.
- **Recipes**: **Made from**, ranked like the calculator, and **Used in**.
- **Market**: live prices and the order book, with **Depth chart in Profits**.
- **Fusion line**: the shards it is fused from and into.
- **Yours**: how many you own, your level, **Use in calculations** and your prices.

Right-click a name (or <kbd>Shift</kbd> + <kbd>F10</kbd>) for Details, Calculate, Recipes, Fusion line, Market, **Copy name** and **Copy link**.

Each shard also has a page, like [/shards/tiamat](/shards/tiamat). **Shard page** in the sheet opens it.

## Recipes {#recipes}

[Recipes](/recipes) shows every fusion of a shard. Pick it in **Output Shard** to see how to make it, or in **Input Shard** to see what you can make with it; the link beside the question swaps between the two. Recipes come in three kinds: **Special Fusions** (they make 2 shards), **ID Fusions** and **Chameleon Fusions**.

- How to make: best first, with the time (Normal: coins) per shard at your calculator settings, each input made its fastest (cheapest) way. A pinned recipe shows **Your pick**. **Calculate** opens the shard in the calculator.
- What can you make with: ranked by what your shard saves against the result's usual way, with your shard at its [Value of spare shards](#spare-value) (Normal: its sell price after tax). The line on top names the best use, or says your shard is worth more kept.

Recipes that differ in one input share a row ("or 28 others"); open it to see each one ranked. **Filter recipes...** narrows the list, and the browse button in a field (or <kbd>Alt</kbd> + <kbd>↓</kbd>) lists every shard. Links: `/recipes?out=tiamat`, `/recipes?in=tiamat`.

## Fusion Lines {#fusion-lines}

[Fusion Lines](/fusion-lines) draws how shards fuse into each other: Special links are family upgrades, ID links cross-family ladders, and `*` marks a shard on several lines.

- Click a shard to highlight its line; click empty space to clear it. Right-click it for its menu.
- **Search shards…** jumps to a shard; the buttons above the legend show both kinds of link or one.
- Drag shards to rearrange them; zoom with the controls or the mouse wheel.

Not every shard is on the graph. Add `?shard=` and a name to the address to open it on one shard.

## Profits {#profits}

[Profits](/profits) ranks ways to turn shards into coins, from the live Bazaar and your hunting rates, in five tabs: **Farming**, **Fusions**, **Flips**, **Fuse your farm** and **Inventory**. "Best now" names the top row under your filters.

The header shows how old the prices are. **Refresh** loads the newest; Hypixel updates them about once a minute, and the page refreshes when you come back after a minute away.

### Prices and market settings {#profits-market}

- **Buy inputs via**: **Instant buy** pays the cheapest sell offer now; **Buy order** waits at the highest buy order, usually cheaper.
- **Sell via**: **Instant sell** fills the best buy order now; **Sell offer** waits at the cheapest sell offer, usually for more.

The summary button beside them opens the rest:

- **Bazaar tax**: **Base**, **Flipper I**, **Flipper II** or **Your tax**, taken from sales only. While the mayor's QUAD TAXES perk is on, a switch multiplies it by 4.
- **Market share**: how much of each hour's Bazaar volume you expect to get.
- **Min. volume**: hides shards and fusions that trade less per hour.
- **Use my price overrides**: your Shards page prices replace Bazaar prices when buying (marked **custom**). Sales always use live prices.

On a phone it's all behind one **Market** button.

### Farming {#profits-farming}

Shards you hunt at your calculator rate (your Ironman stats, even on a Normal profile), sold on the Bazaar. **Max coins/h** assumes everything sells; **Realistic/h** sells only your market share; **Real/h** also prices it from the order book. Kraken's numbers subtract the Kuudra keys it costs.

### Fusions {#profits-fusions}

- **One fusion**: buy both inputs, fuse once, sell the result. **Profit** is per fusion after tax, **Max/h** is how many fusions the volume allows at your market share, and **Profit/h** multiplies them.
- **Best path**: the cheapest way to make each shard, fusing inputs first where that's cheaper, priced with Buy inputs via. Open a row for its Fusion Tree and a **Shopping list** for 10.

"Best path now" on One fusion shows a longer path that pays more; **Show** opens it. Real columns walk the order book for an hour's worth.

### Flips {#profits-flips}

Buy with a buy order at the highest buy order, sell with a sell offer at the cheapest sell offer. **Profit** is per shard after tax, always at live prices. **10% offer** is the in-game "10% of spread" offer, which fills sooner.

### Fuse your farm {#profits-fuse-your-farm}

Fuse the shards you farm (marked with a pickaxe) with an input you buy, instead of selling them. A positive **Gain** means fusing beats selling; **Fusions/h** is limited by your farming rate and the market.

### Inventory {#profits-inventory}

What your shards are worth: **Value** at the sale price after tax, **Real value** if you sell each whole stack at once. **Import inventory** (or **Manage inventory**) opens the calculator's inventory dialog.

### Columns, filters and the order book {#profits-table}

- Click a column's name to sort; its (?) explains it. **Columns** shows, hides and orders them, or drag a column's head.
- Filter with the search (<kbd>/</kbd>), **Only profitable** and **Max spread**, which hides rows whose listed price won't hold (0 shows all). **Clear filters** resets the search and Only profitable.
- Open a row for its numbers, **Calculate**, **Recipes** and **Show order book** (a depth chart; **Show order list** lists every price).

`/profits?tab=flips&shard=tiamat` opens a tab on one shard, even if your filters hide it.

## Search and shortcuts {#search}

**Search shards**, in the header, finds a shard by name, ID (`E33`), attribute (`Hunter's Pressure`), old name or family, and opens its sheet.

- <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>⌘</kbd> + <kbd>K</kbd> on a Mac) or <kbd>/</kbd> opens it from anywhere; on Shards and Profits <kbd>/</kbd> goes to the page's own search.
- <kbd>Escape</kbd> closes the topmost peek, menu or window.
- <kbd>Shift</kbd> + <kbd>F10</kbd> opens the menu of a shard name, tree row or recipe row.

## Where the numbers come from {#numbers}

### Game data {#game-data}

Shards and recipes come from the game's data (read by the SkyShards parser) and are updated after game updates; descriptions and default rates are maintained by hand.

### Rates {#rates}

Each shard's default base rate is shards per hour by its usual way of getting it, before your fortune. Your rate is base rate × rate factors × (1 + Hunting Fortune ÷ 100):

- Hunting Fortune and karma count for black-hole, lasso, net, trap, charm, critter, floor-drop, fishing and Star Bait shards.
- King Cobra multiplies black-hole fortune; Python speeds up black-hole capture (an approximate factor).
- Safari shards get only Safari Hunting Fortune; Kraken comes from your Kuudra runs.

A sheet's **Your rate** shows every step. If a rate is wrong for you, set your own on the [Shards page](/shards).

### Plans {#plans}

The calculator picks the fastest (Normal: cheapest) way to get each shard, adding your Craft Penalty per fusion.

### Bazaar prices {#bazaar-prices}

Your browser loads them from Hypixel's public API, which updates them about once a minute. The calculator keeps the prices from when you opened the site and shows their age: reload for newer ones. Volumes are 7-day hourly averages.

## Common questions {#faq}

- **Why is my time different from a friend's?** Hunting Fortune, shard levels, custom rates, pinned recipes and Use Inventory all change the plan. Compare those first.
- **A rate looks wrong.** Set your own on the [Shards page](/shards) or in a shard's Your rate, and tell us (below) so the default can be fixed.
- **Why doesn't the calculator use the recipe I would?** It takes the fastest (Normal: cheapest) way at your settings. A green "other ways" chip means another way helps the whole plan; [pin it](#other-ways) with Use this.
- **Do I have to import?** No. Every setting can be typed in; an import only fills them.
- **Where is my data kept?** In this browser ([Auto Save](#auto-save)). An import sends only the username you type to our server: see the [Privacy Policy](/privacy-policy#import).

## Help and feedback {#help}

Spotted a wrong number or a bug, or missing something? Say which page and shard:

- [GitHub issues](https://github.com/Campionnn/SkyShards/issues), for bugs and ideas;
- [Discord](/discord), for questions;
- [Contact](/about#contact), for email.
